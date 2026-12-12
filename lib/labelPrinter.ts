import net from "node:net";
import mqtt from "mqtt";

const LABEL_WIDTH_MM = 100;
const LABEL_HEIGHT_MM = 150;
const DOT_WIDTH = 760; // Safe printable width for 100mm labels @ 203 dpi (leaves ~3-4mm right margin)
const DOT_HEIGHT = 1200; // Safe printable height for 150mm labels @ 203 dpi
const MARGIN_X = 24;
const RIGHT_EDGE = DOT_WIDTH - MARGIN_X; // 736 dots
const CONTENT_WIDTH = RIGHT_EDGE - MARGIN_X; // 712 dots
const BOTTOM_LIMIT = DOT_HEIGHT - 84;
const ESP32_MAX_MQTT_BYTES = 8000;

// Effective TSPL bitmap font cell widths INCLUDING inter-character spacing (dots at 1x1 scale)
const FONTS = {
    "1": { w: 10, h: 12 },
    "2": { w: 15, h: 20 },
    "3": { w: 19, h: 24 },
    "4": { w: 28, h: 32 },
    "5": { w: 36, h: 48 },
} as const;

type FontId = keyof typeof FONTS;

const ASCII_MAP: Record<string, string> = {
    "\u20AC": "EUR",
    "\u00A3": "GBP",
    "\u2013": "-",
    "\u2014": "-",
    "\u2018": "'",
    "\u2019": "'",
    "\u201C": '"',
    "\u201D": '"',
    "\u2026": "...",
    "\u00DF": "ss",
    "\u00C6": "AE",
    "\u00E6": "ae",
    "\u0152": "OE",
    "\u0153": "oe",
    "\u00D8": "O",
    "\u00F8": "o",
};

export interface PickLabelOrderItem {
    quantity: number;
    price?: number;
    product: {
        name: string;
        volume?: string | null;
        style?: string | null;
    };
}

export interface PickLabelOrderTicket {
    quantity: number;
    totalPrice?: number;
    event: {
        title: string;
        date?: Date | string | null;
    };
}

export interface PickLabelOrderData {
    id: string;
    orderNumber?: string | null;
    customerName: string;
    customerEmail?: string | null;
    customerPhone?: string | null;
    shippingMethod: string;
    shippingAddress?: string | null;
    totalAmount?: number | null;
    createdAt?: Date | string | null;
    comment?: string | null;
    items?: PickLabelOrderItem[];
    tickets?: PickLabelOrderTicket[];
}

export interface PrintPickLabelOptions {
    copies?: number;
    darkness?: number;
    speed?: number;
    barcode?: boolean;
}

export interface PrintPickLabelResult {
    success: boolean;
    transport?: "mqtt" | "tcp";
    bytes?: number;
    pages?: number;
    error?: string;
}

export function sanitizeTsplText(input: string | number | null | undefined): string {
    if (input === null || input === undefined) return "";
    let s = String(input);
    for (const [k, v] of Object.entries(ASCII_MAP)) {
        s = s.split(k).join(v);
    }
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return s.replace(/"/g, "'").replace(/[^\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim();
}

function wrapText(text: string | null | undefined, maxChars: number): string[] {
    const clean = sanitizeTsplText(text);
    if (!clean) return [];
    if (clean.length <= maxChars) return [clean];

    const words = clean.split(" ");
    const lines: string[] = [];
    let current = "";

    for (const word of words) {
        if (!current) {
            if (word.length <= maxChars) {
                current = word;
            } else {
                for (let i = 0; i < word.length; i += maxChars) {
                    const chunk = word.slice(i, i + maxChars);
                    if (i + maxChars < word.length) {
                        lines.push(chunk);
                    } else {
                        current = chunk;
                    }
                }
            }
        } else if (current.length + 1 + word.length <= maxChars) {
            current += " " + word;
        } else {
            lines.push(current);
            if (word.length <= maxChars) {
                current = word;
            } else {
                current = "";
                for (let i = 0; i < word.length; i += maxChars) {
                    const chunk = word.slice(i, i + maxChars);
                    if (i + maxChars < word.length) {
                        lines.push(chunk);
                    } else {
                        current = chunk;
                    }
                }
            }
        }
    }
    if (current) lines.push(current);
    return lines;
}

function tsplText(x: number, y: number, font: FontId, xMul: number, yMul: number, text: string): string {
    return `TEXT ${Math.round(x)},${Math.round(y)},"${font}",0,${xMul},${yMul},"${sanitizeTsplText(text)}"`;
}

function tsplBar(x: number, y: number, width: number, height: number): string {
    return `BAR ${Math.round(x)},${Math.round(y)},${Math.round(width)},${Math.round(height)}`;
}

function tsplReverse(x: number, y: number, width: number, height: number): string {
    return `REVERSE ${Math.round(x)},${Math.round(y)},${Math.round(width)},${Math.round(height)}`;
}

function formatDateTimeBE(value: Date | string | null | undefined): string {
    const d = value ? (value instanceof Date ? value : new Date(value)) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    const parts = new Intl.DateTimeFormat("nl-BE", {
        timeZone: "Europe/Brussels",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
    return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`;
}

function parseShippingAddressLines(shippingAddress: string | null | undefined): string[] {
    if (!shippingAddress || !shippingAddress.trim()) return [];
    try {
        const parsed = JSON.parse(shippingAddress);
        if (parsed && typeof parsed === "object") {
            const lines: string[] = [];
            if (parsed.street) lines.push(...wrapText(String(parsed.street), 42));
            const cityLine = [parsed.zip || parsed.postalCode, parsed.city]
                .filter(Boolean)
                .join(" ");
            if (cityLine) lines.push(...wrapText(cityLine, 42));
            if (parsed.country) lines.push(...wrapText(String(parsed.country), 42));
            return lines;
        }
    } catch {
        // Fall through to plain text address
    }
    return wrapText(shippingAddress, 42);
}

/**
 * Generate a Dutch 4x6" (102x152 mm) TSPL II pick label for a Man & Brouw order.
 */
export function generateOrderPickLabelTspl(
    order: PickLabelOrderData,
    options: PrintPickLabelOptions = {}
): { tspl: string; pages: number } {
    const copies = Math.max(1, options.copies ?? 1);
    const speed = options.speed ?? 4;
    const includeBarcode = options.barcode ?? true;

    const orderRef = sanitizeTsplText(order.orderNumber || order.id.slice(0, 8));
    const barcodeValue = orderRef.replace(/[^A-Za-z0-9\-/]/g, "");
    const dateStr = formatDateTimeBE(order.createdAt);
    const isDelivery = order.shippingMethod === "shipment";
    const banner = isDelivery ? "VERZENDING" : "AFHALEN";
    const methodLabel = isDelivery ? "Levering: Verzending" : "Levering: Afhalen bij brouwerij";

    // Build customer details lines
    const customerLines: { text: string; bold: boolean }[] = [];
    if (order.customerName) {
        for (const l of wrapText(order.customerName, 34)) {
            customerLines.push({ text: l, bold: true });
        }
    }
    if (order.customerPhone) {
        customerLines.push({ text: `Tel: ${sanitizeTsplText(order.customerPhone)}`, bold: false });
    }
    if (order.customerEmail) {
        for (const l of wrapText(order.customerEmail, 42)) {
            customerLines.push({ text: l, bold: false });
        }
    }
    if (isDelivery) {
        const addrLines = parseShippingAddressLines(order.shippingAddress);
        for (const l of addrLines) {
            customerLines.push({ text: l, bold: false });
        }
    } else {
        customerLines.push({ text: "Afhalen: Aarschotsesteenweg 179, Wilsele", bold: false });
    }

    // Build pickable lines (products + optional event tickets)
    interface LineBlock {
        qty: string;
        nameLines: string[];
        metaLines: string[];
        height: number;
    }

    const lineBlocks: LineBlock[] = [];
    let totalUnits = 0;

    for (const item of order.items || []) {
        const qtyNum = Number(item.quantity) || 1;
        totalUnits += qtyNum;
        let displayName = sanitizeTsplText(item.product?.name || "Product");
        const vol = sanitizeTsplText(item.product?.volume);
        if (vol && !displayName.toLowerCase().includes(vol.toLowerCase())) {
            displayName = `${displayName} (${vol})`;
        }
        const nameLines = wrapText(displayName, 29);
        const metaLines: string[] = [];
        const height = Math.max(1, nameLines.length) * 30 + metaLines.length * 24 + 22;
        lineBlocks.push({ qty: `${qtyNum}x`, nameLines, metaLines, height });
    }

    for (const ticket of order.tickets || []) {
        const qtyNum = Number(ticket.quantity) || 1;
        totalUnits += qtyNum;
        const nameLines = wrapText(`[TICKET] ${ticket.event?.title || "Event"}`, 29);
        const metaLines = ticket.event?.date
            ? wrapText(`Datum: ${formatDateTimeBE(ticket.event.date).split(" ")[0]}`, 36)
            : [];
        const height = Math.max(1, nameLines.length) * 30 + metaLines.length * 24 + 22;
        lineBlocks.push({ qty: `${qtyNum}x`, nameLines, metaLines, height });
    }

    const noteLines =
        order.comment && order.comment.trim()
            ? wrapText(`OPMERKING: ${order.comment.trim()}`, 42)
            : [];
    const noteHeight = noteLines.length > 0 ? 18 + noteLines.length * 26 + 8 : 0;
    const totalHeight = typeof order.totalAmount === "number" ? 36 : 0;
    const barcodeHeight = includeBarcode && barcodeValue ? 100 : 0;

    const pages: string[][] = [];
    let idx = 0;

    while (pages.length === 0 || idx < lineBlocks.length) {
        const isFirstPage = pages.length === 0;
        const cmds: string[] = [];
        let y = 24;

        // 1. Giant inverted delivery-method banner (VERZENDING / AFHALEN)
        const bannerH = 84;
        const bannerFont: FontId = "4";
        const bannerMul = 2;
        const charW = FONTS[bannerFont].w * bannerMul;
        const charH = FONTS[bannerFont].h * bannerMul;
        const textX = MARGIN_X + Math.max(12, Math.floor((CONTENT_WIDTH - banner.length * charW) / 2));
        const textY = y + Math.max(8, Math.floor((bannerH - charH) / 2));

        cmds.push(tsplText(textX, textY, bannerFont, bannerMul, bannerMul, banner));
        cmds.push(tsplReverse(MARGIN_X, y, CONTENT_WIDTH, bannerH));
        y += bannerH + 18;

        // 2. Order number & branding
        cmds.push(tsplText(MARGIN_X, y, "4", 1, 1, `ORDER #${orderRef}`));
        const brand = "MAN & BROUW";
        cmds.push(tsplText(RIGHT_EDGE - brand.length * FONTS["2"].w, y + 6, "2", 1, 1, brand));
        y += 40;

        cmds.push(tsplText(MARGIN_X, y, "2", 1, 1, methodLabel));
        if (dateStr) {
            cmds.push(tsplText(RIGHT_EDGE - dateStr.length * FONTS["2"].w, y, "2", 1, 1, dateStr));
        }
        y += 28;
        cmds.push(tsplBar(MARGIN_X, y, CONTENT_WIDTH, 3));
        y += 16;

        // 3. Customer section
        if (isFirstPage) {
            cmds.push(tsplText(MARGIN_X, y, "2", 1, 1, "KLANT"));
            y += 26;
            for (const cl of customerLines) {
                if (cl.bold) {
                    cmds.push(tsplText(MARGIN_X, y, "3", 1, 1, cl.text));
                    y += 30;
                } else {
                    cmds.push(tsplText(MARGIN_X, y, "2", 1, 1, cl.text));
                    y += 25;
                }
            }
            y += 8;
            cmds.push(tsplBar(MARGIN_X, y, CONTENT_WIDTH, 3));
            y += 16;
        } else {
            cmds.push(
                tsplText(
                    MARGIN_X,
                    y,
                    "2",
                    1,
                    1,
                    `Klant: ${sanitizeTsplText(order.customerName)} (vervolg)`
                )
            );
            y += 28;
            cmds.push(tsplBar(MARGIN_X, y, CONTENT_WIDTH, 2));
            y += 14;
        }

        // 4. Pick list header
        cmds.push(
            tsplText(
                MARGIN_X,
                y,
                "2",
                1,
                1,
                `BESTELLING (${totalUnits} ${totalUnits === 1 ? "stuk" : "stuks"})`
            )
        );
        y += 28;
        cmds.push(tsplBar(MARGIN_X, y, CONTENT_WIDTH, 2));
        y += 16;

        // 5. Pick items with physical checkboxes
        const maxYForItems = BOTTOM_LIMIT - 20;
        let itemsOnPage = 0;

        while (idx < lineBlocks.length) {
            const blk = lineBlocks[idx];
            const isLastItem = idx === lineBlocks.length - 1;
            const tailNeeded = isLastItem ? totalHeight + noteHeight + barcodeHeight : 0;
            if (itemsOnPage > 0 && y + blk.height + tailNeeded > maxYForItems) {
                break;
            }

            // Checkbox square
            cmds.push(`BOX ${MARGIN_X},${y + 2},${MARGIN_X + 24},${y + 26},3`);
            // Quantity
            cmds.push(tsplText(MARGIN_X + 36, y, "3", 1, 1, blk.qty));

            // Product name
            const nameX = MARGIN_X + 114;
            for (const nl of blk.nameLines) {
                cmds.push(tsplText(nameX, y, "3", 1, 1, nl));
                y += 30;
            }
            for (const ml of blk.metaLines) {
                cmds.push(tsplText(nameX, y, "2", 1, 1, ml));
                y += 24;
            }

            y += 10;
            cmds.push(tsplBar(MARGIN_X, y, CONTENT_WIDTH, 1));
            y += 12;

            idx++;
            itemsOnPage++;
        }

        // 6. Total, customer note, and barcode on the final page
        if (idx >= lineBlocks.length) {
            if (typeof order.totalAmount === "number" && y + totalHeight <= BOTTOM_LIMIT) {
                const totalStr = `TOTAAL: EUR ${order.totalAmount.toFixed(2)}`;
                cmds.push(
                    tsplText(
                        RIGHT_EDGE - totalStr.length * FONTS["3"].w,
                        y + 2,
                        "3",
                        1,
                        1,
                        totalStr
                    )
                );
                y += totalHeight;
            }

            if (noteLines.length > 0 && y + noteHeight <= BOTTOM_LIMIT) {
                y += 6;
                for (const nl of noteLines) {
                    cmds.push(tsplText(MARGIN_X, y, "2", 1, 1, nl));
                    y += 26;
                }
                y += 6;
            }

            if (includeBarcode && barcodeValue && y + barcodeHeight <= BOTTOM_LIMIT) {
                const bcY = Math.max(y + 8, BOTTOM_LIMIT - 96);
                cmds.push(`BARCODE ${MARGIN_X},${bcY},"128",62,1,0,2,2,"${barcodeValue}"`);
            }
        }

        pages.push(cmds);
    }

    const totalPages = pages.length;
    const output: string[] = [];

    for (let p = 0; p < totalPages; p++) {
        output.push(`SIZE ${LABEL_WIDTH_MM} mm,${LABEL_HEIGHT_MM} mm`);
        output.push("REFERENCE 0,0");
        output.push("DIRECTION 0,0");
        output.push("GAP 3.0 mm,0.0 mm");
        output.push("SET TEAR ON");
        output.push("OFFSET 0 mm");
        output.push(`SPEED ${speed}`);
        if (options.darkness !== undefined) {
            output.push(`DENSITY ${options.darkness}`);
        }
        output.push("CLS");
        output.push(...pages[p]);

        const footerY = DOT_HEIGHT - 56;
        output.push(tsplBar(MARGIN_X, footerY - 12, CONTENT_WIDTH, 2));
        const pageStr = `Pagina ${p + 1}/${totalPages}`;
        output.push(tsplText(MARGIN_X, footerY, "2", 1, 1, `#${orderRef} | ${banner}`));
        output.push(tsplText(RIGHT_EDGE - pageStr.length * FONTS["2"].w, footerY, "2", 1, 1, pageStr));
        output.push(`PRINT 1,${copies}`);
    }

    return { tspl: output.join("\r\n") + "\r\n", pages: totalPages };
}

async function publishViaMqtt(tspl: string): Promise<void> {
    const url = process.env.MQTT_URL!;
    const prefix = process.env.MQTT_TOPIC_PREFIX || "d520";
    const topic = `${prefix}/print`;

    const bytes = Buffer.byteLength(tspl, "utf8");
    if (bytes > ESP32_MAX_MQTT_BYTES) {
        throw new Error(`TSPL payload (${bytes} B) exceeds ESP32 MQTT buffer limit (${ESP32_MAX_MQTT_BYTES} B)`);
    }

    const client = await mqtt.connectAsync(url, {
        username: process.env.MQTT_USER || undefined,
        password: process.env.MQTT_PASSWORD || undefined,
        connectTimeout: 8000,
        reconnectPeriod: 0,
    });

    try {
        await client.publishAsync(topic, tspl, { qos: 1 });
    } finally {
        await client.endAsync();
    }
}

async function sendViaTcp(tspl: string, host: string, port: number): Promise<void> {
    await new Promise<void>((resolve, reject) => {
        const socket = net.createConnection({ host, port }, () => {
            socket.write(tspl, "utf8", (err) => {
                if (err) {
                    socket.destroy();
                    reject(err);
                } else {
                    socket.end();
                }
            });
        });

        socket.setTimeout(10000);
        socket.on("timeout", () => {
            socket.destroy();
            reject(new Error(`Timed out connecting to ${host}:${port}`));
        });
        socket.on("error", (err) => reject(err));
        socket.on("close", (hadError) => {
            if (!hadError) resolve();
        });
    });
}

/**
 * Print a pick label for an order via MQTT (Vercel production) or local ESP32 TCP (dev).
 * Never throws — returns { success, error } so callers (like Stripe webhooks) stay safe.
 */
export async function printOrderPickLabel(
    order: PickLabelOrderData,
    options: PrintPickLabelOptions = {}
): Promise<PrintPickLabelResult> {
    try {
        const { tspl, pages } = generateOrderPickLabelTspl(order, options);
        const bytes = Buffer.byteLength(tspl, "utf8");

        if (process.env.MQTT_URL) {
            await publishViaMqtt(tspl);
            return { success: true, transport: "mqtt", bytes, pages };
        }

        if (process.env.LABEL_PRINTER_HOST) {
            const port = Number(process.env.LABEL_PRINTER_PORT || 9100);
            await sendViaTcp(tspl, process.env.LABEL_PRINTER_HOST, port);
            return { success: true, transport: "tcp", bytes, pages };
        }

        console.warn("Label printer not configured (set MQTT_URL or LABEL_PRINTER_HOST)");
        return {
            success: false,
            error: "Label printer is not configured (set MQTT_URL or LABEL_PRINTER_HOST)",
        };
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        console.error("Failed to print pick label:", msg);
        return { success: false, error: msg };
    }
}

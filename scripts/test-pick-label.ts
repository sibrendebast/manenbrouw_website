/**
 * Test script for D520 pick-label printing (via MQTT or local ESP32 TCP).
 *
 * Usage:
 *   # Preview TSPL without printing:
 *   npx tsx scripts/test-pick-label.ts --preview
 *
 *   # Print via local ESP32-C3 Wi-Fi bridge:
 *   LABEL_PRINTER_HOST=labelprinter.local npx tsx scripts/test-pick-label.ts
 *   LABEL_PRINTER_HOST=labelprinter.local npx tsx scripts/test-pick-label.ts --pickup
 *
 *   # Print via MQTT using .env:
 *   npx tsx --env-file=.env scripts/test-pick-label.ts
 */

import {
    generateOrderPickLabelTspl,
    printOrderPickLabel,
    type PickLabelOrderData,
} from "../lib/labelPrinter";

async function main() {
    const args = process.argv.slice(2);
    const preview = args.includes("--preview");
    const isPickup = args.includes("--pickup");

    const sampleOrder: PickLabelOrderData = {
        id: "test-order-id-0001",
        orderNumber: isPickup ? "2026/043" : "2026/042",
        customerName: "Jan Janssens",
        customerEmail: "jan.janssens@example.be",
        customerPhone: "+32 470 12 34 56",
        shippingMethod: isPickup ? "pickup" : "shipment",
        shippingAddress: isPickup
            ? ""
            : JSON.stringify({
                  street: "Kerkstraat 12 bus 4",
                  zip: "9000",
                  city: "Gent",
                  country: "Belgium",
              }),
        totalAmount: isPickup ? 24.4 : 34.4,
        createdAt: new Date(),
        comment: isPickup
            ? "Ik kom zaterdagnamiddag langs om op te halen."
            : "Twee keer aanbellen aub, anders achter het poortje zetten.",
        items: [
            { quantity: 4, product: { name: "Betoverende Becca", volume: "33cl" } },
            { quantity: 6, product: { name: "Passionele Pommelien", volume: "33cl" } },
            { quantity: 2, product: { name: "Wulpse Wanda", volume: "33cl" } },
        ],
    };

    const { tspl, pages } = generateOrderPickLabelTspl(sampleOrder);
    const bytes = Buffer.byteLength(tspl, "utf8");

    if (preview) {
        console.log(`=== TSPL PREVIEW (${pages} page(s), ${bytes} bytes) ===\n`);
        console.log(tspl);
        return;
    }

    console.log(`Printing test pick label (${pages} page(s), ${bytes} bytes)...`);
    const result = await printOrderPickLabel(sampleOrder);

    if (result.success) {
        console.log(`✅ Pick label sent via ${result.transport} (${result.bytes} bytes, ${result.pages} page(s))`);
    } else {
        console.error(`❌ Print failed: ${result.error}`);
        process.exit(1);
    }
}

main().catch((err) => {
    console.error("❌ Unexpected error:", err);
    process.exit(1);
});

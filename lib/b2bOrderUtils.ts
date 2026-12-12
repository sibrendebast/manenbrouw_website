export const BOTTLES_PER_CRATE = 24;

export type B2BOrderStatusType = "PENDING" | "CONFIRMED" | "DELIVERED" | "CANCELLED";
export type B2BPaymentStatusType = "UNPAID" | "INVOICED" | "PARTIALLY_PAID" | "PAID";
export type B2BUnitTypeValue = "BOTTLE" | "CRATE" | "KEG" | "UNIT";

export interface B2BProductSummary {
    id: string;
    name: string;
    slug?: string;
    category: string;
    style?: string | null;
    abv?: string | null;
    volume?: string | null;
    price: number;
    b2bPrice?: number | null;
    kegPrice?: number | null;
    stockCount: number;
    kegStockCount?: number | null;
    btwCategory?: number | null;
    isHidden?: boolean;
    images?: string[] | string;
}

export interface B2BOrderItemRecord {
    id: string;
    orderId: string;
    productId: string;
    unitType: B2BUnitTypeValue;
    quantity: number;
    bottlesPerUnit: number;
    unitPrice: number;
    btwCategory: number;
    product?: B2BProductSummary | null;
}

export interface B2BOrderRecord {
    id: string;
    orderNumber: string | null;
    companyName: string;
    contactName: string | null;
    email: string | null;
    phone: string | null;
    vatNumber: string | null;
    deliveryAddress: string | null;
    deliveryMethod: string;
    orderDate: string | Date;
    deliveryDate: string | Date | null;
    status: B2BOrderStatusType;
    paymentStatus: B2BPaymentStatusType;
    paymentMethod: string | null;
    invoiceNumber: string | null;
    totalAmount: number;
    amountPaid: number;
    stockDeducted: boolean;
    notes: string | null;
    items: B2BOrderItemRecord[];
    createdAt: string | Date;
    updatedAt: string | Date;
}

export interface B2BOrderStatsSummary {
    totalOrders: number;
    pendingCount: number;
    confirmedCount: number;
    deliveredCount: number;
    cancelledCount: number;
    openOrdersCount: number;
    totalRevenue: number;
    paidRevenue: number;
    openBalance: number;
    totalCrates: number;
    totalBottles: number;
    totalKegs: number;
}

export function getBottlesPerUnit(unitType: B2BUnitTypeValue): number {
    switch (unitType) {
        case "CRATE":
            return BOTTLES_PER_CRATE;
        case "BOTTLE":
        case "UNIT":
            return 1;
        case "KEG":
            return 0;
    }
}

export function getDefaultB2BUnitPrice(
    product: Pick<B2BProductSummary, "price" | "b2bPrice" | "kegPrice">,
    unitType: B2BUnitTypeValue
): number {
    const bottlePrice =
        product.b2bPrice !== null && product.b2bPrice !== undefined
            ? Number(product.b2bPrice)
            : Number(product.price);

    switch (unitType) {
        case "CRATE":
            return Number((bottlePrice * BOTTLES_PER_CRATE).toFixed(2));
        case "KEG":
            return product.kegPrice !== null && product.kegPrice !== undefined
                ? Number(Number(product.kegPrice).toFixed(2))
                : 0;
        case "BOTTLE":
        case "UNIT":
        default:
            return Number(bottlePrice.toFixed(2));
    }
}

export function getLineTotal(item: { quantity: number; unitPrice: number }): number {
    return Number((item.quantity * item.unitPrice).toFixed(2));
}

export function calculateOrderTotal(items: { quantity: number; unitPrice: number }[]): number {
    const total = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    return Number(total.toFixed(2));
}

export function getTotalBottlesForItem(item: {
    unitType: B2BUnitTypeValue;
    quantity: number;
    bottlesPerUnit?: number;
}): number {
    if (item.unitType === "KEG") return 0;
    const perUnit = item.bottlesPerUnit ?? getBottlesPerUnit(item.unitType);
    return item.quantity * perUnit;
}

export function formatUnitLabel(
    unitType: B2BUnitTypeValue,
    quantity: number,
    bottlesPerUnit?: number
): string {
    switch (unitType) {
        case "CRATE": {
            const perCrate = bottlesPerUnit || BOTTLES_PER_CRATE;
            const totalBottles = quantity * perCrate;
            return `${quantity} ${quantity === 1 ? "crate" : "crates"} (${totalBottles} bottles)`;
        }
        case "BOTTLE":
            return `${quantity} ${quantity === 1 ? "bottle" : "bottles"}`;
        case "KEG":
            return `${quantity} ${quantity === 1 ? "keg" : "kegs"}`;
        case "UNIT":
        default:
            return `${quantity} ${quantity === 1 ? "unit" : "units"}`;
    }
}

export function summarizeOrderVolumes(
    items: { unitType: B2BUnitTypeValue; quantity: number; bottlesPerUnit?: number }[]
) {
    let crates = 0;
    let looseBottles = 0;
    let totalBottles = 0;
    let kegs = 0;
    let otherUnits = 0;

    for (const item of items) {
        if (item.unitType === "CRATE") {
            crates += item.quantity;
            totalBottles += item.quantity * (item.bottlesPerUnit || BOTTLES_PER_CRATE);
        } else if (item.unitType === "BOTTLE") {
            looseBottles += item.quantity;
            totalBottles += item.quantity;
        } else if (item.unitType === "KEG") {
            kegs += item.quantity;
        } else {
            otherUnits += item.quantity;
        }
    }

    return { crates, looseBottles, totalBottles, kegs, otherUnits };
}

export function parseProductPrimaryImage(images?: string[] | string): string {
    if (!images) return "/logo.png";
    let list: string[] = [];
    if (Array.isArray(images)) {
        list = images;
    } else if (typeof images === "string") {
        try {
            const parsed = JSON.parse(images);
            if (Array.isArray(parsed)) list = parsed;
        } catch {
            return "/logo.png";
        }
    }
    if (list.length === 0 || !list[0] || list[0].includes("placehold.co")) {
        return "/logo.png";
    }
    return list[0];
}

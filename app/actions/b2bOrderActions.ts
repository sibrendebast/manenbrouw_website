"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { requireAdminSession } from "@/lib/session";
import {
    BOTTLES_PER_CRATE,
    B2BOrderRecord,
    B2BOrderStatsSummary,
    B2BOrderStatusType,
    B2BPaymentStatusType,
    B2BUnitTypeValue,
    calculateOrderTotal,
    getBottlesPerUnit,
} from "@/lib/b2bOrderUtils";

export interface B2BOrderItemInput {
    productId: string;
    unitType: B2BUnitTypeValue;
    quantity: number;
    unitPrice: number;
}

export interface CreateB2BOrderInput {
    companyName: string;
    contactName?: string;
    email?: string;
    phone?: string;
    vatNumber?: string;
    deliveryAddress?: string;
    deliveryMethod?: "DELIVERY" | "PICKUP";
    orderDate?: string;
    deliveryDate?: string | null;
    status?: B2BOrderStatusType;
    paymentStatus?: B2BPaymentStatusType;
    paymentMethod?: string | null;
    invoiceNumber?: string | null;
    amountPaid?: number;
    deductStock?: boolean;
    notes?: string;
    items: B2BOrderItemInput[];
}

export interface UpdateB2BOrderInput {
    companyName?: string;
    contactName?: string | null;
    email?: string | null;
    phone?: string | null;
    vatNumber?: string | null;
    deliveryAddress?: string | null;
    deliveryMethod?: "DELIVERY" | "PICKUP";
    orderDate?: string;
    deliveryDate?: string | null;
    status?: B2BOrderStatusType;
    paymentStatus?: B2BPaymentStatusType;
    paymentMethod?: string | null;
    invoiceNumber?: string | null;
    amountPaid?: number;
    deductStock?: boolean;
    notes?: string | null;
    items?: B2BOrderItemInput[];
}

const VALID_UNIT_TYPES: B2BUnitTypeValue[] = ["BOTTLE", "CRATE", "KEG", "UNIT"];
const VALID_STATUSES: B2BOrderStatusType[] = ["PENDING", "CONFIRMED", "DELIVERED", "CANCELLED"];
const VALID_PAYMENT_STATUSES: B2BPaymentStatusType[] = ["UNPAID", "INVOICED", "PARTIALLY_PAID", "PAID"];

async function generateB2BOrderNumber(): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `B2B-${year}-`;

    const lastOrder = await prisma.b2BOrder.findFirst({
        where: {
            orderNumber: {
                startsWith: prefix,
            },
        },
        orderBy: {
            orderNumber: "desc",
        },
        select: {
            orderNumber: true,
        },
    });

    let nextSeq = 1;
    if (lastOrder?.orderNumber) {
        const suffix = lastOrder.orderNumber.slice(prefix.length);
        const parsed = parseInt(suffix, 10);
        if (!isNaN(parsed) && parsed > 0) {
            nextSeq = parsed + 1;
        }
    }

    return `${prefix}${String(nextSeq).padStart(3, "0")}`;
}

interface StockUsage {
    bottles: number;
    kegs: number;
}

function computeStockUsageByProduct(
    items: { productId: string; unitType: B2BUnitTypeValue; quantity: number; bottlesPerUnit?: number }[]
): Map<string, StockUsage> {
    const usage = new Map<string, StockUsage>();

    for (const item of items) {
        const entry = usage.get(item.productId) ?? { bottles: 0, kegs: 0 };
        if (item.unitType === "KEG") {
            entry.kegs += item.quantity;
        } else {
            const perUnit = item.bottlesPerUnit ?? getBottlesPerUnit(item.unitType);
            entry.bottles += item.quantity * perUnit;
        }
        usage.set(item.productId, entry);
    }

    return usage;
}

async function applyStockDelta(
    tx: Prisma.TransactionClient,
    oldUsage: Map<string, StockUsage>,
    newUsage: Map<string, StockUsage>
) {
    const productIds = new Set<string>([...oldUsage.keys(), ...newUsage.keys()]);

    for (const productId of productIds) {
        const oldEntry = oldUsage.get(productId) ?? { bottles: 0, kegs: 0 };
        const newEntry = newUsage.get(productId) ?? { bottles: 0, kegs: 0 };

        // Positive delta means we deduct more from inventory; negative delta restores inventory
        const bottleDelta = newEntry.bottles - oldEntry.bottles;
        const kegDelta = newEntry.kegs - oldEntry.kegs;

        if (bottleDelta === 0 && kegDelta === 0) continue;

        const product = await tx.product.findUnique({
            where: { id: productId },
            select: { stockCount: true, kegStockCount: true, inStock: true },
        });
        if (!product) continue;

        const updateData: Prisma.ProductUpdateInput = {};

        if (bottleDelta !== 0) {
            const nextStockCount = Math.max(0, (product.stockCount ?? 0) - bottleDelta);
            updateData.stockCount = nextStockCount;
            if (nextStockCount <= 0) {
                updateData.inStock = false;
            } else if (bottleDelta < 0 && product.stockCount <= 0) {
                updateData.inStock = true;
            }
        }

        if (kegDelta !== 0) {
            updateData.kegStockCount = Math.max(0, (product.kegStockCount ?? 0) - kegDelta);
        }

        await tx.product.update({
            where: { id: productId },
            data: updateData,
        });
    }
}

function validateItems(items: B2BOrderItemInput[]): string | null {
    if (!Array.isArray(items) || items.length === 0) {
        return "Add at least one product to the order.";
    }

    for (const item of items) {
        if (!item.productId || typeof item.productId !== "string") {
            return "Each line item must reference a valid product.";
        }
        if (!VALID_UNIT_TYPES.includes(item.unitType)) {
            return `Invalid unit type: ${item.unitType}`;
        }
        if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10000) {
            return "Item quantities must be whole numbers of at least 1.";
        }
        if (typeof item.unitPrice !== "number" || !Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
            return "Item unit prices must be valid non-negative numbers.";
        }
    }

    return null;
}

export async function getB2BOrders(filters?: {
    status?: string;
    paymentStatus?: string;
    search?: string;
}): Promise<B2BOrderRecord[]> {
    await requireAdminSession();

    try {
        const whereClause: Prisma.B2BOrderWhereInput = {};

        if (
            filters?.status &&
            filters.status !== "ALL" &&
            VALID_STATUSES.includes(filters.status as B2BOrderStatusType)
        ) {
            whereClause.status = filters.status as B2BOrderStatusType;
        }

        if (
            filters?.paymentStatus &&
            filters.paymentStatus !== "ALL" &&
            VALID_PAYMENT_STATUSES.includes(filters.paymentStatus as B2BPaymentStatusType)
        ) {
            whereClause.paymentStatus = filters.paymentStatus as B2BPaymentStatusType;
        }

        if (filters?.search && filters.search.trim() !== "") {
            const query = filters.search.trim();
            whereClause.OR = [
                { companyName: { contains: query, mode: "insensitive" } },
                { contactName: { contains: query, mode: "insensitive" } },
                { email: { contains: query, mode: "insensitive" } },
                { orderNumber: { contains: query, mode: "insensitive" } },
                { invoiceNumber: { contains: query, mode: "insensitive" } },
                { vatNumber: { contains: query, mode: "insensitive" } },
            ];
        }

        const orders = await prisma.b2BOrder.findMany({
            where: whereClause,
            include: {
                items: {
                    include: {
                        product: true,
                    },
                },
            },
            orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }],
        });

        return orders;
    } catch (error) {
        console.error("Failed to fetch B2B orders:", error);
        return [];
    }
}

export async function getB2BOrderStats(): Promise<B2BOrderStatsSummary> {
    await requireAdminSession();

    try {
        const allOrders: Array<{
            status: B2BOrderStatusType;
            totalAmount: number;
            amountPaid: number;
            items: Array<{ unitType: B2BUnitTypeValue; quantity: number; bottlesPerUnit: number }>;
        }> = await prisma.b2BOrder.findMany({
            include: {
                items: true,
            },
        });

        const pendingCount = allOrders.filter((o) => o.status === "PENDING").length;
        const confirmedCount = allOrders.filter((o) => o.status === "CONFIRMED").length;
        const deliveredCount = allOrders.filter((o) => o.status === "DELIVERED").length;
        const cancelledCount = allOrders.filter((o) => o.status === "CANCELLED").length;

        const activeOrders = allOrders.filter((o) => o.status !== "CANCELLED");

        const totalRevenue = activeOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
        const paidRevenue = activeOrders.reduce((sum, o) => sum + (o.amountPaid || 0), 0);
        const openBalance = activeOrders.reduce(
            (sum, o) => sum + Math.max(0, (o.totalAmount || 0) - (o.amountPaid || 0)),
            0
        );

        let totalCrates = 0;
        let totalBottles = 0;
        let totalKegs = 0;

        for (const order of activeOrders) {
            for (const item of order.items || []) {
                if (item.unitType === "CRATE") {
                    totalCrates += item.quantity;
                    totalBottles += item.quantity * (item.bottlesPerUnit || BOTTLES_PER_CRATE);
                } else if (item.unitType === "BOTTLE") {
                    totalBottles += item.quantity;
                } else if (item.unitType === "KEG") {
                    totalKegs += item.quantity;
                }
            }
        }

        return {
            totalOrders: allOrders.length,
            pendingCount,
            confirmedCount,
            deliveredCount,
            cancelledCount,
            openOrdersCount: pendingCount + confirmedCount,
            totalRevenue: Number(totalRevenue.toFixed(2)),
            paidRevenue: Number(paidRevenue.toFixed(2)),
            openBalance: Number(openBalance.toFixed(2)),
            totalCrates,
            totalBottles,
            totalKegs,
        };
    } catch (error) {
        console.error("Failed to fetch B2B order stats:", error);
        return {
            totalOrders: 0,
            pendingCount: 0,
            confirmedCount: 0,
            deliveredCount: 0,
            cancelledCount: 0,
            openOrdersCount: 0,
            totalRevenue: 0,
            paidRevenue: 0,
            openBalance: 0,
            totalCrates: 0,
            totalBottles: 0,
            totalKegs: 0,
        };
    }
}

export async function createB2BOrder(data: CreateB2BOrderInput) {
    await requireAdminSession();

    const companyName = data.companyName?.trim();
    if (!companyName) {
        return { success: false, error: "Company / customer name is required." };
    }

    const itemsError = validateItems(data.items);
    if (itemsError) {
        return { success: false, error: itemsError };
    }

    const status: B2BOrderStatusType =
        data.status && VALID_STATUSES.includes(data.status) ? data.status : "CONFIRMED";

    const orderDate = data.orderDate ? new Date(data.orderDate) : new Date();
    if (isNaN(orderDate.getTime())) {
        return { success: false, error: "Invalid order date." };
    }

    const deliveryDate = data.deliveryDate ? new Date(data.deliveryDate) : null;
    if (deliveryDate && isNaN(deliveryDate.getTime())) {
        return { success: false, error: "Invalid delivery date." };
    }

    try {
        const productIds = Array.from(new Set(data.items.map((item) => item.productId)));
        const products: Array<{ id: string; btwCategory: number | null }> =
            await prisma.product.findMany({
                where: { id: { in: productIds } },
                select: { id: true, btwCategory: true },
            });
        const productMap = new Map<string, { id: string; btwCategory: number | null }>(
            products.map((p) => [p.id, p])
        );

        for (const item of data.items) {
            if (!productMap.has(item.productId)) {
                return { success: false, error: "One or more selected products no longer exist." };
            }
        }

        const preparedItems = data.items.map((item) => {
            const product = productMap.get(item.productId)!;
            return {
                productId: item.productId,
                unitType: item.unitType,
                quantity: item.quantity,
                bottlesPerUnit: getBottlesPerUnit(item.unitType),
                unitPrice: Number(item.unitPrice.toFixed(2)),
                btwCategory: product.btwCategory ?? 21,
            };
        });

        const totalAmount = calculateOrderTotal(preparedItems);
        const amountPaid = Math.max(0, Number((data.amountPaid ?? 0).toFixed(2)));

        let paymentStatus: B2BPaymentStatusType =
            data.paymentStatus && VALID_PAYMENT_STATUSES.includes(data.paymentStatus)
                ? data.paymentStatus
                : "UNPAID";

        if (!data.paymentStatus) {
            if (amountPaid >= totalAmount && totalAmount > 0) {
                paymentStatus = "PAID";
            } else if (amountPaid > 0) {
                paymentStatus = "PARTIALLY_PAID";
            }
        }

        const shouldDeductStock = Boolean(data.deductStock) && status !== "CANCELLED";
        const orderNumber = await generateB2BOrderNumber();

        const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            const order = await tx.b2BOrder.create({
                data: {
                    orderNumber,
                    companyName,
                    contactName: data.contactName?.trim() || null,
                    email: data.email?.trim() || null,
                    phone: data.phone?.trim() || null,
                    vatNumber: data.vatNumber?.trim() || null,
                    deliveryAddress: data.deliveryAddress?.trim() || null,
                    deliveryMethod: data.deliveryMethod || "DELIVERY",
                    orderDate,
                    deliveryDate,
                    status,
                    paymentStatus,
                    paymentMethod: data.paymentMethod || null,
                    invoiceNumber: data.invoiceNumber?.trim() || null,
                    totalAmount,
                    amountPaid,
                    stockDeducted: shouldDeductStock,
                    notes: data.notes?.trim() || null,
                    items: {
                        create: preparedItems,
                    },
                },
                include: {
                    items: {
                        include: {
                            product: true,
                        },
                    },
                },
            });

            if (shouldDeductStock) {
                const newUsage = computeStockUsageByProduct(preparedItems);
                await applyStockDelta(tx, new Map(), newUsage);
            }

            return order;
        });

        revalidatePath("/admin/b2b-orders");
        revalidatePath("/admin/products");
        revalidatePath("/admin/dashboard");
        revalidatePath("/shop");

        return { success: true, order: created };
    } catch (error: unknown) {
        console.error("Failed to create B2B order:", error);
        const message = error instanceof Error ? error.message : "Failed to create B2B order.";
        return { success: false, error: message };
    }
}

export async function updateB2BOrder(id: string, data: UpdateB2BOrderInput) {
    await requireAdminSession();

    try {
        const existing = await prisma.b2BOrder.findUnique({
            where: { id },
            include: { items: true },
        });

        if (!existing) {
            return { success: false, error: "B2B order not found." };
        }

        if (data.items !== undefined) {
            const itemsError = validateItems(data.items);
            if (itemsError) {
                return { success: false, error: itemsError };
            }
        }

        const nextStatus: B2BOrderStatusType =
            data.status && VALID_STATUSES.includes(data.status) ? data.status : existing.status;

        const nextOrderDate = data.orderDate ? new Date(data.orderDate) : existing.orderDate;
        if (isNaN(nextOrderDate.getTime())) {
            return { success: false, error: "Invalid order date." };
        }

        let nextDeliveryDate = existing.deliveryDate;
        if (data.deliveryDate !== undefined) {
            nextDeliveryDate = data.deliveryDate ? new Date(data.deliveryDate) : null;
            if (nextDeliveryDate && isNaN(nextDeliveryDate.getTime())) {
                return { success: false, error: "Invalid delivery date." };
            }
        }

        let preparedItems:
            | {
                  productId: string;
                  unitType: B2BUnitTypeValue;
                  quantity: number;
                  bottlesPerUnit: number;
                  unitPrice: number;
                  btwCategory: number;
              }[]
            | null = null;

        if (data.items !== undefined) {
            const productIds = Array.from(new Set(data.items.map((item) => item.productId)));
            const products: Array<{ id: string; btwCategory: number | null }> =
                await prisma.product.findMany({
                    where: { id: { in: productIds } },
                    select: { id: true, btwCategory: true },
                });
            const productMap = new Map<string, { id: string; btwCategory: number | null }>(
                products.map((p) => [p.id, p])
            );

            for (const item of data.items) {
                if (!productMap.has(item.productId)) {
                    return { success: false, error: "One or more selected products no longer exist." };
                }
            }

            preparedItems = data.items.map((item) => {
                const product = productMap.get(item.productId)!;
                return {
                    productId: item.productId,
                    unitType: item.unitType,
                    quantity: item.quantity,
                    bottlesPerUnit: getBottlesPerUnit(item.unitType),
                    unitPrice: Number(item.unitPrice.toFixed(2)),
                    btwCategory: product.btwCategory ?? 21,
                };
            });
        }

        const effectiveItems = preparedItems ?? existing.items;
        const nextTotalAmount = calculateOrderTotal(effectiveItems);
        const nextAmountPaid =
            data.amountPaid !== undefined
                ? Math.max(0, Number(data.amountPaid.toFixed(2)))
                : existing.amountPaid;

        let nextPaymentStatus: B2BPaymentStatusType =
            data.paymentStatus && VALID_PAYMENT_STATUSES.includes(data.paymentStatus)
                ? data.paymentStatus
                : existing.paymentStatus;

        if (data.amountPaid !== undefined && !data.paymentStatus) {
            if (nextAmountPaid >= nextTotalAmount && nextTotalAmount > 0) {
                nextPaymentStatus = "PAID";
            } else if (nextAmountPaid > 0) {
                nextPaymentStatus = "PARTIALLY_PAID";
            } else if (existing.paymentStatus === "PAID" || existing.paymentStatus === "PARTIALLY_PAID") {
                nextPaymentStatus = "UNPAID";
            }
        }

        const desiredDeduct =
            data.deductStock !== undefined ? Boolean(data.deductStock) : Boolean(existing.stockDeducted);
        const nextStockDeducted = desiredDeduct && nextStatus !== "CANCELLED";

        const oldUsage = existing.stockDeducted
            ? computeStockUsageByProduct(existing.items)
            : new Map<string, StockUsage>();
        const newUsage = nextStockDeducted
            ? computeStockUsageByProduct(effectiveItems)
            : new Map<string, StockUsage>();

        const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            if (preparedItems !== null) {
                await tx.b2BOrderItem.deleteMany({
                    where: { orderId: id },
                });
            }

            const order = await tx.b2BOrder.update({
                where: { id },
                data: {
                    ...(data.companyName !== undefined && { companyName: data.companyName.trim() }),
                    ...(data.contactName !== undefined && { contactName: data.contactName?.trim() || null }),
                    ...(data.email !== undefined && { email: data.email?.trim() || null }),
                    ...(data.phone !== undefined && { phone: data.phone?.trim() || null }),
                    ...(data.vatNumber !== undefined && { vatNumber: data.vatNumber?.trim() || null }),
                    ...(data.deliveryAddress !== undefined && {
                        deliveryAddress: data.deliveryAddress?.trim() || null,
                    }),
                    ...(data.deliveryMethod !== undefined && { deliveryMethod: data.deliveryMethod }),
                    orderDate: nextOrderDate,
                    deliveryDate: nextDeliveryDate,
                    status: nextStatus,
                    paymentStatus: nextPaymentStatus,
                    ...(data.paymentMethod !== undefined && { paymentMethod: data.paymentMethod || null }),
                    ...(data.invoiceNumber !== undefined && {
                        invoiceNumber: data.invoiceNumber?.trim() || null,
                    }),
                    totalAmount: nextTotalAmount,
                    amountPaid: nextAmountPaid,
                    stockDeducted: nextStockDeducted,
                    ...(data.notes !== undefined && { notes: data.notes?.trim() || null }),
                    ...(preparedItems !== null && {
                        items: {
                            create: preparedItems,
                        },
                    }),
                },
                include: {
                    items: {
                        include: {
                            product: true,
                        },
                    },
                },
            });

            await applyStockDelta(tx, oldUsage, newUsage);

            return order;
        });

        revalidatePath("/admin/b2b-orders");
        revalidatePath("/admin/products");
        revalidatePath("/admin/dashboard");
        revalidatePath("/shop");

        return { success: true, order: updated };
    } catch (error: unknown) {
        console.error("Failed to update B2B order:", error);
        const message = error instanceof Error ? error.message : "Failed to update B2B order.";
        return { success: false, error: message };
    }
}

export async function deleteB2BOrder(id: string) {
    await requireAdminSession();

    try {
        const existing = await prisma.b2BOrder.findUnique({
            where: { id },
            include: { items: true },
        });

        if (!existing) {
            return { success: false, error: "B2B order not found." };
        }

        await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            if (existing.stockDeducted) {
                const oldUsage = computeStockUsageByProduct(existing.items);
                await applyStockDelta(tx, oldUsage, new Map());
            }

            await tx.b2BOrder.delete({
                where: { id },
            });
        });

        revalidatePath("/admin/b2b-orders");
        revalidatePath("/admin/products");
        revalidatePath("/admin/dashboard");
        revalidatePath("/shop");

        return { success: true };
    } catch (error: unknown) {
        console.error("Failed to delete B2B order:", error);
        const message = error instanceof Error ? error.message : "Failed to delete B2B order.";
        return { success: false, error: message };
    }
}

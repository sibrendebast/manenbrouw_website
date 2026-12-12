"use client";

import { useState } from "react";
import {
    Building2,
    Calendar,
    Check,
    CreditCard,
    Edit3,
    FileText,
    Mail,
    Package,
    Phone,
    Store,
    Trash2,
    Truck,
    User,
} from "lucide-react";
import { deleteB2BOrder, updateB2BOrder } from "@/app/actions/b2bOrderActions";
import {
    B2BOrderRecord,
    B2BOrderStatusType,
    B2BPaymentStatusType,
    formatUnitLabel,
    getLineTotal,
    summarizeOrderVolumes,
} from "@/lib/b2bOrderUtils";

interface B2BOrderCardProps {
    order: B2BOrderRecord;
    onEdit: () => void;
    onRefresh: () => void;
}

const STATUS_BADGE: Record<B2BOrderStatusType, { label: string; classes: string }> = {
    PENDING: { label: "Pending", classes: "bg-amber-100 text-amber-900 border-amber-400" },
    CONFIRMED: { label: "Confirmed", classes: "bg-emerald-100 text-emerald-900 border-emerald-400" },
    DELIVERED: { label: "Delivered", classes: "bg-blue-100 text-blue-900 border-blue-400" },
    CANCELLED: { label: "Cancelled", classes: "bg-rose-100 text-rose-900 border-rose-400" },
};

const PAYMENT_BADGE: Record<B2BPaymentStatusType, { label: string; classes: string }> = {
    UNPAID: { label: "Unpaid", classes: "bg-rose-100 text-rose-800 border-rose-300" },
    INVOICED: { label: "Invoiced", classes: "bg-indigo-100 text-indigo-800 border-indigo-300" },
    PARTIALLY_PAID: { label: "Partial", classes: "bg-amber-100 text-amber-800 border-amber-300" },
    PAID: { label: "Paid", classes: "bg-emerald-100 text-emerald-800 border-emerald-300" },
};

export default function B2BOrderCard({ order, onEdit, onRefresh }: B2BOrderCardProps) {
    const [actionLoading, setActionLoading] = useState(false);

    const statusInfo = STATUS_BADGE[order.status as B2BOrderStatusType] ?? STATUS_BADGE.PENDING;
    const paymentInfo =
        PAYMENT_BADGE[order.paymentStatus as B2BPaymentStatusType] ?? PAYMENT_BADGE.UNPAID;

    const totalAmount = Number(order.totalAmount || 0);
    const amountPaid = Number(order.amountPaid || 0);
    const openBalance = Math.max(0, totalAmount - amountPaid);

    const volumes = summarizeOrderVolumes(order.items || []);

    const formattedOrderDate = order.orderDate
        ? new Date(order.orderDate).toLocaleDateString("nl-BE", {
              day: "numeric",
              month: "short",
              year: "numeric",
          })
        : "—";

    const formattedDeliveryDate = order.deliveryDate
        ? new Date(order.deliveryDate).toLocaleDateString("nl-BE", {
              weekday: "short",
              day: "numeric",
              month: "short",
              year: "numeric",
          })
        : null;

    const handleQuickStatus = async (status: B2BOrderStatusType) => {
        setActionLoading(true);
        const result = await updateB2BOrder(order.id, { status });
        setActionLoading(false);
        if (!result.success) {
            alert(result.error || "Could not update order status.");
            return;
        }
        onRefresh();
    };

    const handleMarkPaid = async () => {
        setActionLoading(true);
        const result = await updateB2BOrder(order.id, {
            amountPaid: totalAmount,
            paymentStatus: "PAID",
        });
        setActionLoading(false);
        if (!result.success) {
            alert(result.error || "Could not update payment status.");
            return;
        }
        onRefresh();
    };

    const handleDelete = async () => {
        const stockNote = order.stockDeducted
            ? " Deducted product stock will be restored."
            : "";
        if (
            !confirm(
                `Delete B2B order ${order.orderNumber || order.companyName}?${stockNote}`
            )
        ) {
            return;
        }
        setActionLoading(true);
        const result = await deleteB2BOrder(order.id);
        setActionLoading(false);
        if (!result.success) {
            alert(result.error || "Could not delete B2B order.");
            return;
        }
        onRefresh();
    };

    return (
        <article className="bg-white border-2 border-black hover:border-brewery-green transition-all shadow-sm flex flex-col justify-between">
            <div>
                {/* Card Header */}
                <div className="p-4 border-b-2 border-black bg-gray-50 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-black bg-black text-white px-2 py-0.5 shrink-0">
                            {order.orderNumber || `#${order.id.slice(0, 8)}`}
                        </span>
                        <span className="text-xs text-gray-500 font-semibold truncate">
                            {formattedOrderDate}
                        </span>
                    </div>
                    <span
                        className={`text-xs uppercase font-black px-2.5 py-0.5 rounded border shrink-0 ${statusInfo.classes}`}
                    >
                        {statusInfo.label}
                    </span>
                </div>

                {/* Body */}
                <div className="p-5 space-y-4">
                    {/* Company & Contact */}
                    <div>
                        <div className="flex items-start justify-between gap-2">
                            <h3 className="font-black text-lg text-brewery-dark flex items-center gap-2 leading-tight">
                                <Building2 className="w-4 h-4 text-brewery-green shrink-0 mt-0.5" />
                                <span>{order.companyName}</span>
                            </h3>
                            {order.stockDeducted && (
                                <span
                                    title="Product stock was deducted for this order"
                                    className="text-[10px] font-bold uppercase px-1.5 py-0.5 bg-gray-100 border border-gray-300 text-gray-600 shrink-0"
                                >
                                    Stock synced
                                </span>
                            )}
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 mt-1.5">
                            {order.contactName && (
                                <span className="flex items-center gap-1 font-semibold">
                                    <User className="w-3.5 h-3.5 text-gray-400" />
                                    {order.contactName}
                                </span>
                            )}
                            {order.email && (
                                <a
                                    href={`mailto:${order.email}`}
                                    className="flex items-center gap-1 hover:text-brewery-green font-medium"
                                >
                                    <Mail className="w-3.5 h-3.5 text-gray-400" />
                                    {order.email}
                                </a>
                            )}
                            {order.phone && (
                                <a
                                    href={`tel:${order.phone}`}
                                    className="flex items-center gap-1 hover:text-brewery-green font-medium"
                                >
                                    <Phone className="w-3.5 h-3.5 text-gray-400" />
                                    {order.phone}
                                </a>
                            )}
                            {order.vatNumber && (
                                <span className="font-mono text-[11px] text-gray-500">
                                    VAT: {order.vatNumber}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Delivery & Summary Strip */}
                    <div className="grid grid-cols-2 gap-3 bg-brewery-green/5 border border-brewery-green/20 p-3 text-xs">
                        <div className="flex items-start gap-2">
                            {order.deliveryMethod === "PICKUP" ? (
                                <Store className="w-4 h-4 text-brewery-green shrink-0 mt-0.5" />
                            ) : (
                                <Truck className="w-4 h-4 text-brewery-green shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0">
                                <span className="text-[10px] text-gray-500 font-bold block uppercase">
                                    {order.deliveryMethod === "PICKUP" ? "Pickup" : "Delivery"}
                                </span>
                                <span
                                    className="font-bold text-brewery-dark block truncate"
                                    title={order.deliveryAddress || undefined}
                                >
                                    {order.deliveryMethod === "PICKUP"
                                        ? "At Brewery"
                                        : order.deliveryAddress || "Address TBD"}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-start gap-2">
                            <Calendar className="w-4 h-4 text-brewery-green shrink-0 mt-0.5" />
                            <div>
                                <span className="text-[10px] text-gray-500 font-bold block uppercase">
                                    Delivery Date
                                </span>
                                <span className="font-bold text-brewery-dark capitalize">
                                    {formattedDeliveryDate || "Not scheduled"}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Order Line Items */}
                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-[11px] font-black uppercase tracking-wider text-gray-500 flex items-center gap-1">
                                <Package className="w-3.5 h-3.5" />
                                Order Items ({order.items?.length || 0})
                            </span>
                            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                                {volumes.crates > 0 && (
                                    <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded">
                                        {volumes.crates} {volumes.crates === 1 ? "crate" : "crates"}
                                    </span>
                                )}
                                {volumes.looseBottles > 0 && (
                                    <span className="bg-gray-100 text-gray-700 border border-gray-300 px-1.5 py-0.5 rounded">
                                        {volumes.looseBottles} btl
                                    </span>
                                )}
                                {volumes.kegs > 0 && (
                                    <span className="bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-0.5 rounded">
                                        {volumes.kegs} {volumes.kegs === 1 ? "keg" : "kegs"}
                                    </span>
                                )}
                            </div>
                        </div>

                        <ul className="divide-y divide-gray-100 border border-gray-200 bg-gray-50/70">
                            {(order.items || []).map((item) => (
                                <li
                                    key={item.id}
                                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                >
                                    <div className="min-w-0">
                                        <p className="font-bold text-brewery-dark truncate">
                                            {item.product?.name || "Unknown product"}
                                        </p>
                                        <p className="text-[11px] text-gray-500 font-medium">
                                            {formatUnitLabel(
                                                item.unitType,
                                                item.quantity,
                                                item.bottlesPerUnit
                                            )}{" "}
                                            × &euro;{Number(item.unitPrice).toFixed(2)}
                                        </p>
                                    </div>
                                    <span className="font-black text-brewery-dark tabular-nums shrink-0">
                                        &euro;{getLineTotal(item).toFixed(2)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* Payment Row */}
                    <div className="border-t border-gray-200 pt-3 flex items-center justify-between gap-2 text-xs">
                        <div>
                            <span className="text-gray-500 block text-[11px] font-bold uppercase">
                                Payment
                                {order.invoiceNumber ? ` · Inv ${order.invoiceNumber}` : ""}
                            </span>
                            <span className="font-black text-sm tabular-nums">
                                &euro;{amountPaid.toFixed(2)}{" "}
                                <span className="text-gray-500 font-normal">
                                    / &euro;{totalAmount.toFixed(2)}
                                </span>
                            </span>
                        </div>

                        <span
                            className={`px-2.5 py-1 rounded font-black text-xs border ${paymentInfo.classes}`}
                        >
                            {order.paymentStatus === "PARTIALLY_PAID"
                                ? `Partial (€${openBalance.toFixed(2)} open)`
                                : paymentInfo.label}
                        </span>
                    </div>

                    {/* Notes */}
                    {order.notes && (
                        <div className="text-xs bg-blue-50 p-2.5 border-l-2 border-blue-600 font-medium text-blue-900">
                            <span className="font-black inline-flex items-center gap-1 mr-1">
                                <FileText className="w-3 h-3" /> Notes:
                            </span>
                            {order.notes}
                        </div>
                    )}
                </div>
            </div>

            {/* Footer Action Bar */}
            <div className="p-4 border-t-2 border-black bg-gray-50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                    {order.status === "PENDING" && (
                        <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleQuickStatus("CONFIRMED")}
                            className="px-3 py-1.5 bg-emerald-700 text-white font-bold text-xs hover:bg-emerald-800 transition-colors flex items-center gap-1 disabled:opacity-50"
                        >
                            <Check className="w-3.5 h-3.5" /> Confirm
                        </button>
                    )}
                    {order.status === "CONFIRMED" && (
                        <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleQuickStatus("DELIVERED")}
                            className="px-3 py-1.5 bg-blue-700 text-white font-bold text-xs hover:bg-blue-800 transition-colors flex items-center gap-1 disabled:opacity-50"
                        >
                            <Truck className="w-3.5 h-3.5" /> Delivered
                        </button>
                    )}
                    {order.status !== "CANCELLED" && order.paymentStatus !== "PAID" && (
                        <button
                            type="button"
                            disabled={actionLoading}
                            onClick={handleMarkPaid}
                            className="px-3 py-1.5 bg-brewery-dark text-white font-bold text-xs hover:bg-brewery-green transition-colors flex items-center gap-1 disabled:opacity-50"
                        >
                            <CreditCard className="w-3.5 h-3.5" /> Mark Paid
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                    <button
                        type="button"
                        onClick={onEdit}
                        className="px-3 py-1.5 border-2 border-black bg-white font-bold text-xs hover:bg-black hover:text-white transition-colors flex items-center gap-1"
                    >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                        type="button"
                        disabled={actionLoading}
                        onClick={handleDelete}
                        aria-label={`Delete order ${order.orderNumber || order.companyName}`}
                        title="Delete order"
                        className="p-1.5 text-gray-400 hover:text-red-600 transition-colors disabled:opacity-50"
                    >
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
            </div>
        </article>
    );
}

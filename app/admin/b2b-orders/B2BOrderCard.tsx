"use client";

import { useState } from "react";
import {
    Calendar,
    Check,
    ChevronDown,
    ChevronUp,
    Edit3,
    Mail,
    MessageSquare,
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
    formatUnitLabel,
    getLineTotal,
    summarizeOrderVolumes,
} from "@/lib/b2bOrderUtils";

interface B2BOrderCardProps {
    order: B2BOrderRecord;
    onEdit: () => void;
    onRefresh: () => void;
}

const STATUS_STYLES: Record<B2BOrderStatusType, { bg: string; text: string; label: string }> = {
    PENDING: { bg: "bg-yellow-100", text: "text-yellow-800", label: "Pending" },
    CONFIRMED: { bg: "bg-green-100", text: "text-green-800", label: "Confirmed" },
    DELIVERED: { bg: "bg-blue-100", text: "text-blue-800", label: "Delivered" },
    CANCELLED: { bg: "bg-red-100", text: "text-red-800", label: "Cancelled" },
};

export default function B2BOrderCard({ order, onEdit, onRefresh }: B2BOrderCardProps) {
    const [isExpanded, setIsExpanded] = useState(false);
    const [actionLoading, setActionLoading] = useState(false);
    const [checkedItems, setCheckedItems] = useState<Set<string>>(new Set());

    const status = STATUS_STYLES[order.status] ?? STATUS_STYLES.PENDING;
    const isDelivery = order.deliveryMethod !== "PICKUP";
    const volumes = summarizeOrderVolumes(order.items || []);

    const orderDate = new Date(order.orderDate).toLocaleDateString("nl-BE", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });

    const deliveryDate = order.deliveryDate
        ? new Date(order.deliveryDate).toLocaleDateString("nl-BE", {
              day: "numeric",
              month: "short",
          })
        : null;

    const volumeParts: string[] = [];
    if (volumes.crates > 0) {
        volumeParts.push(`${volumes.crates} ${volumes.crates === 1 ? "crate" : "crates"}`);
    }
    if (volumes.looseBottles > 0) {
        volumeParts.push(`${volumes.looseBottles} btl`);
    }
    if (volumes.kegs > 0) {
        volumeParts.push(`${volumes.kegs} ${volumes.kegs === 1 ? "keg" : "kegs"}`);
    }
    if (volumes.otherUnits > 0) {
        volumeParts.push(`${volumes.otherUnits} other`);
    }

    const toggleCheck = (id: string) => {
        setCheckedItems((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleStatusChange = async (nextStatus: B2BOrderStatusType) => {
        setActionLoading(true);
        const result = await updateB2BOrder(order.id, { status: nextStatus });
        setActionLoading(false);
        if (!result.success) {
            alert(result.error || "Could not update order status.");
            return;
        }
        onRefresh();
    };

    const handleDelete = async (e: React.MouseEvent) => {
        e.stopPropagation();
        const stockNote = order.stockDeducted
            ? " Deducted product stock will be restored."
            : "";
        if (!confirm(`Delete ${order.orderNumber || order.companyName}?${stockNote}`)) {
            return;
        }
        setActionLoading(true);
        const result = await deleteB2BOrder(order.id);
        setActionLoading(false);
        if (!result.success) {
            alert(result.error || "Could not delete order.");
            return;
        }
        onRefresh();
    };

    const hasContactInfo = Boolean(
        order.contactName || order.email || order.phone || order.vatNumber
    );

    return (
        <article className="bg-white border-2 border-black overflow-hidden shadow-sm">
            {/* Compact Header — tappable to expand */}
            <div
                onClick={() => setIsExpanded((prev) => !prev)}
                className="p-4 cursor-pointer select-none active:bg-gray-50"
            >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs text-gray-500 font-bold uppercase">
                            {order.orderNumber || `#${order.id.slice(0, 8)}`}
                        </span>
                        <span className="text-xs text-gray-400">{orderDate}</span>
                    </div>
                    <span
                        className={`shrink-0 text-xs font-bold px-2.5 py-0.5 rounded-full ${status.bg} ${status.text}`}
                    >
                        {status.label}
                    </span>
                </div>

                <p className="text-base font-black text-brewery-dark leading-tight mb-2">
                    {order.companyName}
                </p>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-gray-600 font-medium">
                    <span className="flex items-center gap-1">
                        {isDelivery ? (
                            <Truck className="h-3.5 w-3.5 text-gray-400" />
                        ) : (
                            <Store className="h-3.5 w-3.5 text-gray-400" />
                        )}
                        {isDelivery ? "Delivery" : "Pickup"}
                        {deliveryDate ? ` · ${deliveryDate}` : ""}
                    </span>

                    {volumeParts.length > 0 && (
                        <>
                            <span className="text-gray-300">·</span>
                            <span className="flex items-center gap-1 font-bold text-brewery-dark">
                                <Package className="h-3.5 w-3.5 text-brewery-green" />
                                {volumeParts.join(" · ")}
                            </span>
                        </>
                    )}

                    {order.notes && (
                        <>
                            <span className="text-gray-300">·</span>
                            <span className="flex items-center gap-1 text-amber-700 font-semibold">
                                <MessageSquare className="h-3.5 w-3.5" />
                                Note
                            </span>
                        </>
                    )}

                    <span className="ml-auto font-black text-brewery-dark text-sm tabular-nums">
                        &euro;{Number(order.totalAmount || 0).toFixed(2)}
                    </span>
                </div>
            </div>

            {/* One-tap quick action when collapsed */}
            {!isExpanded && (order.status === "PENDING" || order.status === "CONFIRMED") && (
                <div className="px-4 pb-3 -mt-1">
                    {order.status === "PENDING" ? (
                        <button
                            type="button"
                            disabled={actionLoading}
                            onClick={(e) => {
                                e.stopPropagation();
                                handleStatusChange("CONFIRMED");
                            }}
                            className="w-full flex items-center justify-center gap-2 py-2.5 bg-brewery-dark text-white font-bold text-sm border-2 border-black hover:bg-brewery-green transition-colors disabled:opacity-50"
                        >
                            <Check className="h-4 w-4" />
                            {actionLoading ? "Updating..." : "Confirm Order"}
                        </button>
                    ) : (
                        <button
                            type="button"
                            disabled={actionLoading}
                            onClick={(e) => {
                                e.stopPropagation();
                                handleStatusChange("DELIVERED");
                            }}
                            className="w-full flex items-center justify-center gap-2 py-2.5 bg-brewery-dark text-white font-bold text-sm border-2 border-black hover:bg-brewery-green transition-colors disabled:opacity-50"
                        >
                            <Truck className="h-4 w-4" />
                            {actionLoading ? "Updating..." : "Mark as Delivered"}
                        </button>
                    )}
                </div>
            )}

            {/* Expand indicator bar */}
            <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                aria-expanded={isExpanded}
                aria-label={isExpanded ? "Collapse order details" : "Expand order details"}
                className="w-full flex items-center justify-center py-1.5 border-t border-gray-100 hover:bg-gray-50 text-gray-400"
            >
                {isExpanded ? (
                    <ChevronUp className="h-4 w-4" />
                ) : (
                    <ChevronDown className="h-4 w-4" />
                )}
            </button>

            {/* Expanded Detail Panel */}
            {isExpanded && (
                <div className="border-t-2 border-black bg-gray-50 p-4 space-y-4">
                    {/* Contact & Delivery Info */}
                    {(hasContactInfo || order.deliveryAddress || deliveryDate) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-white border border-gray-200 p-3">
                            {hasContactInfo && (
                                <div className="space-y-1">
                                    <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">
                                        Contact
                                    </p>
                                    {order.contactName && (
                                        <p className="font-bold text-brewery-dark flex items-center gap-1.5">
                                            <User className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                                            {order.contactName}
                                        </p>
                                    )}
                                    {order.phone && (
                                        <a
                                            href={`tel:${order.phone}`}
                                            className="text-blue-700 font-semibold flex items-center gap-1.5 underline"
                                        >
                                            <Phone className="h-3.5 w-3.5 shrink-0" />
                                            {order.phone}
                                        </a>
                                    )}
                                    {order.email && (
                                        <a
                                            href={`mailto:${order.email}`}
                                            className="text-blue-700 text-xs flex items-center gap-1.5 underline break-all"
                                        >
                                            <Mail className="h-3.5 w-3.5 shrink-0" />
                                            {order.email}
                                        </a>
                                    )}
                                    {order.vatNumber && (
                                        <p className="font-mono text-xs text-gray-500">
                                            VAT: {order.vatNumber}
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="space-y-1">
                                <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">
                                    {isDelivery ? "Delivery" : "Pickup"}
                                </p>
                                <p className="font-bold text-brewery-dark">
                                    {isDelivery
                                        ? order.deliveryAddress || "No address set"
                                        : "Aarschotsesteenweg 179, 3012 Wilsele"}
                                </p>
                                {order.deliveryDate && (
                                    <p className="text-xs text-gray-600 flex items-center gap-1">
                                        <Calendar className="h-3.5 w-3.5 text-gray-400" />
                                        {new Date(order.deliveryDate).toLocaleDateString("nl-BE", {
                                            weekday: "short",
                                            day: "numeric",
                                            month: "short",
                                            year: "numeric",
                                        })}
                                    </p>
                                )}
                                {order.stockDeducted && (
                                    <span className="inline-block text-[10px] font-bold uppercase px-1.5 py-0.5 bg-gray-100 border border-gray-300 text-gray-600 mt-1">
                                        Stock deducted
                                    </span>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Notes */}
                    {order.notes && (
                        <div className="bg-amber-50 border-l-4 border-amber-400 p-3">
                            <p className="text-[11px] font-black uppercase tracking-wider text-amber-800 mb-0.5">
                                Note
                            </p>
                            <p className="text-sm text-gray-800">{order.notes}</p>
                        </div>
                    )}

                    {/* Pick List */}
                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <p className="text-xs font-black uppercase tracking-wider text-gray-400">
                                Pick List ({checkedItems.size}/{order.items.length})
                            </p>
                            {checkedItems.size > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setCheckedItems(new Set())}
                                    className="text-xs text-gray-500 underline"
                                >
                                    Reset
                                </button>
                            )}
                        </div>

                        <div className="space-y-2">
                            {order.items.map((item) => {
                                const isChecked = checkedItems.has(item.id);
                                return (
                                    <label
                                        key={item.id}
                                        className={`flex items-center gap-3 p-3 border-2 cursor-pointer transition-all select-none ${
                                            isChecked
                                                ? "border-green-500 bg-green-50"
                                                : "border-gray-200 bg-white"
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={() => toggleCheck(item.id)}
                                            className="h-6 w-6 rounded border-2 border-gray-400 accent-green-600 shrink-0 cursor-pointer"
                                        />
                                        <div className="flex-1 min-w-0">
                                            <p
                                                className={`font-bold text-sm leading-tight ${
                                                    isChecked
                                                        ? "line-through text-gray-400"
                                                        : "text-gray-900"
                                                }`}
                                            >
                                                {item.product?.name || "Unknown product"}
                                            </p>
                                            <p className="text-xs text-gray-500 mt-0.5">
                                                {formatUnitLabel(
                                                    item.unitType,
                                                    item.quantity,
                                                    item.bottlesPerUnit
                                                )}{" "}
                                                · &euro;{getLineTotal(item).toFixed(2)}
                                            </p>
                                        </div>
                                        <span
                                            className={`text-lg font-black tabular-nums shrink-0 ${
                                                isChecked ? "text-green-600" : "text-brewery-dark"
                                            }`}
                                        >
                                            &times;{item.quantity}
                                            <span className="text-[10px] font-bold uppercase ml-1 text-gray-500">
                                                {item.unitType === "CRATE"
                                                    ? "cr"
                                                    : item.unitType === "KEG"
                                                      ? "keg"
                                                      : item.unitType === "BOTTLE"
                                                        ? "btl"
                                                        : ""}
                                            </span>
                                        </span>
                                    </label>
                                );
                            })}

                            <div className="flex items-center justify-between text-sm font-black text-brewery-dark border-t-2 border-black pt-2">
                                <span>Order Value</span>
                                <span className="tabular-nums">
                                    &euro;{Number(order.totalAmount || 0).toFixed(2)}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Actions */}
                    <div className="space-y-2 pt-1">
                        <select
                            aria-label="Order status"
                            value={order.status}
                            disabled={actionLoading}
                            onChange={(e) =>
                                handleStatusChange(e.target.value as B2BOrderStatusType)
                            }
                            className="w-full border-2 border-black px-3 py-3 text-base sm:text-sm font-bold bg-white focus:outline-none focus:border-brewery-green disabled:opacity-50"
                        >
                            <option value="PENDING">Pending</option>
                            <option value="CONFIRMED">Confirmed</option>
                            <option value="DELIVERED">Delivered</option>
                            <option value="CANCELLED">Cancelled</option>
                        </select>

                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={onEdit}
                                className="flex items-center justify-center gap-2 py-3 border-2 border-black text-sm font-bold bg-white hover:bg-black hover:text-white transition-colors"
                            >
                                <Edit3 className="h-4 w-4" />
                                Edit
                            </button>
                            <button
                                type="button"
                                disabled={actionLoading}
                                onClick={handleDelete}
                                className="flex items-center justify-center gap-2 py-3 border-2 border-red-300 text-sm font-bold text-red-600 bg-red-50 hover:bg-red-100 transition-colors disabled:opacity-50"
                            >
                                <Trash2 className="h-4 w-4" />
                                Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </article>
    );
}

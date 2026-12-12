"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
    AlertTriangle,
    ChevronDown,
    Minus,
    Package,
    Plus,
    Search,
    Store,
    Trash2,
    Truck,
    X,
} from "lucide-react";
import { createB2BOrder, updateB2BOrder } from "@/app/actions/b2bOrderActions";
import {
    BOTTLES_PER_CRATE,
    B2BOrderRecord,
    B2BOrderStatusType,
    B2BProductSummary,
    B2BUnitTypeValue,
    calculateOrderTotal,
    getBottlesPerUnit,
    getDefaultB2BUnitPrice,
    getLineTotal,
    parseProductPrimaryImage,
    summarizeOrderVolumes,
} from "@/lib/b2bOrderUtils";

interface DraftOrderItem {
    key: string;
    productId: string;
    productName: string;
    productCategory: string;
    unitType: B2BUnitTypeValue;
    quantity: number;
    unitPrice: number;
    usingFallbackRetailPrice: boolean;
}

interface B2BOrderModalProps {
    order?: B2BOrderRecord | null;
    products: B2BProductSummary[];
    onClose: () => void;
    onSaved: () => void;
}

function toDateInputValue(value?: string | Date | null): string {
    if (!value) return "";
    const d = new Date(value);
    if (isNaN(d.getTime())) return "";
    return d.toISOString().split("T")[0];
}

export default function B2BOrderModal({
    order,
    products,
    onClose,
    onSaved,
}: B2BOrderModalProps) {
    const isEditing = Boolean(order);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const errorRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    const idPrefix = useId();

    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    // Core customer & fulfillment fields
    const [companyName, setCompanyName] = useState<string>(order?.companyName || "");
    const [contactName, setContactName] = useState<string>(order?.contactName || "");
    const [email, setEmail] = useState<string>(order?.email || "");
    const [phone, setPhone] = useState<string>(order?.phone || "");
    const [vatNumber, setVatNumber] = useState<string>(order?.vatNumber || "");
    const [deliveryMethod, setDeliveryMethod] = useState<"DELIVERY" | "PICKUP">(
        order?.deliveryMethod === "PICKUP" ? "PICKUP" : "DELIVERY"
    );
    const [deliveryAddress, setDeliveryAddress] = useState<string>(order?.deliveryAddress || "");
    const [orderDate, setOrderDate] = useState<string>(
        order?.orderDate ? toDateInputValue(order.orderDate) : toDateInputValue(new Date())
    );
    const [deliveryDate, setDeliveryDate] = useState<string>(toDateInputValue(order?.deliveryDate));
    const [status, setStatus] = useState<B2BOrderStatusType>(order?.status || "CONFIRMED");
    const [deductStock, setDeductStock] = useState<boolean>(
        isEditing ? Boolean(order?.stockDeducted) : true
    );
    const [notes, setNotes] = useState<string>(order?.notes || "");

    // Product picker filters
    const [productSearch, setProductSearch] = useState("");
    const [productCategory, setProductCategory] = useState<string>("ALL");

    // Line items
    const [items, setItems] = useState<DraftOrderItem[]>(() => {
        if (order?.items?.length) {
            return order.items.map((item) => ({
                key: `${item.productId}-${item.unitType}`,
                productId: item.productId,
                productName: item.product?.name || "Unknown product",
                productCategory: item.product?.category || "BEER",
                unitType: item.unitType as B2BUnitTypeValue,
                quantity: item.quantity,
                unitPrice: Number(item.unitPrice),
                usingFallbackRetailPrice: false,
            }));
        }
        return [];
    });

    const hasExistingDetails = Boolean(
        order?.contactName ||
            order?.email ||
            order?.phone ||
            order?.vatNumber ||
            order?.deliveryAddress
    );

    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog && !dialog.open) {
            dialog.showModal();
        }
    }, []);

    const productById = useMemo(() => {
        const map = new Map<string, B2BProductSummary>();
        for (const p of products) {
            map.set(p.id, p);
        }
        return map;
    }, [products]);

    const itemCountByProduct = useMemo(() => {
        const map = new Map<string, { crates: number; bottles: number; kegs: number; units: number }>();
        for (const item of items) {
            const cur = map.get(item.productId) ?? { crates: 0, bottles: 0, kegs: 0, units: 0 };
            if (item.unitType === "CRATE") cur.crates += item.quantity;
            else if (item.unitType === "BOTTLE") cur.bottles += item.quantity;
            else if (item.unitType === "KEG") cur.kegs += item.quantity;
            else cur.units += item.quantity;
            map.set(item.productId, cur);
        }
        return map;
    }, [items]);

    const filteredProducts = useMemo(() => {
        const q = productSearch.trim().toLowerCase();
        return products.filter((p) => {
            if (productCategory !== "ALL" && p.category !== productCategory) return false;
            if (!q) return true;
            return (
                p.name.toLowerCase().includes(q) ||
                (p.style || "").toLowerCase().includes(q) ||
                p.category.toLowerCase().includes(q)
            );
        });
    }, [products, productCategory, productSearch]);

    const totalAmount = useMemo(() => calculateOrderTotal(items), [items]);
    const volumes = useMemo(() => summarizeOrderVolumes(items), [items]);

    const stockWarnings = useMemo(() => {
        if (!deductStock || status === "CANCELLED") return [];

        const requestedByProduct = new Map<string, { bottles: number; kegs: number; name: string }>();
        for (const item of items) {
            const current = requestedByProduct.get(item.productId) ?? {
                bottles: 0,
                kegs: 0,
                name: item.productName,
            };
            if (item.unitType === "KEG") {
                current.kegs += item.quantity;
            } else {
                current.bottles += item.quantity * getBottlesPerUnit(item.unitType);
            }
            requestedByProduct.set(item.productId, current);
        }

        const previouslyDeducted = new Map<string, { bottles: number; kegs: number }>();
        if (isEditing && order?.stockDeducted && Array.isArray(order.items)) {
            for (const oldItem of order.items) {
                const prev = previouslyDeducted.get(oldItem.productId) ?? { bottles: 0, kegs: 0 };
                if (oldItem.unitType === "KEG") {
                    prev.kegs += oldItem.quantity;
                } else {
                    prev.bottles +=
                        oldItem.quantity *
                        (oldItem.bottlesPerUnit || getBottlesPerUnit(oldItem.unitType));
                }
                previouslyDeducted.set(oldItem.productId, prev);
            }
        }

        const warnings: string[] = [];
        for (const [productId, req] of requestedByProduct.entries()) {
            const product = productById.get(productId);
            if (!product) continue;
            const prev = previouslyDeducted.get(productId) ?? { bottles: 0, kegs: 0 };
            const availableBottles = (product.stockCount ?? 0) + prev.bottles;
            const availableKegs = (product.kegStockCount ?? 0) + prev.kegs;

            if (req.bottles > availableBottles) {
                warnings.push(`${req.name}: ${req.bottles} btl ordered (${availableBottles} in stock)`);
            }
            if (req.kegs > availableKegs) {
                warnings.push(`${req.name}: ${req.kegs} kegs ordered (${availableKegs} in stock)`);
            }
        }
        return warnings;
    }, [deductStock, status, items, isEditing, order, productById]);

    const handleAddProduct = (product: B2BProductSummary, unitType: B2BUnitTypeValue) => {
        setFormError(null);
        const key = `${product.id}-${unitType}`;
        setItems((prev) => {
            const existingIndex = prev.findIndex((line) => line.key === key);
            if (existingIndex !== -1) {
                return prev.map((line, idx) =>
                    idx === existingIndex ? { ...line, quantity: line.quantity + 1 } : line
                );
            }

            const defaultPrice = getDefaultB2BUnitPrice(product, unitType);
            const usingFallback =
                unitType !== "KEG" && (product.b2bPrice === null || product.b2bPrice === undefined);

            return [
                ...prev,
                {
                    key,
                    productId: product.id,
                    productName: product.name,
                    productCategory: product.category,
                    unitType,
                    quantity: 1,
                    unitPrice: defaultPrice,
                    usingFallbackRetailPrice: usingFallback,
                },
            ];
        });
    };

    const handleQuantityChange = (key: string, nextQty: number) => {
        if (nextQty <= 0) {
            setItems((prev) => prev.filter((item) => item.key !== key));
            return;
        }
        setItems((prev) =>
            prev.map((item) => (item.key === key ? { ...item, quantity: nextQty } : item))
        );
    };

    const handleUnitPriceChange = (key: string, nextPrice: number) => {
        setItems((prev) =>
            prev.map((item) =>
                item.key === key
                    ? { ...item, unitPrice: isNaN(nextPrice) ? 0 : Math.max(0, nextPrice) }
                    : item
            )
        );
    };

    const handleRemoveItem = (key: string) => {
        setItems((prev) => prev.filter((item) => item.key !== key));
    };

    const requestClose = () => {
        if (dialogRef.current?.open) {
            dialogRef.current.close();
        } else {
            onClose();
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError(null);

        if (!companyName.trim()) {
            setFormError("Please enter a company or venue name.");
            errorRef.current?.focus();
            return;
        }

        if (items.length === 0) {
            setFormError("Add at least one product to this order.");
            errorRef.current?.focus();
            return;
        }

        setSaving(true);

        const payload = {
            companyName: companyName.trim(),
            contactName: contactName.trim() || undefined,
            email: email.trim() || undefined,
            phone: phone.trim() || undefined,
            vatNumber: vatNumber.trim() || undefined,
            deliveryMethod,
            deliveryAddress:
                deliveryMethod === "DELIVERY" ? deliveryAddress.trim() || undefined : undefined,
            orderDate,
            deliveryDate: deliveryDate || null,
            status,
            deductStock,
            notes: notes.trim() || undefined,
            items: items.map((item) => ({
                productId: item.productId,
                unitType: item.unitType,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
            })),
        };

        const result =
            isEditing && order
                ? await updateB2BOrder(order.id, {
                      ...payload,
                      contactName: contactName.trim() || null,
                      email: email.trim() || null,
                      phone: phone.trim() || null,
                      vatNumber: vatNumber.trim() || null,
                      deliveryAddress:
                          deliveryMethod === "DELIVERY" ? deliveryAddress.trim() || null : null,
                      notes: notes.trim() || null,
                  })
                : await createB2BOrder(payload);

        setSaving(false);

        if (result.success) {
            onSaved();
            requestClose();
        } else {
            setFormError(result.error || "Failed to save B2B order.");
            errorRef.current?.focus();
        }
    };

    const unitBadgeStyle = (unitType: B2BUnitTypeValue) => {
        switch (unitType) {
            case "CRATE":
                return "bg-emerald-100 text-emerald-900 border-emerald-400";
            case "KEG":
                return "bg-amber-100 text-amber-900 border-amber-400";
            case "BOTTLE":
                return "bg-gray-100 text-gray-800 border-gray-300";
            default:
                return "bg-blue-50 text-blue-800 border-blue-300";
        }
    };

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            onClose={() => onClose()}
            className="m-0 mt-auto sm:m-auto p-0 bg-transparent w-full max-w-none sm:max-w-2xl max-h-[95dvh] sm:max-h-[90dvh] open:flex flex-col text-black"
        >
            <div className="bg-white border-t-4 sm:border-4 border-black shadow-2xl flex flex-col max-h-[95dvh] sm:max-h-[90dvh] overflow-hidden">
                {/* Sticky Modal Header */}
                <div className="bg-brewery-dark text-white px-4 py-3.5 flex items-center justify-between border-b-2 border-black shrink-0">
                    <div className="min-w-0">
                        <h1 id={titleId} className="text-lg sm:text-xl font-black truncate">
                            {isEditing && order
                                ? `Edit ${order.orderNumber || "B2B Order"}`
                                : "New B2B Order"}
                        </h1>
                    </div>
                    <button
                        type="button"
                        onClick={requestClose}
                        aria-label="Close dialog"
                        className="text-gray-300 hover:text-white p-2 -mr-1 focus-visible:outline-2 focus-visible:outline-brewery-green"
                    >
                        <X className="w-6 h-6" />
                    </button>
                </div>

                {/* Scrollable Form */}
                <form
                    id={`${idPrefix}-form`}
                    onSubmit={handleSubmit}
                    noValidate
                    className="p-4 overflow-y-auto space-y-5 flex-1"
                >
                    {formError && (
                        <div
                            ref={errorRef}
                            tabIndex={-1}
                            role="alert"
                            aria-live="assertive"
                            className="bg-rose-50 border-2 border-rose-600 p-3 text-rose-900 text-sm font-bold flex items-center gap-2 focus:outline-none"
                        >
                            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
                            <span>{formError}</span>
                        </div>
                    )}

                    {/* 1. Customer & Fulfillment Quick Section */}
                    <fieldset className="space-y-3">
                        <legend className="text-xs font-black uppercase tracking-wider text-gray-500">
                            Customer &amp; Delivery
                        </legend>

                        <div>
                            <label
                                htmlFor={`${idPrefix}-company`}
                                className="text-xs font-bold block mb-1"
                            >
                                Company / Venue <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id={`${idPrefix}-company`}
                                name="companyName"
                                type="text"
                                required
                                autoFocus={!isEditing}
                                autoComplete="organization"
                                value={companyName}
                                onChange={(e) => {
                                    setCompanyName(e.target.value);
                                    if (formError) setFormError(null);
                                }}
                                placeholder="e.g. Café De Brouwer"
                                className="w-full border-2 border-black px-3 py-3 font-bold text-base focus:outline-none focus:border-brewery-green"
                            />
                        </div>

                        {/* Delivery / Pickup Segmented Toggle */}
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                aria-pressed={deliveryMethod === "DELIVERY"}
                                onClick={() => setDeliveryMethod("DELIVERY")}
                                className={`flex items-center justify-center gap-2 py-2.5 border-2 font-bold text-sm transition-colors ${
                                    deliveryMethod === "DELIVERY"
                                        ? "bg-black text-white border-black"
                                        : "bg-white text-gray-700 border-gray-300 hover:border-black"
                                }`}
                            >
                                <Truck className="w-4 h-4" />
                                Delivery
                            </button>
                            <button
                                type="button"
                                aria-pressed={deliveryMethod === "PICKUP"}
                                onClick={() => setDeliveryMethod("PICKUP")}
                                className={`flex items-center justify-center gap-2 py-2.5 border-2 font-bold text-sm transition-colors ${
                                    deliveryMethod === "PICKUP"
                                        ? "bg-black text-white border-black"
                                        : "bg-white text-gray-700 border-gray-300 hover:border-black"
                                }`}
                            >
                                <Store className="w-4 h-4" />
                                Pickup
                            </button>
                        </div>

                        {/* Collapsible Extra Customer Details */}
                        <details
                            open={hasExistingDetails}
                            className="border-2 border-gray-200 bg-gray-50/70 group"
                        >
                            <summary className="px-3 py-2.5 text-xs font-bold text-gray-700 cursor-pointer flex items-center justify-between list-none select-none">
                                <span>
                                    Contact, VAT &amp; Address{" "}
                                    <span className="text-gray-400 font-normal">(optional)</span>
                                </span>
                                <ChevronDown className="w-4 h-4 text-gray-500 transition-transform group-open:rotate-180" />
                            </summary>
                            <div className="p-3 pt-1 space-y-3 border-t border-gray-200 bg-white">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label
                                            htmlFor={`${idPrefix}-contact`}
                                            className="text-xs font-bold block mb-1"
                                        >
                                            Contact Person
                                        </label>
                                        <input
                                            id={`${idPrefix}-contact`}
                                            name="contactName"
                                            type="text"
                                            autoComplete="name"
                                            value={contactName}
                                            onChange={(e) => setContactName(e.target.value)}
                                            placeholder="e.g. Jan Peeters"
                                            className="w-full border-2 border-black px-3 py-2.5 font-semibold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            htmlFor={`${idPrefix}-phone`}
                                            className="text-xs font-bold block mb-1"
                                        >
                                            Phone
                                        </label>
                                        <input
                                            id={`${idPrefix}-phone`}
                                            name="phone"
                                            type="tel"
                                            autoComplete="tel"
                                            value={phone}
                                            onChange={(e) => setPhone(e.target.value)}
                                            placeholder="0495 12 34 56"
                                            className="w-full border-2 border-black px-3 py-2.5 font-semibold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label
                                            htmlFor={`${idPrefix}-email`}
                                            className="text-xs font-bold block mb-1"
                                        >
                                            Email
                                        </label>
                                        <input
                                            id={`${idPrefix}-email`}
                                            name="email"
                                            type="email"
                                            autoComplete="email"
                                            autoCorrect="off"
                                            autoCapitalize="none"
                                            spellCheck={false}
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            placeholder="orders@venue.be"
                                            className="w-full border-2 border-black px-3 py-2.5 font-semibold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            htmlFor={`${idPrefix}-vat`}
                                            className="text-xs font-bold block mb-1"
                                        >
                                            VAT Number
                                        </label>
                                        <input
                                            id={`${idPrefix}-vat`}
                                            name="vatNumber"
                                            type="text"
                                            autoCorrect="off"
                                            autoCapitalize="characters"
                                            spellCheck={false}
                                            value={vatNumber}
                                            onChange={(e) => setVatNumber(e.target.value)}
                                            placeholder="BE0123.456.789"
                                            className="w-full border-2 border-black px-3 py-2.5 font-semibold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                        />
                                    </div>
                                </div>

                                {deliveryMethod === "DELIVERY" && (
                                    <div>
                                        <label
                                            htmlFor={`${idPrefix}-address`}
                                            className="text-xs font-bold block mb-1"
                                        >
                                            Delivery Address
                                        </label>
                                        <textarea
                                            id={`${idPrefix}-address`}
                                            name="deliveryAddress"
                                            rows={2}
                                            autoComplete="street-address"
                                            value={deliveryAddress}
                                            onChange={(e) => setDeliveryAddress(e.target.value)}
                                            placeholder="Street, number, postal code, city"
                                            className="w-full border-2 border-black px-3 py-2 font-medium text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                        />
                                    </div>
                                )}
                            </div>
                        </details>
                    </fieldset>

                    {/* 2. Product Catalog Picker */}
                    <fieldset className="space-y-3">
                        <legend className="text-xs font-black uppercase tracking-wider text-gray-500">
                            Add Products (1 crate = {BOTTLES_PER_CRATE} bottles)
                        </legend>

                        {/* Search + scrollable category pills */}
                        <div className="space-y-2">
                            <div className="relative">
                                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="search"
                                    aria-label="Filter site products"
                                    placeholder="Filter products..."
                                    value={productSearch}
                                    onChange={(e) => setProductSearch(e.target.value)}
                                    className="w-full pl-9 pr-3 py-2.5 border-2 border-black text-base sm:text-sm font-semibold focus:outline-none focus:border-brewery-green"
                                />
                            </div>

                            <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
                                {[
                                    { key: "ALL", label: "All" },
                                    { key: "BEER", label: "Beers" },
                                    { key: "GIFTBOX", label: "Giftboxes" },
                                    { key: "GLASS", label: "Glassware" },
                                    { key: "MERCH", label: "Merch" },
                                ].map((cat) => (
                                    <button
                                        key={cat.key}
                                        type="button"
                                        onClick={() => setProductCategory(cat.key)}
                                        className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border-2 transition-colors ${
                                            productCategory === cat.key
                                                ? "bg-black text-white border-black"
                                                : "bg-white text-gray-700 border-gray-300"
                                        }`}
                                    >
                                        {cat.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Product List */}
                        <div className="border-2 border-black divide-y divide-gray-200 max-h-64 overflow-y-auto bg-white">
                            {filteredProducts.length === 0 ? (
                                <div className="p-5 text-center text-sm text-gray-500 font-semibold">
                                    No products match your filter.
                                </div>
                            ) : (
                                filteredProducts.map((product) => {
                                    const imgSrc = parseProductPrimaryImage(product.images);
                                    const isBeer = product.category === "BEER";
                                    const bottlePrice = getDefaultB2BUnitPrice(product, "BOTTLE");
                                    const cratePrice = getDefaultB2BUnitPrice(product, "CRATE");
                                    const availableCrates = Math.floor(
                                        (product.stockCount ?? 0) / BOTTLES_PER_CRATE
                                    );
                                    const inOrder = itemCountByProduct.get(product.id);

                                    const inOrderParts: string[] = [];
                                    if (inOrder?.crates) inOrderParts.push(`${inOrder.crates} cr`);
                                    if (inOrder?.bottles) inOrderParts.push(`${inOrder.bottles} btl`);
                                    if (inOrder?.kegs) inOrderParts.push(`${inOrder.kegs} keg`);
                                    if (inOrder?.units) inOrderParts.push(`${inOrder.units}×`);

                                    return (
                                        <div key={product.id} className="p-3 space-y-2.5">
                                            <div className="flex items-center gap-3">
                                                <div className="relative w-10 h-10 border border-black bg-gray-100 shrink-0 overflow-hidden">
                                                    <Image
                                                        src={imgSrc}
                                                        alt={product.name}
                                                        fill
                                                        className="object-cover"
                                                    />
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <p className="font-black text-sm text-brewery-dark truncate">
                                                            {product.name}
                                                        </p>
                                                        {inOrderParts.length > 0 && (
                                                            <span className="shrink-0 text-[11px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-400">
                                                                {inOrderParts.join(" + ")}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-gray-500 font-medium">
                                                        &euro;{bottlePrice.toFixed(2)}
                                                        {isBeer
                                                            ? `/btl · €${cratePrice.toFixed(2)}/crate · ${product.stockCount ?? 0} btl (${availableCrates} cr)`
                                                            : ` · Stock: ${product.stockCount ?? 0}`}
                                                    </p>
                                                </div>
                                            </div>

                                            {/* Full-tap-target action buttons */}
                                            {isBeer ? (
                                                <div className="grid grid-cols-3 gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleAddProduct(product, "CRATE")
                                                        }
                                                        className="min-h-11 px-2 py-2 bg-brewery-dark text-white font-black text-xs border-2 border-black active:bg-brewery-green hover:bg-brewery-green transition-colors flex items-center justify-center gap-1"
                                                    >
                                                        <Package className="w-3.5 h-3.5 shrink-0" />
                                                        + Crate ({BOTTLES_PER_CRATE})
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleAddProduct(product, "BOTTLE")
                                                        }
                                                        className="min-h-11 px-2 py-2 bg-white text-brewery-dark font-bold text-xs border-2 border-black active:bg-gray-100 hover:bg-gray-100 transition-colors flex items-center justify-center gap-1"
                                                    >
                                                        <Plus className="w-3.5 h-3.5 shrink-0" />
                                                        Bottle
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleAddProduct(product, "KEG")
                                                        }
                                                        className="min-h-11 px-2 py-2 bg-amber-50 text-amber-900 font-bold text-xs border-2 border-amber-400 active:bg-amber-100 hover:bg-amber-100 transition-colors flex items-center justify-center gap-1"
                                                    >
                                                        <Plus className="w-3.5 h-3.5 shrink-0" />
                                                        Keg
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => handleAddProduct(product, "UNIT")}
                                                    className="w-full min-h-10 px-3 py-2 bg-brewery-dark text-white font-black text-xs border-2 border-black hover:bg-brewery-green transition-colors flex items-center justify-center gap-1"
                                                >
                                                    <Plus className="w-3.5 h-3.5" />
                                                    Add to Order
                                                </button>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </fieldset>

                    {/* 3. Selected Order Items */}
                    <fieldset className="space-y-2.5">
                        <legend className="text-xs font-black uppercase tracking-wider text-gray-500">
                            Order Items ({items.length})
                        </legend>

                        {items.length === 0 ? (
                            <div className="border-2 border-dashed border-gray-300 bg-gray-50 p-4 text-center text-xs text-gray-500 font-semibold">
                                Tap <span className="font-black text-brewery-dark">+ Crate (24)</span>{" "}
                                or <span className="font-black text-brewery-dark">+ Bottle</span>{" "}
                                above to build the order.
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {items.map((item) => {
                                    const isCrate = item.unitType === "CRATE";
                                    const totalBottles = item.quantity * BOTTLES_PER_CRATE;

                                    return (
                                        <div
                                            key={item.key}
                                            className="border-2 border-black bg-white p-3 space-y-2.5"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="font-black text-sm text-brewery-dark">
                                                            {item.productName}
                                                        </span>
                                                        <span
                                                            className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded border ${unitBadgeStyle(
                                                                item.unitType
                                                            )}`}
                                                        >
                                                            {isCrate
                                                                ? `Crate · ${BOTTLES_PER_CRATE} btl`
                                                                : item.unitType}
                                                        </span>
                                                    </div>
                                                    {isCrate && (
                                                        <p className="text-xs font-bold text-emerald-700 mt-0.5">
                                                            = {totalBottles} bottles
                                                        </p>
                                                    )}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveItem(item.key)}
                                                    aria-label={`Remove ${item.productName}`}
                                                    className="p-1.5 -mr-1 text-gray-400 hover:text-rose-600"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </div>

                                            <div className="flex items-center justify-between gap-2">
                                                {/* Stepper */}
                                                <div className="flex items-center border-2 border-black bg-white">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleQuantityChange(
                                                                item.key,
                                                                item.quantity - 1
                                                            )
                                                        }
                                                        aria-label={`Decrease quantity of ${item.productName}`}
                                                        className="w-10 h-10 flex items-center justify-center hover:bg-gray-100 active:bg-gray-200"
                                                    >
                                                        <Minus className="w-4 h-4" />
                                                    </button>
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        step={1}
                                                        inputMode="numeric"
                                                        aria-label={`Quantity for ${item.productName} (${item.unitType})`}
                                                        value={item.quantity}
                                                        onChange={(e) =>
                                                            handleQuantityChange(
                                                                item.key,
                                                                parseInt(e.target.value, 10) || 1
                                                            )
                                                        }
                                                        className="w-12 h-10 text-center font-black text-base border-x-2 border-black focus:outline-none tabular-nums"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleQuantityChange(
                                                                item.key,
                                                                item.quantity + 1
                                                            )
                                                        }
                                                        aria-label={`Increase quantity of ${item.productName}`}
                                                        className="w-10 h-10 flex items-center justify-center hover:bg-gray-100 active:bg-gray-200"
                                                    >
                                                        <Plus className="w-4 h-4" />
                                                    </button>
                                                </div>

                                                {/* Editable Unit Price */}
                                                <div className="flex items-center gap-1">
                                                    <span className="text-xs font-bold text-gray-400">
                                                        &euro;
                                                    </span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        step="0.01"
                                                        inputMode="decimal"
                                                        aria-label={`Unit price for ${item.productName} (${item.unitType})`}
                                                        value={item.unitPrice}
                                                        onChange={(e) =>
                                                            handleUnitPriceChange(
                                                                item.key,
                                                                parseFloat(e.target.value)
                                                            )
                                                        }
                                                        className="w-20 h-10 border-2 border-black px-2 font-bold text-sm text-right tabular-nums focus:outline-none focus:border-brewery-green"
                                                    />
                                                </div>

                                                {/* Line Total */}
                                                <span className="font-black text-sm tabular-nums text-brewery-dark min-w-[4.5rem] text-right">
                                                    &euro;{getLineTotal(item).toFixed(2)}
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {/* Stock deduction checkbox */}
                        <div className="bg-gray-50 border border-gray-300 p-3 space-y-2">
                            <div className="flex items-center gap-3">
                                <input
                                    id={`${idPrefix}-deduct-stock`}
                                    name="deductStock"
                                    type="checkbox"
                                    checked={deductStock}
                                    onChange={(e) => setDeductStock(e.target.checked)}
                                    className="w-5 h-5 accent-brewery-green cursor-pointer shrink-0"
                                />
                                <label
                                    htmlFor={`${idPrefix}-deduct-stock`}
                                    className="text-xs sm:text-sm font-bold cursor-pointer"
                                >
                                    Deduct from product stock (24 btl / crate)
                                </label>
                            </div>

                            {stockWarnings.length > 0 && (
                                <div className="bg-amber-50 border border-amber-400 p-2 text-xs text-amber-900 space-y-0.5">
                                    <p className="font-black flex items-center gap-1">
                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                                        Low stock notice (order can still be saved):
                                    </p>
                                    {stockWarnings.map((warning, idx) => (
                                        <p key={idx} className="pl-4 font-medium">
                                            {warning}
                                        </p>
                                    ))}
                                </div>
                            )}
                        </div>
                    </fieldset>

                    {/* 4. Dates, Status & Notes */}
                    <fieldset className="space-y-3">
                        <legend className="text-xs font-black uppercase tracking-wider text-gray-500">
                            Schedule &amp; Notes
                        </legend>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label
                                    htmlFor={`${idPrefix}-delivery-date`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    Delivery Date
                                </label>
                                <input
                                    id={`${idPrefix}-delivery-date`}
                                    name="deliveryDate"
                                    type="date"
                                    value={deliveryDate}
                                    onChange={(e) => setDeliveryDate(e.target.value)}
                                    className="w-full border-2 border-black px-2.5 py-2.5 font-bold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor={`${idPrefix}-status`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    Status
                                </label>
                                <select
                                    id={`${idPrefix}-status`}
                                    name="status"
                                    value={status}
                                    onChange={(e) =>
                                        setStatus(e.target.value as B2BOrderStatusType)
                                    }
                                    className="w-full border-2 border-black px-2.5 py-2.5 font-bold text-base sm:text-sm bg-white focus:outline-none focus:border-brewery-green"
                                >
                                    <option value="PENDING">Pending</option>
                                    <option value="CONFIRMED">Confirmed</option>
                                    <option value="DELIVERED">Delivered</option>
                                    <option value="CANCELLED">Cancelled</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label
                                htmlFor={`${idPrefix}-order-date`}
                                className="text-xs font-bold block mb-1"
                            >
                                Order Date
                            </label>
                            <input
                                id={`${idPrefix}-order-date`}
                                name="orderDate"
                                type="date"
                                required
                                value={orderDate}
                                onChange={(e) => setOrderDate(e.target.value)}
                                className="w-full border-2 border-black px-2.5 py-2.5 font-bold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                            />
                        </div>

                        <div>
                            <label
                                htmlFor={`${idPrefix}-notes`}
                                className="text-xs font-bold block mb-1"
                            >
                                Notes
                            </label>
                            <textarea
                                id={`${idPrefix}-notes`}
                                name="notes"
                                rows={2}
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="Empty crate returns, delivery timing..."
                                className="w-full border-2 border-black p-2.5 text-base sm:text-sm font-medium focus:outline-none focus:border-brewery-green"
                            />
                        </div>
                    </fieldset>
                </form>

                {/* Sticky Bottom Action Bar (Thumb-friendly) */}
                <div className="border-t-2 border-black bg-white px-4 py-3 shrink-0 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-gray-600">
                        <span>
                            {volumes.crates > 0 &&
                                `${volumes.crates} ${volumes.crates === 1 ? "crate" : "crates"} · `}
                            {volumes.totalBottles > 0 && `${volumes.totalBottles} btl`}
                            {volumes.kegs > 0 &&
                                `${volumes.totalBottles > 0 ? " · " : ""}${volumes.kegs} kegs`}
                            {items.length === 0 && "No items yet"}
                        </span>
                        <span className="text-base font-black text-brewery-dark tabular-nums">
                            &euro;{totalAmount.toFixed(2)}
                        </span>
                    </div>

                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={requestClose}
                            className="px-4 py-3 border-2 border-black font-bold text-sm hover:bg-gray-100 transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form={`${idPrefix}-form`}
                            disabled={saving}
                            className="flex-1 py-3 bg-brewery-dark text-white font-black text-sm border-2 border-black hover:bg-brewery-green transition-colors disabled:bg-gray-400 disabled:border-gray-400"
                        >
                            {saving
                                ? "Saving..."
                                : isEditing
                                  ? "Save Changes"
                                  : "Record B2B Order"}
                        </button>
                    </div>
                </div>
            </div>
        </dialog>
    );
}

"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
    AlertTriangle,
    Beer,
    Building2,
    Calendar,
    CreditCard,
    Minus,
    Package,
    Plus,
    Search,
    Trash2,
    Truck,
    X,
} from "lucide-react";
import { createB2BOrder, updateB2BOrder } from "@/app/actions/b2bOrderActions";
import {
    BOTTLES_PER_CRATE,
    B2BOrderRecord,
    B2BOrderStatusType,
    B2BPaymentStatusType,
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

    // Business / Customer Details
    const [companyName, setCompanyName] = useState<string>(order?.companyName || "");
    const [contactName, setContactName] = useState<string>(order?.contactName || "");
    const [email, setEmail] = useState<string>(order?.email || "");
    const [phone, setPhone] = useState<string>(order?.phone || "");
    const [vatNumber, setVatNumber] = useState<string>(order?.vatNumber || "");

    // Delivery & Status
    const [deliveryMethod, setDeliveryMethod] = useState<"DELIVERY" | "PICKUP">(
        order?.deliveryMethod === "PICKUP" ? "PICKUP" : "DELIVERY"
    );
    const [deliveryAddress, setDeliveryAddress] = useState<string>(order?.deliveryAddress || "");
    const [orderDate, setOrderDate] = useState<string>(
        order?.orderDate ? toDateInputValue(order.orderDate) : toDateInputValue(new Date())
    );
    const [deliveryDate, setDeliveryDate] = useState<string>(toDateInputValue(order?.deliveryDate));
    const [status, setStatus] = useState<B2BOrderStatusType>(order?.status || "CONFIRMED");

    // Payment & Stock
    const [paymentStatus, setPaymentStatus] = useState<B2BPaymentStatusType>(
        order?.paymentStatus || "UNPAID"
    );
    const [paymentMethod, setPaymentMethod] = useState<string>(
        order?.paymentMethod || "BANK_TRANSFER"
    );
    const [invoiceNumber, setInvoiceNumber] = useState<string>(order?.invoiceNumber || "");
    const [amountPaid, setAmountPaid] = useState<number>(Number(order?.amountPaid ?? 0));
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

    // Open native modal dialog on mount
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
    const openBalance = Math.max(0, Number((totalAmount - amountPaid).toFixed(2)));

    // Compute per-product stock warnings when deductStock is enabled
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

        // If editing an already-deducted order, add back its previously deducted amounts when estimating available stock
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
                warnings.push(
                    `${req.name}: ordering ${req.bottles} bottles (${availableBottles} in stock)`
                );
            }
            if (req.kegs > availableKegs) {
                warnings.push(`${req.name}: ordering ${req.kegs} kegs (${availableKegs} in stock)`);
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

    const handleMarkFullPayment = () => {
        setAmountPaid(totalAmount);
        setPaymentStatus("PAID");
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
            setFormError("Please enter a company or customer name.");
            errorRef.current?.focus();
            return;
        }

        if (items.length === 0) {
            setFormError("Add at least one product (bottle, crate, or keg) to this order.");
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
            paymentStatus,
            paymentMethod: paymentMethod || null,
            invoiceNumber: invoiceNumber.trim() || null,
            amountPaid: Number(amountPaid) || 0,
            deductStock,
            notes: notes.trim() || undefined,
            items: items.map((item) => ({
                productId: item.productId,
                unitType: item.unitType,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
            })),
        };

        const result = isEditing && order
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
            className="m-auto p-0 bg-transparent w-[calc(100%-1.5rem)] max-w-4xl max-h-[92dvh] open:flex flex-col text-black"
        >
            <div className="bg-white border-4 border-black shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden">
                {/* Modal Header */}
                <div className="bg-brewery-dark text-white px-6 py-5 flex items-center justify-between border-b-2 border-black shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="bg-brewery-green/20 p-2 text-brewery-green shrink-0">
                            <Building2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                            <h1 id={titleId} className="text-xl sm:text-2xl font-black truncate">
                                {isEditing && order
                                    ? `Edit B2B Order ${order.orderNumber || ""}`
                                    : "Record New B2B Order"}
                            </h1>
                            <p className="text-xs text-gray-300 mt-0.5">
                                Add site products per crate ({BOTTLES_PER_CRATE} bottles), bottle, or
                                keg
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={requestClose}
                        aria-label="Close dialog"
                        className="text-gray-300 hover:text-white p-2 focus-visible:outline-2 focus-visible:outline-brewery-green"
                    >
                        <X className="w-6 h-6" />
                    </button>
                </div>

                {/* Form Body */}
                <form
                    onSubmit={handleSubmit}
                    noValidate
                    className="p-6 overflow-y-auto space-y-6 flex-1"
                >
                    {/* Validation Error Banner */}
                    {formError && (
                        <div
                            ref={errorRef}
                            tabIndex={-1}
                            role="alert"
                            aria-live="assertive"
                            className="bg-rose-50 border-2 border-rose-600 p-4 text-rose-900 text-sm font-bold flex items-center gap-2 focus:outline-none"
                        >
                            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
                            <span>{formError}</span>
                        </div>
                    )}

                    {/* Section 1: Business & Contact Details */}
                    <fieldset className="border-2 border-black p-4 space-y-4">
                        <legend className="px-2 font-black text-xs uppercase tracking-wider text-brewery-dark flex items-center gap-1.5">
                            <Building2 className="w-4 h-4 text-brewery-green" />
                            Business Customer
                        </legend>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label
                                    htmlFor={`${idPrefix}-company`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    Company / Venue Name <span aria-hidden="true">*</span>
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
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                />
                            </div>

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
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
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
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor={`${idPrefix}-vat`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    VAT Number (BTW)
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
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                />
                            </div>
                        </div>
                    </fieldset>

                    {/* Section 2: Product Selector & Order Items */}
                    <fieldset className="border-2 border-black p-4 space-y-4">
                        <legend className="px-2 font-black text-xs uppercase tracking-wider text-brewery-dark flex items-center gap-1.5">
                            <Beer className="w-4 h-4 text-brewery-green" />
                            Products &amp; Crates ({BOTTLES_PER_CRATE} bottles / crate)
                        </legend>

                        {/* Product Catalog Picker Controls */}
                        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                            <div className="flex flex-wrap gap-1.5">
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
                                        className={`px-3 py-1.5 text-xs font-black uppercase border-2 transition-colors ${
                                            productCategory === cat.key
                                                ? "bg-black text-white border-black"
                                                : "bg-white text-gray-700 border-gray-300 hover:border-black"
                                        }`}
                                    >
                                        {cat.label}
                                    </button>
                                ))}
                            </div>

                            <div className="relative sm:w-60">
                                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="search"
                                    aria-label="Filter site products"
                                    placeholder="Filter products..."
                                    value={productSearch}
                                    onChange={(e) => setProductSearch(e.target.value)}
                                    className="w-full pl-9 pr-3 py-1.5 border-2 border-black text-sm font-semibold focus:outline-none focus:border-brewery-green"
                                />
                            </div>
                        </div>

                        {/* Site Product Catalog List */}
                        <div className="border-2 border-gray-200 max-h-64 overflow-y-auto divide-y divide-gray-200 bg-gray-50/50">
                            {filteredProducts.length === 0 ? (
                                <div className="p-6 text-center text-sm text-gray-500 font-semibold">
                                    No products match your filter.
                                </div>
                            ) : (
                                filteredProducts.map((product) => {
                                    const imgSrc = parseProductPrimaryImage(product.images);
                                    const isBeer = product.category === "BEER";
                                    const bottlePrice = getDefaultB2BUnitPrice(product, "BOTTLE");
                                    const cratePrice = getDefaultB2BUnitPrice(product, "CRATE");
                                    const hasB2BPrice =
                                        product.b2bPrice !== null && product.b2bPrice !== undefined;
                                    const availableCrates = Math.floor(
                                        (product.stockCount ?? 0) / BOTTLES_PER_CRATE
                                    );

                                    return (
                                        <div
                                            key={product.id}
                                            className="p-3 bg-white hover:bg-brewery-green/5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="relative w-11 h-11 border border-black bg-gray-100 shrink-0 overflow-hidden">
                                                    <Image
                                                        src={imgSrc}
                                                        alt={product.name}
                                                        fill
                                                        className="object-cover"
                                                    />
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <p className="font-black text-sm text-brewery-dark truncate">
                                                            {product.name}
                                                        </p>
                                                        {product.isHidden && (
                                                            <span className="text-[10px] font-bold px-1.5 py-0.5 bg-gray-100 text-gray-500 border border-gray-300">
                                                                Hidden
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500 font-medium mt-0.5">
                                                        <span
                                                            className={
                                                                hasB2BPrice
                                                                    ? "text-emerald-700 font-bold"
                                                                    : "text-gray-700 font-semibold"
                                                            }
                                                        >
                                                            &euro;{bottlePrice.toFixed(2)}
                                                            {isBeer ? "/btl" : ""}
                                                            {!hasB2BPrice ? " (retail)" : " B2B"}
                                                        </span>
                                                        {isBeer && (
                                                            <>
                                                                <span>·</span>
                                                                <span className="text-brewery-dark font-bold">
                                                                    &euro;{cratePrice.toFixed(2)}/crate
                                                                </span>
                                                            </>
                                                        )}
                                                        <span>·</span>
                                                        <span>
                                                            Stock: {product.stockCount ?? 0}
                                                            {isBeer
                                                                ? ` (${availableCrates} ${availableCrates === 1 ? "crate" : "crates"})`
                                                                : ""}
                                                        </span>
                                                        {isBeer &&
                                                            ((product.kegStockCount ?? 0) > 0 ||
                                                                product.kegPrice) && (
                                                                <>
                                                                    <span>·</span>
                                                                    <span className="text-amber-800 font-semibold">
                                                                        {product.kegStockCount ?? 0} kegs
                                                                        {product.kegPrice
                                                                            ? ` (€${Number(product.kegPrice).toFixed(2)})`
                                                                            : ""}
                                                                    </span>
                                                                </>
                                                            )}
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Quick Add Buttons */}
                                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                                {isBeer ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleAddProduct(product, "CRATE")
                                                            }
                                                            className="px-3 py-2 bg-brewery-dark text-white font-black text-xs border-2 border-black hover:bg-brewery-green transition-colors flex items-center gap-1"
                                                        >
                                                            <Package className="w-3.5 h-3.5" />
                                                            + Crate ({BOTTLES_PER_CRATE})
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleAddProduct(product, "BOTTLE")
                                                            }
                                                            className="px-2.5 py-2 bg-white text-brewery-dark font-bold text-xs border-2 border-black hover:bg-gray-100 transition-colors flex items-center gap-1"
                                                        >
                                                            <Plus className="w-3.5 h-3.5" />
                                                            Bottle
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleAddProduct(product, "KEG")
                                                            }
                                                            className="px-2.5 py-2 bg-amber-50 text-amber-900 font-bold text-xs border-2 border-amber-400 hover:bg-amber-100 transition-colors flex items-center gap-1"
                                                        >
                                                            <Plus className="w-3.5 h-3.5" />
                                                            Keg
                                                        </button>
                                                    </>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleAddProduct(product, "UNIT")
                                                        }
                                                        className="px-3 py-2 bg-brewery-dark text-white font-black text-xs border-2 border-black hover:bg-brewery-green transition-colors flex items-center gap-1"
                                                    >
                                                        <Plus className="w-3.5 h-3.5" />
                                                        Add
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        {/* Added Order Line Items */}
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-black uppercase tracking-wider text-gray-600">
                                    Selected Order Items ({items.length})
                                </span>
                                {items.length > 0 && (
                                    <span className="text-xs font-bold text-gray-600">
                                        {volumes.crates > 0 &&
                                            `${volumes.crates} ${volumes.crates === 1 ? "crate" : "crates"} · `}
                                        {volumes.totalBottles > 0 &&
                                            `${volumes.totalBottles} total bottles`}
                                        {volumes.kegs > 0 &&
                                            `${volumes.totalBottles > 0 ? " · " : ""}${volumes.kegs} ${volumes.kegs === 1 ? "keg" : "kegs"}`}
                                        {volumes.otherUnits > 0 &&
                                            `${volumes.totalBottles > 0 || volumes.kegs > 0 ? " · " : ""}${volumes.otherUnits} other`}
                                    </span>
                                )}
                            </div>

                            {items.length === 0 ? (
                                <div className="border-2 border-dashed border-gray-300 bg-gray-50 p-6 text-center text-sm text-gray-500 font-semibold">
                                    No items added yet. Click{" "}
                                    <span className="font-black text-brewery-dark">
                                        + Crate ({BOTTLES_PER_CRATE})
                                    </span>{" "}
                                    or{" "}
                                    <span className="font-black text-brewery-dark">+ Bottle</span>{" "}
                                    above to add products to this order.
                                </div>
                            ) : (
                                <div className="border-2 border-black divide-y divide-gray-200 bg-white">
                                    {items.map((item) => {
                                        const isCrate = item.unitType === "CRATE";
                                        const totalBottles = item.quantity * BOTTLES_PER_CRATE;
                                        const perBottleEquivalent = isCrate
                                            ? (item.unitPrice / BOTTLES_PER_CRATE).toFixed(2)
                                            : null;

                                        return (
                                            <div
                                                key={item.key}
                                                className="p-3 flex flex-col sm:flex-row sm:items-center gap-3 justify-between"
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="font-black text-sm text-brewery-dark">
                                                            {item.productName}
                                                        </span>
                                                        <span
                                                            className={`text-[10px] font-black uppercase px-2 py-0.5 rounded border ${unitBadgeStyle(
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
                                                            = {totalBottles} bottles (
                                                            &euro;{perBottleEquivalent}/btl)
                                                        </p>
                                                    )}
                                                    {item.usingFallbackRetailPrice && (
                                                        <p className="text-[11px] text-amber-700 mt-0.5">
                                                            No B2B price set on product — defaulted to
                                                            retail price (editable)
                                                        </p>
                                                    )}
                                                </div>

                                                {/* Quantity stepper, editable unit price, line total */}
                                                <div className="flex flex-wrap items-center gap-3 shrink-0">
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
                                                            className="p-2 hover:bg-gray-100"
                                                        >
                                                            <Minus className="w-3.5 h-3.5" />
                                                        </button>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            step={1}
                                                            aria-label={`Quantity for ${item.productName} (${item.unitType})`}
                                                            value={item.quantity}
                                                            onChange={(e) =>
                                                                handleQuantityChange(
                                                                    item.key,
                                                                    parseInt(e.target.value, 10) || 1
                                                                )
                                                            }
                                                            className="w-14 text-center font-black text-sm py-1.5 border-x-2 border-black focus:outline-none tabular-nums"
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
                                                            className="p-2 hover:bg-gray-100"
                                                        >
                                                            <Plus className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>

                                                    <div className="flex items-center gap-1">
                                                        <span className="text-xs font-bold text-gray-500">
                                                            &euro;
                                                        </span>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            step="0.01"
                                                            aria-label={`Unit price for ${item.productName} (${item.unitType})`}
                                                            value={item.unitPrice}
                                                            onChange={(e) =>
                                                                handleUnitPriceChange(
                                                                    item.key,
                                                                    parseFloat(e.target.value)
                                                                )
                                                            }
                                                            className="w-24 border-2 border-black px-2 py-1.5 font-bold text-sm text-right tabular-nums focus:outline-none focus:border-brewery-green"
                                                        />
                                                    </div>

                                                    <span className="w-20 text-right font-black text-sm tabular-nums text-brewery-dark">
                                                        &euro;{getLineTotal(item).toFixed(2)}
                                                    </span>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemoveItem(item.key)}
                                                        aria-label={`Remove ${item.productName}`}
                                                        className="p-1.5 text-gray-400 hover:text-rose-600 transition-colors"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}

                                    {/* Order Total Bar */}
                                    <div className="p-3 bg-gray-50 flex items-center justify-between font-black text-base text-brewery-dark">
                                        <span>Order Total</span>
                                        <span className="text-lg tabular-nums">
                                            &euro;{totalAmount.toFixed(2)}
                                        </span>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Stock Deduction Toggle */}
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
                                    className="text-sm font-bold cursor-pointer"
                                >
                                    Deduct ordered quantities from product inventory
                                    <span className="block text-xs font-normal text-gray-500">
                                        Each crate deducts {BOTTLES_PER_CRATE} bottles from bottle
                                        stock; kegs deduct from keg stock.
                                    </span>
                                </label>
                            </div>

                            {stockWarnings.length > 0 && (
                                <div className="bg-amber-50 border border-amber-400 p-2.5 text-xs text-amber-900 space-y-1">
                                    <p className="font-black flex items-center gap-1.5">
                                        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                                        Stock notice (order can still be recorded; stock floors at 0):
                                    </p>
                                    <ul className="list-disc pl-5 space-y-0.5 font-medium">
                                        {stockWarnings.map((warning, idx) => (
                                            <li key={idx}>{warning}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                    </fieldset>

                    {/* Section 3: Delivery & Status */}
                    <fieldset className="border-2 border-black p-4 space-y-4">
                        <legend className="px-2 font-black text-xs uppercase tracking-wider text-brewery-dark flex items-center gap-1.5">
                            <Truck className="w-4 h-4 text-brewery-green" />
                            Fulfillment &amp; Dates
                        </legend>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor={`${idPrefix}-delivery-date`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    Delivery / Pickup Date
                                </label>
                                <input
                                    id={`${idPrefix}-delivery-date`}
                                    name="deliveryDate"
                                    type="date"
                                    value={deliveryDate}
                                    onChange={(e) => setDeliveryDate(e.target.value)}
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm focus:outline-none focus:border-brewery-green"
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor={`${idPrefix}-status`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    Order Status
                                </label>
                                <select
                                    id={`${idPrefix}-status`}
                                    name="status"
                                    value={status}
                                    onChange={(e) =>
                                        setStatus(e.target.value as B2BOrderStatusType)
                                    }
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm bg-white focus:outline-none focus:border-brewery-green"
                                >
                                    <option value="PENDING">Pending</option>
                                    <option value="CONFIRMED">Confirmed</option>
                                    <option value="DELIVERED">Delivered</option>
                                    <option value="CANCELLED">Cancelled</option>
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                            <div>
                                <span className="text-xs font-bold block mb-2">
                                    Fulfillment Method
                                </span>
                                <div className="flex gap-4">
                                    <label className="flex items-center gap-2 cursor-pointer font-bold text-sm">
                                        <input
                                            type="radio"
                                            name="deliveryMethod"
                                            value="DELIVERY"
                                            checked={deliveryMethod === "DELIVERY"}
                                            onChange={() => setDeliveryMethod("DELIVERY")}
                                            className="w-4 h-4 accent-brewery-green"
                                        />
                                        <span>Delivery</span>
                                    </label>
                                    <label className="flex items-center gap-2 cursor-pointer font-bold text-sm">
                                        <input
                                            type="radio"
                                            name="deliveryMethod"
                                            value="PICKUP"
                                            checked={deliveryMethod === "PICKUP"}
                                            onChange={() => setDeliveryMethod("PICKUP")}
                                            className="w-4 h-4 accent-brewery-green"
                                        />
                                        <span>Pickup at Brewery</span>
                                    </label>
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
                    </fieldset>

                    {/* Section 4: Payment & Invoice Tracking */}
                    <fieldset className="border-2 border-black p-4 space-y-4 bg-gray-50">
                        <legend className="px-2 font-black text-xs uppercase tracking-wider text-brewery-dark flex items-center gap-1.5 bg-gray-50">
                            <CreditCard className="w-4 h-4 text-brewery-green" />
                            Payment &amp; Invoice
                        </legend>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-bold text-gray-600">
                                Open balance:{" "}
                                <span
                                    className={
                                        openBalance === 0
                                            ? "text-emerald-700 font-black"
                                            : "text-rose-700 font-black"
                                    }
                                >
                                    &euro;{openBalance.toFixed(2)}
                                </span>
                            </div>
                            {openBalance > 0 && totalAmount > 0 && (
                                <button
                                    type="button"
                                    onClick={handleMarkFullPayment}
                                    className="text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-400 hover:bg-emerald-200 px-2.5 py-1 transition-colors"
                                >
                                    Mark Full Amount Paid (&euro;{totalAmount.toFixed(2)})
                                </button>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                            <div>
                                <label
                                    htmlFor={`${idPrefix}-payment-status`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    Payment Status
                                </label>
                                <select
                                    id={`${idPrefix}-payment-status`}
                                    name="paymentStatus"
                                    value={paymentStatus}
                                    onChange={(e) =>
                                        setPaymentStatus(e.target.value as B2BPaymentStatusType)
                                    }
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm bg-white focus:outline-none focus:border-brewery-green"
                                >
                                    <option value="UNPAID">Unpaid</option>
                                    <option value="INVOICED">Invoiced</option>
                                    <option value="PARTIALLY_PAID">Partially Paid</option>
                                    <option value="PAID">Paid</option>
                                </select>
                            </div>

                            <div>
                                <label
                                    htmlFor={`${idPrefix}-amount-paid`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    Amount Paid (&euro;)
                                </label>
                                <input
                                    id={`${idPrefix}-amount-paid`}
                                    name="amountPaid"
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={amountPaid}
                                    onChange={(e) =>
                                        setAmountPaid(parseFloat(e.target.value) || 0)
                                    }
                                    className="w-full border-2 border-black px-3 py-2.5 font-black text-base sm:text-sm bg-white text-brewery-green focus:outline-none focus:border-brewery-green"
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor={`${idPrefix}-payment-method`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    Payment Method
                                </label>
                                <select
                                    id={`${idPrefix}-payment-method`}
                                    name="paymentMethod"
                                    value={paymentMethod}
                                    onChange={(e) => setPaymentMethod(e.target.value)}
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm bg-white focus:outline-none focus:border-brewery-green"
                                >
                                    <option value="BANK_TRANSFER">Bank Transfer / Invoice</option>
                                    <option value="PAYCONIQ">Payconiq / QR</option>
                                    <option value="CASH">Cash</option>
                                    <option value="OTHER">Other</option>
                                </select>
                            </div>

                            <div>
                                <label
                                    htmlFor={`${idPrefix}-invoice-number`}
                                    className="text-xs font-bold block mb-1"
                                >
                                    Invoice Ref
                                </label>
                                <input
                                    id={`${idPrefix}-invoice-number`}
                                    name="invoiceNumber"
                                    type="text"
                                    autoCorrect="off"
                                    spellCheck={false}
                                    value={invoiceNumber}
                                    onChange={(e) => setInvoiceNumber(e.target.value)}
                                    placeholder="e.g. INV-2026-042"
                                    className="w-full border-2 border-black px-3 py-2.5 font-bold text-base sm:text-sm bg-white focus:outline-none focus:border-brewery-green"
                                />
                            </div>
                        </div>
                    </fieldset>

                    {/* Section 5: Notes */}
                    <div>
                        <label
                            htmlFor={`${idPrefix}-notes`}
                            className="text-xs font-black uppercase tracking-wider block mb-1.5"
                        >
                            Notes
                        </label>
                        <textarea
                            id={`${idPrefix}-notes`}
                            name="notes"
                            rows={2}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Delivery instructions, empty crate returns, special agreements..."
                            className="w-full border-2 border-black p-3 text-base sm:text-sm font-medium focus:outline-none focus:border-brewery-green"
                        />
                    </div>

                    {/* Footer Buttons */}
                    <div className="pt-4 border-t-2 border-black flex flex-wrap justify-between items-center gap-3">
                        <button
                            type="button"
                            onClick={requestClose}
                            className="px-6 py-3 border-2 border-black font-bold hover:bg-gray-100 transition-colors"
                        >
                            Cancel
                        </button>

                        <button
                            type="submit"
                            disabled={saving}
                            className="px-8 py-3 bg-brewery-dark text-white font-black border-2 border-black hover:bg-brewery-green transition-colors disabled:bg-gray-400 disabled:border-gray-400 flex items-center gap-2"
                        >
                            <Calendar className="w-4 h-4" />
                            {saving
                                ? "Saving..."
                                : isEditing
                                  ? `Save Changes (€${totalAmount.toFixed(2)})`
                                  : `Record B2B Order (€${totalAmount.toFixed(2)})`}
                        </button>
                    </div>
                </form>
            </div>
        </dialog>
    );
}

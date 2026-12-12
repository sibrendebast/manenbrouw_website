"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Briefcase, Plus, Search } from "lucide-react";
import { useAdminStore } from "@/store/adminStore";
import { getB2BOrders, getB2BOrderStats } from "@/app/actions/b2bOrderActions";
import { getProducts } from "@/app/actions/productActions";
import { B2BOrderRecord, B2BOrderStatsSummary, B2BProductSummary } from "@/lib/b2bOrderUtils";
import B2BOrderCard from "./B2BOrderCard";
import B2BOrderModal from "./B2BOrderModal";

const emptySubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const STATUS_FILTERS = [
    { value: "ALL", label: "All" },
    { value: "PENDING", label: "Pending" },
    { value: "CONFIRMED", label: "Confirmed" },
    { value: "DELIVERED", label: "Delivered" },
    { value: "CANCELLED", label: "Cancelled" },
];

const STATUS_COLORS_ACTIVE: Record<string, string> = {
    ALL: "bg-black text-white border-black",
    PENDING: "bg-yellow-500 text-white border-yellow-500",
    CONFIRMED: "bg-green-600 text-white border-green-600",
    DELIVERED: "bg-blue-600 text-white border-blue-600",
    CANCELLED: "bg-red-600 text-white border-red-600",
};

const STATUS_COLORS_INACTIVE: Record<string, string> = {
    ALL: "bg-white text-gray-700 border-gray-300",
    PENDING: "bg-yellow-50 text-yellow-800 border-yellow-300",
    CONFIRMED: "bg-green-50 text-green-800 border-green-300",
    DELIVERED: "bg-blue-50 text-blue-800 border-blue-300",
    CANCELLED: "bg-red-50 text-red-700 border-red-300",
};

export default function AdminB2BOrdersPage() {
    const { isAuthenticated } = useAdminStore();
    const router = useRouter();
    const mounted = useSyncExternalStore(emptySubscribe, getClientSnapshot, getServerSnapshot);

    const [loading, setLoading] = useState(true);
    const [orders, setOrders] = useState<B2BOrderRecord[]>([]);
    const [products, setProducts] = useState<B2BProductSummary[]>([]);
    const [stats, setStats] = useState<B2BOrderStatsSummary>({
        totalOrders: 0,
        pendingCount: 0,
        confirmedCount: 0,
        deliveredCount: 0,
        cancelledCount: 0,
        openOrdersCount: 0,
        totalCrates: 0,
        totalBottles: 0,
        totalKegs: 0,
    });

    const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [submittedSearch, setSubmittedSearch] = useState<string>("");

    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [editingOrder, setEditingOrder] = useState<B2BOrderRecord | null>(null);

    const fetchData = useCallback(
        async (search: string) => {
            const [ordersData, statsData, productsData] = await Promise.all([
                getB2BOrders({
                    status: selectedStatus,
                    search,
                }),
                getB2BOrderStats(),
                getProducts(),
            ]);

            const sortedProducts = [...(productsData as B2BProductSummary[])].sort((a, b) => {
                if (a.category === "BEER" && b.category !== "BEER") return -1;
                if (a.category !== "BEER" && b.category === "BEER") return 1;
                if (a.isHidden && !b.isHidden) return 1;
                if (!a.isHidden && b.isHidden) return -1;
                return a.name.localeCompare(b.name);
            });

            return { ordersData, statsData, sortedProducts };
        },
        [selectedStatus]
    );

    const loadData = useCallback(
        async (searchOverride?: string) => {
            setLoading(true);
            const activeSearch = searchOverride !== undefined ? searchOverride : submittedSearch;
            const { ordersData, statsData, sortedProducts } = await fetchData(activeSearch);
            setOrders(ordersData);
            setStats(statsData);
            setProducts(sortedProducts);
            setLoading(false);
        },
        [fetchData, submittedSearch]
    );

    useEffect(() => {
        if (!mounted) return;
        if (!isAuthenticated) {
            router.push("/admin/login");
            return;
        }

        let cancelled = false;
        fetchData(submittedSearch).then(({ ordersData, statsData, sortedProducts }) => {
            if (cancelled) return;
            setOrders(ordersData);
            setStats(statsData);
            setProducts(sortedProducts);
            setLoading(false);
        });

        return () => {
            cancelled = true;
        };
    }, [mounted, isAuthenticated, router, fetchData, submittedSearch]);

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault();
        setSubmittedSearch(searchQuery);
    };

    if (!mounted || !isAuthenticated) return null;

    const statusCountMap: Record<string, number> = {
        ALL: stats.totalOrders,
        PENDING: stats.pendingCount,
        CONFIRMED: stats.confirmedCount,
        DELIVERED: stats.deliveredCount,
        CANCELLED: stats.cancelledCount,
    };

    return (
        <div className="min-h-screen bg-gray-100 text-black">
            {/* Sticky Mobile-First Top Bar */}
            <div className="sticky top-0 z-10 bg-white border-b-2 border-black shadow-sm">
                <div className="flex items-center gap-3 px-4 py-3 max-w-2xl mx-auto">
                    <Link
                        href="/admin/dashboard"
                        aria-label="Back to admin dashboard"
                        className="text-brewery-dark hover:text-brewery-green transition-colors p-1 -ml-1"
                    >
                        <ArrowLeft className="h-6 w-6" />
                    </Link>
                    <h1 className="text-xl font-black text-brewery-dark flex-1">B2B Orders</h1>
                    <button
                        type="button"
                        onClick={() => setIsCreateOpen(true)}
                        className="flex items-center gap-1.5 bg-brewery-dark text-white px-4 py-2 font-black text-sm border-2 border-black hover:bg-brewery-green transition-colors"
                    >
                        <Plus className="h-4 w-4" />
                        Add
                    </button>
                </div>

                {/* Compact Search Bar */}
                <div className="px-4 pb-2.5 max-w-2xl mx-auto">
                    <search>
                        <form onSubmit={handleSearch} className="flex gap-2">
                            <div className="relative flex-1">
                                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="search"
                                    name="q"
                                    aria-label="Search B2B orders"
                                    placeholder="Search company or order #..."
                                    value={searchQuery}
                                    onChange={(e) => {
                                        setSearchQuery(e.target.value);
                                        if (e.target.value === "") setSubmittedSearch("");
                                    }}
                                    className="w-full pl-9 pr-3 py-2 border-2 border-black text-base sm:text-sm font-semibold focus:outline-none focus:border-brewery-green"
                                />
                            </div>
                            <button
                                type="submit"
                                className="px-4 py-2 bg-black text-white font-bold text-xs uppercase hover:bg-brewery-green transition-colors"
                            >
                                Go
                            </button>
                        </form>
                    </search>
                </div>

                {/* Horizontally Scrollable Status Filter Pills */}
                <div className="flex gap-2 overflow-x-auto px-4 pb-3 scrollbar-hide snap-x max-w-2xl mx-auto">
                    {STATUS_FILTERS.map((f) => {
                        const isActive = selectedStatus === f.value;
                        const count = statusCountMap[f.value] || 0;
                        return (
                            <button
                                key={f.value}
                                type="button"
                                onClick={() => setSelectedStatus(f.value)}
                                className={`snap-start shrink-0 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border-2 text-xs font-bold transition-all ${
                                    isActive
                                        ? STATUS_COLORS_ACTIVE[f.value]
                                        : STATUS_COLORS_INACTIVE[f.value]
                                }`}
                            >
                                {f.label}
                                {count > 0 && (
                                    <span
                                        className={`text-[11px] rounded-full px-1.5 py-0.2 font-black ${
                                            isActive ? "bg-white/25" : "bg-black/10"
                                        }`}
                                    >
                                        {count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Content Column */}
            <div className="px-3 pt-3 pb-24 max-w-2xl mx-auto space-y-3">
                {/* Compact Mobile Summary Strip */}
                <div className="grid grid-cols-3 gap-2">
                    <div className="bg-white border-2 border-black px-3 py-2 text-center">
                        <span className="block text-[10px] font-black uppercase text-gray-500">
                            Open
                        </span>
                        <span className="text-lg font-black text-brewery-dark">
                            {stats.openOrdersCount}
                        </span>
                    </div>
                    <div className="bg-white border-2 border-black px-3 py-2 text-center">
                        <span className="block text-[10px] font-black uppercase text-gray-500">
                            Delivered
                        </span>
                        <span className="text-lg font-black text-blue-700">
                            {stats.deliveredCount}
                        </span>
                    </div>
                    <div className="bg-white border-2 border-black px-3 py-2 text-center">
                        <span className="block text-[10px] font-black uppercase text-gray-500">
                            Volume
                        </span>
                        <span className="text-sm font-black text-emerald-700 leading-7 block truncate">
                            {stats.totalCrates} cr
                            {stats.totalKegs > 0 ? ` · ${stats.totalKegs} keg` : ` · ${stats.totalBottles} btl`}
                        </span>
                    </div>
                </div>

                {/* Orders List */}
                {loading ? (
                    <div className="py-16 text-center">
                        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brewery-green mx-auto mb-3" />
                        <p className="text-gray-500 font-bold text-sm">Loading B2B orders...</p>
                    </div>
                ) : orders.length === 0 ? (
                    <div className="bg-white border-2 border-black p-10 text-center">
                        <Briefcase className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                        <h2 className="text-lg font-black mb-1">No B2B orders found</h2>
                        <p className="text-gray-500 mb-5 text-sm">
                            {selectedStatus === "ALL" && !submittedSearch
                                ? "Record your first wholesale or horeca order."
                                : "Try a different filter or search."}
                        </p>
                        <button
                            type="button"
                            onClick={() => setIsCreateOpen(true)}
                            className="inline-flex items-center gap-2 px-5 py-3 bg-brewery-dark text-white font-black text-sm border-2 border-black hover:bg-brewery-green transition-colors"
                        >
                            <Plus className="w-4 h-4" /> New B2B Order
                        </button>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {orders.map((order) => (
                            <B2BOrderCard
                                key={order.id}
                                order={order}
                                onEdit={() => setEditingOrder(order)}
                                onRefresh={() => loadData()}
                            />
                        ))}
                    </div>
                )}
            </div>

            {/* Create Modal */}
            {isCreateOpen && (
                <B2BOrderModal
                    products={products}
                    onClose={() => setIsCreateOpen(false)}
                    onSaved={() => loadData()}
                />
            )}

            {/* Edit Modal */}
            {editingOrder && (
                <B2BOrderModal
                    order={editingOrder}
                    products={products}
                    onClose={() => setEditingOrder(null)}
                    onSaved={() => loadData()}
                />
            )}
        </div>
    );
}

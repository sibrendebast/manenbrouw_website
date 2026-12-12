"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Briefcase, Plus, RefreshCw, Search } from "lucide-react";
import { useAdminStore } from "@/store/adminStore";
import { getB2BOrders, getB2BOrderStats } from "@/app/actions/b2bOrderActions";
import { getProducts } from "@/app/actions/productActions";
import { B2BOrderRecord, B2BOrderStatsSummary, B2BProductSummary } from "@/lib/b2bOrderUtils";
import B2BOrderStats from "./B2BOrderStats";
import B2BOrderCard from "./B2BOrderCard";
import B2BOrderModal from "./B2BOrderModal";

const emptySubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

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
        totalRevenue: 0,
        paidRevenue: 0,
        openBalance: 0,
        totalCrates: 0,
        totalBottles: 0,
        totalKegs: 0,
    });

    const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
    const [selectedPaymentStatus, setSelectedPaymentStatus] = useState<string>("ALL");
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [submittedSearch, setSubmittedSearch] = useState<string>("");

    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [editingOrder, setEditingOrder] = useState<B2BOrderRecord | null>(null);

    const fetchData = useCallback(
        async (search: string) => {
            const [ordersData, statsData, productsData] = await Promise.all([
                getB2BOrders({
                    status: selectedStatus,
                    paymentStatus: selectedPaymentStatus,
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
        [selectedStatus, selectedPaymentStatus]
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

    return (
        <div className="min-h-screen bg-gray-50 py-10 text-black">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                {/* Back to Dashboard */}
                <Link
                    href="/admin/dashboard"
                    className="inline-flex items-center text-brewery-dark hover:text-brewery-green font-bold mb-6 transition-colors"
                >
                    <ArrowLeft className="h-5 w-5 mr-2" /> Back to Dashboard
                </Link>

                {/* Page Header */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
                    <div>
                        <div className="flex items-center gap-3">
                            <div className="bg-brewery-dark p-2 text-white">
                                <Briefcase className="h-7 w-7 text-brewery-green" />
                            </div>
                            <h1 className="text-3xl md:text-4xl font-black text-brewery-dark">
                                B2B Orders
                            </h1>
                        </div>
                        <p className="text-gray-600 text-sm mt-1">
                            Record and track wholesale &amp; horeca orders by crate (24 bottles),
                            bottle, or keg.
                        </p>
                    </div>

                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => loadData()}
                            disabled={loading}
                            aria-label="Refresh B2B orders"
                            title="Refresh"
                            className="p-3 border-2 border-black bg-white hover:bg-gray-100 transition-colors"
                        >
                            <RefreshCw className={`w-5 h-5 ${loading ? "animate-spin" : ""}`} />
                        </button>

                        <button
                            type="button"
                            onClick={() => setIsCreateOpen(true)}
                            className="flex items-center gap-2 px-6 py-3 bg-brewery-dark text-white font-black border-2 border-black hover:bg-brewery-green transition-colors"
                        >
                            <Plus className="w-5 h-5" /> New B2B Order
                        </button>
                    </div>
                </div>

                {/* KPI Statistics */}
                <B2BOrderStats stats={stats} />

                {/* Filters & Search */}
                <div className="bg-white border-2 border-black p-4 mb-8 space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        {/* Order Status Tabs */}
                        <div className="flex flex-wrap gap-2">
                            {[
                                { key: "ALL", label: "All", count: stats.totalOrders },
                                { key: "PENDING", label: "Pending", count: stats.pendingCount },
                                { key: "CONFIRMED", label: "Confirmed", count: stats.confirmedCount },
                                { key: "DELIVERED", label: "Delivered", count: stats.deliveredCount },
                                { key: "CANCELLED", label: "Cancelled", count: stats.cancelledCount },
                            ].map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setSelectedStatus(tab.key)}
                                    className={`px-4 py-2 font-black text-xs uppercase tracking-wider border-2 transition-all flex items-center gap-2 ${
                                        selectedStatus === tab.key
                                            ? "bg-black text-white border-black"
                                            : "bg-white text-gray-700 border-gray-300 hover:border-black"
                                    }`}
                                >
                                    <span>{tab.label}</span>
                                    <span
                                        className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                                            selectedStatus === tab.key
                                                ? "bg-brewery-green text-white"
                                                : "bg-gray-200 text-gray-700"
                                        }`}
                                    >
                                        {tab.count}
                                    </span>
                                </button>
                            ))}
                        </div>

                        {/* Payment filter + Search */}
                        <div className="flex flex-col sm:flex-row gap-2 w-full lg:w-auto">
                            <select
                                aria-label="Filter by payment status"
                                value={selectedPaymentStatus}
                                onChange={(e) => setSelectedPaymentStatus(e.target.value)}
                                className="border-2 border-black px-3 py-2 text-xs font-black uppercase bg-white focus:outline-none focus:border-brewery-green"
                            >
                                <option value="ALL">All Payments</option>
                                <option value="UNPAID">Unpaid</option>
                                <option value="INVOICED">Invoiced</option>
                                <option value="PARTIALLY_PAID">Partially Paid</option>
                                <option value="PAID">Paid</option>
                            </select>

                            <search className="flex-1 lg:w-72">
                                <form onSubmit={handleSearch} className="flex gap-2">
                                    <div className="relative flex-1">
                                        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                            type="search"
                                            name="q"
                                            aria-label="Search B2B orders"
                                            placeholder="Company, order #, invoice..."
                                            value={searchQuery}
                                            onChange={(e) => setSearchQuery(e.target.value)}
                                            className="w-full pl-9 pr-3 py-2 border-2 border-black text-sm font-semibold focus:outline-none focus:border-brewery-green"
                                        />
                                    </div>
                                    <button
                                        type="submit"
                                        className="px-4 py-2 bg-black text-white font-bold text-xs uppercase hover:bg-brewery-green transition-colors"
                                    >
                                        Search
                                    </button>
                                </form>
                            </search>
                        </div>
                    </div>
                </div>

                {/* Orders Grid */}
                {loading ? (
                    <div className="py-20 text-center">
                        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brewery-green mx-auto mb-4" />
                        <p className="text-gray-500 font-bold">Loading B2B orders...</p>
                    </div>
                ) : orders.length === 0 ? (
                    <div className="bg-white border-2 border-black p-12 text-center">
                        <Briefcase className="w-16 h-16 mx-auto mb-4 text-gray-300" />
                        <h2 className="text-xl font-black mb-2">No B2B orders found</h2>
                        <p className="text-gray-600 mb-6 max-w-md mx-auto text-sm">
                            {selectedStatus === "ALL" &&
                            selectedPaymentStatus === "ALL" &&
                            !searchQuery
                                ? "Record your first wholesale or horeca order using products listed on the site."
                                : "Try adjusting your filters or search query."}
                        </p>
                        <button
                            type="button"
                            onClick={() => setIsCreateOpen(true)}
                            className="inline-flex items-center gap-2 px-6 py-3 bg-black text-white font-black hover:bg-brewery-green transition-colors"
                        >
                            <Plus className="w-4 h-4" /> Record B2B Order
                        </button>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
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

"use client";

import { Briefcase, CheckCircle2, Euro, AlertCircle } from "lucide-react";

interface B2BOrderStatsProps {
    stats: {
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
    };
}

export default function B2BOrderStats({ stats }: B2BOrderStatsProps) {
    return (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            {/* Open / Active Orders */}
            <div className="bg-white border-2 border-black p-5 relative overflow-hidden">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-black uppercase tracking-wider text-amber-700">
                        Open Orders
                    </span>
                    <div className="p-2 bg-amber-100 text-amber-800 rounded">
                        <Briefcase className="w-5 h-5" />
                    </div>
                </div>
                <div className="text-3xl font-black text-amber-900">{stats.openOrdersCount}</div>
                <div className="text-xs text-gray-500 mt-1">
                    {stats.pendingCount} pending · {stats.confirmedCount} confirmed
                </div>
                {stats.openOrdersCount > 0 && (
                    <div className="absolute top-0 right-0 w-2 h-full bg-amber-500" />
                )}
            </div>

            {/* Delivered Orders & Volume */}
            <div className="bg-white border-2 border-black p-5 relative overflow-hidden">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-black uppercase tracking-wider text-emerald-700">
                        Delivered
                    </span>
                    <div className="p-2 bg-emerald-100 text-emerald-800 rounded">
                        <CheckCircle2 className="w-5 h-5" />
                    </div>
                </div>
                <div className="text-3xl font-black text-emerald-900">{stats.deliveredCount}</div>
                <div className="text-xs text-gray-500 mt-1">
                    {stats.totalCrates} {stats.totalCrates === 1 ? "crate" : "crates"} ·{" "}
                    {stats.totalBottles} btl
                    {stats.totalKegs > 0 ? ` · ${stats.totalKegs} kegs` : ""}
                </div>
                <div className="absolute top-0 right-0 w-2 h-full bg-emerald-500" />
            </div>

            {/* Revenue Received */}
            <div className="bg-white border-2 border-black p-5 relative overflow-hidden">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-black uppercase tracking-wider text-brewery-green">
                        Paid Revenue
                    </span>
                    <div className="p-2 bg-brewery-green/10 text-brewery-green rounded">
                        <Euro className="w-5 h-5" />
                    </div>
                </div>
                <div className="text-3xl font-black text-brewery-dark">
                    &euro;{stats.paidRevenue.toFixed(2)}
                </div>
                <div className="text-xs text-gray-500 mt-1">
                    of &euro;{stats.totalRevenue.toFixed(2)} total B2B value
                </div>
            </div>

            {/* Open Balance */}
            <div className="bg-white border-2 border-black p-5 relative overflow-hidden">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-black uppercase tracking-wider text-blue-700">
                        Open Balance
                    </span>
                    <div className="p-2 bg-blue-100 text-blue-800 rounded">
                        <AlertCircle className="w-5 h-5" />
                    </div>
                </div>
                <div className="text-3xl font-black text-blue-900">
                    &euro;{stats.openBalance.toFixed(2)}
                </div>
                <div className="text-xs text-gray-500 mt-1">Awaiting payment</div>
                {stats.openBalance > 0 && (
                    <div className="absolute top-0 right-0 w-2 h-full bg-blue-500" />
                )}
            </div>
        </div>
    );
}

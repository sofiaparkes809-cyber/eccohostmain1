import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, query, orderByChild, limitToLast } from 'firebase/database';
import { adminHeaders } from '../../utils/adminApi';

interface Stats {
    totalClients: number;
    activeServices: number;
    unpaidInvoices: number;
    openTickets: number;
    totalRevenue: number;
    expiringDomains: number;
    updatedAt?: number;
}

interface ActivityItem {
    icon: string;
    iconBg: string;
    text: string;
    time: number;
}

const OverviewDashboard: React.FC = () => {
    const [stats, setStats] = useState<Stats>({ totalClients: 0, activeServices: 0, unpaidInvoices: 0, openTickets: 0, totalRevenue: 0, expiringDomains: 0 });
    const [activity, setActivity] = useState<ActivityItem[]>([]);
    const [statsLoading, setStatsLoading] = useState(true);
    const [activityLoading, setActivityLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [lastSynced, setLastSynced] = useState<number | null>(null);

    const handleSyncNow = async () => {
        setSyncing(true);
        try {
            await fetch('/api/admin/sync-stats', { method: 'POST', headers: adminHeaders() });
        } catch { /* stats listener will update automatically */ }
        finally { setSyncing(false); }
    };

    useEffect(() => {
        // ── Stats: read tiny pre-computed counters ──────────────────────────
        const statsUnsub = onValue(ref(db, 'adminData/stats'), snap => {
            if (snap.exists()) {
                const s = snap.val();
                setStats({
                    totalClients:    s.totalClients    ?? 0,
                    activeServices:  s.activeServices  ?? 0,
                    unpaidInvoices:  s.unpaidInvoices  ?? 0,
                    openTickets:     s.openTickets     ?? 0,
                    totalRevenue:    s.totalRevenue    ?? 0,
                    expiringDomains: s.expiringDomains ?? 0,
                    updatedAt:       s.updatedAt,
                });
                setLastSynced(s.updatedAt ?? null);
            }
            setStatsLoading(false);
        }, () => setStatsLoading(false));

        // ── Activity: load only the last 8 records from each collection ─────
        let recentClients:  ActivityItem[] = [];
        let recentInvoices: ActivityItem[] = [];
        let recentTickets:  ActivityItem[] = [];
        let recentServices: ActivityItem[] = [];
        let resolved = 0;
        const TOTAL = 4;

        const mergeActivity = () => {
            const items = [...recentClients, ...recentInvoices, ...recentTickets, ...recentServices];
            items.sort((a, b) => b.time - a.time);
            setActivity(items.slice(0, 12));
            resolved++;
            if (resolved >= TOTAL) setActivityLoading(false);
        };

        const clientQ = query(ref(db, 'adminData/clients'),  orderByChild('createdAt'), limitToLast(5));
        const invoiceQ = query(ref(db, 'adminData/invoices'), orderByChild('createdAt'), limitToLast(5));
        const ticketQ  = query(ref(db, 'adminData/tickets'),  orderByChild('createdAt'), limitToLast(5));
        const serviceQ = query(ref(db, 'adminData/services'), orderByChild('createdAt'), limitToLast(5));

        const u1 = onValue(clientQ, snap => {
            recentClients = snap.exists()
                ? Object.values(snap.val() as Record<string, any>).map(c => ({ icon: 'fa-user-plus', iconBg: 'bg-blue-100 text-blue-600', text: `New client: ${c.name}`, time: c.createdAt }))
                : [];
            mergeActivity();
        }, () => mergeActivity());

        const u2 = onValue(invoiceQ, snap => {
            recentInvoices = snap.exists()
                ? Object.values(snap.val() as Record<string, any>).map(i => ({ icon: 'fa-file-invoice-dollar', iconBg: 'bg-green-100 text-green-600', text: `Invoice #${i.invoiceNumber} — ${i.clientName} — $${Number(i.total).toFixed(2)}`, time: i.createdAt }))
                : [];
            mergeActivity();
        }, () => mergeActivity());

        const u3 = onValue(ticketQ, snap => {
            recentTickets = snap.exists()
                ? Object.values(snap.val() as Record<string, any>).map(t => ({ icon: 'fa-ticket-alt', iconBg: 'bg-yellow-100 text-yellow-600', text: `Ticket #${t.ticketNumber}: ${t.subject}`, time: t.createdAt }))
                : [];
            mergeActivity();
        }, () => mergeActivity());

        const u4 = onValue(serviceQ, snap => {
            recentServices = snap.exists()
                ? Object.values(snap.val() as Record<string, any>).map(s => ({ icon: 'fa-server', iconBg: 'bg-purple-100 text-purple-600', text: `Service: ${s.domain} — ${s.planName}`, time: s.createdAt }))
                : [];
            mergeActivity();
        }, () => mergeActivity());

        // Fallback timeout
        const timeout = setTimeout(() => { setStatsLoading(false); setActivityLoading(false); }, 8000);

        return () => {
            statsUnsub();
            u1(); u2(); u3(); u4();
            clearTimeout(timeout);
        };
    }, []);

    const formatTime = (ts: number) => {
        const diff = Date.now() - ts;
        if (diff < 60000) return 'just now';
        if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
        if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
        return `${Math.floor(diff / 86400000)}d ago`;
    };

    const statCards = [
        { label: 'Total Clients',   value: stats.totalClients,                        icon: 'fa-users',                light: 'bg-blue-50 text-blue-600' },
        { label: 'Active Services', value: stats.activeServices,                       icon: 'fa-server',               light: 'bg-green-50 text-green-600' },
        { label: 'Open Tickets',    value: stats.openTickets,                          icon: 'fa-ticket-alt',           light: 'bg-yellow-50 text-yellow-600' },
        { label: 'Unpaid Invoices', value: stats.unpaidInvoices,                       icon: 'fa-file-invoice-dollar',  light: 'bg-red-50 text-red-600' },
        { label: 'Total Revenue',   value: `$${Number(stats.totalRevenue).toFixed(2)}`,icon: 'fa-dollar-sign',          light: 'bg-emerald-50 text-emerald-600' },
        { label: 'Domains Expiring',value: stats.expiringDomains,                      icon: 'fa-globe',                light: 'bg-orange-50 text-orange-600' },
    ];

    return (
        <div className="space-y-6">
            {/* Stats row */}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
                {statCards.map((card) => (
                    <div key={card.label} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm hover:shadow-md transition-shadow">
                        <div className={`w-10 h-10 rounded-xl ${card.light} flex items-center justify-center mb-3`}>
                            <i className={`fas ${card.icon} text-sm`}></i>
                        </div>
                        {statsLoading ? (
                            <div className="h-8 w-16 bg-gray-100 rounded animate-pulse mb-1"></div>
                        ) : (
                            <div className="text-2xl font-bold text-gray-800">{card.value}</div>
                        )}
                        <div className="text-xs text-gray-500 mt-1 font-medium">{card.label}</div>
                    </div>
                ))}
            </div>

            {/* Stats freshness bar */}
            <div className="flex items-center justify-between bg-white rounded-xl border border-gray-100 px-5 py-3 shadow-sm text-xs text-gray-500">
                <span className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${lastSynced && Date.now() - lastSynced < 6 * 60 * 1000 ? 'bg-green-400' : 'bg-amber-400'}`}></span>
                    {lastSynced
                        ? <>Stats last computed <strong className="text-gray-700">{formatTime(lastSynced)}</strong> — auto-refreshes every 5 minutes</>
                        : 'Stats not yet computed — click Sync to generate them.'}
                </span>
                <button
                    onClick={handleSyncNow}
                    disabled={syncing}
                    className="flex items-center gap-1.5 text-xs font-bold text-primary hover:text-primaryDark disabled:opacity-60 transition-colors ml-4 whitespace-nowrap"
                >
                    <i className={`fas fa-sync-alt text-xs ${syncing ? 'animate-spin' : ''}`}></i>
                    {syncing ? 'Syncing…' : 'Sync Now'}
                </button>
            </div>

            {/* Recent Activity */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <i className="fas fa-clock text-gray-400"></i>
                        <h3 className="font-bold text-gray-800">Recent Activity</h3>
                    </div>
                    <span className="text-xs text-gray-400">Last 5 events per category</span>
                </div>
                {activityLoading ? (
                    <div className="divide-y divide-gray-50">
                        {[...Array(6)].map((_, i) => (
                            <div key={i} className="flex items-center gap-4 px-6 py-4">
                                <div className="w-9 h-9 rounded-xl bg-gray-100 animate-pulse flex-shrink-0"></div>
                                <div className="flex-1 space-y-1.5">
                                    <div className="h-3 bg-gray-100 rounded animate-pulse w-3/4"></div>
                                    <div className="h-2.5 bg-gray-100 rounded animate-pulse w-1/3"></div>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : activity.length === 0 ? (
                    <div className="p-12 text-center text-gray-400">
                        <i className="fas fa-inbox text-4xl mb-3 block opacity-30"></i>
                        <p className="font-medium">No activity yet. Start by adding clients, services, or invoices.</p>
                    </div>
                ) : (
                    <div className="divide-y divide-gray-50">
                        {activity.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-4 px-6 py-4 hover:bg-gray-50 transition-colors">
                                <div className={`w-9 h-9 rounded-xl ${item.iconBg} flex items-center justify-center flex-shrink-0`}>
                                    <i className={`fas ${item.icon} text-xs`}></i>
                                </div>
                                <div className="flex-1 text-sm text-gray-700 font-medium">{item.text}</div>
                                <div className="text-xs text-gray-400 flex-shrink-0">{formatTime(item.time)}</div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export default OverviewDashboard;

import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue } from 'firebase/database';
import { Client, HostingService, Invoice, SupportTicket, Domain } from '../../types';

interface Stats {
    totalClients: number;
    activeServices: number;
    unpaidInvoices: number;
    openTickets: number;
    totalRevenue: number;
    expiringDomains: number;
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
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const unsubs: (() => void)[] = [];
        let clients: Client[] = [];
        let services: HostingService[] = [];
        let invoices: Invoice[] = [];
        let tickets: SupportTicket[] = [];
        let domains: Domain[] = [];

        let resolvedCount = 0;
        const TOTAL = 5;

        const markResolved = () => {
            resolvedCount++;
            if (resolvedCount >= TOTAL) {
                setLoading(false);
            }
        };

        const recalc = () => {
            const now = Date.now();
            const sevenDays = 7 * 24 * 60 * 60 * 1000;
            const expiringDomains = domains.filter(d => {
                const exp = new Date(d.expiryDate).getTime();
                return exp > now && exp - now < sevenDays * 4;
            }).length;

            setStats({
                totalClients: clients.length,
                activeServices: services.filter(s => s.status === 'active').length,
                unpaidInvoices: invoices.filter(i => i.status === 'unpaid' || i.status === 'overdue').length,
                openTickets: tickets.filter(t => t.status !== 'closed').length,
                totalRevenue: invoices.filter(i => i.status === 'paid').reduce((acc, i) => acc + i.total, 0),
                expiringDomains,
            });

            const items: ActivityItem[] = [
                ...clients.slice(-3).map(c => ({ icon: 'fa-user-plus', iconBg: 'bg-blue-100 text-blue-600', text: `New client: ${c.name}`, time: c.createdAt })),
                ...invoices.slice(-3).map(i => ({ icon: 'fa-file-invoice-dollar', iconBg: 'bg-green-100 text-green-600', text: `Invoice #${i.invoiceNumber} — ${i.clientName} — $${i.total}`, time: i.createdAt })),
                ...tickets.slice(-3).map(t => ({ icon: 'fa-ticket-alt', iconBg: 'bg-yellow-100 text-yellow-600', text: `Ticket #${t.ticketNumber}: ${t.subject}`, time: t.createdAt })),
                ...services.slice(-2).map(s => ({ icon: 'fa-server', iconBg: 'bg-purple-100 text-purple-600', text: `Service: ${s.domain} — ${s.planName}`, time: s.createdAt })),
            ];
            items.sort((a, b) => b.time - a.time);
            setActivity(items.slice(0, 10));
        };

        let clientsResolved = false;
        let servicesResolved = false;
        let invoicesResolved = false;
        let ticketsResolved = false;
        let domainsResolved = false;

        unsubs.push(onValue(ref(db, 'adminData/clients'), snap => {
            clients = snap.exists() ? Object.values(snap.val() as Record<string, Client>) : [];
            recalc();
            if (!clientsResolved) { clientsResolved = true; markResolved(); }
        }, () => {
            if (!clientsResolved) { clientsResolved = true; markResolved(); }
        }));

        unsubs.push(onValue(ref(db, 'adminData/services'), snap => {
            services = snap.exists() ? Object.values(snap.val() as Record<string, HostingService>) : [];
            recalc();
            if (!servicesResolved) { servicesResolved = true; markResolved(); }
        }, () => {
            if (!servicesResolved) { servicesResolved = true; markResolved(); }
        }));

        unsubs.push(onValue(ref(db, 'adminData/invoices'), snap => {
            invoices = snap.exists() ? Object.values(snap.val() as Record<string, Invoice>) : [];
            recalc();
            if (!invoicesResolved) { invoicesResolved = true; markResolved(); }
        }, () => {
            if (!invoicesResolved) { invoicesResolved = true; markResolved(); }
        }));

        unsubs.push(onValue(ref(db, 'adminData/tickets'), snap => {
            tickets = snap.exists() ? Object.values(snap.val() as Record<string, SupportTicket>) : [];
            recalc();
            if (!ticketsResolved) { ticketsResolved = true; markResolved(); }
        }, () => {
            if (!ticketsResolved) { ticketsResolved = true; markResolved(); }
        }));

        unsubs.push(onValue(ref(db, 'adminData/domains'), snap => {
            domains = snap.exists() ? Object.values(snap.val() as Record<string, Domain>) : [];
            recalc();
            if (!domainsResolved) { domainsResolved = true; markResolved(); }
        }, () => {
            if (!domainsResolved) { domainsResolved = true; markResolved(); }
        }));

        const timeout = setTimeout(() => setLoading(false), 6000);

        return () => {
            unsubs.forEach(u => u());
            clearTimeout(timeout);
        };
    }, []);

    const statCards = [
        { label: 'Total Clients', value: stats.totalClients, icon: 'fa-users', light: 'bg-blue-50 text-blue-600' },
        { label: 'Active Services', value: stats.activeServices, icon: 'fa-server', light: 'bg-green-50 text-green-600' },
        { label: 'Open Tickets', value: stats.openTickets, icon: 'fa-ticket-alt', light: 'bg-yellow-50 text-yellow-600' },
        { label: 'Unpaid Invoices', value: stats.unpaidInvoices, icon: 'fa-file-invoice-dollar', light: 'bg-red-50 text-red-600' },
        { label: 'Total Revenue', value: `$${stats.totalRevenue.toFixed(2)}`, icon: 'fa-dollar-sign', light: 'bg-emerald-50 text-emerald-600' },
        { label: 'Domains Expiring', value: stats.expiringDomains, icon: 'fa-globe', light: 'bg-orange-50 text-orange-600' },
    ];

    const formatTime = (ts: number) => {
        const diff = Date.now() - ts;
        if (diff < 60000) return 'just now';
        if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
        if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
        return `${Math.floor(diff / 86400000)}d ago`;
    };

    if (loading) return (
        <div className="flex items-center justify-center h-64">
            <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-primary"></div>
        </div>
    );

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
                {statCards.map((card) => (
                    <div key={card.label} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm hover:shadow-md transition-shadow">
                        <div className={`w-10 h-10 rounded-xl ${card.light} flex items-center justify-center mb-3`}>
                            <i className={`fas ${card.icon} text-sm`}></i>
                        </div>
                        <div className="text-2xl font-bold text-gray-800">{card.value}</div>
                        <div className="text-xs text-gray-500 mt-1 font-medium">{card.label}</div>
                    </div>
                ))}
            </div>

            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 flex items-center">
                    <i className="fas fa-clock text-gray-400 mr-3"></i>
                    <h3 className="font-bold text-gray-800">Recent Activity</h3>
                </div>
                {activity.length === 0 ? (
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

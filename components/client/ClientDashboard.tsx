import React from 'react';
import { Client, HostingService, Invoice, SupportTicket, Domain } from '../../types';
import { useAdminCurrency } from '../../utils/useAdminCurrency';

interface Props {
    client: Client | null;
    services: HostingService[];
    invoices: Invoice[];
    tickets: SupportTicket[];
    domains: Domain[];
    onTabChange: (tab: string) => void;
}

const STATUS_BADGE: Record<string, string> = {
    active: 'bg-green-100 text-green-700',
    suspended: 'bg-red-100 text-red-700',
    cancelled: 'bg-gray-100 text-gray-600',
    pending: 'bg-yellow-100 text-yellow-700',
    paid: 'bg-green-100 text-green-700',
    unpaid: 'bg-red-100 text-red-700',
    overdue: 'bg-red-100 text-red-700',
};

const ClientDashboard: React.FC<Props> = ({ client, services, invoices, tickets, domains, onTabChange }) => {
    const ac = useAdminCurrency();
    const activeServices = services.filter(s => s.status === 'active').length;
    const unpaidInvoices = invoices.filter(i => i.status === 'unpaid' || i.status === 'overdue');
    const openTickets = tickets.filter(t => t.status === 'open' || t.status === 'customer-reply').length;
    const activeDomains = domains.filter(d => d.status === 'active').length;
    const totalUnpaid = unpaidInvoices.reduce((sum, i) => sum + i.total, 0);

    const recentServices = [...services].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4);
    const recentInvoices = [...invoices].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4);

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold text-secondary">Welcome back, {client?.name || 'Client'}!</h1>
                <p className="text-gray-500 mt-1">Here's an overview of your account</p>
            </div>

            {unpaidInvoices.length > 0 && (
                <div className="mb-6 bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
                    <i className="fas fa-exclamation-triangle text-red-500 mt-0.5 flex-shrink-0"></i>
                    <div className="flex-1">
                        <p className="font-semibold text-red-700">You have {unpaidInvoices.length} unpaid invoice{unpaidInvoices.length > 1 ? 's' : ''}</p>
                        <p className="text-sm text-red-600 mt-0.5">Total outstanding: <strong>{ac.format(totalUnpaid)}</strong>. Please pay to avoid service interruption.</p>
                        <button onClick={() => onTabChange('invoices')} className="mt-2 text-sm font-bold text-red-700 underline hover:no-underline">View Invoices →</button>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
                {[
                    { label: 'Active Services', value: activeServices, icon: 'fa-server', color: 'green', tab: 'services' },
                    { label: 'Unpaid Invoices', value: unpaidInvoices.length, icon: 'fa-file-invoice-dollar', color: 'red', tab: 'invoices' },
                    { label: 'Open Tickets', value: openTickets, icon: 'fa-headset', color: 'green', tab: 'tickets' },
                    { label: 'Active Domains', value: activeDomains, icon: 'fa-globe', color: 'green', tab: 'domains' },
                ].map(stat => (
                    <div key={stat.tab} onClick={() => onTabChange(stat.tab)}
                        className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 cursor-pointer hover:shadow-md hover:border-gray-200 transition-all group">
                        <div className={`w-10 h-10 rounded-xl bg-${stat.color}-50 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform`}>
                            <i className={`fas ${stat.icon} text-${stat.color}-500 text-sm`}></i>
                        </div>
                        <p className="text-2xl font-bold text-secondary">{stat.value}</p>
                        <p className="text-sm text-gray-500 mt-0.5">{stat.label}</p>
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
                    <div className="p-5 border-b border-gray-100 flex items-center justify-between">
                        <h2 className="font-bold text-secondary">Active Services</h2>
                        <button onClick={() => onTabChange('services')} className="text-sm text-primary font-semibold hover:underline">View all →</button>
                    </div>
                    <div className="divide-y divide-gray-50">
                        {recentServices.length === 0 ? (
                            <div className="p-8 text-center text-gray-400 text-sm">
                                <i className="fas fa-server text-2xl mb-2 block text-gray-200"></i>No services yet
                            </div>
                        ) : recentServices.map(s => (
                            <div key={s.id} className="p-4 flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-lg bg-green-50 flex items-center justify-center flex-shrink-0">
                                        <i className="fas fa-server text-primary text-xs"></i>
                                    </div>
                                    <div>
                                        <p className="font-semibold text-secondary text-sm">{s.domain}</p>
                                        <p className="text-xs text-gray-500">{s.planName}{s.expiryDate && s.expiryDate !== '0000-00-00' && !isNaN(new Date(s.expiryDate).getTime()) ? ` · Expires ${new Date(s.expiryDate).toLocaleDateString()}` : ''}</p>
                                    </div>
                                </div>
                                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${STATUS_BADGE[s.status] || 'bg-gray-100 text-gray-600'}`}>{s.status}</span>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
                    <div className="p-5 border-b border-gray-100 flex items-center justify-between">
                        <h2 className="font-bold text-secondary">Recent Invoices</h2>
                        <button onClick={() => onTabChange('invoices')} className="text-sm text-primary font-semibold hover:underline">View all →</button>
                    </div>
                    <div className="divide-y divide-gray-50">
                        {recentInvoices.length === 0 ? (
                            <div className="p-8 text-center text-gray-400 text-sm">
                                <i className="fas fa-file-invoice text-2xl mb-2 block text-gray-200"></i>No invoices yet
                            </div>
                        ) : recentInvoices.map(inv => (
                            <div key={inv.id} className="p-4 flex items-center justify-between">
                                <div>
                                    <p className="font-semibold text-secondary text-sm">{inv.invoiceNumber}</p>
                                    <p className="text-xs text-gray-500">Due {inv.dueDate}</p>
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className="font-bold text-secondary text-sm">${inv.total.toFixed(2)}</span>
                                    <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${STATUS_BADGE[inv.status] || 'bg-gray-100 text-gray-600'}`}>{inv.status}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
                <h2 className="font-bold text-secondary mb-4">Quick Actions</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                        { icon: 'fa-plus-circle', label: 'Open Ticket', tab: 'tickets' },
                        { icon: 'fa-file-invoice-dollar', label: 'View Invoices', tab: 'invoices' },
                        { icon: 'fa-server', label: 'My Services', tab: 'services' },
                        { icon: 'fa-user-cog', label: 'Edit Profile', tab: 'profile' },
                    ].map(a => (
                        <button key={a.tab} onClick={() => onTabChange(a.tab)}
                            className="flex flex-col items-center gap-2 p-4 rounded-xl border border-gray-100 hover:border-primary hover:bg-green-50 transition-all group">
                            <i className={`fas ${a.icon} text-xl text-gray-300 group-hover:text-primary transition-colors`}></i>
                            <span className="text-xs font-semibold text-gray-500 group-hover:text-primary text-center">{a.label}</span>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default ClientDashboard;

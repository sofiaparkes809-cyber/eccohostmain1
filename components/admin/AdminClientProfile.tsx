import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue } from 'firebase/database';
import { Client, HostingService, Invoice, Domain, SupportTicket } from '../../types';
import { useAdminCurrency } from '../../utils/useAdminCurrency';

interface Props {
    client: Client;
    onClose: () => void;
    onEdit: (c: Client) => void;
}

type Tab = 'overview' | 'services' | 'invoices' | 'domains' | 'tickets';

const STATUS_SVC: Record<string, string> = {
    active: 'bg-green-100 text-green-700',
    suspended: 'bg-red-100 text-red-700',
    cancelled: 'bg-gray-100 text-gray-500',
    pending: 'bg-yellow-100 text-yellow-700',
    terminated: 'bg-red-100 text-red-600',
};
const STATUS_INV: Record<string, string> = {
    paid: 'bg-green-100 text-green-700',
    unpaid: 'bg-yellow-100 text-yellow-700',
    overdue: 'bg-red-100 text-red-700',
    cancelled: 'bg-gray-100 text-gray-500',
    refunded: 'bg-blue-100 text-blue-700',
};
const STATUS_DOM: Record<string, string> = {
    active: 'bg-green-100 text-green-700',
    expired: 'bg-red-100 text-red-700',
    pending: 'bg-yellow-100 text-yellow-700',
    cancelled: 'bg-gray-100 text-gray-500',
};
const STATUS_TKT: Record<string, string> = {
    open: 'bg-yellow-100 text-yellow-700',
    'customer-reply': 'bg-blue-100 text-blue-700',
    answered: 'bg-green-100 text-green-700',
    closed: 'bg-gray-100 text-gray-500',
};

const AdminClientProfile: React.FC<Props> = ({ client, onClose, onEdit }) => {
    const ac = useAdminCurrency();
    const [tab, setTab] = useState<Tab>('overview');
    const [services, setServices]   = useState<HostingService[]>([]);
    const [invoices, setInvoices]   = useState<Invoice[]>([]);
    const [domains, setDomains]     = useState<Domain[]>([]);
    const [tickets, setTickets]     = useState<SupportTicket[]>([]);
    const [loading, setLoading]     = useState(true);

    useEffect(() => {
        let done = 0;
        const tryDone = () => { done++; if (done >= 4) setLoading(false); };

        const u1 = onValue(ref(db, 'adminData/services'), snap => {
            const all: HostingService[] = snap.exists() ? Object.values(snap.val()) : [];
            setServices(all.filter(s => s.clientId === client.id));
            tryDone();
        }, () => tryDone());

        const u2 = onValue(ref(db, 'adminData/invoices'), snap => {
            const all: Invoice[] = snap.exists() ? Object.values(snap.val()) : [];
            setInvoices(all.filter(i => i.clientId === client.id).sort((a, b) => b.createdAt - a.createdAt));
            tryDone();
        }, () => tryDone());

        const u3 = onValue(ref(db, 'adminData/domains'), snap => {
            const all: Domain[] = snap.exists() ? Object.values(snap.val()) : [];
            setDomains(all.filter(d => d.clientId === client.id));
            tryDone();
        }, () => tryDone());

        const u4 = onValue(ref(db, 'adminData/tickets'), snap => {
            const all: SupportTicket[] = snap.exists() ? Object.values(snap.val()) : [];
            setTickets(all.filter(t => t.clientEmail?.toLowerCase() === client.email.toLowerCase())
                          .sort((a, b) => b.createdAt - a.createdAt));
            tryDone();
        }, () => tryDone());

        return () => { u1(); u2(); u3(); u4(); };
    }, [client.id, client.email]);

    const activeSvc   = services.filter(s => s.status === 'active').length;
    const pendingSvc  = services.filter(s => s.status === 'pending').length;
    const unpaidInv   = invoices.filter(i => i.status === 'unpaid' || i.status === 'overdue');
    const unpaidTotal = unpaidInv.reduce((sum, i) => sum + (i.total || 0), 0);
    const openTkts    = tickets.filter(t => t.status === 'open' || t.status === 'customer-reply').length;

    const svcTypeLabel = (s: HostingService) => {
        if (s.serviceType === '20i') return { label: '20i', cls: 'bg-blue-100 text-blue-700' };
        if (s.serviceType === 'vps')  return { label: 'VPS', cls: 'bg-orange-100 text-orange-700' };
        if (s.serviceType === 'reseller' || s.isReseller) return { label: 'Reseller', cls: 'bg-purple-100 text-purple-700' };
        return { label: 'Shared', cls: 'bg-gray-100 text-gray-600' };
    };

    const TABS: { id: Tab; label: string; icon: string; count?: number }[] = [
        { id: 'overview',  label: 'Overview',  icon: 'fa-th-large' },
        { id: 'services',  label: 'Services',  icon: 'fa-server',         count: services.length },
        { id: 'invoices',  label: 'Invoices',  icon: 'fa-file-invoice',   count: invoices.length },
        { id: 'domains',   label: 'Domains',   icon: 'fa-globe',          count: domains.length },
        { id: 'tickets',   label: 'Support',   icon: 'fa-headset',        count: tickets.length },
    ];

    return (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-start justify-center overflow-y-auto p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl my-4 flex flex-col" onClick={e => e.stopPropagation()}>

                {/* Header */}
                <div className="flex items-start gap-5 p-6 border-b border-gray-100">
                    <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center font-black text-2xl flex-shrink-0">
                        {client.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                            <h2 className="text-xl font-black text-gray-900">{client.name}</h2>
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold capitalize ${
                                client.status === 'active' ? 'bg-green-100 text-green-700' :
                                client.status === 'suspended' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'
                            }`}>{client.status}</span>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500">
                            <span><i className="fas fa-envelope mr-1.5 text-gray-400"></i>{client.email}</span>
                            {client.phone && <span><i className="fas fa-phone mr-1.5 text-gray-400"></i>{client.phone}</span>}
                            {client.company && <span><i className="fas fa-building mr-1.5 text-gray-400"></i>{client.company}</span>}
                            {client.city && client.country && <span><i className="fas fa-map-marker-alt mr-1.5 text-gray-400"></i>{client.city}, {client.country}</span>}
                            <span><i className="fas fa-calendar mr-1.5 text-gray-400"></i>Joined {new Date(client.createdAt).toLocaleDateString()}</span>
                        </div>
                    </div>
                    <div className="flex gap-2 flex-shrink-0">
                        <button onClick={() => onEdit(client)}
                            className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-sm font-bold transition-colors flex items-center gap-1.5">
                            <i className="fas fa-edit text-xs"></i>Edit
                        </button>
                        <button onClick={onClose}
                            className="w-9 h-9 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-xl transition-colors">
                            <i className="fas fa-times"></i>
                        </button>
                    </div>
                </div>

                {/* Quick stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-6 py-4 bg-gray-50 border-b border-gray-100">
                    <div className="bg-white rounded-xl p-3.5 border border-gray-100 shadow-sm">
                        <div className="text-xs font-bold text-gray-400 uppercase mb-1">Active Services</div>
                        <div className="text-2xl font-black text-gray-900">{activeSvc}
                            {pendingSvc > 0 && <span className="text-sm font-bold text-yellow-500 ml-1.5">+{pendingSvc} pending</span>}
                        </div>
                    </div>
                    <div className="bg-white rounded-xl p-3.5 border border-gray-100 shadow-sm">
                        <div className="text-xs font-bold text-gray-400 uppercase mb-1">Outstanding</div>
                        <div className="text-2xl font-black text-red-600">
                            {unpaidInv.length > 0 ? ac.format(unpaidTotal) : <span className="text-gray-400 text-xl">—</span>}
                        </div>
                        {unpaidInv.length > 0 && <div className="text-xs text-gray-400">{unpaidInv.length} unpaid invoice{unpaidInv.length > 1 ? 's' : ''}</div>}
                    </div>
                    <div className="bg-white rounded-xl p-3.5 border border-gray-100 shadow-sm">
                        <div className="text-xs font-bold text-gray-400 uppercase mb-1">Domains</div>
                        <div className="text-2xl font-black text-gray-900">{domains.length}</div>
                    </div>
                    <div className="bg-white rounded-xl p-3.5 border border-gray-100 shadow-sm">
                        <div className="text-xs font-bold text-gray-400 uppercase mb-1">Open Tickets</div>
                        <div className={`text-2xl font-black ${openTkts > 0 ? 'text-yellow-600' : 'text-gray-400'}`}>{openTkts}</div>
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex gap-1 px-6 pt-4 border-b border-gray-100 overflow-x-auto">
                    {TABS.map(t => (
                        <button key={t.id} onClick={() => setTab(t.id)}
                            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-bold rounded-t-xl border-b-2 transition-all whitespace-nowrap ${
                                tab === t.id
                                    ? 'border-primary text-primary bg-primary/5'
                                    : 'border-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50'
                            }`}>
                            <i className={`fas ${t.icon} text-xs`}></i>
                            {t.label}
                            {t.count !== undefined && t.count > 0 && (
                                <span className={`px-1.5 py-0.5 rounded-full text-xs font-black ${tab === t.id ? 'bg-primary/20 text-primary' : 'bg-gray-100 text-gray-500'}`}>
                                    {t.count}
                                </span>
                            )}
                        </button>
                    ))}
                </div>

                {/* Tab content */}
                <div className="p-6 overflow-y-auto max-h-[60vh]">
                    {loading ? (
                        <div className="flex items-center justify-center h-32">
                            <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div>
                        </div>
                    ) : (
                        <>
                            {/* OVERVIEW */}
                            {tab === 'overview' && (
                                <div className="space-y-6">
                                    {/* Recent services */}
                                    <div>
                                        <h3 className="text-sm font-black text-gray-700 uppercase tracking-wider mb-3">Services ({services.length})</h3>
                                        {services.length === 0 ? (
                                            <p className="text-sm text-gray-400 italic">No services found.</p>
                                        ) : (
                                            <div className="space-y-2">
                                                {services.slice(0, 5).map(s => {
                                                    const { label, cls } = svcTypeLabel(s);
                                                    return (
                                                        <div key={s.id} className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-2.5">
                                                            <div className="flex items-center gap-3">
                                                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${cls}`}>{label}</span>
                                                                <div>
                                                                    <div className="text-sm font-bold text-gray-800">{s.planName}</div>
                                                                    <div className="text-xs text-gray-500">{s.domain}</div>
                                                                </div>
                                                            </div>
                                                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold capitalize ${STATUS_SVC[s.status] || 'bg-gray-100 text-gray-500'}`}>{s.status}</span>
                                                        </div>
                                                    );
                                                })}
                                                {services.length > 5 && (
                                                    <button onClick={() => setTab('services')} className="text-xs text-primary font-bold hover:underline pl-1">
                                                        View all {services.length} services →
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    {/* Recent invoices */}
                                    <div>
                                        <h3 className="text-sm font-black text-gray-700 uppercase tracking-wider mb-3">Recent Invoices</h3>
                                        {invoices.length === 0 ? (
                                            <p className="text-sm text-gray-400 italic">No invoices found.</p>
                                        ) : (
                                            <div className="space-y-2">
                                                {invoices.slice(0, 4).map(inv => (
                                                    <div key={inv.id} className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-2.5">
                                                        <div>
                                                            <div className="text-sm font-bold text-gray-800">#{inv.invoiceNumber || inv.id.slice(-6).toUpperCase()}</div>
                                                            <div className="text-xs text-gray-500">{inv.dueDate ? `Due ${inv.dueDate}` : new Date(inv.createdAt).toLocaleDateString()}</div>
                                                        </div>
                                                        <div className="text-right">
                                                            <div className="text-sm font-black text-gray-900">{ac.format(inv.total || 0)}</div>
                                                            <span className={`px-2 py-0.5 rounded-full text-xs font-bold capitalize ${STATUS_INV[inv.status] || 'bg-gray-100 text-gray-500'}`}>{inv.status}</span>
                                                        </div>
                                                    </div>
                                                ))}
                                                {invoices.length > 4 && (
                                                    <button onClick={() => setTab('invoices')} className="text-xs text-primary font-bold hover:underline pl-1">
                                                        View all {invoices.length} invoices →
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    {/* Notes */}
                                    {client.notes && (
                                        <div>
                                            <h3 className="text-sm font-black text-gray-700 uppercase tracking-wider mb-2">Internal Notes</h3>
                                            <p className="text-sm text-gray-600 bg-yellow-50 border border-yellow-100 rounded-xl px-4 py-3 whitespace-pre-wrap">{client.notes}</p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* SERVICES */}
                            {tab === 'services' && (
                                services.length === 0 ? (
                                    <div className="text-center py-12 text-gray-400">
                                        <i className="fas fa-server text-4xl mb-3 block opacity-30"></i>
                                        <p>No services on this account.</p>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead className="bg-gray-50">
                                                <tr>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase">Plan / Domain</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden sm:table-cell">Type</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase">Status</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden md:table-cell">Server</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden lg:table-cell">Billing</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden lg:table-cell">Expiry</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-50">
                                                {services.map(s => {
                                                    const { label, cls } = svcTypeLabel(s);
                                                    return (
                                                        <tr key={s.id} className="hover:bg-gray-50/80">
                                                            <td className="px-4 py-3">
                                                                <div className="font-bold text-gray-800">{s.planName}</div>
                                                                <div className="text-xs text-gray-500 font-mono">{s.domain}</div>
                                                                {s.cpanelUsername && (
                                                                    <div className="text-xs text-green-600 font-mono mt-0.5">
                                                                        <i className="fas fa-user text-[10px] mr-1"></i>{s.cpanelUsername}
                                                                    </div>
                                                                )}
                                                            </td>
                                                            <td className="px-4 py-3 hidden sm:table-cell">
                                                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${cls}`}>{label}</span>
                                                            </td>
                                                            <td className="px-4 py-3">
                                                                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold capitalize ${STATUS_SVC[s.status] || 'bg-gray-100 text-gray-500'}`}>{s.status}</span>
                                                                {!s.cpanelProvisioned && !s.cpanelUsername && s.status === 'active' && (
                                                                    <div className="text-xs text-orange-500 mt-0.5"><i className="fas fa-clock mr-1"></i>Pending provision</div>
                                                                )}
                                                            </td>
                                                            <td className="px-4 py-3 text-xs text-gray-500 hidden md:table-cell">
                                                                {s.cpanelServer || s.serverId || '—'}
                                                            </td>
                                                            <td className="px-4 py-3 text-xs text-gray-500 hidden lg:table-cell capitalize">
                                                                {s.billingCycle} · {ac.format(s.price || 0)}
                                                            </td>
                                                            <td className="px-4 py-3 text-xs text-gray-500 hidden lg:table-cell">
                                                                {s.expiryDate || '—'}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )
                            )}

                            {/* INVOICES */}
                            {tab === 'invoices' && (
                                invoices.length === 0 ? (
                                    <div className="text-center py-12 text-gray-400">
                                        <i className="fas fa-file-invoice text-4xl mb-3 block opacity-30"></i>
                                        <p>No invoices on this account.</p>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead className="bg-gray-50">
                                                <tr>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase">Invoice</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden sm:table-cell">For</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase">Amount</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase">Status</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden md:table-cell">Due Date</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-50">
                                                {invoices.map(inv => (
                                                    <tr key={inv.id} className="hover:bg-gray-50/80">
                                                        <td className="px-4 py-3">
                                                            <div className="font-bold text-gray-800">#{inv.invoiceNumber || inv.id.slice(-6).toUpperCase()}</div>
                                                            <div className="text-xs text-gray-400">{new Date(inv.createdAt).toLocaleDateString()}</div>
                                                        </td>
                                                        <td className="px-4 py-3 text-gray-600 text-xs hidden sm:table-cell">{inv.planName || '—'}</td>
                                                        <td className="px-4 py-3 font-black text-gray-900">{ac.format(inv.total || 0)}</td>
                                                        <td className="px-4 py-3">
                                                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold capitalize ${STATUS_INV[inv.status] || 'bg-gray-100 text-gray-500'}`}>{inv.status}</span>
                                                        </td>
                                                        <td className="px-4 py-3 text-xs text-gray-500 hidden md:table-cell">{inv.dueDate || '—'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )
                            )}

                            {/* DOMAINS */}
                            {tab === 'domains' && (
                                domains.length === 0 ? (
                                    <div className="text-center py-12 text-gray-400">
                                        <i className="fas fa-globe text-4xl mb-3 block opacity-30"></i>
                                        <p>No domains on this account.</p>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead className="bg-gray-50">
                                                <tr>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase">Domain</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase">Status</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden sm:table-cell">Registrar</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden md:table-cell">Expires</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-50">
                                                {domains.map(d => (
                                                    <tr key={d.id} className="hover:bg-gray-50/80">
                                                        <td className="px-4 py-3 font-mono font-bold text-gray-800">{d.domain}</td>
                                                        <td className="px-4 py-3">
                                                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold capitalize ${STATUS_DOM[d.status] || 'bg-gray-100 text-gray-500'}`}>{d.status}</span>
                                                        </td>
                                                        <td className="px-4 py-3 text-xs text-gray-500 hidden sm:table-cell">{d.registrar || '—'}</td>
                                                        <td className="px-4 py-3 text-xs text-gray-500 hidden md:table-cell">{d.expiryDate || '—'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )
                            )}

                            {/* TICKETS */}
                            {tab === 'tickets' && (
                                tickets.length === 0 ? (
                                    <div className="text-center py-12 text-gray-400">
                                        <i className="fas fa-headset text-4xl mb-3 block opacity-30"></i>
                                        <p>No support tickets on this account.</p>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead className="bg-gray-50">
                                                <tr>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase">Subject</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase">Status</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden sm:table-cell">Priority</th>
                                                    <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase hidden md:table-cell">Opened</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-50">
                                                {tickets.map(t => (
                                                    <tr key={t.id} className="hover:bg-gray-50/80">
                                                        <td className="px-4 py-3">
                                                            <div className="font-bold text-gray-800">{t.subject}</div>
                                                            <div className="text-xs text-gray-400 truncate max-w-xs">{t.department || ''}</div>
                                                        </td>
                                                        <td className="px-4 py-3">
                                                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${STATUS_TKT[t.status] || 'bg-gray-100 text-gray-500'}`}>
                                                                {t.status === 'customer-reply' ? 'Customer Reply' : t.status}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3 text-xs text-gray-500 capitalize hidden sm:table-cell">{t.priority || '—'}</td>
                                                        <td className="px-4 py-3 text-xs text-gray-500 hidden md:table-cell">{new Date(t.createdAt).toLocaleDateString()}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default AdminClientProfile;

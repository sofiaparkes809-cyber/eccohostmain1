import React, { useState } from 'react';
import { Order, Invoice, HostingService } from '../../types';

interface Props {
    orders: Order[];
    invoices: Invoice[];
    services: HostingService[];
    onViewInvoice: () => void;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: string; bg: string }> = {
    pending:     { label: 'Pending Review',  color: 'text-amber-700',  icon: 'fa-clock',        bg: 'bg-amber-50 border-amber-200' },
    approved:    { label: 'Approved',        color: 'text-primary',    icon: 'fa-check-circle',  bg: 'bg-green-50 border-green-200' },
    provisioned: { label: 'Active',          color: 'text-green-700',  icon: 'fa-check-circle',  bg: 'bg-green-50 border-green-200' },
    cancelled:   { label: 'Cancelled',       color: 'text-red-600',    icon: 'fa-times-circle',  bg: 'bg-red-50 border-red-200' },
};

const BILLING_LABELS: Record<string, string> = {
    monthly: 'Monthly', quarterly: '3 Months', 'semi-annually': '6 Months',
    annually: '1 Year', biennially: '2 Years', triennially: '3 Years',
};

const TYPE_ICONS: Record<string, string> = {
    hosting: 'fa-server', domain: 'fa-globe', 'domain-transfer': 'fa-exchange-alt',
};

const SVC_STATUS: Record<string, { label: string; dot: string }> = {
    active:    { label: 'Active',    dot: 'bg-green-500' },
    pending:   { label: 'Pending',   dot: 'bg-amber-400' },
    suspended: { label: 'Suspended', dot: 'bg-red-500' },
    cancelled: { label: 'Cancelled', dot: 'bg-gray-400' },
};

function fmtDate(ts: number) {
    return new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDue(d: string) {
    return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtAmt(n: number, currency = 'PKR') {
    const sym: Record<string, string> = { PKR: 'Rs ', USD: '$', GBP: '£', EUR: '€', AED: 'AED ', INR: '₹' };
    return (sym[currency] ?? currency + ' ') + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const ClientOrders: React.FC<Props> = ({ orders, invoices, services, onViewInvoice }) => {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [expandedId, setExpandedId] = useState<string | null>(null);

    const invoiceMap = React.useMemo(() => {
        const m: Record<string, Invoice> = {};
        invoices.forEach(inv => { m[inv.id] = inv; });
        return m;
    }, [invoices]);

    const serviceMap = React.useMemo(() => {
        const m: Record<string, HostingService> = {};
        services.forEach(s => { m[s.id] = s; });
        return m;
    }, [services]);

    const sorted = [...orders].sort((a, b) => b.createdAt - a.createdAt);

    const filtered = sorted.filter(o => {
        const q = search.toLowerCase();
        const matchSearch = !q || o.orderNumber.toLowerCase().includes(q) ||
            o.planName.toLowerCase().includes(q) ||
            (o.domain || '').toLowerCase().includes(q) ||
            (o.invoiceNumber || '').toLowerCase().includes(q);
        const matchStatus = statusFilter === 'all' || o.status === statusFilter;
        return matchSearch && matchStatus;
    });

    if (orders.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-24 px-4">
                <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mb-5">
                    <i className="fas fa-shopping-bag text-3xl text-gray-300"></i>
                </div>
                <h3 className="text-lg font-bold text-gray-700 mb-2">No Orders Yet</h3>
                <p className="text-gray-400 text-sm text-center max-w-xs">
                    When you place an order, it will appear here with full details and invoice information.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="relative flex-1">
                    <i className="fas fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none"></i>
                    <input
                        type="text"
                        placeholder="Search by order number, plan, or domain…"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                    />
                </div>
                <select
                    value={statusFilter}
                    onChange={e => setStatusFilter(e.target.value)}
                    className="border border-gray-200 rounded-xl px-4 py-2.5 text-sm bg-white focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                >
                    <option value="all">All Statuses</option>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="provisioned">Active</option>
                    <option value="cancelled">Cancelled</option>
                </select>
            </div>

            {filtered.length === 0 && (
                <div className="text-center py-14 text-gray-400">
                    <i className="fas fa-filter text-2xl mb-3 block"></i>
                    <p className="text-sm">No orders match your filters.</p>
                </div>
            )}

            <div className="space-y-4">
                {filtered.map(order => {
                    const inv = order.invoiceId ? invoiceMap[order.invoiceId] : null;
                    const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.pending;
                    const isExpanded = expandedId === order.id;

                    const cartItems = order.cartItems || [];
                    const svcIds: string[] = order.serviceIds || (order.serviceId ? [order.serviceId] : []);
                    const linkedServices = svcIds.map(id => serviceMap[id]).filter(Boolean);

                    const currency = inv?.currency || 'PKR';

                    return (
                        <div key={order.id} className={`bg-white rounded-2xl border shadow-sm overflow-hidden transition-all ${isExpanded ? 'shadow-md' : 'hover:shadow-md'}`}>
                            <button
                                className="w-full text-left"
                                onClick={() => setExpandedId(isExpanded ? null : order.id)}
                            >
                                <div className="flex items-center justify-between px-5 py-4 gap-3">
                                    <div className="flex items-center gap-4 min-w-0">
                                        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                                            <i className="fas fa-shopping-bag text-primary text-sm"></i>
                                        </div>
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="font-bold text-secondary font-mono text-sm">{order.orderNumber}</span>
                                                {order.invoiceNumber && (
                                                    <span className="text-xs text-gray-400">· {order.invoiceNumber}</span>
                                                )}
                                            </div>
                                            <p className="text-xs text-gray-500 mt-0.5 truncate">
                                                {cartItems.length > 1
                                                    ? `${cartItems.length} items`
                                                    : order.planName}
                                                {order.domain && !cartItems.length ? ` · ${order.domain}` : ''}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3 flex-shrink-0">
                                        <div className="text-right hidden sm:block">
                                            <p className="text-sm font-bold text-secondary">{fmtAmt(order.price, currency)}</p>
                                            <p className="text-xs text-gray-400">{fmtDate(order.createdAt)}</p>
                                        </div>
                                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${cfg.bg} ${cfg.color}`}>
                                            <i className={`fas ${cfg.icon} text-[10px]`}></i>
                                            <span className="hidden sm:inline">{cfg.label}</span>
                                        </span>
                                        <i className={`fas fa-chevron-down text-gray-400 text-sm transition-transform ${isExpanded ? 'rotate-180' : ''}`}></i>
                                    </div>
                                </div>
                            </button>

                            {isExpanded && (
                                <div className="border-t border-gray-100 px-5 py-4 space-y-5 bg-gray-50/50">
                                    <div className="flex items-center justify-between text-xs text-gray-500 sm:hidden">
                                        <span>{fmtDate(order.createdAt)}</span>
                                        <span className="font-bold text-secondary text-sm">{fmtAmt(order.price, currency)}</span>
                                    </div>

                                    {cartItems.length > 0 ? (
                                        <div>
                                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Items Ordered</p>
                                            <div className="space-y-2">
                                                {cartItems.map((item, idx) => (
                                                    <div key={item.id || idx} className="flex items-center gap-3 bg-white rounded-xl border border-gray-100 px-4 py-3">
                                                        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                                                            <i className={`fas ${TYPE_ICONS[item.type] || 'fa-box'} text-primary text-xs`}></i>
                                                        </div>
                                                        <div className="min-w-0 flex-1">
                                                            <p className="text-sm font-semibold text-gray-800 truncate">{item.name}</p>
                                                            <p className="text-xs text-gray-400">
                                                                {item.domain && <span className="mr-2">{item.domain}</span>}
                                                                {item.billingCycle && BILLING_LABELS[item.billingCycle] && (
                                                                    <span>{BILLING_LABELS[item.billingCycle]}</span>
                                                                )}
                                                            </p>
                                                        </div>
                                                        <span className="text-sm font-bold text-secondary flex-shrink-0">{fmtAmt(item.priceLocal || 0, currency)}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <div>
                                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Order Details</p>
                                            <div className="bg-white rounded-xl border border-gray-100 px-4 py-3 flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                                                    <i className="fas fa-server text-primary text-xs"></i>
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm font-semibold text-gray-800">{order.planName}</p>
                                                    <p className="text-xs text-gray-400">
                                                        {order.domain && <span className="mr-2">{order.domain}</span>}
                                                        {BILLING_LABELS[order.billingCycle] && <span>{BILLING_LABELS[order.billingCycle]}</span>}
                                                    </p>
                                                </div>
                                                <span className="text-sm font-bold text-secondary">{fmtAmt(order.price, currency)}</span>
                                            </div>
                                        </div>
                                    )}

                                    {linkedServices.length > 0 && (
                                        <div>
                                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Services</p>
                                            <div className="space-y-2">
                                                {linkedServices.map(svc => {
                                                    const sc = SVC_STATUS[svc.status] || SVC_STATUS.pending;
                                                    return (
                                                        <div key={svc.id} className="flex items-center gap-3 bg-white rounded-xl border border-gray-100 px-4 py-3">
                                                            <div className={`w-2 h-2 rounded-full flex-shrink-0 ${sc.dot}`}></div>
                                                            <div className="min-w-0 flex-1">
                                                                <p className="text-sm font-semibold text-gray-800">{svc.planName}</p>
                                                                {svc.domain && <p className="text-xs text-gray-400">{svc.domain}</p>}
                                                            </div>
                                                            <span className="text-xs font-semibold text-gray-500">{sc.label}</span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {inv && (
                                        <div className="bg-white rounded-xl border border-gray-100 p-4">
                                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Invoice</p>
                                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                                <div className="space-y-1">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-bold text-secondary font-mono text-sm">{inv.invoiceNumber}</span>
                                                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                                                            inv.status === 'paid' ? 'bg-green-100 text-green-700' :
                                                            inv.status === 'overdue' ? 'bg-red-100 text-red-700' :
                                                            'bg-amber-100 text-amber-700'
                                                        }`}>{inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}</span>
                                                    </div>
                                                    <p className="text-xs text-gray-400">Due: {fmtDue(inv.dueDate)}</p>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <span className="font-bold text-secondary">{fmtAmt(inv.total, currency)}</span>
                                                    {inv.status !== 'paid' && inv.status !== 'cancelled' && (
                                                        <button
                                                            onClick={onViewInvoice}
                                                            className="px-3 py-1.5 bg-primary text-white text-xs font-bold rounded-lg hover:bg-primary/90 transition-colors"
                                                        >
                                                            Pay Invoice
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {order.status === 'pending' && (
                                        <div className="flex items-start gap-3 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 text-sm text-amber-700">
                                            <i className="fas fa-info-circle mt-0.5 flex-shrink-0"></i>
                                            <p>Your order is under review. Once payment is confirmed, our team will activate your service within 24 hours. Use <strong className="font-mono">{order.orderNumber}</strong> as your payment reference.</p>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            <p className="text-center text-xs text-gray-400 pt-2">
                Showing {filtered.length} of {orders.length} order{orders.length !== 1 ? 's' : ''}
            </p>
        </div>
    );
};

export default ClientOrders;

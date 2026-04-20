import React, { useEffect, useState, useMemo } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, query, orderByChild, limitToLast } from 'firebase/database';
import { useAdminCurrency } from '../../utils/useAdminCurrency';

interface Invoice {
    id: string; invoiceNumber: string; clientName: string;
    total: number; status: string; createdAt: number; dueDate?: string;
}
interface Order {
    id: string; orderNumber?: string; clientName: string;
    total?: number; status: string; createdAt: number; planName?: string;
}
interface Client {
    id: string; firstName?: string; lastName?: string; name?: string;
    email: string; status: string; createdAt: number;
}
interface Service {
    id: string; planName?: string; domain?: string;
    status: string; price?: number; createdAt: number;
}

type Period = 'this-month' | 'last-month' | 'last-3' | 'this-year' | 'last-year' | 'all' | 'custom';

function getRange(period: Period, customYear: number, customMonth: number): { from: number; to: number; label: string } {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    if (period === 'this-month') {
        return { from: new Date(y, m, 1).getTime(), to: new Date(y, m + 1, 1).getTime(), label: now.toLocaleString('en-US', { month: 'long', year: 'numeric' }) };
    }
    if (period === 'last-month') {
        return { from: new Date(y, m - 1, 1).getTime(), to: new Date(y, m, 1).getTime(), label: new Date(y, m - 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }) };
    }
    if (period === 'last-3') {
        return { from: new Date(y, m - 2, 1).getTime(), to: new Date(y, m + 1, 1).getTime(), label: 'Last 3 Months' };
    }
    if (period === 'this-year') {
        return { from: new Date(y, 0, 1).getTime(), to: new Date(y + 1, 0, 1).getTime(), label: `Year ${y}` };
    }
    if (period === 'last-year') {
        return { from: new Date(y - 1, 0, 1).getTime(), to: new Date(y, 0, 1).getTime(), label: `Year ${y - 1}` };
    }
    if (period === 'custom') {
        return { from: new Date(customYear, customMonth, 1).getTime(), to: new Date(customYear, customMonth + 1, 1).getTime(), label: new Date(customYear, customMonth).toLocaleString('en-US', { month: 'long', year: 'numeric' }) };
    }
    return { from: 0, to: Infinity, label: 'All Time' };
}

function monthKey(ts: number): string {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(key: string): string {
    const [y, m] = key.split('-');
    return new Date(Number(y), Number(m) - 1).toLocaleString('en-US', { month: 'short', year: 'numeric' });
}

function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
    const escape = (v: string | number) => {
        const s = String(v ?? '');
        return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [headers, ...rows].map(r => r.map(escape).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const ReportsManager: React.FC = () => {
    const ac = useAdminCurrency();
    const [invoices, setInvoices] = useState<Invoice[]>([]);
    const [orders, setOrders]     = useState<Order[]>([]);
    const [clients, setClients]   = useState<Client[]>([]);
    const [services, setServices] = useState<Service[]>([]);
    const [loading, setLoading]   = useState(true);

    const [period, setPeriod]           = useState<Period>('this-month');
    const [customYear, setCustomYear]   = useState(new Date().getFullYear());
    const [customMonth, setCustomMonth] = useState(new Date().getMonth());
    const [activeReport, setActiveReport] = useState<'overview' | 'revenue' | 'invoices' | 'orders' | 'clients'>('overview');

    const yearOptions = useMemo(() => {
        const y = new Date().getFullYear();
        return Array.from({ length: 5 }, (_, i) => y - i);
    }, []);

    useEffect(() => {
        let loaded = 0;
        const done = () => { if (++loaded === 4) setLoading(false); };

        const u1 = onValue(query(ref(db, 'adminData/invoices'), orderByChild('createdAt'), limitToLast(2000)), snap => {
            setInvoices(snap.exists() ? Object.values(snap.val()) as Invoice[] : []);
            done();
        }, done);
        const u2 = onValue(query(ref(db, 'adminData/orders'), orderByChild('createdAt'), limitToLast(2000)), snap => {
            setOrders(snap.exists() ? Object.values(snap.val()) as Order[] : []);
            done();
        }, done);
        const u3 = onValue(query(ref(db, 'adminData/clients'), orderByChild('createdAt'), limitToLast(2000)), snap => {
            setClients(snap.exists() ? Object.values(snap.val()) as Client[] : []);
            done();
        }, done);
        const u4 = onValue(query(ref(db, 'adminData/services'), orderByChild('createdAt'), limitToLast(2000)), snap => {
            setServices(snap.exists() ? Object.values(snap.val()) as Service[] : []);
            done();
        }, done);
        return () => { u1(); u2(); u3(); u4(); };
    }, []);

    const range = useMemo(() => getRange(period, customYear, customMonth), [period, customYear, customMonth]);

    const filteredInvoices = useMemo(() => invoices.filter(i => i.createdAt >= range.from && i.createdAt < range.to), [invoices, range]);
    const filteredOrders   = useMemo(() => orders.filter(o => o.createdAt >= range.from && o.createdAt < range.to), [orders, range]);
    const filteredClients  = useMemo(() => clients.filter(c => c.createdAt >= range.from && c.createdAt < range.to), [clients, range]);

    const revenue    = useMemo(() => filteredInvoices.filter(i => i.status === 'paid').reduce((s, i) => s + (i.total || 0), 0), [filteredInvoices]);
    const paid       = useMemo(() => filteredInvoices.filter(i => i.status === 'paid').length, [filteredInvoices]);
    const unpaid     = useMemo(() => filteredInvoices.filter(i => i.status === 'unpaid').length, [filteredInvoices]);
    const overdue    = useMemo(() => filteredInvoices.filter(i => i.status === 'overdue').length, [filteredInvoices]);
    const cancelled  = useMemo(() => filteredInvoices.filter(i => i.status === 'cancelled').length, [filteredInvoices]);

    const newOrders     = useMemo(() => filteredOrders.filter(o => o.status === 'pending').length, [filteredOrders]);
    const activeOrders  = useMemo(() => filteredOrders.filter(o => o.status === 'active').length, [filteredOrders]);
    const completedOrders = useMemo(() => filteredOrders.filter(o => o.status === 'completed').length, [filteredOrders]);
    const cancelledOrders = useMemo(() => filteredOrders.filter(o => o.status === 'cancelled').length, [filteredOrders]);

    const totalActiveServices = useMemo(() => services.filter(s => s.status === 'active').length, [services]);

    // Monthly revenue breakdown (always show last 12 months or within period)
    const monthlyRevenue = useMemo(() => {
        const map: Record<string, number> = {};
        const src = period === 'all' ? invoices : filteredInvoices;
        src.filter(i => i.status === 'paid').forEach(i => {
            const k = monthKey(i.createdAt);
            map[k] = (map[k] || 0) + (i.total || 0);
        });
        return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
    }, [invoices, filteredInvoices, period]);

    const maxRevenue = useMemo(() => Math.max(...monthlyRevenue.map(([, v]) => v), 1), [monthlyRevenue]);

    // Monthly orders
    const monthlyOrders = useMemo(() => {
        const map: Record<string, number> = {};
        const src = period === 'all' ? orders : filteredOrders;
        src.forEach(o => { const k = monthKey(o.createdAt); map[k] = (map[k] || 0) + 1; });
        return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
    }, [orders, filteredOrders, period]);

    // ── Download helpers ──────────────────────────────────────────────────
    const downloadInvoiceReport = () => {
        const rows = filteredInvoices.map(i => [
            i.invoiceNumber, i.clientName,
            new Date(i.createdAt).toLocaleDateString(), i.dueDate || '',
            i.status, i.total
        ]);
        downloadCSV(`invoices-${range.label.replace(/\s+/g, '-')}.csv`,
            ['Invoice No', 'Client', 'Date', 'Due Date', 'Status', 'Amount (PKR)'], rows);
    };
    const downloadOrderReport = () => {
        const rows = filteredOrders.map(o => [
            o.orderNumber || o.id, o.clientName, o.planName || '',
            new Date(o.createdAt).toLocaleDateString(), o.status, o.total || ''
        ]);
        downloadCSV(`orders-${range.label.replace(/\s+/g, '-')}.csv`,
            ['Order No', 'Client', 'Plan', 'Date', 'Status', 'Amount (PKR)'], rows);
    };
    const downloadClientReport = () => {
        const rows = filteredClients.map(c => [
            c.name || `${c.firstName || ''} ${c.lastName || ''}`.trim(),
            c.email, new Date(c.createdAt).toLocaleDateString(), c.status
        ]);
        downloadCSV(`clients-${range.label.replace(/\s+/g, '-')}.csv`,
            ['Name', 'Email', 'Joined', 'Status'], rows);
    };
    const downloadRevenueReport = () => {
        const rows = monthlyRevenue.map(([k, v]) => [monthLabel(k), v]);
        downloadCSV(`revenue-${range.label.replace(/\s+/g, '-')}.csv`,
            ['Month', 'Revenue (PKR)'], rows);
    };
    const downloadFullReport = () => {
        const rows: (string | number)[][] = [];
        rows.push(['=== REVENUE SUMMARY ===']);
        rows.push(['Period', range.label]);
        rows.push(['Total Revenue (PKR)', revenue]);
        rows.push(['Paid Invoices', paid]);
        rows.push(['Unpaid Invoices', unpaid]);
        rows.push(['Overdue Invoices', overdue]);
        rows.push(['Total Orders', filteredOrders.length]);
        rows.push(['New Clients', filteredClients.length]);
        rows.push([]);
        rows.push(['=== MONTHLY REVENUE ===']);
        rows.push(['Month', 'Revenue (PKR)']);
        monthlyRevenue.forEach(([k, v]) => rows.push([monthLabel(k), v]));
        rows.push([]);
        rows.push(['=== INVOICES ===']);
        rows.push(['Invoice No', 'Client', 'Date', 'Status', 'Amount']);
        filteredInvoices.forEach(i => rows.push([i.invoiceNumber, i.clientName, new Date(i.createdAt).toLocaleDateString(), i.status, i.total]));
        downloadCSV(`full-report-${range.label.replace(/\s+/g, '-')}.csv`, [], rows);
    };

    const statCard = (icon: string, label: string, value: string, color: string, sub?: string) => (
        <div className={`bg-white rounded-2xl p-5 shadow-sm border border-gray-100`}>
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${color}`}>
                <i className={`fas ${icon} text-white text-sm`}></i>
            </div>
            <div className="text-2xl font-extrabold text-gray-800 leading-none">{value}</div>
            <div className="text-xs font-semibold text-gray-400 mt-1.5 uppercase tracking-wide">{label}</div>
            {sub && <div className="text-xs text-gray-400 mt-1">{sub}</div>}
        </div>
    );

    const tabBtn = (id: typeof activeReport, label: string, icon: string) => (
        <button onClick={() => setActiveReport(id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all ${activeReport === id ? 'bg-primary text-white shadow-sm' : 'bg-white text-gray-500 hover:bg-gray-50 border border-gray-200'}`}>
            <i className={`fas ${icon}`}></i>{label}
        </button>
    );

    if (loading) return (
        <div className="h-full flex items-center justify-center">
            <div className="text-center"><i className="fas fa-chart-bar text-4xl text-primary/30 mb-3"></i><p className="text-gray-400">Loading reports…</p></div>
        </div>
    );

    return (
        <div className="h-full overflow-y-auto">
            <div className="p-6 space-y-6 max-w-7xl mx-auto">

                {/* ── Header ── */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h2 className="text-2xl font-extrabold text-gray-800">Business Reports</h2>
                        <p className="text-sm text-gray-400 mt-0.5">Analytics &amp; exportable data for <span className="font-semibold text-primary">{range.label}</span></p>
                    </div>
                    <button onClick={downloadFullReport}
                        className="flex items-center gap-2 bg-secondary text-white px-4 py-2.5 rounded-xl font-bold text-sm shadow-sm hover:bg-secondary/90 transition-all">
                        <i className="fas fa-file-download"></i> Download Full Report
                    </button>
                </div>

                {/* ── Period Filter ── */}
                <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-gray-400 uppercase tracking-widest mr-2">Period:</span>
                        {([
                            ['this-month', 'This Month'], ['last-month', 'Last Month'],
                            ['last-3', 'Last 3 Months'], ['this-year', 'This Year'],
                            ['last-year', 'Last Year'], ['all', 'All Time'], ['custom', 'Custom'],
                        ] as [Period, string][]).map(([id, lbl]) => (
                            <button key={id} onClick={() => setPeriod(id)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${period === id ? 'bg-primary text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
                                {lbl}
                            </button>
                        ))}
                        {period === 'custom' && (
                            <div className="flex items-center gap-2 ml-2">
                                <select value={customMonth} onChange={e => setCustomMonth(Number(e.target.value))}
                                    className="border border-gray-200 rounded-lg px-2 py-1 text-xs font-medium text-gray-700 bg-white">
                                    {MONTHS.map((m, i) => <option key={i} value={i}>{m}</option>)}
                                </select>
                                <select value={customYear} onChange={e => setCustomYear(Number(e.target.value))}
                                    className="border border-gray-200 rounded-lg px-2 py-1 text-xs font-medium text-gray-700 bg-white">
                                    {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                            </div>
                        )}
                    </div>
                </div>

                {/* ── Summary Cards ── */}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                    {statCard('fa-coins', 'Revenue', ac.format(revenue), 'bg-primary')}
                    {statCard('fa-check-circle', 'Paid', String(paid), 'bg-green-500', 'Invoices')}
                    {statCard('fa-clock', 'Unpaid', String(unpaid), 'bg-amber-500', 'Invoices')}
                    {statCard('fa-exclamation-triangle', 'Overdue', String(overdue), 'bg-red-500', 'Invoices')}
                    {statCard('fa-shopping-cart', 'Orders', String(filteredOrders.length), 'bg-blue-500')}
                    {statCard('fa-user-plus', 'New Clients', String(filteredClients.length), 'bg-purple-500')}
                </div>

                {/* ── Report Tabs ── */}
                <div className="flex flex-wrap gap-2">
                    {tabBtn('overview', 'Overview', 'fa-chart-pie')}
                    {tabBtn('revenue', 'Revenue', 'fa-coins')}
                    {tabBtn('invoices', 'Invoices', 'fa-file-invoice-dollar')}
                    {tabBtn('orders', 'Orders', 'fa-shopping-cart')}
                    {tabBtn('clients', 'Clients', 'fa-users')}
                </div>

                {/* ── Overview ── */}
                {activeReport === 'overview' && (
                    <div className="space-y-6">
                        {/* Revenue chart */}
                        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                            <div className="flex items-center justify-between mb-5">
                                <div>
                                    <h3 className="font-extrabold text-gray-800">Monthly Revenue</h3>
                                    <p className="text-xs text-gray-400 mt-0.5">Paid invoice amounts by month</p>
                                </div>
                                <button onClick={downloadRevenueReport} className="flex items-center gap-1.5 text-xs font-bold text-primary hover:text-primary/70 transition-colors">
                                    <i className="fas fa-download"></i> CSV
                                </button>
                            </div>
                            {monthlyRevenue.length === 0 ? (
                                <div className="py-10 text-center text-gray-300"><i className="fas fa-chart-bar text-3xl mb-2"></i><p className="text-sm">No revenue data for this period.</p></div>
                            ) : (
                                <div className="space-y-3">
                                    {monthlyRevenue.map(([k, v]) => (
                                        <div key={k} className="flex items-center gap-3">
                                            <div className="w-24 text-xs font-semibold text-gray-400 text-right flex-shrink-0">{monthLabel(k)}</div>
                                            <div className="flex-1 bg-gray-100 rounded-full h-6 relative overflow-hidden">
                                                <div className="absolute inset-y-0 left-0 bg-primary rounded-full transition-all"
                                                    style={{ width: `${Math.max(2, (v / maxRevenue) * 100)}%` }}></div>
                                            </div>
                                            <div className="w-32 text-xs font-bold text-gray-700 flex-shrink-0">{ac.format(v)}</div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Orders + Invoice status side by side */}
                        <div className="grid md:grid-cols-2 gap-6">
                            <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                                <h3 className="font-extrabold text-gray-800 mb-4">Invoice Breakdown</h3>
                                {[
                                    { label: 'Paid', count: paid, color: 'bg-green-500', pct: filteredInvoices.length },
                                    { label: 'Unpaid', count: unpaid, color: 'bg-amber-400', pct: filteredInvoices.length },
                                    { label: 'Overdue', count: overdue, color: 'bg-red-500', pct: filteredInvoices.length },
                                    { label: 'Cancelled', count: cancelled, color: 'bg-gray-300', pct: filteredInvoices.length },
                                ].map(({ label, count, color, pct }) => (
                                    <div key={label} className="flex items-center gap-3 mb-3">
                                        <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${color}`}></div>
                                        <div className="flex-1">
                                            <div className="flex justify-between text-sm mb-1">
                                                <span className="font-medium text-gray-600">{label}</span>
                                                <span className="font-bold text-gray-800">{count}</span>
                                            </div>
                                            <div className="bg-gray-100 rounded-full h-1.5">
                                                <div className={`h-1.5 rounded-full ${color}`} style={{ width: pct ? `${(count / pct) * 100}%` : '0%' }}></div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                                {filteredInvoices.length === 0 && <p className="text-sm text-gray-300 text-center py-4">No invoices for this period.</p>}
                            </div>

                            <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                                <h3 className="font-extrabold text-gray-800 mb-4">Order Breakdown</h3>
                                {[
                                    { label: 'Pending', count: newOrders, color: 'bg-amber-400' },
                                    { label: 'Active', count: activeOrders, color: 'bg-green-500' },
                                    { label: 'Completed', count: completedOrders, color: 'bg-blue-500' },
                                    { label: 'Cancelled', count: cancelledOrders, color: 'bg-gray-300' },
                                ].map(({ label, count, color }) => (
                                    <div key={label} className="flex items-center gap-3 mb-3">
                                        <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${color}`}></div>
                                        <div className="flex-1">
                                            <div className="flex justify-between text-sm mb-1">
                                                <span className="font-medium text-gray-600">{label}</span>
                                                <span className="font-bold text-gray-800">{count}</span>
                                            </div>
                                            <div className="bg-gray-100 rounded-full h-1.5">
                                                <div className={`h-1.5 rounded-full ${color}`} style={{ width: filteredOrders.length ? `${(count / filteredOrders.length) * 100}%` : '0%' }}></div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                                {filteredOrders.length === 0 && <p className="text-sm text-gray-300 text-center py-4">No orders for this period.</p>}
                            </div>
                        </div>

                        {/* Quick stats row */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 text-center">
                                <div className="text-3xl font-extrabold text-primary">{totalActiveServices}</div>
                                <div className="text-xs text-gray-400 mt-1 font-semibold uppercase tracking-wide">Active Services</div>
                                <div className="text-xs text-gray-300 mt-0.5">All time</div>
                            </div>
                            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 text-center">
                                <div className="text-3xl font-extrabold text-blue-600">{clients.length}</div>
                                <div className="text-xs text-gray-400 mt-1 font-semibold uppercase tracking-wide">Total Clients</div>
                                <div className="text-xs text-gray-300 mt-0.5">All time</div>
                            </div>
                            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 text-center">
                                <div className="text-3xl font-extrabold text-amber-500">{unpaid + overdue}</div>
                                <div className="text-xs text-gray-400 mt-1 font-semibold uppercase tracking-wide">Outstanding</div>
                                <div className="text-xs text-gray-300 mt-0.5">Unpaid + overdue</div>
                            </div>
                            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 text-center">
                                <div className="text-3xl font-extrabold text-green-600">
                                    {filteredInvoices.length ? Math.round((paid / filteredInvoices.length) * 100) : 0}%
                                </div>
                                <div className="text-xs text-gray-400 mt-1 font-semibold uppercase tracking-wide">Collection Rate</div>
                                <div className="text-xs text-gray-300 mt-0.5">Paid vs total</div>
                            </div>
                        </div>
                    </div>
                )}

                {/* ── Revenue Report ── */}
                {activeReport === 'revenue' && (
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
                            <div>
                                <h3 className="font-extrabold text-gray-800">Revenue Report — {range.label}</h3>
                                <p className="text-xs text-gray-400 mt-0.5">{monthlyRevenue.length} month(s) of data</p>
                            </div>
                            <button onClick={downloadRevenueReport} className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-xl text-sm font-bold shadow-sm hover:bg-primary/90">
                                <i className="fas fa-download"></i> Download CSV
                            </button>
                        </div>
                        {monthlyRevenue.length === 0 ? (
                            <div className="py-16 text-center text-gray-300"><i className="fas fa-coins text-3xl mb-3"></i><p>No revenue data for this period.</p></div>
                        ) : (
                            <table className="w-full text-sm">
                                <thead><tr className="bg-gray-50 border-b border-gray-100">
                                    <th className="text-left px-6 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Month</th>
                                    <th className="text-right px-6 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Revenue</th>
                                    <th className="text-right px-6 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Orders</th>
                                </tr></thead>
                                <tbody>
                                    {monthlyRevenue.map(([k, v], i) => {
                                        const mOrders = monthlyOrders.find(([mk]) => mk === k)?.[1] || 0;
                                        return (
                                            <tr key={k} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                                                <td className="px-6 py-3.5 font-semibold text-gray-700">{monthLabel(k)}</td>
                                                <td className="px-6 py-3.5 text-right font-bold text-primary">{ac.format(v)}</td>
                                                <td className="px-6 py-3.5 text-right text-gray-500">{mOrders}</td>
                                            </tr>
                                        );
                                    })}
                                    <tr className="bg-primary/5 border-t-2 border-primary/20">
                                        <td className="px-6 py-3.5 font-extrabold text-gray-800">Total</td>
                                        <td className="px-6 py-3.5 text-right font-extrabold text-primary">{ac.format(revenue)}</td>
                                        <td className="px-6 py-3.5 text-right font-extrabold text-gray-700">{filteredOrders.length}</td>
                                    </tr>
                                </tbody>
                            </table>
                        )}
                    </div>
                )}

                {/* ── Invoices Report ── */}
                {activeReport === 'invoices' && (
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
                            <div>
                                <h3 className="font-extrabold text-gray-800">Invoices — {range.label}</h3>
                                <p className="text-xs text-gray-400 mt-0.5">{filteredInvoices.length} invoice(s) · Revenue: {ac.format(revenue)}</p>
                            </div>
                            <button onClick={downloadInvoiceReport} className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-xl text-sm font-bold shadow-sm hover:bg-primary/90">
                                <i className="fas fa-download"></i> Download CSV
                            </button>
                        </div>
                        {filteredInvoices.length === 0 ? (
                            <div className="py-16 text-center text-gray-300"><i className="fas fa-file-invoice text-3xl mb-3"></i><p>No invoices for this period.</p></div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead><tr className="bg-gray-50 border-b border-gray-100">
                                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Invoice</th>
                                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Client</th>
                                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Date</th>
                                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Status</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Amount</th>
                                    </tr></thead>
                                    <tbody>
                                        {[...filteredInvoices].sort((a, b) => b.createdAt - a.createdAt).map((inv, i) => {
                                            const sc: Record<string, string> = { paid: 'bg-green-100 text-green-700', unpaid: 'bg-amber-100 text-amber-700', overdue: 'bg-red-100 text-red-700', cancelled: 'bg-gray-100 text-gray-500' };
                                            return (
                                                <tr key={inv.id} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                                                    <td className="px-4 py-3 font-bold text-gray-700">{inv.invoiceNumber}</td>
                                                    <td className="px-4 py-3 text-gray-600">{inv.clientName}</td>
                                                    <td className="px-4 py-3 text-gray-400">{new Date(inv.createdAt).toLocaleDateString()}</td>
                                                    <td className="px-4 py-3">
                                                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${sc[inv.status] || 'bg-gray-100 text-gray-500'}`}>
                                                            {inv.status.toUpperCase()}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-right font-semibold text-gray-700">{ac.format(inv.total)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* ── Orders Report ── */}
                {activeReport === 'orders' && (
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
                            <div>
                                <h3 className="font-extrabold text-gray-800">Orders — {range.label}</h3>
                                <p className="text-xs text-gray-400 mt-0.5">{filteredOrders.length} order(s)</p>
                            </div>
                            <button onClick={downloadOrderReport} className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-xl text-sm font-bold shadow-sm hover:bg-primary/90">
                                <i className="fas fa-download"></i> Download CSV
                            </button>
                        </div>
                        {filteredOrders.length === 0 ? (
                            <div className="py-16 text-center text-gray-300"><i className="fas fa-shopping-cart text-3xl mb-3"></i><p>No orders for this period.</p></div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead><tr className="bg-gray-50 border-b border-gray-100">
                                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Order</th>
                                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Client</th>
                                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Plan</th>
                                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Date</th>
                                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Status</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Amount</th>
                                    </tr></thead>
                                    <tbody>
                                        {[...filteredOrders].sort((a, b) => b.createdAt - a.createdAt).map((ord, i) => {
                                            const sc: Record<string, string> = { pending: 'bg-amber-100 text-amber-700', active: 'bg-green-100 text-green-700', completed: 'bg-blue-100 text-blue-700', cancelled: 'bg-gray-100 text-gray-500' };
                                            return (
                                                <tr key={ord.id} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                                                    <td className="px-4 py-3 font-bold text-gray-700">{ord.orderNumber || ord.id.slice(-6).toUpperCase()}</td>
                                                    <td className="px-4 py-3 text-gray-600">{ord.clientName}</td>
                                                    <td className="px-4 py-3 text-gray-500">{ord.planName || '—'}</td>
                                                    <td className="px-4 py-3 text-gray-400">{new Date(ord.createdAt).toLocaleDateString()}</td>
                                                    <td className="px-4 py-3">
                                                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${sc[ord.status] || 'bg-gray-100 text-gray-500'}`}>
                                                            {ord.status.toUpperCase()}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-right font-semibold text-gray-700">{ord.total ? ac.format(ord.total) : '—'}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* ── Clients Report ── */}
                {activeReport === 'clients' && (
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
                            <div>
                                <h3 className="font-extrabold text-gray-800">New Clients — {range.label}</h3>
                                <p className="text-xs text-gray-400 mt-0.5">{filteredClients.length} new client(s) · {clients.length} total</p>
                            </div>
                            <button onClick={downloadClientReport} className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-xl text-sm font-bold shadow-sm hover:bg-primary/90">
                                <i className="fas fa-download"></i> Download CSV
                            </button>
                        </div>
                        {filteredClients.length === 0 ? (
                            <div className="py-16 text-center text-gray-300"><i className="fas fa-users text-3xl mb-3"></i><p>No new clients for this period.</p></div>
                        ) : (
                            <table className="w-full text-sm">
                                <thead><tr className="bg-gray-50 border-b border-gray-100">
                                    <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Name</th>
                                    <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Email</th>
                                    <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Joined</th>
                                    <th className="text-left px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Status</th>
                                </tr></thead>
                                <tbody>
                                    {[...filteredClients].sort((a, b) => b.createdAt - a.createdAt).map((c, i) => {
                                        const name = c.name || `${c.firstName || ''} ${c.lastName || ''}`.trim() || 'Unknown';
                                        const sc: Record<string, string> = { active: 'bg-green-100 text-green-700', suspended: 'bg-red-100 text-red-700', inactive: 'bg-gray-100 text-gray-500' };
                                        return (
                                            <tr key={c.id} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                                                <td className="px-4 py-3 font-semibold text-gray-700">{name}</td>
                                                <td className="px-4 py-3 text-gray-500">{c.email}</td>
                                                <td className="px-4 py-3 text-gray-400">{new Date(c.createdAt).toLocaleDateString()}</td>
                                                <td className="px-4 py-3">
                                                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${sc[c.status] || 'bg-gray-100 text-gray-500'}`}>
                                                        {(c.status || 'active').toUpperCase()}
                                                    </span>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        )}
                    </div>
                )}

            </div>
        </div>
    );
};

export default ReportsManager;

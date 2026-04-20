import React, { useState } from 'react';
import { Invoice } from '../../types';
import InvoiceModal from './InvoiceModal';
import { useAdminCurrency } from '../../utils/useAdminCurrency';

interface Props {
    invoices: Invoice[];
    loading: boolean;
}

const STATUS_STYLES: Record<string, string> = {
    paid: 'bg-green-100 text-green-700',
    unpaid: 'bg-red-100 text-red-700',
    overdue: 'bg-orange-100 text-orange-700',
    cancelled: 'bg-gray-100 text-gray-600',
};

const ClientInvoices: React.FC<Props> = ({ invoices, loading }) => {
    const ac = useAdminCurrency();
    const [filter, setFilter] = useState<'all' | 'unpaid' | 'paid' | 'overdue'>('all');
    const [viewing, setViewing] = useState<Invoice | null>(null);

    const filtered = filter === 'all' ? invoices : invoices.filter(i => i.status === filter);
    const totalUnpaid = invoices.filter(i => i.status === 'unpaid' || i.status === 'overdue').reduce((s, i) => s + i.total, 0);
    const totalPaid = invoices.filter(i => i.status === 'paid').reduce((s, i) => s + i.total, 0);

    if (loading) return (
        <div className="flex items-center justify-center h-48">
            <i className="fas fa-spinner fa-spin text-2xl text-primary"></i>
        </div>
    );

    return (
        <div>
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-secondary">Invoices</h1>
                <p className="text-gray-500 mt-1">View your billing history and payment status</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <p className="text-xs font-bold text-gray-400 uppercase mb-1">Total Invoices</p>
                    <p className="text-2xl font-bold text-secondary">{invoices.length}</p>
                </div>
                <div className={`rounded-2xl border shadow-sm p-5 ${totalUnpaid > 0 ? 'bg-red-50 border-red-200' : 'bg-white border-gray-100'}`}>
                    <p className={`text-xs font-bold uppercase mb-1 ${totalUnpaid > 0 ? 'text-red-400' : 'text-gray-400'}`}>Amount Due</p>
                    <p className={`text-2xl font-bold ${totalUnpaid > 0 ? 'text-red-600' : 'text-secondary'}`}>{ac.format(totalUnpaid)}</p>
                </div>
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <p className="text-xs font-bold text-gray-400 uppercase mb-1">Total Paid</p>
                    <p className="text-2xl font-bold text-green-600">{ac.format(totalPaid)}</p>
                </div>
            </div>

            <div className="flex gap-2 mb-4 flex-wrap">
                {(['all', 'unpaid', 'overdue', 'paid'] as const).map(f => (
                    <button key={f} onClick={() => setFilter(f)}
                        className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all ${filter === f ? 'bg-secondary text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary hover:text-primary'}`}>
                        {f.charAt(0).toUpperCase() + f.slice(1)}
                        <span className="ml-1.5 text-xs opacity-60">({f === 'all' ? invoices.length : invoices.filter(i => i.status === f).length})</span>
                    </button>
                ))}
            </div>

            {filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-100 p-14 text-center">
                    <i className="fas fa-file-invoice text-4xl text-gray-200 mb-4 block"></i>
                    <p className="font-semibold text-gray-500">No invoices found</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-gray-100 bg-gray-50">
                                    <th className="text-left text-xs font-bold text-gray-400 uppercase tracking-wide p-4">Invoice #</th>
                                    <th className="text-left text-xs font-bold text-gray-400 uppercase tracking-wide p-4 hidden sm:table-cell">Issued</th>
                                    <th className="text-left text-xs font-bold text-gray-400 uppercase tracking-wide p-4">Due Date</th>
                                    <th className="text-left text-xs font-bold text-gray-400 uppercase tracking-wide p-4">Amount</th>
                                    <th className="text-left text-xs font-bold text-gray-400 uppercase tracking-wide p-4">Status</th>
                                    <th className="text-left text-xs font-bold text-gray-400 uppercase tracking-wide p-4"></th>
                                </tr>
                            </thead>
                            <tbody>
                                {filtered.sort((a, b) => b.createdAt - a.createdAt).map(inv => (
                                    <tr key={inv.id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                                        <td className="p-4 font-bold text-secondary text-sm">{inv.invoiceNumber}</td>
                                        <td className="p-4 text-sm text-gray-500 hidden sm:table-cell">{new Date(inv.createdAt).toLocaleDateString()}</td>
                                        <td className="p-4 text-sm">
                                            <span className={inv.status === 'overdue' ? 'font-semibold text-red-600' : 'text-gray-600'}>{inv.dueDate}</span>
                                        </td>
                                        <td className="p-4 font-bold text-secondary">{ac.format(inv.total)}</td>
                                        <td className="p-4">
                                            <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${STATUS_STYLES[inv.status] || 'bg-gray-100 text-gray-600'}`}>
                                                {inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                                            </span>
                                        </td>
                                        <td className="p-4">
                                            <button onClick={() => setViewing(inv)} className="text-xs font-semibold text-accent hover:underline flex items-center gap-1">
                                                <i className="fas fa-eye"></i> View
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {viewing && (
                <InvoiceModal invoice={viewing} onClose={() => setViewing(null)} />
            )}
        </div>
    );
};

export default ClientInvoices;

import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove, update, get, query, orderByChild, limitToLast } from 'firebase/database';
import { Invoice, InvoiceItem, Client } from '../../types';
import { useAdminCurrency } from '../../utils/useAdminCurrency';

const STATUS_STYLES: Record<Invoice['status'], string> = {
    paid: 'bg-green-100 text-green-700',
    unpaid: 'bg-yellow-100 text-yellow-700',
    overdue: 'bg-red-100 text-red-700',
    cancelled: 'bg-gray-100 text-gray-500',
};

const emptyInvoice = (): Omit<Invoice, 'id' | 'createdAt' | 'invoiceNumber'> => ({
    clientId: '', clientName: '', items: [{ description: '', amount: 0 }],
    total: 0, status: 'unpaid', dueDate: '', notes: '',
});

const InvoiceManager: React.FC = () => {
    const ac = useAdminCurrency();
    const [invoices, setInvoices] = useState<Invoice[]>([]);
    const [clients, setClients] = useState<Client[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<'all' | Invoice['status']>('all');
    const [modalOpen, setModalOpen] = useState(false);
    const [viewInvoice, setViewInvoice] = useState<Invoice | null>(null);
    const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
    const [form, setForm] = useState(emptyInvoice());
    const [saving, setSaving] = useState(false);
    const [allInvoices, setAllInvoices] = useState<Invoice[]>([]);
    const [searchFetching, setSearchFetching] = useState(false);

    useEffect(() => {
        if (!search.trim()) { setAllInvoices([]); return; }
        const t = setTimeout(async () => {
            setSearchFetching(true);
            try {
                const snap = await get(ref(db, 'adminData/invoices'));
                if (snap.exists()) {
                    const data: Invoice[] = Object.values(snap.val());
                    data.sort((a, b) => b.createdAt - a.createdAt);
                    setAllInvoices(data);
                }
            } catch {} finally { setSearchFetching(false); }
        }, 400);
        return () => clearTimeout(t);
    }, [search]);

    useEffect(() => {
        const u1 = onValue(query(ref(db, 'adminData/invoices'), orderByChild('createdAt'), limitToLast(200)), snap => {
            const data: Invoice[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => b.createdAt - a.createdAt);
            setInvoices(data);
            setLoading(false);
        }, () => { setLoading(false); });
        const u2 = onValue(query(ref(db, 'adminData/clients'), orderByChild('createdAt'), limitToLast(500)), snap => {
            setClients(snap.exists() ? Object.values(snap.val()) : []);
        }, () => {});
        return () => { u1(); u2(); };
    }, []);

    const calcTotal = (items: InvoiceItem[]) => items.reduce((sum, i) => sum + Number(i.amount), 0);

    const updateItem = (idx: number, field: keyof InvoiceItem, value: string | number) => {
        const newItems = [...form.items];
        newItems[idx] = { ...newItems[idx], [field]: field === 'amount' ? Number(value) : value };
        setForm({ ...form, items: newItems, total: calcTotal(newItems) });
    };

    const addItem = () => setForm({ ...form, items: [...form.items, { description: '', amount: 0 }] });
    const removeItem = (idx: number) => {
        const newItems = form.items.filter((_, i) => i !== idx);
        setForm({ ...form, items: newItems, total: calcTotal(newItems) });
    };

    const handleClientChange = (clientId: string) => {
        const client = clients.find(c => c.id === clientId);
        setForm({ ...form, clientId, clientName: client ? client.name : '' });
    };

    const openAdd = () => { setEditingInvoice(null); setForm(emptyInvoice()); setModalOpen(true); };
    const openEdit = (inv: Invoice) => {
        setEditingInvoice(inv);
        setForm({ clientId: inv.clientId, clientName: inv.clientName, items: inv.items, total: inv.total, status: inv.status, dueDate: inv.dueDate, notes: inv.notes || '' });
        setModalOpen(true);
    };

    const handleSave = async () => {
        if (!form.clientName.trim()) return alert('Please select a client.');
        if (form.items.some(i => !i.description.trim())) return alert('All line items need a description.');
        setSaving(true);
        try {
            const id = editingInvoice ? editingInvoice.id : `inv_${Date.now()}`;
            const invNumber = editingInvoice ? editingInvoice.invoiceNumber : `INV-${String(invoices.length + 1).padStart(4, '0')}`;
            await set(ref(db, `adminData/invoices/${id}`), { ...form, id, invoiceNumber: invNumber, createdAt: editingInvoice ? editingInvoice.createdAt : Date.now() });
            setModalOpen(false);
        } catch (err: any) {
            alert('Failed to save: ' + (err?.message || 'Permission denied. Check your Firebase rules.'));
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (!window.confirm('Delete this invoice?')) return;
        try {
            await remove(ref(db, `adminData/invoices/${id}`));
        } catch (err: any) {
            alert('Failed to delete: ' + (err?.message || 'Permission denied.'));
        }
    };

    const toggleStatus = async (inv: Invoice) => {
        try {
            const newStatus = inv.status === 'paid' ? 'unpaid' : 'paid';
            const updates: any = { status: newStatus };
            if (newStatus === 'paid') updates.paidDate = new Date().toISOString().split('T')[0];
            await update(ref(db, `adminData/invoices/${inv.id}`), updates);
        } catch (err: any) {
            alert('Failed to update status: ' + (err?.message || 'Permission denied.'));
        }
    };

    const invoiceSource = search && allInvoices.length > 0 ? allInvoices : invoices;
    const filtered = invoiceSource.filter(inv => {
        const matchSearch = !search || inv.clientName.toLowerCase().includes(search.toLowerCase()) || inv.invoiceNumber.toLowerCase().includes(search.toLowerCase());
        const matchStatus = filterStatus === 'all' || inv.status === filterStatus;
        return matchSearch && matchStatus;
    });

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <i className={`fas ${searchFetching ? 'fa-spinner fa-spin text-indigo-400' : 'fa-search text-gray-400'} absolute left-3 top-1/2 -translate-y-1/2 text-sm`}></i>
                    <input type="text" placeholder="Search by client or invoice number..." value={search} onChange={e => setSearch(e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                    {search && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">{searchFetching ? 'Searching all…' : `${filtered.length} found`}</span>}
                </div>
                <select value={filterStatus} onChange={e => setFilterStatus(e.target.value as any)} className="px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                    <option value="all">All Statuses</option>
                    <option value="unpaid">Unpaid</option>
                    <option value="paid">Paid</option>
                    <option value="overdue">Overdue</option>
                    <option value="cancelled">Cancelled</option>
                </select>
                <button onClick={openAdd} className="bg-primary hover:bg-primaryDark text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all flex items-center gap-2 whitespace-nowrap">
                    <i className="fas fa-plus"></i> Create Invoice
                </button>
            </div>

            {loading ? (
                <div className="flex items-center justify-center h-48"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                    <i className="fas fa-file-invoice text-4xl mb-3 block opacity-30"></i>
                    <p className="font-medium">{invoices.length === 0 ? 'No invoices yet. Create your first invoice.' : 'No invoices match your search.'}</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Invoice</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Client</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Total</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Status</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Due Date</th>
                                    <th className="px-5 py-3"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {filtered.map(inv => (
                                    <tr key={inv.id} className="hover:bg-gray-50/70 transition-colors">
                                        <td className="px-5 py-4">
                                            <div className="font-bold text-gray-800">{inv.invoiceNumber}</div>
                                            <div className="text-gray-500 text-xs mt-0.5">{new Date(inv.createdAt).toLocaleDateString()}</div>
                                        </td>
                                        <td className="px-5 py-4 text-gray-700 font-medium hidden md:table-cell">{inv.clientName}</td>
                                        <td className="px-5 py-4 font-bold text-gray-800">{ac.format(inv.total)}</td>
                                        <td className="px-5 py-4">
                                            <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${STATUS_STYLES[inv.status]}`}>{inv.status}</span>
                                        </td>
                                        <td className="px-5 py-4 text-gray-500 text-xs hidden md:table-cell">{inv.dueDate ? new Date(inv.dueDate).toLocaleDateString() : '—'}</td>
                                        <td className="px-5 py-4 text-right">
                                            <div className="flex gap-1 justify-end">
                                                <button onClick={() => setViewInvoice(inv)} title="View" className="w-8 h-8 flex items-center justify-center text-gray-500 hover:bg-gray-100 rounded-lg transition-colors"><i className="fas fa-eye text-xs"></i></button>
                                                <button onClick={() => toggleStatus(inv)} title={inv.status === 'paid' ? 'Mark Unpaid' : 'Mark Paid'} className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${inv.status === 'paid' ? 'text-yellow-500 hover:bg-yellow-50' : 'text-green-500 hover:bg-green-50'}`}><i className={`fas ${inv.status === 'paid' ? 'fa-times-circle' : 'fa-check-circle'} text-xs`}></i></button>
                                                <button onClick={() => openEdit(inv)} className="w-8 h-8 flex items-center justify-center text-blue-500 hover:bg-blue-50 rounded-lg transition-colors"><i className="fas fa-edit text-xs"></i></button>
                                                <button onClick={() => handleDelete(inv.id)} className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors"><i className="fas fa-trash text-xs"></i></button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                        Showing {filtered.length} of {invoices.length} invoices (most recent 200)
                    </div>
                </div>
            )}

            {viewInvoice && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setViewInvoice(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-gray-100">
                            <div>
                                <h3 className="font-bold text-gray-800 text-lg">{viewInvoice.invoiceNumber}</h3>
                                <p className="text-sm text-gray-500">Invoice for {viewInvoice.clientName}</p>
                            </div>
                            <button onClick={() => setViewInvoice(null)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg"><i className="fas fa-times"></i></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-500">Status:</span>
                                <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${STATUS_STYLES[viewInvoice.status]}`}>{viewInvoice.status}</span>
                            </div>
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-500">Due Date:</span>
                                <span className="font-medium">{viewInvoice.dueDate ? new Date(viewInvoice.dueDate).toLocaleDateString() : '—'}</span>
                            </div>
                            <div className="border-t border-gray-100 pt-4">
                                <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Line Items</div>
                                {viewInvoice.items.map((item, idx) => (
                                    <div key={idx} className="flex justify-between py-2 border-b border-gray-50 text-sm">
                                        <span className="text-gray-700">{item.description}</span>
                                        <span className="font-bold">{ac.format(Number(item.amount))}</span>
                                    </div>
                                ))}
                                <div className="flex justify-between pt-3 font-bold text-base">
                                    <span>Total</span>
                                    <span className="text-primary">{ac.format(viewInvoice.total)}</span>
                                </div>
                            </div>
                            {viewInvoice.notes && (
                                <div className="bg-gray-50 rounded-xl p-3 text-sm text-gray-600">
                                    <span className="font-bold text-gray-500 block mb-1 text-xs uppercase tracking-wider">Notes</span>
                                    {viewInvoice.notes}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {modalOpen && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-gray-100">
                            <h3 className="font-bold text-gray-800 text-lg">{editingInvoice ? 'Edit Invoice' : 'Create Invoice'}</h3>
                            <button onClick={() => setModalOpen(false)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg"><i className="fas fa-times"></i></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Client *</label>
                                <select value={form.clientId} onChange={e => handleClientChange(e.target.value)} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                    <option value="">— Select Client —</option>
                                    {clients.map(c => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}
                                </select>
                            </div>
                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Line Items</label>
                                    <button onClick={addItem} className="text-xs text-primary font-bold hover:underline"><i className="fas fa-plus mr-1"></i>Add Item</button>
                                </div>
                                <div className="space-y-2">
                                    {form.items.map((item, idx) => (
                                        <div key={idx} className="flex gap-2 items-center">
                                            <input type="text" value={item.description} onChange={e => updateItem(idx, 'description', e.target.value)} placeholder="Description" className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 bg-gray-50 focus:bg-white transition-all" />
                                            <input type="number" value={item.amount} onChange={e => updateItem(idx, 'amount', e.target.value)} placeholder="0.00" className="w-24 px-3 py-2 border border-gray-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 bg-gray-50 focus:bg-white transition-all" min={0} step={0.01} />
                                            {form.items.length > 1 && (
                                                <button onClick={() => removeItem(idx)} className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg"><i className="fas fa-times text-xs"></i></button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <div className="flex justify-end mt-2 font-bold text-gray-800">
                                    Total: <span className="text-primary ml-2">{ac.format(form.total)}</span>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Due Date</label>
                                    <input type="date" value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 transition-all" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Status</label>
                                    <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as Invoice['status'] })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option value="unpaid">Unpaid</option>
                                        <option value="paid">Paid</option>
                                        <option value="overdue">Overdue</option>
                                        <option value="cancelled">Cancelled</option>
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Notes</label>
                                <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 focus:bg-white resize-none transition-all"></textarea>
                            </div>
                        </div>
                        <div className="flex gap-3 p-6 border-t border-gray-100">
                            <button onClick={() => setModalOpen(false)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-50 transition-colors">Cancel</button>
                            <button onClick={handleSave} disabled={saving} className="flex-1 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all disabled:opacity-60">
                                {saving ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : editingInvoice ? 'Update Invoice' : 'Create Invoice'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default InvoiceManager;

import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove } from 'firebase/database';
import { Client, IpLogEntry } from '../../types';

const STATUS_STYLES: Record<Client['status'], string> = {
    active: 'bg-green-100 text-green-700',
    inactive: 'bg-gray-100 text-gray-600',
    suspended: 'bg-red-100 text-red-700',
};

const emptyClient = (): Omit<Client, 'id' | 'createdAt'> => ({
    name: '', email: '', phone: '', company: '', address: '', city: '', country: '', status: 'active', notes: '',
});

const ClientManager: React.FC = () => {
    const [clients, setClients] = useState<Client[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<'all' | Client['status']>('all');
    const [modalOpen, setModalOpen] = useState(false);
    const [editingClient, setEditingClient] = useState<Client | null>(null);
    const [form, setForm] = useState(emptyClient());
    const [saving, setSaving] = useState(false);
    const [ipLogsOpen, setIpLogsOpen] = useState(false);

    useEffect(() => {
        return onValue(ref(db, 'adminData/clients'), snap => {
            if (snap.exists()) {
                const data = Object.values(snap.val() as Record<string, Client>);
                data.sort((a, b) => b.createdAt - a.createdAt);
                setClients(data);
            } else {
                setClients([]);
            }
            setLoading(false);
        }, () => {
            setLoading(false);
        });
    }, []);

    const openAdd = () => {
        setEditingClient(null);
        setForm(emptyClient());
        setModalOpen(true);
    };

    const openEdit = (c: Client) => {
        setEditingClient(c);
        setForm({ name: c.name, email: c.email, phone: c.phone || '', company: c.company || '', address: c.address || '', city: c.city || '', country: c.country || '', status: c.status, notes: c.notes || '' });
        setIpLogsOpen(false);
        setModalOpen(true);
    };

    const handleSave = async () => {
        if (!form.name.trim() || !form.email.trim()) return alert('Name and email are required.');
        setSaving(true);
        try {
            const id = editingClient ? editingClient.id : `client_${Date.now()}`;
            const data: Client = { ...form, id, createdAt: editingClient ? editingClient.createdAt : Date.now() };
            await set(ref(db, `adminData/clients/${id}`), data);
            setModalOpen(false);
        } catch (err: any) {
            alert('Failed to save: ' + (err?.message || 'Permission denied. Check your Firebase rules.'));
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (!window.confirm('Delete this client? This action cannot be undone.')) return;
        try {
            await remove(ref(db, `adminData/clients/${id}`));
        } catch (err: any) {
            alert('Failed to delete: ' + (err?.message || 'Permission denied.'));
        }
    };

    const filtered = clients.filter(c => {
        const matchSearch = !search || c.name.toLowerCase().includes(search.toLowerCase()) || c.email.toLowerCase().includes(search.toLowerCase()) || (c.company || '').toLowerCase().includes(search.toLowerCase());
        const matchStatus = filterStatus === 'all' || c.status === filterStatus;
        return matchSearch && matchStatus;
    });

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                    <input type="text" placeholder="Search by name, email, company..." value={search} onChange={e => setSearch(e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                </div>
                <select value={filterStatus} onChange={e => setFilterStatus(e.target.value as any)} className="px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="suspended">Suspended</option>
                </select>
                <button onClick={openAdd} className="bg-primary hover:bg-primaryDark text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all flex items-center gap-2 whitespace-nowrap">
                    <i className="fas fa-plus"></i> Add Client
                </button>
            </div>

            {loading ? (
                <div className="flex items-center justify-center h-48"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                    <i className="fas fa-users text-4xl mb-3 block opacity-30"></i>
                    <p className="font-medium">{clients.length === 0 ? 'No clients yet. Add your first client.' : 'No clients match your search.'}</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Client</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Company</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Phone</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Status</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Joined</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden xl:table-cell">Last Login IP</th>
                                    <th className="px-5 py-3"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {filtered.map(c => (
                                    <tr key={c.id} className="hover:bg-gray-50/70 transition-colors">
                                        <td className="px-5 py-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-sm flex-shrink-0">
                                                    {c.name.charAt(0).toUpperCase()}
                                                </div>
                                                <div>
                                                    <div className="font-bold text-gray-800">{c.name}</div>
                                                    <div className="text-gray-500 text-xs">{c.email}</div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-5 py-4 text-gray-600 hidden md:table-cell">{c.company || '—'}</td>
                                        <td className="px-5 py-4 text-gray-600 hidden lg:table-cell">{c.phone || '—'}</td>
                                        <td className="px-5 py-4">
                                            <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${STATUS_STYLES[c.status]}`}>{c.status}</span>
                                        </td>
                                        <td className="px-5 py-4 text-gray-500 text-xs hidden md:table-cell">{new Date(c.createdAt).toLocaleDateString()}</td>
                                        <td className="px-5 py-4 hidden xl:table-cell">
                                            {c.lastLoginIp ? (
                                                <div>
                                                    <span className="font-mono text-xs text-gray-700 bg-gray-100 px-2 py-0.5 rounded">{c.lastLoginIp}</span>
                                                    {c.lastLoginAt && <div className="text-[10px] text-gray-400 mt-0.5">{new Date(c.lastLoginAt).toLocaleString()}</div>}
                                                </div>
                                            ) : <span className="text-gray-400 text-xs">Never logged in</span>}
                                        </td>
                                        <td className="px-5 py-4 text-right">
                                            <div className="flex gap-1 justify-end">
                                                <button onClick={() => openEdit(c)} className="w-8 h-8 flex items-center justify-center text-blue-500 hover:bg-blue-50 rounded-lg transition-colors"><i className="fas fa-edit text-xs"></i></button>
                                                <button onClick={() => handleDelete(c.id)} className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors"><i className="fas fa-trash text-xs"></i></button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                        Showing {filtered.length} of {clients.length} clients
                    </div>
                </div>
            )}

            {modalOpen && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-gray-100">
                            <h3 className="font-bold text-gray-800 text-lg">{editingClient ? 'Edit Client' : 'Add New Client'}</h3>
                            <button onClick={() => setModalOpen(false)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg"><i className="fas fa-times"></i></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Full Name *</label>
                                    <input type="text" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="John Doe" />
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Email *</label>
                                    <input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="john@example.com" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Phone</label>
                                    <input type="text" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="+1 555 0000" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Company</label>
                                    <input type="text" value={form.company} onChange={e => setForm({ ...form, company: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="Acme Inc." />
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Address</label>
                                    <input type="text" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="123 Main St" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">City</label>
                                    <input type="text" value={form.city} onChange={e => setForm({ ...form, city: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="New York" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Country</label>
                                    <input type="text" value={form.country} onChange={e => setForm({ ...form, country: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="United States" />
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Status</label>
                                    <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as Client['status'] })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option value="active">Active</option>
                                        <option value="inactive">Inactive</option>
                                        <option value="suspended">Suspended</option>
                                    </select>
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Notes</label>
                                    <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={3} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all resize-none" placeholder="Internal notes about this client..."></textarea>
                                </div>
                            </div>
                            {editingClient && (
                                <div className="border border-gray-200 rounded-xl overflow-hidden">
                                    <button onClick={() => setIpLogsOpen(!ipLogsOpen)}
                                        className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 transition-colors text-sm font-bold text-gray-600">
                                        <span className="flex items-center gap-2">
                                            <i className="fas fa-shield-alt text-primary"></i>
                                            Security &amp; Login History
                                        </span>
                                        <i className={`fas fa-chevron-${ipLogsOpen ? 'up' : 'down'} text-gray-400 text-xs`}></i>
                                    </button>
                                    {ipLogsOpen && (
                                        <div className="px-4 py-3 space-y-3 text-sm">
                                            <div className="flex items-center justify-between">
                                                <span className="text-gray-500 text-xs font-semibold uppercase tracking-wide">Last Login IP</span>
                                                <span className="font-mono text-xs bg-gray-100 px-2 py-0.5 rounded text-gray-800">
                                                    {editingClient.lastLoginIp || 'N/A'}
                                                </span>
                                            </div>
                                            {editingClient.lastLoginAt && (
                                                <div className="flex items-center justify-between">
                                                    <span className="text-gray-500 text-xs font-semibold uppercase tracking-wide">Last Login Time</span>
                                                    <span className="text-xs text-gray-700">{new Date(editingClient.lastLoginAt).toLocaleString()}</span>
                                                </div>
                                            )}
                                            {editingClient.ipLogs && editingClient.ipLogs.length > 0 && (
                                                <div>
                                                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Login History (last {editingClient.ipLogs.length})</p>
                                                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                                        {editingClient.ipLogs.map((log: IpLogEntry, i: number) => (
                                                            <div key={i} className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-1.5">
                                                                <span className="font-mono text-xs text-gray-700">{log.ip}</span>
                                                                <span className="text-[10px] text-gray-400">{new Date(log.timestamp).toLocaleString()}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                            {(!editingClient.ipLogs || editingClient.ipLogs.length === 0) && !editingClient.lastLoginIp && (
                                                <p className="text-xs text-gray-400 text-center py-2">No login history recorded yet.</p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="flex gap-3 p-6 border-t border-gray-100">
                            <button onClick={() => setModalOpen(false)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-50 transition-colors">Cancel</button>
                            <button onClick={handleSave} disabled={saving} className="flex-1 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all disabled:opacity-60">
                                {saving ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : editingClient ? 'Update Client' : 'Add Client'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ClientManager;

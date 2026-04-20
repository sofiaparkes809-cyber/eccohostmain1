import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove, get, query, orderByChild, limitToLast } from 'firebase/database';
import { Client, IpLogEntry } from '../../types';
import AdminClientProfile from './AdminClientProfile';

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
    const [profileClient, setProfileClient] = useState<Client | null>(null);
    const [inviteModal, setInviteModal] = useState<{ open: boolean; loading: boolean; url: string; clientName: string; clientEmail: string; copied: boolean }>({ open: false, loading: false, url: '', clientName: '', clientEmail: '', copied: false });
    const [loginAsLoading, setLoginAsLoading] = useState<string | null>(null);
    const [allClients, setAllClients] = useState<Client[]>([]);
    const [searchFetching, setSearchFetching] = useState(false);

    useEffect(() => {
        if (!search.trim()) { setAllClients([]); return; }
        const t = setTimeout(async () => {
            setSearchFetching(true);
            try {
                const snap = await get(ref(db, 'adminData/clients'));
                if (snap.exists()) {
                    const data = Object.values(snap.val() as Record<string, Client>);
                    data.sort((a, b) => b.createdAt - a.createdAt);
                    setAllClients(data);
                }
            } catch {} finally { setSearchFetching(false); }
        }, 400);
        return () => clearTimeout(t);
    }, [search]);

    useEffect(() => {
        return onValue(query(ref(db, 'adminData/clients'), orderByChild('createdAt'), limitToLast(200)), snap => {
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

    const handleSendInvite = async (c: Client) => {
        const adminSecret = import.meta.env.VITE_ADMIN_SECRET || '';
        setInviteModal({ open: true, loading: true, url: '', clientName: c.name, clientEmail: c.email, copied: false });
        try {
            const resp = await fetch('/api/admin/send-invite', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-admin-secret': adminSecret },
                body: JSON.stringify({ clientId: c.id }),
            });
            const data = await resp.json();
            if (data.success) {
                setInviteModal(m => ({ ...m, loading: false, url: data.inviteUrl }));
            } else {
                setInviteModal(m => ({ ...m, loading: false }));
                alert(data.error || 'Failed to generate invite link.');
            }
        } catch {
            setInviteModal(m => ({ ...m, loading: false }));
            alert('Network error. Please try again.');
        }
    };

    const handleLoginAsClient = async (c: Client) => {
        const adminSecret = import.meta.env.VITE_ADMIN_SECRET || '';
        setLoginAsLoading(c.id);
        try {
            const resp = await fetch('/api/admin/login-as-client', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-admin-secret': adminSecret },
                body: JSON.stringify({ clientId: c.id }),
            });
            const data = await resp.json();
            if (data.success) {
                const baseUrl = window.location.origin;
                window.open(`${baseUrl}/client-area?impersonate=${encodeURIComponent(data.customToken)}`, '_blank');
            } else {
                alert(data.error || 'Failed to generate login token.');
            }
        } catch {
            alert('Network error. Please try again.');
        } finally {
            setLoginAsLoading(null);
        }
    };

    const clientSource = search && allClients.length > 0 ? allClients : clients;
    const filtered = clientSource.filter(c => {
        const matchSearch = !search || c.name.toLowerCase().includes(search.toLowerCase()) || c.email.toLowerCase().includes(search.toLowerCase()) || (c.company || '').toLowerCase().includes(search.toLowerCase());
        const matchStatus = filterStatus === 'all' || c.status === filterStatus;
        return matchSearch && matchStatus;
    });

    return (
        <>
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <i className={`fas ${searchFetching ? 'fa-spinner fa-spin text-indigo-400' : 'fa-search text-gray-400'} absolute left-3 top-1/2 -translate-y-1/2 text-sm`}></i>
                    <input type="text" placeholder="Search by name, email, company..." value={search} onChange={e => setSearch(e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                    {search && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">{searchFetching ? 'Searching all…' : `${filtered.length} found`}</span>}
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
                                                <button onClick={() => setProfileClient(c)} title="View client profile" className="h-8 px-3 flex items-center gap-1.5 text-xs font-bold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition-colors"><i className="fas fa-eye text-xs"></i><span className="hidden sm:inline">View</span></button>
                                                {!(c as any).uid && (
                                                    <button onClick={() => handleSendInvite(c)} title="Generate invite link for client portal access" className="h-8 px-2.5 flex items-center gap-1.5 text-xs font-bold text-amber-600 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors">
                                                        <i className="fas fa-envelope-open-text text-xs"></i>
                                                        <span className="hidden sm:inline">Invite</span>
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => handleLoginAsClient(c)}
                                                    disabled={loginAsLoading === c.id}
                                                    title={((c as any).firebaseUid || (c as any).uid) ? 'Login as this client' : 'Login as this client (will create account automatically)'}
                                                    className="h-8 px-2.5 flex items-center gap-1.5 text-xs font-bold text-purple-600 bg-purple-50 hover:bg-purple-100 rounded-lg transition-colors disabled:opacity-50">
                                                    {loginAsLoading === c.id
                                                        ? <i className="fas fa-spinner fa-spin text-xs"></i>
                                                        : <i className="fas fa-user-secret text-xs"></i>}
                                                    <span className="hidden sm:inline">Login as</span>
                                                </button>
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
                        Showing {filtered.length} of {clients.length} clients (most recent 200)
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

        {profileClient && (
            <AdminClientProfile
                client={profileClient}
                onClose={() => setProfileClient(null)}
                onEdit={c => { setProfileClient(null); openEdit(c); }}
            />
        )}

        {inviteModal.open && (
            <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => setInviteModal(m => ({ ...m, open: false }))}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg" onClick={e => e.stopPropagation()}>
                    <div className="bg-gradient-to-r from-amber-500 to-orange-500 p-6 rounded-t-2xl text-white">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center">
                                <i className="fas fa-envelope-open-text"></i>
                            </div>
                            <div>
                                <h3 className="font-bold text-lg">Client Invite Link</h3>
                                <p className="text-white/80 text-sm">{inviteModal.clientName} · {inviteModal.clientEmail}</p>
                            </div>
                            <button onClick={() => setInviteModal(m => ({ ...m, open: false }))} className="ml-auto w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                    </div>
                    <div className="p-6">
                        {inviteModal.loading ? (
                            <div className="flex flex-col items-center gap-3 py-8">
                                <div className="w-10 h-10 rounded-full border-4 border-amber-500 border-t-transparent animate-spin"></div>
                                <p className="text-gray-500 text-sm">Generating secure invite link…</p>
                            </div>
                        ) : inviteModal.url ? (
                            <>
                                <p className="text-sm text-gray-600 mb-4">
                                    Share this link with <strong>{inviteModal.clientName}</strong> so they can create their portal account. The link expires in <strong>7 days</strong> and can only be used once.
                                </p>
                                <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 flex items-center gap-3 mb-4">
                                    <code className="text-xs text-gray-700 break-all flex-1 font-mono">{inviteModal.url}</code>
                                    <button
                                        onClick={() => { navigator.clipboard.writeText(inviteModal.url); setInviteModal(m => ({ ...m, copied: true })); setTimeout(() => setInviteModal(m => ({ ...m, copied: false })), 2500); }}
                                        className={`flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${inviteModal.copied ? 'bg-green-100 text-green-600' : 'bg-amber-100 text-amber-600 hover:bg-amber-200'}`}
                                        title="Copy to clipboard"
                                    >
                                        <i className={`fas fa-${inviteModal.copied ? 'check' : 'copy'} text-sm`}></i>
                                    </button>
                                </div>
                                {inviteModal.copied && <p className="text-xs text-green-600 mb-4 text-center"><i className="fas fa-check-circle mr-1"></i>Copied to clipboard!</p>}
                                <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 text-xs text-amber-700">
                                    <i className="fas fa-info-circle mr-1.5"></i>
                                    The client must sign up using <strong>{inviteModal.clientEmail}</strong>. Their portal will be pre-linked to all existing services.
                                </div>
                            </>
                        ) : null}
                    </div>
                </div>
            </div>
        )}
        </>
    );
};

export default ClientManager;

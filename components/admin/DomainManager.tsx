import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, update, remove } from 'firebase/database';
import { Domain, Client, DnsRecord } from '../../types';

const STATUS_STYLES: Record<Domain['status'], string> = {
    active: 'bg-green-100 text-green-700',
    expired: 'bg-red-100 text-red-700',
    'expiring-soon': 'bg-yellow-100 text-yellow-700',
    transferred: 'bg-purple-100 text-purple-700',
    pending: 'bg-blue-100 text-blue-700',
    'pending-transfer': 'bg-orange-100 text-orange-700',
};
const STATUS_LABELS: Record<string, string> = {
    active: 'Active', expired: 'Expired', 'expiring-soon': 'Expiring Soon',
    transferred: 'Transferred', pending: 'Pending', 'pending-transfer': 'Awaiting Transfer',
};
const getDomainStatusLabel = (s: string) => STATUS_LABELS[s] || s.replace(/-/g, ' ');

type PanelTab = 'details' | 'nameservers' | 'dns' | 'client';
const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA'] as const;
const TTL_OPTIONS = [300, 600, 900, 1800, 3600, 7200, 14400, 43200, 86400];

const emptyDomain = (): Omit<Domain, 'id' | 'createdAt'> => ({
    domain: '', clientId: '', clientName: '', registrar: 'Eccohost',
    registrationDate: '', expiryDate: '',
    nameservers: 'ns1.eccohost.com, ns2.eccohost.com',
    ns1: 'ns1.eccohost.com', ns2: 'ns2.eccohost.com', ns3: 'ns3.eccohost.com', ns4: 'ns4.eccohost.com',
    status: 'active', autoRenew: true, locked: true, whoisPrivacy: false,
    eppCode: '', notes: '',
});

const InputClass = 'w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all';
const LabelClass = 'block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider';

const DomainManager: React.FC = () => {
    const [domains, setDomains] = useState<Domain[]>([]);
    const [clients, setClients] = useState<Client[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<'all' | Domain['status']>('all');

    const [modalOpen, setModalOpen] = useState(false);
    const [editingDomain, setEditingDomain] = useState<Domain | null>(null);
    const [form, setForm] = useState(emptyDomain());
    const [saving, setSaving] = useState(false);

    const [panelDomain, setPanelDomain] = useState<Domain | null>(null);
    const [panelTab, setPanelTab] = useState<PanelTab>('details');
    const [panelSaving, setPanelSaving] = useState<string | null>(null);
    const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

    const [dnsModal, setDnsModal] = useState<{ record?: DnsRecord } | null>(null);
    const [dnsForm, setDnsForm] = useState({ type: 'A' as DnsRecord['type'], name: '@', value: '', ttl: 3600, priority: 10 });
    const [dnsDeleteId, setDnsDeleteId] = useState<string | null>(null);
    const [transferModal, setTransferModal] = useState<Domain | null>(null);
    const [transferEmail, setTransferEmail] = useState('');
    const [transferring, setTransferring] = useState(false);

    const showToast = (msg: string, ok = true) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 5000); };

    useEffect(() => {
        const u1 = onValue(ref(db, 'adminData/domains'), snap => {
            const data: Domain[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => b.createdAt - a.createdAt);
            setDomains(data);
            if (panelDomain) {
                const updated = data.find(d => d.id === panelDomain.id);
                if (updated) setPanelDomain(updated);
            }
            setLoading(false);
        }, () => { setLoading(false); });
        const u2 = onValue(ref(db, 'adminData/clients'), snap => {
            setClients(snap.exists() ? Object.values(snap.val()) : []);
        }, () => {});
        return () => { u1(); u2(); };
    }, []);

    const getDays = (dateStr: string) => {
        if (!dateStr) return null;
        return Math.ceil((new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    };

    const openAdd = () => { setEditingDomain(null); setForm(emptyDomain()); setModalOpen(true); };
    const openEdit = (d: Domain) => {
        setEditingDomain(d);
        setForm({ domain: d.domain, clientId: d.clientId, clientName: d.clientName, registrar: d.registrar, registrationDate: d.registrationDate, expiryDate: d.expiryDate, nameservers: d.nameservers, ns1: d.ns1 || '', ns2: d.ns2 || '', ns3: d.ns3 || '', ns4: d.ns4 || '', status: d.status, autoRenew: d.autoRenew, locked: d.locked ?? true, whoisPrivacy: d.whoisPrivacy ?? false, eppCode: d.eppCode || '', notes: d.notes || '' });
        setModalOpen(true);
    };

    const handleSave = async () => {
        if (!form.domain.trim()) return alert('Domain name is required.');
        setSaving(true);
        try {
            const id = editingDomain ? editingDomain.id : `dom_${Date.now()}`;
            const eppCode = form.eppCode || (Math.random().toString(36).substring(2, 10).toUpperCase() + '-' + Math.random().toString(36).substring(2, 6).toUpperCase());
            const ns = [form.ns1, form.ns2, form.ns3, form.ns4].filter(Boolean).join(', ');
            await set(ref(db, `adminData/domains/${id}`), { ...form, nameservers: ns || form.nameservers, eppCode, id, createdAt: editingDomain ? editingDomain.createdAt : Date.now() });
            setModalOpen(false);
        } catch (err: any) { alert('Failed to save: ' + (err?.message || 'Unknown error')); }
        finally { setSaving(false); }
    };

    const handleDelete = async (id: string) => {
        if (!window.confirm('Delete this domain record?')) return;
        try { await remove(ref(db, `adminData/domains/${id}`)); if (panelDomain?.id === id) setPanelDomain(null); }
        catch (err: any) { alert('Failed to delete: ' + err?.message); }
    };

    const handleTransfer = async () => {
        if (!transferModal) return;
        const target = clients.find(c => c.email.trim().toLowerCase() === transferEmail.trim().toLowerCase());
        if (!target) { alert(`No client found with email "${transferEmail.trim()}". Make sure the client is registered in the system.`); return; }
        if (!window.confirm(`Transfer domain "${transferModal.domain}" from "${transferModal.clientName}" to "${target.name} (${target.email})"?`)) return;
        setTransferring(true);
        try {
            await set(ref(db, `adminData/domains/${transferModal.id}`), {
                ...transferModal,
                clientId: target.id,
                clientName: target.name,
                notes: [transferModal.notes, `[Transferred from ${transferModal.clientName} to ${target.name} on ${new Date().toLocaleDateString()}]`].filter(Boolean).join('\n'),
            });
            setTransferModal(null);
            setTransferEmail('');
            showToast('Domain transferred successfully');
        } catch (err: any) {
            showToast('Transfer failed: ' + (err?.message || 'Unknown error'), false);
        } finally {
            setTransferring(false);
        }
    };

    const handlePanelUpdate = async (fields: Partial<Domain>) => {
        if (!panelDomain) return;
        await update(ref(db, `adminData/domains/${panelDomain.id}`), fields);
    };

    const handleSaveNs = async () => {
        if (!panelDomain) return;
        setPanelSaving('ns');
        try {
            const ns = [panelDomain.ns1, panelDomain.ns2, panelDomain.ns3, panelDomain.ns4].filter(Boolean).join(', ');
            await update(ref(db, `adminData/domains/${panelDomain.id}`), { ns1: panelDomain.ns1 || '', ns2: panelDomain.ns2 || '', ns3: panelDomain.ns3 || '', ns4: panelDomain.ns4 || '', nameservers: ns });
            showToast('Nameservers updated successfully');
        } catch { showToast('Failed to update nameservers', false); }
        finally { setPanelSaving(null); }
    };

    const openAddDns = () => {
        setDnsForm({ type: 'A', name: '@', value: '', ttl: 3600, priority: 10 });
        setDnsModal({});
    };
    const openEditDns = (r: DnsRecord) => {
        setDnsForm({ type: r.type, name: r.name, value: r.value, ttl: r.ttl, priority: r.priority ?? 10 });
        setDnsModal({ record: r });
    };
    const handleSaveDns = async () => {
        if (!panelDomain || !dnsForm.value.trim()) { showToast('Record value is required.', false); return; }
        setPanelSaving('dns');
        try {
            const isEdit = !!dnsModal?.record;
            const id = isEdit ? dnsModal!.record!.id : `dns_${Date.now()}`;
            const record: DnsRecord = { id, type: dnsForm.type, name: dnsForm.name || '@', value: dnsForm.value.trim(), ttl: dnsForm.ttl, priority: ['MX', 'SRV'].includes(dnsForm.type) ? dnsForm.priority : undefined, createdAt: isEdit ? dnsModal!.record!.createdAt : Date.now() };
            await set(ref(db, `adminData/domains/${panelDomain.id}/dnsRecords/${id}`), record);
            setDnsModal(null);
            showToast(isEdit ? 'DNS record updated' : 'DNS record added');
        } catch { showToast('Failed to save DNS record', false); }
        finally { setPanelSaving(null); }
    };
    const handleDeleteDns = async () => {
        if (!panelDomain || !dnsDeleteId) return;
        setPanelSaving('dns-del');
        try { await remove(ref(db, `adminData/domains/${panelDomain.id}/dnsRecords/${dnsDeleteId}`)); setDnsDeleteId(null); showToast('DNS record deleted'); }
        catch { showToast('Failed to delete DNS record', false); }
        finally { setPanelSaving(null); }
    };

    const filtered = domains.filter(d => {
        const s = search.toLowerCase();
        return (!search || d.domain.includes(s) || d.clientName.toLowerCase().includes(s) || (d.registrar || '').toLowerCase().includes(s))
            && (filterStatus === 'all' || d.status === filterStatus);
    });

    const stats = {
        total: domains.length,
        active: domains.filter(d => d.status === 'active').length,
        expiring: domains.filter(d => { const days = getDays(d.expiryDate); return days !== null && days > 0 && days <= 30; }).length,
        expired: domains.filter(d => d.status === 'expired' || (getDays(d.expiryDate) ?? 1) <= 0).length,
        pending: domains.filter(d => d.status === 'pending').length,
    };

    const PANEL_TABS: { id: PanelTab; label: string; icon: string }[] = [
        { id: 'details', label: 'Details', icon: 'fa-info-circle' },
        { id: 'nameservers', label: 'Nameservers', icon: 'fa-server' },
        { id: 'dns', label: 'DNS Records', icon: 'fa-list' },
        { id: 'client', label: 'Client Info', icon: 'fa-user' },
    ];

    const panelDnsRecords = panelDomain?.dnsRecords ? Object.values(panelDomain.dnsRecords) : [];
    const linkedClient = panelDomain ? clients.find(c => c.id === panelDomain.clientId) : null;

    return (
        <div className="space-y-5 relative">
            {toast && (
                <div className={`fixed top-5 right-5 z-[9999] max-w-sm shadow-xl rounded-2xl px-5 py-3.5 flex items-center gap-3 border text-sm font-medium ${toast.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
                    <i className={`fas ${toast.ok ? 'fa-check-circle text-green-500' : 'fa-exclamation-circle text-red-500'}`}></i>
                    {toast.msg}
                    <button onClick={() => setToast(null)} className="ml-auto text-gray-400 hover:text-gray-600"><i className="fas fa-times text-xs"></i></button>
                </div>
            )}

            {/* Stats Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                    { label: 'Total', value: stats.total, color: 'text-gray-700', bg: 'bg-gray-100', icon: 'fa-globe' },
                    { label: 'Active', value: stats.active, color: 'text-green-700', bg: 'bg-green-100', icon: 'fa-check-circle' },
                    { label: 'Expiring', value: stats.expiring, color: 'text-orange-600', bg: 'bg-orange-100', icon: 'fa-clock' },
                    { label: 'Expired', value: stats.expired, color: 'text-red-600', bg: 'bg-red-100', icon: 'fa-exclamation-circle' },
                    { label: 'Pending', value: stats.pending, color: 'text-blue-600', bg: 'bg-blue-100', icon: 'fa-hourglass-half' },
                ].map(s => (
                    <div key={s.label} className="bg-white rounded-2xl border border-gray-200 px-4 py-3 flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl ${s.bg} flex items-center justify-center flex-shrink-0`}>
                            <i className={`fas ${s.icon} ${s.color} text-sm`}></i>
                        </div>
                        <div>
                            <div className={`text-xl font-extrabold ${s.color}`}>{s.value}</div>
                            <div className="text-xs text-gray-400 font-medium">{s.label}</div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Filters + Add */}
            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                    <input type="text" placeholder="Search by domain, client, registrar..." value={search} onChange={e => setSearch(e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50" />
                </div>
                <select value={filterStatus} onChange={e => setFilterStatus(e.target.value as any)} className="px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="expiring-soon">Expiring Soon</option>
                    <option value="expired">Expired</option>
                    <option value="pending">Pending</option>
                    <option value="transferred">Transferred</option>
                </select>
                <button onClick={openAdd} className="bg-primary hover:bg-primaryDark text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all flex items-center gap-2 whitespace-nowrap">
                    <i className="fas fa-plus"></i> Add Domain
                </button>
            </div>

            <div className={`flex gap-5 ${panelDomain ? 'items-start' : ''}`}>
                {/* Domain Table */}
                <div className={panelDomain ? 'flex-1 min-w-0' : 'w-full'}>
                    {loading ? (
                        <div className="flex items-center justify-center h-48"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
                    ) : filtered.length === 0 ? (
                        <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                            <i className="fas fa-globe text-4xl mb-3 block opacity-30"></i>
                            <p className="font-medium">{domains.length === 0 ? 'No domains yet. Add your first domain record.' : 'No domains match your search.'}</p>
                        </div>
                    ) : (
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="bg-gray-50 border-b border-gray-100">
                                        <tr>
                                            <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Domain</th>
                                            <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Client</th>
                                            <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Status</th>
                                            <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Expiry</th>
                                            <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Auto-Renew</th>
                                            <th className="px-5 py-3"></th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {filtered.map(d => {
                                            const days = getDays(d.expiryDate);
                                            const isSelected = panelDomain?.id === d.id;
                                            return (
                                                <tr key={d.id} className={`hover:bg-gray-50/70 transition-colors ${isSelected ? 'bg-primary/5 border-l-2 border-primary' : ''}`}>
                                                    <td className="px-5 py-4">
                                                        <div className="font-bold text-gray-800 flex items-center gap-2">
                                                            <i className="fas fa-globe text-gray-400 text-xs"></i>
                                                            {d.domain}
                                                        </div>
                                                        {d.registrar && <div className="text-xs text-gray-400 mt-0.5">{d.registrar}</div>}
                                                    </td>
                                                    <td className="px-5 py-4 text-gray-600 hidden md:table-cell">{d.clientName || '—'}</td>
                                                    <td className="px-5 py-4">
                                                        <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${STATUS_STYLES[d.status]}`}>{getDomainStatusLabel(d.status)}</span>
                                                    </td>
                                                    <td className="px-5 py-4 hidden md:table-cell">
                                                        <div className={`text-xs ${days !== null && days < 0 ? 'text-red-600 font-bold' : days !== null && days <= 30 ? 'text-orange-600 font-bold' : 'text-gray-600'}`}>
                                                            {d.expiryDate || '—'}
                                                            {days !== null && days <= 30 && days >= 0 && <span className="block text-orange-500">{days}d left</span>}
                                                            {days !== null && days < 0 && <span className="block text-red-500">Expired</span>}
                                                        </div>
                                                    </td>
                                                    <td className="px-5 py-4 hidden lg:table-cell">
                                                        <span className={`text-xs font-bold ${d.autoRenew ? 'text-green-600' : 'text-gray-400'}`}>{d.autoRenew ? 'On' : 'Off'}</span>
                                                    </td>
                                                    <td className="px-5 py-4">
                                                        <div className="flex items-center justify-end gap-1">
                                                            <button onClick={() => { setPanelDomain(isSelected ? null : d); setPanelTab('details'); }}
                                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${isSelected ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600 hover:bg-primary hover:text-white'}`}>
                                                                <i className={`fas ${isSelected ? 'fa-times' : 'fa-cog'} mr-1`}></i>{isSelected ? 'Close' : 'Manage'}
                                                            </button>
                                                            <button onClick={() => openEdit(d)} className="w-8 h-8 flex items-center justify-center text-blue-500 hover:bg-blue-50 rounded-lg transition-colors" title="Edit"><i className="fas fa-edit text-xs"></i></button>
                                                            <button onClick={() => { setTransferModal(d); setTransferEmail(''); }} className="w-8 h-8 flex items-center justify-center text-purple-500 hover:bg-purple-50 rounded-lg transition-colors" title="Transfer to another client"><i className="fas fa-exchange-alt text-xs"></i></button>
                                                            <button onClick={() => handleDelete(d.id)} className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors" title="Delete"><i className="fas fa-trash text-xs"></i></button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                                Showing {filtered.length} of {domains.length} domains
                            </div>
                        </div>
                    )}
                </div>

                {/* Domain Management Panel */}
                {panelDomain && (
                    <div className="w-80 xl:w-96 flex-shrink-0 bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden sticky top-4">
                        <div className="bg-secondary text-white px-5 py-4">
                            <div className="flex items-center justify-between mb-1">
                                <p className="font-bold text-sm truncate">{panelDomain.domain}</p>
                                <button onClick={() => setPanelDomain(null)} className="text-white/60 hover:text-white ml-2 flex-shrink-0"><i className="fas fa-times text-xs"></i></button>
                            </div>
                            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${STATUS_STYLES[panelDomain.status]}`}>{getDomainStatusLabel(panelDomain.status)}</span>
                        </div>
                        <div className="flex border-b border-gray-100 overflow-x-auto">
                            {PANEL_TABS.map(tab => (
                                <button key={tab.id} onClick={() => setPanelTab(tab.id)}
                                    className={`flex items-center gap-1 px-3 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${panelTab === tab.id ? 'border-primary text-primary' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
                                    <i className={`fas ${tab.icon} text-[9px]`}></i>{tab.label}
                                </button>
                            ))}
                        </div>

                        <div className="p-4 space-y-3 max-h-[70vh] overflow-y-auto">
                            {/* Details Tab */}
                            {panelTab === 'details' && (
                                <div className="space-y-3">
                                    {[
                                        { label: 'Status', type: 'select', val: panelDomain.status, key: 'status', options: ['active', 'pending', 'pending-transfer', 'expiring-soon', 'expired', 'transferred'] },
                                        { label: 'Registrar', type: 'text', val: panelDomain.registrar, key: 'registrar' },
                                        { label: 'Registration Date', type: 'date', val: panelDomain.registrationDate, key: 'registrationDate' },
                                        { label: 'Expiry Date', type: 'date', val: panelDomain.expiryDate, key: 'expiryDate' },
                                        { label: 'EPP Code', type: 'text', val: panelDomain.eppCode || '', key: 'eppCode' },
                                        { label: 'Notes', type: 'textarea', val: panelDomain.notes || '', key: 'notes' },
                                    ].map(field => (
                                        <div key={field.key}>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1 tracking-wider">{field.label}</label>
                                            {field.type === 'select' ? (
                                                <select value={field.val} onChange={e => { setPanelDomain(p => p ? { ...p, [field.key]: e.target.value } : null); handlePanelUpdate({ [field.key]: e.target.value }); }} className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                                    {(field.options || []).map(o => <option key={o} value={o}>{o}</option>)}
                                                </select>
                                            ) : field.type === 'textarea' ? (
                                                <textarea value={field.val} rows={2} onBlur={e => handlePanelUpdate({ [field.key]: e.target.value })} onChange={e => setPanelDomain(p => p ? { ...p, [field.key]: e.target.value } : null)} className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 resize-none" />
                                            ) : (
                                                <input type={field.type} value={field.val} onBlur={e => handlePanelUpdate({ [field.key]: e.target.value })} onChange={e => setPanelDomain(p => p ? { ...p, [field.key]: e.target.value } : null)} className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 font-mono" />
                                            )}
                                        </div>
                                    ))}
                                    <div className="grid grid-cols-3 gap-2 pt-1">
                                        {[
                                            { key: 'autoRenew' as const, label: 'Auto-Renew', val: panelDomain.autoRenew },
                                            { key: 'locked' as const, label: 'Locked', val: panelDomain.locked ?? false },
                                            { key: 'whoisPrivacy' as const, label: 'WHOIS Privacy', val: panelDomain.whoisPrivacy ?? false },
                                        ].map(toggle => (
                                            <div key={toggle.key} className="bg-gray-50 rounded-xl p-2.5 flex flex-col items-center gap-1.5 text-center">
                                                <p className="text-[10px] font-bold text-gray-500 uppercase">{toggle.label}</p>
                                                <button onClick={() => { const newVal = !toggle.val; setPanelDomain(p => p ? { ...p, [toggle.key]: newVal } : null); handlePanelUpdate({ [toggle.key]: newVal }); showToast(`${toggle.label} ${newVal ? 'enabled' : 'disabled'}`); }}
                                                    className={`relative inline-flex h-5 w-9 rounded-full transition-colors ${toggle.val ? 'bg-primary' : 'bg-gray-300'}`}>
                                                    <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow mt-0.5 ml-0.5 transition-transform ${toggle.val ? 'translate-x-4' : 'translate-x-0'}`} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Nameservers Tab */}
                            {panelTab === 'nameservers' && (
                                <div className="space-y-3">
                                    {(['ns1', 'ns2', 'ns3', 'ns4'] as const).map((ns, i) => (
                                        <div key={ns}>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1 tracking-wider">Nameserver {i + 1}</label>
                                            <input type="text" value={panelDomain[ns] || ''} onChange={e => setPanelDomain(p => p ? { ...p, [ns]: e.target.value } : null)} placeholder={`ns${i + 1}.eccohost.com`} className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 font-mono" />
                                        </div>
                                    ))}
                                    <button onClick={handleSaveNs} disabled={panelSaving === 'ns'}
                                        className="w-full bg-primary text-white py-2.5 rounded-xl font-bold text-sm hover:bg-primaryDark transition-colors disabled:opacity-60">
                                        {panelSaving === 'ns' ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : <><i className="fas fa-save mr-2"></i>Save Nameservers</>}
                                    </button>
                                </div>
                            )}

                            {/* DNS Records Tab */}
                            {panelTab === 'dns' && (
                                <div className="space-y-3">
                                    <button onClick={openAddDns} className="w-full border-2 border-dashed border-gray-200 text-gray-500 hover:border-primary hover:text-primary py-2.5 rounded-xl text-sm font-bold transition-colors">
                                        <i className="fas fa-plus mr-2"></i>Add DNS Record
                                    </button>
                                    {panelDnsRecords.length === 0 ? (
                                        <p className="text-center text-xs text-gray-400 py-4">No DNS records yet</p>
                                    ) : (
                                        <div className="space-y-2">
                                            {panelDnsRecords.map(record => (
                                                <div key={record.id} className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5">
                                                    <span className="px-1.5 py-0.5 bg-secondary/10 text-secondary text-[10px] font-bold rounded font-mono flex-shrink-0">{record.type}</span>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-xs font-mono text-gray-700 truncate">{record.name}</p>
                                                        <p className="text-xs text-gray-400 truncate">{record.value}</p>
                                                    </div>
                                                    <div className="flex gap-1 flex-shrink-0">
                                                        <button onClick={() => openEditDns(record)} className="w-6 h-6 flex items-center justify-center text-blue-500 hover:bg-blue-50 rounded transition-colors"><i className="fas fa-edit text-[10px]"></i></button>
                                                        <button onClick={() => setDnsDeleteId(record.id)} className="w-6 h-6 flex items-center justify-center text-red-400 hover:bg-red-50 rounded transition-colors"><i className="fas fa-trash text-[10px]"></i></button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Client Info Tab */}
                            {panelTab === 'client' && (
                                <div className="space-y-2">
                                    {linkedClient ? (
                                        <>
                                            {[
                                                { label: 'Name', value: linkedClient.name },
                                                { label: 'Email', value: linkedClient.email },
                                                { label: 'Phone', value: linkedClient.phone || '—' },
                                                { label: 'Company', value: linkedClient.company || '—' },
                                                { label: 'Address', value: `${linkedClient.address || ''}, ${linkedClient.city || ''}`.replace(/^, |, $/, '') || '—' },
                                                { label: 'Status', value: linkedClient.status },
                                            ].map(row => (
                                                <div key={row.label} className="bg-gray-50 rounded-xl px-3 py-2.5">
                                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">{row.label}</p>
                                                    <p className="text-sm text-gray-800 font-medium mt-0.5 break-words">{row.value}</p>
                                                </div>
                                            ))}
                                            {panelDomain.orderId && (
                                                <div className="bg-blue-50 rounded-xl px-3 py-2.5">
                                                    <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">Source Order</p>
                                                    <p className="text-sm text-blue-700 font-mono mt-0.5">{panelDomain.orderId}</p>
                                                </div>
                                            )}
                                        </>
                                    ) : (
                                        <div className="text-center py-6 text-gray-400">
                                            <i className="fas fa-user text-2xl mb-2 block opacity-30"></i>
                                            <p className="text-sm">{panelDomain.clientId ? 'Client not found' : 'No client assigned'}</p>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Add/Edit Modal */}
            {modalOpen && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-gray-100">
                            <h3 className="font-bold text-gray-800 text-lg">{editingDomain ? 'Edit Domain' : 'Add Domain'}</h3>
                            <button onClick={() => setModalOpen(false)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg"><i className="fas fa-times"></i></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="col-span-2">
                                    <label className={LabelClass}>Domain Name *</label>
                                    <input type="text" value={form.domain} onChange={e => setForm({ ...form, domain: e.target.value })} className={InputClass} placeholder="example.com" />
                                </div>
                                <div className="col-span-2">
                                    <label className={LabelClass}>Client</label>
                                    <select value={form.clientId} onChange={e => { const c = clients.find(x => x.id === e.target.value); setForm({ ...form, clientId: e.target.value, clientName: c?.name || '' }); }} className={`${InputClass} cursor-pointer`}>
                                        <option value="">— Select Client —</option>
                                        {clients.map(c => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className={LabelClass}>Registrar</label>
                                    <input type="text" value={form.registrar} onChange={e => setForm({ ...form, registrar: e.target.value })} className={InputClass} placeholder="e.g. Eccohost" />
                                </div>
                                <div>
                                    <label className={LabelClass}>Status</label>
                                    <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as Domain['status'] })} className={`${InputClass} cursor-pointer`}>
                                        {['active', 'pending', 'pending-transfer', 'expiring-soon', 'expired', 'transferred'].map(s => <option key={s} value={s}>{s.replace(/-/g, ' ')}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className={LabelClass}>Registration Date</label>
                                    <input type="date" value={form.registrationDate} onChange={e => setForm({ ...form, registrationDate: e.target.value })} className={InputClass} />
                                </div>
                                <div>
                                    <label className={LabelClass}>Expiry Date</label>
                                    <input type="date" value={form.expiryDate} onChange={e => setForm({ ...form, expiryDate: e.target.value })} className={InputClass} />
                                </div>
                                <div className="col-span-2">
                                    <label className={LabelClass}>Nameserver 1</label>
                                    <input type="text" value={form.ns1 || ''} onChange={e => setForm({ ...form, ns1: e.target.value })} className={InputClass} placeholder="ns1.eccohost.com" />
                                </div>
                                <div>
                                    <label className={LabelClass}>Nameserver 2</label>
                                    <input type="text" value={form.ns2 || ''} onChange={e => setForm({ ...form, ns2: e.target.value })} className={InputClass} placeholder="ns2.eccohost.com" />
                                </div>
                                <div>
                                    <label className={LabelClass}>Nameserver 3</label>
                                    <input type="text" value={form.ns3 || ''} onChange={e => setForm({ ...form, ns3: e.target.value })} className={InputClass} placeholder="ns3.eccohost.com" />
                                </div>
                                <div>
                                    <label className={LabelClass}>EPP Code</label>
                                    <input type="text" value={form.eppCode || ''} onChange={e => setForm({ ...form, eppCode: e.target.value })} className={`${InputClass} font-mono`} placeholder="Auto-generated if empty" />
                                </div>
                                <div className="flex flex-col gap-2">
                                    {[
                                        { key: 'autoRenew' as const, label: 'Auto-Renew' },
                                        { key: 'locked' as const, label: 'Domain Locked' },
                                        { key: 'whoisPrivacy' as const, label: 'WHOIS Privacy' },
                                    ].map(toggle => (
                                        <div key={toggle.key} className="flex items-center justify-between bg-gray-50 px-3 py-2 rounded-xl border border-gray-100">
                                            <span className="text-sm font-semibold text-gray-700">{toggle.label}</span>
                                            <button onClick={() => setForm({ ...form, [toggle.key]: !form[toggle.key] })} className={`relative inline-flex h-5 w-9 rounded-full transition-colors ${form[toggle.key] ? 'bg-primary' : 'bg-gray-300'}`}>
                                                <span className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow mt-0.5 ml-0.5 transition-transform ${form[toggle.key] ? 'translate-x-4' : 'translate-x-0'}`} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                                <div className="col-span-2">
                                    <label className={LabelClass}>Notes</label>
                                    <textarea value={form.notes || ''} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2} className={`${InputClass} resize-none`}></textarea>
                                </div>
                            </div>
                        </div>
                        <div className="flex gap-3 p-6 border-t border-gray-100">
                            <button onClick={() => setModalOpen(false)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-50 transition-colors">Cancel</button>
                            <button onClick={handleSave} disabled={saving} className="flex-1 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold disabled:opacity-60 transition-all">
                                {saving ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : editingDomain ? 'Update Domain' : 'Add Domain'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* DNS Add/Edit Modal */}
            {dnsModal !== null && (
                <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4" onClick={() => setDnsModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                            <h3 className="font-bold text-gray-800">{dnsModal.record ? 'Edit DNS Record' : 'Add DNS Record'}</h3>
                            <button onClick={() => setDnsModal(null)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg"><i className="fas fa-times"></i></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className={LabelClass}>Type</label>
                                    <select value={dnsForm.type} onChange={e => setDnsForm(p => ({ ...p, type: e.target.value as DnsRecord['type'] }))} className={`${InputClass} cursor-pointer`}>
                                        {DNS_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className={LabelClass}>TTL</label>
                                    <select value={dnsForm.ttl} onChange={e => setDnsForm(p => ({ ...p, ttl: Number(e.target.value) }))} className={`${InputClass} cursor-pointer`}>
                                        {TTL_OPTIONS.map(t => <option key={t} value={t}>{t >= 3600 ? `${t / 3600}h` : `${t / 60}m`}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className={LabelClass}>Name / Host</label>
                                <input type="text" value={dnsForm.name} onChange={e => setDnsForm(p => ({ ...p, name: e.target.value }))} placeholder="@ or subdomain" className={`${InputClass} font-mono`} />
                            </div>
                            <div>
                                <label className={LabelClass}>Value / Content</label>
                                <input type="text" value={dnsForm.value} onChange={e => setDnsForm(p => ({ ...p, value: e.target.value }))} placeholder="IP address, hostname or value" className={`${InputClass} font-mono`} />
                            </div>
                            {['MX', 'SRV'].includes(dnsForm.type) && (
                                <div>
                                    <label className={LabelClass}>Priority</label>
                                    <input type="number" value={dnsForm.priority} onChange={e => setDnsForm(p => ({ ...p, priority: Number(e.target.value) }))} min={0} max={65535} className={InputClass} />
                                </div>
                            )}
                        </div>
                        <div className="flex gap-3 px-6 py-4 border-t border-gray-100">
                            <button onClick={() => setDnsModal(null)} className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors">Cancel</button>
                            <button onClick={handleSaveDns} disabled={panelSaving === 'dns'} className="flex-1 bg-primary text-white py-2.5 rounded-xl text-sm font-bold hover:bg-primaryDark transition-colors disabled:opacity-60">
                                {panelSaving === 'dns' ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : dnsModal.record ? 'Update' : 'Add Record'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {transferModal && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !transferring && setTransferModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-5">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                    <i className="fas fa-exchange-alt text-purple-500"></i>
                                </div>
                                <div>
                                    <h2 className="text-lg font-bold text-gray-800">Transfer Domain</h2>
                                    <p className="text-sm text-gray-500 truncate max-w-[220px]">{transferModal.domain}</p>
                                </div>
                            </div>
                            <button onClick={() => setTransferModal(null)} disabled={transferring} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg disabled:opacity-50">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <div className="space-y-4">
                            <div className="bg-gray-50 rounded-xl p-4 text-sm space-y-2">
                                <div className="flex justify-between">
                                    <span className="text-gray-500">Current owner</span>
                                    <span className="font-semibold text-gray-800">{transferModal.clientName}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-gray-500">Domain</span>
                                    <span className="font-semibold text-gray-800">{transferModal.domain}</span>
                                </div>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Transfer to (new client's email)</label>
                                <input type="email" value={transferEmail} onChange={e => setTransferEmail(e.target.value)}
                                    placeholder="newclient@example.com"
                                    onKeyDown={e => e.key === 'Enter' && handleTransfer()}
                                    className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-400/20 focus:border-purple-400 bg-gray-50 focus:bg-white transition-all" />
                            </div>
                            <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-3">
                                <p className="text-xs text-yellow-800 flex items-start gap-2">
                                    <i className="fas fa-info-circle text-yellow-500 mt-0.5 flex-shrink-0"></i>
                                    The domain will immediately appear in the new client's portal. A transfer note will be added to the domain record.
                                </p>
                            </div>
                        </div>
                        <div className="flex gap-3 mt-6">
                            <button onClick={() => setTransferModal(null)} disabled={transferring}
                                className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                Cancel
                            </button>
                            <button onClick={handleTransfer} disabled={transferring || !transferEmail.trim()}
                                className="flex-1 bg-purple-600 hover:bg-purple-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                {transferring
                                    ? <><i className="fas fa-spinner fa-spin"></i>Transferring...</>
                                    : <><i className="fas fa-exchange-alt"></i>Transfer Domain</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* DNS Delete Confirm */}
            {dnsDeleteId && (
                <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4" onClick={() => setDnsDeleteId(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xs p-6 text-center" onClick={e => e.stopPropagation()}>
                        <i className="fas fa-trash text-red-400 text-2xl mb-3 block"></i>
                        <h3 className="font-bold text-gray-800 mb-1">Delete DNS Record?</h3>
                        <p className="text-sm text-gray-500 mb-4">This cannot be undone.</p>
                        <div className="flex gap-3">
                            <button onClick={() => setDnsDeleteId(null)} className="flex-1 border border-gray-200 text-gray-600 py-2 rounded-xl font-bold text-sm">Cancel</button>
                            <button onClick={handleDeleteDns} disabled={panelSaving === 'dns-del'} className="flex-1 bg-red-500 text-white py-2 rounded-xl font-bold text-sm hover:bg-red-600">
                                {panelSaving === 'dns-del' ? <i className="fas fa-spinner fa-spin"></i> : 'Delete'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default DomainManager;

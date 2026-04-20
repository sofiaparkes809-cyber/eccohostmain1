import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove } from 'firebase/database';
import { HostingService, Client, WhmConfig, Product } from '../../types';

const STATUS_STYLES: Record<HostingService['status'], string> = {
    active: 'bg-green-100 text-green-700',
    suspended: 'bg-yellow-100 text-yellow-700',
    cancelled: 'bg-red-100 text-red-700',
    pending: 'bg-blue-100 text-blue-700',
};

const BILLING_KEY_MAP: Record<HostingService['billingCycle'], keyof Product['pricing']> = {
    monthly: 'monthly',
    quarterly: 'quarterly',
    'semi-annually': 'semiAnnually',
    annually: 'annually',
};

const emptyService = (): Omit<HostingService, 'id' | 'createdAt'> => ({
    clientId: '', clientName: '', planName: '', domain: '', price: 0,
    billingCycle: 'monthly', status: 'active', startDate: '', expiryDate: '', notes: '',
    productId: '', whmPackage: '',
});

const ServiceManager: React.FC = () => {
    const [services, setServices] = useState<HostingService[]>([]);
    const [clients, setClients] = useState<Client[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [whmConfig, setWhmConfig] = useState<WhmConfig | null>(null);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<'all' | HostingService['status']>('all');
    const [modalOpen, setModalOpen] = useState(false);
    const [editingService, setEditingService] = useState<HostingService | null>(null);
    const [form, setForm] = useState(emptyService());
    const [saving, setSaving] = useState(false);
    const [provisioningId, setProvisioningId] = useState<string | null>(null);
    const [provisionResult, setProvisionResult] = useState<{ service: HostingService; username: string; password: string; server: string } | null>(null);

    useEffect(() => {
        const unsub1 = onValue(ref(db, 'adminData/services'), snap => {
            const data: HostingService[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => b.createdAt - a.createdAt);
            setServices(data);
            setLoading(false);
        }, () => { setLoading(false); });
        const unsub2 = onValue(ref(db, 'adminData/clients'), snap => {
            setClients(snap.exists() ? Object.values(snap.val()) : []);
        }, () => {});
        const unsub3 = onValue(ref(db, 'adminData/whmConfig'), snap => {
            setWhmConfig(snap.exists() ? snap.val() : null);
        }, () => {});
        const unsub4 = onValue(ref(db, 'adminData/products'), snap => {
            const data: Product[] = snap.exists() ? Object.values(snap.val()) : [];
            setProducts(data.filter(p => p.status === 'active'));
        }, () => {});
        return () => { unsub1(); unsub2(); unsub3(); unsub4(); };
    }, []);

    const handleProvision = async (service: HostingService) => {
        if (service.cpanelProvisioned) {
            if (!window.confirm(`This service already has a cPanel account (${service.cpanelUsername}). Re-provision and overwrite?`)) return;
        }
        if (!whmConfig?.host || !whmConfig?.token) {
            return alert('WHM is not configured. Go to WHM / cPanel tab and enter your server credentials first.');
        }
        const client = clients.find(c => c.id === service.clientId);
        const username = service.domain.split('.')[0].toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
        const password = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6).toUpperCase() + '!';
        setProvisioningId(service.id);
        try {
            const res = await fetch('/api/whm/provision', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-whm-host': whmConfig.host,
                    'x-whm-token': whmConfig.token,
                },
                body: JSON.stringify({
                    domain: service.domain,
                    username,
                    password,
                    email: client?.email || '',
                    packageName: service.whmPackage || whmConfig.defaultPackage || '',
                }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Provisioning failed.');
            const updated: HostingService = {
                ...service,
                cpanelUsername: data.username,
                cpanelPassword: data.password,
                cpanelServer: whmConfig.host,
                cpanelProvisioned: true,
                status: 'active',
            };
            await set(ref(db, `adminData/services/${service.id}`), updated);
            setProvisionResult({ service: updated, username: data.username, password: data.password, server: whmConfig.host });
        } catch (err: any) {
            alert('Provisioning failed: ' + (err?.message || 'Unknown error'));
        } finally {
            setProvisioningId(null);
        }
    };

    const handleSuspendCpanel = async (service: HostingService) => {
        if (!service.cpanelUsername) return alert('No cPanel account linked to this service.');
        if (!whmConfig?.host || !whmConfig?.token) return alert('WHM is not configured.');
        if (!window.confirm(`Suspend cPanel account "${service.cpanelUsername}"?`)) return;
        try {
            const res = await fetch('/api/whm/suspend', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-whm-host': whmConfig.host, 'x-whm-token': whmConfig.token },
                body: JSON.stringify({ username: service.cpanelUsername }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error);
            await set(ref(db, `adminData/services/${service.id}`), { ...service, status: 'suspended' });
        } catch (err: any) {
            alert('Suspend failed: ' + err.message);
        }
    };

    const handleUnsuspendCpanel = async (service: HostingService) => {
        if (!service.cpanelUsername) return alert('No cPanel account linked to this service.');
        if (!whmConfig?.host || !whmConfig?.token) return alert('WHM is not configured.');
        try {
            const res = await fetch('/api/whm/unsuspend', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-whm-host': whmConfig.host, 'x-whm-token': whmConfig.token },
                body: JSON.stringify({ username: service.cpanelUsername }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error);
            await set(ref(db, `adminData/services/${service.id}`), { ...service, status: 'active' });
        } catch (err: any) {
            alert('Unsuspend failed: ' + err.message);
        }
    };

    const handleClientChange = (clientId: string) => {
        const client = clients.find(c => c.id === clientId);
        setForm(prev => ({ ...prev, clientId, clientName: client ? client.name : '' }));
    };

    const handleProductChange = (productId: string) => {
        if (!productId) {
            setForm(prev => ({ ...prev, productId: '', whmPackage: '' }));
            return;
        }
        const product = products.find(p => p.id === productId);
        if (!product) return;
        const billingKey = BILLING_KEY_MAP[form.billingCycle];
        const price = product.pricing[billingKey] || product.pricing.monthly || 0;
        setForm(prev => ({
            ...prev,
            productId,
            planName: product.name,
            whmPackage: product.whmPackage || '',
            price,
        }));
    };

    const handleBillingCycleChange = (cycle: HostingService['billingCycle']) => {
        const product = form.productId ? products.find(p => p.id === form.productId) : null;
        const price = product ? (product.pricing[BILLING_KEY_MAP[cycle]] || product.pricing.monthly || form.price) : form.price;
        setForm(prev => ({ ...prev, billingCycle: cycle, price }));
    };

    const openAdd = () => { setEditingService(null); setForm(emptyService()); setModalOpen(true); };
    const openEdit = (s: HostingService) => {
        setEditingService(s);
        setForm({
            clientId: s.clientId, clientName: s.clientName, planName: s.planName,
            domain: s.domain, price: s.price, billingCycle: s.billingCycle,
            status: s.status, startDate: s.startDate, expiryDate: s.expiryDate,
            notes: s.notes || '', productId: s.productId || '', whmPackage: s.whmPackage || '',
        });
        setModalOpen(true);
    };

    const handleSave = async () => {
        if (!form.planName.trim() || !form.domain.trim()) return alert('Plan name and domain are required.');
        setSaving(true);
        try {
            const id = editingService ? editingService.id : `svc_${Date.now()}`;
            await set(ref(db, `adminData/services/${id}`), { ...form, id, createdAt: editingService ? editingService.createdAt : Date.now() });
            setModalOpen(false);
        } catch (err: any) {
            alert('Failed to save: ' + (err?.message || 'Permission denied. Check your Firebase rules.'));
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (!window.confirm('Delete this service?')) return;
        try {
            await remove(ref(db, `adminData/services/${id}`));
        } catch (err: any) {
            alert('Failed to delete: ' + (err?.message || 'Permission denied.'));
        }
    };

    const filtered = services.filter(s => {
        const matchSearch = !search || s.domain.toLowerCase().includes(search.toLowerCase()) || s.clientName.toLowerCase().includes(search.toLowerCase()) || s.planName.toLowerCase().includes(search.toLowerCase());
        const matchStatus = filterStatus === 'all' || s.status === filterStatus;
        return matchSearch && matchStatus;
    });

    const isExpiringSoon = (date: string) => {
        const exp = new Date(date).getTime();
        const diff = exp - Date.now();
        return diff > 0 && diff < 30 * 24 * 60 * 60 * 1000;
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                    <input type="text" placeholder="Search by domain, client, plan..." value={search} onChange={e => setSearch(e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                </div>
                <select value={filterStatus} onChange={e => setFilterStatus(e.target.value as any)} className="px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="pending">Pending</option>
                    <option value="suspended">Suspended</option>
                    <option value="cancelled">Cancelled</option>
                </select>
                <button onClick={openAdd} className="bg-primary hover:bg-primaryDark text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all flex items-center gap-2 whitespace-nowrap">
                    <i className="fas fa-plus"></i> Add Service
                </button>
            </div>

            {provisioningId && (
                <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 flex items-center gap-3 text-sm text-orange-800">
                    <i className="fas fa-spinner fa-spin text-orange-500"></i>
                    <span><strong>Creating cPanel account...</strong> This can take 30–60 seconds. Please do not close this tab or navigate away.</span>
                </div>
            )}

            {loading ? (
                <div className="flex items-center justify-center h-48"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                    <i className="fas fa-server text-4xl mb-3 block opacity-30"></i>
                    <p className="font-medium">{services.length === 0 ? 'No services yet. Add a hosting service.' : 'No services match your search.'}</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Domain / Plan</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Client</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Price</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Status</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Expiry</th>
                                    <th className="px-5 py-3"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {filtered.map(s => (
                                    <tr key={s.id} className="hover:bg-gray-50/70 transition-colors">
                                        <td className="px-5 py-4">
                                            <div className="font-bold text-gray-800">{s.domain}</div>
                                            <div className="text-gray-500 text-xs mt-0.5">{s.planName}</div>
                                        </td>
                                        <td className="px-5 py-4 text-gray-600 hidden md:table-cell">{s.clientName || '—'}</td>
                                        <td className="px-5 py-4 text-gray-800 font-bold hidden lg:table-cell">${s.price} <span className="text-gray-400 font-normal text-xs">/{s.billingCycle}</span></td>
                                        <td className="px-5 py-4">
                                            <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${STATUS_STYLES[s.status]}`}>{s.status}</span>
                                        </td>
                                        <td className="px-5 py-4 hidden lg:table-cell">
                                            <span className={`text-xs font-medium ${isExpiringSoon(s.expiryDate) ? 'text-orange-600 font-bold' : 'text-gray-500'}`}>
                                                {s.expiryDate ? new Date(s.expiryDate).toLocaleDateString() : '—'}
                                                {isExpiringSoon(s.expiryDate) && <span className="ml-1 text-orange-500">⚠</span>}
                                            </span>
                                        </td>
                                        <td className="px-5 py-4 text-right">
                                            <div className="flex gap-1 justify-end items-center">
                                                {s.cpanelProvisioned ? (
                                                    <>
                                                        <span className="text-xs font-mono text-green-600 bg-green-50 px-2 py-0.5 rounded-full mr-1 hidden xl:inline-flex items-center gap-1"><i className="fas fa-check-circle text-xs"></i>{s.cpanelUsername}</span>
                                                        {s.status === 'suspended' ? (
                                                            <button onClick={() => handleUnsuspendCpanel(s)} title="Unsuspend cPanel" className="h-8 px-2 flex items-center gap-1 text-green-600 hover:bg-green-50 rounded-lg transition-colors text-xs font-bold"><i className="fas fa-play"></i></button>
                                                        ) : (
                                                            <button onClick={() => handleSuspendCpanel(s)} title="Suspend cPanel" className="h-8 px-2 flex items-center gap-1 text-yellow-600 hover:bg-yellow-50 rounded-lg transition-colors text-xs font-bold"><i className="fas fa-pause"></i></button>
                                                        )}
                                                    </>
                                                ) : (
                                                    <button onClick={() => handleProvision(s)} disabled={provisioningId === s.id} title="Provision cPanel account"
                                                        className="h-8 px-2.5 flex items-center gap-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50 border border-orange-200 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-wait">
                                                        {provisioningId === s.id ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-rocket"></i>}
                                                        <span className="hidden sm:inline">{provisioningId === s.id ? 'Creating account...' : 'Provision'}</span>
                                                    </button>
                                                )}
                                                <button onClick={() => openEdit(s)} className="w-8 h-8 flex items-center justify-center text-blue-500 hover:bg-blue-50 rounded-lg transition-colors"><i className="fas fa-edit text-xs"></i></button>
                                                <button onClick={() => handleDelete(s.id)} className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors"><i className="fas fa-trash text-xs"></i></button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                        Showing {filtered.length} of {services.length} services
                    </div>
                </div>
            )}

            {provisionResult && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
                        <div className="p-6 border-b border-gray-100">
                            <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
                                    <i className="fas fa-check-circle text-green-500 text-xl"></i>
                                </div>
                                <div>
                                    <h3 className="font-bold text-gray-800 text-lg">Account Provisioned!</h3>
                                    <p className="text-sm text-gray-500">{provisionResult.service.domain} is ready</p>
                                </div>
                            </div>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="bg-gray-50 rounded-xl p-4 space-y-3 text-sm">
                                {[
                                    { label: 'Domain', value: provisionResult.service.domain },
                                    { label: 'Server', value: provisionResult.server },
                                    { label: 'Username', value: provisionResult.username, mono: true },
                                    { label: 'Password', value: provisionResult.password, mono: true, sensitive: true },
                                    { label: 'cPanel URL', value: `https://${provisionResult.server}:2083`, link: true },
                                ].map(row => (
                                    <div key={row.label} className="flex items-center justify-between gap-3">
                                        <span className="text-gray-500 font-medium flex-shrink-0">{row.label}</span>
                                        {row.link ? (
                                            <a href={row.value} target="_blank" rel="noreferrer" className="font-mono text-xs text-blue-600 hover:underline truncate">{row.value}</a>
                                        ) : (
                                            <span className={`${row.mono ? 'font-mono text-xs bg-white border border-gray-200 px-2 py-0.5 rounded' : 'font-semibold'} text-gray-800 truncate`}>{row.value}</span>
                                        )}
                                    </div>
                                ))}
                            </div>
                            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700 flex gap-2">
                                <i className="fas fa-exclamation-triangle mt-0.5 flex-shrink-0"></i>
                                <span>Save these credentials now. The password is stored in Firebase but visible only in the admin panel. Share the cPanel URL and credentials with your client securely.</span>
                            </div>
                        </div>
                        <div className="p-6 border-t border-gray-100">
                            <button onClick={() => setProvisionResult(null)} className="w-full bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-all">
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {modalOpen && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-gray-100">
                            <h3 className="font-bold text-gray-800 text-lg">{editingService ? 'Edit Service' : 'Add New Service'}</h3>
                            <button onClick={() => setModalOpen(false)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg"><i className="fas fa-times"></i></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                {products.length > 0 && (
                                    <div className="col-span-2">
                                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Product / Package</label>
                                        <select value={form.productId} onChange={e => handleProductChange(e.target.value)}
                                            className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer focus:border-primary focus:ring-2 focus:ring-primary/20">
                                            <option value="">— Select a product (optional) —</option>
                                            {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                                        </select>
                                        {form.productId && form.whmPackage && (
                                            <div className="mt-1.5 flex items-center gap-1.5 text-xs text-green-700 bg-green-50 rounded-lg px-3 py-1.5">
                                                <i className="fas fa-cube text-green-500 text-[10px]"></i>
                                                <span>WHM Package: <strong className="font-mono">{form.whmPackage}</strong> — will be used on provision</span>
                                            </div>
                                        )}
                                    </div>
                                )}
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Client</label>
                                    <select value={form.clientId} onChange={e => handleClientChange(e.target.value)} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option value="">— Select Client —</option>
                                        {clients.map(c => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}
                                    </select>
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Domain *</label>
                                    <input type="text" value={form.domain} onChange={e => setForm(prev => ({ ...prev, domain: e.target.value }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="example.com" />
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Plan Name *</label>
                                    <input type="text" value={form.planName} onChange={e => setForm(prev => ({ ...prev, planName: e.target.value }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="Starter Shared Hosting" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Price ($)</label>
                                    <input type="number" value={form.price} onChange={e => setForm(prev => ({ ...prev, price: Number(e.target.value) }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" min={0} step={0.01} />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Billing Cycle</label>
                                    <select value={form.billingCycle} onChange={e => handleBillingCycleChange(e.target.value as HostingService['billingCycle'])} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option value="monthly">Monthly</option>
                                        <option value="quarterly">Quarterly</option>
                                        <option value="semi-annually">Semi-Annually</option>
                                        <option value="annually">Annually</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Start Date</label>
                                    <input type="date" value={form.startDate} onChange={e => setForm(prev => ({ ...prev, startDate: e.target.value }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Expiry Date</label>
                                    <input type="date" value={form.expiryDate} onChange={e => setForm(prev => ({ ...prev, expiryDate: e.target.value }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Status</label>
                                    <select value={form.status} onChange={e => setForm(prev => ({ ...prev, status: e.target.value as HostingService['status'] }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option value="active">Active</option>
                                        <option value="pending">Pending</option>
                                        <option value="suspended">Suspended</option>
                                        <option value="cancelled">Cancelled</option>
                                    </select>
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Notes</label>
                                    <textarea value={form.notes} onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))} rows={2} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all resize-none"></textarea>
                                </div>
                            </div>
                        </div>
                        <div className="flex gap-3 p-6 border-t border-gray-100">
                            <button onClick={() => setModalOpen(false)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-50 transition-colors">Cancel</button>
                            <button onClick={handleSave} disabled={saving} className="flex-1 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all disabled:opacity-60">
                                {saving ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : editingService ? 'Update Service' : 'Add Service'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ServiceManager;

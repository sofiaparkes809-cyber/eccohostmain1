import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove } from 'firebase/database';
import { adminHeaders } from '../../utils/adminApi';
import { Product } from '../../types';
import { useContent } from '../../context/ContentContext';

const TYPE_LABELS: Record<Product['type'], string> = {
    shared: 'Shared Hosting',
    reseller: 'Reseller Hosting',
    wordpress: 'WordPress Hosting',
    vps: 'VPS Hosting',
    cloud: 'Cloud Hosting',
    dedicated: 'Dedicated Server',
    other: 'Other',
};

const TYPE_COLORS: Record<Product['type'], string> = {
    shared: 'bg-blue-100 text-blue-700',
    reseller: 'bg-purple-100 text-purple-700',
    wordpress: 'bg-indigo-100 text-indigo-700',
    vps: 'bg-orange-100 text-orange-700',
    cloud: 'bg-cyan-100 text-cyan-700',
    dedicated: 'bg-red-100 text-red-700',
    other: 'bg-gray-100 text-gray-600',
};

const emptyProduct = (): Omit<Product, 'id' | 'createdAt'> => ({
    name: '',
    type: 'shared',
    wpPackageId: '',
    description: '',
    whmPackage: '',
    status: 'active',
    pricing: { monthly: 0, quarterly: 0, semiAnnually: 0, annually: 0, biannually: 0, triannually: 0 },
    specs: {
        diskSpace: 'Unlimited',
        bandwidth: 'Unlimited',
        databases: 'Unlimited',
        emailAccounts: 'Unlimited',
        domains: '1',
        subdomains: 'Unlimited',
        ftpAccounts: 'Unlimited',
        sslCertificate: true,
        freeDomainAnnual: false,
    },
    features: [],
    autoProvision: true,
    isPopular: false,
    displayOnHomePage: false,
    sortOrder: 0,
    buttonText: 'Get Started',
});

const ProductManager: React.FC = () => {
    const { content } = useContent();
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<Product | null>(null);
    const [form, setForm] = useState(emptyProduct());
    const [saving, setSaving] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [featureInput, setFeatureInput] = useState('');
    const [whmPackages, setWhmPackages] = useState<string[]>([]);
    const [loadingPkgs, setLoadingPkgs] = useState(false);
    const [wpHostingPackages, setWpHostingPackages] = useState<{ id: string; name: string }[]>([]);
    const [search, setSearch] = useState('');
    const [activeSection, setActiveSection] = useState<'details' | 'pricing' | 'specs' | 'features'>('details');
    const dragIndexRef = React.useRef<number | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

    useEffect(() => {
        const unsub = onValue(ref(db, 'adminData/products'), snap => {
            const data: Product[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => b.createdAt - a.createdAt);
            setProducts(data);
            setLoading(false);
        }, () => setLoading(false));
        return () => unsub();
    }, []);

    const loadWhmPackages = async () => {
        setLoadingPkgs(true);
        try {
            const res = await fetch('/api/whm/packages', { headers: adminHeaders() });
            const json = await res.json();
            if (json.packages) setWhmPackages(json.packages.map((p: any) => p.name || p));
        } catch { }
        setLoadingPkgs(false);
    };

    const loadWpHostingPackages = async () => {
        try {
            const res = await fetch('/api/wp-hosting/packages');
            const json = await res.json();
            if (json.packages) setWpHostingPackages(json.packages.map((p: any) => ({ id: p.id, name: `${p.name} (${p.sites} site${p.sites !== 1 ? 's' : ''}, ${p.diskGB}GB)` })));
        } catch { }
    };

    const openAdd = () => {
        setEditing(null);
        setForm(emptyProduct());
        setFeatureInput('');
        setActiveSection('details');
        setModalOpen(true);
        loadWhmPackages();
        loadWpHostingPackages();
    };

    const openEdit = (p: Product) => {
        setEditing(p);
        setForm({ ...p });
        setFeatureInput('');
        setActiveSection('details');
        setModalOpen(true);
        loadWhmPackages();
        loadWpHostingPackages();
    };

    const handleSave = async () => {
        if (!form.name.trim()) { alert('Product name is required.'); return; }
        setSaving(true);
        const id = editing?.id ?? `prod_${Date.now()}`;
        const record: Product = {
            ...form,
            id,
            createdAt: editing?.createdAt ?? Date.now(),
        };
        await set(ref(db, `adminData/products/${id}`), record);
        setSaving(false);
        setModalOpen(false);
    };

    const handleDelete = async (id: string) => {
        if (!window.confirm('Delete this product? Services using it will keep their existing data.')) return;
        await remove(ref(db, `adminData/products/${id}`));
    };

    const addFeature = () => {
        const f = featureInput.trim();
        if (f && !form.features.includes(f)) {
            setForm(prev => ({ ...prev, features: [...prev.features, f] }));
        }
        setFeatureInput('');
    };

    const removeFeature = (f: string) => {
        setForm(prev => ({ ...prev, features: prev.features.filter(x => x !== f) }));
    };

    const handleFeatureDragStart = (index: number) => {
        dragIndexRef.current = index;
    };

    const handleFeatureDragOver = (e: React.DragEvent, index: number) => {
        e.preventDefault();
        setDragOverIndex(index);
    };

    const handleFeatureDrop = (index: number) => {
        const from = dragIndexRef.current;
        if (from === null || from === index) { setDragOverIndex(null); return; }
        setForm(prev => {
            const next = [...prev.features];
            const [moved] = next.splice(from, 1);
            next.splice(index, 0, moved);
            return { ...prev, features: next };
        });
        dragIndexRef.current = null;
        setDragOverIndex(null);
    };

    const handleFeatureDragEnd = () => {
        dragIndexRef.current = null;
        setDragOverIndex(null);
    };

    const setSpec = (key: keyof Product['specs'], val: string | boolean) => {
        setForm(prev => ({ ...prev, specs: { ...prev.specs, [key]: val } }));
    };

    const setPricing = (key: keyof Product['pricing'], val: number) => {
        setForm(prev => ({ ...prev, pricing: { ...prev.pricing, [key]: val } }));
    };

    const handleSyncFromWebsite = async () => {
        setSyncing(true);
        try {
            const pagePlans: { plans: any[]; type: Product['type'] }[] = [
                { plans: content.sharedHosting?.pricing?.plans || [], type: 'shared' },
                { plans: content.wordpressHosting?.pricing?.plans || [], type: 'wordpress' },
                { plans: content.cloudHosting?.pricing?.plans || [], type: 'cloud' },
                { plans: content.vpsHosting?.pricing?.plans || [], type: 'vps' },
                { plans: content.resellerHosting?.pricing?.plans || [], type: 'reseller' },
            ];

            let imported = 0;
            for (const { plans, type } of pagePlans) {
                for (const plan of plans) {
                    if (!plan?.name) continue;
                    const exists = products.some(p => p.name === plan.name && p.type === type);
                    if (exists) continue;

                    const monthly = parseFloat((plan.monthlyPrice || '$0').replace(/[^0-9.]/g, '')) || 0;
                    // yearlyPrice in the content editor is the full annual billing total, not a per-month rate.
                    const annually = parseFloat((plan.yearlyPrice || '$0').replace(/[^0-9.]/g, '')) || 0;
                    const id = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

                    const record: Product = {
                        id,
                        name: plan.name,
                        type,
                        description: plan.description || '',
                        whmPackage: '',
                        wpPackageId: '',
                        status: 'active',
                        displayOnHomePage: type === 'shared',
                        isPopular: !!(plan.isPopular),
                        sortOrder: 0,
                        buttonText: plan.buttonText || 'Get Started',
                        pricing: {
                            monthly,
                            quarterly: parseFloat((monthly * 3).toFixed(2)),
                            semiAnnually: parseFloat((monthly * 6).toFixed(2)),
                            annually,
                            biannually: 0,
                            triannually: 0,
                        },
                        specs: {
                            diskSpace: 'Unlimited',
                            bandwidth: 'Unlimited',
                            databases: 'Unlimited',
                            emailAccounts: 'Unlimited',
                            domains: type === 'reseller' ? 'Unlimited' : '1',
                            subdomains: 'Unlimited',
                            ftpAccounts: 'Unlimited',
                            sslCertificate: true,
                        },
                        features: Array.isArray(plan.features) ? plan.features : [],
                        autoProvision: true,
                        createdAt: Date.now(),
                    };
                    await set(ref(db, `adminData/products/${id}`), record);
                    imported++;
                    await new Promise(r => setTimeout(r, 60));
                }
            }

            if (imported === 0) {
                alert('All website plans are already imported. No new products were added.');
            } else {
                alert(`Successfully imported ${imported} product${imported === 1 ? '' : 's'} from website plans.\n\nOpen each product to assign a WHM package so orders can be auto-provisioned.`);
            }
        } catch (err: any) {
            alert('Import failed: ' + (err?.message || 'Unknown error'));
        }
        setSyncing(false);
    };

    const filtered = products.filter(p =>
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        p.type.toLowerCase().includes(search.toLowerCase()) ||
        p.whmPackage.toLowerCase().includes(search.toLowerCase())
    );

    const FORM_SECTIONS = [
        { id: 'details', label: 'Details', icon: 'fa-info-circle' },
        { id: 'pricing', label: 'Pricing', icon: 'fa-dollar-sign' },
        { id: 'specs', label: 'Specs', icon: 'fa-microchip' },
        { id: 'features', label: 'Features', icon: 'fa-list-check' },
    ] as const;

    const TYPE_ORDER: Product['type'][] = ['shared', 'wordpress', 'cloud', 'vps', 'reseller', 'dedicated', 'other'];

    const TYPE_ICONS: Record<Product['type'], string> = {
        shared: 'fa-server',
        reseller: 'fa-sitemap',
        wordpress: 'fab fa-wordpress',
        vps: 'fa-microchip',
        cloud: 'fa-cloud',
        dedicated: 'fa-database',
        other: 'fa-box',
    };

    const [expandedTypes, setExpandedTypes] = useState<Set<string>>(new Set(TYPE_ORDER));

    const toggleType = (type: string) => {
        setExpandedTypes(prev => {
            const next = new Set(prev);
            if (next.has(type)) next.delete(type);
            else next.add(type);
            return next;
        });
    };

    const groupedFiltered = TYPE_ORDER.reduce((acc, type) => {
        const items = filtered.filter(p => p.type === type);
        if (items.length > 0) acc[type] = items;
        return acc;
    }, {} as Record<string, typeof filtered>);

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold text-gray-800">Products & Services</h2>
                    <p className="text-sm text-gray-500 mt-0.5">Define your hosting plans, pricing, and WHM packages</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <button onClick={handleSyncFromWebsite} disabled={syncing}
                        title="Import all plans from your hosting pages as products"
                        className="flex items-center gap-2 bg-white border border-gray-200 text-gray-700 px-4 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-60">
                        {syncing ? <i className="fas fa-spinner fa-spin text-primary"></i> : <i className="fas fa-download text-primary"></i>}
                        {syncing ? 'Importing...' : 'Import from Website'}
                    </button>
                    <button onClick={openAdd} className="flex items-center gap-2 bg-primary text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow hover:bg-primaryDark transition-colors">
                        <i className="fas fa-plus"></i> Create Product
                    </button>
                </div>
            </div>

            <div className="flex gap-3">
                <div className="relative flex-1">
                    <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                    <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search products..."
                        className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-primary" />
                </div>
            </div>

            {loading ? (
                <div className="flex items-center justify-center h-48"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                    <i className="fas fa-box-open text-4xl mb-3 block opacity-30"></i>
                    <p className="font-medium">{products.length === 0 ? 'No products yet. Click "Import from Website" to get started or create one manually.' : 'No products match your search.'}</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {(Object.keys(groupedFiltered) as Product['type'][]).map(type => {
                        const items = groupedFiltered[type];
                        const isExpanded = expandedTypes.has(type);
                        return (
                            <div key={type} className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                                <button
                                    onClick={() => toggleType(type)}
                                    className="w-full flex items-center justify-between px-5 py-4 hover:bg-gray-50 transition-colors text-left">
                                    <div className="flex items-center gap-3">
                                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${TYPE_COLORS[type]}`}>
                                            <i className={`fas ${TYPE_ICONS[type]} text-sm`}></i>
                                        </div>
                                        <div>
                                            <span className="font-bold text-gray-800 text-sm">{TYPE_LABELS[type]}</span>
                                            <span className="ml-2 text-xs text-gray-400 font-medium">{items.length} plan{items.length !== 1 ? 's' : ''}</span>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {items.some(p => p.autoProvision && p.whmPackage) && (
                                            <span className="text-[10px] font-bold bg-green-100 text-green-700 px-2 py-0.5 rounded-full hidden sm:inline-flex items-center gap-1">
                                                <i className="fas fa-bolt text-[9px]"></i> Auto-Provision ready
                                            </span>
                                        )}
                                        {items.some(p => !p.whmPackage) && (
                                            <span className="text-[10px] font-bold bg-orange-100 text-orange-600 px-2 py-0.5 rounded-full hidden sm:inline-flex items-center gap-1">
                                                <i className="fas fa-exclamation-triangle text-[9px]"></i> Setup needed
                                            </span>
                                        )}
                                        <i className={`fas fa-chevron-${isExpanded ? 'up' : 'down'} text-gray-400 text-xs transition-transform`}></i>
                                    </div>
                                </button>

                                {isExpanded && (
                                    <div className="border-t border-gray-100">
                                        {type === 'wordpress' && (
                                            <div className="flex items-start gap-3 bg-indigo-50 border-b border-indigo-100 px-5 py-4">
                                                <div className="mt-0.5 w-8 h-8 rounded-xl bg-indigo-100 flex items-center justify-center flex-shrink-0">
                                                    <i className="fab fa-wordpress text-indigo-600 text-sm"></i>
                                                </div>
                                                <div className="flex-1">
                                                    <p className="text-sm font-bold text-indigo-800">WordPress plans are now managed in WP Hosting → Packages</p>
                                                    <p className="text-xs text-indigo-600 mt-0.5">
                                                        These legacy product entries are no longer used for ordering or provisioning.
                                                        All WordPress plans, pricing, and resource limits are now controlled exclusively from the
                                                        <strong> WP Hosting</strong> tab under <strong>Packages</strong>. You can safely deactivate or ignore these entries.
                                                    </p>
                                                </div>
                                            </div>
                                        )}
                                        <table className="w-full text-sm">
                                            <thead>
                                                <tr className="border-b border-gray-100 bg-gray-50/70">
                                                    <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase tracking-wider">Plan Name</th>
                                                    <th className="text-left px-4 py-3 text-xs font-bold text-gray-500 uppercase tracking-wider hidden md:table-cell">WHM Package</th>
                                                    <th className="text-left px-4 py-3 text-xs font-bold text-gray-500 uppercase tracking-wider hidden sm:table-cell">Pricing</th>
                                                    <th className="text-left px-4 py-3 text-xs font-bold text-gray-500 uppercase tracking-wider">Status</th>
                                                    <th className="px-4 py-3"></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {items.map((p, i) => (
                                                    <tr key={p.id} className={`border-b border-gray-50 hover:bg-gray-50/60 transition-colors ${i === items.length - 1 ? 'border-0' : ''}`}>
                                                        <td className="px-5 py-4">
                                                            <div className="font-semibold text-gray-800">{p.name}</div>
                                                            {p.description && <div className="text-xs text-gray-400 mt-0.5 truncate max-w-xs">{p.description}</div>}
                                                        </td>
                                                        <td className="px-4 py-4 hidden md:table-cell">
                                                            {p.whmPackage ? (
                                                                <div className="space-y-1">
                                                                    <span className="inline-flex items-center gap-1.5 text-xs font-mono bg-gray-100 px-2.5 py-1 rounded-lg text-gray-700">
                                                                        <i className="fas fa-cube text-gray-400 text-[10px]"></i>{p.whmPackage}
                                                                    </span>
                                                                    {p.autoProvision && (
                                                                        <div>
                                                                            <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-green-100 text-green-700 px-2 py-0.5 rounded-full">
                                                                                <i className="fas fa-bolt text-[9px]"></i> Auto-Provision
                                                                            </span>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <div className="space-y-1">
                                                                    <span className="text-xs text-orange-500 font-semibold">No WHM package</span>
                                                                    <div className="text-xs text-gray-400">Click Edit to assign one</div>
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-4 hidden sm:table-cell">
                                                            <div className="space-y-0.5">
                                                                {p.pricing.monthly > 0 && <div className="text-xs text-gray-600"><span className="font-semibold">${p.pricing.monthly.toFixed(2)}</span><span className="text-gray-400">/mo</span></div>}
                                                                {p.pricing.annually > 0 && <div className="text-xs text-gray-400"><span className="font-semibold">${p.pricing.annually.toFixed(2)}</span><span className="text-gray-400">/yr</span></div>}
                                                                {p.pricing.monthly === 0 && p.pricing.annually === 0 && <span className="text-xs text-gray-400 italic">Not set</span>}
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-4">
                                                            <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${p.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                                                                {p.status === 'active' ? 'Active' : 'Inactive'}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-4">
                                                            <div className="flex items-center justify-end gap-1">
                                                                <button onClick={() => openEdit(p)} className="w-8 h-8 flex items-center justify-center text-blue-500 hover:bg-blue-50 rounded-lg transition-colors" title="Edit">
                                                                    <i className="fas fa-edit text-xs"></i>
                                                                </button>
                                                                <button onClick={() => handleDelete(p.id)} className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors" title="Delete">
                                                                    <i className="fas fa-trash text-xs"></i>
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {modalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
                            <h3 className="text-lg font-bold text-gray-800">{editing ? 'Edit Product' : 'Create Product'}</h3>
                            <button onClick={() => setModalOpen(false)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>

                        <div className="flex border-b border-gray-100 px-6 flex-shrink-0">
                            {FORM_SECTIONS.map(s => (
                                <button key={s.id} onClick={() => setActiveSection(s.id)}
                                    className={`flex items-center gap-1.5 px-3 py-3 text-sm font-semibold border-b-2 transition-colors -mb-px ${activeSection === s.id ? 'border-primary text-primary' : 'border-transparent text-gray-400 hover:text-gray-600'}`}>
                                    <i className={`fas ${s.icon} text-xs`}></i>
                                    {s.label}
                                </button>
                            ))}
                        </div>

                        <div className="overflow-y-auto flex-1 px-6 py-5 space-y-4">
                            {activeSection === 'details' && (
                                <>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div className="sm:col-span-2">
                                            <label className="block text-xs font-bold text-gray-600 mb-1.5">Product Name *</label>
                                            <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                                                placeholder="e.g. Starter Shared Hosting"
                                                className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary" />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-600 mb-1.5">Product Type</label>
                                            <select value={form.type} onChange={e => setForm(p => ({ ...p, type: e.target.value as Product['type'] }))}
                                                className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary bg-white">
                                                {Object.entries(TYPE_LABELS)
                                                    .filter(([val]) => val !== 'wordpress')
                                                    .map(([val, label]) => (
                                                        <option key={val} value={val}>{label}</option>
                                                    ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-600 mb-1.5">Status</label>
                                            <select value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as 'active' | 'inactive' }))}
                                                className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary bg-white">
                                                <option value="active">Active</option>
                                                <option value="inactive">Inactive</option>
                                            </select>
                                        </div>
                                        {form.type === 'wordpress' && (
                                            <div className="sm:col-span-2 flex items-start gap-3 bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3">
                                                <i className="fab fa-wordpress text-indigo-500 mt-0.5"></i>
                                                <div>
                                                    <p className="text-sm font-bold text-indigo-700">WordPress plans are managed in WP Hosting → Packages</p>
                                                    <p className="text-xs text-indigo-500 mt-0.5">This is a legacy product entry. WordPress pricing, limits, and features are now managed exclusively from the WP Hosting tab. You can safely set this to Inactive.</p>
                                                </div>
                                            </div>
                                        )}
                                        <div className="sm:col-span-2">
                                            <label className="block text-xs font-bold text-gray-600 mb-1.5">Description</label>
                                            <textarea value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
                                                rows={2} placeholder="Short description shown to clients..."
                                                className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary resize-none" />
                                        </div>
                                        <div className="sm:col-span-2">
                                            <label className="block text-xs font-bold text-gray-600 mb-1.5">WHM Package</label>
                                            <div className="flex gap-2">
                                                {whmPackages.length > 0 ? (
                                                    <select value={form.whmPackage} onChange={e => setForm(p => ({ ...p, whmPackage: e.target.value }))}
                                                        className="flex-1 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary bg-white font-mono">
                                                        <option value="">-- No package (manual) --</option>
                                                        {whmPackages.map(pkg => <option key={pkg} value={pkg}>{pkg}</option>)}
                                                    </select>
                                                ) : (
                                                    <input value={form.whmPackage} onChange={e => setForm(p => ({ ...p, whmPackage: e.target.value }))}
                                                        placeholder="Enter WHM package name or load from server"
                                                        className="flex-1 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary font-mono" />
                                                )}
                                                <button onClick={loadWhmPackages} disabled={loadingPkgs}
                                                    className="px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50 whitespace-nowrap">
                                                    {loadingPkgs ? <i className="fas fa-spinner fa-spin"></i> : <><i className="fas fa-sync-alt mr-1.5"></i>Load</>}
                                                </button>
                                            </div>
                                            <p className="text-xs text-gray-400 mt-1.5">This package will be used automatically when provisioning a cPanel account for this product.</p>
                                        </div>
                                        <div className="sm:col-span-2 flex items-center gap-3 bg-gray-50 rounded-xl px-4 py-3">
                                            <input type="checkbox" id="autoProvision" checked={form.autoProvision}
                                                onChange={e => setForm(p => ({ ...p, autoProvision: e.target.checked }))}
                                                className="w-4 h-4 accent-primary cursor-pointer" />
                                            <label htmlFor="autoProvision" className="text-sm font-semibold text-gray-700 cursor-pointer">
                                                Auto-provision cPanel account when service is activated
                                            </label>
                                        </div>

                                        <div className="sm:col-span-2 border-t border-gray-100 pt-4">
                                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Display &amp; Ordering</p>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-600 mb-1.5">Button Text</label>
                                                    <input value={form.buttonText ?? 'Get Started'} onChange={e => setForm(p => ({ ...p, buttonText: e.target.value }))}
                                                        placeholder="e.g. Get Started"
                                                        className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary" />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-600 mb-1.5">Sort Order</label>
                                                    <input type="number" min={0} value={form.sortOrder ?? 0} onChange={e => setForm(p => ({ ...p, sortOrder: parseInt(e.target.value) || 0 }))}
                                                        placeholder="0 = first"
                                                        className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary" />
                                                    <p className="text-xs text-gray-400 mt-1">Lower numbers appear first on pricing pages.</p>
                                                </div>
                                                <div className="flex items-center gap-3 bg-yellow-50 border border-yellow-100 rounded-xl px-4 py-3">
                                                    <input type="checkbox" id="isPopular" checked={!!form.isPopular}
                                                        onChange={e => setForm(p => ({ ...p, isPopular: e.target.checked }))}
                                                        className="w-4 h-4 accent-yellow-500 cursor-pointer" />
                                                    <label htmlFor="isPopular" className="text-sm font-semibold text-gray-700 cursor-pointer">
                                                        Mark as <span className="text-yellow-600">Most Popular</span>
                                                        <span className="block text-xs text-gray-400 font-normal">Highlights this plan with a badge</span>
                                                    </label>
                                                </div>
                                                <div className="flex items-center gap-3 bg-blue-50 border border-blue-100 rounded-xl px-4 py-3">
                                                    <input type="checkbox" id="displayOnHomePage" checked={!!form.displayOnHomePage}
                                                        onChange={e => setForm(p => ({ ...p, displayOnHomePage: e.target.checked }))}
                                                        className="w-4 h-4 accent-blue-600 cursor-pointer" />
                                                    <label htmlFor="displayOnHomePage" className="text-sm font-semibold text-gray-700 cursor-pointer">
                                                        Show on <span className="text-blue-600">Home Page</span>
                                                        <span className="block text-xs text-gray-400 font-normal">Include in the home pricing section</span>
                                                    </label>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </>
                            )}

                            {activeSection === 'pricing' && (
                                <div className="space-y-3">
                                    <p className="text-xs text-gray-500">Set your pricing for each billing cycle. Leave as 0 to hide that option.</p>
                                    {([
                                        { key: 'monthly', label: 'Monthly', sub: 'Billed every month' },
                                        { key: 'quarterly', label: 'Quarterly', sub: 'Billed every 3 months' },
                                        { key: 'semiAnnually', label: 'Semi-Annually', sub: 'Billed every 6 months' },
                                        { key: 'annually', label: 'Annually', sub: 'Billed once per year' },
                                        { key: 'biannually', label: 'Biannually', sub: 'Billed every 2 years' },
                                        { key: 'triannually', label: 'Triannually', sub: 'Billed every 3 years' },
                                    ] as { key: keyof Product['pricing'], label: string, sub: string }[]).map(({ key, label, sub }) => (
                                        <div key={key} className="flex items-center gap-4 bg-gray-50 rounded-xl px-4 py-3">
                                            <div className="flex-1">
                                                <div className="text-sm font-semibold text-gray-700">{label}</div>
                                                <div className="text-xs text-gray-400">{sub}</div>
                                            </div>
                                            <div className="flex items-center border border-gray-200 rounded-xl bg-white overflow-hidden w-36">
                                                <span className="px-3 text-gray-400 font-bold text-sm border-r border-gray-200 py-2.5">$</span>
                                                <input type="number" min={0} step={0.01} value={form.pricing[key]}
                                                    onChange={e => setPricing(key, parseFloat(e.target.value) || 0)}
                                                    className="w-full px-3 py-2.5 text-sm font-semibold text-gray-700 focus:outline-none" />
                                            </div>
                                            {form.pricing[key] > 0 && (
                                                <span className="text-xs font-bold text-green-600 bg-green-50 px-2 py-1 rounded-lg">Active</span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}

                            {activeSection === 'specs' && (
                                <div className="space-y-3">
                                    <p className="text-xs text-gray-500">These specs are displayed on pricing pages and in the client area. Use "Unlimited" for unlimited resources.</p>
                                    {([
                                        { key: 'diskSpace', label: 'Disk Space', placeholder: 'e.g. 10 GB or Unlimited' },
                                        { key: 'bandwidth', label: 'Bandwidth', placeholder: 'e.g. 100 GB or Unlimited' },
                                        { key: 'databases', label: 'MySQL Databases', placeholder: 'e.g. 10 or Unlimited' },
                                        { key: 'emailAccounts', label: 'Email Accounts', placeholder: 'e.g. 50 or Unlimited' },
                                        { key: 'domains', label: 'Addon Domains', placeholder: 'e.g. 1 or Unlimited' },
                                        { key: 'subdomains', label: 'Subdomains', placeholder: 'e.g. 50 or Unlimited' },
                                        { key: 'ftpAccounts', label: 'FTP Accounts', placeholder: 'e.g. 10 or Unlimited' },
                                    ] as { key: keyof Omit<Product['specs'], 'sslCertificate'>, label: string, placeholder: string }[]).map(({ key, label, placeholder }) => (
                                        <div key={key} className="flex items-center gap-4">
                                            <label className="w-40 text-sm font-semibold text-gray-600 flex-shrink-0">{label}</label>
                                            <input value={form.specs[key] as string} onChange={e => setSpec(key, e.target.value)}
                                                placeholder={placeholder}
                                                className="flex-1 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary" />
                                        </div>
                                    ))}
                                    <div className="flex items-center gap-4 bg-gray-50 rounded-xl px-4 py-3">
                                        <label className="w-40 text-sm font-semibold text-gray-600 flex-shrink-0">SSL Certificate</label>
                                        <div className="flex items-center gap-3">
                                            <input type="checkbox" id="sslCheck" checked={form.specs.sslCertificate}
                                                onChange={e => setSpec('sslCertificate', e.target.checked)}
                                                className="w-4 h-4 accent-primary cursor-pointer" />
                                            <label htmlFor="sslCheck" className="text-sm text-gray-600 cursor-pointer">Included free SSL</label>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-4 bg-violet-50 border border-violet-100 rounded-xl px-4 py-3">
                                        <label className="w-40 text-sm font-semibold text-gray-600 flex-shrink-0">Free .com Domain</label>
                                        <div className="flex items-center gap-3">
                                            <input type="checkbox" id="freeDomainCheck" checked={!!form.specs.freeDomainAnnual}
                                                onChange={e => setSpec('freeDomainAnnual', e.target.checked)}
                                                className="w-4 h-4 accent-violet-600 cursor-pointer" />
                                            <label htmlFor="freeDomainCheck" className="text-sm text-gray-600 cursor-pointer">
                                                Include free .com domain with annual billing
                                                <span className="ml-2 text-xs text-violet-600 font-semibold bg-violet-100 px-2 py-0.5 rounded-full">Annual only</span>
                                            </label>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {activeSection === 'features' && (
                                <div className="space-y-4">
                                    <p className="text-xs text-gray-500">Add bullet-point features displayed on pricing cards. Drag the <i className="fas fa-grip-vertical"></i> handle to reorder — order is saved and reflected on the website.</p>
                                    <div className="flex gap-2">
                                        <input value={featureInput} onChange={e => setFeatureInput(e.target.value)}
                                            onKeyDown={e => e.key === 'Enter' && addFeature()}
                                            placeholder="Type a feature and press Enter or Add"
                                            className="flex-1 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-primary" />
                                        <button onClick={addFeature}
                                            className="px-4 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark transition-colors">
                                            Add
                                        </button>
                                    </div>
                                    {form.features.length === 0 ? (
                                        <div className="text-center py-8 text-gray-400 text-sm border-2 border-dashed border-gray-200 rounded-xl">
                                            No features added yet
                                        </div>
                                    ) : (
                                        <ul className="space-y-2">
                                            {form.features.map((f, idx) => (
                                                <li
                                                    key={f + idx}
                                                    draggable
                                                    onDragStart={() => handleFeatureDragStart(idx)}
                                                    onDragOver={e => handleFeatureDragOver(e, idx)}
                                                    onDrop={() => handleFeatureDrop(idx)}
                                                    onDragEnd={handleFeatureDragEnd}
                                                    className={`flex items-center gap-3 rounded-xl px-4 py-2.5 transition-colors select-none
                                                        ${dragOverIndex === idx && dragIndexRef.current !== idx
                                                            ? 'bg-primary/10 border-2 border-primary border-dashed'
                                                            : 'bg-gray-50 border-2 border-transparent'
                                                        }`}
                                                >
                                                    <span className="text-gray-300 hover:text-gray-500 cursor-grab active:cursor-grabbing flex-shrink-0 px-0.5">
                                                        <i className="fas fa-grip-vertical text-xs"></i>
                                                    </span>
                                                    <i className="fas fa-check text-primary text-xs flex-shrink-0"></i>
                                                    <span className="flex-1 text-sm text-gray-700">{f}</span>
                                                    <button onClick={() => removeFeature(f)}
                                                        className="w-6 h-6 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors">
                                                        <i className="fas fa-times text-xs"></i>
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-100 flex-shrink-0 bg-gray-50 rounded-b-2xl">
                            <div className="flex gap-1">
                                {FORM_SECTIONS.map((s, i) => (
                                    <button key={s.id} onClick={() => setActiveSection(s.id)}
                                        className={`w-2 h-2 rounded-full transition-colors ${activeSection === s.id ? 'bg-primary' : 'bg-gray-300'}`} />
                                ))}
                            </div>
                            <div className="flex gap-2">
                                <button onClick={() => setModalOpen(false)} className="px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100 transition-colors">
                                    Cancel
                                </button>
                                <button onClick={handleSave} disabled={saving}
                                    className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark transition-colors disabled:opacity-60 flex items-center gap-2">
                                    {saving && <i className="fas fa-spinner fa-spin text-xs"></i>}
                                    {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Product'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ProductManager;

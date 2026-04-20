import React, { useState, useEffect } from 'react';

const ADMIN_SECRET = import.meta.env.VITE_ADMIN_SECRET || '';
const apiHeaders = { 'Content-Type': 'application/json', 'x-admin-secret': ADMIN_SECRET };

const CATEGORIES = [
    'General',
    'Account Management',
    'cPanel',
    'Billing',
    'Technical',
    'Domains',
    'WordPress',
    'Email',
    'Security',
];

interface Article {
    id: string;
    title: string;
    category: string;
    content: string;
    createdAt: number;
    updatedAt: number;
}

interface DomainEntry {
    extension: string;
    priceUSD: string;
    pricePKR: string | number;
    renewalUSD?: string;
    renewalPKR?: string | number;
}

interface CycleEntry {
    totalUSD?: string;
    totalPKR?: string | number;
    perMonthUSD?: string;
    perMonthPKR?: string | number;
}

interface PlanEntry {
    name: string;
    billing: {
        monthly?: CycleEntry;
        quarterly?: CycleEntry;
        semiAnnually?: CycleEntry;
        annually?: CycleEntry;
    };
    features?: string;
}

interface Snapshot {
    syncedAt: number;
    shared: PlanEntry[];
    wordpress: PlanEntry[];
    vps: PlanEntry[];
    cloud: PlanEntry[];
    reseller: PlanEntry[];
    domains: DomainEntry[];
}

function timeAgo(ts: number) {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
}

const emptyForm = { title: '', category: 'General', content: '' };

export default function KnowledgeBaseManager() {
    const [tab, setTab] = useState<'articles' | 'snapshot'>('articles');

    const [articles, setArticles] = useState<Article[]>([]);
    const [loading, setLoading] = useState(true);
    const [filterCat, setFilterCat] = useState('All');

    const [form, setForm] = useState(emptyForm);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [showForm, setShowForm] = useState(false);
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState('');

    const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
    const [snapshotLoading, setSnapshotLoading] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [syncMsg, setSyncMsg] = useState('');

    useEffect(() => {
        fetchArticles();
    }, []);

    useEffect(() => {
        if (tab === 'snapshot' && !snapshot) {
            fetchSnapshot();
        }
    }, [tab]);

    async function fetchArticles() {
        setLoading(true);
        try {
            const res = await fetch('/api/admin/kb/articles', { headers: apiHeaders });
            const data = await res.json();
            if (data.success) setArticles(data.articles || []);
        } catch {}
        setLoading(false);
    }

    async function fetchSnapshot() {
        setSnapshotLoading(true);
        try {
            const res = await fetch('/api/admin/kb/snapshot', { headers: apiHeaders });
            const data = await res.json();
            if (data.success) setSnapshot(data.snapshot);
        } catch {}
        setSnapshotLoading(false);
    }

    async function handleSave() {
        if (!form.title.trim()) { setFormError('Title is required.'); return; }
        if (!form.content.trim()) { setFormError('Content is required.'); return; }
        setFormError('');
        setSaving(true);
        try {
            const url = editingId
                ? `/api/admin/kb/articles/${editingId}`
                : '/api/admin/kb/articles';
            const method = editingId ? 'PUT' : 'POST';
            const res = await fetch(url, { method, headers: apiHeaders, body: JSON.stringify(form) });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Failed to save.');
            await fetchArticles();
            setShowForm(false);
            setEditingId(null);
            setForm(emptyForm);
        } catch (err: any) {
            setFormError(err.message);
        }
        setSaving(false);
    }

    async function handleDelete(id: string) {
        if (!confirm('Delete this article? This cannot be undone.')) return;
        try {
            await fetch(`/api/admin/kb/articles/${id}`, { method: 'DELETE', headers: apiHeaders });
            setArticles(prev => prev.filter(a => a.id !== id));
        } catch {}
    }

    function handleEdit(article: Article) {
        setForm({ title: article.title, category: article.category, content: article.content });
        setEditingId(article.id);
        setShowForm(true);
        setFormError('');
    }

    function handleAdd() {
        setForm(emptyForm);
        setEditingId(null);
        setShowForm(true);
        setFormError('');
    }

    async function handleSync() {
        setSyncing(true);
        setSyncMsg('');
        try {
            const res = await fetch('/api/admin/kb/sync', { method: 'POST', headers: apiHeaders });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Sync failed.');
            setSnapshot(data.snapshot);
            if (data.emptyCategoriesWarning && data.emptyCategoriesWarning.length > 0) {
                setSyncMsg(`Synced — note: no plans found for: ${data.emptyCategoriesWarning.join(', ')}`);
            } else {
                setSyncMsg('Pricing synced successfully!');
            }
        } catch (err: any) {
            setSyncMsg('Error: ' + err.message);
        }
        setSyncing(false);
        setTimeout(() => setSyncMsg(''), 6000);
    }

    const filtered = filterCat === 'All'
        ? articles
        : articles.filter(a => a.category === filterCat);

    const usedCategories = Array.from(new Set(articles.map(a => a.category)));

    function fmtUSD(v?: string) { return v ? `$${v}` : '—'; }
    function fmtPKR(v?: string | number) { return v ? `₨${Number(v).toLocaleString()}` : '—'; }

    function CycleCell({ cycle }: { cycle?: CycleEntry }) {
        if (!cycle || (!cycle.totalUSD && !cycle.perMonthUSD)) return <span className="text-gray-300">—</span>;
        return (
            <div className="leading-snug">
                {cycle.totalUSD && <div className="font-medium">{fmtUSD(cycle.totalUSD)} <span className="text-gray-400 text-xs">total</span></div>}
                {cycle.totalPKR && <div className="text-gray-500 text-xs">{fmtPKR(cycle.totalPKR)} total</div>}
                {cycle.perMonthUSD && <div className="text-gray-500 text-xs">{fmtUSD(cycle.perMonthUSD)}/mo · {fmtPKR(cycle.perMonthPKR)}/mo</div>}
            </div>
        );
    }

    function PlanTable({ plans, label }: { plans: PlanEntry[]; label: string }) {
        if (!plans || plans.length === 0) return (
            <div className="text-gray-400 text-sm py-2">No {label} plans synced.</div>
        );
        return (
            <div className="mb-6">
                <h4 className="font-bold text-gray-700 mb-2">{label}</h4>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm border border-gray-200 rounded-xl overflow-hidden">
                        <thead className="bg-gray-50">
                            <tr>
                                <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Plan</th>
                                <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Monthly</th>
                                <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Quarterly (3 mo)</th>
                                <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Semi-Annual (6 mo)</th>
                                <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Annual (12 mo)</th>
                            </tr>
                        </thead>
                        <tbody>
                            {plans.map((p, i) => (
                                <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                                    <td className="px-3 py-2 font-medium text-gray-800 whitespace-nowrap">{p.name}</td>
                                    <td className="px-3 py-2"><CycleCell cycle={p.billing?.monthly} /></td>
                                    <td className="px-3 py-2"><CycleCell cycle={p.billing?.quarterly} /></td>
                                    <td className="px-3 py-2"><CycleCell cycle={p.billing?.semiAnnually} /></td>
                                    <td className="px-3 py-2"><CycleCell cycle={p.billing?.annually} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        );
    }

    return (
        <div className="h-full flex flex-col gap-4">
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 flex-shrink-0">
                <div className="flex items-center justify-between flex-wrap gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-11 h-11 bg-purple-600 rounded-xl flex items-center justify-center shadow">
                            <i className="fas fa-book text-white text-xl"></i>
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-gray-800">AI Knowledge Base</h2>
                            <p className="text-sm text-gray-500">Shared across WhatsApp bot, website chatbot, and client area AI</p>
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <button
                            onClick={() => setTab('articles')}
                            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${tab === 'articles' ? 'bg-purple-600 text-white shadow' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                        >
                            <i className="fas fa-file-alt mr-2"></i>Articles ({articles.length})
                        </button>
                        <button
                            onClick={() => setTab('snapshot')}
                            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${tab === 'snapshot' ? 'bg-purple-600 text-white shadow' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                        >
                            <i className="fas fa-tags mr-2"></i>Website Content
                        </button>
                    </div>
                </div>
            </div>

            {tab === 'articles' && (
                <div className="flex-1 bg-white rounded-xl border border-gray-200 shadow-sm flex flex-col min-h-0 overflow-hidden">
                    <div className="p-4 border-b border-gray-100 flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-gray-600">Filter:</span>
                            {['All', ...CATEGORIES].map(cat => (
                                <button
                                    key={cat}
                                    onClick={() => setFilterCat(cat)}
                                    className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${filterCat === cat ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                                >
                                    {cat}
                                </button>
                            ))}
                        </div>
                        <button
                            onClick={handleAdd}
                            className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-semibold transition-colors shadow"
                        >
                            <i className="fas fa-plus"></i> Add Article
                        </button>
                    </div>

                    {showForm && (
                        <div className="p-4 border-b border-purple-100 bg-purple-50/40">
                            <h3 className="font-bold text-gray-800 mb-3">{editingId ? 'Edit Article' : 'New Article'}</h3>
                            {formError && <div className="mb-3 text-red-600 text-sm bg-red-50 border border-red-200 rounded-lg px-3 py-2">{formError}</div>}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Title</label>
                                    <input
                                        type="text"
                                        value={form.title}
                                        onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                                        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                                        placeholder="e.g. How to reset cPanel password"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Category</label>
                                    <select
                                        value={form.category}
                                        onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                                        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                                    >
                                        {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div className="mb-3">
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Content / Answer</label>
                                <textarea
                                    value={form.content}
                                    onChange={e => setForm(f => ({ ...f, content: e.target.value }))}
                                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400 min-h-[120px]"
                                    placeholder="Write the support answer here. Be clear and step-by-step."
                                    rows={5}
                                />
                            </div>
                            <div className="flex gap-2">
                                <button
                                    onClick={handleSave}
                                    disabled={saving}
                                    className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-semibold transition-colors disabled:opacity-60"
                                >
                                    {saving ? <><i className="fas fa-spinner fa-spin mr-1"></i>Saving...</> : <><i className="fas fa-save mr-1"></i>Save</>}
                                </button>
                                <button
                                    onClick={() => { setShowForm(false); setEditingId(null); setForm(emptyForm); setFormError(''); }}
                                    className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg text-sm font-semibold transition-colors"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="flex-1 overflow-y-auto">
                        {loading ? (
                            <div className="flex items-center justify-center h-32 text-gray-400">
                                <i className="fas fa-spinner fa-spin mr-2"></i> Loading articles...
                            </div>
                        ) : filtered.length === 0 ? (
                            <div className="flex flex-col items-center justify-center h-40 text-gray-400 px-4 text-center">
                                <i className="fas fa-book-open text-4xl mb-3 text-purple-200"></i>
                                <p className="font-medium text-gray-600">No articles yet</p>
                                <p className="text-sm mt-1">Click "Add Article" to create your first knowledge base entry</p>
                            </div>
                        ) : (
                            <div className="divide-y divide-gray-100">
                                {filtered.map(article => (
                                    <div key={article.id} className="p-4 hover:bg-gray-50 transition-colors">
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap mb-1">
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-700">
                                                        {article.category}
                                                    </span>
                                                    <span className="text-xs text-gray-400">Updated {timeAgo(article.updatedAt)}</span>
                                                </div>
                                                <h4 className="font-semibold text-gray-800 text-sm mb-1">{article.title}</h4>
                                                <p className="text-xs text-gray-500 line-clamp-2">{article.content}</p>
                                            </div>
                                            <div className="flex items-center gap-1 flex-shrink-0">
                                                <button
                                                    onClick={() => handleEdit(article)}
                                                    className="w-8 h-8 flex items-center justify-center text-blue-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                                                    title="Edit"
                                                >
                                                    <i className="fas fa-edit text-sm"></i>
                                                </button>
                                                <button
                                                    onClick={() => handleDelete(article.id)}
                                                    className="w-8 h-8 flex items-center justify-center text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                                    title="Delete"
                                                >
                                                    <i className="fas fa-trash text-sm"></i>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {tab === 'snapshot' && (
                <div className="flex-1 bg-white rounded-xl border border-gray-200 shadow-sm flex flex-col min-h-0 overflow-hidden">
                    <div className="p-4 border-b border-gray-100 flex items-center justify-between flex-wrap gap-3">
                        <div>
                            <h3 className="font-bold text-gray-800">Website Pricing Snapshot</h3>
                            {snapshot ? (
                                <p className="text-sm text-gray-500 mt-0.5">
                                    Last synced: <span className="font-medium text-gray-700">{new Date(snapshot.syncedAt).toLocaleString()}</span>
                                    {' '}({timeAgo(snapshot.syncedAt)})
                                </p>
                            ) : (
                                <p className="text-sm text-gray-400 mt-0.5">No snapshot yet — click Sync Now to import current pricing</p>
                            )}
                        </div>
                        <div className="flex items-center gap-3">
                            {syncMsg && (
                                <span className={`text-sm font-medium ${syncMsg.startsWith('Error') ? 'text-red-600' : 'text-green-600'}`}>
                                    {syncMsg}
                                </span>
                            )}
                            <button
                                onClick={handleSync}
                                disabled={syncing}
                                className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-semibold transition-colors shadow disabled:opacity-60"
                            >
                                {syncing ? (
                                    <><i className="fas fa-spinner fa-spin"></i> Syncing...</>
                                ) : (
                                    <><i className="fas fa-sync-alt"></i> Sync Website Content</>
                                )}
                            </button>
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-4">
                        {snapshotLoading ? (
                            <div className="flex items-center justify-center h-32 text-gray-400">
                                <i className="fas fa-spinner fa-spin mr-2"></i> Loading snapshot...
                            </div>
                        ) : !snapshot ? (
                            <div className="flex flex-col items-center justify-center h-40 text-gray-400 text-center">
                                <i className="fas fa-tags text-4xl mb-3 text-purple-200"></i>
                                <p className="font-medium text-gray-600">No pricing snapshot available</p>
                                <p className="text-sm mt-1">Click "Sync Website Content" to import current pricing from your website</p>
                            </div>
                        ) : (
                            <div>
                                <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-xl flex items-center gap-2 text-sm text-green-700">
                                    <i className="fas fa-check-circle text-green-500"></i>
                                    Pricing snapshot is active — all AI bots will use this data for pricing questions
                                </div>

                                <PlanTable plans={snapshot.shared} label="Shared Hosting" />
                                <PlanTable plans={snapshot.wordpress} label="WordPress Hosting" />
                                <PlanTable plans={snapshot.vps} label="VPS Hosting" />
                                <PlanTable plans={snapshot.cloud} label="Cloud Hosting" />
                                <PlanTable plans={snapshot.reseller} label="Reseller Hosting" />

                                {snapshot.domains && snapshot.domains.length > 0 && (
                                    <div className="mb-6">
                                        <h4 className="font-bold text-gray-700 mb-2">Domain TLD Pricing</h4>
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm border border-gray-200 rounded-xl overflow-hidden">
                                                <thead className="bg-gray-50">
                                                    <tr>
                                                        <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Extension</th>
                                                        <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Register (USD)</th>
                                                        <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Register (PKR)</th>
                                                        <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Renewal (USD)</th>
                                                        <th className="text-left px-3 py-2 font-semibold text-gray-600 whitespace-nowrap">Renewal (PKR)</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {snapshot.domains.map((d, i) => (
                                                        <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                                                            <td className="px-3 py-2 font-mono font-bold text-purple-700">{d.extension}</td>
                                                            <td className="px-3 py-2">{d.priceUSD ? `$${d.priceUSD}/yr` : '—'}</td>
                                                            <td className="px-3 py-2">{d.pricePKR ? `₨${Number(d.pricePKR).toLocaleString()}/yr` : '—'}</td>
                                                            <td className="px-3 py-2">{d.renewalUSD ? `$${d.renewalUSD}/yr` : '—'}</td>
                                                            <td className="px-3 py-2">{d.renewalPKR ? `₨${Number(d.renewalPKR).toLocaleString()}/yr` : '—'}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

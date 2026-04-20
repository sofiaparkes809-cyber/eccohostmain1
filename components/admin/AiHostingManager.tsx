import React, { useState, useEffect, useCallback } from 'react';

const API = '/api/ai-hosting/admin';
const ADMIN_SECRET = (import.meta as any).env?.VITE_ADMIN_SECRET || '';

async function apiFetch(path: string, method = 'GET', body?: any) {
    const res = await fetch(`${API}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            'x-admin-secret': ADMIN_SECRET,
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    return res.json();
}

type Tab = 'overview' | 'sites' | 'plans' | 'servers';

const APP_META: Record<string, { label: string; icon: string; color: string }> = {
    n8n:        { label: 'n8n',        icon: 'fas fa-project-diagram', color: 'text-orange-500' },
    openwebui:  { label: 'Open WebUI', icon: 'fas fa-robot',            color: 'text-purple-500' },
};

function StatusBadge({ status }: { status: string }) {
    const map: Record<string, string> = {
        active:           'bg-green-100 text-green-700',
        provisioning:     'bg-blue-100 text-blue-700',
        pending:          'bg-yellow-100 text-yellow-700',
        suspended:        'bg-red-100 text-red-700',
        'provision-failed': 'bg-red-100 text-red-700',
        installing:       'bg-blue-100 text-blue-600',
        running:          'bg-green-100 text-green-700',
        error:            'bg-red-100 text-red-700',
    };
    return (
        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${map[status] || 'bg-gray-100 text-gray-600'}`}>
            {status === 'provisioning' && <i className="fas fa-spinner fa-spin mr-1 text-[10px]" />}
            {status}
        </span>
    );
}

// ── Overview ──────────────────────────────────────────────────────────────────
function OverviewTab({ sites, servers, plans }: { sites: any[]; servers: any[]; plans: any[] }) {
    const active = sites.filter(s => s.status === 'active').length;
    const provisioning = sites.filter(s => s.status === 'provisioning').length;
    const suspended = sites.filter(s => s.status === 'suspended').length;
    const failed = sites.filter(s => s.status === 'provision-failed').length;

    const stats = [
        { label: 'Total Sites',    value: sites.length,   icon: 'fa-server',          color: 'bg-blue-50 text-blue-600' },
        { label: 'Active',         value: active,         icon: 'fa-check-circle',    color: 'bg-green-50 text-green-600' },
        { label: 'Provisioning',   value: provisioning,   icon: 'fa-spinner',         color: 'bg-indigo-50 text-indigo-600' },
        { label: 'Suspended',      value: suspended,      icon: 'fa-pause-circle',    color: 'bg-red-50 text-red-500' },
        { label: 'Failed',         value: failed,         icon: 'fa-exclamation-circle', color: 'bg-orange-50 text-orange-600' },
        { label: 'AI Servers',     value: servers.length, icon: 'fa-network-wired',   color: 'bg-purple-50 text-purple-600' },
        { label: 'Plans',          value: plans.length,   icon: 'fa-tags',            color: 'bg-yellow-50 text-yellow-600' },
    ];

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {stats.map(s => (
                    <div key={s.label} className={`rounded-2xl p-4 ${s.color.split(' ')[0]} border border-opacity-20`}>
                        <i className={`fas ${s.icon} text-xl mb-2 ${s.color.split(' ')[1]}`} />
                        <p className="text-2xl font-bold text-gray-800">{s.value}</p>
                        <p className="text-xs text-gray-500 mt-0.5">{s.label}</p>
                    </div>
                ))}
            </div>

            {/* Server status */}
            <div className="bg-white rounded-2xl border border-gray-100 p-5">
                <h3 className="font-bold text-gray-800 mb-4 flex items-center gap-2">
                    <i className="fas fa-network-wired text-purple-500" /> AI Servers
                </h3>
                {servers.length === 0 ? (
                    <p className="text-sm text-gray-400">No AI servers configured yet. Go to the Servers tab to add one.</p>
                ) : (
                    <div className="space-y-2">
                        {servers.map(srv => (
                            <div key={srv.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                                <div className="flex items-center gap-3">
                                    <div className={`w-2 h-2 rounded-full ${srv.agentStatus === 'online' ? 'bg-green-500' : 'bg-gray-300'}`} />
                                    <div>
                                        <p className="font-semibold text-sm text-gray-800">{srv.name}</p>
                                        <p className="text-xs text-gray-400 font-mono">{srv.ip} · Agent ID: {srv.serverId}</p>
                                    </div>
                                </div>
                                <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${srv.agentStatus === 'online' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                                    {srv.agentStatus || 'unknown'}
                                </span>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Recent sites */}
            {sites.length > 0 && (
                <div className="bg-white rounded-2xl border border-gray-100 p-5">
                    <h3 className="font-bold text-gray-800 mb-4">Recent Sites</h3>
                    <div className="space-y-2">
                        {[...sites].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5).map(site => (
                            <div key={site.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                                <div>
                                    <p className="font-semibold text-sm text-gray-800">{site.domain}</p>
                                    <p className="text-xs text-gray-400">{site.clientName || site.clientEmail || site.clientId}</p>
                                </div>
                                <StatusBadge status={site.status} />
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

// ── Sites Tab ─────────────────────────────────────────────────────────────────
function SitesTab({ sites, servers, plans, onRefresh }: { sites: any[]; servers: any[]; plans: any[]; onRefresh: () => void }) {
    const [showCreate, setShowCreate] = useState(false);
    const [form, setForm] = useState({ clientId: '', clientName: '', clientEmail: '', domain: '', planId: '', serverId: '', appsToInstall: [] as string[] });
    const [creating, setCreating] = useState(false);
    const [createErr, setCreateErr] = useState('');
    const [provisioning, setProvisioning] = useState<Record<string, boolean>>({});
    const [actionMsg, setActionMsg] = useState<Record<string, string>>({});

    const toggleApp = (app: string) => {
        setForm(f => ({
            ...f,
            appsToInstall: f.appsToInstall.includes(app) ? f.appsToInstall.filter(a => a !== app) : [...f.appsToInstall, app],
        }));
    };

    const createSite = async () => {
        if (!form.clientId || !form.domain || !form.planId || !form.serverId || !form.appsToInstall.length) {
            setCreateErr('All fields required and at least one app must be selected.');
            return;
        }
        setCreating(true); setCreateErr('');
        const r = await apiFetch('/sites', 'POST', form);
        setCreating(false);
        if (r.success) { setShowCreate(false); setForm({ clientId: '', clientName: '', clientEmail: '', domain: '', planId: '', serverId: '', appsToInstall: [] }); onRefresh(); }
        else setCreateErr(r.error || 'Failed to create site');
    };

    const provision = async (site: any) => {
        setProvisioning(p => ({ ...p, [site.id]: true }));
        setActionMsg(m => ({ ...m, [site.id]: 'Provisioning...' }));
        const r = await apiFetch(`/sites/${site.id}/provision`, 'POST', { apps: site.appsToInstall || Object.keys(site.apps || {}) });
        setProvisioning(p => ({ ...p, [site.id]: false }));
        setActionMsg(m => ({ ...m, [site.id]: r.success ? 'Provisioning started!' : r.error || 'Failed' }));
        onRefresh();
        setTimeout(() => setActionMsg(m => ({ ...m, [site.id]: '' })), 4000);
    };

    const suspend = async (site: any) => {
        await apiFetch(`/sites/${site.id}/suspend`, 'POST');
        onRefresh();
    };

    const unsuspend = async (site: any) => {
        await apiFetch(`/sites/${site.id}/unsuspend`, 'POST');
        onRefresh();
    };

    const deleteSite = async (site: any) => {
        if (!confirm(`Delete AI site for ${site.domain}? This cannot be undone.`)) return;
        await apiFetch(`/sites/${site.id}`, 'DELETE');
        onRefresh();
    };

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <h3 className="font-bold text-gray-800">AI Sites ({sites.length})</h3>
                <button onClick={() => setShowCreate(true)} className="px-4 py-2 bg-purple-600 text-white rounded-xl text-sm font-bold hover:bg-purple-700 flex items-center gap-2">
                    <i className="fas fa-plus" /> New Site
                </button>
            </div>

            {showCreate && (
                <div className="bg-purple-50 border border-purple-200 rounded-2xl p-5 space-y-4">
                    <h4 className="font-bold text-purple-800">Create AI Site</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Client ID</label>
                            <input value={form.clientId} onChange={e => setForm(f => ({ ...f, clientId: e.target.value }))} placeholder="client Firebase key" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Client Name</label>
                            <input value={form.clientName} onChange={e => setForm(f => ({ ...f, clientName: e.target.value }))} placeholder="Display name" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Client Email</label>
                            <input value={form.clientEmail} onChange={e => setForm(f => ({ ...f, clientEmail: e.target.value }))} placeholder="client@email.com" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Domain</label>
                            <input value={form.domain} onChange={e => setForm(f => ({ ...f, domain: e.target.value.toLowerCase() }))} placeholder="n8n.clientdomain.com" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Plan</label>
                            <select value={form.planId} onChange={e => setForm(f => ({ ...f, planId: e.target.value }))} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm">
                                <option value="">-- Select plan --</option>
                                {plans.map(p => <option key={p.id} value={p.id}>{p.name} ({p.ramGB}GB RAM)</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">AI Server</label>
                            <select value={form.serverId} onChange={e => setForm(f => ({ ...f, serverId: e.target.value }))} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm">
                                <option value="">-- Select server --</option>
                                {servers.map(s => <option key={s.id} value={s.serverId}>{s.name} ({s.ip})</option>)}
                            </select>
                        </div>
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-2">Apps to Install</label>
                        <div className="flex gap-3">
                            {Object.entries(APP_META).map(([key, meta]) => (
                                <button
                                    key={key}
                                    onClick={() => toggleApp(key)}
                                    className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-semibold border transition-colors ${form.appsToInstall.includes(key) ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-600 border-gray-200 hover:border-purple-300'}`}
                                >
                                    <i className={meta.icon} /> {meta.label}
                                </button>
                            ))}
                        </div>
                    </div>
                    {createErr && <p className="text-sm text-red-600 bg-red-50 p-2 rounded-lg">{createErr}</p>}
                    <div className="flex gap-2">
                        <button onClick={createSite} disabled={creating} className="px-4 py-2 bg-purple-600 text-white rounded-xl text-sm font-bold hover:bg-purple-700 disabled:opacity-60">
                            {creating ? <><i className="fas fa-spinner fa-spin mr-2" />Creating...</> : 'Create Site'}
                        </button>
                        <button onClick={() => setShowCreate(false)} className="px-4 py-2 bg-gray-100 text-gray-600 rounded-xl text-sm font-bold hover:bg-gray-200">Cancel</button>
                    </div>
                </div>
            )}

            {sites.length === 0 ? (
                <div className="text-center py-16 bg-white rounded-2xl border border-dashed border-gray-200">
                    <i className="fas fa-robot text-4xl text-gray-200 mb-3" />
                    <p className="text-gray-400 text-sm">No AI sites yet. Create one above.</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {sites.map(site => (
                        <div key={site.id} className="bg-white rounded-2xl border border-gray-100 p-5">
                            <div className="flex items-start justify-between mb-3">
                                <div>
                                    <div className="flex items-center gap-2 mb-1">
                                        <h4 className="font-bold text-gray-800">{site.domain}</h4>
                                        <StatusBadge status={site.status} />
                                    </div>
                                    <p className="text-xs text-gray-400">{site.clientName || site.clientEmail || site.clientId} · Server: {site.serverId}</p>
                                    {site.provisionError && <p className="text-xs text-red-500 mt-1"><i className="fas fa-exclamation-circle mr-1" />{site.provisionError}</p>}
                                </div>
                                <div className="flex gap-2">
                                    {(site.status === 'pending' || site.status === 'provision-failed') && (
                                        <button onClick={() => provision(site)} disabled={provisioning[site.id]} className="px-3 py-1.5 bg-purple-600 text-white rounded-lg text-xs font-bold hover:bg-purple-700 disabled:opacity-60">
                                            {provisioning[site.id] ? <i className="fas fa-spinner fa-spin" /> : <><i className="fas fa-play mr-1" />Provision</>}
                                        </button>
                                    )}
                                    {site.status === 'active' && (
                                        <button onClick={() => suspend(site)} className="px-3 py-1.5 bg-orange-50 text-orange-600 rounded-lg text-xs font-bold hover:bg-orange-100">
                                            <i className="fas fa-pause mr-1" />Suspend
                                        </button>
                                    )}
                                    {site.status === 'suspended' && (
                                        <button onClick={() => unsuspend(site)} className="px-3 py-1.5 bg-green-50 text-green-600 rounded-lg text-xs font-bold hover:bg-green-100">
                                            <i className="fas fa-play mr-1" />Unsuspend
                                        </button>
                                    )}
                                    <button onClick={() => deleteSite(site)} className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs font-bold hover:bg-red-100">
                                        <i className="fas fa-trash" />
                                    </button>
                                </div>
                            </div>

                            {actionMsg[site.id] && (
                                <p className="text-xs text-blue-600 bg-blue-50 rounded-lg px-3 py-1.5 mb-3">{actionMsg[site.id]}</p>
                            )}

                            {/* Apps */}
                            <div className="flex flex-wrap gap-2">
                                {(site.appsToInstall || []).map((appName: string) => {
                                    const app = site.apps?.[appName];
                                    const meta = APP_META[appName];
                                    if (!meta) return null;
                                    return (
                                        <div key={appName} className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-1.5 text-xs">
                                            <i className={`${meta.icon} ${meta.color}`} />
                                            <span className="font-semibold text-gray-700">{meta.label}</span>
                                            {app ? (
                                                <>
                                                    <StatusBadge status={app.status || 'unknown'} />
                                                    {app.url && <a href={app.url} target="_blank" rel="noreferrer" className="text-blue-500 hover:underline font-mono text-[10px]">{app.url}</a>}
                                                </>
                                            ) : (
                                                <span className="text-gray-400 italic">not installed</span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ── Plans Tab ─────────────────────────────────────────────────────────────────
function PlansTab({ plans, onRefresh }: { plans: any[]; onRefresh: () => void }) {
    const blank = { name: '', ramGB: '', cpu: '', diskGB: '', price: '', maxSites: '1', allowedApps: ['n8n', 'openwebui'] };
    const [form, setForm] = useState<any>(blank);
    const [editing, setEditing] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState('');

    const toggleAllowedApp = (app: string) => {
        setForm((f: any) => ({
            ...f,
            allowedApps: f.allowedApps.includes(app) ? f.allowedApps.filter((a: string) => a !== app) : [...f.allowedApps, app],
        }));
    };

    const save = async () => {
        setSaving(true); setErr('');
        const payload = { ...form, id: editing || undefined };
        const r = await apiFetch('/plans', 'POST', payload);
        setSaving(false);
        if (r.success) { setForm(blank); setEditing(null); onRefresh(); }
        else setErr(r.error || 'Failed');
    };

    const del = async (id: string) => {
        if (!confirm('Delete this plan?')) return;
        await apiFetch(`/plans/${id}`, 'DELETE');
        onRefresh();
    };

    const startEdit = (plan: any) => {
        setForm({ ...plan, ramGB: String(plan.ramGB), cpu: String(plan.cpu), diskGB: String(plan.diskGB), price: String(plan.price), maxSites: String(plan.maxSites) });
        setEditing(plan.id);
    };

    return (
        <div className="space-y-4">
            <div className="bg-purple-50 border border-purple-200 rounded-2xl p-5 space-y-4">
                <h4 className="font-bold text-purple-800">{editing ? 'Edit Plan' : 'New Plan'}</h4>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {[
                        { key: 'name', label: 'Plan Name', placeholder: 'Starter' },
                        { key: 'ramGB', label: 'RAM (GB)', placeholder: '2' },
                        { key: 'cpu', label: 'CPU Cores', placeholder: '1' },
                        { key: 'diskGB', label: 'Disk (GB)', placeholder: '20' },
                        { key: 'price', label: 'Price ($/mo)', placeholder: '10' },
                        { key: 'maxSites', label: 'Max Sites', placeholder: '1' },
                    ].map(f => (
                        <div key={f.key}>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">{f.label}</label>
                            <input value={form[f.key]} onChange={e => setForm((p: any) => ({ ...p, [f.key]: e.target.value }))} placeholder={f.placeholder} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                        </div>
                    ))}
                </div>
                <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-2">Allowed Apps</label>
                    <div className="flex gap-3">
                        {Object.entries(APP_META).map(([key, meta]) => (
                            <button key={key} onClick={() => toggleAllowedApp(key)} className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-semibold border transition-colors ${form.allowedApps?.includes(key) ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-600 border-gray-200'}`}>
                                <i className={meta.icon} /> {meta.label}
                            </button>
                        ))}
                    </div>
                </div>
                {err && <p className="text-xs text-red-600">{err}</p>}
                <div className="flex gap-2">
                    <button onClick={save} disabled={saving} className="px-4 py-2 bg-purple-600 text-white rounded-xl text-sm font-bold hover:bg-purple-700 disabled:opacity-60">
                        {saving ? 'Saving...' : editing ? 'Update Plan' : 'Add Plan'}
                    </button>
                    {editing && <button onClick={() => { setEditing(null); setForm(blank); }} className="px-4 py-2 bg-gray-100 text-gray-600 rounded-xl text-sm font-bold">Cancel</button>}
                </div>
            </div>

            {plans.length === 0 ? (
                <p className="text-center text-gray-400 py-8 text-sm">No plans yet.</p>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {plans.map(plan => (
                        <div key={plan.id} className="bg-white rounded-2xl border border-gray-100 p-5">
                            <div className="flex items-start justify-between mb-3">
                                <div>
                                    <h4 className="font-bold text-gray-800">{plan.name}</h4>
                                    <p className="text-2xl font-bold text-purple-600 mt-1">${plan.price}<span className="text-sm font-normal text-gray-400">/mo</span></p>
                                </div>
                                <div className="flex gap-1">
                                    <button onClick={() => startEdit(plan)} className="p-1.5 text-gray-400 hover:text-blue-500"><i className="fas fa-edit text-sm" /></button>
                                    <button onClick={() => del(plan.id)} className="p-1.5 text-gray-400 hover:text-red-500"><i className="fas fa-trash text-sm" /></button>
                                </div>
                            </div>
                            <div className="space-y-1.5 text-xs text-gray-500">
                                <div className="flex items-center gap-2"><i className="fas fa-memory w-4 text-purple-400" /> {plan.ramGB} GB RAM</div>
                                <div className="flex items-center gap-2"><i className="fas fa-microchip w-4 text-blue-400" /> {plan.cpu} CPU Core{plan.cpu > 1 ? 's' : ''}</div>
                                <div className="flex items-center gap-2"><i className="fas fa-hdd w-4 text-green-400" /> {plan.diskGB} GB Disk</div>
                                <div className="flex items-center gap-2"><i className="fas fa-layer-group w-4 text-orange-400" /> Max {plan.maxSites} site{plan.maxSites > 1 ? 's' : ''}</div>
                            </div>
                            <div className="mt-3 flex flex-wrap gap-1.5">
                                {(plan.allowedApps || []).map((app: string) => (
                                    <span key={app} className="text-[10px] bg-purple-50 text-purple-700 px-2 py-0.5 rounded-full font-semibold">
                                        {APP_META[app]?.label || app}
                                    </span>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ── Servers Tab ───────────────────────────────────────────────────────────────
function ServersTab({ servers, onRefresh }: { servers: any[]; onRefresh: () => void }) {
    const blank = { name: '', ip: '', serverId: '', location: '' };
    const [form, setForm] = useState<any>(blank);
    const [editing, setEditing] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState('');

    const save = async () => {
        setSaving(true); setErr('');
        const payload = { ...form, id: editing || undefined };
        const r = await apiFetch('/servers', 'POST', payload);
        setSaving(false);
        if (r.success) { setForm(blank); setEditing(null); onRefresh(); }
        else setErr(r.error || 'Failed');
    };

    const del = async (id: string) => {
        if (!confirm('Remove this server?')) return;
        await apiFetch(`/servers/${id}`, 'DELETE');
        onRefresh();
    };

    return (
        <div className="space-y-4">
            <div className="bg-purple-50 border border-purple-200 rounded-2xl p-5 space-y-4">
                <h4 className="font-bold text-purple-800">{editing ? 'Edit Server' : 'Add AI Server'}</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {[
                        { key: 'name', label: 'Server Name', placeholder: 'AI Server 1' },
                        { key: 'ip', label: 'Server IP', placeholder: '123.456.789.0' },
                        { key: 'serverId', label: 'Agent Server ID', placeholder: 'ai_srv_1 (matches SERVER_ID in agent .env)' },
                        { key: 'location', label: 'Location (optional)', placeholder: 'Singapore' },
                    ].map(f => (
                        <div key={f.key}>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">{f.label}</label>
                            <input value={form[f.key]} onChange={e => setForm((p: any) => ({ ...p, [f.key]: e.target.value }))} placeholder={f.placeholder} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                        </div>
                    ))}
                </div>
                {err && <p className="text-xs text-red-600">{err}</p>}
                <div className="flex gap-2">
                    <button onClick={save} disabled={saving} className="px-4 py-2 bg-purple-600 text-white rounded-xl text-sm font-bold hover:bg-purple-700 disabled:opacity-60">
                        {saving ? 'Saving...' : editing ? 'Update Server' : 'Add Server'}
                    </button>
                    {editing && <button onClick={() => { setEditing(null); setForm(blank); }} className="px-4 py-2 bg-gray-100 text-gray-600 rounded-xl text-sm font-bold">Cancel</button>}
                </div>
                <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-xs text-blue-700">
                    <p className="font-semibold mb-1"><i className="fas fa-info-circle mr-1" />Setup Instructions</p>
                    <p>1. Install the EccoHost agent on your Ubuntu 22.04 VPS</p>
                    <p>2. Set <code className="bg-blue-100 px-1 rounded">SERVER_ID=ai_srv_1</code> in the agent <code>.env</code> file</p>
                    <p>3. The Agent Server ID here must exactly match <code>SERVER_ID</code> in the agent</p>
                    <p>4. Ensure Docker + Nginx + Certbot are installed on the server</p>
                </div>
            </div>

            {servers.length === 0 ? (
                <p className="text-center text-gray-400 py-8 text-sm">No AI servers yet. Add one above.</p>
            ) : (
                <div className="space-y-3">
                    {servers.map(srv => (
                        <div key={srv.id} className="bg-white rounded-2xl border border-gray-100 p-5">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className={`w-3 h-3 rounded-full ${srv.agentStatus === 'online' ? 'bg-green-500' : 'bg-gray-300'}`} />
                                    <div>
                                        <p className="font-bold text-gray-800">{srv.name}</p>
                                        <div className="flex gap-4 text-xs text-gray-400 mt-0.5">
                                            <span><i className="fas fa-server mr-1" />{srv.ip}</span>
                                            <span><i className="fas fa-id-badge mr-1" />ID: {srv.serverId}</span>
                                            {srv.location && <span><i className="fas fa-map-marker-alt mr-1" />{srv.location}</span>}
                                        </div>
                                        {srv.lastSeen && <p className="text-[10px] text-gray-300 mt-0.5">Last seen: {new Date(srv.lastSeen).toLocaleString()}</p>}
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${srv.agentStatus === 'online' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                                        {srv.agentStatus || 'unknown'}
                                    </span>
                                    <button onClick={() => { setForm({ name: srv.name, ip: srv.ip, serverId: srv.serverId, location: srv.location || '' }); setEditing(srv.id); }} className="p-1.5 text-gray-400 hover:text-blue-500"><i className="fas fa-edit text-sm" /></button>
                                    <button onClick={() => del(srv.id)} className="p-1.5 text-gray-400 hover:text-red-500"><i className="fas fa-trash text-sm" /></button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ── Main Component ────────────────────────────────────────────────────────────
const AiHostingManager: React.FC = () => {
    const [activeTab, setActiveTab] = useState<Tab>('overview');
    const [sites, setSites] = useState<any[]>([]);
    const [plans, setPlans] = useState<any[]>([]);
    const [servers, setServers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async () => {
        setLoading(true);
        const [sitesR, plansR, serversR] = await Promise.all([
            apiFetch('/sites'),
            apiFetch('/plans'),
            apiFetch('/servers'),
        ]);
        if (sitesR.success) setSites(sitesR.sites || []);
        if (plansR.success) setPlans(plansR.plans || []);
        if (serversR.success) setServers(serversR.servers || []);
        setLoading(false);
    }, []);

    useEffect(() => { load(); }, [load]);

    // Auto-refresh while any site is provisioning
    useEffect(() => {
        const hasProvisioning = sites.some(s => s.status === 'provisioning');
        if (!hasProvisioning) return;
        const t = setInterval(load, 5000);
        return () => clearInterval(t);
    }, [sites, load]);

    const TABS: { id: Tab; label: string; icon: string }[] = [
        { id: 'overview', label: 'Overview', icon: 'fa-th-large' },
        { id: 'sites',    label: `Sites (${sites.length})`, icon: 'fa-robot' },
        { id: 'plans',    label: 'Plans',   icon: 'fa-tags' },
        { id: 'servers',  label: 'Servers', icon: 'fa-network-wired' },
    ];

    return (
        <div className="p-6 space-y-6">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-purple-100 rounded-2xl flex items-center justify-center">
                        <i className="fas fa-robot text-purple-600 text-lg" />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-gray-900">AI Apps Hosting</h2>
                        <p className="text-sm text-gray-400">n8n · Open WebUI — Docker-based self-hosted AI tools</p>
                    </div>
                </div>
                <button onClick={load} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-xl" title="Refresh">
                    <i className={`fas fa-sync-alt ${loading ? 'fa-spin' : ''}`} />
                </button>
            </div>

            <div className="flex gap-1 bg-gray-100 p-1 rounded-2xl w-fit">
                {TABS.map(t => (
                    <button
                        key={t.id}
                        onClick={() => setActiveTab(t.id)}
                        className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 ${activeTab === t.id ? 'bg-white text-purple-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                        <i className={`fas ${t.icon} text-xs`} /> {t.label}
                    </button>
                ))}
            </div>

            {loading && activeTab === 'overview' ? (
                <div className="text-center py-16 text-gray-400"><i className="fas fa-spinner fa-spin text-2xl" /></div>
            ) : (
                <>
                    {activeTab === 'overview' && <OverviewTab sites={sites} servers={servers} plans={plans} />}
                    {activeTab === 'sites'    && <SitesTab sites={sites} servers={servers} plans={plans} onRefresh={load} />}
                    {activeTab === 'plans'    && <PlansTab plans={plans} onRefresh={load} />}
                    {activeTab === 'servers'  && <ServersTab servers={servers} onRefresh={load} />}
                </>
            )}
        </div>
    );
};

export default AiHostingManager;

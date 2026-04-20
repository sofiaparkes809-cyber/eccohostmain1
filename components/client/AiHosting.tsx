import React, { useState, useEffect, useCallback } from 'react';
import { auth } from '../../firebaseConfig';

const API = '/api/ai-hosting/client';

async function authFetch(path: string, method = 'GET', body?: any) {
    const user = auth.currentUser;
    if (!user) throw new Error('Not authenticated');
    const token = await user.getIdToken();
    const res = await fetch(`${API}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: body ? JSON.stringify(body) : undefined,
    });
    return res.json();
}

const APP_META: Record<string, { label: string; icon: string; color: string; bgColor: string; desc: string }> = {
    n8n: {
        label: 'n8n',
        icon: 'fas fa-project-diagram',
        color: 'text-orange-500',
        bgColor: 'bg-orange-50',
        desc: 'Workflow automation — connect apps, automate tasks, build AI agents',
    },
    openwebui: {
        label: 'Open WebUI',
        icon: 'fas fa-robot',
        color: 'text-purple-500',
        bgColor: 'bg-purple-50',
        desc: 'Self-hosted ChatGPT-like interface — run Ollama, GPT-4, and more',
    },
};

function StatusBadge({ status }: { status: string }) {
    const map: Record<string, string> = {
        active:             'bg-green-100 text-green-700',
        provisioning:       'bg-blue-100 text-blue-600',
        pending:            'bg-yellow-100 text-yellow-700',
        suspended:          'bg-red-100 text-red-600',
        'provision-failed': 'bg-red-100 text-red-600',
        installing:         'bg-blue-100 text-blue-600',
        running:            'bg-green-100 text-green-700',
        error:              'bg-red-100 text-red-500',
    };
    const labels: Record<string, string> = {
        'provision-failed': 'Failed',
    };
    return (
        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${map[status] || 'bg-gray-100 text-gray-500'}`}>
            {['provisioning', 'installing'].includes(status) && <i className="fas fa-spinner fa-spin mr-1 text-[10px]" />}
            {labels[status] || status}
        </span>
    );
}

// ── DNS reminder (reused pattern from WP hosting) ────────────────────────────
function AiDnsBanner({ site }: { site: any }) {
    const lsKey = `ai-dns-dismissed-${site.id}`;
    const [dismissed, setDismissed] = useState(() => {
        try { return localStorage.getItem(lsKey) === '1'; } catch { return false; }
    });
    if (dismissed || !site.serverIp) return null;
    return (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
            <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-3">
                    <i className="fas fa-network-wired text-blue-500 mt-0.5 flex-shrink-0" />
                    <div>
                        <p className="font-semibold text-blue-800 text-sm">DNS Setup Required</p>
                        <p className="text-xs text-blue-600 mt-1">
                            Point <strong>{site.domain}</strong> to your server to make your AI apps accessible.
                            Add an <strong>A record</strong> at your domain registrar:
                        </p>
                        <div className="mt-2 bg-white border border-blue-100 rounded-xl overflow-hidden">
                            <table className="w-full text-xs">
                                <thead><tr className="bg-blue-50"><th className="text-left px-3 py-1.5 text-blue-600 font-semibold w-12">Type</th><th className="text-left px-3 py-1.5 text-blue-600 font-semibold">Name</th><th className="text-left px-3 py-1.5 text-blue-600 font-semibold">Value</th></tr></thead>
                                <tbody>
                                    <tr><td className="px-3 py-1.5"><span className="bg-green-100 text-green-700 px-1.5 rounded font-bold">A</span></td><td className="px-3 py-1.5 font-mono">{site.domain.split('.')[0]}</td><td className="px-3 py-1.5 font-mono">{site.serverIp}</td></tr>
                                </tbody>
                            </table>
                        </div>
                        <p className="text-[10px] text-blue-400 mt-2"><i className="fas fa-info-circle mr-1" />Set TTL to 300 (5 minutes). Changes propagate within minutes to 48 hours.</p>
                    </div>
                </div>
                <button onClick={() => { try { localStorage.setItem(lsKey, '1'); } catch {} setDismissed(true); }} className="text-blue-300 hover:text-blue-500 flex-shrink-0"><i className="fas fa-times" /></button>
            </div>
        </div>
    );
}

// ── Site Detail View ──────────────────────────────────────────────────────────
function SiteDetail({ site: initialSite, onBack }: { site: any; onBack: () => void }) {
    const [site, setSite] = useState(initialSite);
    const [activeTab, setActiveTab] = useState<'overview' | 'apps' | 'resources'>('overview');
    const [resources, setResources] = useState<Record<string, any>>({});
    const [loadingRes, setLoadingRes] = useState(false);
    const [restarting, setRestarting] = useState<Record<string, boolean>>({});
    const [restartMsg, setRestartMsg] = useState<Record<string, string>>({});

    // Poll site status while provisioning
    useEffect(() => {
        if (!['provisioning', 'pending'].includes(site.status) &&
            !Object.values(site.apps || {}).some((a: any) => a.status === 'installing')) return;
        const t = setInterval(async () => {
            const r = await authFetch(`/sites/${site.id}`);
            if (r.success) setSite(r.site);
        }, 5000);
        return () => clearInterval(t);
    }, [site.status, site.apps]);

    const loadResources = async () => {
        setLoadingRes(true);
        const r = await authFetch(`/sites/${site.id}/resources`);
        if (r.success) setResources(r.resources || {});
        setLoadingRes(false);
    };

    useEffect(() => {
        if (activeTab === 'resources') loadResources();
    }, [activeTab]);

    const restart = async (appName: string) => {
        setRestarting(p => ({ ...p, [appName]: true }));
        const r = await authFetch(`/sites/${site.id}/restart-app`, 'POST', { appName });
        setRestarting(p => ({ ...p, [appName]: false }));
        setRestartMsg(m => ({ ...m, [appName]: r.success ? 'Restarted!' : r.error || 'Failed' }));
        setTimeout(() => setRestartMsg(m => ({ ...m, [appName]: '' })), 3000);
    };

    const TABS = [
        { id: 'overview' as const, label: 'Overview', icon: 'fa-home' },
        { id: 'apps' as const, label: 'Apps', icon: 'fa-robot' },
        { id: 'resources' as const, label: 'Resources', icon: 'fa-chart-bar' },
    ];

    const installedApps = Object.keys(site.apps || {});

    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="flex items-center gap-3">
                <button onClick={onBack} className="p-2 hover:bg-gray-100 rounded-xl text-gray-400 hover:text-gray-600">
                    <i className="fas fa-arrow-left" />
                </button>
                <div className="w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center flex-shrink-0">
                    <i className="fas fa-robot text-purple-600" />
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="font-bold text-gray-800 text-lg truncate">{site.domain}</h2>
                        <StatusBadge status={site.status} />
                    </div>
                    <p className="text-xs text-gray-400">{installedApps.length} app{installedApps.length !== 1 ? 's' : ''} installed</p>
                </div>
            </div>

            {/* Tab Bar */}
            <div className="flex gap-1 bg-gray-100 p-1 rounded-2xl w-fit">
                {TABS.map(t => (
                    <button key={t.id} onClick={() => setActiveTab(t.id)}
                        className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 ${activeTab === t.id ? 'bg-white text-purple-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                        <i className={`fas ${t.icon} text-xs`} /> {t.label}
                    </button>
                ))}
            </div>

            {/* Overview Tab */}
            {activeTab === 'overview' && (
                <div className="space-y-4">
                    <AiDnsBanner site={site} />

                    <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
                        <h3 className="font-bold text-gray-800">Site Details</h3>
                        <div className="grid grid-cols-2 gap-4 text-sm">
                            {[
                                { label: 'Domain',     value: site.domain },
                                { label: 'Server IP',  value: site.serverIp || '—' },
                                { label: 'Status',     value: <StatusBadge status={site.status} /> },
                                { label: 'Created',    value: site.createdAt ? new Date(site.createdAt).toLocaleDateString() : '—' },
                                { label: 'Provisioned', value: site.provisionedAt ? new Date(site.provisionedAt).toLocaleDateString() : '—' },
                            ].map(row => (
                                <div key={row.label}>
                                    <p className="text-xs text-gray-400 font-semibold">{row.label}</p>
                                    <div className="text-gray-700 mt-0.5 font-medium">{row.value}</div>
                                </div>
                            ))}
                        </div>
                        {site.provisionError && (
                            <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-600">
                                <i className="fas fa-exclamation-circle mr-2" />{site.provisionError}
                            </div>
                        )}
                    </div>

                    {/* Quick links to installed apps */}
                    {installedApps.length > 0 && (
                        <div className="bg-white rounded-2xl border border-gray-100 p-5">
                            <h3 className="font-bold text-gray-800 mb-3">Quick Access</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {installedApps.map(appName => {
                                    const meta = APP_META[appName];
                                    const app = site.apps[appName];
                                    if (!meta || !app?.url) return null;
                                    return (
                                        <a key={appName} href={app.url} target="_blank" rel="noreferrer"
                                            className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl hover:bg-purple-50 hover:border-purple-200 border border-transparent transition-colors group">
                                            <div className={`w-9 h-9 ${meta.bgColor} rounded-xl flex items-center justify-center flex-shrink-0`}>
                                                <i className={`${meta.icon} ${meta.color}`} />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="font-semibold text-gray-800 text-sm group-hover:text-purple-700">{meta.label}</p>
                                                <p className="text-xs text-gray-400 truncate">{app.url}</p>
                                            </div>
                                            <i className="fas fa-external-link-alt text-gray-300 group-hover:text-purple-400 ml-auto text-xs" />
                                        </a>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Apps Tab */}
            {activeTab === 'apps' && (
                <div className="space-y-4">
                    {(site.appsToInstall || installedApps).length === 0 ? (
                        <p className="text-center text-gray-400 py-8 text-sm">No apps on this site.</p>
                    ) : (
                        (site.appsToInstall || installedApps).map((appName: string) => {
                            const meta = APP_META[appName];
                            const app = site.apps?.[appName];
                            if (!meta) return null;
                            return (
                                <div key={appName} className="bg-white rounded-2xl border border-gray-100 p-5">
                                    <div className="flex items-start justify-between mb-4">
                                        <div className="flex items-center gap-3">
                                            <div className={`w-11 h-11 ${meta.bgColor} rounded-2xl flex items-center justify-center flex-shrink-0`}>
                                                <i className={`${meta.icon} ${meta.color} text-xl`} />
                                            </div>
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <h3 className="font-bold text-gray-800">{meta.label}</h3>
                                                    <StatusBadge status={app?.status || 'not_installed'} />
                                                </div>
                                                <p className="text-xs text-gray-400 mt-0.5">{meta.desc}</p>
                                            </div>
                                        </div>
                                        {app?.installed && (
                                            <button
                                                onClick={() => restart(appName)}
                                                disabled={restarting[appName]}
                                                className="px-3 py-1.5 bg-gray-100 text-gray-600 rounded-xl text-xs font-bold hover:bg-gray-200 disabled:opacity-60 flex items-center gap-1.5"
                                            >
                                                {restarting[appName]
                                                    ? <><i className="fas fa-spinner fa-spin" />Restarting...</>
                                                    : <><i className="fas fa-redo" />Restart</>}
                                            </button>
                                        )}
                                    </div>

                                    {restartMsg[appName] && (
                                        <p className="text-xs text-blue-600 bg-blue-50 rounded-lg px-3 py-1.5 mb-3">{restartMsg[appName]}</p>
                                    )}

                                    {app?.installed ? (
                                        <div className="space-y-3">
                                            <div className="bg-gray-50 rounded-xl p-3 space-y-2">
                                                <div className="flex items-center justify-between text-xs">
                                                    <span className="text-gray-500">URL</span>
                                                    <a href={app.url} target="_blank" rel="noreferrer" className="font-mono text-blue-600 hover:underline">{app.url}</a>
                                                </div>
                                                <div className="flex items-center justify-between text-xs">
                                                    <span className="text-gray-500">Port</span>
                                                    <span className="font-mono text-gray-700">{app.port}</span>
                                                </div>
                                                <div className="flex items-center justify-between text-xs">
                                                    <span className="text-gray-500">SSL</span>
                                                    <span className={app.ssl ? 'text-green-600' : 'text-orange-500'}>
                                                        <i className={`fas ${app.ssl ? 'fa-lock' : 'fa-lock-open'} mr-1`} />
                                                        {app.ssl ? 'Active' : 'Pending'}
                                                    </span>
                                                </div>
                                                {app.installedAt && (
                                                    <div className="flex items-center justify-between text-xs">
                                                        <span className="text-gray-500">Installed</span>
                                                        <span className="text-gray-600">{new Date(app.installedAt).toLocaleDateString()}</span>
                                                    </div>
                                                )}
                                            </div>
                                            <a href={app.url} target="_blank" rel="noreferrer"
                                                className="flex items-center justify-center gap-2 w-full py-2.5 bg-purple-600 text-white rounded-xl text-sm font-bold hover:bg-purple-700">
                                                <i className="fas fa-external-link-alt" /> Open {meta.label}
                                            </a>
                                        </div>
                                    ) : app?.status === 'installing' ? (
                                        <div className="bg-blue-50 rounded-xl p-4 text-center">
                                            <i className="fas fa-spinner fa-spin text-blue-500 text-xl mb-2" />
                                            <p className="text-sm text-blue-700 font-semibold">Installing {meta.label}...</p>
                                            <p className="text-xs text-blue-500 mt-1">This usually takes 2–5 minutes. Page will update automatically.</p>
                                        </div>
                                    ) : app?.status === 'error' ? (
                                        <div className="bg-red-50 border border-red-100 rounded-xl p-3 text-xs text-red-600">
                                            <i className="fas fa-exclamation-circle mr-1" />
                                            Install failed: {app.error || 'Unknown error'}. Contact support.
                                        </div>
                                    ) : (
                                        <div className="bg-gray-50 rounded-xl p-4 text-center text-xs text-gray-400">
                                            <i className="fas fa-clock text-gray-300 text-xl mb-2" />
                                            <p>Waiting for provisioning to start...</p>
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>
            )}

            {/* Resources Tab */}
            {activeTab === 'resources' && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <p className="text-sm text-gray-500">Live resource usage from your AI containers.</p>
                        <button onClick={loadResources} disabled={loadingRes} className="px-3 py-1.5 bg-gray-100 text-gray-600 rounded-xl text-xs font-bold hover:bg-gray-200 disabled:opacity-60">
                            {loadingRes ? <><i className="fas fa-spinner fa-spin mr-1" />Loading...</> : <><i className="fas fa-sync-alt mr-1" />Refresh</>}
                        </button>
                    </div>
                    {installedApps.length === 0 ? (
                        <p className="text-center text-gray-400 py-8 text-sm">No apps installed yet.</p>
                    ) : (
                        installedApps.map(appName => {
                            const meta = APP_META[appName];
                            const res = resources[appName];
                            if (!meta) return null;
                            return (
                                <div key={appName} className="bg-white rounded-2xl border border-gray-100 p-5">
                                    <div className="flex items-center gap-3 mb-4">
                                        <div className={`w-9 h-9 ${meta.bgColor} rounded-xl flex items-center justify-center flex-shrink-0`}>
                                            <i className={`${meta.icon} ${meta.color}`} />
                                        </div>
                                        <h3 className="font-bold text-gray-800">{meta.label}</h3>
                                    </div>
                                    {loadingRes ? (
                                        <div className="text-center py-4 text-gray-400 text-sm"><i className="fas fa-spinner fa-spin" /></div>
                                    ) : res ? (
                                        <div className="grid grid-cols-3 gap-3">
                                            {[
                                                { label: 'CPU Usage',    value: res.cpu,     icon: 'fa-microchip', color: 'text-blue-500' },
                                                { label: 'Memory Used',  value: res.mem,     icon: 'fa-memory',    color: 'text-purple-500' },
                                                { label: 'Memory %',    value: res.memPerc, icon: 'fa-chart-pie', color: 'text-green-500' },
                                            ].map(stat => (
                                                <div key={stat.label} className="bg-gray-50 rounded-xl p-3 text-center">
                                                    <i className={`fas ${stat.icon} ${stat.color} mb-2`} />
                                                    <p className="font-bold text-gray-800 text-sm">{stat.value || 'N/A'}</p>
                                                    <p className="text-[10px] text-gray-400">{stat.label}</p>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-gray-400 text-center py-2">No resource data. Click Refresh.</p>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>
            )}
        </div>
    );
}

// ── Main AiHosting Component ──────────────────────────────────────────────────
interface Props { client: any; }

const AiHosting: React.FC<Props> = ({ client }) => {
    const [sites, setSites] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedSite, setSelectedSite] = useState<any | null>(null);

    const load = useCallback(async () => {
        try {
            const r = await authFetch('/sites');
            if (r.success) setSites(r.sites || []);
        } catch {}
        setLoading(false);
    }, []);

    useEffect(() => { load(); }, [load]);

    // Auto-refresh while provisioning
    useEffect(() => {
        const busy = sites.some(s => ['provisioning', 'pending'].includes(s.status));
        if (!busy) return;
        const t = setInterval(load, 6000);
        return () => clearInterval(t);
    }, [sites, load]);

    // Sync selected site from latest data
    useEffect(() => {
        if (!selectedSite) return;
        const updated = sites.find(s => s.id === selectedSite.id);
        if (updated) setSelectedSite(updated);
    }, [sites]);

    if (selectedSite) {
        return (
            <SiteDetail
                site={selectedSite}
                onBack={() => { setSelectedSite(null); load(); }}
            />
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-2xl font-bold text-gray-800">AI Apps</h2>
                    <p className="text-gray-400 text-sm mt-1">Your self-hosted AI tools — n8n, Open WebUI</p>
                </div>
                <button onClick={load} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-xl" title="Refresh">
                    <i className={`fas fa-sync-alt ${loading ? 'fa-spin' : ''}`} />
                </button>
            </div>

            {loading ? (
                <div className="text-center py-16 text-gray-400"><i className="fas fa-spinner fa-spin text-2xl" /></div>
            ) : sites.length === 0 ? (
                <div className="text-center py-20 bg-white rounded-2xl border border-dashed border-gray-200">
                    <div className="w-16 h-16 bg-purple-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                        <i className="fas fa-robot text-purple-500 text-2xl" />
                    </div>
                    <h3 className="text-lg font-bold text-gray-600 mb-2">No AI Apps Yet</h3>
                    <p className="text-gray-400 text-sm max-w-xs mx-auto mb-4">
                        You don't have any AI App subscriptions yet. Get a managed n8n instance and start automating your workflows.
                    </p>
                    <a
                        href="/self-hosted-n8n#plans"
                        className="inline-flex items-center gap-2 bg-primary hover:bg-primaryDark text-white px-6 py-3 rounded-xl font-bold transition-all shadow-md hover:shadow-lg"
                    >
                        <i className="fas fa-rocket" />
                        Order n8n Instance
                    </a>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {sites.map(site => {
                        const installedApps = Object.keys(site.apps || {});
                        return (
                            <div key={site.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 hover:shadow-md transition-all">
                                <div className="flex items-start justify-between mb-4">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                            <i className="fas fa-robot text-purple-600" />
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-gray-800 truncate max-w-[180px]">{site.domain}</h3>
                                            <p className="text-xs text-gray-400">AI Apps Hosting</p>
                                        </div>
                                    </div>
                                    <StatusBadge status={site.status} />
                                </div>

                                {/* App pills */}
                                <div className="flex flex-wrap gap-2 mb-4">
                                    {(site.appsToInstall || installedApps).map((appName: string) => {
                                        const meta = APP_META[appName];
                                        const app = site.apps?.[appName];
                                        if (!meta) return null;
                                        return (
                                            <div key={appName} className={`flex items-center gap-1.5 ${meta.bgColor} rounded-xl px-2.5 py-1 text-xs font-semibold`}>
                                                <i className={`${meta.icon} ${meta.color} text-[10px]`} />
                                                <span className={meta.color}>{meta.label}</span>
                                                {app?.status === 'running' && <span className="w-1.5 h-1.5 rounded-full bg-green-500 ml-0.5" />}
                                                {app?.status === 'installing' && <i className="fas fa-spinner fa-spin text-blue-500 ml-0.5 text-[9px]" />}
                                                {app?.status === 'error' && <i className="fas fa-exclamation-circle text-red-500 ml-0.5 text-[10px]" />}
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Server IP */}
                                {site.serverIp && (
                                    <p className="text-xs text-gray-400 mb-4 font-mono">
                                        <i className="fas fa-server mr-1" />{site.serverIp}
                                    </p>
                                )}

                                {site.status === 'active' ? (
                                    <div className="space-y-2">
                                        <button onClick={() => setSelectedSite(site)} className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-purple-600 text-white rounded-xl text-sm font-bold hover:bg-purple-700">
                                            <i className="fas fa-cog" /> Manage Apps
                                        </button>
                                        {installedApps.length === 1 && site.apps?.[installedApps[0]]?.url && (
                                            <a href={site.apps[installedApps[0]].url} target="_blank" rel="noreferrer"
                                                className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-gray-100 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-200">
                                                <i className="fas fa-external-link-alt" /> Open {APP_META[installedApps[0]]?.label}
                                            </a>
                                        )}
                                    </div>
                                ) : site.status === 'provisioning' ? (
                                    <div className="bg-blue-50 rounded-xl p-3 text-xs text-blue-600 text-center">
                                        <i className="fas fa-spinner fa-spin mr-2" />
                                        Setting up your AI apps... This takes a few minutes.
                                    </div>
                                ) : site.status === 'pending' ? (
                                    <div className="bg-yellow-50 rounded-xl p-3 text-xs text-yellow-700 text-center">
                                        <i className="fas fa-clock mr-2" />
                                        Awaiting provisioning. Your apps will be set up shortly.
                                    </div>
                                ) : site.status === 'suspended' ? (
                                    <div className="bg-red-50 rounded-xl p-3 text-xs text-red-600 text-center">
                                        <i className="fas fa-pause-circle mr-2" />
                                        Site suspended. Contact support.
                                    </div>
                                ) : site.status === 'provision-failed' ? (
                                    <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-600">
                                        <i className="fas fa-exclamation-circle mr-2" />
                                        Setup failed. {site.provisionError || 'Please contact support.'}
                                    </div>
                                ) : (
                                    <button onClick={() => setSelectedSite(site)} className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-gray-100 text-gray-700 rounded-xl text-sm font-bold hover:bg-gray-200">
                                        <i className="fas fa-info-circle" /> View Details
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default AiHosting;

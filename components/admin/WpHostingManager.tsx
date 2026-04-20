import React, { useState, useEffect, useCallback } from 'react';
import { db } from '../../firebaseConfig';
import { ref, get } from 'firebase/database';

const ADMIN_SECRET = import.meta.env.VITE_ADMIN_SECRET || '';
const API = '/api/wp-hosting/admin';

function apiCall(path: string, method = 'GET', body?: any) {
    return fetch(`${API}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            'x-admin-secret': ADMIN_SECRET,
        },
        body: body ? JSON.stringify(body) : undefined,
    }).then(r => r.json());
}

// ── Status Badge ───────────────────────────────────────────────────────────────
function StatusBadge({ status }: { status: string }) {
    const map: Record<string, string> = {
        active: 'bg-green-100 text-green-700',
        suspended: 'bg-yellow-100 text-yellow-700',
        pending: 'bg-blue-100 text-blue-700',
        provisioning: 'bg-purple-100 text-purple-700',
        terminated: 'bg-gray-100 text-gray-500',
        'provision-failed': 'bg-red-100 text-red-700',
        online: 'bg-green-100 text-green-700',
        offline: 'bg-red-100 text-red-700',
        unknown: 'bg-gray-100 text-gray-500',
    };
    return (
        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${map[status] || 'bg-gray-100 text-gray-500'}`}>
            {status}
        </span>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Malware Alerts Panel
// ═══════════════════════════════════════════════════════════════════════════════
function MalwareAlerts({ alerts, onResolve, onQuarantine }: { alerts: any[]; onResolve: (id: string) => void; onQuarantine: (siteId: string) => void }) {
    const [expanded, setExpanded] = useState<string | null>(null);

    if (alerts.length === 0) return null;

    return (
        <div className="bg-red-50 border-2 border-red-200 rounded-2xl overflow-hidden">
            <div className="flex items-center gap-3 px-5 py-4 bg-red-100">
                <div className="w-8 h-8 bg-red-600 rounded-full flex items-center justify-center flex-shrink-0">
                    <i className="fas fa-biohazard text-white text-xs" />
                </div>
                <div className="flex-1">
                    <div className="font-bold text-red-800">Malware Detected — {alerts.length} open alert{alerts.length !== 1 ? 's' : ''}</div>
                    <div className="text-xs text-red-600">Immediate review required. Consider quarantining affected sites.</div>
                </div>
            </div>
            <div className="divide-y divide-red-100">
                {alerts.map(alert => (
                    <div key={alert.id} className="px-5 py-4">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <div className="font-semibold text-red-800 text-sm">{alert.domain}</div>
                                <div className="text-xs text-red-600 mt-0.5">
                                    {alert.count} infected file{alert.count !== 1 ? 's' : ''} &middot; detected {new Date(alert.detectedAt).toLocaleString()} &middot; scan method: {alert.method}
                                </div>
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0">
                                <button onClick={() => setExpanded(expanded === alert.id ? null : alert.id)}
                                    className="px-2.5 py-1 bg-red-100 text-red-700 rounded-lg text-xs font-medium hover:bg-red-200">
                                    {expanded === alert.id ? 'Hide' : 'View Files'}
                                </button>
                                <button onClick={() => onQuarantine(alert.siteId)}
                                    className="px-2.5 py-1 bg-orange-500 text-white rounded-lg text-xs font-medium hover:bg-orange-600">
                                    <i className="fas fa-lock mr-1" /> Quarantine
                                </button>
                                <button onClick={() => onResolve(alert.id)}
                                    className="px-2.5 py-1 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700">
                                    <i className="fas fa-check mr-1" /> Resolve
                                </button>
                            </div>
                        </div>
                        {expanded === alert.id && alert.files?.length > 0 && (
                            <div className="mt-3 bg-gray-900 rounded-xl p-3 max-h-40 overflow-y-auto">
                                {alert.files.map((f: any, i: number) => (
                                    <div key={i} className="flex items-center justify-between text-xs py-0.5">
                                        <span className="font-mono text-gray-300">{f.path}</span>
                                        <span className="text-red-400 font-bold ml-4 flex-shrink-0">{f.threat}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Overview Tab
// ═══════════════════════════════════════════════════════════════════════════════
function OverviewTab({ servers, sites, alerts, onResolve, onQuarantine }: { servers: any[]; sites: any[]; alerts: any[]; onResolve: (id: string) => void; onQuarantine: (siteId: string) => void }) {
    const [serverStats, setServerStats] = useState<Record<string, any>>({});
    const [loadingStats, setLoadingStats] = useState<Record<string, boolean>>({});

    const fetchStats = async (serverId: string) => {
        setLoadingStats(p => ({ ...p, [serverId]: true }));
        const r = await apiCall(`/server-stats/${serverId}`);
        setServerStats(p => ({ ...p, [serverId]: r.stats }));
        setLoadingStats(p => ({ ...p, [serverId]: false }));
    };

    const counts = {
        active: sites.filter(s => s.status === 'active').length,
        suspended: sites.filter(s => s.status === 'suspended').length,
        pending: sites.filter(s => s.status === 'pending' || s.status === 'provisioning').length,
        terminated: sites.filter(s => s.status === 'terminated').length,
    };

    return (
        <div className="space-y-6">
            <MalwareAlerts alerts={alerts} onResolve={onResolve} onQuarantine={onQuarantine} />

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                    { label: 'Active Sites', value: counts.active, color: 'bg-green-500' },
                    { label: 'Suspended', value: counts.suspended, color: 'bg-yellow-500' },
                    { label: 'Pending', value: counts.pending, color: 'bg-blue-500' },
                    { label: 'Terminated', value: counts.terminated, color: 'bg-gray-400' },
                ].map(c => (
                    <div key={c.label} className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                        <div className={`w-10 h-10 ${c.color} rounded-xl mb-3 flex items-center justify-center`}>
                            <i className="fas fa-server text-white text-sm" />
                        </div>
                        <div className="text-2xl font-bold text-gray-800">{c.value}</div>
                        <div className="text-sm text-gray-500">{c.label}</div>
                    </div>
                ))}
            </div>

            <div className="space-y-4">
                {servers.map(srv => {
                    const stats = serverStats[srv.id];
                    return (
                        <div key={srv.id} className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                            <div className="flex items-center justify-between mb-4">
                                <div>
                                    <h3 className="font-bold text-gray-800">{srv.name}</h3>
                                    <p className="text-sm text-gray-500">{srv.ip}</p>
                                </div>
                                <div className="flex items-center gap-3">
                                    <StatusBadge status={srv.agentStatus || 'unknown'} />
                                    <button
                                        onClick={() => fetchStats(srv.id)}
                                        disabled={loadingStats[srv.id]}
                                        className="text-xs px-3 py-1.5 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium text-gray-700 transition-all"
                                    >
                                        {loadingStats[srv.id] ? 'Fetching...' : 'Refresh Stats'}
                                    </button>
                                </div>
                            </div>
                            {stats ? (
                                <div className="grid grid-cols-3 gap-4">
                                    <div>
                                        <div className="text-xs text-gray-500 mb-1">RAM</div>
                                        <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                                            <div className="h-full bg-blue-500 rounded-full" style={{ width: `${Math.min(100, Math.round((stats.ram?.usedMB / stats.ram?.totalMB) * 100))}%` }} />
                                        </div>
                                        <div className="text-xs text-gray-600 mt-1">{stats.ram?.usedMB}MB / {stats.ram?.totalMB}MB</div>
                                    </div>
                                    <div>
                                        <div className="text-xs text-gray-500 mb-1">Disk</div>
                                        <div className="text-xs font-medium text-gray-700">{stats.disk?.used} / {stats.disk?.total}</div>
                                    </div>
                                    <div>
                                        <div className="text-xs text-gray-500 mb-1">CPU</div>
                                        <div className="text-xs font-medium text-gray-700">{stats.cpu?.usedPercent?.toFixed(1)}%</div>
                                    </div>
                                </div>
                            ) : (
                                <p className="text-sm text-gray-400">Click Refresh Stats to load server metrics.</p>
                            )}
                            {srv.lastSeen && (
                                <p className="text-xs text-gray-400 mt-3">Last seen: {new Date(srv.lastSeen).toLocaleString()}</p>
                            )}
                        </div>
                    );
                })}
                {servers.length === 0 && (
                    <div className="text-center text-gray-400 py-12">No servers configured yet. Add one in the Config tab.</div>
                )}
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Sites Manager Tab
// ═══════════════════════════════════════════════════════════════════════════════
function SitesTab({ sites, servers, packages, onRefresh }: { sites: any[]; servers: any[]; packages: any[]; onRefresh: () => void }) {
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState('all');
    const [actionLoading, setActionLoading] = useState<string | null>(null);
    const [selected, setSelected] = useState<any | null>(null);
    const [showProvisionForm, setShowProvisionForm] = useState<string | null>(null);
    const [jobs, setJobs] = useState<any[]>([]);

    const filtered = sites.filter(s => {
        const matchSearch = !search || s.domain?.includes(search) || s.clientName?.includes(search) || s.clientEmail?.includes(search);
        const matchStatus = filterStatus === 'all' || s.status === filterStatus;
        return matchSearch && matchStatus;
    });

    const serverMap = Object.fromEntries(servers.map(s => [s.id, s]));
    const pkgMap = Object.fromEntries(packages.map(p => [p.id, p]));

    const doAction = async (siteId: string, action: string, body?: any) => {
        setActionLoading(siteId + action);
        const r = await apiCall(`/sites/${siteId}/${action}`, 'POST', body);
        if (!r.success) alert(r.error || 'Action failed');
        setActionLoading(null);
        onRefresh();
    };

    const doDelete = async (site: any) => {
        if (!confirm(`Permanently terminate ${site.domain}? This cannot be undone.`)) return;
        setActionLoading(site.id + 'delete');
        const r = await apiCall(`/sites/${site.id}`, 'DELETE');
        if (!r.success) alert(r.error || 'Delete failed');
        setActionLoading(null);
        onRefresh();
    };

    const loadJobs = async (siteId: string) => {
        const r = await apiCall(`/sites/${siteId}/jobs`);
        setJobs(r.jobs || []);
    };

    return (
        <div className="space-y-4">
            <div className="flex gap-3 flex-wrap">
                <input
                    className="flex-1 min-w-48 px-4 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Search domain, client..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                />
                <select
                    className="px-4 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none"
                    value={filterStatus}
                    onChange={e => setFilterStatus(e.target.value)}
                >
                    <option value="all">All Statuses</option>
                    {['active', 'suspended', 'pending', 'provisioning', 'provision-failed', 'terminated'].map(s => (
                        <option key={s} value={s}>{s}</option>
                    ))}
                </select>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="border-b border-gray-100 text-left">
                            <th className="px-5 py-3 text-xs font-semibold text-gray-500 uppercase">Domain</th>
                            <th className="px-5 py-3 text-xs font-semibold text-gray-500 uppercase">Client</th>
                            <th className="px-5 py-3 text-xs font-semibold text-gray-500 uppercase">Package</th>
                            <th className="px-5 py-3 text-xs font-semibold text-gray-500 uppercase">PHP</th>
                            <th className="px-5 py-3 text-xs font-semibold text-gray-500 uppercase">Status</th>
                            <th className="px-5 py-3 text-xs font-semibold text-gray-500 uppercase">Created</th>
                            <th className="px-5 py-3 text-xs font-semibold text-gray-500 uppercase">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.map(site => (
                            <tr key={site.id} className="border-b border-gray-50 hover:bg-gray-50 transition-all">
                                <td className="px-5 py-3">
                                    <div className="font-medium text-gray-800">{site.domain}</div>
                                    <div className="text-xs text-gray-400">{serverMap[site.serverId]?.name || site.serverId}</div>
                                </td>
                                <td className="px-5 py-3">
                                    <div className="text-gray-700">{site.clientName || '—'}</div>
                                    <div className="text-xs text-gray-400">{site.clientEmail}</div>
                                </td>
                                <td className="px-5 py-3 text-gray-600">{pkgMap[site.packageId]?.name || '—'}</td>
                                <td className="px-5 py-3 text-gray-600">{site.phpVersion || '8.2'}</td>
                                <td className="px-5 py-3"><StatusBadge status={site.status} /></td>
                                <td className="px-5 py-3 text-gray-400 text-xs">{site.createdAt ? new Date(site.createdAt).toLocaleDateString() : '—'}</td>
                                <td className="px-5 py-3">
                                    <div className="flex gap-1.5 flex-wrap">
                                        {site.status === 'pending' && (
                                            <button
                                                onClick={() => setShowProvisionForm(site.id)}
                                                className="px-2.5 py-1 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700"
                                            >
                                                Provision
                                            </button>
                                        )}
                                        {(site.status === 'provisioning' || site.status === 'provision-failed' || (site.status === 'active' && site.provisionError)) && (
                                            <button
                                                onClick={() => setShowProvisionForm(site.id)}
                                                className={`px-2.5 py-1 rounded-lg text-xs font-medium ${site.status === 'provisioning' ? 'bg-purple-100 text-purple-700 hover:bg-purple-200' : 'bg-orange-100 text-orange-700 hover:bg-orange-200'}`}
                                                title="Cancel the stuck job and start a fresh provisioning run"
                                            >
                                                <i className="fas fa-redo mr-1" />{site.status === 'provisioning' ? 'Re-Provision' : 'Retry Provision'}
                                            </button>
                                        )}
                                        {site.status === 'active' && (
                                            <button
                                                onClick={() => doAction(site.id, 'suspend', { reason: 'Admin action' })}
                                                disabled={!!actionLoading}
                                                className="px-2.5 py-1 bg-yellow-500 text-white rounded-lg text-xs font-medium hover:bg-yellow-600"
                                            >
                                                Suspend
                                            </button>
                                        )}
                                        {site.status === 'suspended' && (
                                            <button
                                                onClick={() => doAction(site.id, 'unsuspend')}
                                                disabled={!!actionLoading}
                                                className="px-2.5 py-1 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700"
                                            >
                                                Unsuspend
                                            </button>
                                        )}
                                        <button
                                            onClick={() => { setSelected(site); loadJobs(site.id); }}
                                            className="px-2.5 py-1 bg-gray-100 text-gray-700 rounded-lg text-xs font-medium hover:bg-gray-200"
                                        >
                                            View
                                        </button>
                                        {site.status === 'active' && (
                                            <button
                                                onClick={() => doAction(site.id, 'scan')}
                                                disabled={!!actionLoading || site.lastScanStatus === 'scanning'}
                                                title={site.lastScanAt ? `Last scan: ${new Date(site.lastScanAt).toLocaleString()} — ${site.lastScanStatus}` : 'No scan yet'}
                                                className={`px-2.5 py-1 rounded-lg text-xs font-medium ${site.lastScanStatus === 'infected' ? 'bg-red-100 text-red-600 hover:bg-red-200' : site.lastScanStatus === 'clean' ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                                            >
                                                {site.lastScanStatus === 'scanning' ? <><i className="fas fa-spinner fa-spin mr-1" />Scanning</> : site.lastScanStatus === 'infected' ? <><i className="fas fa-bug mr-1" />{site.lastScanCount} threat{site.lastScanCount !== 1 ? 's' : ''}</> : site.lastScanStatus === 'clean' ? <><i className="fas fa-shield-alt mr-1" />Clean</> : <><i className="fas fa-search mr-1" />Scan</>}
                                            </button>
                                        )}
                                        {site.status !== 'terminated' && (
                                            <button
                                                onClick={() => doDelete(site)}
                                                disabled={!!actionLoading}
                                                className="px-2.5 py-1 bg-red-100 text-red-600 rounded-lg text-xs font-medium hover:bg-red-200"
                                            >
                                                Terminate
                                            </button>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                        {filtered.length === 0 && (
                            <tr><td colSpan={7} className="text-center py-12 text-gray-400">No sites found.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>

            {showProvisionForm && (
                <ProvisionModal
                    siteId={showProvisionForm}
                    site={sites.find(s => s.id === showProvisionForm)!}
                    servers={servers}
                    packages={packages}
                    onClose={() => setShowProvisionForm(null)}
                    onDone={() => { setShowProvisionForm(null); onRefresh(); }}
                />
            )}

            {selected && (
                <SiteDetailModal site={selected} jobs={jobs} onClose={() => setSelected(null)} />
            )}
        </div>
    );
}

function ProvisionModal({ siteId, site, servers, packages, onClose, onDone }: any) {
    const [loading, setLoading] = useState(false);
    const [msg, setMsg] = useState('');
    const isReprovision = site.status === 'provisioning' || site.status === 'provision-failed' || (site.status === 'active' && !!site.provisionError);

    const start = async () => {
        setLoading(true);
        setMsg('Starting provisioning...');
        const r = await apiCall(`/sites/${siteId}/provision`, 'POST', {});
        if (r.success) {
            setMsg(`Provisioning started! Job ID: ${r.jobId}. This takes 2–5 minutes.`);
            setTimeout(() => onDone(), 3000);
        } else {
            setMsg(`Error: ${r.error}`);
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-md w-full">
                <h3 className="font-bold text-lg text-gray-800 mb-4">
                    {isReprovision ? 'Re-Provision WordPress Site' : 'Provision WordPress Site'}
                </h3>
                {isReprovision && (
                    <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
                        <i className="fas fa-exclamation-triangle mr-2" />
                        The previous job will be cancelled and a fresh provisioning run will start. If the server already partially created this site, the new job will overwrite it.
                    </div>
                )}
                <div className="space-y-2 text-sm text-gray-600 mb-6">
                    <div><span className="font-medium">Domain:</span> {site.domain}</div>
                    <div><span className="font-medium">Client:</span> {site.clientName} ({site.clientEmail})</div>
                    <div><span className="font-medium">WP Admin:</span> {site.wpAdminUser} ({site.wpAdminEmail})</div>
                    <div><span className="font-medium">PHP:</span> {site.phpVersion || '8.2'}</div>
                </div>
                {msg && <p className="mb-4 text-sm text-blue-600 bg-blue-50 rounded-xl p-3">{msg}</p>}
                <div className="flex gap-3">
                    <button onClick={onClose} className="flex-1 px-4 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">Cancel</button>
                    <button
                        onClick={start}
                        disabled={loading}
                        className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 disabled:opacity-50"
                    >
                        {loading ? 'Starting...' : (isReprovision ? 'Re-Provision Now' : 'Start Provisioning')}
                    </button>
                </div>
            </div>
        </div>
    );
}

function SiteDetailModal({ site, jobs, onClose }: any) {
    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between mb-5">
                    <h3 className="font-bold text-lg text-gray-800">{site.domain}</h3>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><i className="fas fa-times text-lg" /></button>
                </div>
                <div className="grid grid-cols-2 gap-4 text-sm mb-6">
                    {[
                        ['Client', site.clientName],
                        ['Email', site.clientEmail],
                        ['Status', site.status],
                        ['PHP', site.phpVersion || '8.2'],
                        ['Package', site.packageId],
                        ['Server', site.serverId],
                        ['Linux User', site.linuxUser || 'Not provisioned'],
                        ['Created', site.createdAt ? new Date(site.createdAt).toLocaleString() : '—'],
                        ['Provisioned', site.provisionedAt ? new Date(site.provisionedAt).toLocaleString() : '—'],
                        ['Disk Used', site.diskUsedMB ? `${site.diskUsedMB} MB` : '—'],
                    ].map(([k, v]) => (
                        <div key={k as string}>
                            <div className="text-xs text-gray-500 font-medium">{k}</div>
                            <div className="text-gray-800 font-medium">{v || '—'}</div>
                        </div>
                    ))}
                </div>
                <h4 className="font-semibold text-gray-700 mb-3">Recent Jobs</h4>
                <div className="space-y-2">
                    {jobs.map((job: any) => (
                        <div key={job.id} className="bg-gray-50 rounded-xl p-3 text-xs">
                            <div className="flex justify-between items-center">
                                <span className="font-medium">{job.command}</span>
                                <StatusBadge status={job.status} />
                            </div>
                            <div className="text-gray-400 mt-1">{job.createdAt ? new Date(job.createdAt).toLocaleString() : ''}</div>
                            {job.result?.error && <div className="text-red-500 mt-1">{job.result.error}</div>}
                        </div>
                    ))}
                    {jobs.length === 0 && <p className="text-gray-400 text-sm">No jobs yet.</p>}
                </div>
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Packages Tab
// ═══════════════════════════════════════════════════════════════════════════════
const BLANK_PACKAGE = {
    name: '', badge: '', description: '', isPopular: false, visible: true,
    priceMonthly: 0, priceYearly: 0,
    features: [] as string[],
    sites: 1, diskGB: 10, databases: 5, backupDays: 7, autoUpdates: true,
    phpWorkers: 15, phpMemoryMB: 256, phpMaxExecSec: 60, uploadSizeMB: 64,
    staging: false,
};

function PackagesTab({ packages, onRefresh }: { packages: any[]; onRefresh: () => void }) {
    const [editing, setEditing] = useState<any | null>(null);
    const [creating, setCreating] = useState(false);
    const [form, setForm] = useState<any>({ ...BLANK_PACKAGE });
    const [newFeature, setNewFeature] = useState('');
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [copied, setCopied] = useState<string | null>(null);
    const [showAdvanced, setShowAdvanced] = useState(false);

    const copyId = (id: string) => {
        navigator.clipboard.writeText(id).then(() => {
            setCopied(id);
            setTimeout(() => setCopied(null), 2000);
        });
    };

    const set = (field: string, val: any) => setForm((p: any) => ({ ...p, [field]: val }));

    const addFeature = () => {
        const f = newFeature.trim();
        if (!f) return;
        set('features', [...(form.features || []), f]);
        setNewFeature('');
    };

    const removeFeature = (idx: number) => {
        const arr = [...(form.features || [])];
        arr.splice(idx, 1);
        set('features', arr);
    };

    const editFeature = (idx: number, val: string) => {
        const arr = [...(form.features || [])];
        arr[idx] = val;
        set('features', arr);
    };

    const moveFeature = (idx: number, dir: -1 | 1) => {
        const arr = [...(form.features || [])];
        const to = idx + dir;
        if (to < 0 || to >= arr.length) return;
        [arr[idx], arr[to]] = [arr[to], arr[idx]];
        set('features', arr);
    };

    const save = async () => {
        if (!form.name?.trim()) { setSaveError('Package name is required.'); return; }
        setSaving(true);
        setSaveError(null);
        try {
            const payload = { ...form, features: form.features || [] };
            const result = editing
                ? await apiCall(`/packages/${editing.id}`, 'PUT', payload)
                : await apiCall('/packages', 'POST', payload);
            if (!result.success) {
                setSaveError(result.error || 'Save failed — check server logs.');
                setSaving(false);
                return;
            }
        } catch (e: any) {
            setSaveError(e.message || 'Network error saving package.');
            setSaving(false);
            return;
        }
        setSaving(false);
        setEditing(null);
        setCreating(false);
        setShowAdvanced(false);
        onRefresh();
    };

    const del = async (id: string) => {
        if (!confirm('Delete this package?')) return;
        const r = await apiCall(`/packages/${id}`, 'DELETE');
        if (!r.success) { alert(r.error || 'Delete failed'); return; }
        onRefresh();
    };

    const openEdit = (pkg: any) => {
        setEditing(pkg);
        setCreating(false);
        setShowAdvanced(false);
        setNewFeature('');
        setForm({ ...BLANK_PACKAGE, ...pkg, features: Array.isArray(pkg.features) ? [...pkg.features] : [] });
    };

    const openCreate = () => {
        setEditing(null);
        setCreating(true);
        setShowAdvanced(false);
        setNewFeature('');
        setForm({ ...BLANK_PACKAGE, features: [] });
    };

    const F = ({ label, field, type = 'text', ...props }: any) => (
        <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">{label}</label>
            <input
                type={type}
                value={form[field] ?? ''}
                onChange={e => set(field, type === 'number' ? Number(e.target.value) : e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                {...props}
            />
        </div>
    );

    const Chk = ({ label, field }: { label: string; field: string }) => (
        <label className="flex items-center gap-2 cursor-pointer select-none">
            <input type="checkbox" checked={!!form[field]} onChange={e => set(field, e.target.checked)} className="w-4 h-4 rounded text-blue-600" />
            <span className="text-sm text-gray-700">{label}</span>
        </label>
    );

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">Create packages with custom feature lists that appear on your pricing page.</p>
                <button onClick={openCreate} className="px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 flex items-center gap-2">
                    <i className="fas fa-plus" /> New Package
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {packages.map(pkg => {
                    const feats: string[] = Array.isArray(pkg.features) ? pkg.features : [];
                    return (
                        <div key={pkg.id} className={`bg-white rounded-2xl p-5 shadow-sm border flex flex-col ${pkg.visible ? 'border-gray-100' : 'border-dashed border-gray-300 opacity-60'}`}>
                            <div className="flex items-start justify-between mb-1">
                                <div>
                                    <h3 className="font-bold text-gray-800">{pkg.name}</h3>
                                    {pkg.badge && <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full font-semibold">{pkg.badge}</span>}
                                </div>
                                <div className="flex gap-1 flex-shrink-0">
                                    {pkg.isPopular && <span className="text-xs bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full">Popular</span>}
                                    {!pkg.visible && <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">Hidden</span>}
                                </div>
                            </div>
                            {pkg.description && <p className="text-xs text-gray-500 mb-3">{pkg.description}</p>}
                            <div className="mb-3">
                                <span className="text-xl font-extrabold text-gray-900">₨{pkg.priceMonthly?.toLocaleString()}</span>
                                <span className="text-xs text-gray-400">/mo</span>
                                {pkg.priceYearly > 0 && <span className="ml-2 text-xs text-gray-400">₨{pkg.priceYearly?.toLocaleString()}/mo yearly</span>}
                            </div>
                            {feats.length > 0 ? (
                                <ul className="space-y-1 mb-4 flex-1">
                                    {feats.slice(0, 6).map((f, i) => (
                                        <li key={i} className="flex items-center gap-2 text-sm text-gray-600">
                                            <i className="fas fa-check text-green-500 text-xs flex-shrink-0" />{f}
                                        </li>
                                    ))}
                                    {feats.length > 6 && <li className="text-xs text-gray-400">+{feats.length - 6} more features…</li>}
                                </ul>
                            ) : (
                                <p className="text-xs text-gray-300 italic mb-4 flex-1">No features added yet</p>
                            )}
                            <button onClick={() => copyId(pkg.id)} className="w-full mb-2 px-3 py-1.5 bg-blue-50 text-blue-600 rounded-xl text-xs font-mono truncate hover:bg-blue-100 text-left flex items-center gap-2">
                                <i className={`fas ${copied === pkg.id ? 'fa-check text-green-500' : 'fa-copy'}`} />
                                {copied === pkg.id ? 'Copied!' : pkg.id}
                            </button>
                            <div className="flex gap-2">
                                <button onClick={() => openEdit(pkg)} className="flex-1 px-3 py-1.5 bg-gray-100 text-gray-700 rounded-xl text-xs font-medium hover:bg-gray-200">
                                    <i className="fas fa-pencil mr-1" /> Edit
                                </button>
                                <button onClick={() => del(pkg.id)} className="px-3 py-1.5 bg-red-100 text-red-600 rounded-xl text-xs font-medium hover:bg-red-200">
                                    <i className="fas fa-trash" />
                                </button>
                            </div>
                        </div>
                    );
                })}
                {packages.length === 0 && (
                    <div className="col-span-3 text-center py-16 text-gray-400">
                        <i className="fas fa-box-open text-4xl mb-3 block opacity-30" />
                        <p className="font-medium">No packages yet. Create your first package.</p>
                    </div>
                )}
            </div>

            {(editing || creating) && (
                <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl my-4">
                        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-gray-100">
                            <h3 className="font-bold text-lg text-gray-800">{editing ? 'Edit Package' : 'New Package'}</h3>
                            <button onClick={() => { setEditing(null); setCreating(false); setSaveError(null); }} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400">
                                <i className="fas fa-times" />
                            </button>
                        </div>

                        <div className="px-6 py-4 space-y-5 max-h-[75vh] overflow-y-auto">

                            {/* ── Presentation ── */}
                            <div>
                                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Presentation</p>
                                <div className="space-y-3">
                                    <F label="Package Name *" field="name" placeholder="e.g. Starter" />
                                    <F label="Badge Text (optional)" field="badge" placeholder='e.g. "Most Popular" or "Best Value"' />
                                    <F label="Tagline (optional)" field="description" placeholder="e.g. Perfect for small websites and blogs" />
                                    <div className="flex gap-6">
                                        <Chk label="Mark as Popular (highlighted card)" field="isPopular" />
                                        <Chk label="Visible on pricing page" field="visible" />
                                    </div>
                                </div>
                            </div>

                            {/* ── Pricing ── */}
                            <div>
                                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Pricing</p>
                                <div className="grid grid-cols-2 gap-3">
                                    <F label="Monthly Price (₨)" field="priceMonthly" type="number" min={0} />
                                    <F label="Yearly Price (₨)" field="priceYearly" type="number" min={0} />
                                </div>
                            </div>

                            {/* ── Features List ── */}
                            <div>
                                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Features List</p>
                                <p className="text-xs text-gray-400 mb-3">Write exactly what you want to show on the pricing card — e.g. "5 WordPress Sites", "Free SSL", "Daily Backups".</p>

                                <div className="space-y-2 mb-3">
                                    {(form.features || []).map((feat: string, idx: number) => (
                                        <div key={idx} className="flex items-center gap-2 group">
                                            <i className="fas fa-check text-green-400 text-xs flex-shrink-0" />
                                            <input
                                                type="text"
                                                value={feat}
                                                onChange={e => editFeature(idx, e.target.value)}
                                                className="flex-1 px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                                            />
                                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                <button onClick={() => moveFeature(idx, -1)} disabled={idx === 0} className="w-6 h-6 flex items-center justify-center rounded hover:bg-gray-100 text-gray-400 disabled:opacity-20 text-xs">
                                                    <i className="fas fa-chevron-up" />
                                                </button>
                                                <button onClick={() => moveFeature(idx, 1)} disabled={idx === (form.features || []).length - 1} className="w-6 h-6 flex items-center justify-center rounded hover:bg-gray-100 text-gray-400 disabled:opacity-20 text-xs">
                                                    <i className="fas fa-chevron-down" />
                                                </button>
                                                <button onClick={() => removeFeature(idx)} className="w-6 h-6 flex items-center justify-center rounded hover:bg-red-50 text-red-400 text-xs">
                                                    <i className="fas fa-times" />
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={newFeature}
                                        onChange={e => setNewFeature(e.target.value)}
                                        onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addFeature())}
                                        placeholder="Add a feature and press Enter…"
                                        className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                    <button onClick={addFeature} disabled={!newFeature.trim()} className="px-4 py-2 bg-green-600 text-white rounded-xl text-sm font-bold hover:bg-green-700 disabled:opacity-40">
                                        <i className="fas fa-plus" />
                                    </button>
                                </div>
                            </div>

                            {/* ── Technical Limits (Advanced) ── */}
                            <div className="border border-gray-100 rounded-xl overflow-hidden">
                                <button onClick={() => setShowAdvanced(v => !v)} className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 text-sm font-semibold text-gray-600">
                                    <span><i className="fas fa-cog mr-2 text-gray-400" /> Technical Resource Limits (used by VPS agent)</span>
                                    <i className={`fas fa-chevron-${showAdvanced ? 'up' : 'down'} text-gray-400 text-xs`} />
                                </button>
                                {showAdvanced && (
                                    <div className="px-4 py-4 grid grid-cols-2 gap-3">
                                        <F label="Sites Allowed" field="sites" type="number" min={1} />
                                        <F label="Storage (GB)" field="diskGB" type="number" min={1} />
                                        <F label="MySQL Databases (Plan Total)" field="databases" type="number" min={1} />
                                        <F label="Backup Retention (days)" field="backupDays" type="number" min={1} />
                                        <F label="PHP Workers" field="phpWorkers" type="number" min={1} />
                                        <F label="PHP Memory (MB)" field="phpMemoryMB" type="number" min={64} />
                                        <F label="Max Exec Time (sec)" field="phpMaxExecSec" type="number" min={30} />
                                        <F label="Upload Max Size (MB)" field="uploadSizeMB" type="number" min={8} />
                                        <div className="col-span-2 flex gap-4 mt-1">
                                            <Chk label="Staging Environment" field="staging" />
                                            <Chk label="Auto-update WordPress" field="autoUpdates" />
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {saveError && (
                            <div className="mx-6 mb-2 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm font-medium">
                                <i className="fas fa-exclamation-circle mr-2" />{saveError}
                            </div>
                        )}
                        <div className="flex gap-3 px-6 py-4 border-t border-gray-100">
                            <button onClick={() => { setEditing(null); setCreating(false); setSaveError(null); }} className="flex-1 px-4 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">
                                Cancel
                            </button>
                            <button onClick={save} disabled={saving} className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2">
                                {saving ? <><i className="fas fa-spinner fa-spin" /> Saving…</> : <><i className="fas fa-save" /> Save Package</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Bootstrap Progress Steps
// ═══════════════════════════════════════════════════════════════════════════════
const BOOTSTRAP_STEPS = [
    { key: 'bootstrapping',       label: 'Connected to server',        icon: 'fa-terminal' },
    { key: 'configuring',         label: 'Firebase credentials sent',  icon: 'fa-fire' },
    { key: 'downloading-agent',   label: 'Agent files downloaded',     icon: 'fa-download' },
    { key: 'installing-deps',     label: 'Dependencies installed',     icon: 'fa-box' },
    { key: 'installing-software', label: 'Server software installed',  icon: 'fa-server' },
    { key: 'starting-agent',      label: 'Agent started with PM2',     icon: 'fa-play' },
    { key: 'online',              label: 'Server online & ready',      icon: 'fa-check-circle' },
];

function BootstrapProgress({ status, log }: { status: string; log: any[] }) {
    const stepIdx = BOOTSTRAP_STEPS.findIndex(s => s.key === status);
    const isFailed = status === 'error';
    return (
        <div className="mt-4">
            <div className="flex items-center gap-2 mb-3">
                {BOOTSTRAP_STEPS.map((step, idx) => {
                    const done    = idx <= stepIdx;
                    const current = idx === stepIdx;
                    const failed  = isFailed && current;
                    return (
                        <React.Fragment key={step.key}>
                            <div className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium ${failed ? 'bg-red-100 text-red-600' : done ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'}`}>
                                <i className={`fas ${failed ? 'fa-times' : current && !done ? 'fa-spinner fa-spin' : step.icon} text-xs`} />
                                <span className="hidden xl:inline">{step.label}</span>
                            </div>
                            {idx < BOOTSTRAP_STEPS.length - 1 && (
                                <div className={`flex-1 h-0.5 min-w-3 ${idx < stepIdx ? 'bg-green-300' : 'bg-gray-200'}`} />
                            )}
                        </React.Fragment>
                    );
                })}
            </div>
            {log && log.length > 0 && (
                <div className="bg-gray-900 rounded-xl p-3 max-h-32 overflow-y-auto font-mono text-xs">
                    {[...log].reverse().map((entry: any, i: number) => (
                        <div key={i} className={`${entry.step === 'complete' ? 'text-green-400' : 'text-gray-300'}`}>
                            <span className="text-gray-600 mr-2">{new Date(entry.ts).toLocaleTimeString()}</span>
                            {entry.message}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Servers Tab (replaces ConfigTab)
// ═══════════════════════════════════════════════════════════════════════════════
function ServersTab({ servers, onRefresh }: { servers: any[]; onRefresh: () => void }) {
    const emptyForm = { name: '', ip: '', b2AccountId: '', b2AppKey: '', b2Bucket: '' };
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);
    const [showAdd, setShowAdd] = useState(false);
    const [editId, setEditId] = useState<string | null>(null);
    const [generatingToken, setGeneratingToken] = useState<string | null>(null);
    const [bootstrapCmds, setBootstrapCmds] = useState<Record<string, string>>({});
    const [copied, setCopied] = useState<string | null>(null);
    const [bootstrapStatus, setBootstrapStatus] = useState<Record<string, any>>({});
    const [polling, setPolling] = useState<Set<string>>(new Set());

    const fld = (k: string) => (form as any)[k];
    const set = (k: string, v: string) => setForm(p => ({ ...p, [k]: v }));

    const save = async () => {
        if (!form.name || !form.ip) return;
        setSaving(true);
        if (editId) {
            await apiCall(`/servers/${editId}`, 'PUT', form);
        } else {
            await apiCall('/servers', 'POST', form);
        }
        setSaving(false);
        setEditId(null);
        setForm(emptyForm);
        setShowAdd(false);
        onRefresh();
    };

    const del = async (id: string) => {
        if (!confirm('Remove this server? All site records linked to it will still exist.')) return;
        await apiCall(`/servers/${id}`, 'DELETE');
        onRefresh();
    };

    const generateToken = async (srv: any) => {
        setGeneratingToken(srv.id);
        const r = await apiCall(`/servers/${srv.id}/generate-token`, 'POST');
        setGeneratingToken(null);
        if (r.success) {
            const cmd = `curl -fsSL ${window.location.origin}/api/wp-hosting/bootstrap/${r.token} | bash`;
            setBootstrapCmds(p => ({ ...p, [srv.id]: cmd }));
            startPolling(srv.id);
        } else {
            alert(`Failed to generate token: ${r.error}`);
        }
        onRefresh();
    };

    const copyCmd = (srvId: string) => {
        const cmd = bootstrapCmds[srvId];
        if (!cmd) return;
        navigator.clipboard?.writeText(cmd);
        setCopied(srvId);
        setTimeout(() => setCopied(null), 2000);
    };

    const startPolling = (srvId: string) => {
        if (polling.has(srvId)) return;
        setPolling(p => new Set([...p, srvId]));
        const interval = setInterval(async () => {
            const r = await apiCall(`/servers/${srvId}/bootstrap-status`);
            if (r.success) {
                setBootstrapStatus(p => ({ ...p, [srvId]: r }));
                if (r.status === 'online' || r.status === 'error') {
                    clearInterval(interval);
                    setPolling(p => { const n = new Set(p); n.delete(srvId); return n; });
                    onRefresh();
                }
            }
        }, 2500);
    };

    const testConn = async (srvId: string) => {
        const r = await apiCall(`/servers/${srvId}/test`, 'POST');
        setBootstrapStatus(p => ({ ...p, [srvId]: { ...p[srvId], testResult: r } }));
        onRefresh();
    };

    // Restore bootstrap commands and resume polling whenever servers data changes
    React.useEffect(() => {
        if (!servers.length) return;
        servers.forEach(srv => {
            if (srv.bootstrapStatus && srv.bootstrapStatus !== 'online' && srv.bootstrapStatus !== 'not-started') {
                startPolling(srv.id);
            }
            if (srv.bootstrapToken) {
                setBootstrapCmds(p => {
                    if (p[srv.id]) return p; // don't overwrite a freshly-generated command
                    const cmd = `curl -fsSL ${window.location.origin}/api/wp-hosting/bootstrap/${srv.bootstrapToken} | bash`;
                    return { ...p, [srv.id]: cmd };
                });
            }
        });
    }, [servers]); // eslint-disable-line react-hooks/exhaustive-deps

    const statusLabel: Record<string, { label: string; color: string }> = {
        'not-started'        : { label: 'Not set up',       color: 'bg-gray-100 text-gray-500' },
        'token-generated'    : { label: 'Awaiting command', color: 'bg-yellow-100 text-yellow-700' },
        'bootstrapping'      : { label: 'Bootstrapping',    color: 'bg-blue-100 text-blue-700' },
        'configuring'        : { label: 'Configuring',      color: 'bg-blue-100 text-blue-700' },
        'downloading-agent'  : { label: 'Downloading',      color: 'bg-purple-100 text-purple-700' },
        'installing-deps'    : { label: 'Installing',       color: 'bg-purple-100 text-purple-700' },
        'installing-software': { label: 'Installing SW',    color: 'bg-purple-100 text-purple-700' },
        'starting-agent'     : { label: 'Starting agent',   color: 'bg-blue-100 text-blue-700' },
        'online'             : { label: 'Online',           color: 'bg-green-100 text-green-700' },
        'error'              : { label: 'Error',            color: 'bg-red-100 text-red-600' },
    };

    return (
        <div className="space-y-5">
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5">
                <h3 className="font-bold text-blue-800 mb-2 flex items-center gap-2">
                    <i className="fas fa-rocket" /> Automated Server Setup
                </h3>
                <p className="text-sm text-blue-700">
                    Add a server, generate a bootstrap command, and run it on your fresh Ubuntu 22.04 VPS.
                    Everything — OpenLiteSpeed, PHP, MariaDB, Redis, WP-CLI, SSL, and the Eccohost agent — installs automatically.
                    You'll see live progress right here.
                </p>
            </div>

            {!showAdd ? (
                <button onClick={() => setShowAdd(true)} className="w-full py-3 border-2 border-dashed border-gray-300 rounded-2xl text-sm font-medium text-gray-500 hover:border-blue-400 hover:text-blue-600 transition-colors flex items-center justify-center gap-2">
                    <i className="fas fa-plus" /> Add New Server
                </button>
            ) : (
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                    <h3 className="font-bold text-gray-800 mb-4">{editId ? 'Edit Server' : 'Add Server'}</h3>
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Server Name *</label>
                            <input type="text" value={fld('name')} onChange={e => set('name', e.target.value)}
                                placeholder="VPS Singapore 1"
                                className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Server IP *</label>
                            <input type="text" value={fld('ip')} onChange={e => set('ip', e.target.value)}
                                placeholder="45.123.45.67"
                                className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">B2 Account ID <span className="text-gray-400 font-normal normal-case">(optional)</span></label>
                            <input type="text" value={fld('b2AccountId')} onChange={e => set('b2AccountId', e.target.value)}
                                placeholder="Backblaze B2 backups"
                                className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">B2 App Key <span className="text-gray-400 font-normal normal-case">(optional)</span></label>
                            <input type="password" value={fld('b2AppKey')} onChange={e => set('b2AppKey', e.target.value)}
                                placeholder="••••••••"
                                className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">B2 Bucket Name <span className="text-gray-400 font-normal normal-case">(optional)</span></label>
                            <input type="text" value={fld('b2Bucket')} onChange={e => set('b2Bucket', e.target.value)}
                                placeholder="eccohost-backups"
                                className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                        </div>
                    </div>
                    <div className="flex gap-3 mt-5">
                        <button onClick={() => { setShowAdd(false); setEditId(null); setForm(emptyForm); }}
                            className="px-4 py-2 border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
                        <button onClick={save} disabled={saving || !form.name || !form.ip}
                            className="px-6 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 disabled:opacity-50">
                            {saving ? 'Saving...' : (editId ? 'Update Server' : 'Add Server')}
                        </button>
                    </div>
                </div>
            )}

            {servers.length === 0 && !showAdd && (
                <div className="text-center py-16 text-gray-400">
                    <i className="fas fa-server text-4xl mb-3" />
                    <p>No servers yet. Add your first Ubuntu 22.04 VPS above.</p>
                </div>
            )}

            <div className="space-y-5">
                {servers.map(srv => {
                    const bsStatus = bootstrapStatus[srv.id] || {};
                    const currentStatus = bsStatus.status || srv.bootstrapStatus || 'not-started';
                    const agentOnline = srv.agentStatus === 'online';
                    const cmd = bootstrapCmds[srv.id];
                    const sInfo = statusLabel[currentStatus] || { label: currentStatus, color: 'bg-gray-100 text-gray-500' };
                    const testR = bsStatus.testResult;
                    const bsLog = bsStatus.log || srv.bootstrapLog || [];
                    const inProgress = ['bootstrapping','configuring','downloading-agent','installing-deps','installing-software','starting-agent'].includes(currentStatus);

                    return (
                        <div key={srv.id} className={`bg-white rounded-2xl shadow-sm border-2 transition-all ${inProgress ? 'border-blue-200' : agentOnline ? 'border-green-200' : 'border-gray-100'}`}>
                            <div className="p-5">
                                <div className="flex items-start justify-between gap-4">
                                    <div className="flex items-center gap-3">
                                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${agentOnline ? 'bg-green-100' : inProgress ? 'bg-blue-100' : 'bg-gray-100'}`}>
                                            <i className={`fas fa-server text-sm ${agentOnline ? 'text-green-600' : inProgress ? 'text-blue-600' : 'text-gray-400'}`} />
                                        </div>
                                        <div>
                                            <div className="font-bold text-gray-800">{srv.name}</div>
                                            <div className="text-xs text-gray-400">{srv.ip}</div>
                                            {srv.lastSeen && (
                                                <div className="text-xs text-gray-400">Last seen: {new Date(srv.lastSeen).toLocaleString()}</div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 flex-shrink-0">
                                        <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${sInfo.color}`}>
                                            {inProgress && <i className="fas fa-spinner fa-spin mr-1" />}
                                            {sInfo.label}
                                        </span>
                                        {agentOnline && (
                                            <button onClick={() => testConn(srv.id)}
                                                className="px-3 py-1.5 bg-gray-100 text-gray-600 rounded-xl text-xs font-medium hover:bg-gray-200">
                                                <i className="fas fa-plug mr-1" /> Test
                                            </button>
                                        )}
                                        <button
                                            onClick={() => {
                                                const updateCmd = `curl -fsSL -H "X-Admin-Secret: ${ADMIN_SECRET}" ${window.location.origin}/api/wp-hosting/admin/agent-update-script | bash`;
                                                navigator.clipboard?.writeText(updateCmd).catch(() => {});
                                                setBootstrapCmds(p => ({ ...p, [`update_${srv.id}`]: updateCmd }));
                                                alert('Command copied to clipboard! Run it on your VPS to update the agent.');
                                            }}
                                            className="px-3 py-1.5 bg-indigo-100 text-indigo-700 rounded-xl text-xs font-medium hover:bg-indigo-200"
                                            title="Copy agent update command to clipboard"
                                        >
                                            <i className="fas fa-arrow-up mr-1" /> Update Agent
                                        </button>
                                        <button onClick={() => { setEditId(srv.id); setForm({ name: srv.name || '', ip: srv.ip || '', b2AccountId: srv.b2AccountId || '', b2AppKey: '', b2Bucket: srv.b2Bucket || '' }); setShowAdd(true); }}
                                            className="px-3 py-1.5 bg-blue-100 text-blue-600 rounded-xl text-xs font-medium hover:bg-blue-200">
                                            <i className="fas fa-edit" />
                                        </button>
                                        <button onClick={() => del(srv.id)}
                                            className="px-3 py-1.5 bg-red-100 text-red-600 rounded-xl text-xs font-medium hover:bg-red-200">
                                            <i className="fas fa-trash" />
                                        </button>
                                    </div>
                                </div>

                                {testR && (
                                    <div className={`mt-3 text-xs p-3 rounded-xl ${testR.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
                                        {testR.success
                                            ? `Agent online — ${testR.result?.sitesCount || 0} sites, RAM: ${testR.result?.ram?.usedMB || 0}/${testR.result?.ram?.totalMB || 0} MB, Disk: ${testR.result?.disk?.usedGB || 0}/${testR.result?.disk?.totalGB || 0} GB`
                                            : `Test failed: ${testR.error}`}
                                    </div>
                                )}

                                {currentStatus !== 'online' && (
                                    <div className="mt-4">
                                        <div className="flex items-center justify-between mb-3">
                                            <span className="text-xs font-semibold text-gray-500 uppercase">Bootstrap Command</span>
                                            <button
                                                onClick={() => generateToken(srv)}
                                                disabled={generatingToken === srv.id}
                                                className="text-xs px-3 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
                                            >
                                                {generatingToken === srv.id ? 'Generating...' : (cmd ? 'Regenerate Command' : 'Generate Bootstrap Command')}
                                            </button>
                                        </div>

                                        {cmd && (
                                            <div>
                                                <div className="flex items-center gap-2 bg-gray-900 rounded-xl px-4 py-3">
                                                    <code className="text-green-400 font-mono text-xs flex-1 break-all">{cmd}</code>
                                                    <button onClick={() => copyCmd(srv.id)}
                                                        className="flex-shrink-0 px-3 py-1.5 bg-gray-700 text-gray-200 rounded-lg text-xs hover:bg-gray-600">
                                                        {copied === srv.id ? <><i className="fas fa-check" /> Copied!</> : <><i className="fas fa-copy" /> Copy</>}
                                                    </button>
                                                </div>
                                                <p className="text-xs text-gray-400 mt-2">
                                                    <i className="fas fa-clock mr-1" /> Token valid for 24 hours. SSH into your server as root and run this command.
                                                </p>

                                                {inProgress && (
                                                    <BootstrapProgress status={currentStatus} log={bsLog} />
                                                )}
                                                {currentStatus === 'token-generated' && (
                                                    <div className="mt-3 p-3 bg-yellow-50 border border-yellow-200 rounded-xl text-xs text-yellow-700">
                                                        <i className="fas fa-terminal mr-2" />
                                                        Waiting for you to run the command on your server... Progress will appear here automatically.
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {bootstrapCmds[`update_${srv.id}`] && (
                                    <div className="mt-3">
                                        <div className="text-xs font-semibold text-gray-500 uppercase mb-2">Agent Update Command <span className="text-green-600 normal-case font-normal">(copied to clipboard)</span></div>
                                        <div className="flex items-center gap-2 bg-gray-900 rounded-xl px-4 py-3">
                                            <code className="text-indigo-300 font-mono text-xs flex-1 break-all">{bootstrapCmds[`update_${srv.id}`]}</code>
                                            <button onClick={() => { navigator.clipboard?.writeText(bootstrapCmds[`update_${srv.id}`]); setCopied(`update_${srv.id}`); setTimeout(() => setCopied(null), 2000); }}
                                                className="flex-shrink-0 px-3 py-1.5 bg-gray-700 text-gray-200 rounded-lg text-xs hover:bg-gray-600">
                                                {copied === `update_${srv.id}` ? <><i className="fas fa-check" /> Copied!</> : <><i className="fas fa-copy" /> Copy</>}
                                            </button>
                                        </div>
                                        <p className="text-xs text-gray-400 mt-1">SSH into the server as root and run this command to update all agent files and restart the service.</p>
                                    </div>
                                )}

                                {currentStatus === 'online' && !cmd && (
                                    <div className="mt-3 p-3 bg-green-50 border border-green-200 rounded-xl text-xs text-green-700">
                                        <i className="fas fa-check-circle mr-2" />
                                        Server is online and the agent is running. Sites can be provisioned to this server.
                                    </div>
                                )}

                                {srv.b2Bucket && (
                                    <div className="mt-3 flex items-center gap-2 text-xs text-gray-500">
                                        <i className="fas fa-cloud-upload-alt text-blue-400" />
                                        Backblaze B2: <span className="font-medium">{srv.b2Bucket}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pending Orders Tab
// ═══════════════════════════════════════════════════════════════════════════════
function PendingOrdersTab({ orders }: { orders: any[] }) {
    const fmt = (ts: number) => ts ? new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
    const [approving, setApproving] = useState<string | null>(null);
    const [approved, setApproved] = useState<Record<string, boolean>>({});
    const [approveError, setApproveError] = useState<Record<string, string>>({});

    const doApprove = async (o: any) => {
        setApproving(o.id);
        setApproveError(p => ({ ...p, [o.id]: '' }));
        const r = await apiCall(`/orders/${encodeURIComponent(o.id)}/approve`, 'POST', { serviceId: o.serviceId || null });
        if (r.success) {
            setApproved(p => ({ ...p, [o.id]: true }));
        } else {
            setApproveError(p => ({ ...p, [o.id]: r.error || 'Approval failed. Please try again.' }));
        }
        setApproving(null);
    };

    if (orders.length === 0) {
        return (
            <div className="text-center py-24 bg-white rounded-2xl border border-dashed border-gray-200">
                <i className="fab fa-wordpress text-5xl text-gray-200 mb-4" />
                <h3 className="text-lg font-bold text-gray-600 mb-2">No Pending WordPress Orders</h3>
                <p className="text-gray-400 text-sm">All WordPress hosting orders have been processed.</p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex items-start gap-3 text-sm">
                <i className="fas fa-info-circle text-blue-500 mt-0.5 flex-shrink-0" />
                <div className="text-blue-800">
                    <strong>{orders.length} pending order{orders.length !== 1 ? 's' : ''}</strong> waiting for approval. Click <strong>Approve</strong> to activate the client's WordPress hosting service instantly.
                </div>
            </div>
            <div className="space-y-3">
                {orders.map((o: any) => (
                    <div key={o.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                        <div className="p-5 flex flex-col md:flex-row md:items-center gap-4">
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1">
                                    <span className="font-mono text-xs font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg">
                                        {o.orderNumber || o.id?.slice(0, 10)}
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${approved[o.id] ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                                        {approved[o.id] ? 'Approved ✓' : 'Pending'}
                                    </span>
                                </div>
                                <div className="font-semibold text-gray-800">
                                    {`${o.firstName || ''} ${o.lastName || ''}`.trim() || o.clientName || '—'}
                                </div>
                                <div className="text-xs text-gray-400">{o.email || '—'}</div>
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="font-medium text-gray-700">{o.planName || '—'}</div>
                                <div className="text-xs text-gray-500">
                                    {o.domain || 'No domain'} · <span className="capitalize">{o.billingCycle || '—'}</span>
                                </div>
                                <div className="text-xs text-gray-400 mt-0.5">{fmt(o.createdAt)}</div>
                            </div>
                            <div className="flex flex-col items-end gap-1 flex-shrink-0">
                                <button
                                    onClick={() => doApprove(o)}
                                    disabled={approving === o.id || approved[o.id]}
                                    className={`px-5 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center gap-2 ${
                                        approved[o.id]
                                            ? 'bg-green-100 text-green-700 cursor-default'
                                            : 'bg-green-600 text-white hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed'
                                    }`}
                                >
                                    {approving === o.id
                                        ? <><i className="fas fa-spinner fa-spin" /> Approving…</>
                                        : approved[o.id]
                                            ? <><i className="fas fa-check" /> Approved</>
                                            : <><i className="fas fa-check-circle" /> Approve</>
                                    }
                                </button>
                                {approveError[o.id] && (
                                    <p className="text-xs text-red-500 text-right max-w-48">{approveError[o.id]}</p>
                                )}
                            </div>
                        </div>
                        {!o.serviceId && !approved[o.id] && (
                            <div className="px-5 pb-4">
                                <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                                    <i className="fas fa-exclamation-triangle mr-1.5" />
                                    No service record found for this order. The client may need to complete checkout first.
                                </p>
                            </div>
                        )}
                    </div>
                ))}
            </div>
            <p className="text-xs text-gray-400 text-center">
                After approving, the client's hosting is activated. You can then provision their WordPress site from the <strong>Sites</strong> tab.
            </p>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Main Component
// ═══════════════════════════════════════════════════════════════════════════════
type WpTab = 'orders' | 'overview' | 'sites' | 'packages' | 'servers';

const WpHostingManager: React.FC = () => {
    const [tab, setTab] = useState<WpTab>('orders');
    const [servers, setServers] = useState<any[]>([]);
    const [sites, setSites] = useState<any[]>([]);
    const [packages, setPackages] = useState<any[]>([]);
    const [alerts, setAlerts] = useState<any[]>([]);
    const [pendingOrders, setPendingOrders] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const fetchAll = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const [srvR, sitesR, pkgsR, alertsR] = await Promise.all([
                apiCall('/servers'),
                apiCall('/sites'),
                apiCall('/packages'),
                apiCall('/malware-alerts'),
            ]);
            if (!srvR.success) throw new Error(srvR.error || 'Failed to load servers');
            setServers(srvR.servers || []);
            setSites(sitesR.sites || []);
            setPackages(pkgsR.packages || []);
            setAlerts((alertsR.alerts || []).filter((a: any) => a.status === 'open'));

            try {
                const [ordersSnap, servicesSnap] = await Promise.all([
                    get(ref(db, 'adminData/orders')),
                    get(ref(db, 'adminData/services')),
                ]);

                // Direct WordPress orders (planType === 'wordpress')
                let wpOrders: any[] = [];
                let ordersByKey: Record<string, any> = {};
                if (ordersSnap.exists()) {
                    const raw = ordersSnap.val() as Record<string, any>;
                    ordersByKey = raw;
                    const allOrders = Object.entries(raw).map(([key, val]) => ({ ...val, id: val.id || val.orderId || key }));
                    wpOrders = allOrders.filter((o: any) => o.planType === 'wordpress' && o.status === 'pending');
                }

                // Also surface pending WordPress services that have no matching WordPress order record.
                // This handles mixed-cart orders placed before the per-item order fix.
                const coveredSvcIds = new Set(wpOrders.map((o: any) => o.serviceId).filter(Boolean));
                if (servicesSnap.exists()) {
                    const svcRaw = servicesSnap.val() as Record<string, any>;
                    for (const [svcKey, svc] of Object.entries(svcRaw)) {
                        if ((svc.planType !== 'wordpress' && svc.type !== 'wp-hosting') || svc.status !== 'pending') continue;
                        const svcId = svc.id || svcKey;
                        if (coveredSvcIds.has(svcId)) continue;
                        // Look up the parent order for client info & order number
                        const parentOrder = svc.orderId ? (ordersByKey[svc.orderId] || null) : null;
                        const virtualOrder: any = {
                            id: `svc_order_${svcId}`,
                            orderNumber: parentOrder?.orderNumber || svc.invoiceNumber || '—',
                            planName: svc.planName || 'WordPress Hosting',
                            planType: 'wordpress',
                            productId: svc.productId || '',
                            wpPackageId: svc.wpPackageId || svc.productId || '',
                            price: svc.price || 0,
                            billingCycle: svc.billingCycle || 'monthly',
                            domain: svc.domain || '',
                            domainAction: 'use-existing',
                            status: 'pending',
                            serviceId: svcId,
                            clientId: svc.clientId || parentOrder?.clientId || '',
                            firstName: parentOrder?.firstName || svc.clientName?.split(' ')[0] || '',
                            lastName: parentOrder?.lastName || svc.clientName?.split(' ').slice(1).join(' ') || '',
                            email: parentOrder?.email || '',
                            invoiceId: svc.invoiceId || parentOrder?.invoiceId || '',
                            invoiceNumber: svc.invoiceNumber || parentOrder?.invoiceNumber || '',
                            parentOrderId: svc.orderId || '',
                            createdAt: svc.createdAt || 0,
                        };
                        wpOrders.push(virtualOrder);
                    }
                }

                wpOrders.sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
                setPendingOrders(wpOrders);
            } catch {
                setPendingOrders([]);
            }
        } catch (e: any) {
            setLoadError(e.message || 'Failed to load data');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchAll(); }, [fetchAll]);

    const resolveAlert = async (id: string) => {
        await apiCall(`/malware-alerts/${id}/resolve`, 'POST');
        setAlerts(a => a.filter(x => x.id !== id));
    };

    const quarantineSite = async (siteId: string) => {
        if (!confirm('Quarantine this site? It will be taken offline until you restore it.')) return;
        await apiCall(`/sites/${siteId}/quarantine`, 'POST');
        fetchAll();
    };

    const tabs: { id: WpTab; label: string; icon: string }[] = [
        { id: 'orders', label: pendingOrders.length > 0 ? `Pending Orders (${pendingOrders.length})` : 'Pending Orders', icon: 'fa-shopping-cart' },
        { id: 'overview', label: alerts.length > 0 ? `Overview (${alerts.length} alert${alerts.length > 1 ? 's' : ''})` : 'Overview', icon: alerts.length > 0 ? 'fa-exclamation-triangle' : 'fa-chart-bar' },
        { id: 'sites', label: `Sites (${sites.filter(s => s.status !== 'terminated').length})`, icon: 'fa-globe' },
        { id: 'packages', label: `Packages (${packages.length})`, icon: 'fa-box' },
        { id: 'servers', label: `Servers (${servers.length})`, icon: 'fa-server' },
    ];

    return (
        <div className="p-6 max-w-7xl mx-auto">
            <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center">
                    <i className="fab fa-wordpress text-white text-lg" />
                </div>
                <div>
                    <h1 className="text-xl font-bold text-gray-800">Managed WordPress Hosting</h1>
                    <p className="text-sm text-gray-500">{sites.filter(s => s.status === 'active').length} active sites across {servers.length} server(s)</p>
                </div>
                <button onClick={fetchAll} className="ml-auto px-4 py-2 bg-gray-100 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-200">
                    <i className="fas fa-sync-alt mr-2" /> Refresh
                </button>
            </div>

            <div className="flex flex-wrap gap-1 bg-gray-100 rounded-2xl p-1 mb-6 w-fit">
                {tabs.map(t => (
                    <button
                        key={t.id}
                        onClick={() => setTab(t.id)}
                        className={`px-5 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 ${
                            tab === t.id
                                ? t.id === 'orders' && pendingOrders.length > 0
                                    ? 'bg-yellow-500 text-white shadow-sm'
                                    : 'bg-white text-blue-600 shadow-sm'
                                : t.id === 'orders' && pendingOrders.length > 0
                                    ? 'text-yellow-700 bg-yellow-100 hover:bg-yellow-200'
                                    : 'text-gray-500 hover:text-gray-700'
                        }`}
                    >
                        <i className={`fas ${t.icon}`} /> {t.label}
                        {t.id === 'orders' && pendingOrders.length > 0 && tab !== 'orders' && (
                            <span className="w-5 h-5 bg-yellow-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center ml-0.5">
                                {pendingOrders.length}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {loading ? (
                <div className="text-center py-24 text-gray-400"><i className="fas fa-spinner fa-spin text-3xl" /></div>
            ) : loadError ? (
                <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-center">
                    <i className="fas fa-exclamation-circle text-red-500 text-2xl mb-3" />
                    <p className="text-red-700 font-semibold mb-1">Failed to load data</p>
                    <p className="text-red-600 text-sm mb-4">{loadError}</p>
                    <button onClick={fetchAll} className="px-4 py-2 bg-red-600 text-white rounded-xl text-sm font-medium hover:bg-red-700">
                        <i className="fas fa-sync-alt mr-2" /> Retry
                    </button>
                </div>
            ) : (
                <>
                    {tab === 'orders' && <PendingOrdersTab orders={pendingOrders} />}
                    {tab === 'overview' && <OverviewTab servers={servers} sites={sites} alerts={alerts} onResolve={resolveAlert} onQuarantine={quarantineSite} />}
                    {tab === 'sites' && <SitesTab sites={sites} servers={servers} packages={packages} onRefresh={fetchAll} />}
                    {tab === 'packages' && <PackagesTab packages={packages} onRefresh={fetchAll} />}
                    {tab === 'servers' && <ServersTab servers={servers} onRefresh={fetchAll} />}
                </>
            )}
        </div>
    );
};

export default WpHostingManager;

import React, { useState, useEffect, useCallback } from 'react';
import { auth } from '../../firebaseConfig';
import WpFileManager from './WpFileManager';

const API = '/api/wp-hosting/client';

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

type DetailTab = 'overview' | 'files' | 'database' | 'backups' | 'staging' | 'subdomains' | 'settings';

interface Props {
    site: any;
    packages: any[];
    onBack: () => void;
}

// ── DNS Setup Card ─────────────────────────────────────────────────────────────
// Shows the exact DNS records a user must add to point their domain to the server.
// `isSubdomain`: if true, shows the A record for just the subdomain label.
// `onDismiss`: if provided, renders a close button (used in the Overview banner).
function DnsSetupCard({
    domain, serverIp, isSubdomain = false, onDismiss,
}: {
    domain: string; serverIp?: string; isSubdomain?: boolean; onDismiss?: () => void;
}) {
    const ip = serverIp || '';
    const [copied, setCopied] = useState<string | null>(null);

    const copy = (val: string, key: string) => {
        navigator.clipboard?.writeText(val);
        setCopied(key);
        setTimeout(() => setCopied(null), 1500);
    };

    // For blog.example.com with base example.com → label is "blog"
    // Strip the root domain (last two parts) to get the subdomain label
    const parts = domain.split('.');
    const subLabel = isSubdomain
        ? parts.slice(0, parts.length - 2).join('.')   // handles multi-level e.g. test.blog.example.com → test.blog
        : null;

    const records: { type: string; name: string; value: string; note?: string }[] = isSubdomain
        ? [{ type: 'A', name: subLabel || domain, value: ip || '(your server IP)', note: 'subdomain only' }]
        : [
            { type: 'A', name: '@', value: ip || '(your server IP)', note: 'root domain' },
            { type: 'A', name: 'www', value: ip || '(your server IP)', note: 'www prefix' },
        ];

    return (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 relative">
            {onDismiss && (
                <button onClick={onDismiss} className="absolute top-3 right-3 text-blue-300 hover:text-blue-500 text-sm">
                    <i className="fas fa-times" />
                </button>
            )}

            <div className="flex items-center gap-2 mb-3 flex-wrap">
                <i className="fas fa-network-wired text-blue-500" />
                <span className="font-bold text-blue-800 text-sm">DNS Setup Required</span>
                <span className="text-xs text-blue-500 bg-blue-100 px-2 py-0.5 rounded-full font-mono">{domain}</span>
            </div>

            {/* Context-aware instructions */}
            {isSubdomain ? (
                <div className="text-xs text-blue-700 mb-3 space-y-1">
                    <p>
                        To make <strong>{domain}</strong> work, add the A record below.
                        You can do this in <strong>one</strong> of two places:
                    </p>
                    <ul className="list-disc list-inside space-y-0.5 text-blue-600 ml-1">
                        <li><strong>At your domain registrar</strong> (Namecheap, GoDaddy, Cloudflare, etc.) — set the <em>Host</em> field to <code className="font-mono bg-blue-100 px-1 rounded">{subLabel || domain}</code></li>
                        <li><strong>In cPanel → Zone Editor</strong> of the parent domain — add a sub-record for <code className="font-mono bg-blue-100 px-1 rounded">{domain}</code></li>
                    </ul>
                </div>
            ) : (
                <p className="text-xs text-blue-700 mb-3">
                    Log in to your domain registrar (e.g. Namecheap, GoDaddy, Cloudflare) and add the two A records below to point <strong>{domain}</strong> to this server.
                </p>
            )}

            {/* Server IP callout */}
            {ip ? (
                <div className="flex items-center gap-2 mb-3 bg-white border border-blue-200 rounded-xl px-3 py-2">
                    <i className="fas fa-server text-blue-400 text-xs flex-shrink-0" />
                    <span className="text-xs text-gray-500">Server IP</span>
                    <code className="font-mono text-sm font-bold text-gray-800 flex-1">{ip}</code>
                    <button
                        onClick={() => copy(ip, 'ip-top')}
                        className="text-blue-400 hover:text-blue-600"
                        title="Copy IP"
                    >
                        <i className={`fas ${copied === 'ip-top' ? 'fa-check text-green-500' : 'fa-copy'} text-xs`} />
                    </button>
                </div>
            ) : (
                <div className="flex items-center gap-2 mb-3 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-xs text-amber-700">
                    <i className="fas fa-exclamation-triangle text-amber-500 flex-shrink-0" />
                    Server IP not yet assigned — check back once provisioning completes.
                </div>
            )}

            {/* Records table */}
            <div className="bg-white rounded-xl overflow-hidden border border-blue-100 mb-3">
                <table className="w-full text-xs">
                    <thead>
                        <tr className="bg-blue-50">
                            <th className="text-left px-3 py-2 text-blue-600 font-semibold w-12">Type</th>
                            <th className="text-left px-3 py-2 text-blue-600 font-semibold">Name / Host</th>
                            <th className="text-left px-3 py-2 text-blue-600 font-semibold">Value / Points to</th>
                            <th className="w-8 px-2 py-2" />
                        </tr>
                    </thead>
                    <tbody>
                        {records.map((rec, i) => (
                            <tr key={i} className={i > 0 ? 'border-t border-blue-50' : ''}>
                                <td className="px-3 py-2.5">
                                    <span className="bg-green-100 text-green-700 px-1.5 py-0.5 rounded font-bold">{rec.type}</span>
                                </td>
                                <td className="px-3 py-2.5">
                                    <div className="flex items-center gap-1.5">
                                        <code className="font-mono text-gray-800 font-semibold">{rec.name}</code>
                                        {rec.note && <span className="text-gray-400 text-[10px]">({rec.note})</span>}
                                        <button
                                            onClick={() => copy(rec.name, `name-${i}`)}
                                            className="text-blue-300 hover:text-blue-500 ml-1"
                                            title="Copy name"
                                        >
                                            <i className={`fas ${copied === `name-${i}` ? 'fa-check text-green-500' : 'fa-copy'} text-[10px]`} />
                                        </button>
                                    </div>
                                </td>
                                <td className="px-3 py-2.5">
                                    <div className="flex items-center gap-1.5">
                                        <code className="font-mono text-gray-800">{rec.value}</code>
                                        {ip && (
                                            <button
                                                onClick={() => copy(rec.value, `val-${i}`)}
                                                className="text-blue-300 hover:text-blue-500 ml-1"
                                                title="Copy IP"
                                            >
                                                <i className={`fas ${copied === `val-${i}` ? 'fa-check text-green-500' : 'fa-copy'} text-[10px]`} />
                                            </button>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="space-y-2">
                <div className="flex items-start gap-2 text-xs text-blue-500">
                    <i className="fas fa-info-circle mt-0.5 flex-shrink-0" />
                    <span>Set TTL to <strong>300</strong> (5 minutes) or the lowest value available. DNS changes usually propagate within minutes, but can take up to 48 hours worldwide.</span>
                </div>
                <div className="flex items-start gap-2 text-xs text-blue-500">
                    <i className="fas fa-shield-alt mt-0.5 flex-shrink-0" />
                    <span>Once your domain is pointing to this server, go to the <strong>Overview</strong> tab and click <strong>Install SSL</strong> to enable HTTPS on your site.</span>
                </div>
            </div>
        </div>
    );
}

// Dismissible DNS banner shown in the Overview tab.
// Dismiss state is persisted to localStorage so it survives page refreshes.
function DnsOverviewBanner({ site }: { site: any }) {
    const lsKey = `dns-dismissed-${site.id}`;
    const [dismissed, setDismissed] = useState(() => {
        try { return localStorage.getItem(lsKey) === '1'; } catch { return false; }
    });

    if (dismissed || !site.serverIp) return null;

    return (
        <DnsSetupCard
            domain={site.domain}
            serverIp={site.serverIp}
            onDismiss={() => {
                try { localStorage.setItem(lsKey, '1'); } catch {}
                setDismissed(true);
            }}
        />
    );
}

// ── Database Tab ───────────────────────────────────────────────────────────────
function DatabaseTab({ site, credentials }: { site: any; credentials: any }) {
    const [showPass, setShowPass] = useState(false);
    const [adminerLoading, setAdminerLoading] = useState(false);
    const [subdomains, setSubdomains] = useState<any[]>([]);
    const [subAdminerLoading, setSubAdminerLoading] = useState<{ [id: string]: boolean }>({});
    const [subShowPass, setSubShowPass] = useState<{ [id: string]: boolean }>({});

    useEffect(() => {
        authFetch(`/sites/${site.id}/subdomains`).then(r => {
            if (r.success) setSubdomains((r.subdomains || []).filter((s: any) => s.hasWordPress && s.dbName));
        }).catch(() => {});
    }, [site.id]);

    const openAdminer = async () => {
        setAdminerLoading(true);
        const r = await authFetch(`/sites/${site.id}/adminer-login`, 'POST');
        setAdminerLoading(false);
        if (r.loginUrl) {
            window.open(r.loginUrl, '_blank');
        } else {
            alert('Could not generate Adminer login. Please check that your site is active.');
        }
    };

    const openSubAdminer = async (sub: any) => {
        setSubAdminerLoading(p => ({ ...p, [sub.id]: true }));
        const r = await authFetch(`/sites/${site.id}/subdomains/${sub.id}/adminer-login`, 'POST');
        setSubAdminerLoading(p => ({ ...p, [sub.id]: false }));
        if (r.loginUrl) {
            window.open(r.loginUrl, '_blank');
        } else {
            alert('Could not generate Adminer login for this subdomain.');
        }
    };

    if (!credentials) {
        return (
            <div className="text-center py-16 text-gray-400">
                <i className="fas fa-database text-4xl mb-3" />
                <p>Credentials not available yet. Site may still be provisioning.</p>
            </div>
        );
    }

    return (
        <div className="space-y-5 max-w-xl">
            {/* ── Main site database ── */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <div className="flex items-center gap-2 mb-4">
                    <i className="fas fa-database text-primary" />
                    <h3 className="font-bold text-gray-800">Main Site Database</h3>
                    <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full font-mono">{site.domain}</span>
                </div>
                <div className="space-y-3">
                    {[
                        { label: 'Host', value: '127.0.0.1' },
                        { label: 'Database Name', value: credentials.dbName },
                        { label: 'Username', value: credentials.dbUser },
                    ].map(({ label, value }) => (
                        <div key={label} className="flex items-center justify-between">
                            <span className="text-sm text-gray-500 w-32">{label}</span>
                            <code className="text-sm bg-gray-50 px-3 py-1.5 rounded-lg font-mono flex-1 text-gray-800">{value}</code>
                            <button onClick={() => navigator.clipboard?.writeText(value)} className="ml-2 text-gray-400 hover:text-primary text-xs px-2">
                                <i className="fas fa-copy" />
                            </button>
                        </div>
                    ))}
                    <div className="flex items-center justify-between">
                        <span className="text-sm text-gray-500 w-32">Password</span>
                        <code className="text-sm bg-gray-50 px-3 py-1.5 rounded-lg font-mono flex-1 text-gray-800">
                            {showPass ? credentials.dbPassword : '••••••••••••'}
                        </code>
                        <button onClick={() => setShowPass(p => !p)} className="ml-2 text-gray-400 hover:text-primary text-xs px-2">
                            <i className={`fas ${showPass ? 'fa-eye-slash' : 'fa-eye'}`} />
                        </button>
                        {showPass && (
                            <button onClick={() => navigator.clipboard?.writeText(credentials.dbPassword)} className="ml-1 text-gray-400 hover:text-primary text-xs px-2">
                                <i className="fas fa-copy" />
                            </button>
                        )}
                    </div>
                </div>
                <div className="mt-4 pt-4 border-t border-gray-100">
                    <button
                        onClick={openAdminer}
                        disabled={adminerLoading}
                        className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark disabled:opacity-50 flex items-center gap-2"
                    >
                        <i className="fas fa-external-link-alt" /> {adminerLoading ? 'Generating link...' : 'Open Database Manager'}
                    </button>
                </div>
            </div>

            {/* ── Subdomain databases ── */}
            {subdomains.length > 0 && (
                <div className="space-y-3">
                    <h3 className="font-bold text-gray-700 text-sm flex items-center gap-2">
                        <i className="fas fa-sitemap text-gray-400" /> Subdomain Databases
                    </h3>
                    {subdomains.map(sub => (
                        <div key={sub.id} className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                            <div className="flex items-center gap-2 mb-3">
                                <i className="fab fa-wordpress text-primary text-sm" />
                                <span className="font-semibold text-gray-800 text-sm">{sub.fullDomain}</span>
                            </div>
                            <div className="space-y-2 mb-4">
                                {[
                                    { label: 'Database', value: sub.dbName },
                                    { label: 'Username', value: sub.dbUser || '—' },
                                ].map(({ label, value }) => (
                                    <div key={label} className="flex items-center justify-between">
                                        <span className="text-xs text-gray-500 w-24">{label}</span>
                                        <code className="text-xs bg-gray-50 px-2 py-1 rounded-lg font-mono flex-1 text-gray-800">{value}</code>
                                        {value !== '—' && (
                                            <button onClick={() => navigator.clipboard?.writeText(value)} className="ml-2 text-gray-400 hover:text-primary text-xs px-2">
                                                <i className="fas fa-copy" />
                                            </button>
                                        )}
                                    </div>
                                ))}
                                {sub.dbPass && (
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs text-gray-500 w-24">Password</span>
                                        <code className="text-xs bg-gray-50 px-2 py-1 rounded-lg font-mono flex-1 text-gray-800">
                                            {subShowPass[sub.id] ? sub.dbPass : '••••••••••••'}
                                        </code>
                                        <button onClick={() => setSubShowPass(p => ({ ...p, [sub.id]: !p[sub.id] }))} className="ml-2 text-gray-400 hover:text-primary text-xs px-2">
                                            <i className={`fas ${subShowPass[sub.id] ? 'fa-eye-slash' : 'fa-eye'}`} />
                                        </button>
                                        {subShowPass[sub.id] && (
                                            <button onClick={() => navigator.clipboard?.writeText(sub.dbPass)} className="ml-1 text-gray-400 hover:text-primary text-xs px-2">
                                                <i className="fas fa-copy" />
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                            <button
                                onClick={() => openSubAdminer(sub)}
                                disabled={subAdminerLoading[sub.id]}
                                className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold hover:bg-primaryDark disabled:opacity-50 flex items-center gap-2"
                            >
                                <i className="fas fa-external-link-alt" />
                                {subAdminerLoading[sub.id] ? 'Generating link...' : 'Open Database Manager'}
                            </button>
                        </div>
                    ))}
                </div>
            )}

            {/* ── External connection info ── */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <h3 className="font-bold text-gray-800 mb-3">External Connection</h3>
                <p className="text-sm text-gray-500 mb-3">Use these details in TablePlus, HeidiSQL, or other database clients.</p>
                <div className="bg-gray-50 rounded-xl p-4 font-mono text-xs text-gray-600 space-y-1">
                    <div>Host: 127.0.0.1 (via SSH tunnel)</div>
                    <div>Port: 3306</div>
                    <div>Database: {credentials.dbName}</div>
                    <div>User: {credentials.dbUser}</div>
                    <div>SSH Host: {site.serverIp || 'your-server-ip'}</div>
                    <div>SSH User: {credentials.sftpUser}</div>
                </div>
            </div>
        </div>
    );
}

// ── Backups Tab ────────────────────────────────────────────────────────────────
function BackupsTab({ site, pkg }: { site: any; pkg: any }) {
    const [backups, setBackups] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [restoring, setRestoring] = useState<string | null>(null);
    const [msg, setMsg] = useState('');

    const fetchBackups = useCallback(async () => {
        setLoading(true);
        const r = await authFetch(`/sites/${site.id}/backups`);
        setBackups(r.backups || []);
        setLoading(false);
    }, [site.id]);

    useEffect(() => { fetchBackups(); }, [fetchBackups]);

    const createBackup = async () => {
        setCreating(true);
        setMsg('Creating backup... this may take a minute.');
        const r = await authFetch(`/sites/${site.id}/backup`, 'POST');
        setCreating(false);
        if (r.success) {
            setMsg('Backup created successfully!');
            fetchBackups();
        } else {
            setMsg(`Backup failed: ${r.error || 'Unknown error'}`);
        }
    };

    const restore = async (backupFile: string) => {
        if (!confirm(`Restore from ${backupFile}? This will overwrite your current site files and database.`)) return;
        setRestoring(backupFile);
        setMsg('Restoring backup... do not close this page.');
        const r = await authFetch(`/sites/${site.id}/restore`, 'POST', { backupFile });
        setRestoring(null);
        setMsg(r.success ? 'Restore completed successfully!' : `Restore failed: ${r.error}`);
    };

    return (
        <div className="space-y-5">
            <div className="flex items-center justify-between">
                <div>
                    <h3 className="font-bold text-gray-800">Site Backups</h3>
                    <p className="text-sm text-gray-500">Retention: {pkg?.backupDays || 7} days</p>
                </div>
                <button
                    onClick={createBackup}
                    disabled={creating}
                    className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark disabled:opacity-50"
                >
                    <i className="fas fa-save mr-2" /> {creating ? 'Creating...' : 'Backup Now'}
                </button>
            </div>

            {msg && (
                <div className={`p-3 rounded-xl text-sm ${msg.includes('failed') || msg.includes('Failed') ? 'bg-red-50 text-red-600' : 'bg-green-50 text-primary'}`}>
                    {msg}
                </div>
            )}

            {loading ? (
                <div className="text-center py-12 text-gray-400"><i className="fas fa-spinner fa-spin" /></div>
            ) : backups.length === 0 ? (
                <div className="text-center py-16 bg-white rounded-2xl border border-dashed border-gray-200">
                    <i className="fas fa-archive text-4xl text-gray-200 mb-3" />
                    <p className="text-gray-400">No backups yet. Daily backups will appear here automatically.</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-gray-100">
                                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Backup File</th>
                                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Date</th>
                                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Size</th>
                                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {backups.map((b: any) => (
                                <tr key={b.name} className="border-b border-gray-50 hover:bg-gray-50">
                                    <td className="px-5 py-3 font-mono text-xs text-gray-600">{b.name}</td>
                                    <td className="px-5 py-3 text-gray-500">{b.date}</td>
                                    <td className="px-5 py-3 text-gray-500">{b.size}</td>
                                    <td className="px-5 py-3">
                                        <button
                                            onClick={() => restore(b.name)}
                                            disabled={!!restoring}
                                            className="px-3 py-1.5 bg-yellow-100 text-yellow-700 rounded-lg text-xs font-medium hover:bg-yellow-200 disabled:opacity-50"
                                        >
                                            {restoring === b.name ? 'Restoring...' : 'Restore'}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

// ── Subdomains Tab ─────────────────────────────────────────────────────────────
const ACTIVE_SUB_STATUSES = new Set(['pending', 'deleting', 'installing-wp']);

function SubdomainsTab({ site }: { site: any }) {
    const [subdomains, setSubdomains] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [newSub, setNewSub] = useState('');
    const [creating, setCreating] = useState(false);
    const [createErr, setCreateErr] = useState('');
    const [showWp, setShowWp] = useState<{ [id: string]: boolean }>({});
    const [showPass, setShowPass] = useState<{ [id: string]: boolean }>({});
    const [syncing, setSyncing] = useState<{ [id: string]: boolean }>({});
    const [showDns, setShowDns] = useState<{ [id: string]: boolean }>({});

    const load = async (silent = false) => {
        if (!silent) setLoading(true);
        const r = await authFetch(`/sites/${site.id}/subdomains`);
        if (!silent) setLoading(false);
        if (r.success) setSubdomains(r.subdomains || []);
    };

    // Auto-poll every 5 seconds when any subdomain is in a transient state
    useEffect(() => {
        load();
    }, [site.id]);

    useEffect(() => {
        const hasInProgress = subdomains.some(s => ACTIVE_SUB_STATUSES.has(s.status));
        if (!hasInProgress) return;
        const timer = setInterval(() => load(true), 5000);
        return () => clearInterval(timer);
    }, [subdomains]);

    const create = async () => {
        const name = newSub.trim().toLowerCase();
        if (!name) return;
        setCreateErr('');
        setCreating(true);
        const r = await authFetch(`/sites/${site.id}/subdomains`, 'POST', { subdomain: name });
        setCreating(false);
        if (r.success) { setNewSub(''); load(); }
        else setCreateErr(r.error || 'Failed to create subdomain');
    };

    const del = async (sub: any) => {
        if (!confirm(`Delete subdomain ${sub.fullDomain}? This will remove the files too.`)) return;
        const r = await authFetch(`/sites/${site.id}/subdomains/${sub.id}`, 'DELETE');
        if (r.success) load();
        else alert(r.error || 'Delete failed');
    };

    const installWp = async (sub: any) => {
        const r = await authFetch(`/sites/${site.id}/subdomains/${sub.id}/install-wp`, 'POST');
        if (r.success) load();
        else alert(r.error || 'WordPress install failed');
    };

    const syncWp = async (sub: any) => {
        setSyncing(p => ({ ...p, [sub.id]: true }));
        const r = await authFetch(`/sites/${site.id}/subdomains/${sub.id}/sync-wp-status`, 'POST');
        setSyncing(p => ({ ...p, [sub.id]: false }));
        if (r.success) {
            if (r.installed) load();
            else alert('No WordPress installation detected at this subdomain.');
        } else {
            alert(r.error || 'Sync failed');
        }
    };

    const statusBadge = (status: string) => {
        const map: any = {
            active: 'bg-green-100 text-green-700',
            pending: 'bg-yellow-100 text-yellow-700',
            deleting: 'bg-orange-100 text-orange-700',
            error: 'bg-red-100 text-red-700',
            'installing-wp': 'bg-green-100 text-primary',
        };
        return map[status] || 'bg-gray-100 text-gray-600';
    };

    const statusLabel = (status: string) => {
        const labels: any = {
            active: 'Active',
            pending: 'Creating…',
            deleting: 'Deleting…',
            error: 'Error',
            'installing-wp': 'Installing WordPress…',
        };
        return labels[status] || status;
    };

    return (
        <div className="space-y-4">
            {/* Create new subdomain */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <h3 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
                    <i className="fas fa-plus-circle text-primary" /> Create Subdomain
                </h3>
                <div className="flex gap-2 items-center">
                    <div className="flex-1 flex items-center border border-gray-200 rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-primary/40">
                        <input
                            type="text"
                            value={newSub}
                            onChange={e => setNewSub(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                            placeholder="blog"
                            className="flex-1 px-3 py-2 text-sm outline-none"
                            onKeyDown={e => e.key === 'Enter' && create()}
                        />
                        <span className="bg-gray-50 px-3 py-2 text-sm text-gray-500 border-l border-gray-200">.{site.domain}</span>
                    </div>
                    <button
                        onClick={create}
                        disabled={creating || !newSub.trim()}
                        className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark disabled:opacity-50 flex items-center gap-2"
                    >
                        {creating ? <><i className="fas fa-spinner fa-spin" /> Creating...</> : <><i className="fas fa-plus" /> Create</>}
                    </button>
                </div>
                {createErr && <p className="mt-2 text-sm text-red-600"><i className="fas fa-exclamation-circle mr-1" />{createErr}</p>}
                <p className="mt-2 text-xs text-gray-400">Use letters, numbers, and hyphens only. SSL will be auto-provisioned.</p>
            </div>

            {/* Subdomains list */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <h3 className="font-bold text-gray-800 mb-4 flex items-center gap-2">
                    <i className="fas fa-sitemap text-gray-400" /> Subdomains
                    {subdomains.some(s => ACTIVE_SUB_STATUSES.has(s.status)) && (
                        <span className="text-xs bg-green-100 text-primary px-2 py-0.5 rounded-full flex items-center gap-1">
                            <i className="fas fa-spinner fa-spin text-xs" /> Updating…
                        </span>
                    )}
                </h3>
                {loading ? (
                    <div className="text-center py-8 text-gray-400"><i className="fas fa-spinner fa-spin mr-2" />Loading...</div>
                ) : subdomains.length === 0 ? (
                    <div className="text-center py-8 text-gray-400">
                        <i className="fas fa-sitemap text-4xl mb-3 block opacity-30" />
                        <p>No subdomains yet. Create your first one above.</p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {subdomains.map(sub => {
                            const inProgress = ACTIVE_SUB_STATUSES.has(sub.status);
                            return (
                                <div key={sub.id} className={`border rounded-xl p-4 transition-opacity ${inProgress ? 'border-green-100 bg-green-50/30' : 'border-gray-100'}`}>
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <i className={`fas ${sub.hasWordPress ? 'fa-wordpress text-primary' : inProgress ? 'fa-spinner fa-spin text-primary' : 'fa-globe text-gray-400'}`} />
                                            <div className="min-w-0">
                                                <p className="font-semibold text-gray-800 truncate">{sub.fullDomain}</p>
                                                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${statusBadge(sub.status)}`}>
                                                    {statusLabel(sub.status)}
                                                </span>
                                                {sub.status === 'error' && sub.errorMsg && (
                                                    <p className="text-xs text-red-500 mt-1 font-mono break-all max-w-xs">{sub.errorMsg}</p>
                                                )}
                                                {!sub.hasWordPress && sub.installError && (
                                                    <p className="text-xs text-orange-500 mt-1 break-all max-w-xs">
                                                        <i className="fas fa-exclamation-triangle mr-1" />WP install failed: {sub.installError}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 flex-shrink-0">
                                            {!inProgress && (
                                                <a href={`https://${sub.fullDomain}`} target="_blank" rel="noreferrer"
                                                    className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-xs font-medium hover:bg-gray-200">
                                                    <i className="fas fa-external-link-alt mr-1" /> Open
                                                </a>
                                            )}
                                            {!sub.hasWordPress && sub.status === 'active' && (
                                                <>
                                                    <button
                                                        onClick={() => installWp(sub)}
                                                        className="px-3 py-1.5 bg-green-50 text-primary rounded-lg text-xs font-medium hover:bg-green-100 flex items-center gap-1"
                                                    >
                                                        <i className="fab fa-wordpress" /> Install WP
                                                    </button>
                                                    <button
                                                        onClick={() => syncWp(sub)}
                                                        disabled={syncing[sub.id]}
                                                        title="Detect WP — checks if WordPress is already installed on this subdomain"
                                                        className="px-2.5 py-1.5 bg-gray-100 text-gray-600 rounded-lg text-xs font-medium hover:bg-gray-200 disabled:opacity-50 flex items-center gap-1"
                                                    >
                                                        <i className={`fas ${syncing[sub.id] ? 'fa-spinner fa-spin' : 'fa-sync-alt'}`} />
                                                        {syncing[sub.id] ? 'Checking…' : 'Detect WP'}
                                                    </button>
                                                </>
                                            )}
                                            {sub.hasWordPress && sub.wpAdminUrl && (
                                                <button
                                                    onClick={() => setShowWp(p => ({ ...p, [sub.id]: !p[sub.id] }))}
                                                    className="px-3 py-1.5 bg-green-50 text-primary rounded-lg text-xs font-medium hover:bg-green-100"
                                                >
                                                    <i className="fab fa-wordpress mr-1" /> WP Info
                                                </button>
                                            )}
                                            {sub.status === 'active' && (
                                                <button
                                                    onClick={() => setShowDns(p => ({ ...p, [sub.id]: !p[sub.id] }))}
                                                    title="DNS Setup"
                                                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors flex items-center gap-1 ${
                                                        showDns[sub.id]
                                                            ? 'bg-blue-100 text-blue-700 border-blue-200'
                                                            : 'bg-white text-gray-500 border-gray-200 hover:bg-blue-50 hover:text-blue-600'
                                                    }`}
                                                >
                                                    <i className="fas fa-network-wired" /> DNS
                                                </button>
                                            )}
                                            {!inProgress && (
                                                <button
                                                    onClick={() => del(sub)}
                                                    className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs font-medium hover:bg-red-100"
                                                >
                                                    <i className="fas fa-trash" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    {showWp[sub.id] && sub.hasWordPress && (
                                        <div className="mt-3 pt-3 border-t border-gray-100 bg-green-50/50 rounded-xl p-3 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs text-gray-500">WP Admin URL</span>
                                                <a href={sub.wpAdminUrl} target="_blank" rel="noreferrer"
                                                    className="text-xs text-primary hover:underline font-medium">{sub.wpAdminUrl}</a>
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs text-gray-500">Username</span>
                                                <span className="text-xs font-mono bg-white px-2 py-0.5 rounded border border-gray-200">{sub.wpAdminUser || 'admin'}</span>
                                            </div>
                                            {sub.wpAdminPassword && (
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs text-gray-500">Password</span>
                                                    <div className="flex items-center gap-1">
                                                        <span className="text-xs font-mono bg-white px-2 py-0.5 rounded border border-gray-200">
                                                            {showPass[sub.id] ? sub.wpAdminPassword : '••••••••'}
                                                        </span>
                                                        <button onClick={() => setShowPass(p => ({ ...p, [sub.id]: !p[sub.id] }))}
                                                            className="text-gray-400 hover:text-gray-600 text-xs">
                                                            <i className={`fas ${showPass[sub.id] ? 'fa-eye-slash' : 'fa-eye'}`} />
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                    {/* DNS setup panel — toggled by the DNS button */}
                                    {showDns[sub.id] && sub.status === 'active' && (
                                        <div className="mt-3">
                                            <DnsSetupCard
                                                domain={sub.fullDomain}
                                                serverIp={site.serverIp}
                                                isSubdomain
                                            />
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

// ── Staging Tab ────────────────────────────────────────────────────────────────
function StagingTab({ site, pkg }: { site: any; pkg: any }) {
    const [loading, setLoading] = useState(false);
    const [msg, setMsg] = useState('');
    const [stagingInfo, setStagingInfo] = useState(site.staging || {});

    if (!pkg?.staging) {
        return (
            <div className="text-center py-16 bg-white rounded-2xl border border-gray-100">
                <i className="fas fa-flask text-4xl text-gray-200 mb-3" />
                <h3 className="font-bold text-gray-600 mb-2">Staging Not Available</h3>
                <p className="text-gray-400 text-sm">Staging is available on Business and Agency plans.</p>
                <a href="/client-area?tab=services" className="mt-4 inline-block px-5 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark">Upgrade Plan</a>
            </div>
        );
    }

    const createStaging = async () => {
        if (!confirm('Create a staging copy of your site? This may take 1–2 minutes.')) return;
        setLoading(true);
        setMsg('Creating staging environment...');
        const r = await authFetch(`/sites/${site.id}/staging/create`, 'POST');
        setLoading(false);
        if (r.success) {
            setMsg('Staging created! ' + (r.stagingUrl || ''));
            setStagingInfo({ exists: true, url: r.stagingUrl, createdAt: new Date().toISOString() });
        } else {
            setMsg(`Failed: ${r.error}`);
        }
    };

    const pushToLive = async () => {
        if (!confirm('Push staging to live? This will overwrite your live site files and database with staging content. This cannot be undone.')) return;
        setLoading(true);
        setMsg('Pushing staging to live...');
        const r = await authFetch(`/sites/${site.id}/staging/push`, 'POST');
        setLoading(false);
        setMsg(r.success ? 'Staging pushed to live successfully!' : `Failed: ${r.error}`);
        if (r.success) {
            setStagingInfo((p: any) => ({ ...p, lastPushedAt: new Date().toISOString() }));
        }
    };

    return (
        <div className="space-y-5 max-w-xl">
            {msg && (
                <div className={`p-3 rounded-xl text-sm ${msg.startsWith('Failed') ? 'bg-red-50 text-red-600' : 'bg-green-50 text-primary'}`}>{msg}</div>
            )}

            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <div className="flex items-start justify-between mb-4">
                    <div>
                        <h3 className="font-bold text-gray-800">Staging Environment</h3>
                        <p className="text-sm text-gray-500 mt-1">
                            {stagingInfo.exists
                                ? `Your staging site is at staging-${site.domain.replace(/\./g, '-')}.eccohost.com`
                                : 'No staging site exists yet.'}
                        </p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${stagingInfo.exists ? 'bg-purple-100 text-purple-700' : 'bg-gray-100 text-gray-500'}`}>
                        {stagingInfo.exists ? 'Active' : 'Not Created'}
                    </span>
                </div>

                {stagingInfo.exists ? (
                    <div className="space-y-3">
                        {stagingInfo.createdAt && (
                            <p className="text-xs text-gray-400">Created: {new Date(stagingInfo.createdAt).toLocaleString()}</p>
                        )}
                        {stagingInfo.lastPushedAt && (
                            <p className="text-xs text-gray-400">Last pushed: {new Date(stagingInfo.lastPushedAt).toLocaleString()}</p>
                        )}
                        <div className="flex gap-3">
                            {stagingInfo.url && (
                                <a href={stagingInfo.url} target="_blank" rel="noreferrer"
                                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-xl text-sm font-bold hover:bg-purple-700">
                                    <i className="fas fa-external-link-alt" /> Open Staging
                                </a>
                            )}
                            <button
                                onClick={pushToLive}
                                disabled={loading}
                                className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-red-600 text-white rounded-xl text-sm font-bold hover:bg-red-700 disabled:opacity-50"
                            >
                                <i className="fas fa-upload" /> {loading ? 'Pushing...' : 'Push to Live'}
                            </button>
                        </div>
                        <p className="text-xs text-red-500">Warning: Pushing to live will overwrite your live site. Make sure you have a backup first.</p>
                    </div>
                ) : (
                    <button
                        onClick={createStaging}
                        disabled={loading}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 text-white rounded-xl text-sm font-bold hover:bg-purple-700 disabled:opacity-50"
                    >
                        <i className="fas fa-flask" /> {loading ? 'Creating...' : 'Create Staging Site'}
                    </button>
                )}
            </div>
        </div>
    );
}

// ── Settings Tab ───────────────────────────────────────────────────────────────
function SettingsTab({ site, credentials, onDeleted }: { site: any; credentials: any; onDeleted: () => void }) {
    const [showSftpPass, setShowSftpPass] = useState(false);
    const [showWpPass, setShowWpPass] = useState(false);
    const [phpVersion, setPhpVersion] = useState(site.phpVersion || '8.2');
    const [changingPhp, setChangingPhp] = useState(false);
    const [resetLoading, setResetLoading] = useState(false);
    const [newWpPass, setNewWpPass] = useState('');
    const [resetResult, setResetResult] = useState('');
    const [deleteConfirm, setDeleteConfirm] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [msg, setMsg] = useState('');

    const changePhp = async () => {
        setChangingPhp(true);
        setMsg('');
        const r = await authFetch(`/sites/${site.id}/change-php`, 'POST', { phpVersion });
        setChangingPhp(false);
        setMsg(r.success ? `PHP version changed to ${phpVersion}!` : `Failed: ${r.error}`);
    };

    const resetWpPass = async () => {
        setResetLoading(true);
        setResetResult('');
        const r = await authFetch(`/sites/${site.id}/reset-wp-password`, 'POST', { newPassword: newWpPass || undefined });
        setResetLoading(false);
        if (r.success) {
            setResetResult(`New password: ${r.newPassword}`);
            setNewWpPass('');
        } else {
            setResetResult(`Failed: ${r.error}`);
        }
    };

    const deleteSite = async () => {
        if (deleteConfirm !== site.domain) return;
        setDeleting(true);
        const r = await authFetch(`/sites/${site.id}`, 'DELETE', { confirmDomain: deleteConfirm });
        setDeleting(false);
        if (r.success) {
            onDeleted();
        } else {
            setMsg(`Delete failed: ${r.error}`);
        }
    };

    return (
        <div className="space-y-5 max-w-xl">
            {msg && <div className={`p-3 rounded-xl text-sm ${msg.includes('Failed') || msg.includes('failed') ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'}`}>{msg}</div>}

            {credentials && (
                <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                    <h3 className="font-bold text-gray-800 mb-4">SFTP Access</h3>
                    <div className="space-y-2 text-sm">
                        {[
                            { label: 'Host', value: site.serverIp || 'see credentials' },
                            { label: 'Port', value: '22' },
                            { label: 'Username', value: credentials.sftpUser },
                        ].map(({ label, value }) => (
                            <div key={label} className="flex items-center justify-between">
                                <span className="text-gray-500 w-24">{label}</span>
                                <code className="bg-gray-50 px-3 py-1 rounded-lg font-mono text-xs text-gray-800 flex-1">{value}</code>
                                <button onClick={() => navigator.clipboard?.writeText(value)} className="ml-2 text-gray-400 hover:text-primary text-xs px-1"><i className="fas fa-copy" /></button>
                            </div>
                        ))}
                        <div className="flex items-center justify-between">
                            <span className="text-gray-500 w-24">Password</span>
                            <code className="bg-gray-50 px-3 py-1 rounded-lg font-mono text-xs text-gray-800 flex-1">
                                {showSftpPass ? credentials.sftpPassword : '••••••••••••'}
                            </code>
                            <button onClick={() => setShowSftpPass(p => !p)} className="ml-2 text-gray-400 hover:text-primary text-xs px-1"><i className={`fas ${showSftpPass ? 'fa-eye-slash' : 'fa-eye'}`} /></button>
                        </div>
                    </div>
                </div>
            )}

            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <h3 className="font-bold text-gray-800 mb-3">PHP Version</h3>
                <div className="flex gap-3">
                    <select
                        value={phpVersion}
                        onChange={e => setPhpVersion(e.target.value)}
                        className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
                    >
                        <option value="8.2">PHP 8.2 (Recommended)</option>
                        <option value="8.1">PHP 8.1</option>
                    </select>
                    <button
                        onClick={changePhp}
                        disabled={changingPhp || phpVersion === site.phpVersion}
                        className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark disabled:opacity-50"
                    >
                        {changingPhp ? 'Changing...' : 'Apply'}
                    </button>
                </div>
            </div>

            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <h3 className="font-bold text-gray-800 mb-3">Reset WordPress Password</h3>
                <div className="flex gap-3">
                    <input
                        type="text"
                        placeholder="New password (leave blank to auto-generate)"
                        value={newWpPass}
                        onChange={e => setNewWpPass(e.target.value)}
                        className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                    <button
                        onClick={resetWpPass}
                        disabled={resetLoading}
                        className="px-4 py-2 bg-yellow-500 text-white rounded-xl text-sm font-bold hover:bg-yellow-600 disabled:opacity-50"
                    >
                        {resetLoading ? 'Resetting...' : 'Reset'}
                    </button>
                </div>
                {resetResult && (
                    <div className={`mt-3 p-3 rounded-xl text-sm font-mono ${resetResult.startsWith('Failed') ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-700'}`}>
                        {resetResult}
                    </div>
                )}
            </div>

            <div className="bg-red-50 border border-red-200 rounded-2xl p-5">
                <h3 className="font-bold text-red-700 mb-2">Delete Site</h3>
                <p className="text-sm text-red-600 mb-4">
                    This permanently deletes all files, the database, and all backups. This cannot be undone.
                </p>
                <p className="text-sm text-red-600 mb-3">Type <strong>{site.domain}</strong> to confirm:</p>
                <div className="flex gap-3">
                    <input
                        type="text"
                        placeholder={site.domain}
                        value={deleteConfirm}
                        onChange={e => setDeleteConfirm(e.target.value)}
                        className="flex-1 px-3 py-2 border border-red-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500 bg-white"
                    />
                    <button
                        onClick={deleteSite}
                        disabled={deleteConfirm !== site.domain || deleting}
                        className="px-4 py-2 bg-red-600 text-white rounded-xl text-sm font-bold hover:bg-red-700 disabled:opacity-50"
                    >
                        {deleting ? 'Deleting...' : 'Delete Site'}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ── WP Admin Auto-Login Button ─────────────────────────────────────────────────
function WpAdminButton({ site }: { site: any }) {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const handleClick = async () => {
        setLoading(true);
        setError('');
        try {
            const r = await authFetch(`/sites/${site.id}/wp-login-url`, 'POST');
            if (r.loginUrl) {
                window.open(r.loginUrl, '_blank');
            } else {
                setError(r.error || 'Could not generate login link. Try again.');
            }
        } catch {
            setError('Network error. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="ml-auto flex flex-col items-end gap-1">
            <button
                onClick={handleClick}
                disabled={loading}
                className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark disabled:opacity-60 flex items-center gap-2"
            >
                {loading
                    ? <><i className="fas fa-spinner fa-spin" /> Logging in…</>
                    : <><i className="fab fa-wordpress" /> WP Admin</>}
            </button>
            {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Main Site Detail Component
// ═══════════════════════════════════════════════════════════════════════════════
const WpSiteDetail: React.FC<Props> = ({ site, packages, onBack }) => {
    const [tab, setTab] = useState<DetailTab>('overview');
    const [credentials, setCredentials] = useState<any>(null);
    const [credsLoading, setCredsLoading] = useState(false);
    const [wpInfo, setWpInfo] = useState<any>(null);
    const [wpInfoLoading, setWpInfoLoading] = useState(false);
    const [updateMsg, setUpdateMsg] = useState('');
    const [sslLoading, setSslLoading] = useState(false);
    const [sslMsg, setSslMsg] = useState('');
    const [sslIssued, setSslIssued] = useState(!!site.ssl?.issued);
    const [repairLoading, setRepairLoading] = useState(false);
    const [repairResult, setRepairResult] = useState<any>(null);
    const [diagnoseLoading, setDiagnoseLoading] = useState(false);
    const [diagnoseResult, setDiagnoseResult] = useState<any>(null);
    const [fixRedisLoading, setFixRedisLoading] = useState(false);
    const [fixRedisResult, setFixRedisResult] = useState<any>(null);
    const [showAdminPass, setShowAdminPass] = useState(false);
    const [newWpPass, setNewWpPass] = useState('');
    const [showNewWpPass, setShowNewWpPass] = useState(false);
    const [changePassLoading, setChangePassLoading] = useState(false);
    const [changePassMsg, setChangePassMsg] = useState('');
    const [changePassError, setChangePassError] = useState('');

    const pkg = packages.find(p => p.id === site.packageId);

    const loadCredentials = useCallback(async () => {
        if (credentials || credsLoading) return;
        setCredsLoading(true);
        const r = await authFetch(`/sites/${site.id}/credentials`);
        setCredentials(r.credentials);
        setCredsLoading(false);
    }, [site.id, credentials, credsLoading]);

    const loadWpInfo = useCallback(async () => {
        setWpInfoLoading(true);
        const r = await authFetch(`/sites/${site.id}/wp-info`);
        setWpInfo(r.info);
        setWpInfoLoading(false);
    }, [site.id]);

    useEffect(() => {
        if (site.status === 'active') {
            loadCredentials();
        }
    }, [site.status, loadCredentials]);

    useEffect(() => {
        if (tab === 'database' || tab === 'settings') loadCredentials();
        if (tab === 'overview') loadWpInfo();
    }, [tab, loadCredentials, loadWpInfo]);

    const updateWp = async () => {
        setUpdateMsg('Updating WordPress...');
        const r = await authFetch(`/sites/${site.id}/update-wp`, 'POST');
        setUpdateMsg(r.success ? 'WordPress updated!' : `Failed: ${r.error}`);
    };

    const updatePlugins = async () => {
        setUpdateMsg('Updating plugins...');
        const r = await authFetch(`/sites/${site.id}/update-plugins`, 'POST');
        setUpdateMsg(r.success ? 'Plugins updated!' : `Failed: ${r.error}`);
    };

    const installSSL = async () => {
        setSslLoading(true);
        setSslMsg('Installing SSL certificate... this may take up to 2 minutes.');
        const r = await authFetch(`/sites/${site.id}/install-ssl`, 'POST');
        setSslLoading(false);
        if (r.success) {
            setSslIssued(true);
            setSslMsg('SSL installed successfully! Your site is now secured.');
        } else {
            setSslMsg(`SSL install failed: ${r.error || 'Unknown error'}`);
        }
    };

    const repairSite = async () => {
        setRepairLoading(true);
        setRepairResult(null);
        const r = await authFetch(`/sites/${site.id}/repair`, 'POST');
        setRepairLoading(false);
        setRepairResult(r);
    };

    const changeWpPassword = async (generate = false) => {
        setChangePassLoading(true);
        setChangePassMsg('');
        setChangePassError('');
        const body = generate ? {} : { newPassword: newWpPass };
        const r = await authFetch(`/sites/${site.id}/reset-wp-password`, 'POST', body);
        setChangePassLoading(false);
        if (r.success) {
            setChangePassMsg('Password changed successfully!');
            setNewWpPass('');
            // Update wpInfo state with new password
            if (r.newPassword) {
                setWpInfo((prev: any) => prev ? { ...prev, adminPassword: r.newPassword } : prev);
            }
            setTimeout(() => setChangePassMsg(''), 4000);
        } else {
            setChangePassError(r.error || 'Failed to change password.');
        }
    };

    const diagnoseSite = async () => {
        setDiagnoseLoading(true);
        setDiagnoseResult(null);
        const r = await authFetch(`/sites/${site.id}/diagnose`, 'POST');
        setDiagnoseLoading(false);
        setDiagnoseResult(r);
    };

    const handleFixRedis = async () => {
        setFixRedisLoading(true);
        setFixRedisResult(null);
        const r = await authFetch(`/sites/${site.id}/fix-redis`, 'POST');
        setFixRedisLoading(false);
        setFixRedisResult(r);
    };

    const tabs: { id: DetailTab; label: string; icon: string }[] = [
        { id: 'overview', label: 'Overview', icon: 'fa-chart-pie' },
        { id: 'files', label: 'Files', icon: 'fa-folder' },
        { id: 'database', label: 'Database', icon: 'fa-database' },
        { id: 'backups', label: 'Backups', icon: 'fa-archive' },
        ...(pkg?.staging ? [{ id: 'staging' as DetailTab, label: 'Staging', icon: 'fa-flask' }] : []),
        { id: 'subdomains', label: 'Subdomains', icon: 'fa-sitemap' },
        { id: 'settings', label: 'Settings', icon: 'fa-cog' },
    ];

    return (
        <div className="max-w-5xl mx-auto">
            <div className="flex items-center gap-3 mb-6">
                <button onClick={onBack} className="p-2 hover:bg-gray-100 rounded-xl text-gray-500 hover:text-gray-700">
                    <i className="fas fa-arrow-left" />
                </button>
                <div className="w-10 h-10 bg-green-50 rounded-xl flex items-center justify-center">
                    <i className="fab fa-wordpress text-primary text-lg" />
                </div>
                <div>
                    <h2 className="text-xl font-bold text-gray-800">{site.domain}</h2>
                    <p className="text-sm text-gray-500">{pkg?.name || 'WordPress Hosting'}</p>
                </div>
                {site.status === 'active' && (
                    <WpAdminButton site={site} />
                )}
            </div>

            <div className="flex gap-1 bg-gray-100 rounded-2xl p-1 mb-6 overflow-x-auto">
                {tabs.map(t => (
                    <button
                        key={t.id}
                        onClick={() => setTab(t.id)}
                        className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 whitespace-nowrap ${tab === t.id ? 'bg-white text-primary shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                        <i className={`fas ${t.icon}`} /> {t.label}
                    </button>
                ))}
            </div>

            {tab === 'overview' && (
                <div className="space-y-5">
                    <DnsOverviewBanner site={site} />
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {[
                            { label: 'PHP Version', value: site.phpVersion || '8.2', icon: 'fa-code', color: 'text-primary' },
                            { label: 'SSL', value: sslIssued ? 'Active' : 'Pending', icon: 'fa-lock', color: sslIssued ? 'text-green-600' : 'text-yellow-500' },
                            { label: 'Backups', value: `${site.backups?.count || 0} stored`, icon: 'fa-archive', color: 'text-purple-600' },
                            { label: 'Last Backup', value: site.backups?.lastAt ? new Date(site.backups.lastAt).toLocaleDateString() : 'None', icon: 'fa-calendar', color: 'text-gray-600' },
                        ].map(c => (
                            <div key={c.label} className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
                                <div className={`text-2xl mb-2 ${c.color}`}><i className={`fas ${c.icon}`} /></div>
                                <div className="font-bold text-gray-800">{c.value}</div>
                                <div className="text-xs text-gray-400">{c.label}</div>
                            </div>
                        ))}
                    </div>

                    {!sslIssued && (
                        <div className="bg-yellow-50 border border-yellow-200 rounded-2xl p-4 flex items-center justify-between gap-4">
                            <div>
                                <div className="font-semibold text-yellow-800 text-sm">SSL Certificate Not Installed</div>
                                <div className="text-xs text-yellow-600 mt-0.5">Your site is not secured with HTTPS yet. Install a free Let's Encrypt certificate.</div>
                                {sslMsg && <div className={`text-xs mt-1 ${sslMsg.includes('failed') ? 'text-red-600' : 'text-green-700'}`}>{sslMsg}</div>}
                            </div>
                            <button
                                onClick={installSSL}
                                disabled={sslLoading}
                                className="px-4 py-2 bg-yellow-600 text-white rounded-xl text-sm font-bold hover:bg-yellow-700 disabled:opacity-50 whitespace-nowrap"
                            >
                                {sslLoading ? <><i className="fas fa-spinner fa-spin mr-2" />Installing...</> : <><i className="fas fa-lock mr-2" />Install SSL</>}
                            </button>
                        </div>
                    )}

                    <div className="flex gap-2">
                        <button
                            onClick={repairSite}
                            disabled={repairLoading}
                            className="flex-1 px-4 py-2 bg-orange-100 text-orange-700 rounded-xl text-sm font-medium hover:bg-orange-200 disabled:opacity-50"
                        >
                            {repairLoading ? <><i className="fas fa-spinner fa-spin mr-2" />Repairing...</> : <><i className="fas fa-wrench mr-2" />Repair Site</>}
                        </button>
                        <button
                            onClick={diagnoseSite}
                            disabled={diagnoseLoading}
                            className="flex-1 px-4 py-2 bg-gray-100 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-200 disabled:opacity-50"
                        >
                            {diagnoseLoading ? <><i className="fas fa-spinner fa-spin mr-2" />Diagnosing...</> : <><i className="fas fa-stethoscope mr-2" />Diagnose</>}
                        </button>
                        <button
                            onClick={handleFixRedis}
                            disabled={fixRedisLoading}
                            className="flex-1 px-4 py-2 bg-red-100 text-red-700 rounded-xl text-sm font-medium hover:bg-red-200 disabled:opacity-50"
                            title="Fix Redis object cache connection for LiteSpeed Cache"
                        >
                            {fixRedisLoading ? <><i className="fas fa-spinner fa-spin mr-2" />Fixing...</> : <><i className="fas fa-database mr-2" />Fix Redis</>}
                        </button>
                    </div>
                    {fixRedisResult && (
                        <div className={`rounded-2xl p-4 text-xs font-mono whitespace-pre-wrap border ${fixRedisResult.success ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
                            <div className="font-bold mb-2 font-sans text-sm">{fixRedisResult.success ? '✓ Redis fixed successfully' : '✗ Redis fix failed'}</div>
                            {(fixRedisResult.steps || fixRedisResult.result?.steps)?.map((s: string, i: number) => <div key={i}>• {s}</div>)}
                            {fixRedisResult.error && <div className="mt-1 text-red-600">{fixRedisResult.error}</div>}
                        </div>
                    )}

                    {repairResult && (
                        <div className={`rounded-2xl p-4 text-xs font-mono whitespace-pre-wrap border ${repairResult.success ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
                            <div className="font-bold mb-2 font-sans">{repairResult.success ? 'Repair complete' : 'Repair failed'}</div>
                            {repairResult.result?.steps?.join('\n')}
                            {repairResult.result?.olsLog && (
                                <>
                                    <div className="font-bold font-sans mt-3 mb-1">OLS Error Log (last 60 lines):</div>
                                    {repairResult.result.olsLog}
                                </>
                            )}
                        </div>
                    )}

                    {diagnoseResult && (
                        <div className="rounded-2xl p-4 text-xs font-mono whitespace-pre-wrap bg-gray-900 text-green-300 border border-gray-700 max-h-96 overflow-auto">
                            <div className="font-bold font-sans text-white mb-2">Diagnostics</div>
                            <div className="text-yellow-300 font-bold">OLS Running: {diagnoseResult.result?.olsRunning ? 'YES' : 'NO'}</div>
                            <div className="mt-1 text-yellow-300">Ports: {diagnoseResult.result?.portCheck || '(none)'}</div>
                            {diagnoseResult.result?.curlHttpCode && (
                                <div className={`mt-1 font-bold ${diagnoseResult.result.curlHttpCode === '200' ? 'text-green-400' : 'text-red-400'}`}>
                                    HTTP Response (localhost): {diagnoseResult.result.curlHttpCode}
                                </div>
                            )}
                            <div className="mt-2 text-cyan-300 font-bold">Home Dir Permissions:</div>
                            <div className={`${diagnoseResult.result?.homeDirPerms?.startsWith('750') ? 'text-red-400 font-bold' : ''}`}>
                                {diagnoseResult.result?.homeDirPerms || '(unknown)'}
                                {diagnoseResult.result?.homeDirPerms?.startsWith('750') ? ' ⚠ 750 BLOCKS OLS (run Repair!)' : ''}
                            </div>
                            <div className="mt-2 text-cyan-300 font-bold">File Permissions:</div>
                            <div>{diagnoseResult.result?.permissions}</div>
                            <div className="mt-2 text-cyan-300 font-bold">SSL Cert:</div>
                            <div>{diagnoseResult.result?.sslCert}</div>
                            <div className="mt-2 text-cyan-300 font-bold">lsphp Processes:</div>
                            <div>{diagnoseResult.result?.lsphpProcs || '(none)'}</div>
                            <div className="mt-2 text-cyan-300 font-bold">VHost Config:</div>
                            <div>{diagnoseResult.result?.vhconf}</div>
                            <div className="mt-2 text-cyan-300 font-bold">httpd_config excerpt:</div>
                            <div>{diagnoseResult.result?.httpdExcerpt}</div>
                            <div>{diagnoseResult.result?.listenerExcerpt}</div>
                            <div className="mt-2 text-red-400 font-bold">OLS Error Log:</div>
                            <div>{diagnoseResult.result?.olsLog}</div>
                            <div className="mt-2 text-red-400 font-bold">Site Error Log:</div>
                            <div>{diagnoseResult.result?.siteLog}</div>
                        </div>
                    )}

                    {updateMsg && <div className="p-3 bg-green-50 text-primary rounded-xl text-sm">{updateMsg}</div>}

                    {wpInfoLoading ? (
                        <div className="text-center py-8 text-gray-400"><i className="fas fa-spinner fa-spin text-xl" /></div>
                    ) : wpInfo ? (
                        <div className="space-y-4">
                            {/* ── WP Admin Credentials ── */}
                            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                                <div className="flex items-center justify-between mb-4">
                                    <h3 className="font-bold text-gray-800 flex items-center gap-2">
                                        <i className="fab fa-wordpress text-primary" /> WordPress Admin
                                    </h3>
                                    <button onClick={loadWpInfo} className="text-xs text-primary hover:underline flex items-center gap-1">
                                        <i className="fas fa-sync-alt text-[10px]" /> Refresh
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                                    {/* Username */}
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Username</p>
                                        <div className="flex items-center gap-2">
                                            <span className="font-mono text-sm font-bold text-gray-800 flex-1 break-all">{wpInfo.adminUser || site.wpAdminUser || 'admin'}</span>
                                            <button
                                                onClick={() => navigator.clipboard.writeText(wpInfo.adminUser || site.wpAdminUser || 'admin')}
                                                className="text-gray-400 hover:text-primary transition-colors flex-shrink-0"
                                                title="Copy username"
                                            ><i className="fas fa-copy text-xs" /></button>
                                        </div>
                                    </div>
                                    {/* Password */}
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Password</p>
                                        <div className="flex items-center gap-2">
                                            <span className="font-mono text-sm font-bold text-gray-800 flex-1 break-all">
                                                {wpInfo.adminPassword
                                                    ? (showAdminPass ? wpInfo.adminPassword : '••••••••••••')
                                                    : <span className="text-gray-400 text-xs font-sans font-normal">Not stored — use Change Password below</span>}
                                            </span>
                                            {wpInfo.adminPassword && (
                                                <div className="flex items-center gap-1.5 flex-shrink-0">
                                                    <button onClick={() => setShowAdminPass(v => !v)} className="text-gray-400 hover:text-primary" title={showAdminPass ? 'Hide' : 'Show'}>
                                                        <i className={`fas ${showAdminPass ? 'fa-eye-slash' : 'fa-eye'} text-xs`} />
                                                    </button>
                                                    <button onClick={() => navigator.clipboard.writeText(wpInfo.adminPassword)} className="text-gray-400 hover:text-primary" title="Copy password">
                                                        <i className="fas fa-copy text-xs" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* WP version + update */}
                                <div className="flex items-center gap-3 mb-4 text-sm">
                                    <span className="flex items-center gap-1.5 text-gray-500">
                                        <i className="fab fa-wordpress text-primary text-xs" />
                                        WordPress <span className="font-bold text-gray-800">{wpInfo.version || 'unknown'}</span>
                                    </span>
                                    {wpInfo.coreUpdates?.length > 0 && (
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs text-orange-600 bg-orange-50 px-2 py-1 rounded-full">Update: {wpInfo.coreUpdates[0]?.version}</span>
                                            <button onClick={updateWp} className="text-xs px-2 py-1 bg-primary text-white rounded-lg hover:bg-primaryDark">Update</button>
                                        </div>
                                    )}
                                </div>

                                {/* ── Change Password ── */}
                                <div className="border-t border-gray-100 pt-4">
                                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Change WP Admin Password</p>
                                    <div className="flex gap-2">
                                        <div className="flex-1 relative">
                                            <input
                                                type={showNewWpPass ? 'text' : 'password'}
                                                value={newWpPass}
                                                onChange={e => setNewWpPass(e.target.value)}
                                                placeholder="New password (or leave blank to auto-generate)"
                                                className="w-full px-3 py-2 pr-8 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white"
                                            />
                                            <button
                                                onClick={() => setShowNewWpPass(v => !v)}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                            ><i className={`fas ${showNewWpPass ? 'fa-eye-slash' : 'fa-eye'} text-xs`} /></button>
                                        </div>
                                        <button
                                            onClick={() => changeWpPassword(false)}
                                            disabled={changePassLoading || !newWpPass.trim()}
                                            className="px-3 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark disabled:opacity-40 whitespace-nowrap"
                                        >
                                            {changePassLoading ? <i className="fas fa-spinner fa-spin" /> : 'Set Password'}
                                        </button>
                                        <button
                                            onClick={() => changeWpPassword(true)}
                                            disabled={changePassLoading}
                                            className="px-3 py-2 bg-gray-100 text-gray-700 rounded-xl text-sm font-bold hover:bg-gray-200 disabled:opacity-40 whitespace-nowrap"
                                            title="Auto-generate a strong password"
                                        >
                                            {changePassLoading ? <i className="fas fa-spinner fa-spin" /> : <><i className="fas fa-magic mr-1" />Generate</>}
                                        </button>
                                    </div>
                                    {changePassMsg && <p className="text-xs text-green-600 mt-2 flex items-center gap-1"><i className="fas fa-check-circle" />{changePassMsg}</p>}
                                    {changePassError && <p className="text-xs text-red-500 mt-2 flex items-center gap-1"><i className="fas fa-exclamation-circle" />{changePassError}</p>}
                                </div>
                            </div>

                            {/* ── Plugins ── */}
                            {wpInfo.plugins && wpInfo.plugins.length > 0 && (
                                <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                                    <div className="flex items-center justify-between mb-3">
                                        <h3 className="font-bold text-gray-800">Plugins <span className="text-gray-400 font-normal text-sm">({wpInfo.plugins.length})</span></h3>
                                        {wpInfo.plugins.some((p: any) => p.update === 'available') && (
                                            <button onClick={updatePlugins} className="text-xs px-3 py-1 bg-primary text-white rounded-lg hover:bg-primaryDark">Update All</button>
                                        )}
                                    </div>
                                    <div className="space-y-1">
                                        {wpInfo.plugins.slice(0, 10).map((p: any) => (
                                            <div key={p.name} className="flex items-center justify-between text-xs py-1.5 border-b border-gray-50 last:border-0">
                                                <span className="text-gray-700 truncate max-w-[55%]">{p.name}</span>
                                                <div className="flex items-center gap-2 flex-shrink-0">
                                                    <span className="text-gray-400">{p.version}</span>
                                                    <span className={p.status === 'active' ? 'text-green-500' : 'text-gray-400'}>
                                                        {p.status === 'active' ? 'Active' : 'Inactive'}
                                                    </span>
                                                    {p.update === 'available' && <span className="text-orange-500 font-semibold">Update</span>}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 text-center">
                            <button onClick={loadWpInfo} className="text-sm text-primary hover:underline">Load WordPress info</button>
                        </div>
                    )}
                </div>
            )}

            {tab === 'files' && <WpFileManager siteId={site.id} domain={site.domain} />}
            {tab === 'database' && <DatabaseTab site={site} credentials={credentials} />}
            {tab === 'backups' && <BackupsTab site={site} pkg={pkg} />}
            {tab === 'staging' && <StagingTab site={site} pkg={pkg} />}
            {tab === 'subdomains' && <SubdomainsTab site={site} />}
            {tab === 'settings' && <SettingsTab site={site} credentials={credentials} onDeleted={onBack} />}
        </div>
    );
};

export default WpSiteDetail;

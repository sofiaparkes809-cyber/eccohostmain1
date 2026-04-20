import React, { useEffect, useState } from 'react';
import { Server } from '../../types';
import { adminHeaders } from '../../utils/adminApi';

interface SafeServer {
    id: string;
    name: string;
    type: 'whm' | '20i';
    host: string;
    tokenSet: boolean;
    defaultPackage: string;
    defaultNameservers: string;
    cpguardEnabled?: boolean;
    cpguardApiKeyEnv?: string;
    cpguardProxyUser?: string;
    cpguardProxyDomain?: string;
}

interface DetectResult {
    updated: number;
    unmatched: number;
    skipped: number;
    whmServers: number;
    twentyiServers: number;
    whmAccounts: number;
    twentyiPackages: number;
}

interface FixResellersResult {
    fixed: number;
    alreadyOk: number;
    noMatch: number;
    resellerAccounts: number;
}

const emptyForm = (): Omit<Server, 'id'> & { id: string } => ({
    id: '', name: '', type: 'whm', host: '', token: '', defaultPackage: '', defaultNameservers: '',
    cpguardEnabled: false, cpguardApiKeyEnv: '', cpguardProxyUser: '', cpguardProxyDomain: '',
});

const ServerManager: React.FC = () => {
    const [servers, setServers] = useState<SafeServer[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [form, setForm] = useState(emptyForm());
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState('');
    const [detecting, setDetecting] = useState(false);
    const [detectResult, setDetectResult] = useState<DetectResult | null>(null);
    const [detectError, setDetectError] = useState('');
    const [fixingResellers, setFixingResellers] = useState(false);
    const [fixResellersResult, setFixResellersResult] = useState<FixResellersResult | null>(null);
    const [fixResellersError, setFixResellersError] = useState('');
    const [loadError, setLoadError] = useState('');
    const [whmLoginLoading, setWhmLoginLoading] = useState<string | null>(null);

    const loadServers = async () => {
        setLoadError('');
        try {
            const res = await fetch('/api/servers', { headers: adminHeaders() });
            const data = await res.json();
            if (data.success) {
                setServers(data.servers || []);
            } else {
                setLoadError(data.error || 'Failed to load servers.');
            }
        } catch (err: any) {
            setLoadError(err.message || 'Network error — could not reach the server API.');
        }
        setLoading(false);
    };

    useEffect(() => { loadServers(); }, []);

    const openAdd = () => {
        setForm(emptyForm());
        setEditingId(null);
        setSaveError('');
        setModalOpen(true);
    };

    const openEdit = (s: SafeServer) => {
        setForm({ id: s.id, name: s.name, type: s.type, host: s.host, token: '', defaultPackage: s.defaultPackage, defaultNameservers: s.defaultNameservers, cpguardEnabled: !!s.cpguardEnabled, cpguardApiKeyEnv: s.cpguardApiKeyEnv || '', cpguardProxyUser: s.cpguardProxyUser || '', cpguardProxyDomain: s.cpguardProxyDomain || '' });
        setEditingId(s.id);
        setSaveError('');
        setModalOpen(true);
    };

    const handleSave = async () => {
        if (!form.id.trim()) return setSaveError('Server ID is required (e.g. spg1, spg20, 20i).');
        if (!form.name.trim()) return setSaveError('Server name is required.');
        if (!editingId && !form.token.trim()) return setSaveError('API token / key is required.');
        if (form.type === 'whm' && !form.host?.trim()) return setSaveError('Hostname is required for WHM servers.');
        setSaving(true);
        setSaveError('');
        try {
            const res = await fetch('/api/servers', {
                method: 'POST',
                headers: { ...adminHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify(form),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Save failed.');
            setModalOpen(false);
            loadServers();
        } catch (err: any) {
            setSaveError(err.message);
        }
        setSaving(false);
    };

    const handleDelete = async (id: string, name: string) => {
        if (!window.confirm(`Delete server "${name}"? This will not delete any hosting accounts.`)) return;
        try {
            await fetch(`/api/servers/${id}`, { method: 'DELETE', headers: adminHeaders() });
            loadServers();
        } catch {}
    };

    const handleWhmLogin = async (s: SafeServer) => {
        if (!s.tokenSet) {
            alert('No API token set for this server. Please edit the server and add a token first.');
            return;
        }
        setWhmLoginLoading(s.id);
        const tab = window.open('about:blank', '_blank');
        if (tab) {
            tab.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Connecting to WHM…</title><style>*{margin:0;padding:0;box-sizing:border-box}body{background:#182035;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}.card{background:#fff;border-radius:20px;padding:48px 40px;text-align:center;max-width:400px;width:90%;box-shadow:0 20px 60px rgba(0,0,0,.35)}.spinner{width:52px;height:52px;border:4px solid #e5e7eb;border-top-color:#41D067;border-radius:50%;animation:spin .8s linear infinite;margin:0 auto 24px}@keyframes spin{to{transform:rotate(360deg)}}h1{color:#182035;font-size:20px;font-weight:700;margin-bottom:10px}p{color:#6b7280;font-size:14px;line-height:1.6}.logo{color:#41D067;font-size:24px;font-weight:800;margin-bottom:28px;letter-spacing:-.5px}.srv{display:inline-block;margin-top:14px;padding:4px 14px;background:#f3f4f6;border-radius:999px;font-size:12px;color:#6b7280;font-family:monospace}.lock{font-size:13px;color:#9ca3af;margin-top:16px;display:flex;align-items:center;justify-content:center;gap:6px}</style></head><body><div class="card"><div class="logo">EccoHost</div><div class="spinner"></div><h1>Connecting to WHM</h1><p>Logging in securely using your API token. This takes just a moment…</p><div class="srv">${s.host || s.name}</div><div class="lock"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>Secure connection</div></div></body></html>`);
            tab.document.close();
        }
        try {
            const params = new URLSearchParams({ username: 'root', target: 'whm', server: s.id });
            const res = await fetch(`/api/whm/autologin?${params}`, { headers: adminHeaders() });
            const data = await res.json();
            if (data.success && data.url && tab) {
                tab.location.href = data.url;
            } else {
                tab?.close();
                alert(data.error || 'Could not generate WHM login URL. Check the server token and hostname.');
            }
        } catch (err: any) {
            tab?.close();
            alert('Network error connecting to WHM: ' + (err?.message || 'Unknown error'));
        }
        setWhmLoginLoading(null);
    };

    const handleDetect = async () => {
        if (!window.confirm('This will scan all WHM and 20i servers and auto-assign each hosting service to the correct server. This may take 1–2 minutes for large accounts. Continue?')) return;
        setDetecting(true);
        setDetectResult(null);
        setDetectError('');
        try {
            const res = await fetch('/api/whm/detect-servers', {
                method: 'POST',
                headers: adminHeaders(),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Detection failed.');
            setDetectResult(data);
        } catch (err: any) {
            setDetectError(err.message);
        }
        setDetecting(false);
    };

    const handleFixResellers = async () => {
        if (!window.confirm('This will scan all WHM servers for reseller accounts and automatically set cpanelUsername, serverId, isReseller, and cpanelProvisioned on all matching services. Continue?')) return;
        setFixingResellers(true);
        setFixResellersResult(null);
        setFixResellersError('');
        try {
            const res = await fetch('/api/whm/fix-resellers', { method: 'POST', headers: adminHeaders() });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Fix failed.');
            setFixResellersResult(data);
        } catch (err: any) {
            setFixResellersError(err.message);
        }
        setFixingResellers(false);
    };

    const TYPE_BADGE: Record<string, string> = {
        whm: 'bg-orange-100 text-orange-700',
        '20i': 'bg-blue-100 text-blue-700',
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-xl font-bold text-gray-800">Server Management</h2>
                    <p className="text-sm text-gray-500 mt-0.5">Manage WHM/cPanel and 20i hosting servers. Tokens are stored securely and never exposed to the browser.</p>
                </div>
                <div className="flex gap-3 flex-wrap justify-end">
                    <button
                        onClick={handleFixResellers}
                        disabled={fixingResellers || servers.length === 0}
                        className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-sm font-bold transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Scan WHM servers and auto-set all reseller services"
                    >
                        {fixingResellers
                            ? <><i className="fas fa-spinner fa-spin text-xs"></i>Fixing…</>
                            : <><i className="fas fa-user-shield text-sm"></i>Fix All Resellers</>}
                    </button>
                    <button
                        onClick={handleDetect}
                        disabled={detecting || servers.length === 0}
                        className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {detecting
                            ? <><i className="fas fa-spinner fa-spin text-xs"></i>Detecting…</>
                            : <><i className="fas fa-satellite-dish text-sm"></i>Detect Servers</>}
                    </button>
                    <button onClick={openAdd} className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary/90 text-white rounded-xl text-sm font-bold transition-all shadow-sm">
                        <i className="fas fa-plus text-sm"></i>Add Server
                    </button>
                </div>
            </div>

            {/* Detect Result */}
            {detectResult && (
                <div className="bg-green-50 border border-green-200 rounded-2xl p-4">
                    <div className="flex items-start gap-3">
                        <div className="w-8 h-8 bg-green-500 rounded-xl flex items-center justify-center flex-shrink-0">
                            <i className="fas fa-check text-white text-xs"></i>
                        </div>
                        <div>
                            <p className="font-bold text-green-800">Server Detection Complete</p>
                            <p className="text-sm text-green-700 mt-1">
                                Scanned {detectResult.whmServers} WHM server{detectResult.whmServers !== 1 ? 's' : ''} ({detectResult.whmAccounts} accounts)
                                {detectResult.twentyiServers > 0 && ` + ${detectResult.twentyiServers} 20i server${detectResult.twentyiServers !== 1 ? 's' : ''} (${detectResult.twentyiPackages} packages)`}.
                            </p>
                            <p className="text-sm text-green-700">
                                <strong>{detectResult.updated}</strong> new service{detectResult.updated !== 1 ? 's' : ''} assigned to servers.
                                {detectResult.skipped > 0 && <span className="text-blue-700 ml-2"><strong>{detectResult.skipped}</strong> already-assigned service{detectResult.skipped !== 1 ? 's' : ''} skipped.</span>}
                                {detectResult.unmatched > 0 && <span className="text-yellow-700 ml-2"><strong>{detectResult.unmatched}</strong> could not be matched.</span>}
                            </p>
                        </div>
                        <button onClick={() => setDetectResult(null)} className="ml-auto text-green-500 hover:text-green-700">
                            <i className="fas fa-times"></i>
                        </button>
                    </div>
                </div>
            )}

            {detectError && (
                <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center gap-3">
                    <i className="fas fa-exclamation-circle text-red-500"></i>
                    <p className="text-sm text-red-700">{detectError}</p>
                    <button onClick={() => setDetectError('')} className="ml-auto text-red-400 hover:text-red-600"><i className="fas fa-times"></i></button>
                </div>
            )}

            {/* Fix Resellers Result */}
            {fixResellersResult && (
                <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4">
                    <div className="flex items-start gap-3">
                        <div className="w-8 h-8 bg-purple-500 rounded-xl flex items-center justify-center flex-shrink-0">
                            <i className="fas fa-user-shield text-white text-xs"></i>
                        </div>
                        <div>
                            <p className="font-bold text-purple-800">Fix All Resellers Complete</p>
                            <p className="text-sm text-purple-700 mt-1">
                                Found <strong>{fixResellersResult.resellerAccounts}</strong> reseller account{fixResellersResult.resellerAccounts !== 1 ? 's' : ''} on WHM servers.
                            </p>
                            <p className="text-sm text-purple-700">
                                <strong className="text-green-700">{fixResellersResult.fixed}</strong> service{fixResellersResult.fixed !== 1 ? 's' : ''} fixed.
                                {fixResellersResult.alreadyOk > 0 && <span className="text-blue-700 ml-2"><strong>{fixResellersResult.alreadyOk}</strong> already correct.</span>}
                                {fixResellersResult.noMatch > 0 && <span className="text-yellow-700 ml-2"><strong>{fixResellersResult.noMatch}</strong> could not be matched — edit those manually.</span>}
                            </p>
                        </div>
                        <button onClick={() => setFixResellersResult(null)} className="ml-auto text-purple-500 hover:text-purple-700">
                            <i className="fas fa-times"></i>
                        </button>
                    </div>
                </div>
            )}
            {fixResellersError && (
                <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center gap-3">
                    <i className="fas fa-exclamation-circle text-red-500"></i>
                    <p className="text-sm text-red-700">{fixResellersError}</p>
                    <button onClick={() => setFixResellersError('')} className="ml-auto text-red-400 hover:text-red-600"><i className="fas fa-times"></i></button>
                </div>
            )}

            {/* Load error */}
            {loadError && (
                <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
                    <i className="fas fa-exclamation-triangle text-red-500 mt-0.5 flex-shrink-0"></i>
                    <div className="flex-1">
                        <p className="text-sm font-bold text-red-800">Could not load servers</p>
                        <p className="text-sm text-red-700 mt-0.5">{loadError}</p>
                        {loadError.includes('admin secret') && (
                            <p className="text-xs text-red-600 mt-2 bg-red-100 rounded-lg px-3 py-2">
                                <strong>Fix:</strong> Set the <code className="font-mono">ADMIN_SECRET</code> environment variable on the server and <code className="font-mono">VITE_ADMIN_SECRET</code> on the frontend (both to the same value), then restart the app.
                            </p>
                        )}
                    </div>
                    <button onClick={loadServers} className="text-red-400 hover:text-red-600 text-sm font-bold flex items-center gap-1 flex-shrink-0">
                        <i className="fas fa-redo text-xs"></i>Retry
                    </button>
                </div>
            )}

            {/* Server list */}
            {loading ? (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 text-center text-gray-400">
                    <i className="fas fa-spinner fa-spin text-2xl mb-3"></i>
                    <p className="text-sm">Loading servers…</p>
                </div>
            ) : servers.length === 0 ? (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 text-center">
                    <div className="w-14 h-14 bg-gray-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                        <i className="fas fa-server text-gray-400 text-xl"></i>
                    </div>
                    <p className="font-bold text-gray-700 mb-1">No servers configured</p>
                    <p className="text-sm text-gray-500 mb-4">Add your WHM/cPanel servers and 20i API key to enable hosting management.</p>
                    <button onClick={openAdd} className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primary/90 transition-all">
                        <i className="fas fa-plus mr-2"></i>Add First Server
                    </button>
                </div>
            ) : (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                    <table className="w-full">
                        <thead className="bg-gray-50 border-b border-gray-100">
                            <tr>
                                <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Server</th>
                                <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Type</th>
                                <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Host</th>
                                <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Default Package</th>
                                <th className="px-5 py-3"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {servers.map(s => (
                                <tr key={s.id} className="hover:bg-gray-50/70 transition-colors">
                                    <td className="px-5 py-4">
                                        <div className="font-bold text-gray-800 flex items-center gap-2">
                                            <i className={`fas ${s.type === '20i' ? 'fa-layer-group text-blue-500' : 'fa-server text-orange-500'} text-sm`}></i>
                                            {s.name}
                                        </div>
                                        <div className="text-gray-400 font-mono text-xs mt-0.5">{s.id}</div>
                                    </td>
                                    <td className="px-5 py-4">
                                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${TYPE_BADGE[s.type] || 'bg-gray-100 text-gray-600'}`}>
                                            {s.type === '20i' ? '20i / StackCP' : 'WHM / cPanel'}
                                        </span>
                                        {s.tokenSet && (
                                            <span className="ml-2 text-xs text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
                                                <i className="fas fa-key mr-1 text-xs"></i>Token set
                                            </span>
                                        )}
                                    </td>
                                    <td className="px-5 py-4 text-gray-500 text-sm hidden md:table-cell font-mono">
                                        {s.host || <span className="text-gray-300 italic">N/A</span>}
                                    </td>
                                    <td className="px-5 py-4 text-gray-500 text-sm hidden lg:table-cell">
                                        {s.defaultPackage || <span className="text-gray-300 italic">—</span>}
                                    </td>
                                    <td className="px-5 py-4 text-right">
                                        <div className="flex gap-1 justify-end items-center">
                                            {s.type === 'whm' && (
                                                <button
                                                    onClick={() => handleWhmLogin(s)}
                                                    disabled={whmLoginLoading === s.id}
                                                    className="flex items-center gap-1.5 px-3 h-8 bg-orange-50 hover:bg-orange-100 text-orange-600 rounded-lg transition-colors text-xs font-bold disabled:opacity-60 disabled:cursor-not-allowed"
                                                    title="Login to WHM as root"
                                                >
                                                    {whmLoginLoading === s.id
                                                        ? <i className="fas fa-spinner fa-spin text-xs"></i>
                                                        : <i className="fas fa-terminal text-xs"></i>
                                                    }
                                                    <span>Login to WHM</span>
                                                </button>
                                            )}
                                            <button onClick={() => openEdit(s)} className="w-8 h-8 flex items-center justify-center text-blue-500 hover:bg-blue-50 rounded-lg transition-colors" title="Edit">
                                                <i className="fas fa-edit text-xs"></i>
                                            </button>
                                            <button onClick={() => handleDelete(s.id, s.name)} className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors" title="Delete">
                                                <i className="fas fa-trash text-xs"></i>
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                        {servers.length} server{servers.length !== 1 ? 's' : ''} configured
                    </div>
                </div>
            )}

            {/* Detect progress overlay */}
            {detecting && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-5 flex items-center gap-4">
                    <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center flex-shrink-0">
                        <i className="fas fa-satellite-dish text-indigo-600 fa-spin"></i>
                    </div>
                    <div>
                        <p className="font-bold text-indigo-800">Scanning servers…</p>
                        <p className="text-sm text-indigo-600 mt-0.5">Fetching all WHM accounts and 20i packages. This may take 1–2 minutes. Please wait.</p>
                    </div>
                </div>
            )}

            {/* Add/Edit modal */}
            {modalOpen && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !saving && setModalOpen(false)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-5">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-orange-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                    <i className="fas fa-server text-orange-500"></i>
                                </div>
                                <div>
                                    <h2 className="text-lg font-bold text-gray-800">{editingId ? 'Edit Server' : 'Add Server'}</h2>
                                    <p className="text-sm text-gray-500">{editingId ? 'Update server configuration' : 'Configure a new WHM or 20i server'}</p>
                                </div>
                            </div>
                            <button onClick={() => setModalOpen(false)} disabled={saving} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg disabled:opacity-50">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>

                        <div className="space-y-4">
                            {/* Type selector */}
                            <div>
                                <label className="block text-xs font-bold text-gray-600 mb-2 uppercase tracking-wider">Server Type</label>
                                <div className="flex gap-3">
                                    {(['whm', '20i'] as const).map(t => (
                                        <button
                                            key={t}
                                            onClick={() => setForm(f => ({ ...f, type: t }))}
                                            className={`flex-1 py-2.5 rounded-xl border-2 text-sm font-bold transition-all ${form.type === t ? (t === '20i' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-orange-500 bg-orange-50 text-orange-700') : 'border-gray-200 text-gray-500 hover:border-gray-300'}`}
                                        >
                                            {t === '20i' ? <><i className="fas fa-layer-group mr-1.5"></i>20i / StackCP</> : <><i className="fas fa-server mr-1.5"></i>WHM / cPanel</>}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Server ID */}
                            <div>
                                <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider">Server ID <span className="text-red-500">*</span></label>
                                <input
                                    value={form.id}
                                    onChange={e => setForm(f => ({ ...f, id: e.target.value.replace(/[^a-z0-9_-]/gi, '').slice(0, 32) }))}
                                    disabled={!!editingId}
                                    placeholder={form.type === '20i' ? 'e.g. 20i' : 'e.g. spg1 or spg20'}
                                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary font-mono disabled:bg-gray-50 disabled:text-gray-400"
                                />
                                <p className="text-xs text-gray-400 mt-1">Used internally to route hosting accounts to this server. Cannot be changed after creation.</p>
                            </div>

                            {/* Display name */}
                            <div>
                                <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider">Display Name <span className="text-red-500">*</span></label>
                                <input
                                    value={form.name}
                                    onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                                    placeholder={form.type === '20i' ? 'e.g. 20i Hosting' : 'e.g. SPG1 - Main Server'}
                                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
                                />
                            </div>

                            {/* Host — WHM only */}
                            {form.type === 'whm' && (
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider">Hostname <span className="text-red-500">*</span></label>
                                    <input
                                        value={form.host}
                                        onChange={e => setForm(f => ({ ...f, host: e.target.value.trim() }))}
                                        placeholder="e.g. server1.yourdomain.com"
                                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary font-mono"
                                    />
                                </div>
                            )}

                            {/* Token */}
                            <div>
                                <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider">
                                    {form.type === '20i' ? 'API Key' : 'WHM API Token'} <span className="text-red-500">*</span>
                                    {editingId && <span className="text-gray-400 font-normal ml-1">(leave blank to keep existing)</span>}
                                </label>
                                <input
                                    type="password"
                                    value={form.token}
                                    onChange={e => setForm(f => ({ ...f, token: e.target.value }))}
                                    placeholder={editingId ? '••••••••••••••••' : (form.type === '20i' ? 'Your 20i reseller API key' : 'WHM API token')}
                                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary font-mono"
                                />
                            </div>

                            {/* WHM-only fields */}
                            {form.type === 'whm' && (
                                <>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider">Default Package</label>
                                        <input
                                            value={form.defaultPackage}
                                            onChange={e => setForm(f => ({ ...f, defaultPackage: e.target.value }))}
                                            placeholder="e.g. Basic_Hosting"
                                            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider">Default Nameservers</label>
                                        <input
                                            value={form.defaultNameservers}
                                            onChange={e => setForm(f => ({ ...f, defaultNameservers: e.target.value }))}
                                            placeholder="e.g. ns1.yourdomain.com,ns2.yourdomain.com"
                                            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
                                        />
                                    </div>
                                </>
                            )}

                            {/* cPGuard section — WHM only */}
                            {form.type === 'whm' && (
                                <div className="border border-gray-200 rounded-xl p-4 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-bold text-gray-700 flex items-center gap-2">
                                                <i className="fas fa-shield-alt text-green-500"></i> cPGuard Firewall
                                            </p>
                                            <p className="text-xs text-gray-400 mt-0.5">Let clients whitelist their IPs via the client portal</p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setForm(f => ({ ...f, cpguardEnabled: !f.cpguardEnabled }))}
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${form.cpguardEnabled ? 'bg-green-500' : 'bg-gray-200'}`}
                                        >
                                            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${form.cpguardEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                                        </button>
                                    </div>
                                    {form.cpguardEnabled && (
                                        <div className="space-y-3">
                                            <div>
                                                <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider">API Key Secret Name</label>
                                                <input
                                                    value={form.cpguardApiKeyEnv}
                                                    onChange={e => setForm(f => ({ ...f, cpguardApiKeyEnv: e.target.value.trim() }))}
                                                    placeholder="e.g. CPGUARD_SPG1_API_KEY"
                                                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 font-mono"
                                                />
                                                <p className="text-xs text-gray-400 mt-1">The name of the Replit Secret that holds this server's cPGuard API key.</p>
                                            </div>
                                            <div>
                                                <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider">Proxy cPanel User</label>
                                                <input
                                                    value={form.cpguardProxyUser || ''}
                                                    onChange={e => setForm(f => ({ ...f, cpguardProxyUser: e.target.value.trim() }))}
                                                    placeholder="e.g. exampleuser"
                                                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 font-mono"
                                                />
                                                <p className="text-xs text-gray-400 mt-1">Any valid cPanel username on this server used to deploy the firewall proxy.</p>
                                            </div>
                                            <div>
                                                <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider">Proxy Domain <span className="text-red-500">*</span></label>
                                                <input
                                                    value={form.cpguardProxyDomain || ''}
                                                    onChange={e => setForm(f => ({ ...f, cpguardProxyDomain: e.target.value.trim().replace(/^https?:\/\//, '') }))}
                                                    placeholder="e.g. exampleuser.com"
                                                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 font-mono"
                                                />
                                                <p className="text-xs text-gray-400 mt-1">The primary domain of the proxy cPanel user above. The firewall proxy file will be deployed here. Must be a domain hosted on this server.</p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {saveError && (
                                <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">
                                    <i className="fas fa-exclamation-circle flex-shrink-0"></i>{saveError}
                                </div>
                            )}
                        </div>

                        <div className="flex gap-3 mt-6">
                            <button onClick={() => setModalOpen(false)} disabled={saving} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-50 transition-all disabled:opacity-50">
                                Cancel
                            </button>
                            <button onClick={handleSave} disabled={saving} className="flex-1 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primary/90 transition-all disabled:opacity-60 flex items-center justify-center gap-2">
                                {saving ? <><i className="fas fa-spinner fa-spin text-xs"></i>Saving…</> : <><i className="fas fa-save text-xs"></i>{editingId ? 'Update Server' : 'Add Server'}</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ServerManager;

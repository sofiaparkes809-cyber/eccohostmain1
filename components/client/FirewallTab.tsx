import React, { useState, useEffect, useCallback } from 'react';
import { auth, db } from '../../firebaseConfig';
import { ref, onValue } from 'firebase/database';

interface FirewallLog {
    id: string;
    ip: string;
    reason: string;
    serverId: string;
    serverName: string;
    action: 'allow';
    result: string;
    createdAt: number;
    removedAt?: number;
    removeResult?: string;
}

interface IpStatus {
    listed: boolean;
    entries: { in: string; match: string; reason: string }[];
}

const FirewallTab: React.FC = () => {
    const [myIp, setMyIp] = useState('');
    const [customIp, setCustomIp] = useState('');
    const [reason, setReason] = useState('');
    const [ipStatus, setIpStatus] = useState<IpStatus | null>(null);
    const [checkLoading, setCheckLoading] = useState(false);
    const [addLoading, setAddLoading] = useState(false);
    const [removeLoading, setRemoveLoading] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [logs, setLogs] = useState<FirewallLog[]>([]);
    const [logsLoading, setLogsLoading] = useState(true);

    const getToken = async (): Promise<string> => {
        const user = auth.currentUser;
        if (!user) throw new Error('Not authenticated.');
        return user.getIdToken();
    };

    // Auto-detect current IP
    useEffect(() => {
        fetch('/api/my-ip')
            .then(r => r.json())
            .then(data => {
                if (data.success && data.ip) {
                    setMyIp(data.ip);
                    setCustomIp(data.ip);
                }
            })
            .catch(() => {});
    }, []);

    // Load firewall logs from Firebase
    useEffect(() => {
        const user = auth.currentUser;
        if (!user) return;
        const clientId = `client_${user.uid}`;
        const unsub = onValue(ref(db, `adminData/firewallLogs/${clientId}`), snap => {
            if (!snap.exists()) { setLogs([]); setLogsLoading(false); return; }
            const entries: FirewallLog[] = Object.values(snap.val() || {});
            entries.sort((a, b) => b.createdAt - a.createdAt);
            setLogs(entries.slice(0, 20));
            setLogsLoading(false);
        }, () => setLogsLoading(false));
        return () => unsub();
    }, []);

    const checkIp = useCallback(async (ip: string) => {
        if (!ip.trim()) return;
        setCheckLoading(true);
        setIpStatus(null);
        setError('');
        try {
            const token = await getToken();
            const res = await fetch('/api/cpguard/check-ip', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                body: JSON.stringify({ ip: ip.trim() }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error);
            const entries: any[] = data.result?.response || [];
            const whitelist = entries.filter((e: any) => e.in?.toLowerCase().includes('whitelist'));
            setIpStatus({ listed: whitelist.length > 0, entries: whitelist });
        } catch (err: any) {
            setError(err.message || 'Failed to check IP status.');
        } finally {
            setCheckLoading(false);
        }
    }, []);

    // Auto-check IP when customIp changes (debounced)
    useEffect(() => {
        if (!customIp.trim()) return;
        const timer = setTimeout(() => checkIp(customIp), 600);
        return () => clearTimeout(timer);
    }, [customIp, checkIp]);

    const handleAllow = async () => {
        const ip = customIp.trim();
        if (!ip) { setError('Please enter an IP address.'); return; }
        setAddLoading(true);
        setError('');
        setSuccess('');
        try {
            const token = await getToken();
            const res = await fetch('/api/cpguard/allow-ip', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                body: JSON.stringify({ ip, reason: reason.trim() }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error);
            setSuccess(`${ip} has been added to the firewall whitelist.`);
            setReason('');
            await checkIp(ip);
        } catch (err: any) {
            setError(err.message || 'Failed to whitelist IP.');
        } finally {
            setAddLoading(false);
        }
    };

    const handleRemove = async (log: FirewallLog) => {
        if (!window.confirm(`Remove ${log.ip} from the whitelist?`)) return;
        setRemoveLoading(log.id);
        setError('');
        setSuccess('');
        try {
            const token = await getToken();
            const res = await fetch('/api/cpguard/remove-ip', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                body: JSON.stringify({ ip: log.ip, logId: log.id }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error);
            setSuccess(`${log.ip} has been removed from the whitelist.`);
            if (customIp === log.ip) await checkIp(log.ip);
        } catch (err: any) {
            setError(err.message || 'Failed to remove IP.');
        } finally {
            setRemoveLoading(null);
        }
    };

    const fmt = (ts: number) => new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    const activeEntries = logs.filter(l => !l.removedAt);
    const ip = customIp.trim();
    const alreadyWhitelisted = ipStatus?.listed && activeEntries.some(l => l.ip === ip && !l.removedAt);

    return (
        <div>
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-secondary">Firewall</h1>
                <p className="text-gray-500 mt-1">Whitelist your IP address to prevent it from being blocked by the server firewall (cPGuard).</p>
            </div>

            {/* Info banner */}
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 mb-6 flex gap-3">
                <i className="fas fa-info-circle text-blue-500 mt-0.5 flex-shrink-0"></i>
                <div className="text-sm text-blue-700">
                    <strong>How it works:</strong> If your IP gets blocked while accessing your hosting, website, or cPanel, use this page to whitelist it. Changes take effect within seconds.
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
                {/* Left: whitelist form */}
                <div className="lg:col-span-2 space-y-4">
                    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                        <h2 className="font-bold text-secondary mb-4 flex items-center gap-2">
                            <i className="fas fa-plus-circle text-primary text-sm"></i> Whitelist an IP
                        </h2>

                        {/* Current IP badge */}
                        {myIp && (
                            <div className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-2.5 mb-4 border border-gray-100">
                                <div>
                                    <p className="text-xs text-gray-400 font-semibold uppercase tracking-wide">Your current IP</p>
                                    <p className="font-mono font-bold text-secondary text-sm mt-0.5">{myIp}</p>
                                </div>
                                {customIp !== myIp && (
                                    <button onClick={() => setCustomIp(myIp)} className="text-xs text-primary font-bold hover:underline">
                                        Use this
                                    </button>
                                )}
                            </div>
                        )}

                        <div className="space-y-3">
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">IP Address</label>
                                <div className="relative">
                                    <input
                                        type="text"
                                        value={customIp}
                                        onChange={e => setCustomIp(e.target.value)}
                                        placeholder="e.g. 203.0.113.42"
                                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm font-mono outline-none focus:border-primary transition-colors pr-10"
                                    />
                                    {checkLoading && (
                                        <i className="fas fa-spinner fa-spin absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                                    )}
                                </div>

                                {/* IP status indicator */}
                                {ip && !checkLoading && ipStatus !== null && (
                                    <div className={`mt-2 flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-lg ${ipStatus.listed ? 'bg-green-50 text-green-700' : 'bg-gray-50 text-gray-500'}`}>
                                        <i className={`fas ${ipStatus.listed ? 'fa-check-circle' : 'fa-circle'}`}></i>
                                        {ipStatus.listed ? 'Already in whitelist' : 'Not currently whitelisted'}
                                    </div>
                                )}
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Reason <span className="text-gray-300 font-normal">(optional)</span></label>
                                <input
                                    type="text"
                                    value={reason}
                                    onChange={e => setReason(e.target.value)}
                                    placeholder="e.g. Home office, VPN, Mobile"
                                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-primary transition-colors"
                                />
                            </div>

                            <button
                                onClick={handleAllow}
                                disabled={addLoading || !ip || alreadyWhitelisted}
                                className="w-full bg-primary hover:bg-primaryDark text-white py-2.5 rounded-xl text-sm font-bold transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                                {addLoading
                                    ? <><i className="fas fa-spinner fa-spin"></i> Whitelisting...</>
                                    : alreadyWhitelisted
                                    ? <><i className="fas fa-check"></i> Already Whitelisted</>
                                    : <><i className="fas fa-shield-alt"></i> Whitelist IP</>}
                            </button>
                        </div>

                        {error && (
                            <div className="mt-4 bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-start gap-2 text-sm text-red-700">
                                <i className="fas fa-exclamation-circle mt-0.5 flex-shrink-0"></i>
                                <span>{error}</span>
                                <button onClick={() => setError('')} className="ml-auto text-red-400 hover:text-red-600 flex-shrink-0"><i className="fas fa-times text-xs"></i></button>
                            </div>
                        )}
                        {success && (
                            <div className="mt-4 bg-green-50 border border-green-200 rounded-xl px-4 py-3 flex items-start gap-2 text-sm text-green-700">
                                <i className="fas fa-check-circle mt-0.5 flex-shrink-0"></i>
                                <span>{success}</span>
                                <button onClick={() => setSuccess('')} className="ml-auto text-green-400 hover:text-green-600 flex-shrink-0"><i className="fas fa-times text-xs"></i></button>
                            </div>
                        )}
                    </div>
                </div>

                {/* Right: history */}
                <div className="lg:col-span-3">
                    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                        <div className="px-5 py-4 border-b border-gray-50">
                            <h2 className="font-bold text-secondary flex items-center gap-2">
                                <i className="fas fa-history text-gray-400 text-sm"></i> Whitelist History
                            </h2>
                        </div>

                        {logsLoading ? (
                            <div className="flex items-center justify-center p-12">
                                <i className="fas fa-spinner fa-spin text-2xl text-gray-300"></i>
                            </div>
                        ) : logs.length === 0 ? (
                            <div className="text-center p-12">
                                <i className="fas fa-shield-alt text-4xl text-gray-200 mb-3 block"></i>
                                <p className="text-gray-500 font-medium text-sm">No whitelist entries yet</p>
                                <p className="text-gray-400 text-xs mt-1">Whitelist an IP above to get started</p>
                            </div>
                        ) : (
                            <div className="divide-y divide-gray-50">
                                {logs.map(log => {
                                    const isActive = !log.removedAt;
                                    return (
                                        <div key={log.id} className={`flex items-start gap-4 px-5 py-4 ${!isActive ? 'opacity-50' : ''}`}>
                                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 ${isActive ? 'bg-green-100' : 'bg-gray-100'}`}>
                                                <i className={`fas text-xs ${isActive ? 'fa-shield-alt text-green-600' : 'fa-ban text-gray-400'}`}></i>
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 mb-0.5">
                                                    <span className="font-mono font-bold text-secondary text-sm">{log.ip}</span>
                                                    <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                                                        {isActive ? 'Active' : 'Removed'}
                                                    </span>
                                                </div>
                                                {log.reason && <p className="text-xs text-gray-500 truncate">{log.reason}</p>}
                                                <p className="text-xs text-gray-400 mt-0.5">{fmt(log.createdAt)} · {log.serverName || log.serverId}</p>
                                                {log.removedAt && <p className="text-xs text-gray-400">Removed: {fmt(log.removedAt)}</p>}
                                            </div>
                                            {isActive && (
                                                <button
                                                    onClick={() => handleRemove(log)}
                                                    disabled={!!removeLoading}
                                                    className="flex-shrink-0 px-3 py-1.5 text-xs font-bold text-red-500 hover:bg-red-50 border border-red-200 rounded-lg transition-colors disabled:opacity-50"
                                                    title="Remove from whitelist"
                                                >
                                                    {removeLoading === log.id
                                                        ? <i className="fas fa-spinner fa-spin"></i>
                                                        : <><i className="fas fa-times mr-1"></i>Remove</>}
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default FirewallTab;

import React, { useState, useEffect } from 'react';
import { auth } from '../../firebaseConfig';

interface VpsLogin {
    ip?: string;
    username?: string;
    password?: string;
    sshPort?: number;
    additionalIps?: string;
    controlPanelUrl?: string;
    notes?: string;
}

interface VpsService {
    id: string;
    planName: string;
    domain: string;
    status: string;
    planType?: string;
    billingCycle?: string;
    expiryDate?: string;
    price?: number;
    solusVmServerId?: number | string;
    ipAddress?: string;
    vpsLogin?: VpsLogin;
}

interface Props {
    service: VpsService;
}

type Tab = 'overview' | 'logins' | 'power' | 'console' | 'reinstall' | 'backups';

const TABS: { id: Tab; label: string; icon: string }[] = [
    { id: 'overview', label: 'Overview', icon: 'fa-server' },
    { id: 'logins', label: 'Logins', icon: 'fa-key' },
    { id: 'power', label: 'Power', icon: 'fa-power-off' },
    { id: 'console', label: 'Console', icon: 'fa-terminal' },
    { id: 'reinstall', label: 'Reinstall', icon: 'fa-sync-alt' },
    { id: 'backups', label: 'Backups', icon: 'fa-shield-alt' },
];

const SOLUS_NOT_CONNECTED = 'SolusVM2 is not configured yet. Please add your API URL and token in Server Management settings.';

const CopyBtn = ({ value }: { value: string }) => {
    const [copied, setCopied] = useState(false);
    const copy = () => {
        navigator.clipboard.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        });
    };
    return (
        <button onClick={copy}
            className={`ml-2 px-2 py-0.5 rounded text-xs font-semibold transition-colors ${copied ? 'bg-green-100 text-green-700' : 'bg-gray-100 hover:bg-gray-200 text-gray-600'}`}>
            {copied ? <><i className="fas fa-check mr-1"></i>Copied</> : <><i className="far fa-copy mr-1"></i>Copy</>}
        </button>
    );
};

const NotConnectedBanner = () => (
    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0 mt-0.5">
            <i className="fas fa-plug text-amber-600 text-sm"></i>
        </div>
        <div>
            <p className="text-sm font-semibold text-amber-800">VPS Control Panel — Coming Soon</p>
            <p className="text-xs text-amber-600 mt-0.5 leading-relaxed">
                Full VPS management controls will be available once the management panel is fully activated for your account.
                Contact support if you need immediate assistance with your VPS.
            </p>
        </div>
    </div>
);

async function getIdToken(): Promise<string> {
    const user = auth.currentUser;
    if (!user) throw new Error('Not logged in.');
    return user.getIdToken();
}

async function solusAction(serverId: string | number, endpoint: string, body: Record<string, any> = {}) {
    const idToken = await getIdToken();
    const res = await fetch(`/api/solusvm/server/${serverId}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, idToken }),
    });
    return res.json();
}

const VpsPanel: React.FC<Props> = ({ service }) => {
    const [tab, setTab] = useState<Tab>('overview');
    const [showPassword, setShowPassword] = useState(false);
    const [actionLoading, setActionLoading] = useState<string | null>(null);
    const [actionResult, setActionResult] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [newPassword, setNewPassword] = useState<string | null>(null);
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [reinstallConfirm, setReinstallConfirm] = useState('');
    const [osImages, setOsImages] = useState<{ id: number; name: string }[]>([]);
    const [selectedOs, setSelectedOs] = useState('');
    const [osLoading, setOsLoading] = useState(false);
    const [backups, setBackups] = useState<any[]>([]);
    const [snapshots, setSnapshots] = useState<any[]>([]);
    const [snapshotName, setSnapshotName] = useState('');
    const [backupsLoading, setBackupsLoading] = useState(false);
    const [snapshotsLoading, setSnapshotsLoading] = useState(false);
    const [activeBackupsTab, setActiveBackupsTab] = useState<'backups' | 'snapshots'>('backups');

    const login = service.vpsLogin || {};
    const hasLoginDetails = !!(login.ip || login.username);
    const solusId = service.solusVmServerId;
    const primaryIp = login.ip || service.ipAddress || '';

    const getStatusColor = (s: string) => {
        if (s === 'active') return 'bg-green-100 text-green-700';
        if (s === 'suspended') return 'bg-orange-100 text-orange-700';
        if (s === 'cancelled') return 'bg-red-100 text-red-700';
        return 'bg-yellow-100 text-yellow-700';
    };

    const handlePower = async (action: 'start' | 'stop' | 'restart') => {
        if (!solusId) {
            setActionError(SOLUS_NOT_CONNECTED);
            return;
        }
        setActionLoading(action);
        setActionResult(null);
        setActionError(null);
        try {
            const data = await solusAction(solusId, action);
            if (data.success) setActionResult(`Server ${action} command sent successfully.`);
            else setActionError(data.error || `Failed to ${action} server.`);
        } catch {
            setActionError('Network error. Please try again.');
        } finally {
            setActionLoading(null);
        }
    };

    const handleResetPassword = async () => {
        if (!solusId) { setActionError(SOLUS_NOT_CONNECTED); return; }
        setActionLoading('reset-password');
        setActionResult(null);
        setActionError(null);
        setNewPassword(null);
        try {
            const data = await solusAction(solusId, 'reset-password');
            if (data.success && data.password) {
                setNewPassword(data.password);
                setShowNewPassword(true);
            } else setActionError(data.error || 'Failed to reset password.');
        } catch { setActionError('Network error. Please try again.'); }
        finally { setActionLoading(null); }
    };

    const handleVnc = async () => {
        if (!solusId) { setActionError(SOLUS_NOT_CONNECTED); return; }
        setActionLoading('vnc');
        setActionError(null);
        try {
            const data = await solusAction(solusId, 'vnc');
            if (data.success && data.vnc_url) {
                window.open(data.vnc_url, '_blank');
            } else setActionError(data.error || 'Failed to get VNC URL.');
        } catch { setActionError('Network error. Please try again.'); }
        finally { setActionLoading(null); }
    };

    const handleReinstall = async () => {
        if (!solusId) { setActionError(SOLUS_NOT_CONNECTED); return; }
        if (!selectedOs) { setActionError('Please select an OS.'); return; }
        if (reinstallConfirm !== 'REINSTALL') { setActionError('Please type REINSTALL to confirm.'); return; }
        setActionLoading('reinstall');
        setActionError(null);
        try {
            const idToken = await getIdToken();
            const res = await fetch(`/api/solusvm/server/${solusId}/reinstall`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ os_id: selectedOs, idToken }),
            });
            const data = await res.json();
            if (data.success) {
                setActionResult('OS reinstallation started. This may take several minutes.');
                setReinstallConfirm('');
                setSelectedOs('');
            } else setActionError(data.error || 'Reinstall failed.');
        } catch { setActionError('Network error. Please try again.'); }
        finally { setActionLoading(null); }
    };

    const loadOsImages = async () => {
        if (osImages.length > 0) return;
        setOsLoading(true);
        try {
            const idToken = await getIdToken();
            const res = await fetch('/api/solusvm/os-images', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken }),
            });
            const data = await res.json();
            if (data.success) setOsImages(data.images || []);
        } catch {}
        finally { setOsLoading(false); }
    };

    const loadBackups = async () => {
        if (!solusId) return;
        setBackupsLoading(true);
        try {
            const idToken = await getIdToken();
            const res = await fetch(`/api/solusvm/server/${solusId}/backups`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'list', idToken }),
            });
            const data = await res.json();
            if (data.success) setBackups(data.backups || []);
        } catch {}
        finally { setBackupsLoading(false); }
    };

    const loadSnapshots = async () => {
        if (!solusId) return;
        setSnapshotsLoading(true);
        try {
            const idToken = await getIdToken();
            const res = await fetch(`/api/solusvm/server/${solusId}/snapshots`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'list', idToken }),
            });
            const data = await res.json();
            if (data.success) setSnapshots(data.snapshots || []);
        } catch {}
        finally { setSnapshotsLoading(false); }
    };

    const createBackup = async () => {
        if (!solusId) { setActionError(SOLUS_NOT_CONNECTED); return; }
        setActionLoading('backup');
        setActionError(null);
        try {
            const idToken = await getIdToken();
            const res = await fetch(`/api/solusvm/server/${solusId}/backups`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken }),
            });
            const data = await res.json();
            if (data.success) { setActionResult('Backup creation started.'); loadBackups(); }
            else setActionError(data.error || 'Failed to create backup.');
        } catch { setActionError('Network error.'); }
        finally { setActionLoading(null); }
    };

    const createSnapshot = async () => {
        if (!solusId) { setActionError(SOLUS_NOT_CONNECTED); return; }
        if (!snapshotName.trim()) { setActionError('Please enter a snapshot name.'); return; }
        setActionLoading('snapshot');
        setActionError(null);
        try {
            const idToken = await getIdToken();
            const res = await fetch(`/api/solusvm/server/${solusId}/snapshots`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: snapshotName.trim(), idToken }),
            });
            const data = await res.json();
            if (data.success) { setActionResult('Snapshot creation started.'); setSnapshotName(''); loadSnapshots(); }
            else setActionError(data.error || 'Failed to create snapshot.');
        } catch { setActionError('Network error.'); }
        finally { setActionLoading(null); }
    };

    useEffect(() => {
        setActionResult(null);
        setActionError(null);
        if (tab === 'reinstall') loadOsImages();
        if (tab === 'backups') { loadBackups(); loadSnapshots(); }
    }, [tab]);

    const dismissMessages = () => { setActionResult(null); setActionError(null); };

    return (
        <div className="mt-3 border border-gray-100 rounded-2xl overflow-hidden bg-white shadow-sm">
            <div className="flex overflow-x-auto border-b border-gray-100 bg-gray-50/60">
                {TABS.map(t => (
                    <button key={t.id} onClick={() => setTab(t.id)}
                        className={`flex items-center gap-1.5 px-4 py-3 text-xs font-bold whitespace-nowrap transition-colors border-b-2 ${tab === t.id ? 'border-primary text-primary bg-white' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
                        <i className={`fas ${t.icon} text-[11px]`}></i>
                        {t.label}
                    </button>
                ))}
            </div>

            <div className="p-5 space-y-4">
                {actionResult && (
                    <div className="bg-green-50 border border-green-200 rounded-xl p-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-sm text-green-700">
                            <i className="fas fa-check-circle"></i>
                            <span>{actionResult}</span>
                        </div>
                        <button onClick={dismissMessages} className="text-green-400 hover:text-green-600"><i className="fas fa-times text-xs"></i></button>
                    </div>
                )}
                {actionError && (
                    <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-sm text-red-700">
                            <i className="fas fa-exclamation-circle"></i>
                            <span>{actionError}</span>
                        </div>
                        <button onClick={dismissMessages} className="text-red-400 hover:text-red-600"><i className="fas fa-times text-xs"></i></button>
                    </div>
                )}

                {tab === 'overview' && (
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {[
                                { label: 'Status', value: service.status.charAt(0).toUpperCase() + service.status.slice(1), badge: getStatusColor(service.status) },
                                { label: 'Plan', value: service.planName },
                                { label: 'Billing', value: service.billingCycle ? service.billingCycle.charAt(0).toUpperCase() + service.billingCycle.slice(1) : 'Monthly' },
                                { label: 'Renewal Date', value: service.expiryDate || '—' },
                            ].map(item => (
                                <div key={item.label} className="bg-gray-50 rounded-xl p-3">
                                    <p className="text-xs text-gray-400 font-semibold uppercase tracking-wide mb-1">{item.label}</p>
                                    {item.badge
                                        ? <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-bold ${item.badge}`}>{item.value}</span>
                                        : <p className="text-sm font-bold text-gray-800">{item.value}</p>
                                    }
                                </div>
                            ))}
                        </div>

                        {primaryIp && (
                            <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 flex items-center justify-between">
                                <div>
                                    <p className="text-xs text-blue-500 font-bold uppercase tracking-wide mb-0.5">Primary IP Address</p>
                                    <p className="text-lg font-mono font-bold text-blue-800">{primaryIp}</p>
                                </div>
                                <CopyBtn value={primaryIp} />
                            </div>
                        )}

                        {!primaryIp && (
                            <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 text-sm text-gray-500 text-center">
                                <i className="fas fa-clock mr-2 text-gray-400"></i>
                                Your VPS is being set up. IP address and login details will appear here shortly.
                            </div>
                        )}

                        {service.domain && (
                            <div className="bg-gray-50 rounded-xl p-3 flex items-center justify-between">
                                <div>
                                    <p className="text-xs text-gray-400 font-semibold uppercase tracking-wide mb-0.5">Hostname</p>
                                    <p className="text-sm font-mono font-semibold text-gray-800">{service.domain}</p>
                                </div>
                                <CopyBtn value={service.domain} />
                            </div>
                        )}

                        {solusId && (
                            <div className="bg-gray-50 rounded-xl p-3">
                                <p className="text-xs text-gray-400 font-semibold uppercase tracking-wide mb-0.5">Server ID</p>
                                <p className="text-sm font-mono text-gray-600">{String(solusId)}</p>
                            </div>
                        )}
                    </div>
                )}

                {tab === 'logins' && (
                    <div className="space-y-4">
                        {!hasLoginDetails ? (
                            <div className="text-center py-8">
                                <div className="w-12 h-12 rounded-2xl bg-gray-100 flex items-center justify-center mx-auto mb-3">
                                    <i className="fas fa-key text-gray-400 text-lg"></i>
                                </div>
                                <p className="text-sm font-semibold text-gray-600">Login details not yet available</p>
                                <p className="text-xs text-gray-400 mt-1">Our team will add your VPS login credentials shortly. Check back soon or contact support.</p>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-xs text-blue-700 flex items-start gap-2">
                                    <i className="fas fa-shield-alt mt-0.5"></i>
                                    <span>Keep these credentials private and secure. Change your password after first login.</span>
                                </div>

                                {[
                                    { label: 'IP Address', value: login.ip || '', icon: 'fa-network-wired' },
                                    { label: 'SSH Port', value: String(login.sshPort || 22), icon: 'fa-plug' },
                                    { label: 'Username', value: login.username || '', icon: 'fa-user' },
                                ].map(row => row.value ? (
                                    <div key={row.label} className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3">
                                        <div className="flex items-center gap-3">
                                            <div className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center">
                                                <i className={`fas ${row.icon} text-gray-400 text-[11px]`}></i>
                                            </div>
                                            <div>
                                                <p className="text-xs text-gray-400 font-semibold">{row.label}</p>
                                                <p className="text-sm font-mono font-semibold text-gray-800">{row.value}</p>
                                            </div>
                                        </div>
                                        <CopyBtn value={row.value} />
                                    </div>
                                ) : null)}

                                {login.password && (
                                    <div className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3">
                                        <div className="flex items-center gap-3">
                                            <div className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center">
                                                <i className="fas fa-lock text-gray-400 text-[11px]"></i>
                                            </div>
                                            <div>
                                                <p className="text-xs text-gray-400 font-semibold">Password</p>
                                                <p className="text-sm font-mono font-semibold text-gray-800">
                                                    {showPassword ? login.password : '••••••••••••'}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button onClick={() => setShowPassword(!showPassword)}
                                                className="px-2 py-0.5 rounded text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-600 transition-colors">
                                                <i className={`fas ${showPassword ? 'fa-eye-slash' : 'fa-eye'} mr-1`}></i>
                                                {showPassword ? 'Hide' : 'Show'}
                                            </button>
                                            {showPassword && <CopyBtn value={login.password} />}
                                        </div>
                                    </div>
                                )}

                                {login.additionalIps && (
                                    <div className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3">
                                        <div className="flex items-center gap-3">
                                            <div className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center">
                                                <i className="fas fa-sitemap text-gray-400 text-[11px]"></i>
                                            </div>
                                            <div>
                                                <p className="text-xs text-gray-400 font-semibold">Additional IPs</p>
                                                <p className="text-sm font-mono font-semibold text-gray-800">{login.additionalIps}</p>
                                            </div>
                                        </div>
                                        <CopyBtn value={login.additionalIps} />
                                    </div>
                                )}

                                {login.controlPanelUrl && (
                                    <div className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3">
                                        <div className="flex items-center gap-3">
                                            <div className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center">
                                                <i className="fas fa-external-link-alt text-gray-400 text-[11px]"></i>
                                            </div>
                                            <div>
                                                <p className="text-xs text-gray-400 font-semibold">Control Panel</p>
                                                <p className="text-sm font-mono font-semibold text-blue-600 truncate max-w-[200px]">{login.controlPanelUrl}</p>
                                            </div>
                                        </div>
                                        <a href={login.controlPanelUrl} target="_blank" rel="noreferrer"
                                            className="px-2 py-0.5 rounded text-xs font-semibold bg-primary text-white hover:bg-primaryDark transition-colors">
                                            <i className="fas fa-external-link-alt mr-1"></i>Open
                                        </a>
                                    </div>
                                )}

                                <div className="bg-gray-50 rounded-xl p-4">
                                    <p className="text-xs text-gray-500 font-semibold mb-2">Quick SSH Command</p>
                                    <div className="flex items-center justify-between bg-gray-800 rounded-lg px-3 py-2">
                                        <code className="text-green-400 text-xs">
                                            ssh {login.username || 'root'}@{login.ip || 'YOUR_IP'} -p {login.sshPort || 22}
                                        </code>
                                        <CopyBtn value={`ssh ${login.username || 'root'}@${login.ip || 'YOUR_IP'} -p ${login.sshPort || 22}`} />
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {tab === 'power' && (
                    <div className="space-y-4">
                        {!solusId && <NotConnectedBanner />}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {[
                                { action: 'start' as const, label: 'Start', icon: 'fa-play', color: 'bg-green-500 hover:bg-green-600', desc: 'Power on your VPS' },
                                { action: 'stop' as const, label: 'Stop', icon: 'fa-stop', color: 'bg-red-500 hover:bg-red-600', desc: 'Power off your VPS' },
                                { action: 'restart' as const, label: 'Restart', icon: 'fa-redo', color: 'bg-orange-500 hover:bg-orange-600', desc: 'Reboot your VPS' },
                            ].map(btn => (
                                <button key={btn.action}
                                    onClick={() => handlePower(btn.action)}
                                    disabled={!!actionLoading || !solusId}
                                    className={`${btn.color} disabled:bg-gray-200 disabled:cursor-not-allowed text-white rounded-xl p-4 text-left transition-colors`}>
                                    <div className="flex items-center gap-2 mb-2">
                                        <i className={`fas ${actionLoading === btn.action ? 'fa-spinner fa-spin' : btn.icon} text-lg`}></i>
                                        <span className="font-bold text-base">{btn.label}</span>
                                    </div>
                                    <p className="text-xs opacity-80">{btn.desc}</p>
                                </button>
                            ))}
                        </div>
                        <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-500 flex items-start gap-2">
                            <i className="fas fa-info-circle mt-0.5 text-gray-400"></i>
                            <span>Power actions may take 15–30 seconds to complete. Stopping a running VPS without gracefully shutting down first may cause data loss.</span>
                        </div>
                    </div>
                )}

                {tab === 'console' && (
                    <div className="space-y-4">
                        {!solusId && <NotConnectedBanner />}

                        <div className="border border-gray-100 rounded-xl p-4 space-y-3">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-gray-900 flex items-center justify-center">
                                    <i className="fas fa-terminal text-green-400"></i>
                                </div>
                                <div>
                                    <p className="font-bold text-gray-800 text-sm">VNC Console</p>
                                    <p className="text-xs text-gray-500">Access your VPS directly via browser-based console</p>
                                </div>
                            </div>
                            <button onClick={handleVnc} disabled={!!actionLoading || !solusId}
                                className="w-full bg-gray-900 hover:bg-gray-800 disabled:bg-gray-200 disabled:cursor-not-allowed text-white py-2.5 rounded-xl text-sm font-bold transition-colors flex items-center justify-center gap-2">
                                {actionLoading === 'vnc' ? <><i className="fas fa-spinner fa-spin"></i>Connecting...</> : <><i className="fas fa-terminal"></i>Launch VNC Console</>}
                            </button>
                        </div>

                        <div className="border border-gray-100 rounded-xl p-4 space-y-3">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-red-50 flex items-center justify-center">
                                    <i className="fas fa-key text-red-500"></i>
                                </div>
                                <div>
                                    <p className="font-bold text-gray-800 text-sm">Reset Root Password</p>
                                    <p className="text-xs text-gray-500">Generate a new random root password for your VPS</p>
                                </div>
                            </div>
                            <button onClick={handleResetPassword} disabled={!!actionLoading || !solusId}
                                className="w-full bg-red-500 hover:bg-red-600 disabled:bg-gray-200 disabled:cursor-not-allowed text-white py-2.5 rounded-xl text-sm font-bold transition-colors flex items-center justify-center gap-2">
                                {actionLoading === 'reset-password' ? <><i className="fas fa-spinner fa-spin"></i>Resetting...</> : <><i className="fas fa-key"></i>Reset Root Password</>}
                            </button>
                            {newPassword && (
                                <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
                                    <p className="text-xs font-bold text-yellow-700 mb-2">New Root Password — Save this now!</p>
                                    <div className="flex items-center justify-between bg-white border border-yellow-200 rounded-lg px-3 py-2">
                                        <code className="font-mono text-sm text-gray-800">
                                            {showNewPassword ? newPassword : '••••••••••••'}
                                        </code>
                                        <div className="flex items-center gap-1">
                                            <button onClick={() => setShowNewPassword(!showNewPassword)}
                                                className="px-2 py-0.5 rounded text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-600">
                                                {showNewPassword ? 'Hide' : 'Show'}
                                            </button>
                                            <CopyBtn value={newPassword} />
                                        </div>
                                    </div>
                                    <p className="text-xs text-yellow-600 mt-2">This password will not be shown again after you close this panel.</p>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {tab === 'reinstall' && (
                    <div className="space-y-4">
                        {!solusId && <NotConnectedBanner />}
                        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
                            <i className="fas fa-exclamation-triangle text-red-500 mt-0.5"></i>
                            <div>
                                <p className="text-sm font-bold text-red-700">Warning: All Data Will Be Erased</p>
                                <p className="text-xs text-red-600 mt-0.5">Reinstalling the OS will permanently delete all files, databases, and configurations on your VPS. This cannot be undone.</p>
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-2">Select Operating System</label>
                            {osLoading ? (
                                <div className="text-center py-4 text-sm text-gray-400"><i className="fas fa-spinner fa-spin mr-2"></i>Loading OS images...</div>
                            ) : osImages.length === 0 ? (
                                <div className="bg-gray-50 rounded-xl p-3 text-sm text-gray-500 text-center">
                                    {solusId ? 'OS images will be available once SolusVM2 is connected.' : 'Connect SolusVM2 to see available OS images.'}
                                </div>
                            ) : (
                                <select value={selectedOs} onChange={e => setSelectedOs(e.target.value)}
                                    className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50">
                                    <option value="">— Select an OS —</option>
                                    {osImages.map(os => <option key={os.id} value={os.id}>{os.name}</option>)}
                                </select>
                            )}
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-2">Type REINSTALL to confirm</label>
                            <input type="text" value={reinstallConfirm} onChange={e => setReinstallConfirm(e.target.value)}
                                placeholder="REINSTALL"
                                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-red-400/20 focus:border-red-400 font-mono" />
                        </div>
                        <button onClick={handleReinstall}
                            disabled={!!actionLoading || !solusId || !selectedOs || reinstallConfirm !== 'REINSTALL'}
                            className="w-full bg-red-600 hover:bg-red-700 disabled:bg-gray-200 disabled:cursor-not-allowed text-white py-2.5 rounded-xl text-sm font-bold transition-colors flex items-center justify-center gap-2">
                            {actionLoading === 'reinstall' ? <><i className="fas fa-spinner fa-spin"></i>Reinstalling...</> : <><i className="fas fa-sync-alt"></i>Reinstall OS</>}
                        </button>
                    </div>
                )}

                {tab === 'backups' && (
                    <div className="space-y-4">
                        {!solusId && <NotConnectedBanner />}
                        <div className="flex border border-gray-100 rounded-xl overflow-hidden">
                            {(['backups', 'snapshots'] as const).map(t => (
                                <button key={t} onClick={() => setActiveBackupsTab(t)}
                                    className={`flex-1 py-2.5 text-sm font-bold transition-colors ${activeBackupsTab === t ? 'bg-primary text-white' : 'bg-white text-gray-500 hover:bg-gray-50'}`}>
                                    <i className={`fas ${t === 'backups' ? 'fa-shield-alt' : 'fa-camera'} mr-2`}></i>
                                    {t.charAt(0).toUpperCase() + t.slice(1)}
                                </button>
                            ))}
                        </div>

                        {activeBackupsTab === 'backups' && (
                            <div className="space-y-3">
                                <div className="flex justify-between items-center">
                                    <p className="text-sm font-bold text-gray-700">Server Backups</p>
                                    <button onClick={createBackup} disabled={!!actionLoading || !solusId}
                                        className="bg-primary hover:bg-primaryDark disabled:bg-gray-200 disabled:cursor-not-allowed text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5">
                                        {actionLoading === 'backup' ? <><i className="fas fa-spinner fa-spin"></i>Creating...</> : <><i className="fas fa-plus"></i>Create Backup</>}
                                    </button>
                                </div>
                                {backupsLoading ? (
                                    <div className="text-center py-6 text-sm text-gray-400"><i className="fas fa-spinner fa-spin mr-2"></i>Loading backups...</div>
                                ) : backups.length === 0 ? (
                                    <div className="text-center py-8">
                                        <i className="fas fa-shield-alt text-3xl text-gray-200 mb-3 block"></i>
                                        <p className="text-sm text-gray-500">{solusId ? 'No backups found.' : 'Connect SolusVM2 to manage backups.'}</p>
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {backups.map((b: any, i: number) => (
                                            <div key={b.id || i} className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3">
                                                <div>
                                                    <p className="text-sm font-semibold text-gray-800">{b.created_at || b.createdAt || '—'}</p>
                                                    <p className="text-xs text-gray-500">{b.size ? `${b.size} MB` : ''} {b.status || ''}</p>
                                                </div>
                                                <span className="text-xs px-2 py-0.5 bg-green-100 text-green-700 rounded-full font-semibold">{b.status || 'completed'}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {activeBackupsTab === 'snapshots' && (
                            <div className="space-y-3">
                                <div className="flex gap-2">
                                    <input type="text" value={snapshotName} onChange={e => setSnapshotName(e.target.value)}
                                        placeholder="Snapshot name..."
                                        className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
                                    <button onClick={createSnapshot} disabled={!!actionLoading || !solusId || !snapshotName.trim()}
                                        className="bg-primary hover:bg-primaryDark disabled:bg-gray-200 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors whitespace-nowrap flex items-center gap-1.5">
                                        {actionLoading === 'snapshot' ? <><i className="fas fa-spinner fa-spin"></i>Creating...</> : <><i className="fas fa-camera"></i>Take Snapshot</>}
                                    </button>
                                </div>
                                {snapshotsLoading ? (
                                    <div className="text-center py-6 text-sm text-gray-400"><i className="fas fa-spinner fa-spin mr-2"></i>Loading snapshots...</div>
                                ) : snapshots.length === 0 ? (
                                    <div className="text-center py-8">
                                        <i className="fas fa-camera text-3xl text-gray-200 mb-3 block"></i>
                                        <p className="text-sm text-gray-500">{solusId ? 'No snapshots found.' : 'Connect SolusVM2 to manage snapshots.'}</p>
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {snapshots.map((s: any, i: number) => (
                                            <div key={s.id || i} className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3">
                                                <div>
                                                    <p className="text-sm font-semibold text-gray-800">{s.name || `Snapshot ${i + 1}`}</p>
                                                    <p className="text-xs text-gray-500">{s.created_at || s.createdAt || '—'} {s.size ? `· ${s.size} MB` : ''}</p>
                                                </div>
                                                <span className="text-xs px-2 py-0.5 bg-blue-100 text-blue-700 rounded-full font-semibold">{s.status || 'ready'}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default VpsPanel;

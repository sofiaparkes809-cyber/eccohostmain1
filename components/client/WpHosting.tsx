import React, { useState, useEffect, useCallback } from 'react';
import { auth, db } from '../../firebaseConfig';
import { ref, get, query, orderByChild, equalTo } from 'firebase/database';
import WpSiteDetail from './WpSiteDetail';
import WpUpgradeModal from './WpUpgradeModal';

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

function StatusBadge({ status }: { status: string }) {
    const map: Record<string, string> = {
        active: 'bg-green-100 text-green-700 border-green-200',
        suspended: 'bg-yellow-100 text-yellow-700 border-yellow-200',
        pending: 'bg-green-100 text-green-700 border-green-200',
        provisioning: 'bg-gray-100 text-gray-600 border-gray-200',
        terminated: 'bg-gray-100 text-gray-500 border-gray-200',
        'provision-failed': 'bg-red-100 text-red-700 border-red-200',
    };
    return (
        <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${map[status] || 'bg-gray-100 text-gray-500 border-gray-200'}`}>
            {status === 'provisioning' ? 'Setting up...' : status}
        </span>
    );
}

function DiskBar({ used, total }: { used: number; total: number }) {
    const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
    const color = pct > 85 ? 'bg-red-500' : pct > 65 ? 'bg-yellow-500' : 'bg-primary';
    return (
        <div>
            <div className="flex justify-between text-xs text-gray-500 mb-1">
                <span>{used} MB used</span>
                <span>{total} GB total</span>
            </div>
            <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div className={`h-full ${color} rounded-full transition-all`} style={{ width: `${pct}%` }} />
            </div>
        </div>
    );
}

interface AddSiteFormProps {
    pkg: any;
    sitesUsed: number;
    onSubmit: (data: any) => Promise<void>;
    onClose: () => void;
    loading: boolean;
    error: string;
}

function AddSiteForm({ pkg, sitesUsed, onSubmit, onClose, loading, error }: AddSiteFormProps) {
    const [form, setForm] = useState({
        domain: '', wpSiteTitle: '', wpAdminUser: '', wpAdminEmail: '', phpVersion: '8.2',
    });
    const [validationError, setValidationError] = useState('');

    const set = (k: string, v: string) => { setForm(p => ({ ...p, [k]: v })); setValidationError(''); };
    const sitesLeft = (pkg?.sites || 1) - sitesUsed;

    const handleSubmit = () => {
        if (!form.domain.trim()) { setValidationError('Domain name is required.'); return; }
        if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(form.domain.trim())) { setValidationError('Enter a valid domain (e.g. yoursite.com).'); return; }
        if (form.wpAdminEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.wpAdminEmail.trim())) {
            setValidationError('WP Admin Email must be a valid email address (e.g. you@example.com).');
            return;
        }
        setValidationError('');
        onSubmit(form);
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-lg w-full">
                <div className="flex items-center justify-between mb-5">
                    <h3 className="font-bold text-xl text-gray-800">Add New WordPress Site</h3>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><i className="fas fa-times text-lg" /></button>
                </div>

                {pkg && (
                    <div className="mb-4 p-3 bg-green-50 rounded-xl flex items-center justify-between text-sm">
                        <span className="text-secondary font-medium"><i className="fas fa-box mr-2" />{pkg.name} Plan</span>
                        <span className="text-primary">{sitesLeft} site slot{sitesLeft !== 1 ? 's' : ''} remaining</span>
                    </div>
                )}

                {(validationError || error) && (
                    <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-xl text-sm">{validationError || error}</div>
                )}

                <div className="space-y-4">
                    <div>
                        <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Domain Name</label>
                        <input
                            type="text"
                            placeholder="yoursite.com"
                            value={form.domain}
                            onChange={e => set('domain', e.target.value.toLowerCase())}
                            className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                        <p className="text-xs text-gray-400 mt-1">Enter without https://. You'll point your DNS after setup.</p>
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Site Title</label>
                        <input
                            type="text"
                            placeholder="My Awesome Website"
                            value={form.wpSiteTitle}
                            onChange={e => set('wpSiteTitle', e.target.value)}
                            className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">WP Admin Username</label>
                            <input
                                type="text"
                                placeholder="admin"
                                value={form.wpAdminUser}
                                onChange={e => set('wpAdminUser', e.target.value)}
                                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">WP Admin Email</label>
                            <input
                                type="email"
                                placeholder="you@example.com"
                                value={form.wpAdminEmail}
                                onChange={e => set('wpAdminEmail', e.target.value)}
                                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                            />
                        </div>
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">PHP Version</label>
                        <select value={form.phpVersion} onChange={e => set('phpVersion', e.target.value)} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/30">
                            <option value="8.2">PHP 8.2 (Recommended)</option>
                            <option value="8.1">PHP 8.1</option>
                        </select>
                    </div>
                </div>

                <div className="flex gap-3 mt-6">
                    <button onClick={onClose} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">Cancel</button>
                    <button
                        onClick={handleSubmit}
                        disabled={loading || !form.domain}
                        className="flex-1 px-4 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark disabled:opacity-50"
                    >
                        {loading ? 'Creating...' : 'Create Site'}
                    </button>
                </div>
            </div>
        </div>
    );
}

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
                setError(r.error || 'Could not generate login link.');
            }
        } catch {
            setError('Network error. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex flex-col gap-1">
            <button
                onClick={handleClick}
                disabled={loading}
                className="flex items-center justify-center gap-2 px-3 py-2 bg-primary text-white rounded-xl text-xs font-bold hover:bg-primaryDark disabled:opacity-60"
            >
                {loading
                    ? <><i className="fas fa-spinner fa-spin" /> Logging in…</>
                    : <><i className="fab fa-wordpress" /> WP Admin</>}
            </button>
            {error && <p className="text-[10px] text-red-500 text-center leading-tight">{error}</p>}
        </div>
    );
}

// Compact DNS reminder badge — always shown on active site cards.
// "View DNS Records" opens the site detail where the full guide lives.
// Dismissed per-site via localStorage.
function DnsReminderBadge({ site, onManage }: { site: any; onManage: () => void }) {
    const lsKey = `dns-card-dismissed-${site.id}`;
    const [dismissed, setDismissed] = useState(() => {
        try { return localStorage.getItem(lsKey) === '1'; } catch { return false; }
    });

    if (dismissed) return null;

    const ipLine = site.serverIp
        ? <><span className="font-mono">{site.serverIp}</span></>
        : <span className="italic">see DNS guide inside</span>;

    return (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-3 py-2.5 flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
                <i className="fas fa-network-wired text-blue-500 flex-shrink-0 text-sm mt-0.5" />
                <div className="min-w-0">
                    <p className="text-xs font-semibold text-blue-800">DNS Setup Required</p>
                    <p className="text-[11px] text-blue-600 mt-0.5">
                        Point <span className="font-semibold">{site.domain}</span> to {ipLine}
                    </p>
                    <p className="text-[10px] text-blue-400 mt-0.5">Add an A record at your domain registrar</p>
                </div>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
                <button
                    onClick={onManage}
                    className="text-[10px] font-bold text-blue-600 bg-blue-100 hover:bg-blue-200 px-2 py-1 rounded-lg whitespace-nowrap"
                >
                    View Guide
                </button>
                <button
                    onClick={() => { try { localStorage.setItem(lsKey, '1'); } catch {} setDismissed(true); }}
                    className="text-blue-300 hover:text-blue-500 px-1"
                    title="Dismiss"
                >
                    <i className="fas fa-times text-xs" />
                </button>
            </div>
        </div>
    );
}

interface Props {
    client: any;
}

const WpHosting: React.FC<Props> = ({ client }) => {
    const [sites, setSites] = useState<any[]>([]);
    const [wpService, setWpService] = useState<any | null>(null);
    const [pkg, setPkg] = useState<any | null>(null);
    const [sitesUsed, setSitesUsed] = useState(0);
    const [loading, setLoading] = useState(true);
    const [showAddForm, setShowAddForm] = useState(false);
    const [addLoading, setAddLoading] = useState(false);
    const [addError, setAddError] = useState('');
    const [selectedSite, setSelectedSite] = useState<any | null>(null);
    const [showUpgradeModal, setShowUpgradeModal] = useState(false);
    const [upgradeSuccess, setUpgradeSuccess] = useState(false);
    const [pendingServices, setPendingServices] = useState<any[]>([]);
    const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
    const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
    const [deleteLoading, setDeleteLoading] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    const fetchData = useCallback(async () => {
        setLoading(true);
        const user = auth.currentUser;
        const [sitesR, serviceR] = await Promise.all([
            authFetch('/sites').catch(() => ({ sites: [] })),
            authFetch('/service').catch(() => ({ service: null, pkg: null, sitesUsed: 0 })),
        ]);
        setSites(sitesR.sites || []);
        setWpService(serviceR.service || null);
        setPkg(serviceR.pkg || null);
        setSitesUsed(serviceR.sitesUsed || 0);

        if (user) {
            const clientId = client?.id || `client_${user.uid}`;
            try {
                const svcsSnap = await get(query(ref(db, 'adminData/services'), orderByChild('clientId'), equalTo(clientId)));
                if (svcsSnap.exists()) {
                    const all = Object.values(svcsSnap.val() as Record<string, any>);
                    const wpPending = all.filter((s: any) =>
                        (s.type === 'wp-hosting' || s.planType === 'wordpress') &&
                        (s.status === 'pending' || s.status === 'active')
                    );
                    setPendingServices(wpPending);
                } else {
                    setPendingServices([]);
                }
            } catch {
                setPendingServices([]);
            }
        }

        setLoading(false);
    }, [client]);

    useEffect(() => { fetchData(); }, [fetchData]);

    const handleAddSite = async (form: any) => {
        setAddLoading(true);
        setAddError('');
        const r = await authFetch('/sites', 'POST', form);
        if (r.success) {
            setShowAddForm(false);
            await fetchData();
        } else {
            setAddError(r.error || 'Failed to create site');
        }
        setAddLoading(false);
    };

    const handleDeleteSite = async () => {
        if (!deleteTarget) return;
        if (deleteConfirmInput.trim().toLowerCase() !== deleteTarget.domain) {
            setDeleteError('Domain does not match. Please type the exact domain to confirm.');
            return;
        }
        setDeleteLoading(true);
        setDeleteError('');
        const r = await authFetch(`/sites/${deleteTarget.id}`, 'DELETE', { confirmDomain: deleteTarget.domain });
        setDeleteLoading(false);
        if (r.success) {
            setDeleteTarget(null);
            setDeleteConfirmInput('');
            await fetchData();
        } else {
            setDeleteError(r.error || 'Failed to delete site. Please try again.');
        }
    };

    const activeSites = sites.filter(s => s.status !== 'terminated');
    const atLimit = pkg && sitesUsed >= (pkg.sites || 1);

    if (selectedSite) {
        return (
            <WpSiteDetail
                site={selectedSite}
                packages={pkg ? [pkg] : []}
                onBack={() => { setSelectedSite(null); fetchData(); }}
            />
        );
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center py-24">
                <div className="text-center text-gray-400">
                    <i className="fas fa-spinner fa-spin text-3xl mb-3" />
                    <div>Loading your sites...</div>
                </div>
            </div>
        );
    }

    if (!wpService) {
        if (pendingServices.length > 0) {
            return (
                <div className="max-w-5xl mx-auto">
                    <div className="mb-6">
                        <h2 className="text-xl font-bold text-gray-800">My WordPress Sites</h2>
                        <p className="text-sm text-gray-500 mt-0.5">Managed WordPress hosting on OpenLiteSpeed</p>
                    </div>
                    <div className="space-y-4">
                        {pendingServices.map((svc: any) => (
                            <div key={svc.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                                <div className="p-6 border-b border-gray-50 bg-gradient-to-r from-yellow-50 to-orange-50">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-xl bg-yellow-100 flex items-center justify-center">
                                            <i className="fab fa-wordpress text-yellow-600 text-lg" />
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-gray-800">{svc.planName || 'WordPress Hosting'}</h3>
                                            {svc.domain && <p className="text-sm text-gray-500">{svc.domain}</p>}
                                        </div>
                                        <div className="ml-auto">
                                            <span className="px-3 py-1.5 rounded-full text-xs font-bold border bg-yellow-100 text-yellow-700 border-yellow-200">
                                                Pending Approval
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <div className="p-8 text-center">
                                    <div className="w-16 h-16 rounded-full bg-yellow-50 flex items-center justify-center mx-auto mb-4">
                                        <i className="fas fa-clock text-yellow-500 text-2xl" />
                                    </div>
                                    <h4 className="text-lg font-bold text-gray-700 mb-2">Your Order is Being Reviewed</h4>
                                    <p className="text-gray-400 max-w-md mx-auto mb-4 text-sm leading-relaxed">
                                        Our team is reviewing your WordPress hosting order. Once your payment is confirmed and the order is approved, your plan will be activated and you'll be able to add WordPress sites here.
                                    </p>
                                    <div className="flex flex-col sm:flex-row gap-3 justify-center items-center text-sm">
                                        <div className="inline-flex items-center gap-2 px-4 py-2 bg-yellow-50 border border-yellow-200 rounded-xl text-yellow-700 font-medium">
                                            <i className="fas fa-envelope" />
                                            You'll receive an email once your plan is activated
                                        </div>
                                        <a href="/client/invoices" className="inline-flex items-center gap-2 px-4 py-2 bg-green-50 border border-green-200 rounded-xl text-secondary font-medium hover:bg-green-100">
                                            <i className="fas fa-file-invoice" />
                                            View Invoice
                                        </a>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            );
        }
        return (
            <div className="max-w-5xl mx-auto">
                <div className="mb-6">
                    <h2 className="text-xl font-bold text-gray-800">My WordPress Sites</h2>
                    <p className="text-sm text-gray-500 mt-0.5">Managed WordPress hosting on OpenLiteSpeed</p>
                </div>
                <div className="text-center py-24 bg-white rounded-2xl border border-dashed border-gray-200">
                    <i className="fab fa-wordpress text-5xl text-gray-200 mb-4" />
                    <h3 className="text-lg font-bold text-gray-600 mb-2">No Active WordPress Hosting Plan</h3>
                    <p className="text-gray-400 mb-6 max-w-sm mx-auto">
                        Purchase a managed WordPress hosting plan to get started. Your sites will be provisioned automatically after payment.
                    </p>
                    <a
                        href="/wordpress-hosting"
                        className="inline-block px-6 py-3 bg-primary text-white rounded-xl font-bold hover:bg-primaryDark"
                    >
                        <i className="fas fa-shopping-cart mr-2" /> View Hosting Plans
                    </a>
                </div>
            </div>
        );
    }

    if (wpService.status === 'pending') {
        return (
            <div className="max-w-5xl mx-auto">
                <div className="mb-6">
                    <h2 className="text-xl font-bold text-gray-800">My WordPress Sites</h2>
                    <p className="text-sm text-gray-500 mt-0.5">Managed WordPress hosting on OpenLiteSpeed</p>
                </div>
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                    <div className="p-6 border-b border-gray-50 bg-gradient-to-r from-green-50 to-primary/5">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-green-100 flex items-center justify-center">
                                <i className="fab fa-wordpress text-primary text-lg" />
                            </div>
                            <div>
                                <h3 className="font-bold text-gray-800">{wpService.planName}</h3>
                                <p className="text-sm text-gray-500">{wpService.domain}</p>
                            </div>
                            <div className="ml-auto">
                                <span className="px-3 py-1.5 rounded-full text-xs font-bold border bg-yellow-100 text-yellow-700 border-yellow-200">
                                    Pending Approval
                                </span>
                            </div>
                        </div>
                    </div>
                    <div className="p-8 text-center">
                        <div className="w-16 h-16 rounded-full bg-yellow-50 flex items-center justify-center mx-auto mb-4">
                            <i className="fas fa-clock text-yellow-500 text-2xl" />
                        </div>
                        <h4 className="text-lg font-bold text-gray-700 mb-2">Your Order is Being Reviewed</h4>
                        <p className="text-gray-400 max-w-md mx-auto mb-6 text-sm leading-relaxed">
                            Our team is reviewing your WordPress hosting order. Once approved, your plan will be activated and you'll be able to add your WordPress sites here.
                        </p>
                        <div className="inline-flex items-center gap-2 px-4 py-2 bg-yellow-50 border border-yellow-200 rounded-xl text-sm text-yellow-700 font-medium">
                            <i className="fas fa-envelope" />
                            You'll receive an email once your plan is activated
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    const totalDiskMB = (pkg?.diskGB || 0) * 1024;
    const usedDiskMB = activeSites.reduce((sum: number, s: any) => sum + (s.diskUsedMB || 0), 0);
    const diskPct = totalDiskMB > 0 ? Math.min(100, Math.round((usedDiskMB / totalDiskMB) * 100)) : 0;
    const sitesPct = pkg ? Math.min(100, Math.round((sitesUsed / (pkg.sites || 1)) * 100)) : 0;

    const fmtDate = (d: string) => {
        if (!d) return '—';
        const dt = new Date(d);
        return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    };
    const daysUntil = (d: string) => {
        if (!d) return null;
        const diff = Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);
        return diff;
    };
    const renewalDays = daysUntil(wpService.expiryDate);
    const renewalColor = renewalDays !== null && renewalDays <= 7 ? 'text-red-600' : renewalDays !== null && renewalDays <= 30 ? 'text-yellow-600' : 'text-gray-500';

    return (
        <div className="max-w-5xl mx-auto">
            <div className="flex items-center justify-between mb-5">
                <div>
                    <h2 className="text-xl font-bold text-gray-800">My WordPress Sites</h2>
                    <p className="text-sm text-gray-500 mt-0.5">{activeSites.length} site{activeSites.length !== 1 ? 's' : ''} in your account</p>
                </div>
                <div className="flex items-center gap-2">
                    {wpService && (
                        <button
                            onClick={() => setShowUpgradeModal(true)}
                            className="px-4 py-2.5 border border-primary/40 text-primary rounded-xl text-sm font-bold hover:bg-green-50 flex items-center gap-2"
                        >
                            <i className="fas fa-arrow-up" /> Upgrade
                        </button>
                    )}
                    {!pkg ? (
                        <div className="px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-700 font-medium flex items-center gap-2">
                            <i className="fas fa-exclamation-triangle text-amber-500" />
                            Package not configured — contact support
                        </div>
                    ) : (
                        <button
                            onClick={() => { if (!atLimit) setShowAddForm(true); }}
                            disabled={!!atLimit}
                            title={atLimit ? `Site limit reached. Your ${pkg?.name} plan allows ${pkg?.sites} site(s).` : 'Add new WordPress site'}
                            className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primaryDark flex items-center gap-2 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <i className="fas fa-plus" /> Add New Site
                        </button>
                    )}
                </div>
            </div>

            {pkg && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-5">
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-green-50 rounded-xl flex items-center justify-center">
                                <i className="fab fa-wordpress text-primary text-lg" />
                            </div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="font-bold text-gray-800">{pkg.name}</span>
                                    {pkg.badge && <span className="px-2 py-0.5 bg-green-100 text-primary text-xs rounded-full font-semibold">{pkg.badge}</span>}
                                </div>
                                <span className="text-xs text-gray-400 capitalize">{wpService.billingCycle || 'monthly'} billing</span>
                            </div>
                        </div>
                        <div className="text-right text-xs text-gray-500">
                            <div>Started: <span className="font-semibold text-gray-700">{fmtDate(wpService.startDate)}</span></div>
                            <div className={renewalColor}>
                                Renews: <span className="font-semibold">{fmtDate(wpService.expiryDate)}</span>
                                {renewalDays !== null && renewalDays >= 0 && (
                                    <span className="ml-1">({renewalDays === 0 ? 'today' : `${renewalDays}d`})</span>
                                )}
                                {renewalDays !== null && renewalDays < 0 && <span className="ml-1 text-red-600">(expired)</span>}
                            </div>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <div className="flex justify-between text-xs text-gray-500 mb-1.5">
                                <span><i className="fas fa-globe mr-1 text-gray-400" />Sites</span>
                                <span className="font-semibold text-gray-700">{sitesUsed} / {pkg.sites}</span>
                            </div>
                            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                                <div className={`h-full rounded-full transition-all ${sitesPct >= 100 ? 'bg-red-500' : sitesPct >= 75 ? 'bg-yellow-500' : 'bg-primary'}`} style={{ width: `${sitesPct}%` }} />
                            </div>
                            <div className="text-xs text-gray-400 mt-1">{pkg.sites - sitesUsed} slot{pkg.sites - sitesUsed !== 1 ? 's' : ''} remaining</div>
                        </div>
                        {totalDiskMB > 0 && (
                            <div>
                                <div className="flex justify-between text-xs text-gray-500 mb-1.5">
                                    <span><i className="fas fa-hdd mr-1 text-gray-400" />Disk Usage</span>
                                    <span className="font-semibold text-gray-700">{usedDiskMB > 0 ? `${usedDiskMB} MB` : '0 MB'} / {pkg.diskGB} GB</span>
                                </div>
                                <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                                    <div className={`h-full rounded-full transition-all ${diskPct >= 90 ? 'bg-red-500' : diskPct >= 70 ? 'bg-yellow-500' : 'bg-green-500'}`} style={{ width: `${diskPct}%` }} />
                                </div>
                                <div className="text-xs text-gray-400 mt-1">{diskPct}% used</div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {!pkg && (
                <div className="mb-5 p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-3 text-sm text-amber-800">
                    <i className="fas fa-exclamation-triangle text-amber-500 flex-shrink-0 mt-0.5" />
                    <div>
                        <strong>Hosting package not configured.</strong> Your WordPress hosting plan is active, but the resource package hasn't been linked yet by our team. Please contact support and reference your order number — we'll get this sorted for you right away.
                    </div>
                </div>
            )}

            {upgradeSuccess && (
                <div className="mb-4 p-4 bg-green-50 border border-green-200 rounded-xl flex items-center gap-3 text-sm text-green-800">
                    <i className="fas fa-check-circle text-green-500 flex-shrink-0" />
                    <span>Your upgrade request has been submitted. Our team will review and apply it shortly.</span>
                    <button onClick={() => setUpgradeSuccess(false)} className="ml-auto text-green-500 hover:text-green-700"><i className="fas fa-times" /></button>
                </div>
            )}
            {atLimit && !upgradeSuccess && (
                <div className="mb-4 p-4 bg-yellow-50 border border-yellow-200 rounded-xl flex items-center gap-3 text-sm text-yellow-800">
                    <i className="fas fa-exclamation-triangle text-yellow-500 flex-shrink-0" />
                    <span>
                        You've used all <strong>{pkg?.sites}</strong> site slots on your <strong>{pkg?.name}</strong> plan.
                        To add more sites, please{' '}
                        <button onClick={() => setShowUpgradeModal(true)} className="underline font-semibold hover:text-yellow-900">upgrade your plan</button>.
                    </span>
                </div>
            )}

            {activeSites.length === 0 ? (
                <div className="text-center py-24 bg-white rounded-2xl border border-dashed border-gray-200">
                    <i className="fab fa-wordpress text-5xl text-gray-200 mb-4" />
                    <h3 className="text-lg font-bold text-gray-600 mb-2">No WordPress Sites Yet</h3>
                    <p className="text-gray-400 mb-6 max-w-sm mx-auto">Get your first managed WordPress site up and running in minutes.</p>
                    {pkg ? (
                        <button onClick={() => setShowAddForm(true)} disabled={!!atLimit} className="px-6 py-3 bg-primary text-white rounded-xl font-bold hover:bg-primaryDark disabled:opacity-50">
                            <i className="fas fa-plus mr-2" /> Create Your First Site
                        </button>
                    ) : (
                        <p className="text-sm text-amber-600 font-medium">Contact support to activate your plan before adding sites.</p>
                    )}
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {activeSites.map(site => (
                        <div
                            key={site.id}
                            className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 hover:shadow-md transition-all"
                        >
                            <div className="flex items-start justify-between mb-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-green-50 rounded-xl flex items-center justify-center flex-shrink-0">
                                        <i className="fab fa-wordpress text-primary text-lg" />
                                    </div>
                                    <div>
                                        <h3 className="font-bold text-gray-800 truncate max-w-[180px]">{site.domain}</h3>
                                        <p className="text-xs text-gray-400">{pkg?.name || 'Managed WordPress'}</p>
                                    </div>
                                </div>
                                <StatusBadge status={site.status} />
                            </div>

                            <div className="mb-4">
                                <DiskBar used={site.diskUsedMB || 0} total={pkg?.diskGB || 5} />
                            </div>

                            <div className="flex items-center gap-3 text-xs text-gray-500 mb-4">
                                <span className="flex items-center gap-1">
                                    <i className="fas fa-code text-gray-400" /> PHP {site.phpVersion || '8.2'}
                                </span>
                                {site.ssl?.issued && (
                                    <span className="flex items-center gap-1 text-green-600">
                                        <i className="fas fa-lock" /> SSL Active
                                    </span>
                                )}
                                {site.staging?.exists && (
                                    <span className="flex items-center gap-1 text-purple-600">
                                        <i className="fas fa-flask" /> Staging
                                    </span>
                                )}
                            </div>

                            {site.status === 'active' ? (
                                <div className="space-y-2">
                                    <div className="grid grid-cols-2 gap-2">
                                        <WpAdminButton site={site} />
                                        <button
                                            onClick={() => setSelectedSite(site)}
                                            className="flex items-center justify-center gap-2 px-3 py-2 bg-gray-100 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-200"
                                        >
                                            <i className="fas fa-cog" /> Manage
                                        </button>
                                    </div>
                                    <DnsReminderBadge site={site} onManage={() => setSelectedSite(site)} />
                                    <button
                                        onClick={() => { setDeleteTarget(site); setDeleteConfirmInput(''); setDeleteError(''); }}
                                        className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-red-50 text-red-600 rounded-xl text-xs font-medium hover:bg-red-100"
                                    >
                                        <i className="fas fa-trash" /> Delete Site
                                    </button>
                                </div>
                            ) : site.status === 'pending' ? (
                                <div className="bg-green-50 rounded-xl p-3 text-xs text-primary">
                                    <i className="fas fa-clock mr-2" />
                                    Awaiting provisioning. Your site will be set up shortly.
                                </div>
                            ) : site.status === 'provisioning' ? (
                                <div className="bg-purple-50 rounded-xl p-3 text-xs text-purple-600">
                                    <i className="fas fa-spinner fa-spin mr-2" />
                                    Setting up your WordPress site... This takes about 60 seconds.
                                </div>
                            ) : site.status === 'suspended' ? (
                                <div className="space-y-2">
                                    <div className="bg-yellow-50 rounded-xl p-3 text-xs text-yellow-700">
                                        <i className="fas fa-exclamation-triangle mr-2" />
                                        Site suspended. Please settle any outstanding invoices to reactivate.
                                    </div>
                                    <button
                                        onClick={() => { setDeleteTarget(site); setDeleteConfirmInput(''); setDeleteError(''); }}
                                        className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-red-50 text-red-600 rounded-xl text-xs font-medium hover:bg-red-100"
                                    >
                                        <i className="fas fa-trash" /> Delete Site
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <button
                                        onClick={() => setSelectedSite(site)}
                                        className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-gray-100 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-200"
                                    >
                                        <i className="fas fa-info-circle" /> View Details
                                    </button>
                                    <button
                                        onClick={() => { setDeleteTarget(site); setDeleteConfirmInput(''); setDeleteError(''); }}
                                        className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-red-50 text-red-600 rounded-xl text-xs font-medium hover:bg-red-100"
                                    >
                                        <i className="fas fa-trash" /> Delete Site
                                    </button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {showAddForm && (
                <AddSiteForm
                    pkg={pkg}
                    sitesUsed={sitesUsed}
                    onSubmit={handleAddSite}
                    onClose={() => setShowAddForm(false)}
                    loading={addLoading}
                    error={addError}
                />
            )}

            {showUpgradeModal && wpService && (
                <WpUpgradeModal
                    service={wpService}
                    clientId={client?.id || ''}
                    clientName={client?.displayName || client?.name || client?.email || ''}
                    onClose={() => setShowUpgradeModal(false)}
                    onSubmitted={() => {
                        setShowUpgradeModal(false);
                        setUpgradeSuccess(true);
                    }}
                />
            )}

            {deleteTarget && (
                <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-md w-full">
                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center flex-shrink-0">
                                <i className="fas fa-trash text-red-600" />
                            </div>
                            <div>
                                <h3 className="font-bold text-gray-800">Delete Website</h3>
                                <p className="text-xs text-gray-500">This action cannot be undone</p>
                            </div>
                        </div>

                        <div className="bg-red-50 border border-red-100 rounded-xl p-3 mb-4 text-sm text-red-700">
                            <p className="font-semibold mb-1">The following will be permanently deleted:</p>
                            <ul className="list-disc list-inside space-y-0.5 text-xs">
                                <li>All WordPress files and uploads</li>
                                <li>Database and all its data</li>
                                <li>Email accounts and SSL certificate</li>
                            </ul>
                        </div>

                        <p className="text-sm text-gray-600 mb-2">
                            Type <span className="font-mono font-bold text-gray-800">{deleteTarget.domain}</span> to confirm:
                        </p>
                        <input
                            type="text"
                            placeholder={deleteTarget.domain}
                            value={deleteConfirmInput}
                            onChange={e => { setDeleteConfirmInput(e.target.value); setDeleteError(''); }}
                            className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-400 mb-3"
                        />
                        {deleteError && <p className="text-xs text-red-600 mb-3">{deleteError}</p>}

                        <div className="flex gap-3">
                            <button
                                onClick={() => { setDeleteTarget(null); setDeleteConfirmInput(''); setDeleteError(''); }}
                                disabled={deleteLoading}
                                className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleDeleteSite}
                                disabled={deleteLoading || deleteConfirmInput.trim().toLowerCase() !== deleteTarget.domain}
                                className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-xl text-sm font-bold hover:bg-red-700 disabled:opacity-50"
                            >
                                {deleteLoading ? <><i className="fas fa-spinner fa-spin mr-2" />Deleting...</> : 'Delete Permanently'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default WpHosting;

import React, { useState, useEffect, useMemo } from 'react';
import { HostingService, Product, Client, Invoice, BankTransfer } from '../../types';
import { db, auth } from '../../firebaseConfig';
import { ref, get, set, onValue } from 'firebase/database';
import DomainChecker from './DomainChecker';
import InvoiceModal from './InvoiceModal';
import CancellationModal from './CancellationModal';
import UpgradeModal from './UpgradeModal';
import { useCurrency } from '../../context/CurrencyContext';
import { useAdminCurrency } from '../../utils/useAdminCurrency';
import { useContent } from '../../context/ContentContext';
import { adminHeaders } from '../../utils/adminApi';
import VpsPanel from './VpsPanel';

interface Props {
    services: HostingService[];
    loading: boolean;
    client?: Client | null;
}

const CircleStat = ({ label, value, sub, color = '#6366f1', pct = 100 }: { label: string; value: string; sub?: string; color?: string; pct?: number }) => {
    const r = 28, circ = 2 * Math.PI * r;
    const dash = circ * Math.min(Math.max(pct / 100, 0), 1);
    return (
        <div className="flex flex-col items-center gap-1">
            <div className="relative w-16 h-16">
                <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
                    <circle cx="32" cy="32" r={r} fill="none" stroke="#e5e7eb" strokeWidth="5" />
                    <circle cx="32" cy="32" r={r} fill="none" stroke={color} strokeWidth="5"
                        strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round"
                        style={{ transition: 'stroke-dasharray 0.4s ease' }} />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-[11px] font-extrabold text-gray-800 leading-none text-center">{value}</span>
                </div>
            </div>
            <p className="text-[11px] font-bold text-gray-600 text-center leading-tight">{label}</p>
            {sub && <p className="text-[10px] text-gray-400 text-center">{sub}</p>}
        </div>
    );
};

// Returns true if this service is a reseller hosting account
const isResellerService = (service: HostingService): boolean => {
    if (service.isReseller) return true;
    if ((service as any).serviceType === 'reseller') return true;
    if ((service as any).planType === 'reseller') return true;
    const plan = (service.planName || service.whmPackage || '').toLowerCase();
    return /reseller|^r\d/i.test(plan);
};

const openLoginTab = (message = 'Logging you in securely', sub = 'Please wait while we prepare your control panel access. This takes just a moment…'): Window | null => {
    const tab = window.open('about:blank', '_blank');
    if (tab) {
        tab.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Connecting…</title><style>*{margin:0;padding:0;box-sizing:border-box}body{background:#182035;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}.card{background:#fff;border-radius:20px;padding:48px 40px;text-align:center;max-width:400px;width:90%;box-shadow:0 20px 60px rgba(0,0,0,.35)}.spinner{width:52px;height:52px;border:4px solid #e5e7eb;border-top-color:#41D067;border-radius:50%;animation:spin .8s linear infinite;margin:0 auto 24px}@keyframes spin{to{transform:rotate(360deg)}}h1{color:#182035;font-size:20px;font-weight:700;margin-bottom:10px}p{color:#6b7280;font-size:14px;line-height:1.6}.logo{color:#41D067;font-size:24px;font-weight:800;margin-bottom:28px;letter-spacing:-.5px}.lock{font-size:13px;color:#9ca3af;margin-top:18px;display:flex;align-items:center;justify-content:center;gap:6px}</style></head><body><div class="card"><div class="logo">EccoHost</div><div class="spinner"></div><h1>${message}</h1><p>${sub}</p><div class="lock"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>Secure connection</div></div></body></html>`);
        tab.document.close();
    }
    return tab;
};

const loginToPanel = async (service: HostingService, target: 'cpanel' | 'whm' = 'cpanel') => {
    if (!service.cpanelUsername) {
        alert(`${target === 'whm' ? 'WHM' : 'cPanel'} access is not yet available for this service. Please contact support.`);
        return;
    }

    // Open a branded loading tab SYNCHRONOUSLY first (browsers only block window.open after async work).
    const newTab = openLoginTab(
        target === 'whm' ? 'Connecting to WHM' : 'Connecting to cPanel',
        'Please wait while we prepare your control panel access. This takes just a moment…'
    );

    const params = new URLSearchParams({ username: service.cpanelUsername, target });
    // Prefer serverId for routing (multi-server aware), fall back to legacy cpanelServer hostname
    if (service.serverId) params.set('server', service.serverId);
    else if (service.cpanelServer) params.set('server', service.cpanelServer);

    const fallbackPort = target === 'whm' ? 2086 : 2083;
    const fallbackHost = service.cpanelServer || '';
    const fallbackUrl = fallbackHost ? `https://${fallbackHost}:${fallbackPort}` : null;

    try {
        const res = await fetch(`/api/whm/autologin?${params}`);
        let data: { success: boolean; url?: string; error?: string } | null = null;
        try { data = await res.json(); } catch { /* non-JSON proxy error */ }

        if (data?.success && data.url && newTab) {
            newTab.location.href = data.url;
            return;
        }

        if (data?.error) console.error(`[${target} autologin]`, data.error, '| user:', service.cpanelUsername);
    } catch (err: any) {
        console.error(`[${target} autologin network error]`, err?.message);
    }

    // WHM failed — send the already-open tab to the login page as fallback.
    if (newTab) {
        if (fallbackUrl) { newTab.location.href = fallbackUrl; }
        else { newTab.close(); }
    } else if (fallbackUrl) {
        window.open(fallbackUrl, '_blank');
    }
};

const loginToStackCP = async (service: HostingService) => {
    const newTab = openLoginTab('Connecting to StackCP', 'Please wait while we securely log you into your StackCP control panel…');
    const params = new URLSearchParams();
    if (service.serverId) params.set('server', service.serverId);
    if (service.twentyiPackageId) params.set('packageId', service.twentyiPackageId);
    try {
        const res = await fetch(`/api/20i/autologin?${params}`);
        let data: { success: boolean; url?: string; error?: string } | null = null;
        try { data = await res.json(); } catch { /* non-JSON */ }
        if (data?.success && data.url && newTab) {
            newTab.location.href = data.url;
            return;
        }
        if (data?.error) {
            console.error('[20i autologin]', data.error);
            newTab?.close();
            alert('Could not log in to StackCP: ' + data.error);
            return;
        }
    } catch (err: any) {
        console.error('[20i autologin network error]', err?.message);
        newTab?.close();
        alert('Network error connecting to StackCP. Please try again.');
        return;
    }
    newTab?.close();
    alert('Could not generate StackCP login link. Please try again.');
};

const STATUS_STYLES: Record<string, string> = {
    active:    'bg-green-100 text-green-700',
    suspended: 'bg-red-100 text-red-700',
    cancelled: 'bg-gray-100 text-gray-600',
    pending:   'bg-yellow-100 text-yellow-700',
    expired:   'bg-red-100 text-red-700',
};

const BILLING_LABELS: Record<string, string> = {
    monthly:        'Monthly',
    quarterly:      'Quarterly',
    'semi-annually':'Semi-Annually',
    annually:       'Annually',
    biennially:     'Biannually',
    triennially:    'Triannually',
};

const BILLING_MONTHS: Record<string, number> = {
    monthly: 1, quarterly: 3, 'semi-annually': 6, annually: 12, biennially: 24, triennially: 36,
};

const CYCLE_SUFFIX: Record<string, string> = {
    monthly: '/mo', quarterly: '/qtr', 'semi-annually': '/6mo', annually: '/yr', biennially: '/2yr', triennially: '/3yr',
};

const DOMAIN_ACTIONS = [
    { id: 'register'     as const, label: 'Register New Domain',  icon: 'fa-globe',        desc: 'Search and register a new domain name' },
    { id: 'transfer'     as const, label: 'Transfer Domain',       icon: 'fa-exchange-alt', desc: 'Transfer from another registrar (EPP code required)' },
    { id: 'use-existing' as const, label: 'Use Existing Domain',   icon: 'fa-link',         desc: "Point your own domain to our servers" },
];

const InputClass = 'w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 bg-gray-50 focus:bg-white transition-all';

const ClientServices: React.FC<Props> = ({ services, loading, client }) => {
    const { convertPrice, currency } = useCurrency();
    const ac = useAdminCurrency();
    const fmtLocal = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
    const { content } = useContent();
    const tldData: any[] = (content as any).domains?.tlds || (content as any).home?.hero?.tlds || [];

    const handleChangePw = async () => {
        if (!changePwModal?.cpanelUsername) { setChangePwError('No cPanel account linked.'); return; }
        if (newPw.length < 8) { setChangePwError('Password must be at least 8 characters.'); return; }
        if (newPw !== confirmPw) { setChangePwError('Passwords do not match.'); return; }
        setChangingPw(true); setChangePwError('');
        try {
            const res = await fetch('/api/whm/changepassword', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({ username: changePwModal.cpanelUsername, newPassword: newPw }),
            });
            const data = await res.json();
            if (!data.success) { setChangePwError(data.error || 'Failed to change password.'); return; }
            setChangePwSuccess(true);
            setTimeout(() => { setChangePwModal(null); setChangePwSuccess(false); setNewPw(''); setConfirmPw(''); }, 2500);
        } catch { setChangePwError('Network error. Please try again.'); }
        finally { setChangingPw(false); }
    };

    const checkSslStatus = async (serviceId: string, domain: string, username?: string, serverId?: string) => {
        if (!domain) return;
        try {
            const params = new URLSearchParams({ domain });
            if (username) params.set('username', username);
            if (serverId) params.set('serverId', serverId);
            const res = await fetch(`/api/check-ssl?${params.toString()}`, {
                headers: username && serverId ? adminHeaders() : {},
            });
            const data = await res.json();
            setSslStatus(prev => ({ ...prev, [serviceId]: !!data.sslActive }));
        } catch {
            setSslStatus(prev => ({ ...prev, [serviceId]: false }));
        }
    };

    // Check SSL status for all active provisioned services on mount
    useEffect(() => {
        services
            .filter(s => s.cpanelProvisioned && s.status === 'active' && s.domain)
            .forEach(s => {
                setSslStatus(prev => prev[s.id] !== undefined ? prev : { ...prev, [s.id]: null });
                checkSslStatus(s.id, s.domain, s.cpanelUsername, s.serverId);
            });
    }, [services]);

    // Fetch WHM/server config to get default nameservers
    useEffect(() => {
        const unsub = onValue(ref(db, 'adminData/whmConfig'), snap => {
            if (snap.exists()) setWhmConfig(snap.val());
        });
        return () => unsub();
    }, []);

    const handleInstallSsl = async (s: HostingService) => {
        if (!s.cpanelUsername) { alert('No cPanel account linked to this service.'); return; }
        setSslLoading(prev => ({ ...prev, [s.id]: true }));
        setSslError(prev => ({ ...prev, [s.id]: '' }));
        setSslSuccess(prev => ({ ...prev, [s.id]: false }));
        try {
            const res = await fetch('/api/whm/install-ssl', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({ username: s.cpanelUsername, domain: s.domain, serverId: s.serverId }),
            });
            const data = await res.json();
            if (!data.success) { setSslError(prev => ({ ...prev, [s.id]: data.error || 'SSL installation failed.' })); return; }
            setSslSuccess(prev => ({ ...prev, [s.id]: true }));
            // AutoSSL takes 1-2 minutes — poll until cert is live (up to ~4 minutes)
            setSslLoading(prev => ({ ...prev, [s.id]: true }));
            const pollIntervals = [15000, 30000, 60000, 90000];
            for (const delay of pollIntervals) {
                await new Promise(r => setTimeout(r, delay));
                try {
                    const pollParams = new URLSearchParams({ domain: s.domain });
                    if (s.cpanelUsername) pollParams.set('username', s.cpanelUsername);
                    if (s.serverId) pollParams.set('serverId', s.serverId);
                    const checkRes = await fetch(`/api/check-ssl?${pollParams.toString()}`, { headers: adminHeaders() });
                    const checkData = await checkRes.json();
                    if (checkData.sslActive) {
                        setSslStatus(prev => ({ ...prev, [s.id]: true }));
                        setSslSuccess(prev => ({ ...prev, [s.id]: false }));
                        return;
                    }
                } catch {}
            }
            // Polling finished without SSL confirmation — do one last definitive check
            try {
                const finalParams = new URLSearchParams({ domain: s.domain });
                if (s.cpanelUsername) finalParams.set('username', s.cpanelUsername);
                if (s.serverId) finalParams.set('serverId', s.serverId);
                const finalRes = await fetch(`/api/check-ssl?${finalParams.toString()}`, { headers: adminHeaders() });
                const finalData = await finalRes.json();
                if (finalData.sslActive) {
                    setSslStatus(prev => ({ ...prev, [s.id]: true }));
                } else {
                    setSslError(prev => ({ ...prev, [s.id]: 'SSL check timed out. Refresh the page in a few minutes to see updated status.' }));
                }
            } catch {}
            setSslSuccess(prev => ({ ...prev, [s.id]: false }));
        } catch { setSslError(prev => ({ ...prev, [s.id]: 'Network error. Please try again.' })); }
        finally { setSslLoading(prev => ({ ...prev, [s.id]: false })); }
    };

    const wpLoadingPage = (domain: string) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Logging in to WordPress…</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{min-height:100vh;display:flex;align-items:center;justify-content:center;
       background:linear-gradient(135deg,#1a1a2e 0%,#16213e 50%,#0f3460 100%);
       font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#fff}
  .card{text-align:center;padding:3rem 2.5rem;max-width:420px;width:90%}
  .wp-icon{width:80px;height:80px;margin:0 auto 2rem;background:#21759b;border-radius:50%;
           display:flex;align-items:center;justify-content:center;
           box-shadow:0 0 40px rgba(33,117,155,0.5)}
  .wp-icon svg{width:48px;height:48px;fill:#fff}
  .spinner{width:56px;height:56px;border:4px solid rgba(255,255,255,0.15);
           border-top-color:#21759b;border-radius:50%;animation:spin 0.9s linear infinite;margin:0 auto 2rem}
  @keyframes spin{to{transform:rotate(360deg)}}
  h1{font-size:1.5rem;font-weight:700;margin-bottom:0.75rem;letter-spacing:-0.01em}
  p{font-size:0.95rem;color:rgba(255,255,255,0.6);line-height:1.6}
  .domain{display:inline-block;margin-top:1rem;padding:0.35rem 0.9rem;
          background:rgba(255,255,255,0.08);border-radius:999px;
          font-size:0.8rem;color:rgba(255,255,255,0.5);letter-spacing:0.02em}
  .dots span{animation:blink 1.4s infinite;opacity:0}
  .dots span:nth-child(2){animation-delay:.2s}
  .dots span:nth-child(3){animation-delay:.4s}
  @keyframes blink{0%,80%,100%{opacity:0}40%{opacity:1}}
</style>
</head>
<body>
<div class="card">
  <div class="wp-icon">
    <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 2C6.486 2 2 6.486 2 12s4.486 10 10 10 10-4.486 10-10S17.514 2 12 2zm0 1.5c1.788 0 3.45.498 4.868 1.362L5.862 16.868A8.464 8.464 0 013.5 12c0-4.687 3.813-8.5 8.5-8.5zm0 17c-1.788 0-3.45-.498-4.868-1.362l11.006-12.006A8.464 8.464 0 0120.5 12c0 4.687-3.813 8.5-8.5 8.5z"/>
    </svg>
  </div>
  <div class="spinner"></div>
  <h1>Logging you in<span class="dots"><span>.</span><span>.</span><span>.</span></span></h1>
  <p>Securely connecting you to your WordPress dashboard. This usually takes 15–20 seconds.</p>
  <div class="domain">${domain}</div>
</div>
</body>
</html>`;

    const handleWpLogin = async (s: HostingService) => {
        // WP hosting services may not have a cpanelUsername yet — fall back to domain/wp-admin
        if (!s.cpanelUsername) {
            const domain = (s as any).domain || (s as any).siteDomain;
            if (domain) {
                window.open(`https://${domain}/wp-admin`, '_blank');
            } else {
                alert('WordPress account not yet provisioned for this service.');
            }
            return;
        }
        setWpLoginLoading(prev => ({ ...prev, [s.id]: true }));
        const newTab = window.open('about:blank', '_blank');
        if (newTab) {
            newTab.document.open();
            newTab.document.write(wpLoadingPage(s.domain || s.cpanelUsername || ''));
            newTab.document.close();
        }
        try {
            const user = auth.currentUser;
            if (!user) { newTab?.close(); alert('Your session has expired. Please log in again.'); return; }
            const idToken = await user.getIdToken();
            const res = await fetch('/api/client/wp-autologin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken, serviceId: s.id }),
            });
            const data = await res.json();
            if (data.success && data.url && newTab) {
                newTab.location.href = data.url;
            } else {
                newTab?.close();
                alert(data.error || 'Could not generate WordPress login URL.');
            }
        } catch { newTab?.close(); alert('Network error. Please try again.'); }
        finally { setWpLoginLoading(prev => ({ ...prev, [s.id]: false })); }
    };

    const handleWebmailLogin = async (s: HostingService) => {
        if (!s.cpanelUsername) { alert('cPanel account not yet provisioned for this service.'); return; }
        setWebmailLoading(prev => ({ ...prev, [s.id]: true }));
        const newTab = window.open('about:blank', '_blank');
        if (newTab) {
            newTab.document.open();
            newTab.document.write(`<!DOCTYPE html><html><head><title>Opening Webmail…</title>
<style>body{font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;background:#f8fafc;color:#374151;}
.spinner{width:40px;height:40px;border:4px solid #e5e7eb;border-top-color:#6366f1;border-radius:50%;animation:spin 0.8s linear infinite;margin-bottom:16px;}
@keyframes spin{to{transform:rotate(360deg);}}p{font-size:1rem;font-weight:500;}</style></head>
<body><div class="spinner"></div><p>Opening Webmail…</p></body></html>`);
            newTab.document.close();
        }
        try {
            const user = auth.currentUser;
            if (!user) { newTab?.close(); alert('Your session has expired. Please log in again.'); return; }
            const idToken = await user.getIdToken();
            const res = await fetch('/api/client/webmail-autologin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken, serviceId: s.id }),
            });
            const data = await res.json();
            if (data.success && data.url && newTab) {
                newTab.location.href = data.url;
            } else {
                newTab?.close();
                alert(data.error || 'Could not open webmail. Please try again.');
            }
        } catch { newTab?.close(); alert('Network error. Please try again.'); }
        finally { setWebmailLoading(prev => ({ ...prev, [s.id]: false })); }
    };

    const parsePrice = (str: string): number => {
        const clean = String(str).replace(/[^0-9.]/g, '');
        return parseFloat(clean) || 0;
    };

    const allCmsPlans = useMemo(() => {
        const groups = [
            content.sharedHosting?.pricing?.plans,
            content.wordpressHosting?.pricing?.plans,
            content.vpsHosting?.pricing?.plans,
            content.resellerHosting?.pricing?.plans,
            (content as any).cloudHosting?.pricing?.plans,
        ];
        const out: any[] = [];
        groups.forEach(plans => { (plans || []).forEach((p: any) => out.push(p)); });
        return out;
    }, [content]);

    const planFeaturesMap = useMemo(() => {
        const map = new Map<string, string[]>();
        allCmsPlans.forEach((plan: any) => {
            if (plan.name && Array.isArray(plan.features)) {
                map.set(plan.name.trim().toLowerCase(), plan.features);
            }
        });
        return map;
    }, [allCmsPlans]);

    const planPricesMap = useMemo(() => {
        const map = new Map<string, { monthly: number; yearly: number; renewalMonthly: number; renewalYearly: number }>();
        allCmsPlans.forEach((plan: any) => {
            if (plan.name && (plan.monthlyPrice || plan.yearlyPrice)) {
                const m = parsePrice(plan.monthlyPrice || '0');
                const y = parsePrice(plan.yearlyPrice  || '0');
                map.set(plan.name.trim().toLowerCase(), {
                    monthly: m,
                    yearly:  y,
                    renewalMonthly: parsePrice(plan.renewalMonthlyPrice || plan.monthlyPrice || '0') || m,
                    renewalYearly:  parsePrice(plan.renewalYearlyPrice  || plan.yearlyPrice  || '0') || y,
                });
            }
        });
        return map;
    }, [allCmsPlans]);

    const [whmConfig, setWhmConfig] = useState<{ defaultNameservers?: string; host?: string } | null>(null);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [filter, setFilter] = useState<'all' | 'active' | 'suspended' | 'pending' | 'cancelled' | 'expired'>('all');
    const [typeFilter, setTypeFilter] = useState<'all' | 'reseller' | 'stackcp' | 'shared' | 'vps'>('all');
    const [cancelModal, setCancelModal] = useState<HostingService | null>(null);
    const [cancelSuccess, setCancelSuccess] = useState(false);
    const [upgradeModal, setUpgradeModal] = useState<HostingService | null>(null);
    const [upgradeSuccess, setUpgradeSuccess] = useState(false);
    const [changePwModal, setChangePwModal] = useState<HostingService | null>(null);
    const [newPw, setNewPw] = useState('');
    const [confirmPw, setConfirmPw] = useState('');
    const [changingPw, setChangingPw] = useState(false);
    const [changePwError, setChangePwError] = useState('');
    const [changePwSuccess, setChangePwSuccess] = useState(false);
    const [wpLoginLoading, setWpLoginLoading] = useState<Record<string, boolean>>({});
    const [wpPackages, setWpPackages] = useState<{ id: string; name: string; diskGB: number; databases: number; sites: number }[]>([]);
    const [wpSiteCounts, setWpSiteCounts] = useState<Record<string, number | null>>({});
    const [claimDomainModal, setClaimDomainModal] = useState<HostingService | null>(null);
    const [claimDomain, setClaimDomain] = useState('');
    const [claimSearchInput, setClaimSearchInput] = useState('');
    const [claimAvailability, setClaimAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'error'>('idle');
    const [claimDomainSubmitting, setClaimDomainSubmitting] = useState(false);
    const [claimDomainSuccess, setClaimDomainSuccess] = useState(false);
    const [sslLoading, setSslLoading] = useState<Record<string, boolean>>({});
    const [sslSuccess, setSslSuccess] = useState<Record<string, boolean>>({});
    const [sslError, setSslError] = useState<Record<string, string>>({});
    // null = not yet checked, true = active, false = inactive
    const [sslStatus, setSslStatus] = useState<Record<string, boolean | null>>({});
    const [cpanelStats, setCpanelStats] = useState<Record<string, any>>({});
    const [cpanelStatsLoading, setCpanelStatsLoading] = useState<Record<string, boolean>>({});
    const [resellerStats, setResellerStats] = useState<Record<string, any>>({});
    const [resellerStatsLoading, setResellerStatsLoading] = useState<Record<string, boolean>>({});
    const [webmailLoading, setWebmailLoading] = useState<Record<string, boolean>>({});
    const [servicePage, setServicePage] = useState(0);

    const [orderOpen, setOrderOpen]         = useState(false);
    const [orderStep, setOrderStep]         = useState(1);
    const [products, setProducts]           = useState<Product[]>([]);
    const [productsLoading, setProductsLoading] = useState(false);
    const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
    const [billingCycle, setBillingCycle]   = useState<'monthly' | 'quarterly' | 'semi-annually' | 'annually' | 'biennially' | 'triennially'>('monthly');
    const [domainAction, setDomainAction]   = useState<'register' | 'transfer' | 'use-existing'>('register');
    const [domainName, setDomainName]       = useState('');
    const [domainPrice, setDomainPrice]         = useState<number>(0);
    const [domainRenewalPrice, setDomainRenewalPrice] = useState<number>(0);
    const [eppCode, setEppCode]             = useState('');
    const [orderSubmitting, setOrderSubmitting] = useState(false);
    const [orderSuccess, setOrderSuccess]   = useState<{ orderNumber: string; invoiceNumber: string; total: number; email?: string; emailSent?: boolean } | null>(null);
    const [orderError, setOrderError]       = useState('');
    const [orderInvoice, setOrderInvoice]   = useState<Invoice | null>(null);
    const [showInvoice, setShowInvoice]     = useState(false);
    const [bankConfig, setBankConfig]       = useState<BankTransfer | null>(null);
    const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

    // Domain is free when the selected product includes a free domain with annual billing
    const domainIsFree = !!(
        selectedProduct?.specs?.freeDomainAnnual &&
        billingCycle === 'annually' &&
        domainAction === 'register' &&
        domainPrice > 0 &&
        domainName.trim()
    );

    useEffect(() => {
        get(ref(db, 'adminData/whmConfig/bankTransfer')).then(snap => {
            if (snap.exists()) { const d = snap.val(); if (d?.bankName) setBankConfig(d); }
        }).catch(() => {});
    }, []);

    useEffect(() => {
        const hasWp = services.some(s => s.serviceType === 'wordpress' || s.planType === 'wordpress');
        if (!hasWp) return;
        fetch('/api/wp-hosting/client/packages').then(r => r.json()).then(data => {
            if (data.success && Array.isArray(data.packages)) {
                setWpPackages(data.packages.map((p: any) => ({
                    id: p.id,
                    name: p.name || '',
                    diskGB: Number(p.diskGB) || 0,
                    databases: Number(p.databases) || 0,
                    sites: Number(p.sites) || 1,
                })));
            }
        }).catch(() => {});
    }, [services.length]);

    // Fetch cPanel stats when a provisioned service is expanded
    useEffect(() => {
        if (!expandedId) return;
        const s = services.find(sv => sv.id === expandedId);
        if (!s?.cpanelProvisioned || !s?.cpanelUsername) return;
        if (cpanelStats[expandedId] !== undefined || cpanelStatsLoading[expandedId]) return;
        setCpanelStatsLoading(prev => ({ ...prev, [expandedId]: true }));
        const statsParams = new URLSearchParams({ username: s.cpanelUsername });
        if (s.serverId) statsParams.set('serverId', s.serverId);
        fetch(`/api/cpanel/stats?${statsParams}`, { headers: adminHeaders() })
            .then(r => r.json())
            .then(d => {
                if (d.success) setCpanelStats(prev => ({ ...prev, [expandedId]: d.stats }));
                else setCpanelStats(prev => ({ ...prev, [expandedId]: null }));
            })
            .catch(() => setCpanelStats(prev => ({ ...prev, [expandedId]: null })))
            .finally(() => setCpanelStatsLoading(prev => ({ ...prev, [expandedId]: false })));
    }, [expandedId]);

    // Fetch reseller stats every time a provisioned reseller service is expanded.
    // No cache — fresh data on each open so the panel always reflects current WHM state.
    useEffect(() => {
        if (!expandedId) return;
        const s = services.find(sv => sv.id === expandedId);
        if (!s || !isResellerService(s)) return;
        if (!(s.cpanelProvisioned || !!s.cpanelUsername) || s.status !== 'active') return;
        if (resellerStatsLoading[expandedId]) return; // already in-flight
        setResellerStatsLoading(prev => ({ ...prev, [expandedId]: true }));
        setResellerStats(prev => ({ ...prev, [expandedId]: undefined })); // clear previous
        (async () => {
            try {
                const user = auth.currentUser;
                if (!user) return;
                const idToken = await user.getIdToken();
                const params = new URLSearchParams({ serviceId: s.id });
                const res = await fetch(`/api/whm/reseller-stats?${params}`, {
                    headers: { 'Authorization': `Bearer ${idToken}` },
                });
                const d = await res.json();
                if (d.success) setResellerStats(prev => ({ ...prev, [expandedId]: d.stats }));
                else setResellerStats(prev => ({ ...prev, [expandedId]: null }));
            } catch {
                setResellerStats(prev => ({ ...prev, [expandedId]: null }));
            } finally {
                setResellerStatsLoading(prev => ({ ...prev, [expandedId]: false }));
            }
        })();
    }, [expandedId]);

    useEffect(() => {
        if (!expandedId) return;
        const s = services.find(sv => sv.id === expandedId);
        if (!s || (s.serviceType !== 'wordpress' && s.planType !== 'wordpress')) return;
        if (wpSiteCounts[expandedId] !== undefined) return;
        setWpSiteCounts(prev => ({ ...prev, [expandedId]: null }));
        (async () => {
            try {
                const user = auth.currentUser;
                if (!user) return;
                const idToken = await user.getIdToken();
                const res = await fetch('/api/wp-hosting/client/sites', {
                    headers: { 'Authorization': `Bearer ${idToken}` },
                });
                const data = await res.json();
                if (data.success && Array.isArray(data.sites)) {
                    setWpSiteCounts(prev => ({ ...prev, [expandedId]: data.sites.length }));
                }
            } catch {}
        })();
    }, [expandedId]);

    const handleCheckDomainAvailability = async () => {
        const sld = claimSearchInput.trim().toLowerCase().replace(/\s/g, '').replace(/\.com$/, '');
        if (!sld) return;
        const fullDomain = `${sld}.com`;
        setClaimAvailability('checking');
        setClaimDomain(fullDomain);
        try {
            const res = await fetch(`/api/domain/check?domain=${encodeURIComponent(fullDomain)}`);
            const data = await res.json();
            if (data.available === true) setClaimAvailability('available');
            else if (data.available === false) setClaimAvailability('taken');
            else setClaimAvailability('error');
        } catch {
            setClaimAvailability('error');
        }
    };

    const handleClaimDomain = async () => {
        if (!claimDomainModal || !claimDomain.trim() || !client || claimAvailability !== 'available') return;
        setClaimDomainSubmitting(true);
        try {
            const now = Date.now();
            const domainId = `dom_${now}`;
            const today = new Date().toISOString().slice(0, 10);
            const nextYear = new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toISOString().slice(0, 10);
            const nsRaw = whmConfig?.defaultNameservers || '';
            const nsParts = nsRaw.split(',').map((n: string) => n.trim()).filter(Boolean);
            const ns1 = nsParts[0] || 'ns1.eccohost.com';
            const ns2 = nsParts[1] || 'ns2.eccohost.com';
            const ns3 = nsParts[2] || '';
            const ns4 = nsParts[3] || '';
            const nameservers = [ns1, ns2, ns3, ns4].filter(Boolean).join(', ');

            await set(ref(db, `adminData/domains/${domainId}`), {
                id: domainId,
                domain: claimDomain.trim().toLowerCase(),
                clientId: client.id,
                clientName: `${client.firstName} ${client.lastName}`.trim(),
                registrar: 'Eccohost',
                registrationDate: today,
                expiryDate: nextYear,
                nameservers,
                ns1, ns2, ns3, ns4,
                status: 'active',
                autoRenew: true,
                locked: true,
                whoisPrivacy: false,
                eppCode: '',
                notes: `Free domain claimed with ${claimDomainModal.planName} (Service #${claimDomainModal.id})`,
                createdAt: now,
                orderId: claimDomainModal.id,
            });

            const claimId = `fdclaim_${now}`;
            await set(ref(db, `adminData/freeDomainRequests/${claimId}`), {
                id: claimId,
                domainId,
                serviceId: claimDomainModal.id,
                clientId: client.id,
                clientName: `${client.firstName} ${client.lastName}`.trim(),
                planName: claimDomainModal.planName,
                domain: claimDomain.trim().toLowerCase(),
                requestedAt: now,
                status: 'active',
            });

            await set(ref(db, `adminData/services/${claimDomainModal.id}/freeDomainClaimed`), true);
            setClaimDomainSuccess(true);
        } catch {
            alert('Failed to register domain. Please try again or contact support.');
        } finally {
            setClaimDomainSubmitting(false);
        }
    };

    // Auto-lookup transfer price when domain name is entered for transfer
    useEffect(() => {
        if (domainAction === 'transfer' && domainName && tldData.length > 0) {
            const domainLower = domainName.toLowerCase().trim();
            const matchTld = tldData
                .filter((t: any) => domainLower.endsWith(t.extension))
                .sort((a: any, b: any) => b.extension.length - a.extension.length)[0];
            if (matchTld) {
                const transferP = parseFloat(((matchTld.transferPrice || matchTld.price || '0') as string).replace(/[^0-9.]/g, '')) || 0;
                const renewalP = parseFloat(((matchTld.renewalPrice || matchTld.price || '0') as string).replace(/[^0-9.]/g, '')) || 0;
                setDomainPrice(transferP);
                setDomainRenewalPrice(renewalP);
            } else {
                setDomainPrice(0);
                setDomainRenewalPrice(0);
            }
        } else if (domainAction !== 'register') {
            // use-existing — no domain price
            setDomainPrice(0);
            setDomainRenewalPrice(0);
        }
    }, [domainAction, domainName, tldData.length]);

    useEffect(() => {
        get(ref(db, 'adminData/products')).then(s => {
            if (s.exists()) setProducts((Object.values(s.val()) as Product[]).filter(p => p.status === 'active'));
        }).catch(() => {});
    }, []);

    useEffect(() => {
        if (orderOpen && products.length === 0) {
            setProductsLoading(true);
            get(ref(db, 'adminData/products')).then(s => {
                if (s.exists()) setProducts((Object.values(s.val()) as Product[]).filter(p => p.status === 'active'));
                setProductsLoading(false);
            }).catch(() => setProductsLoading(false));
        }
    }, [orderOpen]);

    const getDays = (dateStr: string) => Math.ceil((new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24));

    const getProductPrice = (p: Product, cycle: typeof billingCycle): number => {
        // Prioritise Firebase product prices (admin Products tab) — fall back to CMS only when zero/missing
        const fbPrice = (() => {
            if (cycle === 'monthly')        return p.pricing.monthly;
            if (cycle === 'quarterly')      return p.pricing.quarterly;
            if (cycle === 'semi-annually')  return p.pricing.semiAnnually;
            if (cycle === 'biennially')     return p.pricing.biannually || 0;
            if (cycle === 'triennially')    return p.pricing.triannually || 0;
            return p.pricing.annually;
        })();
        if (fbPrice > 0) return fbPrice;
        // Fallback: CMS prices
        const cms = planPricesMap.get(p.name.trim().toLowerCase());
        if (cms) {
            if (cycle === 'monthly')       return cms.monthly;
            if (cycle === 'quarterly')     return parseFloat((cms.monthly * 3).toFixed(2));
            if (cycle === 'semi-annually') return parseFloat((cms.monthly * 6).toFixed(2));
            if (cycle === 'biennially')    return parseFloat((cms.yearly * 2).toFixed(2));
            if (cycle === 'triennially')   return parseFloat((cms.yearly * 3).toFixed(2));
            return cms.yearly;
        }
        return fbPrice;
    };

    const getRenewalProductPrice = (p: Product, cycle: typeof billingCycle): number => {
        const cms = planPricesMap.get(p.name.trim().toLowerCase());
        if (cms) {
            if (cycle === 'monthly')       return cms.renewalMonthly || getProductPrice(p, cycle);
            if (cycle === 'quarterly')     return parseFloat((cms.renewalMonthly * 3).toFixed(2)) || getProductPrice(p, cycle);
            if (cycle === 'semi-annually') return parseFloat((cms.renewalMonthly * 6).toFixed(2)) || getProductPrice(p, cycle);
            if (cycle === 'biennially')    return parseFloat((cms.renewalYearly * 2).toFixed(2))  || getProductPrice(p, cycle);
            if (cycle === 'triennially')   return parseFloat((cms.renewalYearly * 3).toFixed(2))  || getProductPrice(p, cycle);
            return cms.renewalYearly || getProductPrice(p, cycle);
        }
        return getProductPrice(p, cycle);
    };

    const resetOrder = () => {
        setOrderStep(1);
        setSelectedProduct(null);
        setSelectedCategory(null);
        setBillingCycle('monthly');
        setDomainAction('register');
        setDomainName('');
        setEppCode('');
        setOrderError('');
        setOrderSuccess(null);
        setOrderInvoice(null);
        setShowInvoice(false);
    };

    const validateStep2 = (): string => {
        if (domainAction === 'register') {
            if (!domainName.trim()) return 'Please search for and select a domain to register.';
        } else if (domainAction === 'transfer') {
            if (!domainName.trim()) return 'Please enter the domain name you want to transfer.';
            if (!eppCode.trim()) return 'Please enter the EPP / Authorization Code for the domain.';
        } else {
            if (!domainName.trim()) return 'Please enter your existing domain name.';
        }
        return '';
    };

    const handleOrderSubmit = async () => {
        if (!client || !selectedProduct) return;
        const err = validateStep2();
        if (err) { setOrderError(err); return; }
        setOrderSubmitting(true);
        setOrderError('');
        try {
            const price = getProductPrice(selectedProduct, billingCycle);
            const _rate = currency.rate > 1 ? currency.rate : 278.50;
            const convertToLocal = (n: number) => Math.round(n * _rate * 100) / 100;
            const localHostingPrice = convertToLocal(price);

            const hasDomainReg = domainAction === 'register' && !!domainName.trim() && domainPrice > 0;
            const hasDomainTransfer = domainAction === 'transfer' && !!domainName.trim() && domainPrice > 0;
            // Free when product includes annual free domain and cycle is yearly
            const isDomainFree = hasDomainReg && domainIsFree;
            const localDomainPrice = isDomainFree ? 0 : (hasDomainReg || hasDomainTransfer) ? convertToLocal(domainPrice) : 0;
            const localTotal = localHostingPrice + localDomainPrice;

            const [invoiceSnap, orderSnap] = await Promise.all([
                get(ref(db, 'adminData/invoices')),
                get(ref(db, 'adminData/orders')),
            ]);
            const invoiceCount = invoiceSnap.exists() ? Object.keys(invoiceSnap.val()).length : 0;
            const orderCount   = orderSnap.exists()   ? Object.keys(orderSnap.val()).length   : 0;
            const invoiceNumber = `INV-${String(invoiceCount + 1).padStart(4, '0')}`;
            const orderNumber   = `ORD-${String(orderCount + 1).padStart(4, '0')}`;
            const invoiceId = `inv_${Date.now()}`;
            const orderId   = `order_${Date.now()}`;
            const serviceId = `svc_${Date.now() + 1}`;
            const dueDate = new Date(); dueDate.setDate(dueDate.getDate() + 7);
            const svcStart = new Date();
            const svcExpiry = new Date(svcStart);
            svcExpiry.setMonth(svcExpiry.getMonth() + BILLING_MONTHS[billingCycle]);
            const fmt = (d: Date) => d.toISOString().split('T')[0];

            const invoiceNotes = `Order ${orderNumber} — ${selectedProduct.name} (${BILLING_LABELS[billingCycle]})${domainName.trim() ? ` | Domain: ${domainName.trim().toLowerCase()}` : ''}`;
            const invoiceItems: { description: string; amount: number }[] = [
                { description: `${selectedProduct.name} — ${BILLING_LABELS[billingCycle]}`, amount: localHostingPrice },
            ];
            if (hasDomainReg) {
                invoiceItems.push({ description: isDomainFree ? `Domain Registration — ${domainName.trim().toLowerCase()} (FREE with annual plan)` : `Domain Registration — ${domainName.trim().toLowerCase()} (1 Year)`, amount: localDomainPrice });
            } else if (hasDomainTransfer) {
                invoiceItems.push({ description: `Domain Transfer — ${domainName.trim().toLowerCase()} (1 Year)`, amount: localDomainPrice });
            } else if (domainAction === 'transfer' && domainName.trim()) {
                invoiceItems.push({ description: `Domain Transfer — ${domainName.trim().toLowerCase()}`, amount: 0 });
            }

            const localCurrency = currency?.code || 'PKR';
            const invoiceObj: Invoice = {
                id: invoiceId, invoiceNumber,
                clientId: client.id, clientName: client.name,
                clientAddress: client.address || '',
                clientCity: client.city || '',
                clientCountry: client.country || '',
                clientPostalCode: client.postalCode || '',
                total: localTotal, status: 'unpaid',
                dueDate: fmt(dueDate), paidDate: '',
                notes: invoiceNotes, items: invoiceItems,
                currency: localCurrency,
                createdAt: Date.now(),
            };

            await set(ref(db, `adminData/invoices/${invoiceId}`), invoiceObj);

            await set(ref(db, `adminData/orders/${orderId}`), {
                id: orderId, orderNumber,
                invoiceNumber,
                planName: selectedProduct.name, planType: selectedProduct.type,
                productId: selectedProduct.id, whmPackage: selectedProduct.whmPackage || '',
                price: localTotal, billingCycle,
                domain: domainName.trim().toLowerCase(),
                domainAction,
                ...(domainAction === 'transfer' ? { eppCode: eppCode.trim() } : {}),
                clientId: client.id,
                firstName: client.name.split(' ')[0] || client.name,
                lastName: client.name.split(' ').slice(1).join(' ') || '',
                email: client.email, phone: client.phone || '',
                company: client.company || '', address: client.address || '',
                city: client.city || '', country: client.country || '',
                postalCode: client.postalCode || '',
                status: 'pending', invoiceId, serviceId, serviceIds: [serviceId],
                createdAt: Date.now(),
            });

            // Not eligible to claim later if they already registered a free domain now
            const isFreeDomainEligible = !isDomainFree && !!(selectedProduct.specs?.freeDomainAnnual && billingCycle === 'annually');
            await set(ref(db, `adminData/services/${serviceId}`), {
                id: serviceId, clientId: client.id, clientName: client.name,
                planName: selectedProduct.name, domain: domainName.trim().toLowerCase(),
                planType: selectedProduct.type || 'shared',
                price: localHostingPrice, billingCycle, status: 'pending',
                startDate: fmt(svcStart), expiryDate: fmt(svcExpiry),
                productId: selectedProduct.id, whmPackage: selectedProduct.whmPackage || '',
                invoiceId, invoiceNumber, orderId,
                notes: `Order ${orderNumber}`, createdAt: Date.now() + 1,
                ...(isFreeDomainEligible ? { freeDomainEligible: true } : {}),
            });

            if (domainAction === 'register' && domainName.trim()) {
                const domainId = `dom_${Date.now() + 2}`;
                const domainExpiry = new Date(svcStart);
                domainExpiry.setFullYear(domainExpiry.getFullYear() + 1);
                const eppGen = Math.random().toString(36).substring(2, 10).toUpperCase() + '-' + Math.random().toString(36).substring(2, 6).toUpperCase();
                await set(ref(db, `adminData/domains/${domainId}`), {
                    id: domainId,
                    domain: domainName.trim().toLowerCase(),
                    clientId: client.id,
                    clientName: client.name,
                    registrar: 'Eccohost',
                    registrationDate: fmt(svcStart),
                    expiryDate: fmt(domainExpiry),
                    nameservers: 'ns1.eccohost.com, ns2.eccohost.com, ns3.eccohost.com, ns4.eccohost.com',
                    ns1: 'ns1.eccohost.com',
                    ns2: 'ns2.eccohost.com',
                    ns3: 'ns3.eccohost.com',
                    ns4: 'ns4.eccohost.com',
                    status: 'pending',
                    autoRenew: true,
                    locked: true,
                    whoisPrivacy: false,
                    eppCode: eppGen,
                    dnsRecords: {},
                    orderId,
                    serviceId,
                    notes: `Registered via order ${orderNumber}`,
                    createdAt: Date.now() + 2,
                });
            }

            setOrderInvoice(invoiceObj);
            const emailAddr = client.email || '';
            setOrderSuccess({ orderNumber, invoiceNumber, total: localTotal, email: emailAddr });
            setOrderStep(3);

            if (emailAddr) {
                const emailPayload = {
                    name: client.name || emailAddr,
                    email: emailAddr,
                    orderNumber,
                    planName: selectedProduct.name,
                    planType: selectedProduct.type || '',
                    domain: domainName.trim().toLowerCase() || '',
                    domainAction,
                    total: localTotal,
                    invoiceNumber,
                    dueDate: fmt(dueDate),
                    items: invoiceItems,
                    clientPhone: client.phone || '',
                    clientCompany: client.company || '',
                    clientAddress: client.address || '',
                    clientCity: client.city || '',
                    clientCountry: client.country || '',
                };
                Promise.all([
                    fetch('/api/email/order-confirmation', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(emailPayload),
                    }).then(r => r.json()).catch(() => ({ success: false })),
                    fetch('/api/email/invoice', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ ...emailPayload, paymentMethods: bankConfig ? [bankConfig.bankName] : [] }),
                    }).then(r => r.json()).catch(() => ({ success: false })),
                ]).then(([orderRes, invoiceRes]) => {
                    setOrderSuccess(prev => prev ? { ...prev, emailSent: !!(orderRes?.success && invoiceRes?.success) } : prev);
                });
            }
        } catch {
            setOrderError('Something went wrong. Please try again.');
        } finally {
            setOrderSubmitting(false);
        }
    };

    const getServiceType = (s: HostingService): 'reseller' | 'stackcp' | 'vps' | 'shared' => {
        const isVpsByName = /vps|virtual/i.test(s.planName || '');
        if ((s as any).planType === 'vps' || s.serviceType === 'vps' || isVpsByName) return 'vps';
        if (s.serviceType === '20i' || (s as any).planType === '20i') return 'stackcp';
        if (isResellerService(s)) return 'reseller';
        return 'shared';
    };

    const byStatus = filter === 'all'
        ? services.filter(s => s.status !== 'cancelled' && s.status !== 'expired')
        : services.filter(s => s.status === filter);
    const filtered = typeFilter === 'all'
        ? byStatus
        : byStatus.filter(s => getServiceType(s) === typeFilter);
    const cancelledServices = services.filter(s => s.status === 'cancelled');
    const expiredServices = services.filter(s => s.status === 'expired');

    if (loading) return (
        <div className="flex items-center justify-center h-48">
            <i className="fas fa-spinner fa-spin text-2xl text-primary"></i>
        </div>
    );

    return (
        <div>
            {showInvoice && orderInvoice && (
                <InvoiceModal invoice={orderInvoice} onClose={() => setShowInvoice(false)} />
            )}

            <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
                <div>
                    <h1 className="text-2xl font-bold text-secondary">My Services</h1>
                    <p className="text-gray-500 mt-1">All your hosting plans and services</p>
                </div>
                {client && (
                    <button
                        onClick={() => { setOrderOpen(!orderOpen); if (!orderOpen) resetOrder(); }}
                        className="flex items-center gap-2 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm">
                        <i className={`fas ${orderOpen ? 'fa-times' : 'fa-plus'}`}></i>
                        {orderOpen ? 'Cancel' : 'Order New Service'}
                    </button>
                )}
            </div>

            {orderOpen && client && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm mb-6 overflow-hidden">
                    <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gray-50">
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center">
                                <i className="fas fa-shopping-cart text-primary text-sm"></i>
                            </div>
                            <div>
                                <p className="font-bold text-secondary">Order New Hosting Service</p>
                                <p className="text-xs text-gray-400">Select a plan and configure your service</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-400">
                            {['Select Plan', 'Configure', 'Confirmed'].map((label, i) => (
                                <React.Fragment key={i}>
                                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${orderStep === i + 1 ? 'bg-primary text-white' : orderStep > i + 1 ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'}`}>
                                        {orderStep > i + 1 ? <i className="fas fa-check text-[10px]"></i> : i + 1}
                                    </span>
                                    <span className="hidden sm:inline text-gray-300 font-normal">{label}</span>
                                    {i < 2 && <i className="fas fa-chevron-right text-gray-200 text-[9px]"></i>}
                                </React.Fragment>
                            ))}
                        </div>
                    </div>

                    <div className="p-6">
                        {orderStep === 1 && (
                            <div>
                                {productsLoading ? (
                                    <div className="flex items-center justify-center h-32">
                                        <i className="fas fa-spinner fa-spin text-2xl text-primary"></i>
                                    </div>
                                ) : products.length === 0 ? (
                                    <div className="text-center py-10 text-gray-400">
                                        <i className="fas fa-box-open text-3xl mb-3 block"></i>
                                        <p className="font-semibold">No products available</p>
                                        <p className="text-sm mt-1">Please contact support to order a service.</p>
                                    </div>
                                ) : !selectedCategory ? (
                                    (() => {
                                        const CATEGORY_META: Record<string, { icon: string; prefix: string; label: string; color: string }> = {
                                            shared:    { icon: 'fa-server',    prefix: 'fas', label: 'Shared Hosting',    color: 'text-primary bg-green-50' },
                                            wordpress: { icon: 'fa-wordpress', prefix: 'fab', label: 'WordPress Hosting', color: 'text-secondary bg-gray-100' },
                                            vps:       { icon: 'fa-microchip', prefix: 'fas', label: 'VPS Hosting',       color: 'text-secondary bg-gray-100' },
                                            reseller:  { icon: 'fa-users',     prefix: 'fas', label: 'Reseller Hosting',  color: 'text-primary bg-green-50' },
                                            cloud:     { icon: 'fa-cloud',     prefix: 'fas', label: 'Cloud Hosting',     color: 'text-primary bg-green-50' },
                                        };
                                        const categoryOrder = ['shared', 'wordpress', 'vps', 'reseller', 'cloud'];
                                        const available = Array.from(new Set(products.map(p => p.type)))
                                            .sort((a, b) => categoryOrder.indexOf(a) - categoryOrder.indexOf(b));
                                        return (
                                            <div>
                                                <p className="text-sm font-bold text-gray-600 mb-4">What type of hosting do you need?</p>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                                    {available.map(type => {
                                                        const meta = CATEGORY_META[type] || { icon: 'fa-server', label: `${type} hosting`, color: 'text-gray-500 bg-gray-50' };
                                                        const count = products.filter(p => p.type === type).length;
                                                        return (
                                                            <button key={type} onClick={() => { setSelectedCategory(type); setSelectedProduct(null); setOrderError(''); }}
                                                                className="flex items-center gap-4 p-5 rounded-xl border-2 border-gray-200 bg-white hover:border-primary hover:bg-primary/5 transition-all text-left group">
                                                                <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 text-xl ${meta.color} group-hover:bg-primary group-hover:text-white transition-all`}>
                                                                    <i className={`${meta.prefix} ${meta.icon}`}></i>
                                                                </div>
                                                                <div className="flex-1 min-w-0">
                                                                    <p className="font-bold text-secondary text-sm capitalize">{meta.label}</p>
                                                                    <p className="text-xs text-gray-400 mt-0.5">{count} plan{count !== 1 ? 's' : ''} available</p>
                                                                </div>
                                                                <i className="fas fa-chevron-right text-gray-300 group-hover:text-primary transition-colors text-xs"></i>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        );
                                    })()
                                ) : (
                                    <div>
                                        <div className="flex items-center gap-3 mb-5 flex-wrap justify-between">
                                            <button onClick={() => { setSelectedCategory(null); setSelectedProduct(null); setOrderError(''); }}
                                                className="flex items-center gap-2 text-sm font-semibold text-gray-500 hover:text-primary transition-colors">
                                                <i className="fas fa-arrow-left text-xs"></i> All Categories
                                            </button>
                                            <div className="flex gap-1.5 flex-wrap">
                                                {(['monthly', 'quarterly', 'semi-annually', 'annually'] as const).filter(c => {
                                                    const catProducts = products.filter(p => p.type === selectedCategory);
                                                    return catProducts.some(p => getProductPrice(p, c) > 0);
                                                }).map(c => (
                                                    <button key={c} onClick={() => setBillingCycle(c)}
                                                        className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${billingCycle === c ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                                                        {BILLING_LABELS[c]}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                            {products.filter(p => p.type === selectedCategory).map(p => {
                                                const pr = getProductPrice(p, billingCycle);
                                                const isSel = selectedProduct?.id === p.id;
                                                const cmsFeatures = planFeaturesMap.get(p.name.trim().toLowerCase());
                                                const specFeatures = p.specs ? [
                                                    ...(p.specs.freeDomainAnnual ? ['Free .com Domain (Yearly Plan)'] : []),
                                                    ...(p.specs.diskSpace  ? [`${p.specs.diskSpace} NVMe Storage`]  : []),
                                                    ...(p.specs.domains    ? [`${p.specs.domains} Websites Hosted`] : []),
                                                    ...(p.specs.emailAccounts ? [`${p.specs.emailAccounts} Email Accounts`] : []),
                                                    ...(p.specs.databases  ? [`${p.specs.databases} MySQL Databases`]: []),
                                                    ...(p.specs.bandwidth  ? [`${p.specs.bandwidth} Bandwidth`]      : []),
                                                    ...(p.specs.sslCertificate ? ['Free SSL Certificate'] : []),
                                                ] : [];
                                                // Priority: admin product features array → admin specs → CMS
                                                const features: string[] = (p.features && p.features.length > 0) ? p.features
                                                    : specFeatures.length > 0 ? specFeatures
                                                    : cmsFeatures && cmsFeatures.length > 0 ? cmsFeatures : [];
                                                return (
                                                    <button key={p.id} onClick={() => setSelectedProduct(p)}
                                                        className={`text-left p-5 rounded-xl border-2 transition-all flex flex-col ${isSel ? 'border-primary bg-primary/5 shadow-md shadow-primary/10' : 'border-gray-200 bg-white hover:border-primary/40 hover:shadow-sm'}`}>
                                                        <div className="flex items-start justify-between mb-3">
                                                            <div>
                                                                <p className="font-extrabold text-secondary">{p.name}</p>
                                                                <p className="text-xs text-gray-400 capitalize mt-0.5">{p.type} hosting</p>
                                                            </div>
                                                            <div className={`w-6 h-6 rounded-full border-2 flex-shrink-0 flex items-center justify-center ml-2 ${isSel ? 'border-primary bg-primary' : 'border-gray-300'}`}>
                                                                {isSel && <div className="w-2.5 h-2.5 rounded-full bg-white"></div>}
                                                            </div>
                                                        </div>
                                                        <div className="mb-3">
                                                            <span className="text-2xl font-extrabold text-primary">{convertPrice(`$${pr.toFixed(2)}`)}</span>
                                                            <span className="text-xs text-gray-400 font-normal ml-1">/{billingCycle === 'monthly' ? 'mo' : billingCycle === 'annually' ? 'yr' : billingCycle === 'quarterly' ? 'qtr' : '6mo'}</span>
                                                        </div>
                                                        {features.length > 0 && (
                                                            <ul className="space-y-1.5 flex-1">
                                                                {features.map((f: string, fi: number) => (
                                                                    <li key={fi} className="text-xs text-gray-600 flex items-start gap-2">
                                                                        <i className="fas fa-check-circle text-primary mt-0.5 flex-shrink-0 text-[10px]"></i>
                                                                        <span>{f}</span>
                                                                    </li>
                                                                ))}
                                                            </ul>
                                                        )}
                                                        {isSel && (
                                                            <div className="mt-3 pt-3 border-t border-primary/20">
                                                                <p className="text-xs font-bold text-primary flex items-center gap-1.5">
                                                                    <i className="fas fa-check-circle"></i> Selected
                                                                </p>
                                                            </div>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        <div className="flex items-center justify-between mt-5">
                                            <div>{orderError && <p className="text-red-500 text-sm"><i className="fas fa-exclamation-circle mr-1"></i>{orderError}</p>}</div>
                                            <button onClick={() => { if (!selectedProduct) { setOrderError('Please select a plan.'); return; } setOrderError(''); setOrderStep(2); }}
                                                className="bg-primary hover:bg-primaryDark text-white font-bold px-6 py-2.5 rounded-xl text-sm transition-all shadow-sm">
                                                Continue <i className="fas fa-arrow-right ml-2"></i>
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {orderStep === 2 && selectedProduct && (
                            <div className="space-y-5">
                                <div className="bg-primary/5 border border-primary/20 rounded-xl px-4 py-3 flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <i className="fas fa-server text-primary"></i>
                                        <div>
                                            <p className="font-bold text-secondary text-sm">{selectedProduct.name}</p>
                                            <p className="text-xs text-gray-500">{BILLING_LABELS[billingCycle]} — {convertPrice(`$${getProductPrice(selectedProduct, billingCycle).toFixed(2)}`)}</p>
                                            {getRenewalProductPrice(selectedProduct, billingCycle) > 0 && (
                                                <p className="text-xs text-gray-400 mt-0.5">
                                                    <i className="fas fa-sync-alt mr-1"></i>
                                                    Renews at {convertPrice(`$${getRenewalProductPrice(selectedProduct, billingCycle).toFixed(2)}`)} {CYCLE_SUFFIX[billingCycle]}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <button onClick={() => setOrderStep(1)} className="text-xs text-primary hover:underline font-semibold">Change</button>
                                </div>

                                <div>
                                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Billing Cycle</p>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                        {(['monthly', 'quarterly', 'semi-annually', 'annually', 'biennially', 'triennially'] as const).filter(c => getProductPrice(selectedProduct, c) > 0).map(c => (
                                            <button key={c} onClick={() => setBillingCycle(c)}
                                                className={`p-2.5 rounded-xl border-2 text-center transition-all ${billingCycle === c ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                                                <div className="font-bold text-xs text-gray-500 uppercase">{BILLING_LABELS[c]}</div>
                                                <div className="font-semibold text-gray-800 text-sm mt-0.5">{convertPrice(`$${getProductPrice(selectedProduct, c).toFixed(2)}`)}</div>
                                                <div className="text-[10px] text-gray-400">{CYCLE_SUFFIX[c]}</div>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div>
                                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Domain Option</p>
                                    <div className="grid gap-2">
                                        {DOMAIN_ACTIONS.map(opt => (
                                            <button key={opt.id}
                                                onClick={() => { setDomainAction(opt.id); setDomainName(''); setDomainPrice(0); setDomainRenewalPrice(0); setEppCode(''); setOrderError(''); }}
                                                className={`flex items-center gap-3 p-3 rounded-xl border-2 text-left transition-all ${domainAction === opt.id ? 'border-primary bg-primary/5' : 'border-gray-200 bg-white hover:border-gray-300'}`}>
                                                <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${domainAction === opt.id ? 'bg-primary text-white' : 'bg-gray-100 text-gray-500'}`}>
                                                    <i className={`fas ${opt.icon} text-sm`}></i>
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-semibold text-gray-800 text-sm">{opt.label}</p>
                                                    <p className="text-xs text-gray-400">{opt.desc}</p>
                                                </div>
                                                <div className={`w-4 h-4 rounded-full border-2 flex-shrink-0 ${domainAction === opt.id ? 'border-primary bg-primary' : 'border-gray-300'}`}>
                                                    {domainAction === opt.id && <div className="w-full h-full rounded-full flex items-center justify-center"><div className="w-1.5 h-1.5 rounded-full bg-white"></div></div>}
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {domainAction === 'register' && (
                                    <div>
                                        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Search & Select a Domain</p>
                                        {domainName ? (
                                            <div className="flex items-center gap-3 px-4 py-3 bg-green-50 border border-green-200 rounded-xl">
                                                <i className="fas fa-check-circle text-green-500 flex-shrink-0"></i>
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-bold text-green-800 truncate">{domainName}</p>
                                                    <p className="text-xs text-green-600">Selected for registration</p>
                                                </div>
                                                {domainPrice > 0 && (
                                                    <div className="text-right flex-shrink-0 mr-2">
                                                        {domainIsFree
                                                            ? <p className="font-bold text-green-700 text-sm flex items-center gap-1"><i className="fas fa-gift text-xs"></i> FREE <span className="text-xs font-normal text-green-600">with annual plan</span></p>
                                                            : <p className="font-bold text-green-800 text-sm">{convertPrice(`$${domainPrice.toFixed(2)}`)} <span className="text-xs font-normal text-green-600">/yr</span></p>
                                                        }
                                                    </div>
                                                )}
                                                <button onClick={() => { setDomainName(''); setDomainPrice(0); setDomainRenewalPrice(0); }} className="text-xs font-semibold text-gray-500 hover:text-red-500 transition-colors flex-shrink-0">
                                                    <i className="fas fa-times mr-1"></i>Change
                                                </button>
                                            </div>
                                        ) : (
                                            <DomainChecker onSelect={(domain, _tld, price, renewalP) => { setDomainName(domain); setDomainPrice(price); setDomainRenewalPrice(renewalP); setOrderError(''); }} />
                                        )}
                                    </div>
                                )}

                                {domainAction === 'transfer' && (
                                    <div className="space-y-3">
                                        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Transfer Details</p>
                                        <div>
                                            <label className="block text-xs text-gray-500 font-semibold mb-1.5">Domain Name to Transfer</label>
                                            <input
                                                value={domainName}
                                                onChange={e => setDomainName(e.target.value.toLowerCase().replace(/\s/g, ''))}
                                                placeholder="e.g. yourdomain.com"
                                                className={InputClass}
                                            />
                                            {domainPrice > 0 && domainName && (
                                                <p className="text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2 mt-2 flex items-center gap-2">
                                                    <i className="fas fa-tag"></i>
                                                    Transfer fee: <strong>{convertPrice(`$${domainPrice.toFixed(2)}`)}/yr</strong>
                                                </p>
                                            )}
                                            {domainName && domainPrice === 0 && (
                                                <p className="text-xs text-orange-600 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2 mt-2 flex items-center gap-2">
                                                    <i className="fas fa-exclamation-triangle"></i>
                                                    No transfer price found for this domain extension. Contact us for pricing.
                                                </p>
                                            )}
                                        </div>
                                        <div>
                                            <label className="block text-xs text-gray-500 font-semibold mb-1.5">EPP / Authorization Code</label>
                                            <input
                                                value={eppCode}
                                                onChange={e => setEppCode(e.target.value.trim())}
                                                placeholder="Enter EPP / Auth code from your current registrar"
                                                className={InputClass}
                                            />
                                        </div>
                                        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-800">
                                            <i className="fas fa-info-circle mr-2 text-amber-500"></i>
                                            You can find your EPP / Authorization Code in your current registrar's domain management panel. The transfer process typically takes 5–7 days.
                                        </div>
                                    </div>
                                )}

                                {domainAction === 'use-existing' && (
                                    <div>
                                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Your Domain Name</label>
                                        <input
                                            value={domainName}
                                            onChange={e => setDomainName(e.target.value.toLowerCase().replace(/\s/g, ''))}
                                            placeholder="e.g. yourdomain.com"
                                            className={InputClass}
                                        />
                                        <p className="text-xs text-gray-400 mt-2"><i className="fas fa-info-circle mr-1"></i>After activation, we'll provide you with our nameservers to update in your domain registrar.</p>
                                    </div>
                                )}

                                {/* Order Summary */}
                                {selectedProduct && (() => {
                                    const hostingAmt   = getProductPrice(selectedProduct, billingCycle);
                                    const renewalHosting = getRenewalProductPrice(selectedProduct, billingCycle);
                                    const rawDomainAmt = domainAction === 'register' && domainName && domainPrice > 0 ? domainPrice : 0;
                                    const domainAmt    = domainIsFree ? 0 : rawDomainAmt;
                                    const dueToday     = hostingAmt + domainAmt;
                                    const renewalDomain = domainAction === 'register' && domainName && domainRenewalPrice > 0 ? domainRenewalPrice : rawDomainAmt;
                                    const renewalTotalAmt = renewalHosting + renewalDomain;
                                    return (
                                        <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 space-y-3">
                                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Order Summary</p>
                                            <div className="space-y-2">
                                                <div className="flex justify-between text-sm">
                                                    <span className="text-gray-500">Hosting <span className="text-gray-400">({BILLING_LABELS[billingCycle]})</span></span>
                                                    <span className="font-semibold text-gray-800">{convertPrice(`$${hostingAmt.toFixed(2)}`)} <span className="text-gray-400 text-xs">{CYCLE_SUFFIX[billingCycle]}</span></span>
                                                </div>
                                                {(domainAmt > 0 || domainIsFree) && domainName && (
                                                    <div className="flex justify-between text-sm">
                                                        <span className="text-gray-500 truncate mr-2">Domain <span className="text-gray-400">({domainName})</span></span>
                                                        {domainIsFree
                                                            ? <span className="font-semibold text-green-600 flex-shrink-0 flex items-center gap-1"><i className="fas fa-gift text-xs"></i> FREE</span>
                                                            : <span className="font-semibold text-gray-800 flex-shrink-0">{convertPrice(`$${domainAmt.toFixed(2)}`)} <span className="text-gray-400 text-xs">/yr</span></span>
                                                        }
                                                    </div>
                                                )}
                                                <div className="flex justify-between font-bold text-gray-900 pt-2 border-t border-gray-200 text-sm">
                                                    <span>Due Today</span>
                                                    <span>{convertPrice(`$${dueToday.toFixed(2)}`)}</span>
                                                </div>
                                            </div>
                                            {renewalTotalAmt > 0 && (
                                                <div className="bg-white border border-gray-100 rounded-lg px-3 py-2.5 space-y-1.5">
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                                                        <i className="fas fa-sync-alt text-[10px]"></i> At Renewal
                                                    </p>
                                                    {renewalHosting > 0 && (
                                                        <div className="flex justify-between text-xs">
                                                            <span className="text-gray-400">Hosting</span>
                                                            <span className="font-medium text-gray-600">{convertPrice(`$${renewalHosting.toFixed(2)}`)} {CYCLE_SUFFIX[billingCycle]}</span>
                                                        </div>
                                                    )}
                                                    {renewalDomain > 0 && (
                                                        <div className="flex justify-between text-xs">
                                                            <span className="text-gray-400">Domain ({domainName})</span>
                                                            <span className="font-medium text-gray-600">{convertPrice(`$${renewalDomain.toFixed(2)}`)} /yr</span>
                                                        </div>
                                                    )}
                                                    <div className="flex justify-between text-xs font-bold text-gray-700 pt-1.5 border-t border-gray-100">
                                                        <span>Total at Renewal</span>
                                                        <span>{convertPrice(`$${renewalTotalAmt.toFixed(2)}`)} {CYCLE_SUFFIX[billingCycle]}</span>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}
                                {orderError && <p className="text-red-500 text-sm"><i className="fas fa-exclamation-circle mr-1"></i>{orderError}</p>}
                                <div className="flex gap-3">
                                    <button onClick={() => setOrderStep(1)} className="px-4 py-2.5 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition-colors text-sm">
                                        <i className="fas fa-arrow-left mr-2"></i>Back
                                    </button>
                                    <button onClick={handleOrderSubmit} disabled={orderSubmitting}
                                        className="flex-1 bg-primary hover:bg-primaryDark disabled:opacity-60 text-white font-bold py-2.5 rounded-xl text-sm transition-all shadow-sm">
                                        {orderSubmitting ? <><i className="fas fa-spinner fa-spin mr-2"></i>Placing Order…</> : <><i className="fas fa-lock mr-2"></i>Place Order — {convertPrice(`$${(getProductPrice(selectedProduct!, billingCycle) + (domainIsFree ? 0 : (domainAction === 'register' || domainAction === 'transfer') && domainName && domainPrice > 0 ? domainPrice : 0)).toFixed(2)}`)}</>}
                                    </button>
                                </div>
                                <p className="text-center text-xs text-gray-400"><i className="fas fa-shield-alt text-green-500 mr-1"></i>Your order will be reviewed and activated by our team.</p>
                            </div>
                        )}

                        {orderStep === 3 && orderSuccess && (
                            <div className="py-4 space-y-4">
                                <div className="text-center">
                                    <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-3">
                                        <i className="fas fa-check-circle text-green-500 text-2xl"></i>
                                    </div>
                                    <h3 className="text-xl font-extrabold text-gray-800 mb-1">Order Confirmed!</h3>
                                    <p className="text-gray-500 text-sm">Your service order has been submitted and will be activated shortly by our team.</p>
                                    {orderSuccess.email ? (
                                        <p className="text-xs text-gray-400 mt-1">
                                            {orderSuccess.emailSent === undefined
                                                ? <>Sending confirmation to <strong className="text-gray-600">{orderSuccess.email}</strong>&hellip;</>
                                                : orderSuccess.emailSent
                                                    ? <>Confirmation sent to <strong className="text-gray-600">{orderSuccess.email}</strong></>
                                                    : <>Email to <strong className="text-gray-600">{orderSuccess.email}</strong> failed — check spam or contact support.</>
                                            }
                                        </p>
                                    ) : null}
                                </div>

                                <div className="bg-gray-50 rounded-xl p-4 text-left space-y-2.5 border border-gray-100">
                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Order Summary</p>
                                    {[
                                        { label: 'Order',   value: orderSuccess.orderNumber },
                                        { label: 'Invoice', value: orderSuccess.invoiceNumber },
                                        { label: 'Plan',    value: selectedProduct?.name || '' },
                                        { label: 'Domain',  value: domainName },
                                        { label: 'Billing', value: BILLING_LABELS[billingCycle] },
                                        { label: 'Amount Due', value: fmtLocal(orderSuccess.total) },
                                    ].map(row => (
                                        <div key={row.label} className="flex justify-between text-sm border-b border-gray-100 pb-2 last:border-0 last:pb-0">
                                            <span className="text-gray-400">{row.label}</span>
                                            <span className="font-bold text-secondary">{row.value}</span>
                                        </div>
                                    ))}
                                </div>

                                {bankConfig && (
                                    <div className="rounded-xl border border-primary/20 overflow-hidden">
                                        <div className="bg-primary px-4 py-3">
                                            <p className="font-bold text-white text-sm flex items-center gap-2">
                                                <i className="fas fa-university"></i>Payment Instructions
                                            </p>
                                        </div>
                                        <div className="bg-primary/5 px-4 py-3 border-b border-primary/10">
                                            <p className="text-xs text-gray-500">Transfer amount</p>
                                            <p className="text-xl font-extrabold text-gray-900">{fmtLocal(orderSuccess.total)}</p>
                                            <p className="text-xs text-gray-400 mt-0.5">Use <strong className="text-gray-700">{orderSuccess.orderNumber}</strong> as your payment reference</p>
                                        </div>
                                        <div className="bg-white px-4 py-3 space-y-2">
                                            {[
                                                { label: 'Bank', value: bankConfig.bankName },
                                                { label: 'Account Name', value: bankConfig.accountName },
                                                { label: 'Account Number', value: bankConfig.accountNumber },
                                                ...(bankConfig.iban ? [{ label: 'IBAN', value: bankConfig.iban }] : []),
                                                ...(bankConfig.swift ? [{ label: 'SWIFT / BIC', value: bankConfig.swift }] : []),
                                            ].map(row => (
                                                <div key={row.label} className="flex justify-between text-sm border-b border-gray-50 pb-1.5 last:border-0">
                                                    <span className="text-gray-400">{row.label}</span>
                                                    <span className="font-semibold text-gray-800">{row.value}</span>
                                                </div>
                                            ))}
                                        </div>
                                        {bankConfig.instructions && (
                                            <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-100">
                                                <p className="text-xs text-secondary"><i className="fas fa-info-circle mr-1.5"></i>{bankConfig.instructions}</p>
                                            </div>
                                        )}
                                    </div>
                                )}

                                <div className="flex flex-wrap gap-3 justify-center pt-1">
                                    {orderInvoice && (
                                        <button onClick={() => setShowInvoice(true)}
                                            className="flex items-center gap-2 bg-secondary hover:bg-secondary/90 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-all shadow-sm">
                                            <i className="fas fa-file-invoice"></i>
                                            View Invoice
                                        </button>
                                    )}
                                    <button onClick={() => { setOrderOpen(false); resetOrder(); }}
                                        className="flex items-center gap-2 border border-gray-200 text-gray-600 hover:bg-gray-50 font-semibold px-5 py-2.5 rounded-xl text-sm transition-all">
                                        Done
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {upgradeSuccess && (
                <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 flex items-center gap-3 text-sm text-green-800 mb-2">
                    <i className="fas fa-arrow-up text-green-500 flex-shrink-0"></i>
                    <span>Your upgrade request has been submitted. Our team will review and apply it shortly.</span>
                    <button onClick={() => setUpgradeSuccess(false)} className="ml-auto text-green-600 hover:text-green-800 flex-shrink-0"><i className="fas fa-times text-xs"></i></button>
                </div>
            )}
            {cancelSuccess && (
                <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 flex items-center gap-3 text-sm text-green-800 mb-2">
                    <i className="fas fa-check-circle text-green-500 flex-shrink-0"></i>
                    <span>Your cancellation request has been submitted. Our team will review it shortly.</span>
                    <button onClick={() => setCancelSuccess(false)} className="ml-auto text-green-600 hover:text-green-800 flex-shrink-0"><i className="fas fa-times text-xs"></i></button>
                </div>
            )}

            {/* Status filter row */}
            <div className="flex gap-2 mb-2 flex-wrap">
                {(['all', 'active', 'suspended', 'pending'] as const).map(f => (
                    <button key={f} onClick={() => { setFilter(f); setServicePage(0); }}
                        className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all ${filter === f ? 'bg-secondary text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary hover:text-primary'}`}>
                        {f.charAt(0).toUpperCase() + f.slice(1)}
                        <span className="ml-1.5 text-xs opacity-60">({f === 'all' ? services.filter(s => s.status !== 'cancelled' && s.status !== 'expired').length : services.filter(s => s.status === f).length})</span>
                    </button>
                ))}
                {expiredServices.length > 0 && (
                    <button onClick={() => { setFilter('expired'); setServicePage(0); }}
                        className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all ${filter === 'expired' ? 'bg-secondary text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                        Expired
                        <span className="ml-1.5 text-xs opacity-60">({expiredServices.length})</span>
                    </button>
                )}
                <button onClick={() => { setFilter('cancelled'); setServicePage(0); }}
                    className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all ${filter === 'cancelled' ? 'bg-gray-700 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-gray-400 hover:text-gray-700'}`}>
                    Cancelled
                    <span className="ml-1.5 text-xs opacity-60">({cancelledServices.length})</span>
                </button>
            </div>

            {/* Service-type filter row — only rendered when 2+ types exist */}
            {(() => {
                const allActive = services.filter(s => s.status !== 'cancelled' && s.status !== 'expired');
                const typeDefs = [
                    { key: 'reseller' as const, label: 'Reseller',  icon: 'fa-sitemap' },
                    { key: 'stackcp'  as const, label: 'StackCP',   icon: 'fa-layer-group' },
                    { key: 'shared'   as const, label: 'Shared',    icon: 'fa-server' },
                    { key: 'vps'      as const, label: 'VPS',       icon: 'fa-microchip' },
                ].filter(t => allActive.some(s => getServiceType(s) === t.key));
                if (typeDefs.length < 2) return null;
                return (
                    <div className="flex gap-2 mb-4 flex-wrap items-center">
                        <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mr-1">Type:</span>
                        <button onClick={() => { setTypeFilter('all'); setServicePage(0); }}
                            className={`px-3.5 py-1 rounded-full text-xs font-semibold transition-all border ${typeFilter === 'all' ? 'bg-primary text-white border-primary' : 'bg-white border-gray-200 text-gray-500 hover:border-primary hover:text-primary'}`}>
                            All
                        </button>
                        {typeDefs.map(t => (
                            <button key={t.key} onClick={() => { setTypeFilter(t.key); setServicePage(0); }}
                                className={`px-3.5 py-1 rounded-full text-xs font-semibold transition-all border flex items-center gap-1.5 ${typeFilter === t.key ? 'bg-primary text-white border-primary' : 'bg-white border-gray-200 text-gray-500 hover:border-primary hover:text-primary'}`}>
                                <i className={`fas ${t.icon} text-[10px]`}></i>
                                {t.label}
                                <span className="opacity-60">({allActive.filter(s => getServiceType(s) === t.key).length})</span>
                            </button>
                        ))}
                    </div>
                );
            })()}


            {filter === 'cancelled' ? (
                cancelledServices.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-gray-100 p-14 text-center">
                        <i className="fas fa-ban text-4xl text-gray-200 mb-4 block"></i>
                        <p className="font-semibold text-gray-500">No cancelled services</p>
                        <p className="text-sm text-gray-400 mt-1">Cancelled hosting services will appear here</p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {cancelledServices.sort((a, b) => (b.cancelledAt || b.createdAt) - (a.cancelledAt || a.createdAt)).map(s => (
                            <div key={s.id} className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm">
                                <div className="p-5">
                                    <div className="flex items-start justify-between gap-3 mb-4">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-11 h-11 rounded-xl bg-gray-200 flex items-center justify-center flex-shrink-0">
                                                <i className="fas fa-server text-gray-400 text-sm"></i>
                                            </div>
                                            <div className="min-w-0">
                                                <p className="font-bold text-gray-700 truncate">{s.domain}</p>
                                                <p className="text-sm text-gray-400">{s.planName}</p>
                                            </div>
                                        </div>
                                        <span className="flex-shrink-0 text-xs font-bold px-3 py-1.5 rounded-full bg-gray-100 text-gray-500">Cancelled</span>
                                    </div>
                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                                        {[
                                            { label: 'Domain',             value: s.domain },
                                            { label: 'Hosting Package',    value: s.planName },
                                            { label: 'Price',              value: `${ac.format(s.price)} / ${s.billingCycle}` },
                                            { label: 'Registration Date',  value: s.startDate ? new Date(s.startDate).toLocaleDateString() : '—' },
                                            { label: 'Cancellation Date',  value: s.cancelledAt ? new Date(s.cancelledAt).toLocaleDateString() : '—', highlight: 'text-red-500' },
                                            { label: 'Billing Cycle',      value: s.billingCycle.charAt(0).toUpperCase() + s.billingCycle.slice(1) },
                                        ].map(row => (
                                            <div key={row.label}>
                                                <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">{row.label}</p>
                                                <p className={`font-semibold text-gray-700 capitalize ${row.highlight || ''}`}>{row.value}</p>
                                            </div>
                                        ))}
                                    </div>
                                    {s.cancellationReason && (
                                        <div className="mt-4 pt-4 border-t border-gray-100">
                                            <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">Cancellation Reason</p>
                                            <p className="text-sm text-gray-600">{s.cancellationReason}</p>
                                        </div>
                                    )}
                                    {s.notes && (
                                        <div className="mt-3 pt-3 border-t border-gray-100">
                                            <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">Notes</p>
                                            <p className="text-sm text-gray-500">{s.notes}</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-100 p-14 text-center">
                    <i className="fas fa-server text-4xl text-gray-200 mb-4 block"></i>
                    <p className="font-semibold text-gray-500">No services found</p>
                    <p className="text-sm text-gray-400 mt-1">Your hosting plans will appear here once activated</p>
                    {client && !orderOpen && (
                        <button onClick={() => setOrderOpen(true)} className="mt-4 bg-primary hover:bg-primaryDark text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-all">
                            <i className="fas fa-plus mr-2"></i>Order New Service
                        </button>
                    )}
                </div>
            ) : (
                <div className="space-y-5">
                    {((() => {
                        const SERVICES_PER_PAGE = 5;
                        const sorted = [...filtered].sort((a, b) => b.createdAt - a.createdAt);
                        const totalPages = Math.ceil(sorted.length / SERVICES_PER_PAGE);
                        const safePage = Math.min(servicePage, Math.max(0, totalPages - 1));
                        return sorted.slice(safePage * SERVICES_PER_PAGE, (safePage + 1) * SERVICES_PER_PAGE);
                    })()).map(s => {
                        const days = getDays(s.expiryDate);
                        const expiringSoon = days > 0 && days <= 30;
                        const expired = days <= 0;
                        const open = expandedId === s.id;
                        const isVpsByName = /\bvps\b/i.test(s.planName || '');
                        const svcType = ((s as any).planType === 'vps' || s.serviceType === 'vps' || isVpsByName) ? 'vps' : (s.serviceType || (isResellerService(s) ? 'reseller' : 'shared'));

                        // Service icon & gradient based on type
                        const isWp = s.serviceType === 'wordpress' || s.planType === 'wordpress';
                        const serviceIcon = isWp ? 'fab fa-wordpress' : svcType === 'reseller' ? 'fas fa-sitemap' : svcType === 'vps' ? 'fas fa-microchip' : svcType === '20i' ? 'fas fa-layer-group' : 'fas fa-server';
                        const iconGradient = isWp ? 'from-blue-500 to-blue-700' : svcType === 'reseller' ? 'from-purple-500 to-purple-700' : svcType === 'vps' ? 'from-orange-500 to-orange-700' : svcType === '20i' ? 'from-teal-500 to-teal-700' : 'from-indigo-500 to-indigo-700';
                        const accentBar = expired ? 'from-red-400 to-red-500' : expiringSoon ? 'from-yellow-400 to-orange-400' : s.status === 'active' ? 'from-green-400 to-emerald-500' : s.status === 'suspended' ? 'from-red-400 to-red-500' : s.status === 'pending' ? 'from-yellow-400 to-amber-400' : 'from-gray-300 to-gray-400';

                        // Free domain claim: show if service was stamped freeDomainEligible at order time,
                        // OR if the product itself has freeDomainAnnual and billing is annual
                        // (fallback for services created before the flag was introduced).
                        const svcProduct = products.find(p => p.id === s.productId);
                        const productGrantsFree = !!(svcProduct?.specs?.freeDomainAnnual && s.billingCycle === 'annually');
                        const canClaimDomain = s.status === 'active' && !s.freeDomainClaimed
                            && (s.freeDomainEligible === true || productGrantsFree);

                        // Nameserver info
                        const nsRaw = whmConfig?.defaultNameservers || '';
                        const nsParts = nsRaw.split(',').map((n: string) => n.trim()).filter(Boolean);
                        const ns1 = nsParts[0] || '';
                        const ns2 = nsParts[1] || '';
                        const serverHost = s.cpanelServer || '';

                        // Primary login button (always visible in header)
                        const primaryLogin = (() => {
                            if (s.status === 'expired') return null;
                            if (svcType === '20i' && s.status === 'active') return (
                                <button onClick={() => loginToStackCP(s)} className="flex items-center gap-2 px-4 py-2 bg-secondary hover:bg-secondary/90 text-white rounded-xl text-sm font-bold transition-all shadow-sm">
                                    <i className="fas fa-layer-group text-xs"></i>StackCP
                                </button>
                            );
                            if (svcType === 'vps') return null;
                            if ((s.cpanelProvisioned || !!s.cpanelUsername) && s.status === 'active') return svcType === 'reseller' ? (
                                <button onClick={() => loginToPanel(s, 'whm')} className="flex items-center gap-2 px-4 py-2 bg-secondary hover:bg-secondary/90 text-white rounded-xl text-sm font-bold transition-all shadow-sm">
                                    <i className="fas fa-server text-xs"></i>Login to WHM
                                </button>
                            ) : (
                                <button onClick={() => loginToPanel(s, 'cpanel')} className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primaryDark text-white rounded-xl text-sm font-bold transition-all shadow-sm">
                                    <i className="fas fa-terminal text-xs"></i>Login to cPanel
                                </button>
                            );
                            return null;
                        })();

                        return (
                            <div key={s.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden transition-all duration-200 hover:shadow-md hover:border-gray-200">
                                {/* Top accent bar */}
                                <div className={`h-1.5 bg-gradient-to-r ${accentBar}`} />

                                {/* Card header */}
                                <div className="p-5 sm:p-6">
                                    <div className="flex items-start gap-4">
                                        {/* Icon */}
                                        <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${iconGradient} flex items-center justify-center shadow-md flex-shrink-0`}>
                                            <i className={`${serviceIcon} text-white text-xl`}></i>
                                        </div>

                                        {/* Info block */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                                <h3 className="text-base sm:text-lg font-bold text-gray-900 truncate">{s.domain}</h3>
                                                <span className={`flex-shrink-0 text-xs font-bold px-2.5 py-1 rounded-full ${STATUS_STYLES[s.status] || 'bg-gray-100 text-gray-600'}`}>
                                                    {s.status.charAt(0).toUpperCase() + s.status.slice(1)}
                                                </span>
                                                {expiringSoon && <span className="flex-shrink-0 text-xs font-semibold bg-yellow-50 border border-yellow-200 text-yellow-700 px-2 py-0.5 rounded-full flex items-center gap-1"><i className="fas fa-clock text-[10px]"></i>{days}d left</span>}
                                                {expired && <span className="flex-shrink-0 text-xs font-semibold bg-red-50 border border-red-200 text-red-700 px-2 py-0.5 rounded-full flex items-center gap-1"><i className="fas fa-exclamation-circle text-[10px]"></i>Expired</span>}
                                            </div>
                                            <p className="text-sm text-gray-500 mt-0.5">{s.planName} <span className="mx-1 text-gray-300">·</span> <span className="capitalize">{BILLING_LABELS[s.billingCycle] || s.billingCycle}</span></p>
                                        </div>
                                    </div>

                                    {/* Stats row */}
                                    <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
                                        <div className="bg-gray-50 hover:bg-gray-100 rounded-xl px-4 py-3 transition-colors">
                                            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1">Price</p>
                                            <p className="text-sm font-bold text-gray-800">{ac.format(s.price)} <span className="text-xs font-normal text-gray-500">{CYCLE_SUFFIX[s.billingCycle] || ''}</span></p>
                                        </div>
                                        <div className="bg-gray-50 hover:bg-gray-100 rounded-xl px-4 py-3 transition-colors">
                                            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1">Next Renewal</p>
                                            <p className={`text-sm font-bold ${expired ? 'text-red-600' : expiringSoon ? 'text-yellow-600' : 'text-gray-800'}`}>
                                                {!s.expiryDate || s.expiryDate === '0000-00-00' ? '—' : (() => { const d = new Date(s.expiryDate); return isNaN(d.getTime()) ? '—' : d.toLocaleDateString(); })()}
                                            </p>
                                        </div>
                                        <div className="bg-gray-50 hover:bg-gray-100 rounded-xl px-4 py-3 transition-colors">
                                            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1">Started</p>
                                            <p className="text-sm font-bold text-gray-800">{s.startDate ? new Date(s.startDate).toLocaleDateString() : '—'}</p>
                                        </div>
                                        <div className="bg-gray-50 hover:bg-gray-100 rounded-xl px-4 py-3 transition-colors">
                                            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1">{s.cpanelUsername ? 'cPanel User' : 'Type'}</p>
                                            <p className="text-sm font-bold text-gray-800 truncate">{s.cpanelUsername || (svcType.charAt(0).toUpperCase() + svcType.slice(1))}</p>
                                        </div>
                                    </div>

                                    {/* Free domain claim banner */}
                                    {canClaimDomain && (
                                        <div className="mt-4 bg-gradient-to-r from-green-50 to-primary/5 border border-primary/20 rounded-xl p-4">
                                            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                                                <div className="flex items-center gap-3 flex-1 min-w-0">
                                                    <div className="w-10 h-10 rounded-xl bg-green-100 flex items-center justify-center flex-shrink-0">
                                                        <i className="fas fa-gift text-primary"></i>
                                                    </div>
                                                    <div className="min-w-0">
                                                        <p className="font-bold text-secondary text-sm">Free Domain Included!</p>
                                                        <p className="text-xs text-gray-600 mt-0.5">Your annual plan includes a free domain registration. Claim it now at no extra cost.</p>
                                                    </div>
                                                </div>
                                                <button onClick={() => { setClaimDomainModal(s); setClaimDomain(''); setClaimSearchInput(''); setClaimAvailability('idle'); setClaimDomainSuccess(false); }}
                                                    className="flex-shrink-0 flex items-center gap-2 px-4 py-2.5 bg-primary hover:bg-primaryDark text-white rounded-xl text-sm font-bold transition-all shadow-sm">
                                                    <i className="fas fa-globe text-xs"></i>Claim Free Domain
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {/* Quick action bar */}
                                    <div className="mt-4 flex flex-wrap items-center gap-2">
                                        {primaryLogin}
                                        {/* SSL button */}
                                        {(s.cpanelProvisioned || !!s.cpanelUsername) && s.status === 'active' && !isResellerService(s) && svcType !== '20i' && svcType !== 'vps' && (() => {
                                            const isActive   = sslStatus[s.id] === true;
                                            const isChecking = sslStatus[s.id] === null;
                                            const isInstalling = sslLoading[s.id];
                                            const isWaiting  = sslSuccess[s.id] && !isActive;
                                            return (
                                                <button onClick={() => !isActive && !isInstalling && !isWaiting && handleInstallSsl(s)}
                                                    disabled={isActive || isChecking || isInstalling || isWaiting}
                                                    title={isActive ? 'SSL certificate active' : 'Install free SSL'}
                                                    className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-semibold transition-all border ${
                                                        isActive ? 'bg-green-50 border-green-200 text-green-700 cursor-default' :
                                                        isInstalling || isWaiting ? 'bg-green-50 border-green-200 text-green-700 cursor-wait' :
                                                        isChecking ? 'bg-gray-50 border-gray-200 text-gray-500 cursor-wait' :
                                                        'border-gray-200 text-gray-600 hover:border-green-300 hover:text-green-700 hover:bg-green-50'
                                                    }`}>
                                                    {isInstalling || isWaiting ? <><i className="fas fa-spinner fa-spin text-xs"></i>{isWaiting ? 'SSL Pending…' : 'Installing…'}</> :
                                                     isChecking ? <><i className="fas fa-spinner fa-spin text-xs"></i>Checking…</> :
                                                     isActive ? <><i className="fas fa-shield-alt"></i>SSL Active</> :
                                                     <><i className="fas fa-lock-open"></i>Install SSL</>}
                                                </button>
                                            );
                                        })()}
                                        {/* Status badges for pending/suspended */}
                                        {svcType === 'vps' && s.status === 'active' && (
                                            <button onClick={() => setExpandedId(open ? null : s.id)}
                                                className="flex items-center gap-1.5 px-3 py-2 bg-orange-50 border border-orange-200 text-orange-700 rounded-xl text-xs font-semibold hover:bg-orange-100 transition-colors">
                                                <i className="fas fa-server text-xs"></i>VPS Control Panel
                                            </button>
                                        )}
                                        {!s.cpanelProvisioned && svcType !== '20i' && svcType !== 'vps' && s.status === 'pending' && (
                                            <span className="flex items-center gap-1.5 px-3 py-2 bg-yellow-50 border border-yellow-200 text-yellow-700 rounded-xl text-xs font-semibold">
                                                <i className="fas fa-clock text-xs"></i>Pending Activation
                                            </span>
                                        )}
                                        {s.status === 'expired' && (
                                            <span className="flex items-center gap-1.5 px-3 py-2 bg-orange-50 border border-orange-200 text-orange-700 rounded-xl text-xs font-semibold">
                                                <i className="fas fa-exclamation-triangle text-xs"></i>Expired — Contact support to renew
                                            </span>
                                        )}
                                        {/* Expand toggle */}
                                        <button onClick={() => setExpandedId(open ? null : s.id)}
                                            className="ml-auto flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 font-medium px-3 py-2 rounded-xl hover:bg-gray-50 border border-transparent hover:border-gray-200 transition-all">
                                            {open ? 'Hide Details' : 'More Details'}
                                            <i className={`fas fa-chevron-${open ? 'up' : 'down'} text-xs`}></i>
                                        </button>
                                    </div>
                                    {sslError[s.id] && !isResellerService(s) && svcType !== '20i' && svcType !== 'vps' && (
                                        <p className="mt-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2 flex items-center gap-1.5">
                                            <i className="fas fa-exclamation-circle flex-shrink-0"></i>{sslError[s.id]}
                                        </p>
                                    )}
                                </div>

                                {/* VPS Panel — rendered directly in card for VPS services */}
                                {svcType === 'vps' && open && (
                                    <div className="border-t border-gray-100 bg-gray-50/50 px-5 pb-5 sm:px-6 sm:pb-6">
                                        <VpsPanel service={{
                                            id: s.id,
                                            planName: s.planName,
                                            domain: s.domain,
                                            status: s.status,
                                            planType: (s as any).planType,
                                            billingCycle: s.billingCycle,
                                            expiryDate: s.expiryDate,
                                            price: s.price,
                                            solusVmServerId: (s as any).solusVmServerId,
                                            ipAddress: (s as any).ipAddress,
                                            vpsLogin: (s as any).vpsLogin,
                                        }} />
                                    </div>
                                )}

                                {/* Expanded details panel */}
                                {open && svcType !== 'vps' && (
                                    <div className="border-t border-gray-100 bg-gray-50/50 p-5 sm:p-6 space-y-5">
                                        {/* Full details grid */}
                                        <div>
                                            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Service Details</p>
                                            <div className="bg-white rounded-xl border border-gray-100 p-4 grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-4">
                                                {[
                                                    { label: 'Plan',         value: s.planName },
                                                    { label: 'Domain',       value: s.domain },
                                                    { label: 'Price',        value: `${ac.format(s.price)} / ${s.billingCycle}` },
                                                    { label: 'Start Date',   value: s.startDate ? new Date(s.startDate).toLocaleDateString() : '—' },
                                                    { label: 'Expiry Date',  value: (() => { if (!s.expiryDate || s.expiryDate === '0000-00-00') return '—'; const d = new Date(s.expiryDate); return isNaN(d.getTime()) ? '—' : d.toLocaleDateString(); })(), highlight: expired ? 'text-red-600' : expiringSoon ? 'text-yellow-600' : '' },
                                                    { label: 'Status',       value: s.status.charAt(0).toUpperCase() + s.status.slice(1) },
                                                    ...(s.cpanelUsername ? [{ label: 'cPanel Username', value: s.cpanelUsername }] : []),
                                                    ...(serverHost ? [{ label: 'Server', value: serverHost }] : []),
                                                    ...(ns1 ? [{ label: 'Nameserver 1', value: ns1 }] : []),
                                                    ...(ns2 ? [{ label: 'Nameserver 2', value: ns2 }] : []),
                                                ].map(row => (
                                                    <div key={row.label}>
                                                        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1">{row.label}</p>
                                                        <p className={`text-sm font-semibold text-gray-800 break-all ${(row as any).highlight || ''}`}>{row.value}</p>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Reseller Account Statistics — shown for all active resellers;
                                            tiles show — when not provisioned or WHM unreachable */}
                                        {isResellerService(s) && s.status === 'active' && (() => {
                                            const rst = resellerStats[s.id];
                                            const rstLoading = resellerStatsLoading[s.id];

                                            const fmtMB = (mb: number | null) => {
                                                if (mb == null) return '—';
                                                return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
                                            };
                                            const fmtInodes = (n: number | null) => {
                                                if (n == null) return '—';
                                                if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
                                                if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
                                                return String(n);
                                            };
                                            const pct = (used: number | null, limit: number | null) =>
                                                used != null && limit != null && limit > 0
                                                    ? Math.min(100, Math.round((used / limit) * 100))
                                                    : null;
                                            const barColor = (p: number | null) =>
                                                p == null ? '#10b981' : p >= 90 ? '#ef4444' : p >= 70 ? '#f59e0b' : '#10b981';

                                            const diskPct    = rst ? pct(rst.diskUsedMB, rst.diskLimitMB) : null;
                                            const inodePct   = rst ? pct(rst.inodes, rst.inodesLimit) : null;
                                            const acctPct    = rst ? pct(rst.accountCount, rst.accountLimit) : null;

                                            const nsFromRst: string[] = rst?.nameservers?.length ? rst.nameservers : [];
                                            const nsFallback = (whmConfig?.defaultNameservers || '')
                                                .split(',').map((n: string) => n.trim()).filter(Boolean);
                                            const nameservers: string[] = nsFromRst.length ? nsFromRst : nsFallback;

                                            return (
                                                <div className="mt-4 space-y-3">
                                                    <div className="flex items-center justify-between">
                                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Reseller Overview</p>
                                                        {rstLoading && <i className="fas fa-spinner fa-spin text-primary text-xs"></i>}
                                                    </div>

                                                    {rstLoading && !rst ? (
                                                        <div className="grid grid-cols-2 gap-3 animate-pulse">
                                                            {[1,2,3,4].map(i => (
                                                                <div key={i} className="bg-gray-50 rounded-2xl p-4 border border-gray-100 space-y-3">
                                                                    <div className="flex items-center gap-2">
                                                                        <div className="w-7 h-7 rounded-lg bg-gray-200"></div>
                                                                        <div className="h-2.5 bg-gray-200 rounded w-16"></div>
                                                                    </div>
                                                                    <div className="h-6 bg-gray-200 rounded w-1/2"></div>
                                                                    <div className="h-1.5 bg-gray-200 rounded-full w-full"></div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : rst ? (
                                                        <div className="grid grid-cols-2 gap-3">
                                                            {/* Storage */}
                                                            <div className="bg-green-50 rounded-2xl p-4 border border-green-100">
                                                                <div className="flex items-center gap-2 mb-3">
                                                                    <div className="w-7 h-7 rounded-lg bg-green-100 flex items-center justify-center flex-shrink-0">
                                                                        <i className="fas fa-hdd text-primary text-xs"></i>
                                                                    </div>
                                                                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Storage</span>
                                                                </div>
                                                                <p className="text-xl font-extrabold text-gray-800 leading-tight">
                                                                    {fmtMB(rst.diskUsedMB)}
                                                                    {rst.diskUnlimited !== true && rst.diskLimitMB != null && (
                                                                        <span className="text-xs font-normal text-gray-400 ml-1">/ {fmtMB(rst.diskLimitMB)}</span>
                                                                    )}
                                                                </p>
                                                                {rst.diskUnlimited === true
                                                                    ? <p className="text-[11px] text-primary font-medium mt-0.5">Unlimited quota</p>
                                                                    : diskPct != null && (
                                                                        <div className="mt-2.5">
                                                                            <div className="w-full h-1.5 bg-green-100 rounded-full overflow-hidden">
                                                                                <div className="h-full rounded-full transition-all duration-500"
                                                                                    style={{ width: `${diskPct}%`, backgroundColor: barColor(diskPct) }}></div>
                                                                            </div>
                                                                            <p className="text-[10px] text-gray-400 mt-1">{diskPct}% used</p>
                                                                        </div>
                                                                    )
                                                                }
                                                            </div>

                                                            {/* Inodes */}
                                                            <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100">
                                                                <div className="flex items-center gap-2 mb-3">
                                                                    <div className="w-7 h-7 rounded-lg bg-gray-100 flex items-center justify-center flex-shrink-0">
                                                                        <i className="fas fa-file-alt text-gray-500 text-xs"></i>
                                                                    </div>
                                                                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Inodes</span>
                                                                </div>
                                                                <p className="text-xl font-extrabold text-gray-800 leading-tight">
                                                                    {fmtInodes(rst.inodes)}
                                                                    {rst.inodesUnlimited !== true && rst.inodesLimit != null && (
                                                                        <span className="text-xs font-normal text-gray-400 ml-1">/ {fmtInodes(rst.inodesLimit)}</span>
                                                                    )}
                                                                </p>
                                                                {rst.inodesUnlimited === true
                                                                    ? <p className="text-[11px] text-gray-500 font-medium mt-0.5">Unlimited quota</p>
                                                                    : inodePct != null && (
                                                                        <div className="mt-2.5">
                                                                            <div className="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden">
                                                                                <div className="h-full rounded-full transition-all duration-500"
                                                                                    style={{ width: `${inodePct}%`, backgroundColor: barColor(inodePct) }}></div>
                                                                            </div>
                                                                            <p className="text-[10px] text-gray-400 mt-1">{inodePct}% used</p>
                                                                        </div>
                                                                    )
                                                                }
                                                            </div>

                                                            {/* cPanel Accounts */}
                                                            <div className="bg-green-50 rounded-2xl p-4 border border-green-100">
                                                                <div className="flex items-center gap-2 mb-3">
                                                                    <div className="w-7 h-7 rounded-lg bg-green-100 flex items-center justify-center flex-shrink-0">
                                                                        <i className="fas fa-users text-primary text-xs"></i>
                                                                    </div>
                                                                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Accounts</span>
                                                                </div>
                                                                <p className="text-xl font-extrabold text-gray-800 leading-tight">
                                                                    {rst.accountCount != null ? rst.accountCount : '—'}
                                                                    {rst.accountLimit != null && (
                                                                        <span className="text-xs font-normal text-gray-400 ml-1">/ {rst.accountLimit}</span>
                                                                    )}
                                                                </p>
                                                                <p className="text-[11px] text-primary font-medium mt-0.5">cPanel accounts</p>
                                                                {acctPct != null && (
                                                                    <div className="mt-2.5">
                                                                        <div className="w-full h-1.5 bg-green-100 rounded-full overflow-hidden">
                                                                            <div className="h-full rounded-full transition-all duration-500"
                                                                                style={{ width: `${acctPct}%`, backgroundColor: barColor(acctPct) }}></div>
                                                                        </div>
                                                                        <p className="text-[10px] text-gray-400 mt-1">{acctPct}% of limit</p>
                                                                    </div>
                                                                )}
                                                            </div>

                                                            {/* Nameservers */}
                                                            <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100">
                                                                <div className="flex items-center gap-2 mb-3">
                                                                    <div className="w-7 h-7 rounded-lg bg-gray-100 flex items-center justify-center flex-shrink-0">
                                                                        <i className="fas fa-network-wired text-gray-500 text-xs"></i>
                                                                    </div>
                                                                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Nameservers</span>
                                                                </div>
                                                                {nameservers.length > 0 ? (
                                                                    <div className="space-y-1.5">
                                                                        {nameservers.map((ns, i) => (
                                                                            <p key={i} className="text-[11px] font-semibold text-gray-700 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 break-all leading-tight">
                                                                                <span className="text-gray-400 text-[10px] mr-1">NS{i+1}</span>{ns}
                                                                            </p>
                                                                        ))}
                                                                    </div>
                                                                ) : <p className="text-xs text-gray-400">—</p>}
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        /* Error / unavailable state */
                                                        <div className="grid grid-cols-2 gap-3">
                                                            {[
                                                                { label: 'Storage',     icon: 'fa-hdd',           bg: 'bg-green-50 border-green-100', ibg: 'bg-green-100', ic: 'text-primary' },
                                                                { label: 'Inodes',      icon: 'fa-file-alt',      bg: 'bg-gray-50 border-gray-100',   ibg: 'bg-gray-100',  ic: 'text-gray-500' },
                                                                { label: 'Accounts',    icon: 'fa-users',         bg: 'bg-green-50 border-green-100', ibg: 'bg-green-100', ic: 'text-primary' },
                                                                { label: 'Nameservers', icon: 'fa-network-wired', bg: 'bg-gray-50 border-gray-100',   ibg: 'bg-gray-100',  ic: 'text-gray-500' },
                                                            ].map(t => (
                                                                <div key={t.label} className={`${t.bg} rounded-2xl p-4 border`}>
                                                                    <div className="flex items-center gap-2 mb-3">
                                                                        <div className={`w-7 h-7 rounded-lg ${t.ibg} flex items-center justify-center flex-shrink-0`}>
                                                                            <i className={`fas ${t.icon} ${t.ic} text-xs`}></i>
                                                                        </div>
                                                                        <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">{t.label}</span>
                                                                    </div>
                                                                    <p className="text-xl font-extrabold text-gray-300">—</p>
                                                                    <p className="text-[10px] text-gray-400 mt-0.5">Unavailable</p>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })()}

                                        {/* cPanel Hosting Statistics (non-reseller only) */}
                                        {!isResellerService(s) && s.cpanelProvisioned && s.cpanelUsername && (() => {
                                            const st = cpanelStats[s.id];
                                            const stLoading = cpanelStatsLoading[s.id];

                                            // Parse disk bytes (diskused comes as "120M", "1.2G", etc.)
                                            const parseMB = (v: string): number => {
                                                if (!v || v === '0') return 0;
                                                const n = parseFloat(v);
                                                if (isNaN(n)) return 0;
                                                if (v.toLowerCase().includes('g')) return n * 1024;
                                                if (v.toLowerCase().includes('t')) return n * 1024 * 1024;
                                                return n; // already MB
                                            };
                                            const fmtMB = (mb: number) => mb >= 1024 ? `${(mb / 1024).toFixed(1)}GB` : `${Math.round(mb)}MB`;
                                            const diskUsedMB = st ? parseMB(String(st.diskused || '0')) : 0;
                                            const diskLimitMB = st ? parseMB(String(st.disklimit || '0')) : 0;
                                            const diskPct = diskLimitMB > 0 ? Math.min(100, Math.round((diskUsedMB / diskLimitMB) * 100)) : 0;
                                            const bwUsedMB = st ? parseMB(String(st.bwused || '0')) : 0;
                                            const bwLimitMB = st ? parseMB(String(st.bwlimit || '0')) : 0;
                                            const bwPct = bwLimitMB > 0 ? Math.min(100, Math.round((bwUsedMB / bwLimitMB) * 100)) : 0;
                                            const diskColor = diskPct >= 90 ? '#ef4444' : diskPct >= 70 ? '#f59e0b' : '#10b981';
                                            const bwColor = bwPct >= 90 ? '#ef4444' : bwPct >= 70 ? '#f59e0b' : '#6366f1';

                                            return (
                                                <div>
                                                    <div className="flex items-center justify-between mb-3">
                                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Hosting Statistics</p>
                                                        {stLoading && <i className="fas fa-spinner fa-spin text-primary text-xs"></i>}
                                                    </div>
                                                    {stLoading && !st ? (
                                                        <div className="bg-white rounded-xl border border-gray-100 p-6 flex items-center justify-center gap-3 text-gray-400 text-sm">
                                                            <i className="fas fa-spinner fa-spin"></i> Loading statistics…
                                                        </div>
                                                    ) : st ? (
                                                        <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-5">
                                                            {/* Disk + Bandwidth progress bars */}
                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                                                <div>
                                                                    <div className="flex items-center justify-between mb-1.5">
                                                                        <span className="text-xs font-bold text-gray-600 flex items-center gap-1.5"><i className="fas fa-hdd text-gray-400"></i> Disk Usage</span>
                                                                        <span className="text-xs font-bold" style={{color: diskColor}}>
                                                                            {fmtMB(diskUsedMB)} / {diskLimitMB > 0 ? fmtMB(diskLimitMB) : st.disklimit === 'unlimited' ? '∞' : fmtMB(diskLimitMB)}
                                                                        </span>
                                                                    </div>
                                                                    <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                                                                        <div className="h-full rounded-full transition-all duration-500" style={{width: `${diskLimitMB > 0 ? diskPct : 100}%`, backgroundColor: diskColor}}></div>
                                                                    </div>
                                                                    <p className="text-[11px] text-gray-400 mt-1">{diskLimitMB > 0 ? `${diskPct}% used` : 'Unlimited'}</p>
                                                                </div>
                                                                <div>
                                                                    <div className="flex items-center justify-between mb-1.5">
                                                                        <span className="text-xs font-bold text-gray-600 flex items-center gap-1.5"><i className="fas fa-network-wired text-gray-400"></i> Bandwidth</span>
                                                                        <span className="text-xs font-bold" style={{color: bwColor}}>
                                                                            {fmtMB(bwUsedMB)} / {bwLimitMB > 0 ? fmtMB(bwLimitMB) : '∞'}
                                                                        </span>
                                                                    </div>
                                                                    <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                                                                        <div className="h-full rounded-full transition-all duration-500" style={{width: `${bwLimitMB > 0 ? bwPct : 2}%`, backgroundColor: bwColor}}></div>
                                                                    </div>
                                                                    <p className="text-[11px] text-gray-400 mt-1">{bwLimitMB > 0 ? `${bwPct}% used` : 'Unlimited'}</p>
                                                                </div>
                                                            </div>
                                                            {/* Count cards */}
                                                            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-gray-100">
                                                                {[
                                                                    { label: 'Email Accounts', icon: 'fa-envelope', value: st.emailCount, color: 'text-primary', bg: 'bg-green-50' },
                                                                    { label: 'Databases', icon: 'fa-database', value: st.dbCount, color: 'text-secondary', bg: 'bg-gray-100' },
                                                                    { label: 'FTP Accounts', icon: 'fa-folder-open', value: st.ftpCount, color: 'text-primary', bg: 'bg-green-50' },
                                                                ].map(card => (
                                                                    <div key={card.label} className={`${card.bg} rounded-xl p-3 text-center`}>
                                                                        <i className={`fas ${card.icon} ${card.color} text-lg mb-1`}></i>
                                                                        <p className={`text-xl font-extrabold ${card.color}`}>
                                                                            {card.value != null ? card.value : <span className="text-sm font-normal text-gray-400">N/A</span>}
                                                                        </p>
                                                                        <p className="text-[11px] text-gray-500 font-semibold">{card.label}</p>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="bg-gray-50 rounded-xl border border-dashed border-gray-200 p-4 text-center text-xs text-gray-400">
                                                            Statistics unavailable — WHM may not be configured or the account was not found.
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })()}

                                        {/* WordPress Resources */}
                                        {isWp && (() => {
                                            const pkg = wpPackages.find(p => p.name.trim().toLowerCase() === s.planName?.trim().toLowerCase());
                                            const sitesUsed = wpSiteCounts[s.id];
                                            const sitesMax = pkg?.sites || 1;
                                            const sitesPct = sitesUsed != null ? Math.round((sitesUsed / sitesMax) * 100) : 100;
                                            return pkg ? (
                                                <div>
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Plan Resources</p>
                                                    <div className="bg-white rounded-xl border border-gray-100 p-5 flex flex-wrap gap-6 justify-around">
                                                        <CircleStat label="Storage" value={`${pkg.diskGB}GB`} sub="Allocated" color="#41D067" pct={100} />
                                                        <CircleStat label="Databases" value={String(pkg.databases || '—')} sub="MySQL slots" color="#182035" pct={100} />
                                                        <CircleStat label="Sites" value={sitesUsed != null ? `${sitesUsed}/${sitesMax}` : `0/${sitesMax}`} sub={sitesUsed != null ? `${sitesMax - sitesUsed} available` : 'Loading…'} color={sitesPct >= 100 ? '#ef4444' : sitesPct >= 75 ? '#f59e0b' : '#41D067'} pct={sitesPct} />
                                                    </div>
                                                </div>
                                            ) : null;
                                        })()}

                                        {/* Notes */}
                                        {s.notes && (
                                            <div className="bg-white rounded-xl border border-gray-100 p-4">
                                                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-2">Notes</p>
                                                <p className="text-sm text-gray-600">{s.notes}</p>
                                            </div>
                                        )}

                                        {/* Actions section */}
                                        <div>
                                            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Actions</p>
                                            <div className="flex flex-wrap gap-2">
                                                {/* Suspended badge */}
                                                {(s.cpanelProvisioned || !!s.cpanelUsername) && s.status === 'suspended' && (
                                                    <span className="flex items-center gap-2 px-4 py-2 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm font-bold">
                                                        <i className="fas fa-ban"></i>{svcType === 'reseller' ? 'WHM' : 'cPanel'} Suspended
                                                    </span>
                                                )}
                                                {/* WordPress Admin */}
                                                {(s.cpanelProvisioned || !!s.cpanelUsername) && s.status === 'active' && !isResellerService(s) && svcType !== '20i' && svcType !== 'vps' && (
                                                    <button onClick={() => handleWpLogin(s)} disabled={wpLoginLoading[s.id]}
                                                        className="flex items-center gap-2 px-4 py-2 border border-gray-200 text-gray-700 hover:border-primary/30 hover:text-primary hover:bg-green-50 rounded-xl text-sm font-semibold transition-all disabled:opacity-60">
                                                        {wpLoginLoading[s.id] ? <><i className="fas fa-spinner fa-spin text-xs"></i>Opening…</> : <><i className="fab fa-wordpress"></i>WordPress Admin</>}
                                                    </button>
                                                )}
                                                {/* Change Password */}
                                                {(s.cpanelProvisioned || !!s.cpanelUsername) && s.status === 'active' && !isResellerService(s) && svcType !== '20i' && svcType !== 'vps' && (
                                                    <button onClick={() => { setChangePwModal(s); setNewPw(''); setConfirmPw(''); setChangePwError(''); setChangePwSuccess(false); }}
                                                        className="flex items-center gap-2 px-4 py-2 border border-gray-200 text-gray-600 hover:border-gray-400 hover:bg-gray-50 rounded-xl text-sm font-semibold transition-all">
                                                        <i className="fas fa-key"></i>Change Password
                                                    </button>
                                                )}
                                                {/* Webmail */}
                                                {s.cpanelUsername && !isResellerService(s) && s.status !== 'expired' && (
                                                    <button onClick={() => handleWebmailLogin(s)} disabled={webmailLoading[s.id]}
                                                        className="flex items-center gap-2 px-4 py-2 border border-gray-200 text-gray-600 hover:border-gray-400 hover:bg-gray-50 rounded-xl text-sm font-semibold transition-all disabled:opacity-60 disabled:cursor-wait">
                                                        {webmailLoading[s.id]
                                                            ? <><i className="fas fa-spinner fa-spin"></i>Opening…</>
                                                            : <><i className="fas fa-envelope"></i>Webmail</>}
                                                    </button>
                                                )}
                                                {/* Upgrade */}
                                                {s.status === 'active' && (
                                                    <button onClick={() => setUpgradeModal(s)}
                                                        className="flex items-center gap-2 px-4 py-2 border border-green-200 text-green-700 hover:bg-green-50 rounded-xl text-sm font-semibold transition-all">
                                                        <i className="fas fa-arrow-up"></i>Upgrade Plan
                                                    </button>
                                                )}
                                                {/* Cancellation */}
                                                {(s.status === 'active' || s.status === 'suspended') && (
                                                    <button onClick={() => setCancelModal(s)}
                                                        className="flex items-center gap-2 px-4 py-2 border border-red-200 text-red-600 hover:bg-red-50 rounded-xl text-sm font-semibold transition-all ml-auto">
                                                        <i className="fas fa-times-circle"></i>Request Cancellation
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {/* Pagination Controls */}
                    {(() => {
                        const SERVICES_PER_PAGE = 5;
                        const sorted = [...filtered].sort((a, b) => b.createdAt - a.createdAt);
                        const totalPages = Math.ceil(sorted.length / SERVICES_PER_PAGE);
                        if (totalPages <= 1) return null;
                        const safePage = Math.min(servicePage, totalPages - 1);
                        return (
                            <div className="flex items-center justify-center gap-2 pt-2">
                                <button
                                    onClick={() => setServicePage(p => Math.max(0, p - 1))}
                                    disabled={safePage === 0}
                                    className="w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all">
                                    <i className="fas fa-chevron-left text-xs"></i>
                                </button>
                                {Array.from({ length: totalPages }).map((_, i) => (
                                    <button key={i}
                                        onClick={() => setServicePage(i)}
                                        className={`w-9 h-9 flex items-center justify-center rounded-lg text-sm font-bold transition-all ${i === safePage ? 'bg-primary text-white shadow-md' : 'border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                                        {i + 1}
                                    </button>
                                ))}
                                <button
                                    onClick={() => setServicePage(p => Math.min(totalPages - 1, p + 1))}
                                    disabled={safePage === totalPages - 1}
                                    className="w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all">
                                    <i className="fas fa-chevron-right text-xs"></i>
                                </button>
                                <span className="ml-2 text-xs text-gray-400">
                                    Page {safePage + 1} of {totalPages} &middot; {sorted.length} services
                                </span>
                            </div>
                        );
                    })()}
                </div>
            )}

            {upgradeModal && client && (
                <UpgradeModal
                    service={upgradeModal}
                    clientId={client.id}
                    clientName={client.name || ''}
                    onClose={() => setUpgradeModal(null)}
                    onSubmitted={() => {
                        setUpgradeModal(null);
                        setUpgradeSuccess(true);
                        setTimeout(() => setUpgradeSuccess(false), 8000);
                    }}
                />
            )}
            {cancelModal && client && (
                <CancellationModal
                    service={cancelModal}
                    clientId={client.id}
                    clientName={client.name || ''}
                    onClose={() => setCancelModal(null)}
                    onSubmitted={() => {
                        setCancelModal(null);
                        setCancelSuccess(true);
                        setTimeout(() => setCancelSuccess(false), 6000);
                    }}
                />
            )}

            {changePwModal && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !changingPw && setChangePwModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-3 mb-5">
                            <div className="w-10 h-10 bg-green-50 rounded-xl flex items-center justify-center flex-shrink-0">
                                <i className="fas fa-key text-primary"></i>
                            </div>
                            <div>
                                <h2 className="text-lg font-bold text-gray-800">Change cPanel Password</h2>
                                <p className="text-sm text-gray-500">{changePwModal.domain}</p>
                            </div>
                            <button onClick={() => setChangePwModal(null)} disabled={changingPw} className="ml-auto w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>

                        {changePwSuccess ? (
                            <div className="flex flex-col items-center py-6 gap-3">
                                <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center">
                                    <i className="fas fa-check text-green-500 text-2xl"></i>
                                </div>
                                <p className="font-bold text-gray-800">Password Changed!</p>
                                <p className="text-sm text-gray-500 text-center">Your cPanel password has been updated successfully.</p>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-3 text-xs text-yellow-800 flex items-start gap-2">
                                    <i className="fas fa-exclamation-triangle text-yellow-500 mt-0.5 flex-shrink-0"></i>
                                    <p>This will change your cPanel login password. Make sure to save your new password. Email/FTP passwords are managed separately in cPanel.</p>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">New Password</label>
                                    <input type="password" value={newPw} onChange={e => setNewPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleChangePw()}
                                        placeholder="Minimum 8 characters"
                                        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Confirm New Password</label>
                                    <input type="password" value={confirmPw} onChange={e => setConfirmPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleChangePw()}
                                        placeholder="Re-enter new password"
                                        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                {changePwError && (
                                    <p className="text-red-500 text-sm flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                                        <i className="fas fa-exclamation-circle flex-shrink-0"></i>{changePwError}
                                    </p>
                                )}
                                <div className="flex gap-3 pt-1">
                                    <button onClick={() => setChangePwModal(null)} disabled={changingPw}
                                        className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                        Cancel
                                    </button>
                                    <button onClick={handleChangePw} disabled={changingPw || !newPw || !confirmPw}
                                        className="flex-1 bg-primary hover:bg-primaryDark text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                        {changingPw ? <><i className="fas fa-spinner fa-spin"></i>Changing…</> : <><i className="fas fa-key"></i>Change Password</>}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {claimDomainModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                    onClick={() => !claimDomainSubmitting && !claimDomainSuccess && setClaimDomainModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden" onClick={e => e.stopPropagation()}>
                        {/* Modal header */}
                        <div className="bg-gradient-to-r from-secondary to-secondary/80 p-6">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
                                        <i className="fas fa-gift text-white"></i>
                                    </div>
                                    <div>
                                        <h2 className="text-lg font-bold text-white">Claim Your Free Domain</h2>
                                        <p className="text-sm text-white/70">{claimDomainModal.planName} · Annual Plan</p>
                                    </div>
                                </div>
                                {!claimDomainSubmitting && (
                                    <button onClick={() => setClaimDomainModal(null)}
                                        className="w-8 h-8 flex items-center justify-center text-white/70 hover:text-white hover:bg-white/20 rounded-lg transition-all">
                                        <i className="fas fa-times"></i>
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="p-6">
                            {/* ── SUCCESS ── */}
                            {claimDomainSuccess ? (
                                <div className="flex flex-col items-center py-4 gap-4 text-center">
                                    <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center">
                                        <i className="fas fa-check-circle text-green-500 text-4xl"></i>
                                    </div>
                                    <div>
                                        <p className="text-xl font-bold text-gray-800">Domain Registered!</p>
                                        <p className="text-sm text-gray-500 mt-1">
                                            <strong className="text-primary">{claimDomain}</strong> has been registered and added to your account.
                                        </p>
                                    </div>
                                    <div className="w-full bg-green-50 border border-green-200 rounded-xl p-4 text-left space-y-2">
                                        <div className="flex items-center gap-2 text-sm text-green-800">
                                            <i className="fas fa-check text-green-500 w-4"></i>
                                            <span>Domain added to your Domains tab</span>
                                        </div>
                                        <div className="flex items-center gap-2 text-sm text-green-800">
                                            <i className="fas fa-check text-green-500 w-4"></i>
                                            <span>Free domain benefit marked as used</span>
                                        </div>
                                        <div className="flex items-center gap-2 text-sm text-green-800">
                                            <i className="fas fa-check text-green-500 w-4"></i>
                                            <span>Valid for 1 year — auto-renew enabled</span>
                                        </div>
                                    </div>
                                    <button onClick={() => setClaimDomainModal(null)}
                                        className="w-full py-3 bg-primary hover:bg-primaryDark text-white font-bold rounded-xl text-sm transition-all">
                                        Done
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-5">
                                    {/* Info banner */}
                                    <div className="bg-green-50 border border-primary/20 rounded-xl p-3.5 flex items-start gap-2.5">
                                        <i className="fas fa-info-circle text-primary mt-0.5 flex-shrink-0"></i>
                                        <p className="text-xs text-secondary leading-relaxed">
                                            Your annual plan includes one free <strong>.com</strong> domain registration for the first year. Search for your desired domain below and claim it at no extra cost.
                                        </p>
                                    </div>

                                    {/* Domain search input */}
                                    <div>
                                        <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 block">Search Domain</label>
                                        <div className="flex gap-2">
                                            <div className="flex flex-1 border border-gray-200 rounded-xl overflow-hidden focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 transition-all bg-gray-50 focus-within:bg-white">
                                                <input
                                                    type="text"
                                                    value={claimSearchInput}
                                                    onChange={e => {
                                                        setClaimSearchInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').replace(/\.com$/, ''));
                                                        setClaimAvailability('idle');
                                                    }}
                                                    onKeyDown={e => e.key === 'Enter' && claimSearchInput.trim() && handleCheckDomainAvailability()}
                                                    placeholder="yourdomain"
                                                    className="flex-1 px-4 py-3 text-sm bg-transparent outline-none"
                                                    disabled={claimDomainSubmitting}
                                                />
                                                <span className="flex items-center px-3 text-sm font-bold text-primary bg-green-50 border-l border-gray-200">.com</span>
                                            </div>
                                            <button
                                                onClick={handleCheckDomainAvailability}
                                                disabled={!claimSearchInput.trim() || claimAvailability === 'checking' || claimDomainSubmitting}
                                                className="px-4 py-3 bg-primary hover:bg-primaryDark disabled:opacity-40 text-white rounded-xl text-sm font-bold transition-all flex items-center gap-2 flex-shrink-0">
                                                {claimAvailability === 'checking'
                                                    ? <><i className="fas fa-spinner fa-spin text-xs"></i>Checking…</>
                                                    : <><i className="fas fa-search text-xs"></i>Check</>}
                                            </button>
                                        </div>
                                    </div>

                                    {/* Availability result */}
                                    {claimAvailability === 'available' && (
                                        <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex items-center justify-between gap-3">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0">
                                                    <i className="fas fa-check-circle text-green-600"></i>
                                                </div>
                                                <div>
                                                    <p className="font-bold text-green-800 text-sm">{claimDomain}</p>
                                                    <p className="text-xs text-green-600">Available — free with your plan!</p>
                                                </div>
                                            </div>
                                            <span className="flex-shrink-0 text-xs font-bold bg-green-600 text-white px-3 py-1 rounded-full">FREE</span>
                                        </div>
                                    )}

                                    {claimAvailability === 'taken' && (
                                        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-3">
                                            <div className="w-9 h-9 bg-red-100 rounded-full flex items-center justify-center flex-shrink-0">
                                                <i className="fas fa-times-circle text-red-500"></i>
                                            </div>
                                            <div>
                                                <p className="font-bold text-red-700 text-sm">{claimDomain} is taken</p>
                                                <p className="text-xs text-red-500">Try a different name above.</p>
                                            </div>
                                        </div>
                                    )}

                                    {claimAvailability === 'error' && (
                                        <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 flex items-center gap-3">
                                            <div className="w-9 h-9 bg-yellow-100 rounded-full flex items-center justify-center flex-shrink-0">
                                                <i className="fas fa-exclamation-triangle text-yellow-500"></i>
                                            </div>
                                            <div>
                                                <p className="font-bold text-yellow-700 text-sm">Couldn't check availability</p>
                                                <p className="text-xs text-yellow-600">Try again, or contact support if this persists.</p>
                                            </div>
                                        </div>
                                    )}

                                    {/* Action buttons */}
                                    <div className="flex gap-3 pt-1">
                                        <button onClick={() => setClaimDomainModal(null)} disabled={claimDomainSubmitting}
                                            className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                            Cancel
                                        </button>
                                        <button
                                            onClick={handleClaimDomain}
                                            disabled={claimDomainSubmitting || claimAvailability !== 'available'}
                                            className="flex-1 bg-primary hover:bg-primaryDark disabled:opacity-40 text-white py-2.5 rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-2">
                                            {claimDomainSubmitting
                                                ? <><i className="fas fa-spinner fa-spin text-xs"></i>Registering…</>
                                                : <><i className="fas fa-globe text-xs"></i>Register for Free</>}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ClientServices;

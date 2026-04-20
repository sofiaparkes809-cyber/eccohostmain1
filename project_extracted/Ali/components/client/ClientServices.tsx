import React, { useState, useEffect, useMemo } from 'react';
import { HostingService, Product, Client, Invoice, BankTransfer } from '../../types';
import { db, auth } from '../../firebaseConfig';
import { ref, get, set } from 'firebase/database';
import DomainChecker from './DomainChecker';
import InvoiceModal from './InvoiceModal';
import CancellationModal from './CancellationModal';
import UpgradeModal from './UpgradeModal';
import { useCurrency } from '../../context/CurrencyContext';
import { useContent } from '../../context/ContentContext';
import { adminHeaders } from '../../utils/adminApi';

interface Props {
    services: HostingService[];
    loading: boolean;
    client?: Client | null;
}

// Returns true if this service is a reseller hosting account
const isResellerService = (service: HostingService): boolean => {
    if (service.isReseller) return true;
    const plan = (service.planName || service.whmPackage || '').toLowerCase();
    return /reseller|^r\d/i.test(plan);
};

const loginToPanel = async (service: HostingService, target: 'cpanel' | 'whm' = 'cpanel') => {
    if (!service.cpanelUsername) {
        alert(`${target === 'whm' ? 'WHM' : 'cPanel'} access is not yet available for this service. Please contact support.`);
        return;
    }

    // Open a blank tab SYNCHRONOUSLY first (browsers only block window.open after async work).
    // We then navigate it to the session URL once we have it.
    const newTab = window.open('about:blank', '_blank');

    const params = new URLSearchParams({ username: service.cpanelUsername, target });
    if (service.cpanelServer) params.set('server', service.cpanelServer);

    const fallbackPort = target === 'whm' ? 2086 : 2083;
    const fallbackUrl = service.cpanelServer ? `https://${service.cpanelServer}:${fallbackPort}` : null;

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

const STATUS_STYLES: Record<string, string> = {
    active:    'bg-green-100 text-green-700',
    suspended: 'bg-red-100 text-red-700',
    cancelled: 'bg-gray-100 text-gray-600',
    pending:   'bg-yellow-100 text-yellow-700',
};

const BILLING_LABELS: Record<string, string> = {
    monthly:        'Monthly',
    quarterly:      'Quarterly',
    'semi-annually':'Semi-Annually',
    annually:       'Annually',
};

const BILLING_MONTHS: Record<string, number> = {
    monthly: 1, quarterly: 3, 'semi-annually': 6, annually: 12,
};

const CYCLE_SUFFIX: Record<string, string> = {
    monthly: '/mo', quarterly: '/qtr', 'semi-annually': '/6mo', annually: '/yr',
};

const DOMAIN_ACTIONS = [
    { id: 'register'     as const, label: 'Register New Domain',  icon: 'fa-globe',        desc: 'Search and register a new domain name' },
    { id: 'transfer'     as const, label: 'Transfer Domain',       icon: 'fa-exchange-alt', desc: 'Transfer from another registrar (EPP code required)' },
    { id: 'use-existing' as const, label: 'Use Existing Domain',   icon: 'fa-link',         desc: "Point your own domain to our servers" },
];

const InputClass = 'w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 bg-gray-50 focus:bg-white transition-all';

const ClientServices: React.FC<Props> = ({ services, loading, client }) => {
    const { convertPrice } = useCurrency();
    const { content } = useContent();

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

    const checkSslStatus = async (serviceId: string, domain: string) => {
        if (!domain) return;
        try {
            const res = await fetch(`/api/check-ssl?domain=${encodeURIComponent(domain)}`);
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
                checkSslStatus(s.id, s.domain);
            });
    }, [services]);

    const handleInstallSsl = async (s: HostingService) => {
        if (!s.cpanelUsername) { alert('No cPanel account linked to this service.'); return; }
        setSslLoading(prev => ({ ...prev, [s.id]: true }));
        setSslError(prev => ({ ...prev, [s.id]: '' }));
        setSslSuccess(prev => ({ ...prev, [s.id]: false }));
        try {
            const res = await fetch('/api/whm/install-ssl', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({ username: s.cpanelUsername, domain: s.domain }),
            });
            const data = await res.json();
            if (!data.success) { setSslError(prev => ({ ...prev, [s.id]: data.error || 'SSL installation failed.' })); return; }
            setSslSuccess(prev => ({ ...prev, [s.id]: true }));
            // AutoSSL takes 1-2 minutes — poll until the cert is live (up to 5 minutes)
            setSslLoading(prev => ({ ...prev, [s.id]: true }));
            const pollIntervals = [30000, 30000, 30000, 60000, 60000, 60000];
            for (const delay of pollIntervals) {
                await new Promise(r => setTimeout(r, delay));
                try {
                    const checkRes = await fetch(`/api/check-ssl?domain=${encodeURIComponent(s.domain)}`);
                    const checkData = await checkRes.json();
                    if (checkData.sslActive) {
                        setSslStatus(prev => ({ ...prev, [s.id]: true }));
                        setSslSuccess(prev => ({ ...prev, [s.id]: false }));
                        return;
                    }
                } catch {}
            }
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
        if (!s.cpanelUsername) { alert('cPanel account not yet provisioned for this service.'); return; }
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

    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [filter, setFilter] = useState<'all' | 'active' | 'suspended' | 'pending' | 'cancelled'>('all');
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
    const [sslLoading, setSslLoading] = useState<Record<string, boolean>>({});
    const [sslSuccess, setSslSuccess] = useState<Record<string, boolean>>({});
    const [sslError, setSslError] = useState<Record<string, string>>({});
    // null = not yet checked, true = active, false = inactive
    const [sslStatus, setSslStatus] = useState<Record<string, boolean | null>>({});

    const [orderOpen, setOrderOpen]         = useState(false);
    const [orderStep, setOrderStep]         = useState(1);
    const [products, setProducts]           = useState<Product[]>([]);
    const [productsLoading, setProductsLoading] = useState(false);
    const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
    const [billingCycle, setBillingCycle]   = useState<'monthly' | 'quarterly' | 'semi-annually' | 'annually'>('monthly');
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

    useEffect(() => {
        get(ref(db, 'adminData/whmConfig/bankTransfer')).then(snap => {
            if (snap.exists()) { const d = snap.val(); if (d?.bankName) setBankConfig(d); }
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
        const cms = planPricesMap.get(p.name.trim().toLowerCase());
        if (cms) {
            if (cycle === 'monthly')       return cms.monthly;
            if (cycle === 'quarterly')     return parseFloat((cms.monthly * 3).toFixed(2));
            if (cycle === 'semi-annually') return parseFloat((cms.monthly * 6).toFixed(2));
            return cms.yearly;
        }
        if (cycle === 'monthly')        return p.pricing.monthly;
        if (cycle === 'quarterly')      return p.pricing.quarterly;
        if (cycle === 'semi-annually')  return p.pricing.semiAnnually;
        return p.pricing.annually;
    };

    const getRenewalProductPrice = (p: Product, cycle: typeof billingCycle): number => {
        const cms = planPricesMap.get(p.name.trim().toLowerCase());
        if (cms) {
            if (cycle === 'monthly')       return cms.renewalMonthly;
            if (cycle === 'quarterly')     return parseFloat((cms.renewalMonthly * 3).toFixed(2));
            if (cycle === 'semi-annually') return parseFloat((cms.renewalMonthly * 6).toFixed(2));
            return cms.renewalYearly;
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

            const invoiceNotes = `Order ${orderNumber} — ${selectedProduct.name} (${BILLING_LABELS[billingCycle]})`;
            const invoiceItems = [{ description: `${selectedProduct.name} — ${BILLING_LABELS[billingCycle]}`, amount: price }];

            const invoiceObj: Invoice = {
                id: invoiceId, invoiceNumber,
                clientId: client.id, clientName: client.name,
                clientAddress: client.address || '',
                clientCity: client.city || '',
                clientCountry: client.country || '',
                clientPostalCode: client.postalCode || '',
                total: price, status: 'unpaid',
                dueDate: fmt(dueDate), paidDate: '',
                notes: invoiceNotes, items: invoiceItems,
                createdAt: Date.now(),
            };

            await set(ref(db, `adminData/invoices/${invoiceId}`), invoiceObj);

            await set(ref(db, `adminData/orders/${orderId}`), {
                id: orderId, orderNumber,
                planName: selectedProduct.name, planType: selectedProduct.type,
                productId: selectedProduct.id, whmPackage: selectedProduct.whmPackage || '',
                price, billingCycle,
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
                status: 'pending', invoiceId, serviceId,
                createdAt: Date.now(),
            });

            await set(ref(db, `adminData/services/${serviceId}`), {
                id: serviceId, clientId: client.id, clientName: client.name,
                planName: selectedProduct.name, domain: domainName.trim().toLowerCase(),
                price, billingCycle, status: 'pending',
                startDate: fmt(svcStart), expiryDate: fmt(svcExpiry),
                productId: selectedProduct.id, whmPackage: selectedProduct.whmPackage || '',
                notes: `Order ${orderNumber}`, createdAt: Date.now() + 1,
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
            setOrderSuccess({ orderNumber, invoiceNumber, total: price, email: emailAddr });
            setOrderStep(3);

            if (emailAddr) {
                const emailPayload = {
                    name: client.name || emailAddr,
                    email: emailAddr,
                    orderNumber,
                    planName: selectedProduct.name,
                    planType: selectedProduct.type || '',
                    domain: domainName.trim().toLowerCase() || '',
                    total: price,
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

    const filtered = filter === 'all'
        ? services.filter(s => s.status !== 'cancelled')
        : services.filter(s => s.status === filter);
    const cancelledServices = services.filter(s => s.status === 'cancelled');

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
                                            shared:    { icon: 'fa-server',    prefix: 'fas', label: 'Shared Hosting',    color: 'text-blue-500 bg-blue-50' },
                                            wordpress: { icon: 'fa-wordpress', prefix: 'fab', label: 'WordPress Hosting', color: 'text-indigo-500 bg-indigo-50' },
                                            vps:       { icon: 'fa-microchip', prefix: 'fas', label: 'VPS Hosting',       color: 'text-purple-500 bg-purple-50' },
                                            reseller:  { icon: 'fa-users',     prefix: 'fas', label: 'Reseller Hosting',  color: 'text-green-500 bg-green-50' },
                                            cloud:     { icon: 'fa-cloud',     prefix: 'fas', label: 'Cloud Hosting',     color: 'text-cyan-500 bg-cyan-50' },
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
                                                {(['monthly', 'quarterly', 'semi-annually', 'annually'] as const).map(c => (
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
                                                const features: string[] = cmsFeatures && cmsFeatures.length > 0 ? cmsFeatures
                                                    : p.specs ? [
                                                        ...(p.specs.diskSpace  ? [`${p.specs.diskSpace} Storage`]  : []),
                                                        ...(p.specs.bandwidth  ? [`${p.specs.bandwidth} Bandwidth`]: []),
                                                        ...(p.specs.domains    ? [`${p.specs.domains} Domains`]    : []),
                                                    ] : [];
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
                                                        <p className="font-bold text-green-800 text-sm">{convertPrice(`$${domainPrice.toFixed(2)}`)} <span className="text-xs font-normal text-green-600">/yr</span></p>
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
                                    const domainAmt    = domainAction === 'register' && domainName && domainPrice > 0 ? domainPrice : 0;
                                    const dueToday     = hostingAmt + domainAmt;
                                    const renewalDomain = domainAction === 'register' && domainName && domainRenewalPrice > 0 ? domainRenewalPrice : domainAmt;
                                    const renewalTotalAmt = renewalHosting + renewalDomain;
                                    return (
                                        <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 space-y-3">
                                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Order Summary</p>
                                            <div className="space-y-2">
                                                <div className="flex justify-between text-sm">
                                                    <span className="text-gray-500">Hosting <span className="text-gray-400">({BILLING_LABELS[billingCycle]})</span></span>
                                                    <span className="font-semibold text-gray-800">{convertPrice(`$${hostingAmt.toFixed(2)}`)} <span className="text-gray-400 text-xs">{CYCLE_SUFFIX[billingCycle]}</span></span>
                                                </div>
                                                {domainAmt > 0 && (
                                                    <div className="flex justify-between text-sm">
                                                        <span className="text-gray-500 truncate mr-2">Domain <span className="text-gray-400">({domainName})</span></span>
                                                        <span className="font-semibold text-gray-800 flex-shrink-0">{convertPrice(`$${domainAmt.toFixed(2)}`)} <span className="text-gray-400 text-xs">/yr</span></span>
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
                                        {orderSubmitting ? <><i className="fas fa-spinner fa-spin mr-2"></i>Placing Order…</> : <><i className="fas fa-lock mr-2"></i>Place Order — {convertPrice(`$${(getProductPrice(selectedProduct!, billingCycle) + (domainAction === 'register' && domainName && domainPrice > 0 ? domainPrice : 0)).toFixed(2)}`)}</>}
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
                                        { label: 'Amount Due', value: convertPrice(`$${orderSuccess.total.toFixed(2)}`) },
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
                                            <p className="text-xl font-extrabold text-gray-900">{convertPrice(`$${orderSuccess.total.toFixed(2)}`)}</p>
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
                                            <div className="px-4 py-2.5 bg-blue-50 border-t border-blue-100">
                                                <p className="text-xs text-blue-700"><i className="fas fa-info-circle mr-1.5"></i>{bankConfig.instructions}</p>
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

            <div className="flex gap-2 mb-5 flex-wrap">
                {(['all', 'active', 'suspended', 'pending'] as const).map(f => (
                    <button key={f} onClick={() => setFilter(f)}
                        className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all ${filter === f ? 'bg-secondary text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary hover:text-primary'}`}>
                        {f.charAt(0).toUpperCase() + f.slice(1)}
                        <span className="ml-1.5 text-xs opacity-60">({f === 'all' ? services.filter(s => s.status !== 'cancelled').length : services.filter(s => s.status === f).length})</span>
                    </button>
                ))}
                {cancelledServices.length > 0 && (
                    <button onClick={() => setFilter('cancelled')}
                        className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all ${filter === 'cancelled' ? 'bg-gray-700 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-gray-400 hover:text-gray-700'}`}>
                        Cancelled
                        <span className="ml-1.5 text-xs opacity-60">({cancelledServices.length})</span>
                    </button>
                )}
            </div>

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
                                            { label: 'Price',              value: `$${s.price.toFixed(2)} / ${s.billingCycle}` },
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
                <div className="space-y-3">
                    {filtered.sort((a, b) => b.createdAt - a.createdAt).map(s => {
                        const days = getDays(s.expiryDate);
                        const expiringSoon = days > 0 && days <= 30;
                        const expired = days <= 0;
                        const open = expandedId === s.id;
                        return (
                            <div key={s.id} className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm">
                                <div className="p-5 flex items-center justify-between cursor-pointer hover:bg-gray-50 transition-colors"
                                    onClick={() => setExpandedId(open ? null : s.id)}>
                                    <div className="flex items-center gap-4 min-w-0">
                                        <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-400 to-blue-600 flex items-center justify-center flex-shrink-0 shadow-sm">
                                            <i className="fas fa-server text-white text-sm"></i>
                                        </div>
                                        <div className="min-w-0">
                                            <p className="font-bold text-secondary truncate">{s.domain}</p>
                                            <p className="text-sm text-gray-500">{s.planName} · <span className="capitalize">{s.billingCycle}</span></p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                                        {expiringSoon && <span className="text-xs font-semibold bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full hidden sm:inline-flex items-center gap-1"><i className="fas fa-clock"></i>{days}d left</span>}
                                        {expired && <span className="text-xs font-semibold bg-red-100 text-red-700 px-2 py-0.5 rounded-full hidden sm:inline-flex items-center gap-1"><i className="fas fa-times-circle"></i>Expired</span>}
                                        <span className={`text-xs font-bold px-3 py-1.5 rounded-full ${STATUS_STYLES[s.status] || 'bg-gray-100 text-gray-600'}`}>
                                            {s.status.charAt(0).toUpperCase() + s.status.slice(1)}
                                        </span>
                                        <i className={`fas fa-chevron-${open ? 'up' : 'down'} text-gray-400 text-xs`}></i>
                                    </div>
                                </div>

                                {open && (
                                    <div className="border-t border-gray-100 bg-gray-50 p-5">
                                        <div className="grid grid-cols-2 md:grid-cols-3 gap-5 text-sm">
                                            {[
                                                { label: 'Plan Name',    value: s.planName },
                                                { label: 'Domain',       value: s.domain },
                                                { label: 'Price',        value: `$${s.price.toFixed(2)} / ${s.billingCycle}` },
                                                { label: 'Start Date',   value: s.startDate },
                                                { label: 'Expiry Date',  value: s.expiryDate, highlight: expired ? 'text-red-600' : expiringSoon ? 'text-yellow-600' : '' },
                                                { label: 'Status',       value: s.status },
                                            ].map(row => (
                                                <div key={row.label}>
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">{row.label}</p>
                                                    <p className={`font-semibold text-secondary capitalize ${row.highlight || ''}`}>{row.value}</p>
                                                </div>
                                            ))}
                                        </div>
                                        {s.notes && (
                                            <div className="mt-4 pt-4 border-t border-gray-200">
                                                <p className="text-xs font-bold text-gray-400 uppercase mb-1">Notes</p>
                                                <p className="text-sm text-gray-600">{s.notes}</p>
                                            </div>
                                        )}
                                        <div className="mt-4 pt-4 border-t border-gray-200 flex flex-wrap gap-3">
                                            {(() => {
                                                const reseller = isResellerService(s);
                                                if (s.cpanelProvisioned && s.status === 'active') {
                                                    return reseller ? (
                                                        <button onClick={() => loginToPanel(s, 'whm')}
                                                            className="flex items-center gap-2 px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-sm font-bold transition-all shadow-sm">
                                                            <i className="fas fa-server"></i>Login to WHM
                                                        </button>
                                                    ) : (
                                                        <button onClick={() => loginToPanel(s, 'cpanel')}
                                                            className="flex items-center gap-2 px-5 py-2.5 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-sm font-bold transition-all shadow-sm">
                                                            <i className="fas fa-terminal"></i>Login to cPanel
                                                        </button>
                                                    );
                                                } else if (s.cpanelProvisioned && s.status === 'suspended') {
                                                    return (
                                                        <span className="flex items-center gap-2 px-5 py-2.5 bg-red-100 text-red-700 rounded-xl text-sm font-bold">
                                                            <i className="fas fa-ban"></i>{reseller ? 'WHM' : 'cPanel'} Suspended
                                                        </span>
                                                    );
                                                } else {
                                                    return (
                                                        <span className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-500 rounded-xl text-sm">
                                                            <i className="fas fa-clock"></i>Access pending activation
                                                        </span>
                                                    );
                                                }
                                            })()}
                                            {s.cpanelProvisioned && s.status === 'active' && !isResellerService(s) && (() => {
                                                const isActive   = sslStatus[s.id] === true;
                                                const isChecking = sslStatus[s.id] === null;
                                                const isInstalling = sslLoading[s.id];
                                                const isWaiting  = sslSuccess[s.id] && !isActive;
                                                return (
                                                    <button
                                                        onClick={() => !isActive && !isInstalling && !isWaiting && handleInstallSsl(s)}
                                                        disabled={isActive || isChecking || isInstalling || isWaiting}
                                                        title={isActive ? 'SSL certificate is active and valid' : 'Install a free Let\'s Encrypt SSL certificate'}
                                                        className={`flex items-center gap-2 px-4 py-2.5 text-white rounded-xl text-sm font-bold transition-all shadow-sm disabled:opacity-80 ${
                                                            isActive
                                                                ? 'bg-green-600 cursor-default'
                                                                : isChecking
                                                                ? 'bg-gray-400 cursor-wait'
                                                                : isInstalling || isWaiting
                                                                ? 'bg-blue-500 cursor-wait'
                                                                : 'bg-red-600 hover:bg-red-700 cursor-pointer'
                                                        }`}>
                                                        {isInstalling || isWaiting
                                                            ? <><i className="fas fa-spinner fa-spin text-xs"></i>{isWaiting ? 'Waiting for SSL…' : 'Installing…'}</>
                                                            : isChecking
                                                            ? <><i className="fas fa-spinner fa-spin text-xs"></i>Checking SSL…</>
                                                            : isActive
                                                            ? <><i className="fas fa-shield-alt"></i>SSL Installed</>
                                                            : <><i className="fas fa-lock-open"></i>Install Free SSL</>}
                                                    </button>
                                                );
                                            })()}
                                            {sslError[s.id] && !isResellerService(s) && (
                                                <span className="flex items-center gap-1.5 text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                                                    <i className="fas fa-exclamation-circle flex-shrink-0"></i>{sslError[s.id]}
                                                </span>
                                            )}
                                            {s.cpanelProvisioned && s.status === 'active' && !isResellerService(s) && (
                                                <button onClick={() => handleWpLogin(s)} disabled={wpLoginLoading[s.id]}
                                                    className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold transition-all shadow-sm disabled:opacity-60">
                                                    {wpLoginLoading[s.id]
                                                        ? <><i className="fas fa-spinner fa-spin text-xs"></i>Opening…</>
                                                        : <><i className="fab fa-wordpress text-base"></i>WordPress Admin</>}
                                                </button>
                                            )}
                                            {s.cpanelProvisioned && s.status === 'active' && !isResellerService(s) && (
                                                <button onClick={() => { setChangePwModal(s); setNewPw(''); setConfirmPw(''); setChangePwError(''); setChangePwSuccess(false); }}
                                                    className="flex items-center gap-2 px-4 py-2 border border-gray-200 hover:border-primary text-gray-600 hover:text-primary rounded-xl text-sm font-medium transition-all">
                                                    <i className="fas fa-key"></i>Change Password
                                                </button>
                                            )}
                                            {s.cpanelServer && !isResellerService(s) && (
                                                <a href={`https://${s.cpanelServer}/webmail`} target="_blank" rel="noreferrer"
                                                    className="flex items-center gap-2 px-4 py-2 border border-gray-200 hover:border-primary text-gray-600 hover:text-primary rounded-xl text-sm font-medium transition-all">
                                                    <i className="fas fa-envelope"></i>Webmail
                                                </a>
                                            )}
                                            {s.status === 'active' && (
                                                <button onClick={() => setUpgradeModal(s)}
                                                    className="flex items-center gap-2 px-4 py-2 border border-green-200 text-green-600 hover:bg-green-50 rounded-xl text-sm font-medium transition-all">
                                                    <i className="fas fa-arrow-up"></i>Upgrade Plan
                                                </button>
                                            )}
                                            {(s.status === 'active' || s.status === 'suspended') && (
                                                <button onClick={() => setCancelModal(s)}
                                                    className="flex items-center gap-2 px-4 py-2 border border-red-200 text-red-500 hover:bg-red-50 rounded-xl text-sm font-medium transition-all ml-auto">
                                                    <i className="fas fa-times-circle"></i>Request Cancellation
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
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
                            <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                <i className="fas fa-key text-blue-600"></i>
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
                                        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-400/20 focus:border-blue-400 bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Confirm New Password</label>
                                    <input type="password" value={confirmPw} onChange={e => setConfirmPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleChangePw()}
                                        placeholder="Re-enter new password"
                                        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-400/20 focus:border-blue-400 bg-gray-50 focus:bg-white transition-all" />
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
                                        className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                        {changingPw ? <><i className="fas fa-spinner fa-spin"></i>Changing…</> : <><i className="fas fa-key"></i>Change Password</>}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default ClientServices;

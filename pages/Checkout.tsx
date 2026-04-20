import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { auth, db } from '../firebaseConfig';
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    fetchSignInMethodsForEmail,
} from 'firebase/auth';
import { ref, set, get, onValue, query, orderByChild, equalTo } from 'firebase/database';
import { useCart } from '../context/CartContext';
import { useCurrency } from '../context/CurrencyContext';
import { useContent } from '../context/ContentContext';
import { CartItem, BankTransfer } from '../types';
import RegisterForm, { RegFormData } from '../components/RegisterForm';

const COUNTRIES = [
    'Afghanistan','Albania','Algeria','Andorra','Angola','Argentina','Armenia','Australia','Austria','Azerbaijan',
    'Bahrain','Bangladesh','Belarus','Belgium','Bolivia','Bosnia and Herzegovina','Brazil','Bulgaria','Cambodia',
    'Canada','Chile','China','Colombia','Croatia','Cuba','Cyprus','Czech Republic','Denmark','Ecuador','Egypt',
    'Estonia','Ethiopia','Finland','France','Georgia','Germany','Ghana','Greece','Guatemala','Honduras','Hungary',
    'India','Indonesia','Iran','Iraq','Ireland','Israel','Italy','Jamaica','Japan','Jordan','Kazakhstan','Kenya',
    'Kuwait','Latvia','Lebanon','Libya','Lithuania','Luxembourg','Malaysia','Malta','Mexico','Moldova','Morocco',
    'Nepal','Netherlands','New Zealand','Nigeria','Norway','Oman','Pakistan','Palestine','Panama','Paraguay',
    'Peru','Philippines','Poland','Portugal','Qatar','Romania','Russia','Saudi Arabia','Serbia','Singapore',
    'Slovakia','Slovenia','South Africa','South Korea','Spain','Sri Lanka','Sudan','Sweden','Switzerland',
    'Syria','Taiwan','Tanzania','Thailand','Tunisia','Turkey','Ukraine','United Arab Emirates',
    'United Kingdom','United States','Uruguay','Uzbekistan','Venezuela','Vietnam','Yemen','Zimbabwe',
];

const BILLING_LABELS: Record<string, string> = {
    monthly: 'Monthly',
    quarterly: 'Quarterly',
    'semi-annually': 'Semi-Annually',
    annually: 'Annually',
};

const CYCLE_SUFFIX: Record<string, string> = {
    monthly: '/mo',
    quarterly: '/qtr',
    'semi-annually': '/6mo',
    annually: '/yr',
};

const InputClass = 'w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors';

interface AccountForm {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    confirmPassword: string;
    dialCode: string;
    phone: string;
    company: string;
    address: string;
    city: string;
    country: string;
    postalCode: string;
    notes: string;
}

interface LoggedInUser {
    uid: string;
    email: string;
    clientId: string;
    name: string;
}

interface PromoData {
    type: 'percent' | 'fixed';
    value: number;
    description?: string;
}

interface OrderResult {
    orderNumber: string;
    invoiceNumber: string;
    total: number;
}

function getItemLabel(item: CartItem): string {
    if (item.type === 'hosting') return item.name;
    if (item.type === 'domain') return `Domain: ${item.domain}`;
    if (item.type === 'domain-transfer') return `Transfer: ${item.domain}`;
    return item.name;
}

function getItemDescription(item: CartItem): string {
    const parts: string[] = [];
    if (item.type === 'hosting') {
        parts.push(BILLING_LABELS[item.billingCycle] || item.billingCycle);
        if (item.domain) {
            if (item.domainAction === 'register') parts.push(`+ Register ${item.domain}`);
            else if (item.domainAction === 'transfer') parts.push(`+ Transfer ${item.domain}`);
            else if (item.domainAction === 'use-existing') parts.push(`+ ${item.domain}`);
        }
    } else if (item.type === 'domain') {
        parts.push('1 Year Registration');
    } else if (item.type === 'domain-transfer') {
        parts.push('Domain Transfer');
    }
    return parts.join(' · ');
}

const Checkout: React.FC = () => {
    const { items, clearCart } = useCart();
    const { currency, convertPrice } = useCurrency();
    const { content } = useContent();
    const navigate = useNavigate();

    const [step, setStep] = useState(1);
    const [loggedInUser, setLoggedInUser] = useState<LoggedInUser | null>(null);
    const [authChecked, setAuthChecked] = useState(false);
    const [accountMode, setAccountMode] = useState<'login' | 'register'>('register');
    const [preRegToken, setPreRegToken] = useState('');
    const [form, setForm] = useState<AccountForm>({
        firstName: '', lastName: '', email: '', password: '', confirmPassword: '',
        dialCode: '+92', phone: '', company: '', address: '', city: '', country: 'Pakistan', postalCode: '', notes: '',
    });
    const [promoCode, setPromoCode] = useState('');
    const [promoData, setPromoData] = useState<PromoData | null>(null);
    const [promoError, setPromoError] = useState('');
    const [promoLoading, setPromoLoading] = useState(false);
    const [bankConfig, setBankConfig] = useState<any>(null);
    const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
    const [selectedPaymentIdx, setSelectedPaymentIdx] = useState<number>(0);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [orderResult, setOrderResult] = useState<OrderResult | null>(null);
    const adminRateRef = useRef<number>(278.50);
    const [adminCurrencyCode, setAdminCurrencyCode] = useState('PKR');

    useEffect(() => {
        if (items.length === 0 && !orderResult) {
            navigate('/');
        }
    }, [items, orderResult, navigate]);

    useEffect(() => {
        const unsub = onAuthStateChanged(auth, async (user) => {
            try {
                if (user) {
                    let clientId = `client_${user.uid}`;
                    let c: any = null;

                    // 1. Try the direct client_<uid> record (standard registration)
                    const directSnap = await get(ref(db, `adminData/clients/client_${user.uid}`));
                    if (directSnap.exists()) {
                        c = directSnap.val();
                    } else {
                        // 2. Look up by firebaseUid (WHMCS-imported or other linked accounts)
                        try {
                            const byFbUid = await get(query(ref(db, 'adminData/clients'), orderByChild('firebaseUid'), equalTo(user.uid)));
                            if (byFbUid.exists()) {
                                const vals = byFbUid.val() as Record<string, any>;
                                const key = Object.keys(vals)[0];
                                clientId = key;
                                c = vals[key];
                            }
                        } catch (_) {}
                        if (!c) {
                            // 3. Fallback: look up by uid field (some legacy records use uid instead of firebaseUid)
                            try {
                                const byUid = await get(query(ref(db, 'adminData/clients'), orderByChild('uid'), equalTo(user.uid)));
                                if (byUid.exists()) {
                                    const vals = byUid.val() as Record<string, any>;
                                    const key = Object.keys(vals)[0];
                                    clientId = key;
                                    c = vals[key];
                                }
                            } catch (_) {}
                        }
                        if (!c) {
                            // 4. Server-side lookup — bypasses DB index requirements; also stamps firebaseUid for future queries
                            try {
                                const idToken = await user.getIdToken();
                                const resp = await fetch('/api/client/me', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ idToken }),
                                });
                                const data = await resp.json();
                                if (data.success && data.client) {
                                    clientId = data.clientId;
                                    c = data.client;
                                }
                            } catch (_) {}
                        }
                    }

                    if (c) {
                        setLoggedInUser({ uid: user.uid, email: user.email || '', clientId, name: c.name || '' });
                        setForm(prev => ({
                            ...prev,
                            firstName: (c.name || '').split(' ')[0] || '',
                            lastName: (c.name || '').split(' ').slice(1).join(' ') || '',
                            email: user.email || '',
                            phone: c.phone || '',
                            company: c.company || '',
                            address: c.address || '',
                            city: c.city || '',
                            country: c.country || 'Pakistan',
                            postalCode: c.postalCode || '',
                        }));
                    }
                }
            } catch (_) {
                // Swallow unexpected errors — auth check must always complete
            } finally {
                // Always mark auth as checked, whether logged in or not, and even on error
                setAuthChecked(true);
            }
        });
        return () => unsub();
    }, []);

    useEffect(() => {
        const unsub = onValue(ref(db, 'adminData/settings/bankTransfer'), snap => {
            if (snap.exists()) setBankConfig(snap.val());
        });
        return () => unsub();
    }, []);

    useEffect(() => {
        // Primary: fetch from server (where admin saves payment methods)
        fetch('/api/bank-config')
            .then(r => r.json())
            .then(d => {
                if (Array.isArray(d.methods) && d.methods.length > 0) {
                    const active = d.methods.filter((m: any) => m.enabled !== false);
                    if (active.length > 0) { setPaymentMethods(active); return; }
                }
                // Fallback: Firebase path
                get(ref(db, 'adminData/settings/paymentMethods')).then(snap => {
                    if (snap.exists()) {
                        const val = snap.val();
                        const arr: any[] = Array.isArray(val) ? val : Object.values(val);
                        setPaymentMethods(arr.filter((m: any) => m.enabled !== false));
                    }
                }).catch(() => {});
            })
            .catch(() => {
                // Last resort: Firebase
                get(ref(db, 'adminData/settings/paymentMethods')).then(snap => {
                    if (snap.exists()) {
                        const val = snap.val();
                        setPaymentMethods(Array.isArray(val) ? val : Object.values(val));
                    }
                }).catch(() => {});
            });
    }, []);

    useEffect(() => {
        const unsub = onValue(ref(db, 'adminData/settings/currency'), snap => {
            if (snap.exists()) {
                const c = snap.val();
                if (c.rate && parseFloat(c.rate) > 1) adminRateRef.current = parseFloat(c.rate);
                if (c.code) setAdminCurrencyCode(c.code);
            }
        });
        return () => unsub();
    }, []);

    const _rate = currency.rate > 1 ? currency.rate : (adminRateRef.current > 1 ? adminRateRef.current : 278.50);
    const _code = (currency.rate > 1 ? currency.code : adminCurrencyCode) || 'PKR';
    const convertToLocal = (n: number) => Math.round(n * _rate * 100) / 100;

    const subtotalUsd = items.reduce((s, i) => s + (i.isFree ? 0 : i.priceUsd), 0);
    const promoDiscount = promoData
        ? promoData.type === 'percent'
            ? subtotalUsd * (promoData.value / 100)
            : Math.min(promoData.value, subtotalUsd)
        : 0;
    const totalUsd = Math.max(0, subtotalUsd - promoDiscount);

    const applyPromoCode = async () => {
        if (!promoCode.trim()) return;
        setPromoLoading(true);
        setPromoError('');
        try {
            // Use the server API — works for both guests and logged-in users.
            // Direct Firebase reads fail for guests due to auth rules.
            const resp = await fetch(`/api/promo/validate?code=${encodeURIComponent(promoCode.trim())}`);
            const data = await resp.json();
            if (!data.valid) { setPromoError(data.error || 'Invalid promo code.'); return; }
            setPromoData({ type: data.type, value: data.value, description: data.description });
        } catch {
            setPromoError('Could not verify promo code. Try again.');
        } finally {
            setPromoLoading(false);
        }
    };

    const validateAccount = (): string => {
        if (loggedInUser) {
            if (!form.phone.trim()) return 'Phone number is required.';
            if (!form.address.trim()) return 'Address is required.';
            if (!form.city.trim()) return 'City is required.';
            return '';
        }
        if (accountMode === 'register') {
            if (!form.firstName.trim()) return 'First name is required.';
            if (!form.lastName.trim()) return 'Last name is required.';
            if (!form.email.trim()) return 'Email is required.';
            if (!preRegToken) return 'Please verify your email address before continuing.';
            if (!form.password || form.password.length < 8) return 'Password must be at least 8 characters.';
            if (form.password !== form.confirmPassword) return 'Passwords do not match.';
            if (!form.phone.trim()) return 'Phone number is required.';
            if (!form.address.trim()) return 'Address is required.';
            if (!form.city.trim()) return 'City is required.';
        } else {
            if (!form.email.trim()) return 'Email is required.';
            if (!form.password) return 'Password is required.';
        }
        return '';
    };

    const handleAccountNext = async () => {
        const err = validateAccount();
        if (err) { setError(err); return; }
        setError('');
        if (loggedInUser) {
            setStep(4);
            return;
        }
        if (accountMode === 'login') {
            try {
                const cred = await signInWithEmailAndPassword(auth, form.email, form.password);
                const uid = cred.user.uid;
                const clientId = `client_${uid}`;
                const clientSnap = await get(ref(db, `adminData/clients/${clientId}`));
                if (clientSnap.exists()) {
                    const c = clientSnap.val();
                    const nameParts = (c.name || '').split(' ');
                    setLoggedInUser({ uid, email: cred.user.email || '', clientId, name: c.name || '' });
                    setForm(prev => ({
                        ...prev,
                        firstName: nameParts[0] || '',
                        lastName: nameParts.slice(1).join(' ') || '',
                        email: c.email || cred.user.email || '',
                        phone: c.phone || '',
                        company: c.company || '',
                        address: c.address || '',
                        city: c.city || '',
                        country: c.country || 'Pakistan',
                        postalCode: c.postalCode || '',
                    }));
                } else {
                    const allClientsSnap = await get(ref(db, 'adminData/clients'));
                    let resolvedClientId = clientId;
                    if (allClientsSnap.exists() && cred.user.email) {
                        const emailLower = cred.user.email.toLowerCase();
                        const match = Object.values(allClientsSnap.val() as Record<string, any>).find(
                            (c: any) => c.email && c.email.toLowerCase() === emailLower
                        );
                        if (match) {
                            resolvedClientId = match.id;
                            const nameParts = (match.name || '').split(' ');
                            setLoggedInUser({ uid, email: cred.user.email || '', clientId: resolvedClientId, name: match.name || '' });
                            setForm(prev => ({
                                ...prev,
                                firstName: nameParts[0] || '',
                                lastName: nameParts.slice(1).join(' ') || '',
                                email: match.email || cred.user.email || '',
                                phone: match.phone || '',
                                company: match.company || '',
                                address: match.address || '',
                                city: match.city || '',
                                country: match.country || 'Pakistan',
                                postalCode: match.postalCode || '',
                            }));
                        } else {
                            setLoggedInUser({ uid, email: cred.user.email || '', clientId: resolvedClientId, name: cred.user.email || '' });
                        }
                    } else {
                        setLoggedInUser({ uid, email: cred.user.email || '', clientId, name: cred.user.email || '' });
                    }
                }
                // Stay on step 2 — the UI switches to "Your Details" form automatically
                // so the user can verify/fill in any missing fields before proceeding
            } catch {
                setError('Incorrect email or password.');
            }
        } else {
            setStep(4);
        }
    };

    const handlePlaceOrder = async () => {
        if (!form.firstName.trim() || !form.lastName.trim()) { setError('Full name is required.'); return; }
        if (!form.phone.trim()) { setError('Phone number is required.'); return; }
        if (!form.address.trim()) { setError('Address is required.'); return; }
        if (!form.city.trim()) { setError('City is required.'); return; }
        setError('');
        setSubmitting(true);
        try {
            let uid: string;
            let clientId: string;
            const recipientName = `${form.firstName} ${form.lastName}`.trim();
            const recipientEmail = loggedInUser?.email || form.email;
            const rawPhone = form.phone.trim();
            const dialCode = (form.dialCode || '').trim();
            const fullPhone = rawPhone.startsWith('+') || rawPhone.startsWith(dialCode)
                ? rawPhone
                : `${dialCode} ${rawPhone}`.trim() || rawPhone;

            if (loggedInUser) {
                uid = loggedInUser.uid;
                clientId = loggedInUser.clientId;
                await set(ref(db, `adminData/clients/${clientId}`), {
                    id: clientId,
                    name: recipientName,
                    email: recipientEmail,
                    phone: fullPhone,
                    company: form.company,
                    address: form.address,
                    city: form.city,
                    country: form.country,
                    postalCode: form.postalCode,
                    status: 'active',
                    createdAt: Date.now(),
                });
            } else {
                const cred = await createUserWithEmailAndPassword(auth, form.email, form.password);
                uid = cred.user.uid;
                clientId = `client_${uid}`;
                const idToken = await cred.user.getIdToken();
                // Use complete-registration: creates client record, sends welcome email,
                // and marks emailVerified:true via preRegToken so no link email is sent.
                await fetch('/api/client/complete-registration', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        idToken,
                        name: recipientName,
                        phone: fullPhone,
                        company: form.company,
                        address: form.address,
                        city: form.city,
                        country: form.country,
                        postalCode: form.postalCode,
                        preRegToken,
                    }),
                }).catch(e => console.error('[Checkout] complete-registration failed:', e));
                // Reload Firebase user so emailVerified:true is visible client-side immediately.
                if (preRegToken) {
                    try {
                        await cred.user.reload();
                        const fresh = auth.currentUser;
                        if (fresh) localStorage.setItem(`ev_${fresh.uid}`, 'verified');
                    } catch { /* non-fatal */ }
                }
            }

            const invoiceSnap = await get(ref(db, 'adminData/invoices'));
            const invoiceCount = invoiceSnap.exists() ? Object.keys(invoiceSnap.val()).length : 0;
            const invoiceNumber = `INV-${String(invoiceCount + 1).padStart(4, '0')}`;
            const invoiceId = `inv_${Date.now()}`;

            const orderSnap = await get(ref(db, 'adminData/orders'));
            const orderCount = orderSnap.exists() ? Object.keys(orderSnap.val()).length : 0;
            const orderNumber = `ORD-${String(orderCount + 1).padStart(4, '0')}`;
            const orderId = `order_${Date.now()}`;

            const dueDate = new Date();
            dueDate.setDate(dueDate.getDate() + 7);
            const dueDateStr = dueDate.toISOString().split('T')[0];

            const invoiceItems: { description: string; amount: number }[] = items.map(item => {
                if (item.isFree) return { description: `Domain Registration (${item.domain}) — FREE with annual plan`, amount: 0 };
                if (item.type === 'hosting') return { description: `${item.name} — ${BILLING_LABELS[item.billingCycle]} Hosting`, amount: convertToLocal(item.priceUsd) };
                if (item.type === 'domain-transfer') return { description: `Domain Transfer — ${item.domain} (1 Year)`, amount: convertToLocal(item.priceUsd) };
                return { description: `Domain Registration — ${item.domain} (1 Year)`, amount: convertToLocal(item.priceUsd) };
            });

            if (promoData && promoDiscount > 0) {
                invoiceItems.push({ description: `Promo Discount (${promoCode.toUpperCase()})`, amount: -convertToLocal(promoDiscount) });
            }

            const localTotal = convertToLocal(totalUsd);

            const hostingItem = items.find(i => i.type === 'hosting');
            const primaryPlanName = hostingItem?.name || (items[0] ? getItemLabel(items[0]) : 'Cart Order');
            const primaryPlanType = hostingItem?.planType || (items[0]?.type === 'domain' || items[0]?.type === 'domain-transfer' ? 'domain' : 'hosting');
            const primaryDomain = hostingItem?.domain || items.find(i => i.domain)?.domain || '';
            const primaryDomainAction = hostingItem?.domainAction || (items[0]?.type === 'domain-transfer' ? 'transfer' : 'register');

            await set(ref(db, `adminData/invoices/${invoiceId}`), {
                id: invoiceId,
                invoiceNumber,
                clientId,
                clientName: recipientName,
                clientAddress: form.address,
                clientCity: form.city,
                clientCountry: form.country,
                clientPostalCode: form.postalCode,
                total: localTotal,
                currency: _code,
                status: 'unpaid',
                dueDate: dueDateStr,
                paidDate: '',
                notes: `Order ${orderNumber}${promoData ? ` | Promo: ${promoCode.toUpperCase()}` : ''}`,
                items: invoiceItems,
                createdAt: Date.now(),
            });

            await set(ref(db, `adminData/orders/${orderId}`), {
                id: orderId,
                orderNumber,
                invoiceNumber,
                planName: primaryPlanName,
                planType: primaryPlanType,
                productId: hostingItem?.productId || '',
                whmPackage: hostingItem?.whmPackage || '',
                price: localTotal,
                billingCycle: hostingItem?.billingCycle || 'monthly',
                domain: primaryDomain,
                domainAction: primaryDomainAction,
                cartItems: items.map(i => ({
                    id: i.id,
                    type: i.type,
                    name: i.name,
                    planType: i.planType || '',
                    billingCycle: i.billingCycle,
                    priceLocal: convertToLocal(i.isFree ? 0 : i.priceUsd),
                    domain: i.domain || '',
                    domainAction: i.domainAction || '',
                    eppCode: i.eppCode || '',
                })),
                ...(promoData ? { promoCode: promoCode.toUpperCase(), promoDiscount } : {}),
                clientId,
                firstName: form.firstName,
                lastName: form.lastName,
                email: recipientEmail,
                phone: fullPhone,
                company: form.company,
                address: form.address,
                city: form.city,
                country: form.country,
                postalCode: form.postalCode,
                status: 'pending',
                invoiceId,
                createdAt: Date.now(),
            });

            const today = new Date();
            const expiry = new Date(today);
            expiry.setFullYear(expiry.getFullYear() + 1);
            const fmt = (d: Date) => d.toISOString().split('T')[0];

            for (const item of items) {
                if (item.type === 'domain' || item.type === 'domain-transfer') {
                    const domainId = `dom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                    if (item.type === 'domain-transfer') {
                        await set(ref(db, `adminData/domains/${domainId}`), {
                            id: domainId,
                            domain: item.domain,
                            clientId,
                            clientName: recipientName,
                            registrar: 'Pending Transfer',
                            registrationDate: '',
                            expiryDate: '',
                            nameservers: '',
                            ns1: '', ns2: '', ns3: '', ns4: '',
                            status: 'pending-transfer',
                            autoRenew: false,
                            locked: false,
                            whoisPrivacy: false,
                            eppCode: item.eppCode || '',
                            orderId,
                            createdAt: Date.now(),
                        });
                    } else {
                        await set(ref(db, `adminData/domains/${domainId}`), {
                            id: domainId,
                            domain: item.domain,
                            clientId,
                            clientName: recipientName,
                            registrar: 'Eccohost',
                            registrationDate: fmt(today),
                            expiryDate: fmt(expiry),
                            nameservers: '',
                            ns1: '', ns2: '', ns3: '', ns4: '',
                            status: 'pending',
                            autoRenew: true,
                            locked: false,
                            whoisPrivacy: false,
                            orderId,
                            createdAt: Date.now(),
                        });
                    }
                }
            }

            // Create a hosting service record for each hosting item in the cart
            // If a free domain was already registered in this order, the service is not eligible to claim another
            const hasFreeRegisteredDomain = items.some(i => i.type === 'domain' && i.isFree);
            let primaryServiceId = '';
            const allServiceIds: string[] = [];
            const hostingServicePairs: { item: CartItem; serviceId: string }[] = [];
            for (const item of items) {
                if (item.type === 'hosting') {
                    const serviceId = `svc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                    if (!primaryServiceId) primaryServiceId = serviceId;
                    allServiceIds.push(serviceId);
                    hostingServicePairs.push({ item, serviceId });
                    const svcExpiry = new Date(today);
                    if (item.billingCycle === 'monthly') svcExpiry.setMonth(svcExpiry.getMonth() + 1);
                    else if (item.billingCycle === 'quarterly') svcExpiry.setMonth(svcExpiry.getMonth() + 3);
                    else if (item.billingCycle === 'semi-annually') svcExpiry.setMonth(svcExpiry.getMonth() + 6);
                    else if (item.billingCycle === 'annually') svcExpiry.setFullYear(svcExpiry.getFullYear() + 1);
                    else if (item.billingCycle === 'biennially') svcExpiry.setFullYear(svcExpiry.getFullYear() + 2);
                    else if (item.billingCycle === 'triennially') svcExpiry.setFullYear(svcExpiry.getFullYear() + 3);
                    else svcExpiry.setMonth(svcExpiry.getMonth() + 1);
                    const isWpItem = item.planType === 'wordpress';
                    const resolvedWpPkgId = isWpItem ? (item.wpPackageId || item.productId || '') : '';
                    const isFreeDomainEligible = !hasFreeRegisteredDomain && !!(item.freeDomainAnnual && item.billingCycle === 'annually');
                    await set(ref(db, `adminData/services/${serviceId}`), {
                        id: serviceId,
                        clientId,
                        clientName: recipientName,
                        planName: item.name,
                        planType: item.planType || 'shared',
                        domain: item.domain || '',
                        price: convertToLocal(item.isFree ? 0 : item.priceUsd),
                        billingCycle: item.billingCycle,
                        status: 'pending',
                        startDate: fmt(today),
                        expiryDate: fmt(svcExpiry),
                        productId: item.productId || '',
                        whmPackage: item.whmPackage || '',
                        invoiceId,
                        invoiceNumber,
                        orderId,
                        ...(isWpItem ? { type: 'wp-hosting', wpPackageId: resolvedWpPkgId } : {}),
                        ...(isFreeDomainEligible ? { freeDomainEligible: true } : {}),
                        createdAt: Date.now(),
                    });
                }
            }
            // Save all service IDs and primary service ID on the order
            if (allServiceIds.length > 0) {
                await set(ref(db, `adminData/orders/${orderId}/serviceId`), primaryServiceId);
                await set(ref(db, `adminData/orders/${orderId}/serviceIds`), allServiceIds);
            }

            // For mixed carts (e.g. shared + wordpress), create a separate order record for each
            // WordPress item so it appears in the WP Hosting Manager pending orders queue.
            if (primaryPlanType !== 'wordpress') {
                for (const { item: wpItem, serviceId: wpSvcId } of hostingServicePairs) {
                    if (wpItem.planType !== 'wordpress') continue;
                    const wpOrderId = `order_${Date.now()}_wp_${Math.random().toString(36).slice(2, 6)}`;
                    await set(ref(db, `adminData/orders/${wpOrderId}`), {
                        id: wpOrderId,
                        orderNumber,
                        planName: wpItem.name,
                        planType: 'wordpress',
                        productId: wpItem.productId || '',
                        wpPackageId: (wpItem as any).wpPackageId || wpItem.productId || '',
                        price: convertToLocal(wpItem.isFree ? 0 : wpItem.priceUsd),
                        billingCycle: wpItem.billingCycle,
                        domain: wpItem.domain || primaryDomain,
                        domainAction: wpItem.domainAction || 'use-existing',
                        status: 'pending',
                        serviceId: wpSvcId,
                        clientId,
                        firstName: form.firstName,
                        lastName: form.lastName,
                        email: recipientEmail,
                        phone: fullPhone,
                        company: form.company,
                        address: form.address,
                        city: form.city,
                        country: form.country,
                        postalCode: form.postalCode,
                        invoiceId,
                        invoiceNumber,
                        parentOrderId: orderId,
                        createdAt: Date.now() + 1,
                    });
                }
            }

            const emailItems = invoiceItems.filter(i => i.amount >= 0 || i.description.includes('Promo'));

            fetch('/api/email/order-confirmation', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: recipientName,
                    email: recipientEmail,
                    orderNumber,
                    planName: primaryPlanName,
                    planType: primaryPlanType,
                    domain: primaryDomain,
                    domainAction: primaryDomainAction,
                    total: localTotal,
                    invoiceNumber,
                    items: emailItems,
                    currency: _code,
                }),
            }).catch(() => {});

            fetch('/api/email/invoice', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: recipientName,
                    email: recipientEmail,
                    orderNumber,
                    invoiceNumber,
                    planName: primaryPlanName,
                    planType: primaryPlanType,
                    domain: primaryDomain,
                    domainAction: primaryDomainAction,
                    items: invoiceItems,
                    total: localTotal,
                    dueDate: dueDateStr,
                    paymentMethods: paymentMethods.length > 0 ? paymentMethods : (bankConfig ? [bankConfig.bankName] : []),
                    clientPhone: fullPhone,
                    clientCompany: form.company,
                    clientAddress: form.address,
                    clientCity: form.city,
                    clientCountry: form.country,
                    currency: _code,
                }),
            }).catch(() => {});

            if (promoData) {
                get(ref(db, 'adminData/promoCodes')).then(snap => {
                    if (!snap.exists()) return;
                    const codes = snap.val() as Record<string, any>;
                    const entry = Object.entries(codes).find(([, c]: any) => c.code?.toUpperCase() === promoCode.toUpperCase());
                    if (entry) {
                        const [key, c] = entry as any;
                        set(ref(db, `adminData/promoCodes/${key}/usedCount`), (c.usedCount || 0) + 1).catch(() => {});
                    }
                }).catch(() => {});
            }

            clearCart();
            setOrderResult({ orderNumber, invoiceNumber, total: localTotal });

        } catch (e: any) {
            console.error('[Checkout] place order error:', e);
            if (e.code === 'auth/email-already-in-use') {
                setError('An account with this email already exists. Please sign in instead.');
            } else {
                setError(e.message || 'Failed to place order. Please try again.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    if (orderResult) {
        return (
            <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
                <div className="bg-white rounded-3xl shadow-xl max-w-md w-full p-8 text-center">
                    <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-5">
                        <i className="fas fa-check text-green-500 text-2xl"></i>
                    </div>
                    <h1 className="text-2xl font-extrabold text-gray-900 mb-2">Order Placed!</h1>
                    <p className="text-gray-500 text-sm mb-6">Thank you for your order. We'll review it and get back to you shortly.</p>
                    <div className="bg-gray-50 rounded-2xl p-4 text-left space-y-2 mb-6">
                        <div className="flex justify-between text-sm">
                            <span className="text-gray-400">Order Number</span>
                            <span className="font-bold text-gray-900">{orderResult.orderNumber}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                            <span className="text-gray-400">Invoice</span>
                            <span className="font-bold text-gray-900">{orderResult.invoiceNumber}</span>
                        </div>
                        <div className="flex justify-between text-sm border-t border-gray-100 pt-2 mt-2">
                            <span className="text-gray-400">Total Due</span>
                            <span className="font-bold text-gray-900">{convertPrice(`$${(orderResult.total / _rate).toFixed(2)}`)}</span>
                        </div>
                    </div>
                    <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 text-sm text-blue-700 text-left mb-4">
                        <i className="fas fa-envelope mr-2"></i>
                        A confirmation email and invoice have been sent to <strong>{loggedInUser?.email || form.email}</strong>.
                    </div>
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-left mb-6 space-y-2">
                        <div className="flex items-center gap-2">
                            <i className="fas fa-headset text-amber-600"></i>
                            <p className="font-bold text-amber-900 text-sm">Next Step — Contact Support</p>
                        </div>
                        <p className="text-xs text-amber-800 leading-relaxed">
                            After completing your bank transfer, please contact our support team and quote your order number <strong className="font-mono bg-amber-100 px-1.5 py-0.5 rounded text-amber-900">{orderResult.orderNumber}</strong> to confirm your payment. Your service will be activated once payment is verified.
                        </p>
                        <a
                            href={`mailto:${content.footer?.email || 'support@eccohost.com'}`}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 hover:text-amber-900 transition-colors mt-1"
                        >
                            <i className="fas fa-envelope text-[10px]"></i>
                            {content.footer?.email || 'Contact Support'}
                        </a>
                    </div>
                    <div className="space-y-3">
                        <Link to="/client-area" className="block w-full bg-primary hover:bg-primaryDark text-white font-bold py-3 rounded-xl text-sm transition-colors">
                            <i className="fas fa-user mr-2"></i>Go to Client Area
                        </Link>
                        <Link to="/" className="block w-full border border-gray-200 text-gray-600 font-semibold py-3 rounded-xl text-sm hover:bg-gray-50 transition-colors">
                            Back to Home
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    const steps = [
        { n: 1, label: 'Cart' },
        { n: 2, label: loggedInUser ? 'Details' : 'Account' },
        { n: 4, label: 'Payment' },
    ];

    const visibleStep = step === 1 ? 1 : step === 2 ? 2 : step === 3 ? 2 : 3;

    const totalSteps = 3;

    return (
        <div className="min-h-screen bg-gray-50">
            <div className="bg-white border-b border-gray-100 px-4 py-4">
                <div className="max-w-3xl mx-auto flex items-center justify-between">
                    <Link to="/" className="flex items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors">
                        <i className="fas fa-arrow-left text-sm"></i>
                        <span className="text-sm font-medium">Continue Shopping</span>
                    </Link>
                    <div className="flex items-center gap-2">
                        <div className="w-7 h-7 bg-primary/10 rounded-lg flex items-center justify-center">
                            <i className="fas fa-lock text-primary text-xs"></i>
                        </div>
                        <span className="font-bold text-gray-900 text-sm">Secure Checkout</span>
                    </div>
                </div>
            </div>

            <div className="max-w-3xl mx-auto px-4 py-6">
                <div className="flex items-center justify-center gap-2 mb-8">
                    {steps.map((s, idx) => (
                        <React.Fragment key={s.n}>
                            {idx > 0 && <div className={`h-0.5 w-8 sm:w-12 rounded-full transition-colors ${step >= s.n ? 'bg-primary' : 'bg-gray-200'}`} />}
                            <div className="flex flex-col items-center gap-1">
                                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${step === s.n ? 'bg-primary text-white shadow-lg shadow-primary/30' : step > s.n ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-500'}`}>
                                    {step > s.n ? <i className="fas fa-check text-[10px]"></i> : idx + 1}
                                </div>
                                <span className={`text-[10px] font-semibold hidden sm:block ${step === s.n ? 'text-primary' : 'text-gray-400'}`}>{s.label}</span>
                            </div>
                        </React.Fragment>
                    ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 space-y-5">

                        {step === 1 && (
                            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
                                <h2 className="text-xl font-extrabold text-gray-900">Review Your Cart</h2>
                                <div className="divide-y divide-gray-50">
                                    {items.map(item => (
                                        <div key={item.id} className="py-3 first:pt-0 last:pb-0">
                                            <div className="flex justify-between items-start gap-3">
                                                <div className="min-w-0">
                                                    <p className="font-semibold text-gray-900 text-sm">{getItemLabel(item)}</p>
                                                    <p className="text-xs text-gray-400 mt-0.5">{getItemDescription(item)}</p>
                                                    {item.type === 'domain-transfer' && item.eppCode && (
                                                        <p className="text-xs text-orange-500 mt-0.5 font-mono">EPP: {item.eppCode}</p>
                                                    )}
                                                </div>
                                                <div className="text-right flex-shrink-0">
                                                    {item.isFree ? (
                                                        <span className="text-sm font-bold text-green-600">FREE</span>
                                                    ) : (
                                                        <span className="text-sm font-bold text-gray-900">
                                                            {convertPrice(`$${item.priceUsd.toFixed(2)}`)}
                                                            <span className="text-xs font-normal text-gray-400 ml-1">{CYCLE_SUFFIX[item.billingCycle] || '/yr'}</span>
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div className="border-t border-gray-100 pt-4 space-y-2">
                                    <div className="flex gap-2">
                                        <input
                                            value={promoCode}
                                            onChange={e => { setPromoCode(e.target.value.toUpperCase()); setPromoData(null); setPromoError(''); }}
                                            onKeyDown={e => e.key === 'Enter' && applyPromoCode()}
                                            placeholder="Promo code"
                                            className={InputClass}
                                        />
                                        <button
                                            onClick={applyPromoCode}
                                            disabled={promoLoading || !promoCode.trim()}
                                            className="px-4 py-2.5 bg-primary hover:bg-primaryDark text-white font-bold rounded-xl text-sm transition-all disabled:opacity-50 whitespace-nowrap"
                                        >
                                            {promoLoading ? <i className="fas fa-spinner fa-spin"></i> : 'Apply'}
                                        </button>
                                    </div>
                                    {promoData && <p className="text-green-700 text-sm"><i className="fas fa-check-circle mr-1"></i>{promoData.description || 'Promo applied!'}</p>}
                                    {promoError && <p className="text-red-500 text-sm"><i className="fas fa-times-circle mr-1"></i>{promoError}</p>}
                                </div>

                                <button
                                    onClick={() => setStep(2)}
                                    disabled={!authChecked}
                                    className="w-full bg-primary hover:bg-primaryDark text-white font-bold py-3 rounded-xl text-sm transition-colors disabled:opacity-70 disabled:cursor-wait"
                                >
                                    {authChecked
                                        ? <span>Continue <i className="fas fa-arrow-right ml-2"></i></span>
                                        : <span><i className="fas fa-spinner fa-spin mr-2"></i>Loading…</span>}
                                </button>
                            </div>
                        )}

                        {step === 2 && !authChecked && (
                            <div className="flex flex-col items-center justify-center py-20 gap-4">
                                <div className="w-12 h-12 border-4 border-primary/30 border-t-primary rounded-full animate-spin"></div>
                                <p className="text-gray-500 text-sm font-medium">Checking your account…</p>
                            </div>
                        )}

                        {step === 2 && authChecked && loggedInUser && (
                            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
                                <h2 className="text-xl font-extrabold text-gray-900">Your Details</h2>
                                <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
                                    <div className="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0">
                                        <i className="fas fa-user-check text-green-600 text-sm"></i>
                                    </div>
                                    <div>
                                        <p className="font-semibold text-green-900 text-sm">{loggedInUser.name || loggedInUser.email}</p>
                                        <p className="text-xs text-green-600">{loggedInUser.email}</p>
                                    </div>
                                </div>
                                <div className="space-y-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-600 mb-1">Phone *</label>
                                            <input value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} className={InputClass} placeholder="+92 3XX XXXXXXX" />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-600 mb-1">Company</label>
                                            <input value={form.company} onChange={e => setForm(p => ({ ...p, company: e.target.value }))} className={InputClass} placeholder="Optional" />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-600 mb-1">Street Address *</label>
                                        <input value={form.address} onChange={e => setForm(p => ({ ...p, address: e.target.value }))} className={InputClass} placeholder="House / Street" />
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-600 mb-1">City *</label>
                                            <input value={form.city} onChange={e => setForm(p => ({ ...p, city: e.target.value }))} className={InputClass} placeholder="City" />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-600 mb-1">Postal Code</label>
                                            <input value={form.postalCode} onChange={e => setForm(p => ({ ...p, postalCode: e.target.value }))} className={InputClass} placeholder="12345" />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-600 mb-1">Country</label>
                                        <select value={form.country} onChange={e => setForm(p => ({ ...p, country: e.target.value }))} className={InputClass}>
                                            {COUNTRIES.map(c => <option key={c}>{c}</option>)}
                                        </select>
                                    </div>
                                </div>
                                {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}
                                <div className="flex gap-3">
                                    <button onClick={() => setStep(1)} className="px-5 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 text-sm transition-colors">
                                        <i className="fas fa-arrow-left mr-2"></i>Back
                                    </button>
                                    <button onClick={handleAccountNext} className="flex-1 bg-primary hover:bg-primaryDark text-white font-bold py-3 rounded-xl text-sm transition-colors">
                                        Review Order <i className="fas fa-arrow-right ml-2"></i>
                                    </button>
                                </div>
                            </div>
                        )}

                        {step === 2 && authChecked && !loggedInUser && (
                            <div className="space-y-4">
                                <div className="flex rounded-2xl bg-gray-100 p-1">
                                    <button
                                        onClick={() => { setAccountMode('login'); setError(''); }}
                                        className={`flex-1 py-2 rounded-xl text-sm font-bold transition-all ${accountMode === 'login' ? 'bg-white shadow-sm text-secondary' : 'text-gray-500 hover:text-gray-700'}`}
                                    >
                                        Sign In
                                    </button>
                                    <button
                                        onClick={() => { setAccountMode('register'); setError(''); setPreRegToken(''); }}
                                        className={`flex-1 py-2 rounded-xl text-sm font-bold transition-all ${accountMode === 'register' ? 'bg-white shadow-sm text-secondary' : 'text-gray-500 hover:text-gray-700'}`}
                                    >
                                        Register
                                    </button>
                                </div>

                                {accountMode === 'register' && (
                                    <div className="bg-white rounded-3xl shadow-2xl p-8">
                                        <RegisterForm
                                            data={{
                                                firstName: form.firstName,
                                                lastName: form.lastName,
                                                email: form.email,
                                                dialCode: form.dialCode,
                                                phone: form.phone,
                                                company: form.company,
                                                address: form.address,
                                                city: form.city,
                                                postalCode: form.postalCode,
                                                country: form.country,
                                                password: form.password,
                                                confirmPassword: form.confirmPassword,
                                                notes: form.notes,
                                            }}
                                            onChange={(field, value) => setForm(p => ({ ...p, [field]: value }))}
                                            preRegToken={preRegToken}
                                            onEmailVerified={token => setPreRegToken(token)}
                                        />
                                    </div>
                                )}

                                {accountMode === 'login' && (
                                    <div className="bg-white rounded-3xl shadow-2xl p-8 space-y-4">
                                        <p className="text-sm text-gray-500">Sign in to your existing account and your order will be linked automatically.</p>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Email Address</label>
                                            <div className="relative">
                                                <i className="fas fa-envelope absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 text-sm"></i>
                                                <input value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} type="email"
                                                    className="w-full border border-gray-200 rounded-xl pl-10 pr-4 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all"
                                                    placeholder="you@example.com" />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Password</label>
                                            <input value={form.password} onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
                                                onKeyDown={e => e.key === 'Enter' && handleAccountNext()}
                                                type="password"
                                                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all"
                                                placeholder="Your password" />
                                        </div>
                                        <p className="text-center text-xs text-gray-400">
                                            Don't have an account?{' '}
                                            <button onClick={() => { setAccountMode('register'); setError(''); }} className="text-primary font-semibold hover:underline">Register</button>
                                        </p>
                                    </div>
                                )}

                                {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}
                                <div className="flex gap-3">
                                    <button onClick={() => setStep(1)} className="px-5 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 text-sm transition-colors">
                                        <i className="fas fa-arrow-left mr-2"></i>Back
                                    </button>
                                    <button onClick={handleAccountNext} className="flex-1 bg-primary hover:bg-primaryDark text-white font-bold py-3 rounded-xl text-sm transition-colors">
                                        {accountMode === 'login' ? <>Sign In & Continue <i className="fas fa-arrow-right ml-2"></i></> : <>Continue <i className="fas fa-arrow-right ml-2"></i></>}
                                    </button>
                                </div>
                            </div>
                        )}

                        {step === 3 && (
                            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
                                <h2 className="text-xl font-extrabold text-gray-900">Contact Details</h2>
                                {loggedInUser && (
                                    <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
                                        <div className="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0">
                                            <i className="fas fa-user-check text-green-600 text-sm"></i>
                                        </div>
                                        <div>
                                            <p className="font-semibold text-green-900 text-sm">{loggedInUser.name || loggedInUser.email}</p>
                                            <p className="text-xs text-green-600">{loggedInUser.email}</p>
                                        </div>
                                    </div>
                                )}
                                {!loggedInUser && (
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-600 mb-1">First Name *</label>
                                            <input value={form.firstName} onChange={e => setForm(p => ({ ...p, firstName: e.target.value }))} className={InputClass} placeholder="First name" />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-600 mb-1">Last Name *</label>
                                            <input value={form.lastName} onChange={e => setForm(p => ({ ...p, lastName: e.target.value }))} className={InputClass} placeholder="Last name" />
                                        </div>
                                    </div>
                                )}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-600 mb-1">Phone *</label>
                                        <input value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} className={InputClass} placeholder="+92 3XX XXXXXXX" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-600 mb-1">Company</label>
                                        <input value={form.company} onChange={e => setForm(p => ({ ...p, company: e.target.value }))} className={InputClass} placeholder="Optional" />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-gray-600 mb-1">Street Address *</label>
                                    <input value={form.address} onChange={e => setForm(p => ({ ...p, address: e.target.value }))} className={InputClass} placeholder="House / Street" />
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-600 mb-1">City *</label>
                                        <input value={form.city} onChange={e => setForm(p => ({ ...p, city: e.target.value }))} className={InputClass} placeholder="City" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-600 mb-1">Postal Code</label>
                                        <input value={form.postalCode} onChange={e => setForm(p => ({ ...p, postalCode: e.target.value }))} className={InputClass} placeholder="12345" />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-gray-600 mb-1">Country *</label>
                                    <select value={form.country} onChange={e => setForm(p => ({ ...p, country: e.target.value }))} className={InputClass}>
                                        {COUNTRIES.map(c => <option key={c}>{c}</option>)}
                                    </select>
                                </div>
                                {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}
                                <div className="flex gap-3">
                                    <button onClick={() => setStep(2)} className="px-5 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 text-sm transition-colors">
                                        <i className="fas fa-arrow-left mr-2"></i>Back
                                    </button>
                                    <button onClick={() => setStep(4)} className="flex-1 bg-primary hover:bg-primaryDark text-white font-bold py-3 rounded-xl text-sm transition-colors">
                                        Review Order <i className="fas fa-arrow-right ml-2"></i>
                                    </button>
                                </div>
                            </div>
                        )}

                        {step === 4 && (
                            <div className="space-y-4">
                                <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
                                    <h2 className="text-xl font-extrabold text-gray-900">Review & Payment</h2>
                                    <div className="space-y-2">
                                        {[
                                            { label: 'Name', value: `${form.firstName} ${form.lastName}`.trim() || loggedInUser?.name },
                                            { label: 'Email', value: loggedInUser?.email || form.email },
                                            { label: 'Phone', value: `${form.dialCode || ''} ${form.phone}`.trim() || form.phone },
                                            { label: 'City', value: `${form.city}, ${form.country}` },
                                        ].filter(r => r.value).map(row => (
                                            <div key={row.label} className="flex justify-between text-sm border-b border-gray-50 pb-2 last:border-0">
                                                <span className="text-gray-400">{row.label}</span>
                                                <span className="font-semibold text-gray-800 text-right break-words min-w-0 max-w-[65%]">{row.value}</span>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="border-t border-gray-100 pt-3 space-y-0 divide-y divide-gray-50">
                                        {items.map(item => (
                                            <div key={item.id} className="py-2.5 first:pt-1">
                                                <p className="text-sm font-semibold text-gray-800 break-words leading-snug">{getItemLabel(item)}</p>
                                                <div className="flex justify-end mt-0.5">
                                                    {item.isFree
                                                        ? <span className="text-green-600 font-semibold text-sm">FREE</span>
                                                        : <span className="font-semibold text-gray-700 text-sm">{convertPrice(`$${item.priceUsd.toFixed(2)}`)} <span className="text-gray-400 text-xs font-normal">{CYCLE_SUFFIX[item.billingCycle] || '/yr'}</span></span>
                                                    }
                                                </div>
                                            </div>
                                        ))}
                                        {promoData && promoDiscount > 0 && (
                                            <div className="flex justify-between text-sm text-green-700">
                                                <span>Promo ({promoCode.toUpperCase()})</span>
                                                <span className="font-semibold">-{convertPrice(`$${promoDiscount.toFixed(2)}`)}</span>
                                            </div>
                                        )}
                                        <div className="flex justify-between font-bold text-gray-900 pt-2 border-t border-gray-100 text-base">
                                            <span>Total Due</span>
                                            <span>{convertPrice(`$${totalUsd.toFixed(2)}`)}</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Payment Method Selection */}
                                {(() => {
                                    const methods = paymentMethods.length > 0
                                        ? paymentMethods
                                        : (bankConfig ? [{ name: bankConfig.bankName, accountName: bankConfig.accountName, accountNumber: bankConfig.accountNumber, iban: bankConfig.iban, swift: bankConfig.swift }] : []);
                                    if (methods.length === 0) return null;
                                    const sel = methods[selectedPaymentIdx] || methods[0];
                                    return (
                                        <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 bg-indigo-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                                    <i className="fas fa-credit-card text-indigo-600"></i>
                                                </div>
                                                <div>
                                                    <h3 className="font-bold text-gray-900 text-sm">Select Payment Method</h3>
                                                    <p className="text-gray-400 text-xs">Choose how you'd like to pay</p>
                                                </div>
                                            </div>

                                            {/* Method tabs */}
                                            {methods.length > 1 && (
                                                <div className="flex flex-wrap gap-2">
                                                    {methods.map((m: any, i: number) => (
                                                        <button
                                                            key={i}
                                                            type="button"
                                                            onClick={() => setSelectedPaymentIdx(i)}
                                                            className={`flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-semibold transition-all ${selectedPaymentIdx === i ? 'border-primary bg-primary/5 text-primary' : 'border-gray-200 text-gray-500 hover:border-gray-300 hover:bg-gray-50'}`}
                                                        >
                                                            <span className={`w-3.5 h-3.5 rounded-full border-2 flex-shrink-0 ${selectedPaymentIdx === i ? 'border-primary bg-primary' : 'border-gray-300 bg-white'}`}></span>
                                                            {m.name || m.bankName || `Method ${i + 1}`}
                                                        </button>
                                                    ))}
                                                </div>
                                            )}

                                            {/* Selected method details */}
                                            <div className="bg-gray-50 rounded-xl border border-gray-200 p-4 space-y-3">
                                                <div className="flex items-center gap-2 mb-1">
                                                    <i className="fas fa-university text-gray-500 text-xs"></i>
                                                    <p className="font-bold text-gray-900 text-sm">{sel.name || sel.bankName}</p>
                                                </div>
                                                <div className="space-y-2.5 text-sm">
                                                    {[
                                                        { l: 'Account Name', v: sel.accountName, mono: false },
                                                        { l: 'Account Number', v: sel.accountNumber, mono: true },
                                                        { l: 'IBAN', v: sel.iban, mono: true },
                                                        { l: 'SWIFT / BIC', v: sel.swift, mono: true },
                                                        { l: 'Amount to Transfer', v: convertPrice(`$${totalUsd.toFixed(2)}`), mono: false },
                                                    ].filter(r => r.v).map(row => (
                                                        <div key={row.l} className="flex justify-between items-center gap-2 border-b border-gray-100 pb-2 last:border-0 last:pb-0">
                                                            <span className="text-gray-400 text-xs flex-shrink-0">{row.l}</span>
                                                            <span className={`font-semibold text-gray-900 text-right break-all ${row.mono ? 'font-mono text-xs' : 'text-sm'}`}>{row.v}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                                {sel.instructions && (
                                                    <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-800 mt-2">
                                                        <i className="fas fa-info-circle mr-1.5"></i>{sel.instructions}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Contact support notice */}
                                            <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 text-sm text-blue-800 flex items-start gap-3">
                                                <i className="fas fa-headset mt-0.5 flex-shrink-0 text-blue-500"></i>
                                                <div>
                                                    <p className="font-semibold">After making your payment</p>
                                                    <p className="text-xs text-blue-600 mt-0.5">Please place your order first, then contact our support team with your <strong>order number</strong> to confirm your payment. Your service will be activated once payment is verified.</p>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}

                                <div className="flex gap-3">
                                    <button onClick={() => setStep(2)} className="px-5 py-3.5 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 text-sm transition-colors">
                                        <i className="fas fa-arrow-left mr-2"></i>Back
                                    </button>
                                    <button
                                        onClick={handlePlaceOrder}
                                        disabled={submitting}
                                        className="flex-1 bg-primary hover:bg-primaryDark text-white font-bold py-3.5 rounded-xl text-sm transition-colors disabled:opacity-70 disabled:cursor-wait shadow-lg shadow-primary/20"
                                    >
                                        {submitting
                                            ? <><i className="fas fa-spinner fa-spin mr-2"></i>Processing...</>
                                            : <><i className="fas fa-lock mr-2"></i>Place Order — {convertPrice(`$${totalUsd.toFixed(2)}`)} </>
                                        }
                                    </button>
                                </div>
                                <p className="text-center text-xs text-gray-400">
                                    <i className="fas fa-shield-alt mr-1 text-green-500"></i>
                                    By placing this order you agree to our Terms of Service.
                                </p>
                            </div>
                        )}
                    </div>

                    <div className="space-y-4">
                        <div className="bg-white rounded-2xl border border-gray-200 p-5">
                            <h3 className="font-bold text-gray-700 text-xs uppercase tracking-wider mb-3">Order Summary</h3>
                            <div className="divide-y divide-gray-50">
                                {items.map(item => (
                                    <div key={item.id} className="py-2.5 first:pt-0">
                                        <p className="text-xs font-semibold text-gray-800 break-words leading-snug">{getItemLabel(item)}</p>
                                        <div className="flex justify-end mt-1">
                                            {item.isFree
                                                ? <span className="text-green-600 font-bold text-xs">FREE</span>
                                                : <span className="font-semibold text-gray-700 text-xs">{convertPrice(`$${item.priceUsd.toFixed(2)}`)} <span className="text-gray-400 font-normal">{CYCLE_SUFFIX[item.billingCycle] || '/yr'}</span></span>
                                            }
                                        </div>
                                    </div>
                                ))}
                                {promoData && promoDiscount > 0 && (
                                    <div className="py-2.5 flex justify-between text-xs text-green-700">
                                        <span>Promo ({promoCode.toUpperCase()})</span>
                                        <span className="font-semibold">-{convertPrice(`$${promoDiscount.toFixed(2)}`)}</span>
                                    </div>
                                )}
                            </div>
                            <div className="border-t border-gray-100 mt-2 pt-3 flex justify-between font-bold text-gray-900">
                                <span className="text-sm">Total Due</span>
                                <span className="text-base">{convertPrice(`$${totalUsd.toFixed(2)}`)}</span>
                            </div>
                        </div>

                        <div className="bg-gray-50 rounded-2xl border border-gray-200 p-4 space-y-2">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Why Eccohost?</p>
                            {[
                                { icon: 'fa-headset', text: '24/7 Support' },
                                { icon: 'fa-shield-alt', text: 'Free SSL Certificates' },
                                { icon: 'fa-tachometer-alt', text: '99.9% Uptime SLA' },
                                { icon: 'fa-undo', text: '30-Day Money Back' },
                            ].map(f => (
                                <div key={f.text} className="flex items-center gap-2 text-xs text-gray-600">
                                    <i className={`fas ${f.icon} text-primary w-4 text-center`}></i>
                                    <span>{f.text}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Checkout;

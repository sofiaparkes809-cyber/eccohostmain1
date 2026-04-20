import React, { useState, useEffect } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { auth, db } from '../firebaseConfig';
import { createUserWithEmailAndPassword, fetchSignInMethodsForEmail, onAuthStateChanged, signInWithEmailAndPassword } from 'firebase/auth';
import { logUserIp } from '../utils/ipLogger';
import { ref, set, get, onValue } from 'firebase/database';
import { BankTransfer } from '../types';
import { useContent } from '../context/ContentContext';
import { useCurrency } from '../context/CurrencyContext';
import { useCart } from '../context/CartContext';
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
    'United Kingdom','United States','Uruguay','Uzbekistan','Venezuela','Vietnam','Yemen','Zimbabwe'
];

const BILLING_LABELS: Record<string, string> = {
    monthly: 'Monthly',
    quarterly: 'Quarterly',
    'semi-annually': 'Semi-Annually',
    annually: 'Annually',
    biennially: '2 Years',
    triennially: '3 Years',
};

interface DomainResult {
    tld: string;
    domain: string;
    price: string;
    renewalPrice: string;
    status: 'checking' | 'available' | 'unavailable' | 'error';
}

interface FormData {
    domain: string;
    domainAction: 'register' | 'transfer' | 'use-existing';
    billingCycle: 'monthly' | 'quarterly' | 'semi-annually' | 'annually' | 'biennially' | 'triennially';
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

const checkDomainAvailability = async (domain: string): Promise<'available' | 'unavailable' | 'error'> => {
    try {
        const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${domain}&type=SOA`, {
            headers: { 'Accept': 'application/dns-json' }
        });
        if (!response.ok) {
            const gResponse = await fetch(`https://dns.google/resolve?name=${domain}&type=SOA`);
            if (gResponse.ok) {
                const gData = await gResponse.json();
                if (gData.Status === 0) return 'unavailable';
                if (gData.Status === 3) return 'available';
                if (gData.Status === 2 || gData.Status === 5) return 'unavailable';
            }
            return 'error';
        }
        const data = await response.json();
        if (data.Status === 0) return 'unavailable';
        if (data.Status === 2 || data.Status === 5) return 'unavailable';
        if (data.Status === 3) return 'available';
        return 'error';
    } catch {
        return 'error';
    }
};

const OrderWizard: React.FC = () => {
    const [params] = useSearchParams();
    const { content } = useContent();
    const { convertPrice, currency } = useCurrency();
    const { addItem } = useCart();
    const navigate = useNavigate();

    // Admin-configured currency — uses a ref for the rate so handleSubmit always
    // reads the CURRENT value (immune to React stale-closure issues).
    const ADMIN_FALLBACK_RATES: Record<string, number> = {
        PKR: 278.50, USD: 1, GBP: 0.79, EUR: 0.92, INR: 83.50, CAD: 1.36, AUD: 1.52, AED: 3.67,
    };
    const [adminCurrencyCode, setAdminCurrencyCode] = React.useState<string>('PKR');
    // Ref holds the rate — mutable, always current, no stale-closure problem
    const adminRateRef = React.useRef<number>(278.50);

    React.useEffect(() => {
        get(ref(db, 'adminData/settings/invoiceCurrency')).then(snap => {
            const code = snap.exists() && snap.val() ? String(snap.val()) : 'PKR';
            setAdminCurrencyCode(code);
            const fallback = ADMIN_FALLBACK_RATES[code] ?? 278.50;
            adminRateRef.current = fallback; // set immediately with fallback
            fetch('https://api.exchangerate-api.com/v4/latest/USD')
                .then(r => r.ok ? r.json() : null)
                .then(data => {
                    const liveRate = data?.rates?.[code];
                    adminRateRef.current = (liveRate && liveRate > 0) ? liveRate : fallback;
                })
                .catch(() => { adminRateRef.current = fallback; });
        }).catch(() => {});
    }, []);

    // fmtLocal is display-only — uses state for currency code (sufficient for rendering)
    const fmtLocal = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: adminCurrencyCode, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n));

    const isDomainMode = params.get('mode') === 'domain';
    const isAiMode = params.get('productType') === 'ai';
    const aiAppFromUrl = params.get('app') || 'n8n';
    const aiPlanId = params.get('planId') || '';
    const domainFromUrl = params.get('domain') || '';
    const priceFromUrl = parseFloat(params.get('price') || '0');
    const tldFromUrl = params.get('tld') || '';
    const actionFromUrl = params.get('action') || '';

    const planName = params.get('plan') || 'Hosting Plan';
    const monthlyStr = params.get('monthly') || '0';
    const yearlyStr = params.get('yearly') || '0';
    const planType = params.get('type') || 'shared';
    const productId = params.get('productId') || '';
    const billingParam = params.get('billing') || 'monthly';

    const monthlyPrice = parseFloat(monthlyStr);
    const yearlyPrice = parseFloat(yearlyStr);
    const biennialPrice = parseFloat(params.get('biennial') || '0') || yearlyPrice * 2;
    const triennialPrice = parseFloat(params.get('triennial') || '0') || yearlyPrice * 3;
    const renewalMonthlyStr = params.get('renewalMonthly') || monthlyStr;
    const renewalYearlyStr = params.get('renewalYearly') || yearlyStr;
    const renewalMonthlyPrice = parseFloat(renewalMonthlyStr) || monthlyPrice;
    const renewalYearlyPrice = parseFloat(renewalYearlyStr) || yearlyPrice;

    const tldData: any[] = (content.domains && content.domains.tlds)
        ? content.domains.tlds
        : (content.home?.hero?.tlds || []);

    const [step, setStep] = useState(isAiMode ? 3 : 1);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [orderResult, setOrderResult] = useState<{
        orderNumber: string;
        invoiceNumber: string;
        clientName: string;
        email: string;
        dueDate: string;
        items: { description: string; amount: number }[];
        total: number;
        emailSent?: boolean;
    } | null>(null);

    const [domainInput, setDomainInput] = useState('');
    const [domainSearchError, setDomainSearchError] = useState('');
    const [domainResults, setDomainResults] = useState<DomainResult[]>([]);
    const [domainChecking, setDomainChecking] = useState(false);
    const [selectedDomainPrice, setSelectedDomainPrice] = useState<number>(isDomainMode ? priceFromUrl : 0);
    const [selectedDomainRenewalPrice, setSelectedDomainRenewalPrice] = useState<number>(isDomainMode ? priceFromUrl : 0);
    const [selectedDomainTld, setSelectedDomainTld] = useState<string>(isDomainMode ? tldFromUrl : '');

    const [promoCode, setPromoCode] = useState('');
    const [promoData, setPromoData] = useState<{ type: 'percent' | 'fixed'; value: number; description?: string } | null>(null);
    const [promoError, setPromoError] = useState('');
    const [promoLoading, setPromoLoading] = useState(false);
    const [bankConfig, setBankConfig] = useState<BankTransfer | null>(null);
    const [eppCode, setEppCode] = useState('');
    const [loggedInUser, setLoggedInUser] = useState<{ uid: string; email: string; clientId: string; name: string } | null>(null);
    const [authChecked, setAuthChecked] = useState(false);
    const [accountMode, setAccountMode] = useState<'create' | 'login'>('create');

    useEffect(() => {
        if (!authChecked || !loggedInUser) return;
        const accountStep = isDomainMode ? 2 : 3;
        if (step === accountStep) {
            setStep(accountStep + 1);
        }
    }, [authChecked, loggedInUser]);

    const [loginEmail, setLoginEmail] = useState('');
    const [loginPassword, setLoginPassword] = useState('');
    const [loginError, setLoginError] = useState('');
    const [loginLoading, setLoginLoading] = useState(false);

    useEffect(() => {
        fetch('/api/bank-config').then(r => r.json()).then(data => {
            if (data && data.bankName) setBankConfig(data);
        }).catch(() => {});
    }, []);

    // Fetch product specs to know if the plan includes a free domain and what WP package it maps to
    const [productHasFreeDomain, setProductHasFreeDomain] = useState(false);
    const [productWpPackageId, setProductWpPackageId] = useState('');
    useEffect(() => {
        if (!productId) return;
        get(ref(db, `adminData/products/${productId}`)).then(snap => {
            const prod = snap.val();
            setProductHasFreeDomain(!!(prod?.specs?.freeDomainAnnual));
            setProductWpPackageId(prod?.wpPackageId || '');
        }).catch(() => {});
    }, [productId]);

    useEffect(() => {
        if (isDomainMode && selectedDomainTld && tldData.length > 0) {
            const match = tldData.find((t: any) => t.extension === selectedDomainTld);
            if (match?.renewalPrice) {
                const rp = parseFloat((match.renewalPrice as string).replace(/[^0-9.]/g, '')) || 0;
                if (rp > 0) setSelectedDomainRenewalPrice(rp);
            }
        }
    }, [isDomainMode, selectedDomainTld, tldData.length]);

    useEffect(() => {
        const unsub = onAuthStateChanged(auth, async (user) => {
            if (user) {
                const clientId = `client_${user.uid}`;
                try {
                    const [clientSnap, bankSnap] = await Promise.all([
                        get(ref(db, `adminData/clients/${clientId}`)),
                        get(ref(db, 'adminData/whmConfig/bankTransfer')),
                    ]);
                    if (clientSnap.exists()) {
                        const client = clientSnap.val();
                        const nameParts = (client.name || '').split(' ');
                        setLoggedInUser({ uid: user.uid, email: user.email || '', clientId, name: client.name || '' });
                        setForm(prev => ({
                            ...prev,
                            firstName: nameParts[0] || '',
                            lastName: nameParts.slice(1).join(' ') || '',
                            email: client.email || user.email || '',
                            phone: client.phone || '',
                            company: client.company || '',
                            address: client.address || '',
                            city: client.city || '',
                            country: client.country || 'United States',
                            postalCode: client.postalCode || '',
                        }));
                    } else {
                        // No record at client_${uid} — try to find existing client by email
                        const allClientsSnap = await get(ref(db, 'adminData/clients'));
                        let resolvedClientId = clientId;
                        if (allClientsSnap.exists() && user.email) {
                            const allClients: Record<string, any> = allClientsSnap.val();
                            const emailLower = user.email.toLowerCase();
                            const match = Object.values(allClients).find(
                                (c: any) => c.email && c.email.toLowerCase() === emailLower
                            );
                            if (match) {
                                resolvedClientId = match.id;
                                const nameParts = (match.name || '').split(' ');
                                setLoggedInUser({ uid: user.uid, email: user.email || '', clientId: resolvedClientId, name: match.name || '' });
                                setForm(prev => ({
                                    ...prev,
                                    firstName: nameParts[0] || '',
                                    lastName: nameParts.slice(1).join(' ') || '',
                                    email: match.email || user.email || '',
                                    phone: match.phone || '',
                                    company: match.company || '',
                                    address: match.address || '',
                                    city: match.city || '',
                                    country: match.country || 'United States',
                                    postalCode: match.postalCode || '',
                                }));
                            } else {
                                setLoggedInUser({ uid: user.uid, email: user.email || '', clientId: resolvedClientId, name: user.displayName || user.email || '' });
                                setForm(prev => ({ ...prev, email: user.email || '' }));
                            }
                        } else {
                            setLoggedInUser({ uid: user.uid, email: user.email || '', clientId: resolvedClientId, name: user.displayName || user.email || '' });
                            setForm(prev => ({ ...prev, email: user.email || '' }));
                        }
                    }
                    if (bankSnap.exists()) {
                        const bankData = bankSnap.val();
                        if (bankData && bankData.bankName) setBankConfig(bankData);
                    }
                } catch {}
            } else {
                setLoggedInUser(null);
            }
            setAuthChecked(true);
        });
        return () => unsub();
    }, []);

    const handleOrderLogin = async () => {
        setLoginError('');
        setLoginLoading(true);
        try {
            const cred = await signInWithEmailAndPassword(auth, loginEmail, loginPassword);
            const uid = cred.user.uid;
            const clientId = `client_${uid}`;
            const clientSnap = await get(ref(db, `adminData/clients/${clientId}`));
            if (clientSnap.exists()) {
                const client = clientSnap.val();
                const nameParts = (client.name || '').split(' ');
                setLoggedInUser({ uid, email: cred.user.email || '', clientId, name: client.name || '' });
                setForm(prev => ({
                    ...prev,
                    firstName: nameParts[0] || '',
                    lastName: nameParts.slice(1).join(' ') || '',
                    email: client.email || cred.user.email || '',
                    phone: client.phone || '',
                    company: client.company || '',
                    address: client.address || '',
                    city: client.city || '',
                    country: client.country || 'United States',
                    postalCode: client.postalCode || '',
                }));
            } else {
                // Try finding existing client by email
                let resolvedClientId = clientId;
                const allClientsSnap = await get(ref(db, 'adminData/clients'));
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
                            country: match.country || 'United States',
                            postalCode: match.postalCode || '',
                        }));
                    } else {
                        setLoggedInUser({ uid, email: cred.user.email || '', clientId: resolvedClientId, name: cred.user.email || '' });
                    }
                } else {
                    setLoggedInUser({ uid, email: cred.user.email || '', clientId, name: cred.user.email || '' });
                }
            }
            logUserIp(uid);
            setStep(isDomainMode ? 3 : 4);
        } catch (err: any) {
            const msgs: Record<string, string> = {
                'auth/user-not-found': 'No account found with this email.',
                'auth/wrong-password': 'Incorrect password.',
                'auth/invalid-credential': 'Invalid email or password.',
                'auth/too-many-requests': 'Too many attempts. Please wait and try again.',
            };
            setLoginError(msgs[err.code] || 'Login failed. Please try again.');
        } finally {
            setLoginLoading(false);
        }
    };

    const applyPromoCode = async () => {
        const code = promoCode.trim().toUpperCase();
        if (!code) return;
        setPromoLoading(true);
        setPromoError('');
        setPromoData(null);
        try {
            const res = await fetch(`/api/promo/validate?code=${encodeURIComponent(code)}`);
            const data = await res.json();
            if (!data.valid) { setPromoError(data.error || 'Invalid promo code.'); return; }
            setPromoData({ type: data.type, value: data.value, description: data.description });
        } catch {
            setPromoError('Could not validate code. Please try again.');
        } finally {
            setPromoLoading(false);
        }
    };

    const [form, setForm] = useState<FormData>({
        domain: isDomainMode ? domainFromUrl : '',
        domainAction: (actionFromUrl === 'transfer' ? 'transfer' : 'register') as FormData['domainAction'],
        billingCycle: isDomainMode ? 'annually' : (billingParam === 'yearly' || billingParam === 'annually' ? 'annually' : billingParam === 'biennially' ? 'biennially' : billingParam === 'triennially' ? 'triennially' : billingParam === 'quarterly' ? 'quarterly' : billingParam === 'semi-annually' ? 'semi-annually' : 'monthly'),
        firstName: '',
        lastName: '',
        email: '',
        password: '',
        confirmPassword: '',
        dialCode: '+92',
        phone: '',
        company: '',
        address: '',
        city: '',
        country: 'United States',
        postalCode: '',
        notes: '',
    });
    const [preRegToken, setPreRegToken] = useState('');

    // Auto-lookup transfer price when user enters a domain for transfer
    useEffect(() => {
        if (form.domainAction === 'transfer' && form.domain && tldData.length > 0) {
            const domainLower = form.domain.toLowerCase().trim();
            const matchTld = tldData
                .filter((t: any) => domainLower.endsWith(t.extension))
                .sort((a: any, b: any) => b.extension.length - a.extension.length)[0];
            if (matchTld) {
                const transferP = parseFloat(((matchTld.transferPrice || matchTld.price || '0') as string).replace(/[^0-9.]/g, '')) || 0;
                const renewalP = parseFloat(((matchTld.renewalPrice || matchTld.price || '0') as string).replace(/[^0-9.]/g, '')) || 0;
                setSelectedDomainPrice(transferP);
                setSelectedDomainRenewalPrice(renewalP);
                setSelectedDomainTld(matchTld.extension);
            } else {
                setSelectedDomainPrice(0);
                setSelectedDomainRenewalPrice(0);
                setSelectedDomainTld('');
            }
        }
    }, [form.domainAction, form.domain, tldData.length]);

    const getCyclePrice = (cycle: typeof form.billingCycle): number => {
        if (cycle === 'monthly')       return monthlyPrice;
        if (cycle === 'quarterly')     return parseFloat((monthlyPrice * 3).toFixed(2));
        if (cycle === 'semi-annually') return parseFloat((monthlyPrice * 6).toFixed(2));
        if (cycle === 'biennially')    return biennialPrice;
        if (cycle === 'triennially')   return triennialPrice;
        return yearlyPrice;
    };
    const getRenewalCyclePrice = (cycle: typeof form.billingCycle): number => {
        if (cycle === 'monthly')       return renewalMonthlyPrice;
        if (cycle === 'quarterly')     return parseFloat((renewalMonthlyPrice * 3).toFixed(2));
        if (cycle === 'semi-annually') return parseFloat((renewalMonthlyPrice * 6).toFixed(2));
        if (cycle === 'biennially')    return biennialPrice;
        if (cycle === 'triennially')   return triennialPrice;
        return renewalYearlyPrice;
    };
    const CYCLE_SUFFIX: Record<typeof form.billingCycle, string> = {
        monthly: '/mo', quarterly: '/qtr', 'semi-annually': '/6mo', annually: '/yr', biennially: '/2yr', triennially: '/3yr',
    };
    const hostingPrice = getCyclePrice(form.billingCycle);

    const isYearlyBilling = form.billingCycle === 'annually';
    const selectedTldConfig = tldData.find((t: any) => t.extension === selectedDomainTld);
    const selectedTldFreeWithYearly = !!(selectedTldConfig?.freeWithYearly);
    const freeTlds = tldData.filter((t: any) => t.freeWithYearly).map((t: any) => t.extension);
    const domainIsFree = !isDomainMode && form.domainAction === 'register' && isYearlyBilling && selectedDomainPrice > 0 && (selectedTldFreeWithYearly || productHasFreeDomain);
    const domainFee = (form.domainAction === 'register' || form.domainAction === 'transfer') && form.domain && selectedDomainPrice > 0 && !domainIsFree
        ? selectedDomainPrice : 0;

    // Monthly: price = hosting per month (domain shown separately as per year)
    // Yearly: price = hosting + domain (both same billing period)
    const price = isYearlyBilling ? hostingPrice + domainFee : hostingPrice;

    // Invoice total = what is actually charged on first payment
    // Monthly: first month hosting + full year domain (both upfront)
    // Yearly: hosting year + domain year (or free)
    const invoiceTotal = price + (!isYearlyBilling && domainFee > 0 ? domainFee : 0);

    const baseTotal = isDomainMode ? selectedDomainPrice : invoiceTotal;
    const promoDiscount = promoData
        ? promoData.type === 'percent'
            ? Math.min(baseTotal, baseTotal * promoData.value / 100)
            : Math.min(baseTotal, promoData.value)
        : 0;
    const finalTotal = Math.max(0, baseTotal - promoDiscount);

    const renewalHostingPrice = getRenewalCyclePrice(form.billingCycle);
    const renewalDomainPrice  = form.domain && selectedDomainRenewalPrice > 0 ? selectedDomainRenewalPrice : 0;
    const renewalTotal        = renewalHostingPrice + renewalDomainPrice;

    const set$ = (key: keyof FormData, val: string) => setForm(prev => ({ ...prev, [key]: val }));

    const handleDomainSearch = async () => {
        setDomainSearchError('');
        setDomainResults([]);
        if (!domainInput.trim()) return;

        let cleanName = domainInput.replace(/\s+/g, '').toLowerCase().trim();
        cleanName = cleanName.replace(/^(https?:\/\/)?(www\.)?/, '');

        const validCharsRegex = /^[a-z0-9.-]+$/;
        if (!validCharsRegex.test(cleanName)) {
            setDomainSearchError('Domain names can only contain letters (a-z), numbers (0-9), and hyphens (-).');
            return;
        }
        if (cleanName.startsWith('-') || cleanName.endsWith('-')) {
            setDomainSearchError('Domain names cannot start or end with a hyphen.');
            return;
        }
        if (cleanName.includes('..') || cleanName.startsWith('.')) {
            setDomainSearchError('Invalid domain format.');
            return;
        }

        setDomainInput(cleanName);
        setDomainChecking(true);

        const dotIndex = cleanName.lastIndexOf('.');
        const hasExtension = dotIndex !== -1 && dotIndex < cleanName.length - 1;
        let sld = cleanName;
        let userExtension = '';

        if (hasExtension) {
            sld = cleanName.substring(0, dotIndex);
            userExtension = cleanName.substring(dotIndex);
        }

        if (!sld) {
            setDomainSearchError('Please enter a valid domain name.');
            setDomainChecking(false);
            return;
        }

        const resultsArr: DomainResult[] = [];

        if (hasExtension) {
            const adminTld = tldData.find((t: any) => t.extension === userExtension);
            resultsArr.push({
                tld: userExtension,
                domain: cleanName,
                price: adminTld ? adminTld.price : '',
                renewalPrice: adminTld ? (adminTld.renewalPrice || adminTld.price || '') : '',
                status: 'checking'
            });
        }

        tldData.forEach((tld: any) => {
            if (tld.extension !== userExtension) {
                resultsArr.push({
                    tld: tld.extension,
                    domain: sld + tld.extension,
                    price: tld.price,
                    renewalPrice: tld.renewalPrice || tld.price,
                    status: 'checking'
                });
            }
        });

        setDomainResults(resultsArr);

        const promises = resultsArr.map(async (item, index) => {
            await new Promise(r => setTimeout(r, index * 200));
            const status = await checkDomainAvailability(item.domain);
            setDomainResults(prev => prev.map(r => r.domain === item.domain ? { ...r, status } : r));
        });

        await Promise.all(promises);
        setDomainChecking(false);
    };

    const selectDomain = (domain: string, price: string, tld: string, renewalPriceStr?: string) => {
        set$('domain', domain);
        set$('domainAction', 'register');
        const priceNum = parseFloat((price || '0').replace(/[^0-9.]/g, '')) || 0;
        const renewalNum = parseFloat((renewalPriceStr || price || '0').replace(/[^0-9.]/g, '')) || priceNum;
        setSelectedDomainPrice(priceNum);
        setSelectedDomainRenewalPrice(renewalNum);
        setSelectedDomainTld(tld);
    };

    const clearDomain = () => {
        set$('domain', '');
        setSelectedDomainPrice(0);
        setSelectedDomainRenewalPrice(0);
        setSelectedDomainTld('');
    };

    const handleDomainSubmit = async () => {
        setSubmitting(true);
        setError('');
        try {
            // Use geo-IP rate (currency.rate) — same value driving convertPrice() on the review page.
            // Falls back to adminRateRef if geo-IP is at default, then hard-coded PKR fallback.
            const _rate = currency.rate > 1 ? currency.rate : (adminRateRef.current > 1 ? adminRateRef.current : 278.50);
            const _code = (currency.rate > 1 ? currency.code : adminCurrencyCode) || 'PKR';
            const convertToLocal = (n: number) => Math.round(n * _rate * 100) / 100;
            console.log('[OrderWizard] submit — rate:', _rate, 'code:', _code);

            let uid: string;
            let clientId: string;
            const recipientName = `${form.firstName} ${form.lastName}`.trim() || loggedInUser?.name || '';
            const recipientEmail = loggedInUser?.email || form.email || '';
            if (loggedInUser) {
                uid = loggedInUser.uid;
                clientId = loggedInUser.clientId;
            } else {
                const cred = await createUserWithEmailAndPassword(auth, form.email, form.password);
                uid = cred.user.uid;
                clientId = `client_${uid}`;
                const idToken = await cred.user.getIdToken();
                const fullPhone = form.phone.trim() ? `${form.dialCode}${form.phone.trim()}` : '';
                // Use complete-registration endpoint — handles client record creation,
                // welcome email, and marks email as verified via preRegToken
                await fetch('/api/client/complete-registration', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        idToken,
                        firstName: form.firstName.trim(),
                        lastName: form.lastName.trim(),
                        name: recipientName,
                        phone: fullPhone,
                        company: form.company.trim(),
                        address: form.address.trim(),
                        city: form.city.trim(),
                        postalCode: form.postalCode.trim(),
                        country: form.country.trim(),
                        preRegToken,
                        notes: form.notes,
                    }),
                }).catch(e => console.error('[Registration] complete-registration failed:', e));

                // Reload user immediately so emailVerified:true is reflected client-side,
                // preventing any verification banner or "just verified" flash on the dashboard.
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

            const domainActionLabel = form.domainAction === 'transfer' ? 'Transfer' : 'Registration';
            const domainInvoiceItems: any[] = [{ description: `Domain ${domainActionLabel}: ${form.domain} (1 Year)`, amount: convertToLocal(selectedDomainPrice) }];
            if (promoData && promoDiscount > 0) {
                domainInvoiceItems.push({ description: `Promo Discount (${promoCode.toUpperCase()})`, amount: -convertToLocal(promoDiscount) });
            }

            await set(ref(db, `adminData/invoices/${invoiceId}`), {
                id: invoiceId,
                invoiceNumber,
                clientId,
                clientName: `${form.firstName} ${form.lastName}`,
                clientAddress: form.address || '',
                clientCity: form.city || '',
                clientCountry: form.country || '',
                clientPostalCode: form.postalCode || '',
                total: convertToLocal(finalTotal),
                status: 'unpaid',
                dueDate: dueDate.toISOString().split('T')[0],
                paidDate: '',
                notes: `Domain ${domainActionLabel}: ${form.domain}${promoData ? ` | Promo: ${promoCode.toUpperCase()} (-${convertPrice('$' + promoDiscount.toFixed(2))})` : ''}`,
                items: domainInvoiceItems,
                createdAt: Date.now(),
            });

            await set(ref(db, `adminData/orders/${orderId}`), {
                id: orderId,
                orderNumber,
                planName: `Domain: ${form.domain}`,
                planType: 'domain',
                price: convertToLocal(finalTotal),
                billingCycle: 'annually',
                domain: form.domain,
                domainAction: form.domainAction,
                ...(form.domainAction === 'transfer' ? { eppCode } : {}),
                ...(promoData ? { promoCode: promoCode.toUpperCase(), promoDiscount } : {}),
                clientId,
                firstName: form.firstName,
                lastName: form.lastName,
                email: form.email,
                phone: form.phone,
                company: form.company,
                address: form.address,
                city: form.city,
                country: form.country,
                postalCode: form.postalCode,
                notes: form.notes,
                status: 'pending',
                invoiceId,
                createdAt: Date.now(),
            });

            const today = new Date();
            const expiry = new Date(today);
            expiry.setFullYear(expiry.getFullYear() + 1);
            const fmt = (d: Date) => d.toISOString().split('T')[0];
            const domainId = `dom_${Date.now()}`;
            if (form.domainAction === 'transfer') {
                await set(ref(db, `adminData/domains/${domainId}`), {
                    id: domainId,
                    domain: form.domain,
                    clientId,
                    clientName: `${form.firstName} ${form.lastName}`,
                    registrar: 'Pending Transfer',
                    registrationDate: '',
                    expiryDate: '',
                    nameservers: '',
                    ns1: '', ns2: '', ns3: '', ns4: '',
                    status: 'pending-transfer',
                    autoRenew: false,
                    locked: false,
                    whoisPrivacy: false,
                    eppCode: eppCode || '',
                    dnsRecords: {},
                    orderId,
                    notes: `Transfer requested via order ${orderNumber}`,
                    createdAt: Date.now(),
                });
            } else {
                const newDomainEppCode = Math.random().toString(36).substring(2, 10).toUpperCase() + '-' + Math.random().toString(36).substring(2, 6).toUpperCase();
                await set(ref(db, `adminData/domains/${domainId}`), {
                    id: domainId,
                    domain: form.domain,
                    clientId,
                    clientName: `${form.firstName} ${form.lastName}`,
                    registrar: 'Eccohost',
                    registrationDate: fmt(today),
                    expiryDate: fmt(expiry),
                    nameservers: 'ns1.eccohost.com, ns2.eccohost.com, ns3.eccohost.com, ns4.eccohost.com',
                    ns1: 'ns1.eccohost.com',
                    ns2: 'ns2.eccohost.com',
                    ns3: 'ns3.eccohost.com',
                    ns4: 'ns4.eccohost.com',
                    status: 'pending',
                    autoRenew: true,
                    locked: true,
                    whoisPrivacy: false,
                    eppCode: newDomainEppCode,
                    dnsRecords: {},
                    orderId,
                    notes: `Registered via order ${orderNumber}`,
                    createdAt: Date.now(),
                });
            }

            const emailName = recipientName || loggedInUser?.name || form.firstName || 'Customer';
            const emailAddr = recipientEmail;

            const localDomainTotal = convertToLocal(finalTotal);
            setOrderResult({
                orderNumber,
                invoiceNumber,
                clientName: `${form.firstName} ${form.lastName}`.trim() || loggedInUser?.name || '',
                email: emailAddr,
                dueDate: dueDate.toISOString().split('T')[0],
                items: domainInvoiceItems,
                total: localDomainTotal,
            });

            const domainEmailPayload = {
                name: emailName,
                email: emailAddr,
                orderNumber,
                planName: form.domain || '',
                planType: 'domain',
                domain: form.domain || '',
                total: localDomainTotal,
                invoiceNumber,
                dueDate: dueDate.toISOString().split('T')[0],
                items: domainInvoiceItems,
            };
            if (emailAddr) {
                Promise.all([
                    fetch('/api/email/order-confirmation', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(domainEmailPayload),
                    }).then(r => r.json()).catch(() => ({ success: false })),
                    fetch('/api/email/invoice', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ ...domainEmailPayload, paymentMethods: bankConfig ? [bankConfig.bankName] : [] }),
                    }).then(r => r.json()).catch(() => ({ success: false })),
                ]).then(([orderRes, invoiceRes]) => {
                    setOrderResult(prev => prev ? { ...prev, emailSent: !!(orderRes?.success && invoiceRes?.success) } : prev);
                });
            }

            setStep(5);
        } catch (err: any) {
            const msgs: Record<string, string> = {
                'auth/email-already-in-use': 'An account with this email already exists. Please log in from the Client Area.',
                'auth/weak-password': 'Password must be at least 6 characters.',
                'auth/invalid-email': 'Please enter a valid email address.',
            };
            setError(msgs[err.code] || err.message || 'Something went wrong. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const nextStep = async () => {
        setError('');
        if (step === 1) {
            if (!form.domain.trim()) { setError('Please enter or select a domain name.'); return; }
            if (loggedInUser && isDomainMode) { setStep(3); return; }
        }
        if (step === 2 && loggedInUser && !isDomainMode) { setStep(4); return; }
        const accountStep = isDomainMode ? 2 : 3;
        if (step === accountStep && !loggedInUser) {
            if (!form.firstName.trim() || !form.lastName.trim()) { setError('First and last name are required.'); return; }
            if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) { setError('Please enter a valid email address.'); return; }
            if (!preRegToken) { setError('Please verify your email address. Click "Send Code" and enter the 6-digit code we email you.'); return; }
            if (form.password.length < 8) { setError('Password must be at least 8 characters.'); return; }
            if (form.password !== form.confirmPassword) { setError('Passwords do not match.'); return; }
            if (!form.address.trim() || !form.city.trim() || !form.postalCode.trim()) { setError('Address, city, and postal code are required.'); return; }
            try {
                const methods = await fetchSignInMethodsForEmail(auth, form.email);
                if (methods.length > 0) {
                    setError('An account with this email already exists. Please sign in from the Client Area.');
                    return;
                }
            } catch {
                // If the check fails, proceed — the actual create call will surface the error
            }
        }
        setStep(s => s + 1);
    };

    const handleAddToCart = () => {
        setError('');
        if (isDomainMode) {
            if (!form.domain.trim()) { setError('Please enter or select a domain.'); return; }
            addItem({
                type: form.domainAction === 'transfer' ? 'domain-transfer' : 'domain',
                name: form.domainAction === 'transfer' ? `Transfer: ${form.domain}` : `Domain: ${form.domain}`,
                billingCycle: 'annually',
                priceUsd: selectedDomainPrice,
                renewalPriceUsd: selectedDomainRenewalPrice,
                domain: form.domain,
                eppCode: eppCode || '',
                tld: selectedDomainTld,
                domainAction: form.domainAction,
                isFree: false,
            });
        } else {
            const cartItems: Parameters<typeof addItem>[0][] = [];
            cartItems.push({
                type: 'hosting',
                name: planName,
                planType: planType,
                productId: productId || '',
                billingCycle: form.billingCycle,
                priceUsd: hostingPrice,
                renewalPriceUsd: renewalHostingPrice,
                domain: form.domain || '',
                eppCode: form.domainAction === 'transfer' ? eppCode : '',
                tld: selectedDomainTld || '',
                domainAction: form.domain ? form.domainAction : 'use-existing',
                isFree: false,
                freeDomainAnnual: !!productHasFreeDomain,
            });
            if (form.domain && form.domainAction === 'register' && selectedDomainPrice > 0) {
                cartItems.push({
                    type: 'domain',
                    name: `Domain: ${form.domain}`,
                    billingCycle: 'annually',
                    priceUsd: domainIsFree ? 0 : selectedDomainPrice,
                    renewalPriceUsd: selectedDomainRenewalPrice,
                    domain: form.domain,
                    tld: selectedDomainTld,
                    domainAction: 'register',
                    isFree: domainIsFree,
                });
            } else if (form.domain && form.domainAction === 'transfer' && selectedDomainPrice > 0) {
                cartItems.push({
                    type: 'domain-transfer',
                    name: `Transfer: ${form.domain}`,
                    billingCycle: 'annually',
                    priceUsd: selectedDomainPrice,
                    renewalPriceUsd: selectedDomainRenewalPrice,
                    domain: form.domain,
                    eppCode: eppCode || '',
                    tld: selectedDomainTld,
                    domainAction: 'transfer',
                    isFree: false,
                });
            }
            cartItems.forEach(item => addItem(item));
        }
        navigate('/checkout');
    };

    const handleSubmit = async () => {
        setSubmitting(true);
        setError('');
        try {
            // Use geo-IP rate (currency.rate) — same value driving convertPrice() on the review page.
            // Falls back to adminRateRef if geo-IP is at default, then hard-coded PKR fallback.
            const _rate = currency.rate > 1 ? currency.rate : (adminRateRef.current > 1 ? adminRateRef.current : 278.50);
            const _code = (currency.rate > 1 ? currency.code : adminCurrencyCode) || 'PKR';
            const convertToLocal = (n: number) => Math.round(n * _rate * 100) / 100;
            console.log('[OrderWizard] submit — rate:', _rate, 'code:', _code);

            let uid: string;
            let clientId: string;
            const recipientName = `${form.firstName} ${form.lastName}`.trim() || loggedInUser?.name || '';
            const recipientEmail = loggedInUser?.email || form.email || '';
            if (loggedInUser) {
                uid = loggedInUser.uid;
                clientId = loggedInUser.clientId;
            } else {
                const cred = await createUserWithEmailAndPassword(auth, form.email, form.password);
                uid = cred.user.uid;
                clientId = `client_${uid}`;
                const idToken = await cred.user.getIdToken();
                const fullPhone = form.phone.trim() ? `${form.dialCode}${form.phone.trim()}` : '';
                // Use complete-registration endpoint — handles client record creation,
                // welcome email, and marks email as verified via preRegToken
                await fetch('/api/client/complete-registration', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        idToken,
                        firstName: form.firstName.trim(),
                        lastName: form.lastName.trim(),
                        name: recipientName,
                        phone: fullPhone,
                        company: form.company.trim(),
                        address: form.address.trim(),
                        city: form.city.trim(),
                        postalCode: form.postalCode.trim(),
                        country: form.country.trim(),
                        preRegToken,
                        notes: form.notes,
                    }),
                }).catch(e => console.error('[Registration] complete-registration failed:', e));

                // Reload user immediately so emailVerified:true is reflected client-side,
                // preventing any verification banner or "just verified" flash on the dashboard.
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

            const invoiceItems: { description: string; amount: number }[] = [
                { description: `${planName} — ${BILLING_LABELS[form.billingCycle]} plan`, amount: convertToLocal(hostingPrice) },
            ];
            if (form.domainAction === 'register' && form.domain && selectedDomainPrice > 0) {
                if (domainIsFree) {
                    invoiceItems.push({ description: `Domain Registration (${form.domain}) — FREE with annual plan`, amount: 0 });
                } else {
                    invoiceItems.push({ description: `Domain Registration (${form.domain})`, amount: convertToLocal(domainFee) });
                }
            } else if (form.domainAction === 'transfer' && form.domain && domainFee > 0) {
                invoiceItems.push({ description: `Domain Transfer (${form.domain}) — 1 Year`, amount: convertToLocal(domainFee) });
            }
            if (promoData && promoDiscount > 0) {
                invoiceItems.push({ description: `Promo Discount (${promoCode.toUpperCase()})`, amount: -convertToLocal(promoDiscount) });
            }

            await set(ref(db, `adminData/invoices/${invoiceId}`), {
                id: invoiceId,
                invoiceNumber,
                clientId,
                clientName: `${form.firstName} ${form.lastName}`,
                clientAddress: form.address || '',
                clientCity: form.city || '',
                clientCountry: form.country || '',
                clientPostalCode: form.postalCode || '',
                total: convertToLocal(finalTotal),
                status: 'unpaid',
                dueDate: dueDateStr,
                paidDate: '',
                notes: `Order ${orderNumber} — ${planName} (${BILLING_LABELS[form.billingCycle]})${promoData ? ` | Promo: ${promoCode.toUpperCase()} (-${convertPrice('$' + promoDiscount.toFixed(2))})` : ''}`,
                items: invoiceItems,
                createdAt: Date.now(),
            });

            await set(ref(db, `adminData/orders/${orderId}`), {
                id: orderId,
                orderNumber,
                planName,
                planType,
                productId: productId || '',
                ...(planType === 'wordpress' ? { wpPackageId: productId || productWpPackageId || '' } : {}),
                price: convertToLocal(finalTotal),
                hostingPrice: convertToLocal(hostingPrice),
                domainPrice: convertToLocal(domainFee),
                billingCycle: form.billingCycle,
                domain: form.domain,
                domainAction: form.domainAction,
                ...(promoData ? { promoCode: promoCode.toUpperCase(), promoDiscount } : {}),
                clientId,
                firstName: form.firstName,
                lastName: form.lastName,
                email: form.email,
                phone: form.phone,
                company: form.company,
                address: form.address,
                city: form.city,
                country: form.country,
                postalCode: form.postalCode,
                notes: form.notes,
                status: 'pending',
                invoiceId,
                createdAt: Date.now(),
            });

            if (form.domainAction === 'register' && form.domain) {
                const today = new Date();
                const expiry = new Date(today);
                expiry.setFullYear(expiry.getFullYear() + 1);
                const formatDate = (d: Date) => d.toISOString().split('T')[0];
                const generatedEppCode = Math.random().toString(36).substring(2, 10).toUpperCase() + '-' + Math.random().toString(36).substring(2, 6).toUpperCase();
                const domainId = `dom_${Date.now()}`;
                await set(ref(db, `adminData/domains/${domainId}`), {
                    id: domainId,
                    domain: form.domain,
                    clientId,
                    clientName: `${form.firstName} ${form.lastName}`,
                    registrar: 'Eccohost',
                    registrationDate: formatDate(today),
                    expiryDate: formatDate(expiry),
                    nameservers: 'ns1.eccohost.com, ns2.eccohost.com, ns3.eccohost.com, ns4.eccohost.com',
                    ns1: 'ns1.eccohost.com',
                    ns2: 'ns2.eccohost.com',
                    ns3: 'ns3.eccohost.com',
                    ns4: 'ns4.eccohost.com',
                    status: 'pending',
                    autoRenew: true,
                    locked: true,
                    whoisPrivacy: false,
                    eppCode: generatedEppCode,
                    dnsRecords: {},
                    orderId,
                    notes: `Registered via order ${orderNumber}`,
                    createdAt: Date.now(),
                });
            } else if (form.domainAction === 'transfer' && form.domain) {
                const formatDate = (d: Date) => d.toISOString().split('T')[0];
                const domainId = `dom_${Date.now()}`;
                await set(ref(db, `adminData/domains/${domainId}`), {
                    id: domainId,
                    domain: form.domain,
                    clientId,
                    clientName: `${form.firstName} ${form.lastName}`,
                    registrar: 'Pending Transfer',
                    registrationDate: '',
                    expiryDate: '',
                    nameservers: '',
                    status: 'pending-transfer',
                    autoRenew: false,
                    locked: false,
                    whoisPrivacy: false,
                    eppCode: eppCode || '',
                    dnsRecords: {},
                    orderId,
                    notes: `Transfer requested via order ${orderNumber}`,
                    createdAt: Date.now(),
                });
            }

            const serviceId = `svc_${Date.now() + 2}`;
            const svcStart = new Date();
            const svcExpiry = new Date(svcStart);
            if (form.billingCycle === 'monthly') svcExpiry.setMonth(svcExpiry.getMonth() + 1);
            else if (form.billingCycle === 'quarterly') svcExpiry.setMonth(svcExpiry.getMonth() + 3);
            else if (form.billingCycle === 'semi-annually') svcExpiry.setMonth(svcExpiry.getMonth() + 6);
            else svcExpiry.setFullYear(svcExpiry.getFullYear() + 1);
            await set(ref(db, `adminData/services/${serviceId}`), {
                id: serviceId,
                clientId,
                clientName: `${form.firstName} ${form.lastName}`,
                planName,
                planType,
                domain: form.domain,
                price: convertToLocal(hostingPrice),
                billingCycle: form.billingCycle,
                status: 'pending',
                startDate: svcStart.toISOString().split('T')[0],
                expiryDate: svcExpiry.toISOString().split('T')[0],
                productId: productId || '',
                ...(isAiMode ? { serviceType: 'ai', app: aiAppFromUrl, planId: aiPlanId } : {}),
                ...(planType === 'wordpress' ? { type: 'wp-hosting', packageId: productId, wpPackageId: productId || productWpPackageId || '' } : {}),
                ...(productHasFreeDomain && form.billingCycle === 'annually' ? { freeDomainEligible: true } : {}),
                notes: `Order ${orderNumber}`,
                createdAt: Date.now() + 2,
            });

            const emailName = recipientName || loggedInUser?.name || form.firstName || 'Customer';
            const emailAddr = recipientEmail;

            const localTotal = convertToLocal(finalTotal);
            setOrderResult({
                orderNumber,
                invoiceNumber,
                clientName: `${form.firstName} ${form.lastName}`.trim() || loggedInUser?.name || '',
                email: emailAddr,
                dueDate: dueDateStr,
                items: invoiceItems,
                total: localTotal,
            });

            const emailPayload = {
                name: emailName,
                email: emailAddr,
                orderNumber,
                planName,
                planType: planType || 'shared',
                domain: form.domain || '',
                domainAction: form.domainAction,
                total: localTotal,
                invoiceNumber,
                dueDate: dueDateStr,
                items: invoiceItems,
            };
            if (emailAddr) {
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
                    setOrderResult(prev => prev ? { ...prev, emailSent: !!(orderRes?.success && invoiceRes?.success) } : prev);
                });
            }

            setStep(4);
        } catch (err: any) {
            const msgs: Record<string, string> = {
                'auth/email-already-in-use': 'An account with this email already exists. Please log in from the Client Area.',
                'auth/weak-password': 'Password must be at least 6 characters.',
                'auth/invalid-email': 'Please enter a valid email address.',
            };
            setError(msgs[err.code] || err.message || 'Something went wrong. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const typeLabel: Record<string, string> = {
        shared: 'Shared Hosting', wordpress: 'WordPress Hosting', vps: 'VPS Hosting',
        cloud: 'Cloud Hosting', reseller: 'Reseller Hosting', dedicated: 'Dedicated Server',
        ai: 'AI Apps Hosting', other: 'Hosting',
    };

    const DOMAIN_OPTIONS = [
        { id: 'register' as const, icon: 'fa-globe', title: 'Register a New Domain', desc: 'Search and register a brand new domain name' },
        { id: 'transfer' as const, icon: 'fa-exchange-alt', title: 'Transfer a Domain', desc: 'Transfer your existing domain from another registrar' },
        { id: 'use-existing' as const, icon: 'fa-link', title: 'Use an Existing Domain', desc: "I'll update my DNS to point to your servers" },
    ];

    const InputClass = "w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 bg-gray-50 focus:bg-white transition-all";
    const LabelClass = "block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider";

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col">
            <header className="bg-secondary shadow-lg flex-shrink-0">
                <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
                    <Link to="/" className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
                            <i className="fas fa-server text-white text-sm"></i>
                        </div>
                        <span className="font-bold text-white text-lg">Eccohost</span>
                    </Link>
                    {!orderResult && (
                        <div className="flex items-center gap-1.5">
                            {(loggedInUser
                                ? (isAiMode ? [4] : isDomainMode ? [1, 3] : [1, 2, 4])
                                : (isAiMode ? [3, 4] : isDomainMode ? [1, 2, 3] : [1, 2, 3, 4])
                            ).map((s, idx, arr) => (
                                <React.Fragment key={s}>
                                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${step >= s ? 'bg-primary text-white' : 'bg-white/10 text-white/50'}`}>
                                        {step > s ? <i className="fas fa-check text-[10px]"></i> : idx + 1}
                                    </div>
                                    {idx < arr.length - 1 && <div className={`w-8 h-0.5 ${step > s ? 'bg-primary' : 'bg-white/20'}`} />}
                                </React.Fragment>
                            ))}
                        </div>
                    )}
                    <Link to="/client-area" className="text-white/70 hover:text-white text-sm transition-colors">
                        <i className="fas fa-user mr-1.5"></i>Sign In
                    </Link>
                </div>
            </header>

            <div className="flex-1 max-w-5xl mx-auto w-full px-4 py-8">
                {!orderResult && (
                    <div className="flex flex-col lg:flex-row gap-6">
                        <div className="flex-1 min-w-0">

                            {step === 1 && isDomainMode && (
                                <div className="space-y-5">
                                    <div>
                                        <h2 className="text-2xl font-extrabold text-gray-800">{form.domainAction === 'transfer' ? 'Domain Transfer' : 'Domain Registration'}</h2>
                                        <p className="text-gray-500 text-sm mt-1">{form.domainAction === 'transfer' ? 'Provide your domain name and EPP transfer code to begin the transfer' : 'Confirm your domain and proceed to account setup'}</p>
                                    </div>
                                    {form.domain ? (
                                        <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-4">
                                            <div className="flex items-center gap-4">
                                                <div className={`w-12 h-12 ${form.domainAction === 'transfer' ? 'bg-orange-50' : 'bg-primary/10'} rounded-xl flex items-center justify-center flex-shrink-0`}>
                                                    <i className={`fas ${form.domainAction === 'transfer' ? 'fa-exchange-alt text-orange-500' : 'fa-globe text-primary'} text-xl`}></i>
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-extrabold text-xl text-gray-800 truncate">{form.domain}</p>
                                                    <p className="text-sm text-gray-500">{form.domainAction === 'transfer' ? 'Domain Transfer Request' : '1 Year Registration'}</p>
                                                </div>
                                                <div className="text-right flex-shrink-0">
                                                    {selectedDomainPrice > 0 ? (
                                                        <p className="text-2xl font-extrabold text-gray-800">{convertPrice(`$${selectedDomainPrice.toFixed(2)}`)}<span className="text-sm text-gray-400 font-normal ml-1">/yr</span></p>
                                                    ) : (
                                                        <p className="text-lg font-bold text-gray-600">Price on request</p>
                                                    )}
                                                </div>
                                            </div>
                                            {form.domainAction !== 'transfer' && (
                                                <div className="border-t border-gray-100 pt-3 flex items-center gap-2">
                                                    <i className="fas fa-check-circle text-green-500 text-sm"></i>
                                                    <span className="text-sm text-green-700 font-semibold">Domain available for registration</span>
                                                    <button onClick={clearDomain} className="ml-auto text-xs text-gray-400 hover:text-red-500 transition-colors">
                                                        <i className="fas fa-times mr-1"></i>Change
                                                    </button>
                                                </div>
                                            )}
                                            {form.domainAction === 'transfer' && (
                                                <div className="border-t border-gray-100 pt-4 space-y-3">
                                                    <div>
                                                        <label className={LabelClass}>Domain Name <span className="text-red-500">*</span></label>
                                                        <input value={form.domain} onChange={e => set$('domain', e.target.value.toLowerCase().trim())}
                                                            placeholder="yourdomain.com" className={InputClass} />
                                                        {selectedDomainPrice > 0 && (
                                                            <p className="text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2 mt-2 flex items-center gap-2">
                                                                <i className="fas fa-tag"></i>
                                                                Transfer fee for <strong>{selectedDomainTld}</strong>: <strong>{convertPrice(`$${selectedDomainPrice.toFixed(2)}`)}</strong>/yr
                                                            </p>
                                                        )}
                                                        {form.domain && selectedDomainPrice === 0 && selectedDomainTld === '' && (
                                                            <p className="text-xs text-orange-600 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2 mt-2 flex items-center gap-2">
                                                                <i className="fas fa-exclamation-triangle"></i>
                                                                No transfer price found for this domain extension. Contact us for pricing.
                                                            </p>
                                                        )}
                                                    </div>
                                                    <div>
                                                        <label className={LabelClass}>EPP / Authorization Code <span className="text-red-500">*</span></label>
                                                        <input value={eppCode} onChange={e => setEppCode(e.target.value)}
                                                            placeholder="Enter the EPP code from your current registrar"
                                                            className={InputClass} />
                                                        <p className="text-xs text-gray-400 mt-1"><i className="fas fa-info-circle mr-1"></i>The EPP code (Auth code) is provided by your current domain registrar. Check your registrar's control panel or contact their support.</p>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
                                            <div>
                                                <label className={LabelClass}>Search for a Domain</label>
                                                <div className="flex gap-2">
                                                    <input
                                                        value={domainInput}
                                                        onChange={e => setDomainInput(e.target.value.toLowerCase().replace(/\s/g, ''))}
                                                        onKeyDown={e => e.key === 'Enter' && handleDomainSearch()}
                                                        placeholder="yourdomain.com"
                                                        className={InputClass}
                                                    />
                                                    <button onClick={handleDomainSearch} disabled={domainChecking}
                                                        className="bg-primary hover:bg-primaryDark text-white font-bold px-5 py-3 rounded-xl transition-all whitespace-nowrap disabled:opacity-60">
                                                        {domainChecking ? <i className="fas fa-spinner fa-spin"></i> : <><i className="fas fa-search mr-1.5"></i>Check</>}
                                                    </button>
                                                </div>
                                                {domainSearchError && <p className="text-red-500 text-xs mt-2"><i className="fas fa-exclamation-circle mr-1"></i>{domainSearchError}</p>}
                                            </div>
                                            {domainResults.length > 0 && (
                                                <div className="space-y-2">
                                                    {domainResults.map((res, idx) => (
                                                        <div key={idx} className={`flex items-center justify-between p-3 rounded-xl border transition-all ${res.status === 'available' ? 'border-green-200 bg-green-50' : res.status === 'checking' ? 'border-gray-200 bg-gray-50' : 'border-red-100 bg-red-50/50'}`}>
                                                            <div className="flex items-center gap-3 min-w-0">
                                                                {res.status === 'checking' ? <i className="fas fa-spinner fa-spin text-gray-400 text-sm flex-shrink-0"></i> : res.status === 'available' ? <i className="fas fa-check-circle text-green-500 text-sm flex-shrink-0"></i> : <i className="fas fa-times-circle text-red-400 text-sm flex-shrink-0"></i>}
                                                                <div className="min-w-0">
                                                                    <span className="font-bold text-gray-800 text-sm block truncate">{res.domain}</span>
                                                                    {res.status === 'available' && res.price && <span className="text-xs text-green-600 font-semibold">{convertPrice(res.price)}/yr</span>}
                                                                    {res.status === 'unavailable' && <span className="text-xs text-red-500">Already registered</span>}
                                                                    {res.status === 'checking' && <span className="text-xs text-gray-400">Checking...</span>}
                                                                </div>
                                                            </div>
                                                            <div className="flex-shrink-0 ml-3">
                                                                {res.status === 'available' && (
                                                                    <button onClick={() => selectDomain(res.domain, res.price, res.tld, res.renewalPrice)}
                                                                        className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all ${form.domain === res.domain ? 'bg-primary text-white' : 'bg-white border border-green-400 text-green-700 hover:bg-green-50'}`}>
                                                                        {form.domain === res.domain ? <><i className="fas fa-check mr-1"></i>Selected</> : 'Select'}
                                                                    </button>
                                                                )}
                                                                {res.status === 'unavailable' && <span className="text-xs text-red-400 font-semibold">Taken</span>}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                            {form.domain && (
                                                <div className="flex items-center gap-2 bg-primary/5 border border-primary/20 rounded-xl px-4 py-2.5">
                                                    <i className="fas fa-globe text-primary text-sm"></i>
                                                    <span className="text-sm font-bold text-gray-700">Selected:</span>
                                                    <span className="text-sm font-bold text-primary">{form.domain}</span>
                                                    <button onClick={clearDomain} className="ml-auto text-gray-400 hover:text-red-500 transition-colors"><i className="fas fa-times text-xs"></i></button>
                                                </div>
                                            )}
                                            {!form.domain && domainResults.length === 0 && !domainChecking && (
                                                <p className="text-xs text-gray-400"><i className="fas fa-info-circle mr-1"></i>Enter a domain name and click Check to see availability and pricing.</p>
                                            )}
                                        </div>
                                    )}
                                    {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}
                                    <button onClick={handleAddToCart} className="w-full bg-primary hover:bg-primaryDark text-white font-bold py-3.5 rounded-xl text-base transition-all shadow-lg shadow-primary/20">
                                        <i className="fas fa-shopping-cart mr-2"></i>Add to Cart
                                    </button>
                                </div>
                            )}

                            {step === 1 && !isDomainMode && (
                                <div className="space-y-5">
                                    <div>
                                        <h2 className="text-2xl font-extrabold text-gray-800">Domain Selection</h2>
                                        <p className="text-gray-500 text-sm mt-1">Choose what you'd like to do with your domain</p>
                                    </div>
                                    <div className="grid gap-3">
                                        {DOMAIN_OPTIONS.map(opt => (
                                            <button key={opt.id} onClick={() => { set$('domainAction', opt.id); setDomainResults([]); setDomainSearchError(''); }}
                                                className={`w-full flex items-start gap-4 p-4 rounded-2xl border-2 text-left transition-all ${form.domainAction === opt.id ? 'border-primary bg-primary/5' : 'border-gray-200 bg-white hover:border-gray-300'}`}>
                                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${form.domainAction === opt.id ? 'bg-primary text-white' : 'bg-gray-100 text-gray-500'}`}>
                                                    <i className={`fas ${opt.icon}`}></i>
                                                </div>
                                                <div className="flex-1">
                                                    <div className="font-bold text-gray-800">{opt.title}</div>
                                                    <div className="text-sm text-gray-500 mt-0.5">{opt.desc}</div>
                                                </div>
                                                <div className={`w-5 h-5 rounded-full border-2 flex-shrink-0 mt-0.5 flex items-center justify-center ${form.domainAction === opt.id ? 'border-primary bg-primary' : 'border-gray-300'}`}>
                                                    {form.domainAction === opt.id && <div className="w-2 h-2 rounded-full bg-white"></div>}
                                                </div>
                                            </button>
                                        ))}
                                    </div>

                                    {form.domainAction === 'register' ? (
                                        <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
                                            <div>
                                                <label className={LabelClass}>Search for a Domain</label>
                                                <div className="flex gap-2">
                                                    <input
                                                        value={domainInput}
                                                        onChange={e => setDomainInput(e.target.value.toLowerCase().replace(/\s/g, ''))}
                                                        onKeyDown={e => e.key === 'Enter' && handleDomainSearch()}
                                                        placeholder="yourdomain.com"
                                                        className={InputClass}
                                                    />
                                                    <button
                                                        onClick={handleDomainSearch}
                                                        disabled={domainChecking}
                                                        className="bg-primary hover:bg-primaryDark text-white font-bold px-5 py-3 rounded-xl transition-all whitespace-nowrap disabled:opacity-60">
                                                        {domainChecking ? <i className="fas fa-spinner fa-spin"></i> : <><i className="fas fa-search mr-1.5"></i>Check</>}
                                                    </button>
                                                </div>
                                                {domainSearchError && (
                                                    <p className="text-red-500 text-xs mt-2"><i className="fas fa-exclamation-circle mr-1"></i>{domainSearchError}</p>
                                                )}
                                            </div>

                                            {domainResults.length > 0 && (
                                                <div className="space-y-2">
                                                    {domainResults.map((res, idx) => (
                                                        <div key={idx} className={`flex items-center justify-between p-3 rounded-xl border transition-all ${res.status === 'available' ? 'border-green-200 bg-green-50' : res.status === 'checking' ? 'border-gray-200 bg-gray-50' : 'border-red-100 bg-red-50/50'}`}>
                                                            <div className="flex items-center gap-3 min-w-0">
                                                                {res.status === 'checking' ? (
                                                                    <i className="fas fa-spinner fa-spin text-gray-400 text-sm flex-shrink-0"></i>
                                                                ) : res.status === 'available' ? (
                                                                    <i className="fas fa-check-circle text-green-500 text-sm flex-shrink-0"></i>
                                                                ) : (
                                                                    <i className="fas fa-times-circle text-red-400 text-sm flex-shrink-0"></i>
                                                                )}
                                                                <div className="min-w-0">
                                                                    <span className="font-bold text-gray-800 text-sm block truncate">{res.domain}</span>
                                                                    {res.status === 'available' && res.price && (
                                                                        <span className="text-xs text-green-600 font-semibold">{convertPrice(res.price)}/yr</span>
                                                                    )}
                                                                    {res.status === 'unavailable' && (
                                                                        <span className="text-xs text-red-500">Already registered</span>
                                                                    )}
                                                                    {res.status === 'checking' && (
                                                                        <span className="text-xs text-gray-400">Checking...</span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            <div className="flex-shrink-0 ml-3">
                                                                {res.status === 'available' && (
                                                                    <button
                                                                        onClick={() => selectDomain(res.domain, res.price, res.tld, res.renewalPrice)}
                                                                        className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all ${form.domain === res.domain ? 'bg-primary text-white' : 'bg-white border border-green-400 text-green-700 hover:bg-green-50'}`}>
                                                                        {form.domain === res.domain ? <><i className="fas fa-check mr-1"></i>Selected</> : 'Select'}
                                                                    </button>
                                                                )}
                                                                {res.status === 'unavailable' && (
                                                                    <span className="text-xs text-red-400 font-semibold">Taken</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}

                                            {form.domain && (
                                                <div className="space-y-2">
                                                    <div className="flex items-center gap-2 bg-primary/5 border border-primary/20 rounded-xl px-4 py-2.5">
                                                        <i className="fas fa-globe text-primary text-sm"></i>
                                                        <span className="text-sm font-bold text-gray-700">Selected domain:</span>
                                                        <span className="text-sm font-bold text-primary">{form.domain}</span>
                                                        <button onClick={clearDomain} className="ml-auto text-gray-400 hover:text-red-500 transition-colors">
                                                            <i className="fas fa-times text-xs"></i>
                                                        </button>
                                                    </div>
                                                    {selectedDomainPrice > 0 && (
                                                        domainIsFree ? (
                                                            <div className="flex items-center gap-2 text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                                                                <i className="fas fa-gift text-green-500"></i>
                                                                <span><span className="font-bold">{selectedDomainTld} domain is FREE</span> with your annual plan!</span>
                                                            </div>
                                                        ) : isYearlyBilling && !selectedTldFreeWithYearly ? (
                                                            <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                                                                <i className="fas fa-info-circle text-amber-500"></i>
                                                                <span>{freeTlds.length > 0 ? <>Only <strong>{freeTlds.join(', ')}</strong> {freeTlds.length === 1 ? 'domains are' : 'domains are'} free with annual plans.</> : 'No free domain extensions available.'} Your <strong>{selectedDomainTld}</strong> domain will be charged at {convertPrice(`$${selectedDomainPrice.toFixed(2)}`)}.</span>
                                                            </div>
                                                        ) : null
                                                    )}
                                                </div>
                                            )}

                                            {domainResults.length === 0 && !domainChecking && (
                                                <p className="text-xs text-gray-400"><i className="fas fa-info-circle mr-1"></i>Enter a domain name and click Check to see availability and pricing.</p>
                                            )}
                                        </div>
                                    ) : (
                                        <div>
                                            <label className={LabelClass}>
                                                {form.domainAction === 'transfer' ? 'Domain Name to Transfer' : 'Your Existing Domain'}
                                            </label>
                                            <input
                                                value={form.domain}
                                                onChange={e => set$('domain', e.target.value.toLowerCase().replace(/\s/g, ''))}
                                                placeholder="yourdomain.com"
                                                className={InputClass}
                                                onKeyDown={e => e.key === 'Enter' && nextStep()}
                                            />
                                            {form.domainAction === 'use-existing' && (
                                                <p className="text-xs text-gray-400 mt-1.5"><i className="fas fa-info-circle mr-1"></i>You'll need to update your DNS to point to our nameservers after ordering.</p>
                                            )}
                                        </div>
                                    )}

                                    {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}
                                    <button onClick={nextStep} className="w-full bg-primary hover:bg-primaryDark text-white font-bold py-3.5 rounded-xl text-base transition-all shadow-lg shadow-primary/20">
                                        Continue <i className="fas fa-arrow-right ml-2"></i>
                                    </button>
                                </div>
                            )}

                            {((step === 2 && isDomainMode) || (step === 3 && !isDomainMode)) && !authChecked && (
                                <div className="flex flex-col items-center justify-center py-16 gap-4">
                                    <div className="w-12 h-12 border-4 border-primary/30 border-t-primary rounded-full animate-spin"></div>
                                    <p className="text-gray-500 text-sm font-medium">Checking your account…</p>
                                </div>
                            )}
                            {((step === 2 && isDomainMode) || (step === 3 && !isDomainMode)) && authChecked && loggedInUser && (
                                <div className="space-y-5">
                                    <div>
                                        <h2 className="text-2xl font-extrabold text-gray-800">Your Account</h2>
                                        <p className="text-gray-500 text-sm mt-1">You are signed in and ready to continue</p>
                                    </div>
                                    <div className="bg-white rounded-2xl border border-gray-200 p-5 flex items-center gap-4">
                                        <div className="w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center flex-shrink-0">
                                            <i className="fas fa-user-check text-primary text-xl"></i>
                                        </div>
                                        <div>
                                            <p className="font-bold text-gray-800">{loggedInUser.name || loggedInUser.email}</p>
                                            <p className="text-sm text-gray-500">{loggedInUser.email}</p>
                                            <p className="text-xs text-primary mt-0.5 font-medium">Signed in — order will be added to your account</p>
                                        </div>
                                    </div>
                                    <div className="flex gap-3">
                                        {!isAiMode && (
                                            <button onClick={() => setStep(isDomainMode ? 1 : 2)} className="px-5 py-3.5 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                                                <i className="fas fa-arrow-left mr-2"></i>Back
                                            </button>
                                        )}
                                        <button onClick={nextStep} className="flex-1 bg-primary hover:bg-primaryDark text-white font-bold py-3.5 rounded-xl text-base transition-all shadow-lg shadow-primary/20">
                                            Continue <i className="fas fa-arrow-right ml-2"></i>
                                        </button>
                                    </div>
                                </div>
                            )}
                            {((step === 2 && isDomainMode) || (step === 3 && !isDomainMode)) && authChecked && !loggedInUser && (
                                <div className="space-y-5">
                                    <div>
                                        <h2 className="text-2xl font-extrabold text-gray-800">Your Account</h2>
                                        <p className="text-gray-500 text-sm mt-1">
                                            {accountMode === 'create' ? 'Create your account to manage services and invoices' : 'Sign in to continue with your existing account'}
                                        </p>
                                    </div>

                                    <div className="flex rounded-2xl bg-gray-100 p-1">
                                        <button onClick={() => { setAccountMode('login'); setError(''); }}
                                            className={`flex-1 py-2 rounded-xl text-sm font-bold transition-all ${accountMode === 'login' ? 'bg-white shadow-sm text-secondary' : 'text-gray-500 hover:text-gray-700'}`}>
                                            Sign In
                                        </button>
                                        <button onClick={() => { setAccountMode('create'); setLoginError(''); }}
                                            className={`flex-1 py-2 rounded-xl text-sm font-bold transition-all ${accountMode === 'create' ? 'bg-white shadow-sm text-secondary' : 'text-gray-500 hover:text-gray-700'}`}>
                                            Register
                                        </button>
                                    </div>

                                    {accountMode === 'login' && (
                                        <div className="bg-white rounded-3xl shadow-2xl p-8 space-y-4">
                                            <p className="text-sm text-gray-500">Sign in to your existing account and your order will be linked automatically.</p>
                                            <div>
                                                <label className={LabelClass}>Email Address</label>
                                                <input type="email" value={loginEmail} onChange={e => setLoginEmail(e.target.value)}
                                                    placeholder="john@example.com" className={InputClass} autoFocus />
                                            </div>
                                            <div>
                                                <label className={LabelClass}>Password</label>
                                                <input type="password" value={loginPassword} onChange={e => setLoginPassword(e.target.value)}
                                                    onKeyDown={e => e.key === 'Enter' && handleOrderLogin()}
                                                    placeholder="Your password" className={InputClass} />
                                            </div>
                                            {loginError && (
                                                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
                                                    <i className="fas fa-exclamation-triangle mr-2"></i>{loginError}
                                                </div>
                                            )}
                                            <div className="flex gap-3">
                                                {!isAiMode && (
                                                    <button onClick={() => setStep(isDomainMode ? 1 : 2)}
                                                        className="px-5 py-3.5 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                                                        <i className="fas fa-arrow-left mr-2"></i>Back
                                                    </button>
                                                )}
                                                <button onClick={handleOrderLogin} disabled={loginLoading || !loginEmail || !loginPassword}
                                                    className="flex-1 bg-primary hover:bg-primaryDark disabled:opacity-60 text-white font-bold py-3.5 rounded-xl text-base transition-all shadow-lg shadow-primary/20">
                                                    {loginLoading ? <><i className="fas fa-spinner fa-spin mr-2"></i>Signing in...</> : <>Sign In & Continue <i className="fas fa-arrow-right ml-2"></i></>}
                                                </button>
                                            </div>
                                            <p className="text-center text-xs text-gray-400">
                                                Don't have an account?{' '}
                                                <button onClick={() => setAccountMode('create')} className="text-primary font-semibold hover:underline">Register</button>
                                            </p>
                                        </div>
                                    )}

                                    {accountMode === 'create' && (
                                        <>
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
                                                    onChange={(field, value) => set$(field as keyof FormData, value)}
                                                    preRegToken={preRegToken}
                                                    onEmailVerified={token => setPreRegToken(token)}
                                                />
                                            </div>
                                            {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}
                                            <div className="flex gap-3">
                                                {!isAiMode && (
                                                    <button onClick={() => setStep(isDomainMode ? 1 : 2)} className="px-5 py-3.5 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                                                        <i className="fas fa-arrow-left mr-2"></i>Back
                                                    </button>
                                                )}
                                                <button onClick={nextStep} className="flex-1 bg-primary hover:bg-primaryDark text-white font-bold py-3.5 rounded-xl text-base transition-all shadow-lg shadow-primary/20">
                                                    Continue to Payment <i className="fas fa-arrow-right ml-2"></i>
                                                </button>
                                            </div>
                                            <p className="text-center text-xs text-gray-400">
                                                Already have an account?{' '}
                                                <button onClick={() => setAccountMode('login')} className="text-primary font-semibold hover:underline">Sign In</button>
                                            </p>
                                        </>
                                    )}
                                </div>
                            )}

                            {step === 3 && isDomainMode && (
                                <div className="space-y-5">
                                    <div>
                                        <h2 className="text-2xl font-extrabold text-gray-800">Review & Payment</h2>
                                        <p className="text-gray-500 text-sm mt-1">Review your order and see payment instructions</p>
                                    </div>
                                    <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
                                        <h3 className="font-bold text-gray-700 text-sm uppercase tracking-wider mb-1">Order Summary</h3>
                                        {[
                                            { label: 'Domain', value: form.domain },
                                            { label: 'Action', value: form.domainAction === 'transfer' ? 'Transfer' : 'Register' },
                                            { label: 'Account', value: `${form.firstName} ${form.lastName} (${form.email})` },
                                        ].map(row => (
                                            <div key={row.label} className="flex justify-between text-sm border-b border-gray-50 pb-2 last:border-0">
                                                <span className="text-gray-500">{row.label}</span>
                                                <span className="font-semibold text-gray-800 text-right max-w-[60%] break-words">{row.value}</span>
                                            </div>
                                        ))}
                                        <div className="pt-2 border-t border-gray-100 space-y-1.5">
                                            <div className="flex justify-between text-sm">
                                                <span className="text-gray-500">Domain fee</span>
                                                <span className="font-semibold text-gray-800">{convertPrice(`$${selectedDomainPrice.toFixed(2)}`)}/yr</span>
                                            </div>
                                            {promoData && promoDiscount > 0 && (
                                                <div className="flex justify-between text-sm text-green-700">
                                                    <span>Promo ({promoCode.toUpperCase()})</span>
                                                    <span className="font-semibold">-{convertPrice(`$${promoDiscount.toFixed(2)}`)}</span>
                                                </div>
                                            )}
                                            <div className="flex justify-between font-bold text-gray-900 pt-1 border-t border-gray-100">
                                                <span>Total Due</span>
                                                <span>{convertPrice(`$${finalTotal.toFixed(2)}`)}</span>
                                            </div>
                                            {renewalTotal > 0 && (
                                                <div className="mt-2 pt-2 border-t border-gray-100 space-y-1.5">
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                                                        <i className="fas fa-sync-alt text-[10px]"></i> At Renewal
                                                    </p>
                                                    {renewalHostingPrice > 0 && (
                                                        <div className="flex justify-between text-xs">
                                                            <span className="text-gray-400">Hosting</span>
                                                            <span className="font-medium text-gray-600">{convertPrice(`$${renewalHostingPrice.toFixed(2)}`)} {CYCLE_SUFFIX[form.billingCycle]}</span>
                                                        </div>
                                                    )}
                                                    {renewalDomainPrice > 0 && (
                                                        <div className="flex justify-between text-xs">
                                                            <span className="text-gray-400">Domain ({form.domain})</span>
                                                            <span className="font-medium text-gray-600">{convertPrice(`$${renewalDomainPrice.toFixed(2)}`)} /yr</span>
                                                        </div>
                                                    )}
                                                    <div className="flex justify-between text-xs font-bold text-gray-700 pt-1 border-t border-gray-100">
                                                        <span>Total at Renewal</span>
                                                        <span>{convertPrice(`$${renewalTotal.toFixed(2)}`)} {CYCLE_SUFFIX[form.billingCycle]}</span>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
                                        <h3 className="font-bold text-gray-700 text-sm uppercase tracking-wider">Promo Code</h3>
                                        <div className="flex gap-2">
                                            <input value={promoCode} onChange={e => { setPromoCode(e.target.value.toUpperCase()); setPromoData(null); setPromoError(''); }}
                                                onKeyDown={e => e.key === 'Enter' && applyPromoCode()}
                                                placeholder="Enter promo code" className={InputClass} />
                                            <button onClick={applyPromoCode} disabled={promoLoading || !promoCode.trim()}
                                                className="px-4 py-2.5 bg-primary hover:bg-primaryDark text-white font-bold rounded-xl text-sm transition-all disabled:opacity-50 whitespace-nowrap">
                                                {promoLoading ? <i className="fas fa-spinner fa-spin"></i> : 'Apply'}
                                            </button>
                                        </div>
                                        {promoData && <p className="text-green-700 text-sm font-semibold"><i className="fas fa-check-circle mr-1"></i>{promoData.description || `${promoData.type === 'percent' ? `${promoData.value}%` : convertPrice(`$${promoData.value.toFixed(2)}`)} discount applied!`}</p>}
                                        {promoError && <p className="text-red-500 text-sm"><i className="fas fa-times-circle mr-1"></i>{promoError}</p>}
                                    </div>
                                    {bankConfig ? (
                                        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5 space-y-3">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 bg-blue-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                                    <i className="fas fa-university text-blue-600"></i>
                                                </div>
                                                <div>
                                                    <h3 className="font-bold text-blue-900">Bank Transfer Instructions</h3>
                                                    <p className="text-blue-600 text-xs">Transfer the exact amount to complete your order</p>
                                                </div>
                                            </div>
                                            <div className="bg-white rounded-xl border border-blue-200 p-4 space-y-2 text-sm">
                                                {[
                                                    { label: 'Bank Name', value: bankConfig.bankName },
                                                    { label: 'Account Name', value: bankConfig.accountName },
                                                    { label: 'Account Number', value: bankConfig.accountNumber },
                                                    ...(bankConfig.iban ? [{ label: 'IBAN', value: bankConfig.iban }] : []),
                                                    ...(bankConfig.swift ? [{ label: 'SWIFT / BIC', value: bankConfig.swift }] : []),
                                                    { label: 'Currency', value: bankConfig.currency || 'USD' },
                                                    { label: 'Amount', value: convertPrice(`$${finalTotal.toFixed(2)}`) },
                                                ].map(row => (
                                                    <div key={row.label} className="flex justify-between border-b border-blue-50 pb-2 last:border-0">
                                                        <span className="text-gray-500">{row.label}</span>
                                                        <span className="font-semibold text-gray-800 text-right">{row.value}</span>
                                                    </div>
                                                ))}
                                            </div>
                                            {bankConfig.instructions && (
                                                <div className="bg-blue-100 rounded-xl px-4 py-3 text-xs text-blue-800">
                                                    <i className="fas fa-info-circle mr-1.5"></i>{bankConfig.instructions}
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5">
                                            <div className="flex items-start gap-3">
                                                <i className="fas fa-info-circle text-amber-500 mt-0.5"></i>
                                                <div>
                                                    <p className="font-semibold text-amber-800 text-sm">Payment Instructions</p>
                                                    <p className="text-amber-700 text-sm mt-1">After placing your order, our team will contact you with payment instructions within 24 hours.</p>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                    {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}
                                    <div className="flex gap-3">
                                        <button onClick={() => setStep(loggedInUser ? 1 : 2)} className="px-5 py-3.5 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                                            <i className="fas fa-arrow-left mr-2"></i>Back
                                        </button>
                                        <button onClick={handleDomainSubmit} disabled={submitting}
                                            className="flex-1 bg-primary hover:bg-primaryDark disabled:opacity-60 text-white font-bold py-3.5 rounded-xl text-base transition-all shadow-lg shadow-primary/20">
                                            {submitting ? <><i className="fas fa-spinner fa-spin mr-2"></i>Processing...</> : <><i className="fas fa-lock mr-2"></i>Place Order — {convertPrice(`$${finalTotal.toFixed(2)}`)}</>}
                                        </button>
                                    </div>
                                    <p className="text-center text-xs text-gray-400">
                                        <i className="fas fa-shield-alt mr-1 text-green-500"></i>
                                        By placing this order you agree to our Terms of Service. Payment is due upon confirmation.
                                    </p>
                                </div>
                            )}

                            {step === 2 && !isDomainMode && (
                                <div className="space-y-5">
                                    <div>
                                        <h2 className="text-2xl font-extrabold text-gray-800">Billing Term</h2>
                                        <p className="text-gray-500 text-sm mt-1">Select how often you'd like to be billed</p>
                                    </div>
                                    <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
                                        <h3 className="font-bold text-gray-700 text-sm uppercase tracking-wider mb-3">Billing Cycle</h3>
                                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                            {((['monthly', 'quarterly', 'semi-annually', 'annually', 'biennially', 'triennially'] as const).filter(cycle => getCyclePrice(cycle) > 0)).map(cycle => {
                                                const cycleHostingPrice = getCyclePrice(cycle);
                                                const cycleIsYearly = cycle === 'annually';
                                                const cycleDomainFree = form.domainAction === 'register' && cycleIsYearly && selectedDomainPrice > 0 && (selectedTldFreeWithYearly || productHasFreeDomain);
                                                const cycleDomainFee = form.domainAction === 'register' && form.domain && selectedDomainPrice > 0 && !cycleDomainFree ? selectedDomainPrice : 0;
                                                const cycleDisplayPrice = cycleIsYearly ? cycleHostingPrice + cycleDomainFee : cycleHostingPrice;
                                                return (
                                                    <button key={cycle} onClick={() => setForm(p => ({ ...p, billingCycle: cycle }))}
                                                        className={`p-3 rounded-xl border-2 text-center transition-all ${form.billingCycle === cycle ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                                                        <div className="font-bold text-xs text-gray-500 uppercase">{BILLING_LABELS[cycle]}</div>
                                                        <div className="font-bold text-gray-800 mt-1">{convertPrice(`$${cycleDisplayPrice.toFixed(2)}`)}</div>
                                                        <div className="text-[10px] text-gray-400 mt-0.5">{CYCLE_SUFFIX[cycle]}</div>
                                                        {cycleDomainFree && <div className="text-[10px] text-green-600 font-semibold">+FREE {selectedDomainTld}</div>}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        {!isYearlyBilling && form.domainAction === 'register' && domainFee > 0 && (
                                            <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2">
                                                <i className="fas fa-info-circle mr-1"></i>
                                                Domain registration ({form.domain}) billed annually at {convertPrice(`$${domainFee.toFixed(2)}`)}. Switch to <strong>Annual</strong> billing{freeTlds.length > 0 ? ` for a free ${freeTlds.join('/')} domain` : ''}.
                                            </p>
                                        )}
                                    </div>
                                    <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
                                        <h3 className="font-bold text-gray-700 text-sm uppercase tracking-wider mb-1">Order Summary</h3>
                                        {[
                                            { label: 'Plan', value: planName },
                                            { label: 'Type', value: typeLabel[planType] || planType },
                                            ...(!isAiMode ? [{ label: 'Billing', value: BILLING_LABELS[form.billingCycle] }] : []),
                                            ...(form.domain && !isAiMode ? [{ label: 'Domain', value: form.domain }] : []),
                                            ...(!isAiMode ? [{ label: 'Domain Action', value: form.domainAction === 'register' ? 'Register New' : form.domainAction === 'transfer' ? 'Transfer' : 'Use Existing' }] : []),
                                            ...(isAiMode ? [{ label: 'App', value: aiAppFromUrl.toUpperCase() }] : []),
                                        ].map(row => (
                                            <div key={row.label} className="flex justify-between text-sm border-b border-gray-50 pb-2 last:border-0">
                                                <span className="text-gray-500">{row.label}</span>
                                                <span className="font-semibold text-gray-800 text-right max-w-[60%] break-words">{row.value}</span>
                                            </div>
                                        ))}
                                        <div className="pt-2 border-t border-gray-100 space-y-1.5 mt-1">
                                            <div className="flex justify-between text-sm">
                                                <span className="text-gray-500">Hosting</span>
                                                <span className="font-semibold text-gray-800">{convertPrice(`$${hostingPrice.toFixed(2)}`)} <span className="text-gray-400 text-xs">{CYCLE_SUFFIX[form.billingCycle]}</span></span>
                                            </div>
                                            {form.domainAction === 'register' && form.domain && selectedDomainPrice > 0 && (
                                                <div className="flex justify-between text-sm">
                                                    <span className="text-gray-500">Domain ({form.domain})</span>
                                                    {domainIsFree ? (
                                                        <span className="font-semibold text-green-600"><span className="line-through text-gray-300 mr-1">{convertPrice(`$${selectedDomainPrice.toFixed(2)}`)}</span>FREE/yr</span>
                                                    ) : (
                                                        <span className="font-semibold text-gray-800">{convertPrice(`$${domainFee.toFixed(2)}`)} <span className="text-gray-400 text-xs">/yr</span></span>
                                                    )}
                                                </div>
                                            )}
                                            {form.domainAction === 'transfer' && form.domain && domainFee > 0 && (
                                                <div className="flex justify-between text-sm">
                                                    <span className="text-gray-500">Domain Transfer ({form.domain})</span>
                                                    <span className="font-semibold text-gray-800">{convertPrice(`$${domainFee.toFixed(2)}`)} <span className="text-gray-400 text-xs">/yr</span></span>
                                                </div>
                                            )}
                                            {!isYearlyBilling && domainFee > 0 ? (
                                                <div className="flex justify-between text-sm font-bold text-gray-900 pt-1 border-t border-gray-100">
                                                    <span>Due today</span>
                                                    <span>{convertPrice(`$${invoiceTotal.toFixed(2)}`)}</span>
                                                </div>
                                            ) : (
                                                <div className="flex justify-between text-sm font-bold text-gray-900 pt-1 border-t border-gray-100">
                                                    <span>Total</span>
                                                    <span>{convertPrice(`$${price.toFixed(2)}`)} {CYCLE_SUFFIX[form.billingCycle]}</span>
                                                </div>
                                            )}
                                            {renewalTotal > 0 && (
                                                <div className="mt-2 pt-2 border-t border-gray-100 space-y-1.5">
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                                                        <i className="fas fa-sync-alt text-[10px]"></i> At Renewal
                                                    </p>
                                                    {renewalHostingPrice > 0 && (
                                                        <div className="flex justify-between text-xs">
                                                            <span className="text-gray-400">Hosting</span>
                                                            <span className="font-medium text-gray-600">{convertPrice(`$${renewalHostingPrice.toFixed(2)}`)} {CYCLE_SUFFIX[form.billingCycle]}</span>
                                                        </div>
                                                    )}
                                                    {renewalDomainPrice > 0 && (
                                                        <div className="flex justify-between text-xs">
                                                            <span className="text-gray-400">{form.domainAction === 'transfer' ? `Transfer Renewal (${form.domain})` : `Domain (${form.domain})`}</span>
                                                            <span className="font-medium text-gray-600">{convertPrice(`$${renewalDomainPrice.toFixed(2)}`)} /yr</span>
                                                        </div>
                                                    )}
                                                    <div className="flex justify-between text-xs font-bold text-gray-700 pt-1 border-t border-gray-100">
                                                        <span>Total at Renewal</span>
                                                        <span>{convertPrice(`$${renewalTotal.toFixed(2)}`)} {CYCLE_SUFFIX[form.billingCycle]}</span>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}
                                    <div className="flex gap-3">
                                        <button onClick={() => setStep(1)} className="px-5 py-3.5 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                                            <i className="fas fa-arrow-left mr-2"></i>Back
                                        </button>
                                        <button onClick={handleAddToCart}
                                            className="flex-1 bg-primary hover:bg-primaryDark text-white font-bold py-3.5 rounded-xl text-base transition-all shadow-lg shadow-primary/20">
                                            <i className="fas fa-shopping-cart mr-2"></i>Add to Cart
                                        </button>
                                    </div>
                                </div>
                            )}

                            {step === 4 && !isDomainMode && (
                                <div className="space-y-5">
                                    <div>
                                        <h2 className="text-2xl font-extrabold text-gray-800">Review & Payment</h2>
                                        <p className="text-gray-500 text-sm mt-1">Review your order and see payment instructions</p>
                                    </div>
                                    <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
                                        <h3 className="font-bold text-gray-700 text-sm uppercase tracking-wider mb-1">Order Summary</h3>
                                        {[
                                            { label: 'Plan', value: planName },
                                            { label: 'Billing', value: BILLING_LABELS[form.billingCycle] },
                                            { label: 'Domain', value: form.domain },
                                            { label: 'Domain Action', value: form.domainAction === 'register' ? 'Register New' : form.domainAction === 'transfer' ? 'Transfer' : 'Use Existing' },
                                            { label: 'Account', value: `${form.firstName} ${form.lastName} (${form.email})` },
                                        ].map(row => (
                                            <div key={row.label} className="flex justify-between text-sm border-b border-gray-50 pb-2 last:border-0">
                                                <span className="text-gray-500">{row.label}</span>
                                                <span className="font-semibold text-gray-800 text-right max-w-[60%] break-words">{row.value}</span>
                                            </div>
                                        ))}
                                        <div className="pt-2 border-t border-gray-100 space-y-1.5">
                                            <div className="flex justify-between text-sm">
                                                <span className="text-gray-500">Hosting</span>
                                                <span className="font-semibold text-gray-800">{convertPrice(`$${hostingPrice.toFixed(2)}`)} <span className="text-gray-400 text-xs">{CYCLE_SUFFIX[form.billingCycle]}</span></span>
                                            </div>
                                            {form.domainAction === 'register' && form.domain && selectedDomainPrice > 0 && (
                                                <div className="flex justify-between text-sm">
                                                    <span className="text-gray-500">Domain ({form.domain})</span>
                                                    {domainIsFree
                                                        ? <span className="font-semibold text-green-600"><span className="line-through text-gray-300 mr-1">{convertPrice(`$${selectedDomainPrice.toFixed(2)}`)}</span>FREE/yr</span>
                                                        : <span className="font-semibold text-gray-800">{convertPrice(`$${domainFee.toFixed(2)}`)} <span className="text-gray-400 text-xs">/yr</span></span>
                                                    }
                                                </div>
                                            )}
                                            {form.domainAction === 'transfer' && form.domain && domainFee > 0 && (
                                                <div className="flex justify-between text-sm">
                                                    <span className="text-gray-500">Domain Transfer ({form.domain})</span>
                                                    <span className="font-semibold text-gray-800">{convertPrice(`$${domainFee.toFixed(2)}`)} <span className="text-gray-400 text-xs">/yr</span></span>
                                                </div>
                                            )}
                                            {promoData && promoDiscount > 0 && (
                                                <div className="flex justify-between text-sm text-green-700">
                                                    <span>Promo ({promoCode.toUpperCase()})</span>
                                                    <span className="font-semibold">-{convertPrice(`$${promoDiscount.toFixed(2)}`)}</span>
                                                </div>
                                            )}
                                            <div className="flex justify-between font-bold text-gray-900 pt-1 border-t border-gray-100">
                                                <span>Total Due</span>
                                                <span>{convertPrice(`$${finalTotal.toFixed(2)}`)}</span>
                                            </div>
                                            {renewalTotal > 0 && (
                                                <div className="mt-2 pt-2 border-t border-gray-100 space-y-1.5">
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                                                        <i className="fas fa-sync-alt text-[10px]"></i> At Renewal
                                                    </p>
                                                    {renewalHostingPrice > 0 && (
                                                        <div className="flex justify-between text-xs">
                                                            <span className="text-gray-400">Hosting</span>
                                                            <span className="font-medium text-gray-600">{convertPrice(`$${renewalHostingPrice.toFixed(2)}`)} {CYCLE_SUFFIX[form.billingCycle]}</span>
                                                        </div>
                                                    )}
                                                    {renewalDomainPrice > 0 && (
                                                        <div className="flex justify-between text-xs">
                                                            <span className="text-gray-400">{form.domainAction === 'transfer' ? `Transfer Renewal (${form.domain})` : `Domain (${form.domain})`}</span>
                                                            <span className="font-medium text-gray-600">{convertPrice(`$${renewalDomainPrice.toFixed(2)}`)} /yr</span>
                                                        </div>
                                                    )}
                                                    <div className="flex justify-between text-xs font-bold text-gray-700 pt-1 border-t border-gray-100">
                                                        <span>Total at Renewal</span>
                                                        <span>{convertPrice(`$${renewalTotal.toFixed(2)}`)} {CYCLE_SUFFIX[form.billingCycle]}</span>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
                                        <h3 className="font-bold text-gray-700 text-sm uppercase tracking-wider">Promo Code</h3>
                                        <div className="flex gap-2">
                                            <input value={promoCode} onChange={e => { setPromoCode(e.target.value.toUpperCase()); setPromoData(null); setPromoError(''); }}
                                                onKeyDown={e => e.key === 'Enter' && applyPromoCode()}
                                                placeholder="Enter promo code" className={InputClass} />
                                            <button onClick={applyPromoCode} disabled={promoLoading || !promoCode.trim()}
                                                className="px-4 py-2.5 bg-primary hover:bg-primaryDark text-white font-bold rounded-xl text-sm transition-all disabled:opacity-50 whitespace-nowrap">
                                                {promoLoading ? <i className="fas fa-spinner fa-spin"></i> : 'Apply'}
                                            </button>
                                        </div>
                                        {promoData && <p className="text-green-700 text-sm font-semibold"><i className="fas fa-check-circle mr-1"></i>{promoData.description || `${promoData.type === 'percent' ? `${promoData.value}%` : convertPrice(`$${promoData.value.toFixed(2)}`)} discount applied!`}</p>}
                                        {promoError && <p className="text-red-500 text-sm"><i className="fas fa-times-circle mr-1"></i>{promoError}</p>}
                                    </div>
                                    {bankConfig ? (
                                        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5 space-y-3">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 bg-blue-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                                    <i className="fas fa-university text-blue-600"></i>
                                                </div>
                                                <div>
                                                    <h3 className="font-bold text-blue-900">Bank Transfer Instructions</h3>
                                                    <p className="text-blue-600 text-xs">Transfer the exact amount to complete your order</p>
                                                </div>
                                            </div>
                                            <div className="bg-white rounded-xl border border-blue-200 p-4 space-y-2 text-sm">
                                                {[
                                                    { label: 'Bank Name', value: bankConfig.bankName },
                                                    { label: 'Account Name', value: bankConfig.accountName },
                                                    { label: 'Account Number', value: bankConfig.accountNumber },
                                                    ...(bankConfig.iban ? [{ label: 'IBAN', value: bankConfig.iban }] : []),
                                                    ...(bankConfig.swift ? [{ label: 'SWIFT / BIC', value: bankConfig.swift }] : []),
                                                    { label: 'Currency', value: bankConfig.currency || 'USD' },
                                                    { label: 'Amount', value: convertPrice(`$${finalTotal.toFixed(2)}`) },
                                                ].map(row => (
                                                    <div key={row.label} className="flex justify-between border-b border-blue-50 pb-2 last:border-0">
                                                        <span className="text-gray-500">{row.label}</span>
                                                        <span className="font-semibold text-gray-800 text-right">{row.value}</span>
                                                    </div>
                                                ))}
                                            </div>
                                            {bankConfig.instructions && (
                                                <div className="bg-blue-100 rounded-xl px-4 py-3 text-xs text-blue-800">
                                                    <i className="fas fa-info-circle mr-1.5"></i>{bankConfig.instructions}
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5">
                                            <div className="flex items-start gap-3">
                                                <i className="fas fa-info-circle text-amber-500 mt-0.5"></i>
                                                <div>
                                                    <p className="font-semibold text-amber-800 text-sm">Payment Instructions</p>
                                                    <p className="text-amber-700 text-sm mt-1">After placing your order, our team will contact you with payment instructions within 24 hours.</p>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                    {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</div>}
                                    <div className="flex gap-3">
                                        {!(isAiMode && loggedInUser) && (
                                            <button onClick={() => setStep(isAiMode ? 3 : (loggedInUser ? 2 : 3))} className="px-5 py-3.5 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                                                <i className="fas fa-arrow-left mr-2"></i>Back
                                            </button>
                                        )}
                                        <button onClick={handleSubmit} disabled={submitting}
                                            className="flex-1 bg-primary hover:bg-primaryDark disabled:opacity-60 text-white font-bold py-3.5 rounded-xl text-base transition-all shadow-lg shadow-primary/20">
                                            {submitting ? <><i className="fas fa-spinner fa-spin mr-2"></i>Processing...</> : <><i className="fas fa-lock mr-2"></i>Place Order — {convertPrice(`$${finalTotal.toFixed(2)}`)}</>}
                                        </button>
                                    </div>
                                    <p className="text-center text-xs text-gray-400">
                                        <i className="fas fa-shield-alt mr-1 text-green-500"></i>
                                        By placing this order you agree to our Terms of Service. Payment is due upon confirmation.
                                    </p>
                                </div>
                            )}
                        </div>

                        <div className="lg:w-72 xl:w-80 flex-shrink-0">
                            <div className="bg-secondary text-white rounded-2xl p-6 sticky top-6">
                                <div className="flex items-center gap-3 mb-5 pb-5 border-b border-white/10">
                                    <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center">
                                        <i className={`fas ${isDomainMode ? 'fa-globe' : isAiMode ? 'fa-robot' : planType === 'wordpress' ? 'fab fa-wordpress' : planType === 'vps' ? 'fa-microchip' : planType === 'cloud' ? 'fa-cloud' : planType === 'reseller' ? 'fa-sitemap' : 'fa-server'} text-white`}></i>
                                    </div>
                                    <div>
                                        <div className="font-bold text-lg leading-tight">{isDomainMode ? (form.domainAction === 'transfer' ? 'Domain Transfer' : 'Domain Registration') : planName}</div>
                                        <div className="text-white/60 text-sm">{isDomainMode ? '1 Year' : typeLabel[planType] || 'Hosting'}</div>
                                    </div>
                                </div>
                                <div className="space-y-2.5 mb-5 text-sm">
                                    {!isDomainMode && <div className="flex justify-between">
                                        <span className="text-white/60">Hosting</span>
                                        <span className="font-semibold">
                                            {convertPrice(`$${hostingPrice.toFixed(2)}`)}
                                            <span className="text-white/40 text-xs ml-1">{CYCLE_SUFFIX[form.billingCycle]}</span>
                                        </span>
                                    </div>}
                                    {form.domain && form.domainAction === 'register' && selectedDomainPrice > 0 && (
                                        <div className="flex justify-between">
                                            <span className="text-white/60 truncate mr-2 max-w-[110px]">{form.domain}</span>
                                            {domainIsFree ? (
                                                <span className="font-semibold text-primary text-xs">
                                                    <span className="line-through text-white/30 mr-1">{convertPrice(`$${selectedDomainPrice.toFixed(2)}`)}</span>FREE/yr
                                                </span>
                                            ) : (
                                                <span className="font-semibold">
                                                    {convertPrice(`$${selectedDomainPrice.toFixed(2)}`)}
                                                    <span className="text-white/40 text-xs ml-1">/yr</span>
                                                </span>
                                            )}
                                        </div>
                                    )}
                                    {form.domain && form.domainAction !== 'register' && (
                                        <div className="flex justify-between">
                                            <span className="text-white/60">Domain</span>
                                            <span className="font-semibold truncate ml-2 max-w-[140px]">{form.domain}</span>
                                        </div>
                                    )}
                                    {!isYearlyBilling && form.domainAction === 'register' && domainFee > 0 && (
                                        <div className="text-white/40 text-xs bg-white/5 rounded-lg px-3 py-2 mt-1">
                                            <i className="fas fa-info-circle mr-1"></i>Domain billed annually; hosting billed monthly
                                        </div>
                                    )}
                                    {isYearlyBilling && form.domainAction === 'register' && !form.domain && freeTlds.length > 0 && (
                                        <div className="text-white/40 text-xs mt-1">
                                            <i className="fas fa-gift mr-1 text-primary/60"></i>Register a {freeTlds.join('/')} domain free with this plan
                                        </div>
                                    )}
                                </div>
                                <div className="border-t border-white/10 pt-4 mb-5">
                                    {!isYearlyBilling && domainFee > 0 ? (
                                        <div className="space-y-1.5">
                                            <div className="flex justify-between text-sm">
                                                <span className="text-white/50">Hosting</span>
                                                <span className="font-semibold">{convertPrice(`$${hostingPrice.toFixed(2)}`)}<span className="text-white/40 text-xs">/mo</span></span>
                                            </div>
                                            <div className="flex justify-between text-sm">
                                                <span className="text-white/50">Domain</span>
                                                <span className="font-semibold">{convertPrice(`$${domainFee.toFixed(2)}`)}<span className="text-white/40 text-xs">/yr</span></span>
                                            </div>
                                            <div className="flex justify-between text-sm pt-1 border-t border-white/10">
                                                <span className="text-white/60">Due today</span>
                                                <div className="text-2xl font-extrabold">{convertPrice(`$${invoiceTotal.toFixed(2)}`)}</div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div>
                                            {promoData && promoDiscount > 0 && (
                                                <div className="flex justify-between text-sm mb-2">
                                                    <span className="text-primary text-xs font-medium"><i className="fas fa-tag mr-1"></i>{promoCode.toUpperCase()}</span>
                                                    <span className="text-primary font-semibold">-{convertPrice(`$${promoDiscount.toFixed(2)}`)}</span>
                                                </div>
                                            )}
                                            <div className="flex justify-between items-end">
                                                <span className="text-white/60 text-sm">Total</span>
                                                <div className="text-right">
                                                    {promoData && promoDiscount > 0 && (
                                                        <div className="text-white/30 text-sm line-through">{isDomainMode ? convertPrice(`$${selectedDomainPrice.toFixed(2)}`) : convertPrice(`$${price.toFixed(2)}`)}</div>
                                                    )}
                                                    <div className="text-3xl font-extrabold">{convertPrice(`$${finalTotal.toFixed(2)}`)}</div>
                                                    <div className="text-white/50 text-xs">per {isYearlyBilling ? 'year' : 'month'}</div>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                                {renewalTotal > 0 && (
                                    <div className="border-t border-white/10 pt-4 mb-4 space-y-2">
                                        <p className="text-xs font-bold text-white/40 uppercase tracking-wider flex items-center gap-1.5">
                                            <i className="fas fa-sync-alt text-[10px]"></i> At Renewal
                                        </p>
                                        {renewalHostingPrice > 0 && (
                                            <div className="flex justify-between text-xs">
                                                <span className="text-white/50">Hosting</span>
                                                <span className="font-medium text-white/70">{convertPrice(`$${renewalHostingPrice.toFixed(2)}`)} {CYCLE_SUFFIX[form.billingCycle]}</span>
                                            </div>
                                        )}
                                        {renewalDomainPrice > 0 && (
                                            <div className="flex justify-between text-xs">
                                                <span className="text-white/50">Domain</span>
                                                <span className="font-medium text-white/70">{convertPrice(`$${renewalDomainPrice.toFixed(2)}`)} /yr</span>
                                            </div>
                                        )}
                                        <div className="flex justify-between text-xs font-bold text-white/80 pt-1 border-t border-white/10">
                                            <span>Total at Renewal</span>
                                            <span>{convertPrice(`$${renewalTotal.toFixed(2)}`)} {CYCLE_SUFFIX[form.billingCycle]}</span>
                                        </div>
                                    </div>
                                )}
                                <ul className="space-y-2 text-sm text-white/70">
                                    <li className="flex items-center gap-2"><i className="fas fa-shield-alt text-primary text-xs"></i>30-day money-back guarantee</li>
                                    <li className="flex items-center gap-2"><i className="fas fa-lock text-primary text-xs"></i>Secure account setup</li>
                                    <li className="flex items-center gap-2"><i className="fas fa-headset text-primary text-xs"></i>24/7 support included</li>
                                </ul>
                            </div>
                        </div>
                    </div>
                )}

                {orderResult && (
                    <div className="max-w-4xl mx-auto py-10">
                        {/* Header */}
                        <div className="text-center mb-8">
                            <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
                                <i className="fas fa-check-circle text-primary text-3xl"></i>
                            </div>
                            <h2 className="text-3xl font-extrabold text-gray-800 mb-2">Order Placed Successfully!</h2>
                            <p className="text-gray-500">
                                {isDomainMode
                                    ? (form.domainAction === 'transfer' ? 'Your domain transfer request has been submitted. We will process it within 1–3 business days.' : 'Your domain registration has been submitted. It will be active within 24–48 hours.')
                                    : isAiMode
                                        ? `Your ${aiAppFromUrl.toUpperCase()} instance order has been received. We'll provision your server and send you the dashboard URL within 24 hours.`
                                        : "Thank you for your order. We'll have your hosting set up shortly."}
                            </p>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                            {/* Invoice Summary */}
                            <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                                <div className="bg-gray-50 border-b border-gray-200 px-6 py-4 flex items-center justify-between">
                                    <div>
                                        <p className="font-extrabold text-gray-800 text-lg">Invoice</p>
                                        <p className="text-xs text-gray-400 mt-0.5">{orderResult.invoiceNumber}</p>
                                    </div>
                                    <button onClick={() => window.print()} className="text-xs text-gray-500 hover:text-gray-800 border border-gray-200 rounded-lg px-3 py-1.5 transition-colors">
                                        <i className="fas fa-print mr-1.5"></i>Print
                                    </button>
                                </div>
                                <div className="px-6 py-4 space-y-3 border-b border-gray-100">
                                    {[
                                        { label: 'Order Number', value: orderResult.orderNumber },
                                        { label: 'Invoice Number', value: orderResult.invoiceNumber },
                                        { label: 'Billed To', value: orderResult.clientName },
                                        { label: 'Email', value: orderResult.email },
                                        { label: 'Issue Date', value: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) },
                                        { label: 'Due Date', value: new Date(orderResult.dueDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) },
                                    ].map(row => (
                                        <div key={row.label} className="flex justify-between text-sm">
                                            <span className="text-gray-400">{row.label}</span>
                                            <span className="font-semibold text-gray-800 text-right max-w-[60%] break-words">{row.value}</span>
                                        </div>
                                    ))}
                                </div>
                                <div className="px-6 py-4 space-y-2">
                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Items</p>
                                    {orderResult.items.map((item, i) => (
                                        <div key={i} className="flex justify-between text-sm border-b border-gray-50 pb-2 last:border-0">
                                            <span className="text-gray-600 flex-1 pr-4">{item.description}</span>
                                            <span className={`font-semibold flex-shrink-0 ${item.amount < 0 ? 'text-green-600' : 'text-gray-800'}`}>
                                                {item.amount < 0 ? `-${fmtLocal(item.amount)}` : fmtLocal(item.amount)}
                                            </span>
                                        </div>
                                    ))}
                                    <div className="flex justify-between text-base font-extrabold text-gray-900 pt-2 border-t border-gray-200 mt-2">
                                        <span>Total Due</span>
                                        <span className="text-primary">{fmtLocal(orderResult.total)}</span>
                                    </div>
                                </div>
                                <div className="px-6 py-3 bg-amber-50 border-t border-amber-100 flex items-center gap-2">
                                    <i className="fas fa-clock text-amber-500 text-xs"></i>
                                    <p className="text-xs text-amber-700">Status: <strong>Unpaid</strong> — payment pending confirmation</p>
                                </div>
                            </div>

                            {/* Payment Instructions */}
                            <div className="space-y-4">
                                {bankConfig ? (
                                    <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                                        <div className="bg-primary px-6 py-4">
                                            <p className="font-extrabold text-white text-lg flex items-center gap-2">
                                                <i className="fas fa-university"></i>Payment Instructions
                                            </p>
                                            <p className="text-white/80 text-xs mt-1">Transfer the amount below to complete your order</p>
                                        </div>
                                        <div className="px-6 py-4 bg-primary/5 border-b border-gray-100">
                                            <p className="text-sm text-gray-500">Transfer amount</p>
                                            <p className="text-3xl font-extrabold text-gray-900 mt-0.5">
                                                {fmtLocal(orderResult.total)}
                                            </p>
                                            <p className="text-xs text-gray-400 mt-1">Use <strong className="text-gray-700">{orderResult.orderNumber}</strong> as your payment reference</p>
                                        </div>
                                        <div className="px-6 py-4 space-y-3">
                                            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Bank Details</p>
                                            {[
                                                { label: 'Bank Name', value: bankConfig.bankName },
                                                { label: 'Account Name', value: bankConfig.accountName },
                                                { label: 'Account Number', value: bankConfig.accountNumber },
                                                ...(bankConfig.iban ? [{ label: 'IBAN', value: bankConfig.iban }] : []),
                                                ...(bankConfig.swift ? [{ label: 'SWIFT / BIC', value: bankConfig.swift }] : []),
                                                { label: 'Currency', value: currency.code },
                                            ].map(row => (
                                                <div key={row.label} className="flex justify-between text-sm border-b border-gray-50 pb-2 last:border-0">
                                                    <span className="text-gray-400">{row.label}</span>
                                                    <span className="font-semibold text-gray-800 text-right">{row.value}</span>
                                                </div>
                                            ))}
                                        </div>
                                        {bankConfig.instructions && (
                                            <div className="px-6 py-3 bg-blue-50 border-t border-blue-100">
                                                <p className="text-xs text-blue-700"><i className="fas fa-info-circle mr-1.5"></i>{bankConfig.instructions}</p>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="bg-white rounded-2xl border border-gray-200 p-6">
                                        <div className="flex items-center gap-3 mb-3">
                                            <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center flex-shrink-0">
                                                <i className="fas fa-university text-gray-400"></i>
                                            </div>
                                            <div>
                                                <p className="font-bold text-gray-700">Payment Details</p>
                                                <p className="text-xs text-gray-400">Will be shared via email</p>
                                            </div>
                                        </div>
                                        <p className="text-sm text-gray-500">Our team will send payment instructions to <strong>{orderResult.email}</strong> shortly. Please check your inbox.</p>
                                    </div>
                                )}

                                {/* What's Next */}
                                <div className="bg-white rounded-2xl border border-gray-200 p-5">
                                    <p className="font-bold text-gray-700 mb-3 text-sm">What happens next?</p>
                                    <div className="space-y-3">
                                        {[
                                            { icon: 'fa-money-bill-wave', color: 'text-green-500', text: `Complete your bank transfer of ${fmtLocal(orderResult.total)}` },
                                            { icon: 'fa-envelope-open-text', color: 'text-blue-500', text: 'We will send a confirmation email once payment is received' },
                                            { icon: 'fa-server', color: 'text-purple-500', text: isDomainMode ? 'Your domain will be registered/transferred within 24–48 hours' : 'Your hosting account will be set up and credentials emailed to you' },
                                        ].map((step, i) => (
                                            <div key={i} className="flex items-start gap-3 text-sm">
                                                <div className={`w-7 h-7 rounded-full bg-gray-50 flex items-center justify-center flex-shrink-0 ${step.color}`}>
                                                    <i className={`fas ${step.icon} text-xs`}></i>
                                                </div>
                                                <p className="text-gray-600 leading-snug pt-0.5">{step.text}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="text-center">
                            {orderResult.email ? (
                                <p className="text-sm text-gray-400 mb-4">
                                    {orderResult.emailSent === undefined
                                        ? <>Sending confirmation to <strong className="text-gray-600">{orderResult.email}</strong>&hellip;</>
                                        : orderResult.emailSent
                                            ? <>Confirmation sent to <strong className="text-gray-600">{orderResult.email}</strong></>
                                            : <>Order placed. Email delivery to <strong className="text-gray-600">{orderResult.email}</strong> failed — check spam or contact support.</>
                                    }
                                </p>
                            ) : (
                                <p className="text-sm text-red-400 mb-4">No email address found — confirmation was not sent.</p>
                            )}
                            <Link to="/client-area" className="inline-block bg-primary hover:bg-primaryDark text-white font-bold px-10 py-4 rounded-xl transition-all shadow-lg shadow-primary/20">
                                Go to Client Area <i className="fas fa-arrow-right ml-2"></i>
                            </Link>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default OrderWizard;

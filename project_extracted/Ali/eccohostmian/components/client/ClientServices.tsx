import React, { useState, useEffect } from 'react';
import { HostingService, Product, Client, Invoice, BankTransfer } from '../../types';
import { db } from '../../firebaseConfig';
import { ref, get, set } from 'firebase/database';
import DomainChecker from './DomainChecker';
import InvoiceModal from './InvoiceModal';

interface Props {
    services: HostingService[];
    loading: boolean;
    client?: Client | null;
}

const loginToCpanel = async (service: HostingService) => {
    if (!service.cpanelUsername) {
        alert('cPanel access is not yet available for this service. Please contact support.');
        return;
    }
    try {
        const res = await fetch(`/api/whm/autologin?username=${encodeURIComponent(service.cpanelUsername)}`);
        const data = await res.json();
        if (data.success && data.url) {
            window.open(data.url, '_blank', 'noopener,noreferrer');
        } else if (service.cpanelServer) {
            window.open(`https://${service.cpanelServer}:2083`, '_blank', 'noopener,noreferrer');
        } else {
            alert('Could not generate login link. Please contact support.');
        }
    } catch {
        if (service.cpanelServer) {
            window.open(`https://${service.cpanelServer}:2083`, '_blank', 'noopener,noreferrer');
        }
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

const DOMAIN_ACTIONS = [
    { id: 'register'     as const, label: 'Register New Domain',  icon: 'fa-globe',        desc: 'Search and register a new domain name' },
    { id: 'transfer'     as const, label: 'Transfer Domain',       icon: 'fa-exchange-alt', desc: 'Transfer from another registrar (EPP code required)' },
    { id: 'use-existing' as const, label: 'Use Existing Domain',   icon: 'fa-link',         desc: "Point your own domain to our servers" },
];

const InputClass = 'w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 bg-gray-50 focus:bg-white transition-all';

const ClientServices: React.FC<Props> = ({ services, loading, client }) => {
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [filter, setFilter] = useState<'all' | 'active' | 'suspended' | 'pending'>('all');

    const [orderOpen, setOrderOpen]         = useState(false);
    const [orderStep, setOrderStep]         = useState(1);
    const [products, setProducts]           = useState<Product[]>([]);
    const [productsLoading, setProductsLoading] = useState(false);
    const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
    const [billingCycle, setBillingCycle]   = useState<'monthly' | 'quarterly' | 'semi-annually' | 'annually'>('monthly');
    const [domainAction, setDomainAction]   = useState<'register' | 'transfer' | 'use-existing'>('register');
    const [domainName, setDomainName]       = useState('');
    const [eppCode, setEppCode]             = useState('');
    const [orderSubmitting, setOrderSubmitting] = useState(false);
    const [orderSuccess, setOrderSuccess]   = useState<{ orderNumber: string; invoiceNumber: string; total: number } | null>(null);
    const [orderError, setOrderError]       = useState('');
    const [orderInvoice, setOrderInvoice]   = useState<Invoice | null>(null);
    const [showInvoice, setShowInvoice]     = useState(false);
    const [bankConfig, setBankConfig]       = useState<BankTransfer | null>(null);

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
        if (cycle === 'monthly')        return p.pricing.monthly;
        if (cycle === 'quarterly')      return p.pricing.quarterly;
        if (cycle === 'semi-annually')  return p.pricing.semiAnnually;
        return p.pricing.annually;
    };

    const resetOrder = () => {
        setOrderStep(1);
        setSelectedProduct(null);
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

            setOrderInvoice(invoiceObj);
            setOrderSuccess({ orderNumber, invoiceNumber, total: price });
            setOrderStep(3);
        } catch {
            setOrderError('Something went wrong. Please try again.');
        } finally {
            setOrderSubmitting(false);
        }
    };

    const filtered = filter === 'all' ? services : services.filter(s => s.status === filter);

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
                                ) : (
                                    <div>
                                        <div className="flex items-center gap-3 mb-4 flex-wrap">
                                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Billing Cycle:</p>
                                            <div className="flex gap-1.5 flex-wrap">
                                                {(['monthly', 'quarterly', 'semi-annually', 'annually'] as const).map(c => (
                                                    <button key={c} onClick={() => setBillingCycle(c)}
                                                        className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${billingCycle === c ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                                                        {BILLING_LABELS[c]}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                            {products.map(p => {
                                                const pr = getProductPrice(p, billingCycle);
                                                const isSel = selectedProduct?.id === p.id;
                                                return (
                                                    <button key={p.id} onClick={() => setSelectedProduct(p)}
                                                        className={`text-left p-4 rounded-xl border-2 transition-all ${isSel ? 'border-primary bg-primary/5' : 'border-gray-200 bg-white hover:border-gray-300'}`}>
                                                        <div className="flex items-start justify-between mb-2">
                                                            <div>
                                                                <p className="font-bold text-secondary text-sm">{p.name}</p>
                                                                <p className="text-xs text-gray-400 capitalize">{p.type} hosting</p>
                                                            </div>
                                                            <div className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center ${isSel ? 'border-primary bg-primary' : 'border-gray-300'}`}>
                                                                {isSel && <div className="w-2 h-2 rounded-full bg-white"></div>}
                                                            </div>
                                                        </div>
                                                        <p className="text-lg font-extrabold text-primary">${pr.toFixed(2)}<span className="text-xs text-gray-400 font-normal ml-1">/{billingCycle === 'monthly' ? 'mo' : billingCycle === 'annually' ? 'yr' : billingCycle === 'quarterly' ? 'qtr' : '6mo'}</span></p>
                                                        {p.specs && (
                                                            <div className="mt-2 space-y-0.5">
                                                                {p.specs.diskSpace  && <p className="text-xs text-gray-500"><i className="fas fa-hdd w-4 text-gray-400 mr-1"></i>{p.specs.diskSpace} Storage</p>}
                                                                {p.specs.bandwidth  && <p className="text-xs text-gray-500"><i className="fas fa-tachometer-alt w-4 text-gray-400 mr-1"></i>{p.specs.bandwidth} Bandwidth</p>}
                                                                {p.specs.domains    && <p className="text-xs text-gray-500"><i className="fas fa-globe w-4 text-gray-400 mr-1"></i>{p.specs.domains} Domains</p>}
                                                            </div>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        <div className="flex justify-end mt-5">
                                            <button onClick={() => { if (!selectedProduct) { setOrderError('Please select a plan.'); return; } setOrderError(''); setOrderStep(2); }}
                                                className="bg-primary hover:bg-primaryDark text-white font-bold px-6 py-2.5 rounded-xl text-sm transition-all shadow-sm">
                                                Continue <i className="fas fa-arrow-right ml-2"></i>
                                            </button>
                                        </div>
                                        {orderError && <p className="text-red-500 text-sm mt-3 text-right"><i className="fas fa-exclamation-circle mr-1"></i>{orderError}</p>}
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
                                            <p className="text-xs text-gray-500">{BILLING_LABELS[billingCycle]} — ${getProductPrice(selectedProduct, billingCycle).toFixed(2)}</p>
                                        </div>
                                    </div>
                                    <button onClick={() => setOrderStep(1)} className="text-xs text-primary hover:underline font-semibold">Change</button>
                                </div>

                                <div>
                                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Domain Option</p>
                                    <div className="grid gap-2">
                                        {DOMAIN_ACTIONS.map(opt => (
                                            <button key={opt.id}
                                                onClick={() => { setDomainAction(opt.id); setDomainName(''); setEppCode(''); setOrderError(''); }}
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
                                                <button onClick={() => setDomainName('')} className="text-xs font-semibold text-gray-500 hover:text-red-500 transition-colors flex-shrink-0">
                                                    <i className="fas fa-times mr-1"></i>Change
                                                </button>
                                            </div>
                                        ) : (
                                            <DomainChecker onSelect={(domain) => { setDomainName(domain); setOrderError(''); }} />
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

                                {orderError && <p className="text-red-500 text-sm"><i className="fas fa-exclamation-circle mr-1"></i>{orderError}</p>}
                                <div className="flex gap-3">
                                    <button onClick={() => setOrderStep(1)} className="px-4 py-2.5 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition-colors text-sm">
                                        <i className="fas fa-arrow-left mr-2"></i>Back
                                    </button>
                                    <button onClick={handleOrderSubmit} disabled={orderSubmitting}
                                        className="flex-1 bg-primary hover:bg-primaryDark disabled:opacity-60 text-white font-bold py-2.5 rounded-xl text-sm transition-all shadow-sm">
                                        {orderSubmitting ? <><i className="fas fa-spinner fa-spin mr-2"></i>Placing Order…</> : <><i className="fas fa-lock mr-2"></i>Place Order</>}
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
                                </div>

                                <div className="bg-gray-50 rounded-xl p-4 text-left space-y-2.5 border border-gray-100">
                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Order Summary</p>
                                    {[
                                        { label: 'Order',   value: orderSuccess.orderNumber },
                                        { label: 'Invoice', value: orderSuccess.invoiceNumber },
                                        { label: 'Plan',    value: selectedProduct?.name || '' },
                                        { label: 'Domain',  value: domainName },
                                        { label: 'Billing', value: BILLING_LABELS[billingCycle] },
                                        { label: 'Amount Due', value: `$${orderSuccess.total.toFixed(2)}` },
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
                                            <p className="text-xl font-extrabold text-gray-900">{bankConfig.currency || 'USD'} {orderSuccess.total.toFixed(2)}</p>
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

            <div className="flex gap-2 mb-5 flex-wrap">
                {(['all', 'active', 'suspended', 'pending'] as const).map(f => (
                    <button key={f} onClick={() => setFilter(f)}
                        className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all ${filter === f ? 'bg-secondary text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary hover:text-primary'}`}>
                        {f.charAt(0).toUpperCase() + f.slice(1)}
                        <span className="ml-1.5 text-xs opacity-60">({f === 'all' ? services.length : services.filter(s => s.status === f).length})</span>
                    </button>
                ))}
            </div>

            {filtered.length === 0 ? (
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
                                            {s.cpanelProvisioned && s.status === 'active' ? (
                                                <button onClick={() => loginToCpanel(s)}
                                                    className="flex items-center gap-2 px-5 py-2.5 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-sm font-bold transition-all shadow-sm">
                                                    <i className="fas fa-terminal"></i>Login to cPanel
                                                </button>
                                            ) : s.cpanelProvisioned && s.status === 'suspended' ? (
                                                <span className="flex items-center gap-2 px-5 py-2.5 bg-red-100 text-red-700 rounded-xl text-sm font-bold">
                                                    <i className="fas fa-ban"></i>cPanel Suspended
                                                </span>
                                            ) : (
                                                <span className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-500 rounded-xl text-sm">
                                                    <i className="fas fa-clock"></i>cPanel access pending activation
                                                </span>
                                            )}
                                            {s.cpanelServer && (
                                                <a href={`https://${s.cpanelServer}/webmail`} target="_blank" rel="noreferrer"
                                                    className="flex items-center gap-2 px-4 py-2 border border-gray-200 hover:border-primary text-gray-600 hover:text-primary rounded-xl text-sm font-medium transition-all">
                                                    <i className="fas fa-envelope"></i>Webmail
                                                </a>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default ClientServices;

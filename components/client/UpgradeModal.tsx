import React, { useState, useEffect } from 'react';
import { db } from '../../firebaseConfig';
import { ref, get, set } from 'firebase/database';
import { HostingService, Product, UpgradeRequest, Invoice } from '../../types';
import { useCurrency } from '../../context/CurrencyContext';

interface Props {
    service: HostingService;
    clientId: string;
    clientName: string;
    onClose: () => void;
    onSubmitted: () => void;
}

const BILLING_HIERARCHY = ['monthly', 'quarterly', 'semi-annually', 'annually', 'biennially', 'triennially'];

const BILLING_LABELS: Record<string, string> = {
    monthly:         'Monthly',
    quarterly:       'Quarterly (3 mo)',
    'semi-annually': 'Semi-Annual (6 mo)',
    annually:        'Annual (1 year)',
    biennially:      'Biennial (2 years)',
    triennially:     'Triennial (3 years)',
};

const BILLING_MONTHS: Record<string, number> = {
    monthly: 1, quarterly: 3, 'semi-annually': 6,
    annually: 12, biennially: 24, triennially: 36,
};

const BILLING_SUFFIX: Record<string, string> = {
    monthly: '/mo', quarterly: '/3 mo', 'semi-annually': '/6 mo',
    annually: '/yr', biennially: '/2 yr', triennially: '/3 yr',
};

function getPlanPrice(product: Product, cycle: string): number {
    switch (cycle) {
        case 'monthly':        return product.pricing.monthly;
        case 'quarterly':      return product.pricing.quarterly || 0;
        case 'semi-annually':  return product.pricing.semiAnnually || 0;
        case 'annually':       return product.pricing.annually;
        case 'biennially':     return product.pricing.biannually   || +(product.pricing.annually * 2).toFixed(2);
        case 'triennially':    return product.pricing.triannually  || +(product.pricing.annually * 3).toFixed(2);
        default:               return 0;
    }
}

function getEligibleCycles(currentCycle: string): string[] {
    const idx = BILLING_HIERARCHY.indexOf(currentCycle);
    if (idx === -1) return BILLING_HIERARCHY;
    return BILLING_HIERARCHY.slice(idx);
}

function calcProraCredit(service: HostingService): number {
    try {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const expiry = new Date(service.expiryDate);
        expiry.setHours(0, 0, 0, 0);
        const daysRemaining = Math.max(0, Math.ceil((expiry.getTime() - today.getTime()) / 86400000));
        const totalDays = (BILLING_MONTHS[service.billingCycle] || 1) * 30.44;
        const dailyRate = service.price / totalDays;
        return +Math.max(0, dailyRate * daysRemaining).toFixed(2);
    } catch {
        return 0;
    }
}

function daysRemaining(expiryDate: string): number {
    try {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const expiry = new Date(expiryDate);
        expiry.setHours(0, 0, 0, 0);
        return Math.max(0, Math.ceil((expiry.getTime() - today.getTime()) / 86400000));
    } catch { return 0; }
}

const UpgradeModal: React.FC<Props> = ({ service, clientId, clientName, onClose, onSubmitted }) => {
    const { convertPrice, currency } = useCurrency();
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [selectedProductId, setSelectedProductId] = useState('');
    const [selectedCycle, setSelectedCycle] = useState(service.billingCycle);
    const [reason, setReason] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const eligibleCycles = getEligibleCycles(service.billingCycle);
    const credit = calcProraCredit(service);
    const daysLeft = daysRemaining(service.expiryDate);

    useEffect(() => {
        get(ref(db, 'adminData/products')).then(snap => {
            const all: Product[] = snap.exists() ? Object.values(snap.val()) : [];
            setProducts(all.filter(p => p.status === 'active'));
            setLoading(false);
        }).catch(() => setLoading(false));
    }, []);

    const selectedProduct = products.find(p => p.id === selectedProductId);
    const newPrice = selectedProduct ? getPlanPrice(selectedProduct, selectedCycle) : 0;
    const amountDue = Math.max(0, +(newPrice - credit).toFixed(2));
    const isSamePlan = selectedProduct?.name === service.planName && selectedCycle === service.billingCycle;

    const fmt = (usd: number) => convertPrice(`$${usd.toFixed(2)}`);

    const handleSubmit = async () => {
        if (!selectedProductId) { setError('Please select a plan.'); return; }
        if (isSamePlan) { setError('This is already your current plan and billing term.'); return; }
        setSubmitting(true);
        setError('');
        try {
            const now = Date.now();
            const upgradeId = `upgrade_${now}`;
            const invoiceId = `inv_${now}`;

            const _rate = currency.rate > 1 ? currency.rate : 278.50;
            const convertToLocal = (n: number) => Math.round(n * _rate * 100) / 100;
            const localNewPrice = convertToLocal(newPrice);
            const localAmountDue = convertToLocal(amountDue);
            const localCredit = convertToLocal(credit);

            const invoicesSnap = await get(ref(db, 'adminData/invoices'));
            const existingCount = invoicesSnap.exists() ? Object.keys(invoicesSnap.val()).length : 0;
            const invoiceNumber = `INV-${String(existingCount + 1).padStart(4, '0')}`;

            const dueDate = new Date();
            dueDate.setDate(dueDate.getDate() + 7);

            const invoiceItems: Invoice['items'] = [
                { description: `${selectedProduct!.name} – ${BILLING_LABELS[selectedCycle]}`, amount: localNewPrice },
            ];
            if (credit > 0) {
                invoiceItems.push({ description: `Prorated credit: ${service.planName} (${daysLeft} day${daysLeft !== 1 ? 's' : ''} remaining)`, amount: -localCredit });
            }

            const invoice: Invoice = {
                id: invoiceId,
                invoiceNumber,
                clientId,
                clientName,
                items: invoiceItems,
                total: localAmountDue,
                status: 'unpaid',
                dueDate: dueDate.toISOString().split('T')[0],
                createdAt: now,
                notes: `Upgrade request: ${service.planName} → ${selectedProduct!.name} (${BILLING_LABELS[selectedCycle]}) for ${service.domain}`,
            };

            const req: UpgradeRequest = {
                id: upgradeId,
                serviceId: service.id,
                clientId,
                clientName,
                domain: service.domain,
                currentPlanName: service.planName,
                currentBillingCycle: service.billingCycle,
                currentPrice: service.price,
                newPlanName: selectedProduct!.name,
                newProductId: selectedProductId,
                newBillingCycle: selectedCycle,
                newPrice,
                amountDue,
                invoiceId,
                invoiceNumber,
                status: 'pending',
                requestedAt: now,
                ...(reason.trim() ? { reason: reason.trim() } : {}),
            };

            await set(ref(db, `adminData/invoices/${invoiceId}`), invoice);
            await set(ref(db, `adminData/upgradeRequests/${upgradeId}`), req);
            onSubmitted();
        } catch (err: any) {
            console.error('Upgrade submit error:', err);
            setError('Failed to submit request. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const canProceedStep1 = !!selectedProductId && !isSamePlan;
    const canProceedStep2 = !!selectedProductId && !isSamePlan;

    return (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-3 sm:p-6" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[95vh]" onClick={e => e.stopPropagation()}>

                <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-gray-100 flex-shrink-0">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center flex-shrink-0">
                            <i className="fas fa-arrow-up text-green-600"></i>
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-gray-800">Upgrade Plan</h2>
                            <p className="text-sm text-gray-500">{service.domain}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-4">
                        <div className="hidden sm:flex items-center gap-2 text-xs">
                            {[1, 2, 3].map(s => (
                                <React.Fragment key={s}>
                                    <div className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs border-2 transition-all ${step === s ? 'bg-green-600 border-green-600 text-white' : step > s ? 'bg-green-100 border-green-400 text-green-600' : 'bg-gray-100 border-gray-200 text-gray-400'}`}>
                                        {step > s ? <i className="fas fa-check text-[9px]"></i> : s}
                                    </div>
                                    {s < 3 && <div className={`w-8 h-0.5 ${step > s ? 'bg-green-400' : 'bg-gray-200'}`}></div>}
                                </React.Fragment>
                            ))}
                        </div>
                        <button onClick={onClose} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg flex-shrink-0">
                            <i className="fas fa-times"></i>
                        </button>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto px-6 py-5">

                    {step === 1 && (
                        <div className="space-y-5">
                            <div className="bg-gray-50 rounded-xl p-4 flex items-center justify-between">
                                <div>
                                    <p className="text-xs text-gray-400 uppercase font-bold tracking-wide mb-1">Current Plan</p>
                                    <p className="font-bold text-gray-800">{service.planName}</p>
                                    <p className="text-sm text-gray-500">{BILLING_LABELS[service.billingCycle] || service.billingCycle}</p>
                                </div>
                                <div className="text-right">
                                    <p className="font-bold text-gray-800 text-lg">{fmt(service.price)}</p>
                                    <p className="text-xs text-gray-400">{BILLING_SUFFIX[service.billingCycle] || ''}</p>
                                    {daysLeft > 0 && <p className="text-xs text-green-600 font-semibold mt-1">{daysLeft} days left</p>}
                                </div>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 block">Select New Plan</label>
                                {loading ? (
                                    <div className="flex items-center justify-center py-10">
                                        <i className="fas fa-spinner fa-spin text-primary text-2xl"></i>
                                    </div>
                                ) : products.length === 0 ? (
                                    <p className="text-sm text-gray-500 text-center py-6">No plans available.</p>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        {products.map(p => {
                                            const price = getPlanPrice(p, selectedCycle);
                                            const isSelected = selectedProductId === p.id;
                                            const isCurrent = p.name === service.planName;
                                            return (
                                                <button key={p.id} onClick={() => setSelectedProductId(p.id)}
                                                    className={`p-4 rounded-xl border-2 text-left transition-all ${isSelected ? 'border-green-400 bg-green-50 shadow-sm' : 'border-gray-200 hover:border-green-300 bg-white hover:shadow-sm'}`}>
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="flex items-start gap-2.5 min-w-0">
                                                            <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 ${isSelected ? 'border-green-500 bg-green-500' : 'border-gray-300'}`}>
                                                                {isSelected && <i className="fas fa-check text-white text-[9px]"></i>}
                                                            </div>
                                                            <div className="min-w-0">
                                                                <p className={`text-sm font-bold leading-tight ${isSelected ? 'text-green-800' : 'text-gray-800'}`}>{p.name}</p>
                                                                <p className="text-xs text-gray-400 capitalize mt-0.5">{p.type} Hosting</p>
                                                                {isCurrent && <span className="inline-block mt-1.5 text-[10px] bg-green-100 text-primary px-2 py-0.5 rounded-full font-semibold">Current Plan</span>}
                                                            </div>
                                                        </div>
                                                        <div className="text-right flex-shrink-0">
                                                            <p className={`text-base font-bold ${isSelected ? 'text-green-700' : 'text-gray-700'}`}>{fmt(price)}</p>
                                                            <p className="text-[11px] text-gray-400">{BILLING_SUFFIX[selectedCycle] || ''}</p>
                                                        </div>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {isSamePlan && (
                                <p className="text-amber-600 text-sm flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
                                    <i className="fas fa-exclamation-triangle"></i>
                                    This is already your current plan. Please select a different plan or billing term.
                                </p>
                            )}
                        </div>
                    )}

                    {step === 2 && (
                        <div className="space-y-5">
                            <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-xl bg-white border border-green-200 flex items-center justify-center flex-shrink-0`}>
                                    <i className="fas fa-cube text-green-600"></i>
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="font-bold text-green-800">{selectedProduct?.name}</p>
                                    <p className="text-xs text-green-600 capitalize">{selectedProduct?.type} Hosting</p>
                                </div>
                                <button onClick={() => setStep(1)} className="text-xs text-green-600 hover:underline flex-shrink-0">Change</button>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 block">Choose Billing Term</label>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                    {eligibleCycles.filter(cycle => {
                                        const price = selectedProduct ? getPlanPrice(selectedProduct, cycle) : 0;
                                        return price > 0 || cycle === service.billingCycle;
                                    }).map(cycle => {
                                        const price = selectedProduct ? getPlanPrice(selectedProduct, cycle) : 0;
                                        const isSelected = selectedCycle === cycle;
                                        const isCurrCycle = cycle === service.billingCycle;
                                        const months = BILLING_MONTHS[cycle] || 1;
                                        const monthlyEquiv = months > 1 ? (price / months) : null;
                                        return (
                                            <button key={cycle} onClick={() => setSelectedCycle(cycle as HostingService['billingCycle'])}
                                                className={`p-3 rounded-xl border-2 text-left transition-all ${isSelected ? 'border-green-400 bg-green-50' : 'border-gray-200 hover:border-green-200 bg-white'}`}>
                                                <p className={`text-sm font-bold leading-tight ${isSelected ? 'text-green-700' : 'text-gray-700'}`}>{BILLING_LABELS[cycle]}</p>
                                                <p className={`text-base font-extrabold mt-1 ${isSelected ? 'text-green-600' : 'text-gray-800'}`}>{fmt(price)}</p>
                                                {monthlyEquiv && <p className="text-[11px] text-gray-400 mt-0.5">{fmt(monthlyEquiv)}/mo</p>}
                                                {isCurrCycle && <span className="inline-block mt-1 text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">Current</span>}
                                                {(cycle === 'biennially' || cycle === 'triennially') && (
                                                    <span className="inline-block mt-1 text-[10px] bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full font-semibold">Save more</span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                                <p className="text-xs text-gray-400 mt-2.5 flex items-center gap-1.5">
                                    <i className="fas fa-lock text-gray-300"></i>
                                    Billing terms cannot be downgraded.
                                </p>
                            </div>
                        </div>
                    )}

                    {step === 3 && selectedProduct && (
                        <div className="space-y-5">
                            <div className="rounded-xl border border-gray-200 overflow-hidden">
                                <div className="bg-gray-50 px-4 py-3 border-b border-gray-200">
                                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Order Summary</p>
                                </div>
                                <div className="divide-y divide-gray-100">
                                    <div className="px-4 py-3 flex items-center justify-between text-sm">
                                        <span className="text-gray-500">New plan</span>
                                        <span className="font-semibold text-gray-800">{selectedProduct.name}</span>
                                    </div>
                                    <div className="px-4 py-3 flex items-center justify-between text-sm">
                                        <span className="text-gray-500">Billing term</span>
                                        <span className="font-semibold text-gray-800">{BILLING_LABELS[selectedCycle]}</span>
                                    </div>
                                    <div className="px-4 py-3 flex items-center justify-between text-sm">
                                        <span className="text-gray-500">New plan price</span>
                                        <span className="font-semibold text-gray-800">{fmt(newPrice)} <span className="text-gray-400 font-normal">{BILLING_SUFFIX[selectedCycle]}</span></span>
                                    </div>
                                </div>
                            </div>

                            <div className="rounded-xl border border-primary/20 bg-green-50 overflow-hidden">
                                <div className="bg-green-100 px-4 py-3 border-b border-green-200 flex items-center gap-2">
                                    <i className="fas fa-percentage text-primary text-xs"></i>
                                    <p className="text-xs font-bold text-secondary uppercase tracking-wider">Prorated Credit</p>
                                </div>
                                <div className="px-4 py-3 space-y-2 text-sm">
                                    <div className="flex items-center justify-between">
                                        <span className="text-secondary">Days remaining on current plan</span>
                                        <span className="font-semibold text-secondary">{daysLeft} day{daysLeft !== 1 ? 's' : ''}</span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-secondary">Current plan paid</span>
                                        <span className="font-semibold text-secondary">{fmt(service.price)} {BILLING_SUFFIX[service.billingCycle]}</span>
                                    </div>
                                    <div className="flex items-center justify-between pt-2 border-t border-green-200">
                                        <span className="font-bold text-secondary">Unused balance credit</span>
                                        <span className="font-bold text-primary">− {fmt(credit)}</span>
                                    </div>
                                </div>
                            </div>

                            <div className="rounded-xl border-2 border-green-400 bg-green-50 px-4 py-4 flex items-center justify-between">
                                <div>
                                    <p className="text-xs font-bold text-green-700 uppercase tracking-wider">Total Due Today</p>
                                    <p className="text-xs text-green-600 mt-0.5">{amountDue <= 0 ? 'Credit covers the full upgrade cost' : 'After applying prorated credit'}</p>
                                </div>
                                <p className="text-2xl font-extrabold text-green-700">{amountDue <= 0 ? fmt(0) : fmt(amountDue)}</p>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Reason / Notes <span className="font-normal normal-case text-gray-400">(optional)</span></label>
                                <textarea value={reason} onChange={e => setReason(e.target.value)}
                                    rows={2} placeholder="Tell us why you want to upgrade or any notes for our team..."
                                    className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-green-400/20 focus:border-green-400 resize-none bg-gray-50 focus:bg-white transition-all"
                                />
                            </div>

                            <div className="bg-green-50 border border-green-200 rounded-xl p-3.5 flex items-start gap-2.5">
                                <i className="fas fa-file-invoice-dollar text-primary mt-0.5 flex-shrink-0 text-sm"></i>
                                <div className="text-xs text-secondary space-y-1">
                                    <p className="font-semibold">An invoice will be auto-generated for {amountDue <= 0 ? 'Rs 0 (credit covers full amount)' : fmt(amountDue)}.</p>
                                    <p>Once you pay the invoice, our team will apply the upgrade and update your cPanel package automatically. Your current service continues uninterrupted until then.</p>
                                </div>
                            </div>

                            {error && (
                                <p className="text-red-500 text-sm flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">
                                    <i className="fas fa-exclamation-circle flex-shrink-0"></i>{error}
                                </p>
                            )}
                        </div>
                    )}
                </div>

                <div className="px-6 py-4 border-t border-gray-100 flex gap-3 flex-shrink-0">
                    {step === 1 && (
                        <>
                            <button onClick={onClose} className="flex-1 sm:flex-none sm:px-6 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors">
                                Cancel
                            </button>
                            <button onClick={() => setStep(2)} disabled={!canProceedStep1}
                                className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-40 flex items-center justify-center gap-2">
                                Next: Billing Term <i className="fas fa-arrow-right text-xs"></i>
                            </button>
                        </>
                    )}
                    {step === 2 && (
                        <>
                            <button onClick={() => setStep(1)} className="flex-none px-4 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors flex items-center gap-2">
                                <i className="fas fa-arrow-left text-xs"></i> Back
                            </button>
                            <button onClick={() => setStep(3)} disabled={!canProceedStep2}
                                className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-40 flex items-center justify-center gap-2">
                                Next: Review Order <i className="fas fa-arrow-right text-xs"></i>
                            </button>
                        </>
                    )}
                    {step === 3 && (
                        <>
                            <button onClick={() => setStep(2)} disabled={submitting} className="flex-none px-4 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors flex items-center gap-2 disabled:opacity-50">
                                <i className="fas fa-arrow-left text-xs"></i> Back
                            </button>
                            <button onClick={handleSubmit} disabled={submitting}
                                className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                {submitting
                                    ? <><i className="fas fa-spinner fa-spin"></i>Submitting…</>
                                    : <><i className="fas fa-paper-plane"></i>Submit Upgrade Request</>}
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default UpgradeModal;

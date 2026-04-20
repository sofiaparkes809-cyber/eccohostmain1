import React, { useState, useEffect } from 'react';
import { db } from '../../firebaseConfig';
import { ref, get, set } from 'firebase/database';
import { useCurrency } from '../../context/CurrencyContext';

interface Props {
    service: any;
    clientId: string;
    clientName: string;
    onClose: () => void;
    onSubmitted: () => void;
}

const BILLING_LABELS: Record<string, string> = {
    monthly:         'Monthly',
    quarterly:       'Quarterly (3 mo)',
    'semi-annually': 'Semi-Annual (6 mo)',
    annually:        'Annually (1 year)',
    biennially:      'Biannually (2 years)',
    triennially:     'Triannually (3 years)',
};

const BILLING_MONTHS: Record<string, number> = {
    monthly: 1, quarterly: 3, 'semi-annually': 6,
    annually: 12, biennially: 24, triennially: 36,
};

const BILLING_SUFFIX: Record<string, string> = {
    monthly: '/mo', quarterly: '/3 mo', 'semi-annually': '/6 mo',
    annually: '/yr', biennially: '/2 yr', triennially: '/3 yr',
};

const BILLING_HIERARCHY = ['monthly', 'quarterly', 'semi-annually', 'annually', 'biennially', 'triennially'];

function getEligibleCycles(currentCycle: string): string[] {
    const idx = BILLING_HIERARCHY.indexOf(currentCycle);
    return idx === -1 ? BILLING_HIERARCHY : BILLING_HIERARCHY.slice(idx);
}

function getPkgPrice(pkg: any, cycle: string): number {
    if (cycle === 'monthly')        return pkg.priceMonthly || 0;
    if (cycle === 'quarterly')      return pkg.priceMonthly ? +(pkg.priceMonthly * 3).toFixed(2) : 0;
    if (cycle === 'semi-annually')  return pkg.priceYearly  ? +(pkg.priceYearly  / 2).toFixed(2) : 0;
    if (cycle === 'annually')       return pkg.priceYearly  || 0;
    if (cycle === 'biennially')     return pkg.priceYearly  ? +(pkg.priceYearly  * 2).toFixed(2) : 0;
    if (cycle === 'triennially')    return pkg.priceYearly  ? +(pkg.priceYearly  * 3).toFixed(2) : 0;
    return 0;
}

function calcProraCredit(service: any): number {
    try {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const expiry = new Date(service.expiryDate); expiry.setHours(0, 0, 0, 0);
        const daysRemaining = Math.max(0, Math.ceil((expiry.getTime() - today.getTime()) / 86400000));
        const totalDays = (BILLING_MONTHS[service.billingCycle] || 1) * 30.44;
        const dailyRate = (service.price || 0) / totalDays;
        return +Math.max(0, dailyRate * daysRemaining).toFixed(2);
    } catch { return 0; }
}

function daysRemaining(expiryDate: string): number {
    try {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const expiry = new Date(expiryDate); expiry.setHours(0, 0, 0, 0);
        return Math.max(0, Math.ceil((expiry.getTime() - today.getTime()) / 86400000));
    } catch { return 0; }
}

const WpUpgradeModal: React.FC<Props> = ({ service, clientId, clientName, onClose, onSubmitted }) => {
    const { convertPrice, currency } = useCurrency();
    const [packages, setPackages] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [selectedPkgId, setSelectedPkgId] = useState('');
    const [selectedCycle, setSelectedCycle] = useState<string>(service.billingCycle || 'monthly');
    const [reason, setReason] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const credit = calcProraCredit(service);
    const daysLeft = daysRemaining(service.expiryDate);

    useEffect(() => {
        get(ref(db, 'adminData/wpHostingPackages')).then(snap => {
            const pkgs: any[] = [];
            snap.forEach(c => { const v = c.val(); if (v.visible !== false) pkgs.push({ id: c.key, ...v }); });
            setPackages(pkgs);
            setLoading(false);
        }).catch(() => setLoading(false));
    }, []);

    const selectedPkg = packages.find(p => p.id === selectedPkgId);
    const newPrice = selectedPkg ? getPkgPrice(selectedPkg, selectedCycle) : 0;
    const amountDue = Math.max(0, +(newPrice - credit).toFixed(2));
    const isSamePlan = selectedPkg?.name === service.planName && selectedCycle === service.billingCycle;

    const fmt = (usd: number) => convertPrice(`$${usd.toFixed(2)}`);

    const handleSubmit = async () => {
        if (!selectedPkgId) { setError('Please select a plan.'); return; }
        if (isSamePlan) { setError('This is already your current plan and billing term.'); return; }
        setSubmitting(true);
        setError('');
        try {
            const now = Date.now();
            const upgradeId = `upgrade_${now}`;
            const invoiceId = `inv_${now}`;

            const _rate = currency.rate > 1 ? currency.rate : 278.50;
            const toLocal = (n: number) => Math.round(n * _rate * 100) / 100;

            const invSnap = await get(ref(db, 'adminData/invoices'));
            const existingCount = invSnap.exists() ? Object.keys(invSnap.val()).length : 0;
            const invoiceNumber = `INV-${String(existingCount + 1).padStart(4, '0')}`;

            const dueDate = new Date();
            dueDate.setDate(dueDate.getDate() + 7);

            const invoiceItems: any[] = [
                { description: `${selectedPkg!.name} WordPress Hosting – ${BILLING_LABELS[selectedCycle]}`, amount: toLocal(newPrice) },
            ];
            if (credit > 0) {
                invoiceItems.push({ description: `Prorated credit: ${service.planName} (${daysLeft} day${daysLeft !== 1 ? 's' : ''} remaining)`, amount: -toLocal(credit) });
            }

            const invoice = {
                id: invoiceId,
                invoiceNumber,
                clientId,
                clientName,
                items: invoiceItems,
                total: toLocal(amountDue),
                status: 'unpaid',
                dueDate: dueDate.toISOString().split('T')[0],
                createdAt: now,
                notes: `WP Hosting upgrade: ${service.planName} → ${selectedPkg!.name} (${BILLING_LABELS[selectedCycle]})`,
            };

            const upgradeReq = {
                id: upgradeId,
                serviceId: service.id,
                serviceType: 'wp-hosting',
                clientId,
                clientName,
                domain: service.domain || '',
                currentPlanName: service.planName,
                currentBillingCycle: service.billingCycle,
                currentPrice: service.price,
                newPlanName: selectedPkg!.name,
                newProductId: selectedPkgId,
                newWpPackageId: selectedPkgId,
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
            await set(ref(db, `adminData/upgradeRequests/${upgradeId}`), upgradeReq);
            onSubmitted();
        } catch (err: any) {
            setError('Failed to submit request. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const eligibleCycles = getEligibleCycles(service.billingCycle || 'monthly');
    const canProceed = !!selectedPkgId && !isSamePlan;

    return (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-3 sm:p-6" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[95vh]" onClick={e => e.stopPropagation()}>

                <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-gray-100 flex-shrink-0">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center flex-shrink-0">
                            <i className="fab fa-wordpress text-primary text-lg"></i>
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-gray-800">Upgrade WordPress Hosting</h2>
                            <p className="text-sm text-gray-500">Current: {service.planName}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-4">
                        <div className="hidden sm:flex items-center gap-2 text-xs">
                            {[1, 2, 3].map(s => (
                                <React.Fragment key={s}>
                                    <div className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs border-2 transition-all ${step === s ? 'bg-primary border-primary text-white' : step > s ? 'bg-green-100 border-primary text-primary' : 'bg-gray-100 border-gray-200 text-gray-400'}`}>
                                        {step > s ? <i className="fas fa-check text-[9px]"></i> : s}
                                    </div>
                                    {s < 3 && <div className={`w-8 h-0.5 ${step > s ? 'bg-primary' : 'bg-gray-200'}`}></div>}
                                </React.Fragment>
                            ))}
                        </div>
                        <button onClick={onClose} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg">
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
                                    <p className="font-bold text-gray-800 text-lg">{fmt(service.price || 0)}</p>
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
                                ) : packages.length === 0 ? (
                                    <p className="text-sm text-gray-500 text-center py-6">No plans available.</p>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        {packages.map(p => {
                                            const price = getPkgPrice(p, selectedCycle);
                                            const isSelected = selectedPkgId === p.id;
                                            const isCurrent = p.name === service.planName;
                                            return (
                                                <button key={p.id} onClick={() => setSelectedPkgId(p.id)}
                                                    className={`p-4 rounded-xl border-2 text-left transition-all ${isSelected ? 'border-primary bg-green-50 shadow-sm' : 'border-gray-200 hover:border-primary/30 bg-white hover:shadow-sm'}`}>
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="flex items-start gap-2.5 min-w-0">
                                                            <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 ${isSelected ? 'border-primary bg-primary' : 'border-gray-300'}`}>
                                                                {isSelected && <i className="fas fa-check text-white text-[9px]"></i>}
                                                            </div>
                                                            <div className="min-w-0">
                                                                <p className={`text-sm font-bold leading-tight ${isSelected ? 'text-secondary' : 'text-gray-800'}`}>{p.name}</p>
                                                                <p className="text-xs text-gray-400 mt-0.5">{p.sites} site{p.sites !== 1 ? 's' : ''} · {p.diskGB}GB disk</p>
                                                                {isCurrent && <span className="inline-block mt-1.5 text-[10px] bg-green-100 text-primary px-2 py-0.5 rounded-full font-semibold">Current Plan</span>}
                                                            </div>
                                                        </div>
                                                        <div className="text-right flex-shrink-0">
                                                            <p className={`text-base font-bold ${isSelected ? 'text-primary' : 'text-gray-700'}`}>{fmt(price)}</p>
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
                                <div className="w-10 h-10 rounded-xl bg-white border border-green-200 flex items-center justify-center flex-shrink-0">
                                    <i className="fab fa-wordpress text-primary"></i>
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="font-bold text-secondary">{selectedPkg?.name}</p>
                                    <p className="text-xs text-primary">{selectedPkg?.sites} sites · {selectedPkg?.diskGB}GB disk</p>
                                </div>
                                <button onClick={() => setStep(1)} className="text-xs text-primary hover:underline flex-shrink-0">Change</button>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 block">Choose Billing Term</label>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                    {eligibleCycles.map(cycle => {
                                        const price = selectedPkg ? getPkgPrice(selectedPkg, cycle) : 0;
                                        const isSelected = selectedCycle === cycle;
                                        const isCurrCycle = cycle === service.billingCycle;
                                        const months = BILLING_MONTHS[cycle] || 1;
                                        const monthlyEquiv = months > 1 ? (price / months) : null;
                                        return (
                                            <button key={cycle} onClick={() => setSelectedCycle(cycle)}
                                                className={`p-3 rounded-xl border-2 text-left transition-all ${isSelected ? 'border-primary bg-green-50' : 'border-gray-200 hover:border-primary/20 bg-white'}`}>
                                                <p className={`text-sm font-bold leading-tight ${isSelected ? 'text-secondary' : 'text-gray-700'}`}>{BILLING_LABELS[cycle]}</p>
                                                <p className={`text-base font-extrabold mt-1 ${isSelected ? 'text-primary' : 'text-gray-800'}`}>{fmt(price)}</p>
                                                {monthlyEquiv && <p className="text-[11px] text-gray-400 mt-0.5">{fmt(monthlyEquiv)}/mo</p>}
                                                <p className="text-[11px] text-gray-400 mt-0.5">{BILLING_SUFFIX[cycle]}</p>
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

                    {step === 3 && selectedPkg && (
                        <div className="space-y-5">
                            <div className="rounded-xl border border-gray-200 overflow-hidden">
                                <div className="bg-gray-50 px-4 py-3 border-b border-gray-200">
                                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Order Summary</p>
                                </div>
                                <div className="divide-y divide-gray-100">
                                    <div className="px-4 py-3 flex items-center justify-between text-sm">
                                        <span className="text-gray-500">New plan</span>
                                        <span className="font-semibold text-gray-800">{selectedPkg.name}</span>
                                    </div>
                                    <div className="px-4 py-3 flex items-center justify-between text-sm">
                                        <span className="text-gray-500">Sites included</span>
                                        <span className="font-semibold text-gray-800">{selectedPkg.sites}</span>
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

                            {credit > 0 && (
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
                                        <div className="flex items-center justify-between pt-2 border-t border-green-200">
                                            <span className="font-bold text-secondary">Unused balance credit</span>
                                            <span className="font-bold text-primary">− {fmt(credit)}</span>
                                        </div>
                                    </div>
                                </div>
                            )}

                            <div className="rounded-xl border-2 border-primary bg-green-50 px-4 py-4 flex items-center justify-between">
                                <div>
                                    <p className="text-xs font-bold text-secondary uppercase tracking-wider">Total Due Today</p>
                                    <p className="text-xs text-primary mt-0.5">{amountDue <= 0 ? 'Credit covers the full upgrade cost' : 'After applying prorated credit'}</p>
                                </div>
                                <p className="text-2xl font-extrabold text-primary">{amountDue <= 0 ? fmt(0) : fmt(amountDue)}</p>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Reason / Notes <span className="font-normal normal-case text-gray-400">(optional)</span></label>
                                <textarea value={reason} onChange={e => setReason(e.target.value)}
                                    rows={2} placeholder="Any notes for our team..."
                                    className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none bg-gray-50 focus:bg-white transition-all"
                                />
                            </div>

                            <div className="bg-green-50 border border-green-200 rounded-xl p-3.5 flex items-start gap-2.5">
                                <i className="fas fa-file-invoice-dollar text-primary mt-0.5 flex-shrink-0 text-sm"></i>
                                <div className="text-xs text-secondary space-y-1">
                                    <p className="font-semibold">An invoice will be generated for {amountDue <= 0 ? 'Rs 0 (credit covers full amount)' : fmt(amountDue)}.</p>
                                    <p>Once our team verifies payment, we'll apply the upgrade — you'll be able to add more sites immediately.</p>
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
                            <button onClick={onClose} className="flex-1 sm:flex-none sm:px-6 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50">Cancel</button>
                            <button onClick={() => setStep(2)} disabled={!canProceed}
                                className="flex-1 bg-primary hover:bg-primaryDark text-white py-2.5 rounded-xl text-sm font-bold disabled:opacity-40 flex items-center justify-center gap-2">
                                Next: Billing Term <i className="fas fa-arrow-right text-xs"></i>
                            </button>
                        </>
                    )}
                    {step === 2 && (
                        <>
                            <button onClick={() => setStep(1)} className="flex-none px-4 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 flex items-center gap-2">
                                <i className="fas fa-arrow-left text-xs"></i> Back
                            </button>
                            <button onClick={() => setStep(3)} disabled={!canProceed}
                                className="flex-1 bg-primary hover:bg-primaryDark text-white py-2.5 rounded-xl text-sm font-bold disabled:opacity-40 flex items-center justify-center gap-2">
                                Next: Review Order <i className="fas fa-arrow-right text-xs"></i>
                            </button>
                        </>
                    )}
                    {step === 3 && (
                        <>
                            <button onClick={() => setStep(2)} disabled={submitting} className="flex-none px-4 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 flex items-center gap-2 disabled:opacity-50">
                                <i className="fas fa-arrow-left text-xs"></i> Back
                            </button>
                            <button onClick={handleSubmit} disabled={submitting}
                                className="flex-1 bg-primary hover:bg-primaryDark text-white py-2.5 rounded-xl text-sm font-bold disabled:opacity-50 flex items-center justify-center gap-2">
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

export default WpUpgradeModal;

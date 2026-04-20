import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, get } from 'firebase/database';
import { UpgradeRequest, HostingService } from '../../types';
import { adminHeaders } from '../../utils/adminApi';

const BILLING_LABELS: Record<string, string> = {
    monthly: 'Monthly', quarterly: 'Quarterly (3 mo)', 'semi-annually': 'Semi-Annual (6 mo)',
    annually: 'Annual (1 yr)', biennially: 'Biennial (2 yr)', triennially: 'Triennial (3 yr)',
};

const BILLING_MONTHS: Record<string, number> = {
    monthly: 1, quarterly: 3, 'semi-annually': 6,
    annually: 12, biennially: 24, triennially: 36,
};

const STATUS_STYLES: Record<UpgradeRequest['status'], string> = {
    pending:  'bg-yellow-100 text-yellow-700',
    approved: 'bg-green-100 text-green-700',
    rejected: 'bg-red-100 text-red-700',
};

async function callChangePackage(username: string, packageName: string): Promise<{ success: boolean; error?: string }> {
    try {
        const res = await fetch('/api/whm/changepackage', {
            method: 'POST',
            headers: adminHeaders(),
            body: JSON.stringify({ username, packageName }),
        });
        return await res.json();
    } catch (err: any) {
        return { success: false, error: err.message };
    }
}

const UpgradeManager: React.FC = () => {
    const [requests, setRequests] = useState<UpgradeRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState<'all' | UpgradeRequest['status']>('pending');
    const [processingId, setProcessingId] = useState<string | null>(null);
    const [rejectModal, setRejectModal] = useState<UpgradeRequest | null>(null);
    const [rejectNotes, setRejectNotes] = useState('');
    const [rejecting, setRejecting] = useState(false);
    const [whmResults, setWhmResults] = useState<Record<string, { success: boolean; msg: string }>>({});

    useEffect(() => {
        const unsub = onValue(ref(db, 'adminData/upgradeRequests'), snap => {
            const data: UpgradeRequest[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => b.requestedAt - a.requestedAt);
            setRequests(data);
            setLoading(false);
        }, () => setLoading(false));
        return () => unsub();
    }, []);

    const filtered = filter === 'all' ? requests : requests.filter(r => r.status === filter);
    const pendingCount = requests.filter(r => r.status === 'pending').length;

    const handleApprove = async (req: UpgradeRequest) => {
        if (!window.confirm(`Approve upgrade for ${req.clientName} (${req.domain})?\n\nNew plan: ${req.newPlanName} — ${BILLING_LABELS[req.newBillingCycle] || req.newBillingCycle}`)) return;
        setProcessingId(req.id);
        try {
            const now = Date.now();
            const months = BILLING_MONTHS[req.newBillingCycle] ?? 12;
            const newExpiry = new Date();
            newExpiry.setMonth(newExpiry.getMonth() + months);

            // ── WP Hosting upgrade ─────────────────────────────────────────────
            if ((req as any).serviceType === 'wp-hosting') {
                const serviceSnap = await get(ref(db, `adminData/services/${req.serviceId}`));
                if (!serviceSnap.exists()) { alert('Service not found.'); return; }
                const service = serviceSnap.val();
                await set(ref(db, `adminData/services/${req.serviceId}`), {
                    ...service,
                    planName: req.newPlanName,
                    billingCycle: req.newBillingCycle,
                    price: req.newPrice,
                    wpPackageId: (req as any).newWpPackageId || req.newProductId,
                    expiryDate: newExpiry.toISOString().split('T')[0],
                    notes: [service.notes, `[WP Hosting upgraded from ${req.currentPlanName} → ${req.newPlanName} on ${new Date().toLocaleDateString()}]`].filter(Boolean).join('\n'),
                });
                const approvedReq: UpgradeRequest = { ...req, status: 'approved', processedAt: now };
                await set(ref(db, `adminData/upgradeRequests/${req.id}`), approvedReq);
                setRequests(prev => prev.map(r => r.id === req.id ? approvedReq : r));
                setFilter('approved');
                if (req.invoiceId) {
                    await set(ref(db, `adminData/invoices/${req.invoiceId}/status`), 'paid');
                    await set(ref(db, `adminData/invoices/${req.invoiceId}/paidDate`), new Date().toISOString().split('T')[0]);
                }
                setWhmResults(prev => ({ ...prev, [req.id]: { success: true, msg: `WP Hosting package updated to "${req.newPlanName}". Client can now add more sites.` } }));
                return;
            }

            // ── Standard cPanel / shared hosting upgrade ───────────────────────
            const [serviceSnap, newProdSnap] = await Promise.all([
                get(ref(db, `adminData/services/${req.serviceId}`)),
                get(ref(db, `adminData/products/${req.newProductId}`)),
            ]);
            if (!serviceSnap.exists()) {
                alert('Service not found. It may have been deleted.');
                return;
            }
            const service: HostingService = serviceSnap.val();
            const whmPkg = newProdSnap.exists() ? (newProdSnap.val().whmPackage || '') : '';

            // Auto-detect reseller from plan name OR WHM package name
            const resellerPattern = /reseller|^r\d/i;
            const newIsReseller = resellerPattern.test(req.newPlanName) || resellerPattern.test(whmPkg);

            await set(ref(db, `adminData/services/${req.serviceId}`), {
                ...service,
                planName: req.newPlanName,
                billingCycle: req.newBillingCycle,
                price: req.newPrice,
                productId: req.newProductId,
                whmPackage: whmPkg || service.whmPackage || '',
                expiryDate: newExpiry.toISOString().split('T')[0],
                isReseller: newIsReseller,
                notes: [service.notes, `[Upgraded from ${req.currentPlanName} (${req.currentBillingCycle}) to ${req.newPlanName} (${req.newBillingCycle}) on ${new Date().toLocaleDateString()}]`].filter(Boolean).join('\n'),
            });

            const approvedReq: UpgradeRequest = { ...req, status: 'approved', processedAt: now };
            await set(ref(db, `adminData/upgradeRequests/${req.id}`), approvedReq);
            setRequests(prev => prev.map(r => r.id === req.id ? approvedReq : r));
            setFilter('approved');

            if (req.invoiceId) {
                await set(ref(db, `adminData/invoices/${req.invoiceId}/status`), 'paid');
                await set(ref(db, `adminData/invoices/${req.invoiceId}/paidDate`), new Date().toISOString().split('T')[0]);
            }

            if (service.cpanelUsername && service.cpanelProvisioned) {
                if (whmPkg) {
                    const whmRes = await callChangePackage(service.cpanelUsername, whmPkg);
                    setWhmResults(prev => ({
                        ...prev,
                        [req.id]: whmRes.success
                            ? { success: true, msg: `WHM package changed to "${whmPkg}" successfully.${newIsReseller ? ' Client now has WHM (reseller) access.' : ''}` }
                            : { success: false, msg: `Package updated in DB but WHM error: ${whmRes.error}` },
                    }));
                } else {
                    setWhmResults(prev => ({ ...prev, [req.id]: { success: true, msg: 'DB updated. No WHM package name set on product — skipped cPanel change.' } }));
                }
            } else {
                setWhmResults(prev => ({ ...prev, [req.id]: { success: true, msg: 'DB updated. No cPanel account provisioned yet — skipped WHM change.' } }));
            }
        } catch (err: any) {
            alert('Failed to approve upgrade: ' + (err?.message || 'Unknown error'));
        } finally {
            setProcessingId(null);
        }
    };

    const handleReject = async () => {
        if (!rejectModal) return;
        setRejecting(true);
        try {
            const rejectedReq: UpgradeRequest = {
                ...rejectModal,
                status: 'rejected',
                processedAt: Date.now(),
                ...(rejectNotes.trim() ? { adminNotes: rejectNotes.trim() } : {}),
            };
            await set(ref(db, `adminData/upgradeRequests/${rejectModal.id}`), rejectedReq);

            // Immediately update local state so the card moves — don't wait for onValue
            setRequests(prev => prev.map(r => r.id === rejectModal.id ? rejectedReq : r));
            // Switch filter to 'rejected' so the user can see where it moved
            setFilter('rejected');
            setRejectModal(null);
            setRejectNotes('');
        } catch (err: any) {
            alert('Failed to reject: ' + (err?.message || 'Unknown error'));
        } finally {
            setRejecting(false);
        }
    };

    if (loading) return (
        <div className="flex items-center justify-center h-48">
            <i className="fas fa-spinner fa-spin text-2xl text-primary"></i>
        </div>
    );

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold text-gray-800">Upgrade Requests</h2>
                    <p className="text-sm text-gray-500 mt-0.5">
                        {pendingCount > 0 ? <span className="text-yellow-600 font-semibold">{pendingCount} pending</span> : 'No pending requests'}
                    </p>
                </div>
                <div className="flex gap-2 flex-wrap">
                    {(['all', 'pending', 'approved', 'rejected'] as const).map(f => (
                        <button key={f} onClick={() => setFilter(f)}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all capitalize ${filter === f ? 'bg-primary text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary hover:text-primary'}`}>
                            {f} {f !== 'all' && <span className="opacity-60">({requests.filter(r => r.status === f).length})</span>}
                        </button>
                    ))}
                </div>
            </div>

            {filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-100 p-14 text-center">
                    <i className="fas fa-arrow-up text-4xl text-gray-200 mb-4 block"></i>
                    <p className="font-semibold text-gray-500">No upgrade requests</p>
                    <p className="text-sm text-gray-400 mt-1">Client upgrade requests will appear here</p>
                </div>
            ) : (
                <div className="space-y-4">
                    {filtered.map(req => (
                        <div key={req.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                            <div className="p-5">
                                <div className="flex items-start justify-between gap-3 mb-4">
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <p className="font-bold text-gray-800">{req.clientName}</p>
                                            <span className={`text-xs font-bold px-2 py-0.5 rounded-full capitalize ${STATUS_STYLES[req.status]}`}>{req.status}</span>
                                        </div>
                                        <p className="text-sm text-gray-500">{req.domain}</p>
                                    </div>
                                    <p className="text-xs text-gray-400 flex-shrink-0">{new Date(req.requestedAt).toLocaleDateString()}</p>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                                    <div className="bg-gray-50 rounded-xl p-4">
                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">Current</p>
                                        <p className="font-semibold text-gray-800">{req.currentPlanName}</p>
                                        <p className="text-sm text-gray-500">{BILLING_LABELS[req.currentBillingCycle] || req.currentBillingCycle}</p>
                                        <p className="text-sm font-bold text-gray-700 mt-1">${req.currentPrice.toFixed(2)}</p>
                                    </div>
                                    <div className="bg-green-50 rounded-xl p-4">
                                        <p className="text-xs font-bold text-green-600 uppercase tracking-wide mb-2">Requested</p>
                                        <p className="font-semibold text-gray-800">{req.newPlanName}</p>
                                        <p className="text-sm text-gray-500">{BILLING_LABELS[req.newBillingCycle] || req.newBillingCycle}</p>
                                        <p className="text-sm font-bold text-green-600 mt-1">${req.newPrice.toFixed(2)}</p>
                                    </div>
                                </div>

                                {req.amountDue !== undefined && (
                                    <div className="mb-4 flex items-center justify-between bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-sm">
                                        <div className="flex items-center gap-2 text-blue-700">
                                            <i className="fas fa-file-invoice-dollar"></i>
                                            <span>Invoice {req.invoiceNumber || ''}</span>
                                        </div>
                                        <span className="font-bold text-blue-800">${req.amountDue.toFixed(2)} due</span>
                                    </div>
                                )}

                                {req.reason && (
                                    <div className="mb-4 p-3 bg-gray-50 rounded-xl text-sm text-gray-600">
                                        <span className="font-semibold text-gray-500">Reason: </span>{req.reason}
                                    </div>
                                )}

                                {req.adminNotes && (
                                    <div className="mb-4 p-3 bg-red-50 rounded-xl text-sm text-red-600">
                                        <span className="font-semibold">Admin note: </span>{req.adminNotes}
                                    </div>
                                )}

                                {whmResults[req.id] && (
                                    <div className={`mb-4 p-3 rounded-xl text-sm flex items-start gap-2 ${whmResults[req.id].success ? 'bg-green-50 text-green-700' : 'bg-orange-50 text-orange-700'}`}>
                                        <i className={`fas ${whmResults[req.id].success ? 'fa-check-circle' : 'fa-exclamation-triangle'} flex-shrink-0 mt-0.5`}></i>
                                        <span>{whmResults[req.id].msg}</span>
                                    </div>
                                )}

                                {req.processedAt && (
                                    <p className="text-xs text-gray-400 mb-3">Processed: {new Date(req.processedAt).toLocaleDateString()}</p>
                                )}

                                {req.status === 'pending' && (
                                    <div className="flex gap-2 pt-3 border-t border-gray-100">
                                        <button onClick={() => handleApprove(req)} disabled={processingId === req.id}
                                            className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                            {processingId === req.id
                                                ? <><i className="fas fa-spinner fa-spin"></i>Processing…</>
                                                : <><i className="fas fa-check"></i>Approve &amp; Apply</>}
                                        </button>
                                        <button onClick={() => { setRejectModal(req); setRejectNotes(''); }} disabled={processingId === req.id}
                                            className="flex-1 border border-red-200 text-red-600 hover:bg-red-50 py-2 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                            <i className="fas fa-times"></i>Reject
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {rejectModal && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !rejecting && setRejectModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-3 mb-5">
                            <div className="w-10 h-10 bg-red-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                <i className="fas fa-times text-red-500"></i>
                            </div>
                            <div>
                                <h3 className="font-bold text-gray-800">Reject Upgrade Request</h3>
                                <p className="text-sm text-gray-500">{rejectModal.clientName} — {rejectModal.domain}</p>
                            </div>
                        </div>
                        <div className="mb-5">
                            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Rejection Note (optional)</label>
                            <textarea value={rejectNotes} onChange={e => setRejectNotes(e.target.value)} rows={3}
                                placeholder="Explain why this upgrade request is being rejected..."
                                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-red-400/20 focus:border-red-400 resize-none bg-gray-50 focus:bg-white transition-all"
                            />
                        </div>
                        <div className="flex gap-3">
                            <button onClick={() => setRejectModal(null)} disabled={rejecting}
                                className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                Back
                            </button>
                            <button onClick={handleReject} disabled={rejecting}
                                className="flex-1 bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                {rejecting ? <><i className="fas fa-spinner fa-spin"></i>Rejecting…</> : <><i className="fas fa-times"></i>Reject Request</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default UpgradeManager;

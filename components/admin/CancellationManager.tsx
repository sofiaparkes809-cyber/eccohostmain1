import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, get } from 'firebase/database';
import { CancellationRequest, HostingService, Domain } from '../../types';
import { adminHeaders } from '../../utils/adminApi';

const STATUS_STYLES: Record<CancellationRequest['status'], string> = {
    pending: 'bg-yellow-100 text-yellow-700',
    processed: 'bg-green-100 text-green-700',
    cancelled: 'bg-gray-100 text-gray-500',
};

const CancellationManager: React.FC = () => {
    const [requests, setRequests] = useState<CancellationRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState<'all' | CancellationRequest['status']>('pending');
    const [processing, setProcessing] = useState<string | null>(null);
    const [panelReq, setPanelReq] = useState<CancellationRequest | null>(null);
    const [terminateCpanel, setTerminateCpanel] = useState(false);
    const [notes, setNotes] = useState('');

    useEffect(() => {
        const unsub = onValue(ref(db, 'adminData/cancellationRequests'), snap => {
            const data: CancellationRequest[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => b.requestedAt - a.requestedAt);
            setRequests(data);
            setLoading(false);
        }, () => { setLoading(false); });
        return () => unsub();
    }, []);

    const openPanel = (req: CancellationRequest) => {
        setPanelReq(req);
        setTerminateCpanel(!!req.cpanelUsername);
        setNotes('');
    };

    const handleProcess = async () => {
        if (!panelReq) return;
        if (!window.confirm(`Process this cancellation for "${panelReq.domain}"?\n\nThis will set the service status to Cancelled${terminateCpanel && panelReq.cpanelUsername ? ` and terminate cPanel account "${panelReq.cpanelUsername}"` : ''}.`)) return;
        setProcessing(panelReq.id);
        try {
            if (terminateCpanel && panelReq.cpanelUsername && panelReq.type === 'service') {
                const res = await fetch('/api/whm/terminate', {
                    method: 'POST',
                    headers: adminHeaders(),
                    body: JSON.stringify({ username: panelReq.cpanelUsername }),
                });
                const data = await res.json();
                if (!data.success) {
                    if (!window.confirm(`cPanel termination failed: ${data.error}\n\nContinue cancellation without cPanel termination?`)) {
                        setProcessing(null);
                        return;
                    }
                }
            }

            if (panelReq.type === 'service' && panelReq.serviceId) {
                const snap = await get(ref(db, `adminData/services/${panelReq.serviceId}`));
                if (snap.exists()) {
                    const svc: HostingService = snap.val();
                    await set(ref(db, `adminData/services/${panelReq.serviceId}`), {
                        ...svc,
                        status: 'cancelled',
                        cancelledAt: Date.now(),
                        cancellationReason: panelReq.reason,
                        cpanelProvisioned: terminateCpanel ? false : svc.cpanelProvisioned,
                        notes: [svc.notes, notes ? `[Admin: ${notes}]` : ''].filter(Boolean).join('\n'),
                    });
                }
            } else if (panelReq.type === 'domain' && panelReq.domainId) {
                const snap = await get(ref(db, `adminData/domains/${panelReq.domainId}`));
                if (snap.exists()) {
                    const dom: Domain = snap.val();
                    await set(ref(db, `adminData/domains/${panelReq.domainId}`), {
                        ...dom,
                        status: 'transferred',
                        notes: [dom.notes, notes ? `[Admin: ${notes}]` : ''].filter(Boolean).join('\n'),
                    });
                }
            }

            await set(ref(db, `adminData/cancellationRequests/${panelReq.id}`), {
                ...panelReq,
                status: 'processed',
                processedAt: Date.now(),
                notes: notes || '',
            });

            setPanelReq(null);
        } catch (err: any) {
            alert('Error processing cancellation: ' + (err?.message || 'Unknown error'));
        } finally {
            setProcessing(null);
        }
    };

    const handleDismiss = async (req: CancellationRequest) => {
        if (!window.confirm('Dismiss this cancellation request without processing it?')) return;
        try {
            await set(ref(db, `adminData/cancellationRequests/${req.id}`), { ...req, status: 'cancelled' });
        } catch (err: any) {
            alert('Failed: ' + err.message);
        }
    };

    const filtered = filter === 'all' ? requests : requests.filter(r => r.status === filter);
    const pendingCount = requests.filter(r => r.status === 'pending').length;

    return (
        <div className="space-y-4">
            {pendingCount > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-3 text-sm text-red-800">
                    <i className="fas fa-exclamation-triangle text-red-500"></i>
                    <span><strong>{pendingCount} cancellation request{pendingCount > 1 ? 's' : ''}</strong> pending review.</span>
                </div>
            )}

            <div className="flex flex-wrap gap-2">
                {(['all', 'pending', 'processed', 'cancelled'] as const).map(f => (
                    <button key={f} onClick={() => setFilter(f)}
                        className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${filter === f ? 'bg-primary text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary hover:text-primary'}`}>
                        {f.charAt(0).toUpperCase() + f.slice(1)}
                        <span className="ml-2 text-xs opacity-70">
                            ({(f === 'all' ? requests : requests.filter(r => r.status === f)).length})
                        </span>
                    </button>
                ))}
            </div>

            {loading ? (
                <div className="flex items-center justify-center h-40">
                    <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div>
                </div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                    <i className="fas fa-check-circle text-4xl mb-3 block opacity-30"></i>
                    <p className="font-medium">{requests.length === 0 ? 'No cancellation requests.' : 'No requests match the selected filter.'}</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Domain / Service</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Client</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Cancel Type</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Status</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Requested</th>
                                    <th className="px-5 py-3"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {filtered.map(req => (
                                    <tr key={req.id} className="hover:bg-gray-50/70 transition-colors">
                                        <td className="px-5 py-4">
                                            <p className="font-bold text-gray-800">{req.domain}</p>
                                            <p className="text-xs text-gray-400 capitalize">{req.type} — {req.itemName}</p>
                                        </td>
                                        <td className="px-5 py-4 hidden md:table-cell text-gray-600">{req.clientName}</td>
                                        <td className="px-5 py-4 hidden lg:table-cell">
                                            <span className={`text-xs font-bold px-2 py-1 rounded-full ${req.cancelType === 'immediate' ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'}`}>
                                                {req.cancelType === 'immediate' ? 'Immediate' : 'End of Period'}
                                            </span>
                                        </td>
                                        <td className="px-5 py-4">
                                            <span className={`text-xs font-bold px-2 py-1 rounded-full ${STATUS_STYLES[req.status]}`}>
                                                {req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                                            </span>
                                        </td>
                                        <td className="px-5 py-4 hidden lg:table-cell text-gray-500 text-xs">
                                            {new Date(req.requestedAt).toLocaleDateString()}
                                        </td>
                                        <td className="px-5 py-4 text-right">
                                            <div className="flex justify-end gap-2">
                                                <button onClick={() => openPanel(req)}
                                                    className="px-3 py-1.5 bg-primary text-white rounded-lg text-xs font-bold hover:bg-primaryDark transition-colors">
                                                    View
                                                </button>
                                                {req.status === 'pending' && (
                                                    <button onClick={() => handleDismiss(req)}
                                                        className="px-3 py-1.5 border border-gray-200 text-gray-500 rounded-lg text-xs font-bold hover:border-red-300 hover:text-red-500 transition-colors">
                                                        Dismiss
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                        Showing {filtered.length} of {requests.length} requests
                    </div>
                </div>
            )}

            {panelReq && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !processing && setPanelReq(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-5">
                            <div>
                                <h2 className="text-lg font-bold text-gray-800">Cancellation Request</h2>
                                <p className="text-sm text-gray-500">{panelReq.domain} · {panelReq.clientName}</p>
                            </div>
                            <button onClick={() => setPanelReq(null)} disabled={!!processing}
                                className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg disabled:opacity-50">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div className="grid grid-cols-2 gap-3 text-sm">
                                {[
                                    { label: 'Service/Item', value: panelReq.itemName },
                                    { label: 'Type', value: panelReq.type.charAt(0).toUpperCase() + panelReq.type.slice(1) },
                                    { label: 'Cancel Type', value: panelReq.cancelType === 'immediate' ? 'Immediate' : 'End of Period' },
                                    { label: 'Requested', value: new Date(panelReq.requestedAt).toLocaleDateString() },
                                ].map(row => (
                                    <div key={row.label}>
                                        <p className="text-xs font-bold text-gray-400 uppercase mb-1">{row.label}</p>
                                        <p className="font-semibold text-gray-700">{row.value}</p>
                                    </div>
                                ))}
                            </div>

                            <div className="bg-gray-50 rounded-xl p-4">
                                <p className="text-xs font-bold text-gray-400 uppercase mb-1.5">Client's Reason</p>
                                <p className="text-sm text-gray-700">{panelReq.reason}</p>
                            </div>

                            {panelReq.cpanelUsername && panelReq.status === 'pending' && (
                                <div className={`rounded-xl p-4 border-2 transition-colors ${terminateCpanel ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-gray-50'}`}>
                                    <label className="flex items-start gap-3 cursor-pointer">
                                        <input type="checkbox" checked={terminateCpanel}
                                            onChange={e => setTerminateCpanel(e.target.checked)}
                                            className="mt-0.5 rounded accent-red-500" />
                                        <div>
                                            <p className="text-sm font-bold text-gray-800">Terminate cPanel Account</p>
                                            <p className="text-xs text-gray-500 mt-0.5">
                                                Username: <strong className="font-mono text-red-600">{panelReq.cpanelUsername}</strong><br />
                                                This permanently deletes all files, databases, and emails for this account.
                                            </p>
                                        </div>
                                    </label>
                                </div>
                            )}

                            {panelReq.status === 'pending' && (
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Admin Notes (optional)</label>
                                    <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
                                        placeholder="Internal notes about this cancellation..."
                                        className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none bg-gray-50 focus:bg-white transition-all" />
                                </div>
                            )}

                            {panelReq.status !== 'pending' && (
                                <div className={`rounded-xl p-3 flex items-center gap-2 ${panelReq.status === 'processed' ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                                    <i className={`fas ${panelReq.status === 'processed' ? 'fa-check-circle' : 'fa-ban'}`}></i>
                                    <span className="text-sm font-semibold">This request has been {panelReq.status}.</span>
                                    {panelReq.processedAt && (
                                        <span className="text-xs ml-auto">{new Date(panelReq.processedAt).toLocaleDateString()}</span>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="flex gap-3 mt-6">
                            <button onClick={() => setPanelReq(null)} disabled={!!processing}
                                className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                Close
                            </button>
                            {panelReq.status === 'pending' && (
                                <button onClick={handleProcess} disabled={!!processing}
                                    className="flex-1 bg-red-500 hover:bg-red-600 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                    {processing === panelReq.id
                                        ? <><i className="fas fa-spinner fa-spin"></i>Processing...</>
                                        : <><i className="fas fa-check"></i>Process Cancellation</>}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CancellationManager;

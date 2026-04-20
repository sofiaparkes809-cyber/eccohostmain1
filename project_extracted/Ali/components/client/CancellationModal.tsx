import React, { useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, set } from 'firebase/database';
import { HostingService, Domain } from '../../types';

interface Props {
    service?: HostingService;
    domain?: Domain;
    clientId: string;
    clientName: string;
    onClose: () => void;
    onSubmitted: () => void;
}

const CancellationModal: React.FC<Props> = ({ service, domain, clientId, clientName, onClose, onSubmitted }) => {
    const [cancelType, setCancelType] = useState<'immediate' | 'end-of-period'>('end-of-period');
    const [reason, setReason] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const itemName = service ? service.planName : (domain?.domain || '');
    const itemDomain = service ? service.domain : (domain?.domain || '');

    const handleSubmit = async () => {
        if (!reason.trim()) { setError('Please provide a reason for cancellation.'); return; }
        setSubmitting(true);
        setError('');
        try {
            const reqId = `cancel_${Date.now()}`;
            await set(ref(db, `adminData/cancellationRequests/${reqId}`), {
                id: reqId,
                type: service ? 'service' : 'domain',
                serviceId: service?.id || null,
                domainId: domain?.id || null,
                clientId,
                clientName,
                itemName,
                domain: itemDomain,
                cpanelUsername: service?.cpanelUsername || '',
                reason: reason.trim(),
                cancelType,
                status: 'pending',
                requestedAt: Date.now(),
            });
            onSubmitted();
        } catch {
            setError('Failed to submit request. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-5">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-red-100 rounded-xl flex items-center justify-center flex-shrink-0">
                            <i className="fas fa-times-circle text-red-500"></i>
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-gray-800">Request Cancellation</h2>
                            <p className="text-sm text-gray-500 truncate max-w-[220px]">{itemDomain}</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg flex-shrink-0">
                        <i className="fas fa-times"></i>
                    </button>
                </div>

                <div className="space-y-4">
                    <div>
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Cancellation Type</p>
                        <div className="grid grid-cols-2 gap-3">
                            {(['end-of-period', 'immediate'] as const).map(t => (
                                <button key={t} onClick={() => setCancelType(t)}
                                    className={`p-3 rounded-xl border-2 text-sm font-semibold text-left transition-all ${cancelType === t ? 'border-red-400 bg-red-50 text-red-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                                    <i className={`fas ${t === 'immediate' ? 'fa-bolt' : 'fa-calendar-times'} mr-2`}></i>
                                    {t === 'immediate' ? 'Immediate' : 'End of Period'}
                                    <p className="text-xs font-normal mt-1 opacity-70">
                                        {t === 'immediate' ? 'Cancel right away' : 'Cancel at billing period end'}
                                    </p>
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">
                            Reason for Cancellation
                        </label>
                        <textarea
                            value={reason}
                            onChange={e => setReason(e.target.value)}
                            rows={4}
                            placeholder="Please tell us why you want to cancel..."
                            className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-red-400/20 focus:border-red-400 resize-none bg-gray-50 focus:bg-white transition-all"
                        />
                    </div>

                    {error && (
                        <p className="text-red-500 text-sm flex items-center gap-2">
                            <i className="fas fa-exclamation-circle"></i>{error}
                        </p>
                    )}

                    <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-3">
                        <p className="text-xs text-yellow-800 flex items-start gap-2">
                            <i className="fas fa-info-circle text-yellow-500 mt-0.5 flex-shrink-0"></i>
                            Your cancellation request will be reviewed by our team. Service access continues until the request is processed.
                        </p>
                    </div>
                </div>

                <div className="flex gap-3 mt-6">
                    <button onClick={onClose}
                        className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors">
                        Keep Service
                    </button>
                    <button onClick={handleSubmit} disabled={submitting || !reason.trim()}
                        className="flex-1 bg-red-500 hover:bg-red-600 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50">
                        {submitting
                            ? <><i className="fas fa-spinner fa-spin mr-2"></i>Submitting...</>
                            : 'Submit Request'}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default CancellationModal;

import React, { useState } from 'react';
import { Client, SupportTicket, TicketReply } from '../../types';
import { db } from '../../firebaseConfig';
import { ref, set, update } from 'firebase/database';

interface Props {
    tickets: SupportTicket[];
    client: Client | null;
    userEmail: string;
    loading: boolean;
}

const PRIORITY_STYLES: Record<string, string> = {
    low: 'bg-blue-100 text-blue-700',
    medium: 'bg-yellow-100 text-yellow-700',
    high: 'bg-orange-100 text-orange-700',
    urgent: 'bg-red-100 text-red-700',
};

const STATUS_STYLES: Record<string, string> = {
    open: 'bg-green-100 text-green-700',
    answered: 'bg-blue-100 text-blue-700',
    'customer-reply': 'bg-orange-100 text-orange-700',
    closed: 'bg-gray-100 text-gray-600',
};

const DEPARTMENTS = ['General', 'Billing', 'Technical', 'Sales', 'Abuse'];

const emptyForm = () => ({ subject: '', department: 'General' as const, priority: 'medium' as const, message: '' });

const ClientTickets: React.FC<Props> = ({ tickets, client, userEmail, loading }) => {
    const [selected, setSelected] = useState<SupportTicket | null>(null);
    const [showNew, setShowNew] = useState(false);
    const [form, setForm] = useState(emptyForm());
    const [replyText, setReplyText] = useState('');
    const [saving, setSaving] = useState(false);
    const [filter, setFilter] = useState<'all' | 'open' | 'answered' | 'closed'>('all');

    const filtered = filter === 'all' ? tickets : tickets.filter(t => {
        if (filter === 'open') return t.status === 'open' || t.status === 'customer-reply';
        return t.status === filter;
    });

    const handleSubmit = async () => {
        if (!form.subject.trim() || !form.message.trim()) return alert('Subject and message are required.');
        setSaving(true);
        try {
            const id = `tkt_${Date.now()}`;
            const ticketNumber = `TKT-${String(tickets.length + 1).padStart(4, '0')}`;
            const now = Date.now();
            await set(ref(db, `adminData/tickets/${id}`), {
                id, ticketNumber,
                subject: form.subject,
                clientName: client?.name || userEmail.split('@')[0],
                clientEmail: userEmail,
                department: form.department,
                priority: form.priority,
                status: 'open',
                message: form.message,
                replies: [],
                createdAt: now,
                updatedAt: now,
            });
            setForm(emptyForm());
            setShowNew(false);
        } catch (err: any) {
            alert('Failed to submit: ' + (err?.message || 'Please try again.'));
        } finally {
            setSaving(false);
        }
    };

    const handleReply = async () => {
        if (!replyText.trim() || !selected) return;
        try {
            const reply: TicketReply = {
                id: `rep_${Date.now()}`,
                sender: 'client',
                senderName: client?.name || 'You',
                message: replyText,
                createdAt: Date.now(),
            };
            const updatedReplies = [...(selected.replies || []), reply];
            await update(ref(db, `adminData/tickets/${selected.id}`), {
                replies: updatedReplies,
                status: 'customer-reply',
                updatedAt: Date.now(),
            });
            setReplyText('');
        } catch (err: any) {
            alert('Failed to send reply: ' + (err?.message || 'Please try again.'));
        }
    };

    const fmt = (ts: number) => new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

    if (loading) return (
        <div className="flex items-center justify-center h-48">
            <i className="fas fa-spinner fa-spin text-2xl text-primary"></i>
        </div>
    );

    return (
        <div>
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-secondary">Support Tickets</h1>
                    <p className="text-gray-500 mt-1">Get help from our team</p>
                </div>
                <button onClick={() => { setShowNew(true); setSelected(null); }}
                    className="bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all shadow-sm">
                    <i className="fas fa-plus"></i> New Ticket
                </button>
            </div>

            <div className="flex gap-2 mb-4 flex-wrap">
                {(['all', 'open', 'answered', 'closed'] as const).map(f => (
                    <button key={f} onClick={() => setFilter(f)}
                        className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all ${filter === f ? 'bg-secondary text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary hover:text-primary'}`}>
                        {f.charAt(0).toUpperCase() + f.slice(1)}
                        <span className="ml-1.5 text-xs opacity-60">
                            ({f === 'all' ? tickets.length : tickets.filter(t => f === 'open' ? (t.status === 'open' || t.status === 'customer-reply') : t.status === f).length})
                        </span>
                    </button>
                ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
                <div className="lg:col-span-2 space-y-2">
                    {filtered.length === 0 ? (
                        <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center">
                            <i className="fas fa-comments text-3xl text-gray-200 mb-3 block"></i>
                            <p className="text-gray-500 text-sm font-medium">No tickets yet</p>
                            <button onClick={() => setShowNew(true)} className="mt-3 text-sm font-bold text-primary hover:underline">Open a ticket →</button>
                        </div>
                    ) : [...filtered].sort((a, b) => b.updatedAt - a.updatedAt).map(t => (
                        <div key={t.id} onClick={() => { setSelected(t); setShowNew(false); }}
                            className={`bg-white rounded-xl border cursor-pointer p-4 transition-all hover:shadow-md ${selected?.id === t.id ? 'border-primary ring-1 ring-primary/20 shadow-md' : 'border-gray-100'}`}>
                            <div className="flex items-start justify-between gap-2 mb-2">
                                <p className="font-bold text-secondary text-sm leading-tight truncate">{t.subject}</p>
                                <span className={`text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${STATUS_STYLES[t.status] || 'bg-gray-100 text-gray-600'}`}>
                                    {t.status === 'customer-reply' ? 'Awaiting' : t.status}
                                </span>
                            </div>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${PRIORITY_STYLES[t.priority]}`}>{t.priority}</span>
                                    <span className="text-xs text-gray-400">· {t.department}</span>
                                </div>
                                <p className="text-xs text-gray-400">{new Date(t.updatedAt).toLocaleDateString()}</p>
                            </div>
                            {(t.replies || []).length > 0 && (
                                <p className="text-xs text-gray-400 mt-1.5"><i className="fas fa-reply mr-1"></i>{(t.replies || []).length} repl{(t.replies || []).length === 1 ? 'y' : 'ies'}</p>
                            )}
                        </div>
                    ))}
                </div>

                <div className="lg:col-span-3">
                    {showNew ? (
                        <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm">
                            <div className="flex items-center justify-between mb-5">
                                <h2 className="font-bold text-secondary text-lg">Open New Ticket</h2>
                                <button onClick={() => setShowNew(false)} className="text-gray-400 hover:text-gray-600"><i className="fas fa-times"></i></button>
                            </div>
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5 tracking-wide">Subject *</label>
                                    <input type="text" value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))}
                                        placeholder="Brief description of your issue"
                                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-primary transition-colors" />
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5 tracking-wide">Department</label>
                                        <select value={form.department} onChange={e => setForm(f => ({ ...f, department: e.target.value as any }))}
                                            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-primary bg-white">
                                            {DEPARTMENTS.map(d => <option key={d}>{d}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5 tracking-wide">Priority</label>
                                        <select value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value as any }))}
                                            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-primary bg-white">
                                            {['low', 'medium', 'high', 'urgent'].map(p => <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
                                        </select>
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5 tracking-wide">Message *</label>
                                    <textarea rows={6} value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))}
                                        placeholder="Describe your issue in detail..."
                                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-primary transition-colors resize-none" />
                                </div>
                                <div className="flex gap-3">
                                    <button onClick={handleSubmit} disabled={saving}
                                        className="flex-1 bg-primary hover:bg-primaryDark text-white py-2.5 rounded-xl text-sm font-bold transition-all disabled:opacity-60">
                                        {saving ? <><i className="fas fa-spinner fa-spin mr-2"></i>Submitting...</> : <><i className="fas fa-paper-plane mr-2"></i>Submit Ticket</>}
                                    </button>
                                    <button onClick={() => setShowNew(false)} className="px-5 border border-gray-200 text-gray-600 rounded-xl text-sm font-semibold hover:bg-gray-50">Cancel</button>
                                </div>
                            </div>
                        </div>
                    ) : selected ? (
                        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm flex flex-col" style={{ maxHeight: '72vh' }}>
                            <div className="p-5 border-b border-gray-100 flex-shrink-0">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <h2 className="font-bold text-secondary leading-snug">{selected.subject}</h2>
                                        <p className="text-xs text-gray-400 mt-0.5">{selected.ticketNumber} · {selected.department} · {fmt(selected.createdAt)}</p>
                                    </div>
                                    <div className="flex items-center gap-2 flex-shrink-0">
                                        <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${PRIORITY_STYLES[selected.priority]}`}>{selected.priority}</span>
                                        <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${STATUS_STYLES[selected.status] || 'bg-gray-100 text-gray-600'}`}>{selected.status}</span>
                                    </div>
                                </div>
                            </div>

                            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50">
                                <div className="bg-white rounded-xl p-4 shadow-sm">
                                    <div className="flex items-center gap-2 mb-2">
                                        <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
                                            {(client?.name || 'Y').charAt(0).toUpperCase()}
                                        </div>
                                        <div>
                                            <p className="text-xs font-bold text-secondary">{client?.name || 'You'}</p>
                                            <p className="text-xs text-gray-400">{fmt(selected.createdAt)}</p>
                                        </div>
                                    </div>
                                    <p className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">{selected.message}</p>
                                </div>

                                {(selected.replies || []).map(reply => (
                                    <div key={reply.id} className={`rounded-xl p-4 shadow-sm ${reply.sender === 'admin' ? 'bg-secondary ml-4' : 'bg-white mr-4'}`}>
                                        <div className="flex items-center gap-2 mb-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${reply.sender === 'admin' ? 'bg-white/20 text-white' : 'bg-primary/20 text-primary'}`}>
                                                {reply.sender === 'admin' ? <i className="fas fa-headset text-xs"></i> : (client?.name || 'Y').charAt(0).toUpperCase()}
                                            </div>
                                            <div>
                                                <p className={`text-xs font-bold ${reply.sender === 'admin' ? 'text-white' : 'text-secondary'}`}>{reply.senderName}</p>
                                                <p className={`text-xs ${reply.sender === 'admin' ? 'text-white/50' : 'text-gray-400'}`}>{fmt(reply.createdAt)}</p>
                                            </div>
                                        </div>
                                        <p className={`text-sm whitespace-pre-wrap leading-relaxed ${reply.sender === 'admin' ? 'text-white/90' : 'text-gray-700'}`}>{reply.message}</p>
                                    </div>
                                ))}
                            </div>

                            {selected.status !== 'closed' ? (
                                <div className="p-4 border-t border-gray-100 flex-shrink-0 bg-white">
                                    <textarea rows={3} value={replyText} onChange={e => setReplyText(e.target.value)}
                                        placeholder="Write your reply..."
                                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-primary transition-colors resize-none mb-2" />
                                    <button onClick={handleReply} disabled={!replyText.trim()}
                                        className="w-full bg-primary hover:bg-primaryDark text-white py-2.5 rounded-xl text-sm font-bold transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                                        <i className="fas fa-paper-plane"></i> Send Reply
                                    </button>
                                </div>
                            ) : (
                                <div className="p-4 border-t border-gray-100 text-center text-sm text-gray-500 bg-gray-50 flex-shrink-0">
                                    This ticket is closed.{' '}
                                    <button onClick={() => setShowNew(true)} className="text-primary font-bold hover:underline">Open a new ticket</button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="bg-white rounded-2xl border border-gray-100 p-14 text-center shadow-sm">
                            <i className="fas fa-comment-dots text-4xl text-gray-200 mb-4 block"></i>
                            <p className="font-semibold text-gray-500">Select a ticket to view</p>
                            <p className="text-sm text-gray-400 mt-1">or submit a new support request</p>
                            <button onClick={() => setShowNew(true)}
                                className="mt-4 bg-primary hover:bg-primaryDark text-white px-5 py-2.5 rounded-xl text-sm font-bold transition-all inline-flex items-center gap-2">
                                <i className="fas fa-plus"></i> Open New Ticket
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default ClientTickets;

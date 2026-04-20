import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove, update } from 'firebase/database';
import { SupportTicket, TicketReply } from '../../types';

const STATUS_STYLES: Record<SupportTicket['status'], string> = {
    open: 'bg-red-100 text-red-700',
    answered: 'bg-green-100 text-green-700',
    'customer-reply': 'bg-yellow-100 text-yellow-700',
    closed: 'bg-gray-100 text-gray-500',
};

const PRIORITY_STYLES: Record<SupportTicket['priority'], string> = {
    low: 'bg-gray-100 text-gray-600',
    medium: 'bg-blue-100 text-blue-700',
    high: 'bg-orange-100 text-orange-700',
    urgent: 'bg-red-100 text-red-700',
};

const emptyTicket = (): Omit<SupportTicket, 'id' | 'ticketNumber' | 'createdAt' | 'updatedAt' | 'replies'> => ({
    subject: '', clientName: '', clientEmail: '', department: 'General',
    priority: 'medium', status: 'open', message: '',
});

const TicketManager: React.FC = () => {
    const [tickets, setTickets] = useState<SupportTicket[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<'all' | SupportTicket['status']>('all');
    const [filterDept, setFilterDept] = useState<string>('all');
    const [modalOpen, setModalOpen] = useState(false);
    const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
    const [form, setForm] = useState(emptyTicket());
    const [replyText, setReplyText] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        return onValue(ref(db, 'adminData/tickets'), snap => {
            const data: SupportTicket[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => b.updatedAt - a.updatedAt);
            setTickets(data);
            if (selectedTicket) {
                const updated = data.find(t => t.id === selectedTicket.id);
                if (updated) setSelectedTicket(updated);
            }
            setLoading(false);
        }, () => { setLoading(false); });
    }, []);

    const handleSaveNew = async () => {
        if (!form.subject.trim() || !form.clientEmail.trim() || !form.message.trim()) return alert('Subject, email, and message are required.');
        setSaving(true);
        try {
            const id = `tkt_${Date.now()}`;
            const ticketNumber = `TKT-${String(tickets.length + 1).padStart(4, '0')}`;
            const now = Date.now();
            await set(ref(db, `adminData/tickets/${id}`), { ...form, id, ticketNumber, replies: [], createdAt: now, updatedAt: now });
            setModalOpen(false);
        } catch (err: any) {
            alert('Failed to create ticket: ' + (err?.message || 'Permission denied. Check your Firebase rules.'));
        } finally {
            setSaving(false);
        }
    };

    const handleReply = async () => {
        if (!replyText.trim() || !selectedTicket) return;
        try {
            const reply: TicketReply = { id: `rep_${Date.now()}`, sender: 'admin', senderName: 'Support Team', message: replyText, createdAt: Date.now() };
            const updatedReplies = [...(selectedTicket.replies || []), reply];
            await update(ref(db, `adminData/tickets/${selectedTicket.id}`), { replies: updatedReplies, status: 'answered', updatedAt: Date.now() });
            setReplyText('');
        } catch (err: any) {
            alert('Failed to send reply: ' + (err?.message || 'Permission denied.'));
        }
    };

    const handleStatusChange = async (ticket: SupportTicket, status: SupportTicket['status']) => {
        try {
            await update(ref(db, `adminData/tickets/${ticket.id}`), { status, updatedAt: Date.now() });
        } catch (err: any) {
            alert('Failed to update status: ' + (err?.message || 'Permission denied.'));
        }
    };

    const handleDelete = async (id: string) => {
        if (!window.confirm('Delete this ticket?')) return;
        try {
            await remove(ref(db, `adminData/tickets/${id}`));
            if (selectedTicket?.id === id) setSelectedTicket(null);
        } catch (err: any) {
            alert('Failed to delete: ' + (err?.message || 'Permission denied.'));
        }
    };

    const formatTime = (ts: number) => new Date(ts).toLocaleString();

    const filtered = tickets.filter(t => {
        const matchSearch = !search || t.subject.toLowerCase().includes(search.toLowerCase()) || t.clientEmail.toLowerCase().includes(search.toLowerCase()) || t.ticketNumber.toLowerCase().includes(search.toLowerCase());
        const matchStatus = filterStatus === 'all' || t.status === filterStatus;
        const matchDept = filterDept === 'all' || t.department === filterDept;
        return matchSearch && matchStatus && matchDept;
    });

    return (
        <div className="flex gap-4 h-full" style={{ minHeight: '0' }}>
            <div className={`flex flex-col space-y-4 ${selectedTicket ? 'hidden lg:flex lg:w-1/2' : 'w-full'}`}>
                <div className="flex flex-col sm:flex-row gap-3 flex-shrink-0">
                    <div className="relative flex-1">
                        <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                        <input type="text" placeholder="Search tickets..." value={search} onChange={e => setSearch(e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                    </div>
                    <select value={filterStatus} onChange={e => setFilterStatus(e.target.value as any)} className="px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                        <option value="all">All Statuses</option>
                        <option value="open">Open</option>
                        <option value="answered">Answered</option>
                        <option value="customer-reply">Customer Reply</option>
                        <option value="closed">Closed</option>
                    </select>
                    <select value={filterDept} onChange={e => setFilterDept(e.target.value)} className="px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                        <option value="all">All Depts</option>
                        <option value="General">General</option>
                        <option value="Billing">Billing</option>
                        <option value="Technical">Technical</option>
                        <option value="Sales">Sales</option>
                        <option value="Abuse">Abuse</option>
                    </select>
                    <button onClick={() => { setForm(emptyTicket()); setModalOpen(true); }} className="bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all flex items-center gap-2 whitespace-nowrap">
                        <i className="fas fa-plus"></i> New Ticket
                    </button>
                </div>

                {loading ? (
                    <div className="flex items-center justify-center h-48"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
                ) : filtered.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                        <i className="fas fa-ticket-alt text-4xl mb-3 block opacity-30"></i>
                        <p className="font-medium">{tickets.length === 0 ? 'No tickets yet.' : 'No tickets match your filters.'}</p>
                    </div>
                ) : (
                    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden flex-1 overflow-y-auto">
                        <div className="divide-y divide-gray-50">
                            {filtered.map(t => (
                                <div key={t.id} onClick={() => setSelectedTicket(t)} className={`flex items-start gap-4 px-5 py-4 cursor-pointer hover:bg-gray-50 transition-colors ${selectedTicket?.id === t.id ? 'bg-primary/5 border-l-2 border-primary' : ''}`}>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className="text-xs font-bold text-gray-400">{t.ticketNumber}</span>
                                            <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${STATUS_STYLES[t.status]}`}>{t.status}</span>
                                            <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${PRIORITY_STYLES[t.priority]}`}>{t.priority}</span>
                                        </div>
                                        <div className="font-bold text-gray-800 text-sm truncate">{t.subject}</div>
                                        <div className="text-xs text-gray-500 mt-0.5">{t.clientEmail} · {t.department}</div>
                                    </div>
                                    <div className="flex flex-col items-end gap-2 flex-shrink-0">
                                        <div className="text-xs text-gray-400">{new Date(t.updatedAt).toLocaleDateString()}</div>
                                        <div className="flex gap-1">
                                            <button onClick={e => { e.stopPropagation(); handleDelete(t.id); }} className="w-6 h-6 flex items-center justify-center text-red-400 hover:bg-red-50 rounded transition-colors"><i className="fas fa-trash text-xs"></i></button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {selectedTicket && (
                <div className="flex-1 flex flex-col bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden lg:max-w-none" style={{ minHeight: '0' }}>
                    <div className="flex items-start justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
                        <div>
                            <div className="flex items-center gap-2 mb-1">
                                <button onClick={() => setSelectedTicket(null)} className="lg:hidden w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg mr-1"><i className="fas fa-arrow-left text-sm"></i></button>
                                <span className="text-xs font-bold text-gray-400">{selectedTicket.ticketNumber}</span>
                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${STATUS_STYLES[selectedTicket.status]}`}>{selectedTicket.status}</span>
                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${PRIORITY_STYLES[selectedTicket.priority]}`}>{selectedTicket.priority}</span>
                            </div>
                            <h3 className="font-bold text-gray-800">{selectedTicket.subject}</h3>
                            <p className="text-xs text-gray-500 mt-0.5">{selectedTicket.clientName} · {selectedTicket.clientEmail} · {selectedTicket.department}</p>
                        </div>
                        <select value={selectedTicket.status} onChange={e => handleStatusChange(selectedTicket, e.target.value as SupportTicket['status'])} className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs outline-none bg-gray-50 cursor-pointer font-bold">
                            <option value="open">Open</option>
                            <option value="answered">Answered</option>
                            <option value="customer-reply">Customer Reply</option>
                            <option value="closed">Closed</option>
                        </select>
                    </div>

                    <div className="flex-1 overflow-y-auto p-6 space-y-4">
                        <div className="bg-gray-50 rounded-xl p-4">
                            <div className="flex items-center gap-2 mb-2">
                                <span className="w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center text-xs font-bold text-gray-600">{selectedTicket.clientName.charAt(0).toUpperCase()}</span>
                                <span className="font-bold text-sm text-gray-700">{selectedTicket.clientName || selectedTicket.clientEmail}</span>
                                <span className="text-xs text-gray-400">{formatTime(selectedTicket.createdAt)}</span>
                            </div>
                            <p className="text-sm text-gray-700 leading-relaxed">{selectedTicket.message}</p>
                        </div>
                        {(selectedTicket.replies || []).map(reply => (
                            <div key={reply.id} className={`rounded-xl p-4 ${reply.sender === 'admin' ? 'bg-primary/5 border border-primary/10 ml-4' : 'bg-gray-50 mr-4'}`}>
                                <div className="flex items-center gap-2 mb-2">
                                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${reply.sender === 'admin' ? 'bg-primary/20 text-primary' : 'bg-gray-200 text-gray-600'}`}>{reply.senderName.charAt(0).toUpperCase()}</span>
                                    <span className="font-bold text-sm text-gray-700">{reply.senderName}</span>
                                    {reply.sender === 'admin' && <span className="text-xs bg-primary/10 text-primary font-bold px-2 py-0.5 rounded-full">Admin</span>}
                                    <span className="text-xs text-gray-400">{formatTime(reply.createdAt)}</span>
                                </div>
                                <p className="text-sm text-gray-700 leading-relaxed">{reply.message}</p>
                            </div>
                        ))}
                    </div>

                    <div className="p-4 border-t border-gray-100 flex-shrink-0">
                        <div className="flex gap-3">
                            <textarea value={replyText} onChange={e => setReplyText(e.target.value)} placeholder="Type your reply..." rows={2} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white resize-none transition-all" />
                            <button onClick={handleReply} disabled={!replyText.trim()} className="bg-primary hover:bg-primaryDark text-white px-5 py-2 rounded-xl text-sm font-bold shadow-sm transition-all disabled:opacity-50 flex items-center gap-2 self-end">
                                <i className="fas fa-paper-plane text-xs"></i> Reply
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {modalOpen && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-gray-100">
                            <h3 className="font-bold text-gray-800 text-lg">New Support Ticket</h3>
                            <button onClick={() => setModalOpen(false)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg"><i className="fas fa-times"></i></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Subject *</label>
                                    <input type="text" value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="e.g. Cannot access cPanel" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Client Name</label>
                                    <input type="text" value={form.clientName} onChange={e => setForm({ ...form, clientName: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 focus:bg-white transition-all" placeholder="John Doe" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Client Email *</label>
                                    <input type="email" value={form.clientEmail} onChange={e => setForm({ ...form, clientEmail: e.target.value })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 focus:bg-white transition-all" placeholder="client@example.com" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Department</label>
                                    <select value={form.department} onChange={e => setForm({ ...form, department: e.target.value as SupportTicket['department'] })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option>General</option><option>Billing</option><option>Technical</option><option>Sales</option><option>Abuse</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Priority</label>
                                    <select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value as SupportTicket['priority'] })} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
                                    </select>
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Message *</label>
                                    <textarea value={form.message} onChange={e => setForm({ ...form, message: e.target.value })} rows={4} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white resize-none transition-all"></textarea>
                                </div>
                            </div>
                        </div>
                        <div className="flex gap-3 p-6 border-t border-gray-100">
                            <button onClick={() => setModalOpen(false)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-50 transition-colors">Cancel</button>
                            <button onClick={handleSaveNew} disabled={saving} className="flex-1 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all disabled:opacity-60">
                                {saving ? <><i className="fas fa-spinner fa-spin mr-2"></i>Creating...</> : 'Create Ticket'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default TicketManager;

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { db, storage } from '../../firebaseConfig';
import { ref, onValue, remove, update } from 'firebase/database';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { SupportTicket, TicketReply } from '../../types';

const ADMIN_SECRET = import.meta.env.VITE_ADMIN_SECRET || '';
const adminHeaders = { 'Content-Type': 'application/json', 'x-admin-secret': ADMIN_SECRET };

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
    const [aiLoading, setAiLoading] = useState(false);
    const [attachments, setAttachments] = useState<File[]>([]);
    const [uploading, setUploading] = useState(false);
    const [lightbox, setLightbox] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const fetchTickets = useCallback(async () => {
        try {
            const res = await fetch('/api/admin/tickets', { headers: adminHeaders });
            const data = await res.json();
            if (data.success && Array.isArray(data.tickets)) {
                const sorted = [...data.tickets].sort((a: SupportTicket, b: SupportTicket) => b.updatedAt - a.updatedAt);
                setTickets(sorted);
            }
        } catch (e) {
            // fallback: read from Firebase directly
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchTickets();
        const unsub = onValue(ref(db, 'adminData/tickets'), snap => {
            try {
                if (!snap.exists()) return;
                const data: SupportTicket[] = Object.values(snap.val() || {});
                data.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
                setTickets(data);
                setLoading(false);
            } catch (e) {
                console.error('[TicketManager] onValue error:', e);
                fetchTickets();
            }
        }, () => { setLoading(false); fetchTickets(); });
        return () => unsub();
    }, []);

    const handleSaveNew = async () => {
        if (!form.subject.trim() || !form.clientEmail.trim() || !form.message.trim()) return alert('Subject, email, and message are required.');
        setSaving(true);
        try {
            const res = await fetch('/api/admin/tickets', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-admin-secret': import.meta.env.VITE_ADMIN_SECRET || '' },
                body: JSON.stringify(form),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Failed to create ticket');
            setModalOpen(false);
        } catch (err: any) {
            alert('Failed to create ticket: ' + (err?.message || 'Unknown error'));
        } finally {
            setSaving(false);
        }
    };

    const uploadAttachments = async (ticketId: string, replyId: string, files: File[]): Promise<string[]> => {
        const urls: string[] = [];
        for (const file of files) {
            const path = `ticket-attachments/${ticketId}/${replyId}/${file.name}`;
            const sRef = storageRef(storage, path);
            await uploadBytes(sRef, file);
            const url = await getDownloadURL(sRef);
            urls.push(url);
        }
        return urls;
    };

    const handleReply = async () => {
        if ((!replyText.trim() && attachments.length === 0) || !selectedTicket) return;
        setSaving(true);
        setUploading(attachments.length > 0);
        try {
            const replyId = `rep_${Date.now()}`;
            let uploadedUrls: string[] = [];
            if (attachments.length > 0) {
                uploadedUrls = await uploadAttachments(selectedTicket.id, replyId, attachments);
            }

            const res = await fetch(`/api/admin/tickets/${selectedTicket.id}/reply`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-admin-secret': import.meta.env.VITE_ADMIN_SECRET || '' },
                body: JSON.stringify({ message: replyText, attachments: uploadedUrls, replyId }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Failed to send reply');
            setReplyText('');
            setAttachments([]);
        } catch (err: any) {
            alert('Failed to send reply: ' + (err?.message || 'Unknown error'));
        } finally {
            setSaving(false);
            setUploading(false);
        }
    };

    const handleAiReply = async () => {
        if (!selectedTicket) return;
        setAiLoading(true);
        try {
            const res = await fetch(`/api/admin/tickets/${selectedTicket.id}/ai-reply`, {
                method: 'POST',
                headers: adminHeaders,
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'AI failed to generate reply');
            setReplyText(data.draft);
        } catch (err: any) {
            alert('AI reply failed: ' + (err?.message || 'Unknown error'));
        } finally {
            setAiLoading(false);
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

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        const images = files.filter(f => f.type.startsWith('image/'));
        const tooBig = images.filter(f => f.size > 5 * 1024 * 1024);
        if (tooBig.length > 0) { alert('Images must be under 5MB each.'); return; }
        setAttachments(prev => [...prev, ...images].slice(0, 5));
        e.target.value = '';
    };

    const removeAttachment = (idx: number) => setAttachments(prev => prev.filter((_, i) => i !== idx));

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
                    <button onClick={fetchTickets} className="px-3 py-2.5 border border-gray-200 rounded-xl text-sm bg-gray-50 hover:bg-gray-100 transition-colors flex items-center gap-2" title="Refresh tickets">
                        <i className="fas fa-sync-alt text-gray-500"></i>
                    </button>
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
                                <div key={t.id} onClick={() => { setSelectedTicket(t); setAttachments([]); setReplyText(''); }} className={`flex items-start gap-4 px-5 py-4 cursor-pointer hover:bg-gray-50 transition-colors ${selectedTicket?.id === t.id ? 'bg-primary/5 border-l-2 border-primary' : ''}`}>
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
                            <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{selectedTicket.message}</p>
                        </div>
                        {(selectedTicket.replies || []).map(reply => (
                            <div key={reply.id} className={`rounded-xl p-4 ${reply.sender === 'admin' ? 'bg-primary/5 border border-primary/10 ml-4' : 'bg-gray-50 mr-4'}`}>
                                <div className="flex items-center gap-2 mb-2">
                                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${reply.sender === 'admin' ? 'bg-primary/20 text-primary' : 'bg-gray-200 text-gray-600'}`}>{reply.senderName.charAt(0).toUpperCase()}</span>
                                    <span className="font-bold text-sm text-gray-700">{reply.senderName}</span>
                                    {reply.sender === 'admin' && <span className="text-xs bg-primary/10 text-primary font-bold px-2 py-0.5 rounded-full">Admin</span>}
                                    <span className="text-xs text-gray-400">{formatTime(reply.createdAt)}</span>
                                </div>
                                {reply.message && <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{reply.message}</p>}
                                {(reply.attachments || []).length > 0 && (
                                    <div className="flex flex-wrap gap-2 mt-3">
                                        {reply.attachments!.map((url, i) => (
                                            <img key={i} src={url} alt={`attachment-${i}`}
                                                className="h-24 w-24 object-cover rounded-lg border border-gray-200 cursor-pointer hover:opacity-90 transition-opacity shadow-sm"
                                                onClick={() => setLightbox(url)} />
                                        ))}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>

                    <div className="p-4 border-t border-gray-100 flex-shrink-0 space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Reply</span>
                            <button
                                onClick={handleAiReply}
                                disabled={aiLoading}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-violet-50 text-violet-700 hover:bg-violet-100 border border-violet-200 transition-all disabled:opacity-60"
                                title="Let AI draft a reply based on this ticket"
                            >
                                {aiLoading
                                    ? <><i className="fas fa-spinner fa-spin"></i> Drafting...</>
                                    : <><i className="fas fa-robot"></i> AI Reply</>}
                            </button>
                        </div>
                        {aiLoading && (
                            <div className="w-full bg-violet-50 border border-violet-100 rounded-xl px-4 py-3 text-xs text-violet-500 flex items-center gap-2 animate-pulse">
                                <i className="fas fa-robot"></i> AI is reading the ticket and drafting a reply...
                            </div>
                        )}

                        {attachments.length > 0 && (
                            <div className="flex flex-wrap gap-2 p-2 bg-gray-50 rounded-xl border border-gray-200">
                                {attachments.map((file, i) => (
                                    <div key={i} className="relative group">
                                        <img src={URL.createObjectURL(file)} alt={file.name}
                                            className="h-16 w-16 object-cover rounded-lg border border-gray-200" />
                                        <button onClick={() => removeAttachment(i)}
                                            className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full text-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                            <i className="fas fa-times" style={{ fontSize: '8px' }}></i>
                                        </button>
                                    </div>
                                ))}
                                <button onClick={() => fileInputRef.current?.click()}
                                    className="h-16 w-16 border-2 border-dashed border-gray-300 rounded-lg flex items-center justify-center text-gray-400 hover:border-primary hover:text-primary transition-colors text-xl">
                                    <i className="fas fa-plus"></i>
                                </button>
                            </div>
                        )}

                        <div className="flex gap-2">
                            <div className="flex-1 relative">
                                <textarea
                                    value={replyText}
                                    onChange={e => setReplyText(e.target.value)}
                                    placeholder="Type your reply, or use AI Reply to draft one..."
                                    rows={3}
                                    className={`w-full px-4 py-2.5 border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white resize-none transition-all ${replyText && !aiLoading ? 'border-violet-300 bg-violet-50/30' : 'border-gray-200'}`}
                                />
                            </div>
                            <div className="flex flex-col gap-2 self-end">
                                <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFileChange} />
                                <button
                                    onClick={() => fileInputRef.current?.click()}
                                    className="w-10 h-10 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-500 hover:text-primary flex items-center justify-center transition-colors"
                                    title="Attach images"
                                >
                                    <i className="fas fa-paperclip"></i>
                                </button>
                                <button
                                    onClick={handleReply}
                                    disabled={(!replyText.trim() && attachments.length === 0) || saving}
                                    className="w-10 h-10 bg-primary hover:bg-primaryDark text-white rounded-xl text-sm font-bold shadow-sm transition-all disabled:opacity-50 flex items-center justify-center"
                                    title="Send reply"
                                >
                                    {saving
                                        ? <i className="fas fa-spinner fa-spin text-xs"></i>
                                        : <i className="fas fa-paper-plane text-xs"></i>}
                                </button>
                            </div>
                        </div>
                        {uploading && (
                            <div className="text-xs text-blue-500 flex items-center gap-1.5 animate-pulse">
                                <i className="fas fa-cloud-upload-alt"></i> Uploading images...
                            </div>
                        )}
                    </div>
                </div>
            )}

            {lightbox && (
                <div className="fixed inset-0 bg-black/80 z-[9999] flex items-center justify-center p-4" onClick={() => setLightbox(null)}>
                    <div className="relative max-w-4xl max-h-full">
                        <img src={lightbox} alt="attachment" className="max-w-full max-h-[85vh] object-contain rounded-xl shadow-2xl" />
                        <button onClick={() => setLightbox(null)} className="absolute -top-3 -right-3 w-8 h-8 bg-white text-gray-800 rounded-full flex items-center justify-center shadow-lg hover:bg-gray-100">
                            <i className="fas fa-times text-sm"></i>
                        </button>
                        <a href={lightbox} download target="_blank" rel="noreferrer"
                            className="absolute bottom-3 right-3 bg-white text-gray-800 px-3 py-1.5 rounded-lg text-xs font-bold shadow-lg hover:bg-gray-100 flex items-center gap-1.5"
                            onClick={e => e.stopPropagation()}>
                            <i className="fas fa-download"></i> Download
                        </a>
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

import React, { useState, useEffect, useRef } from 'react';

const ADMIN_SECRET = import.meta.env.VITE_ADMIN_SECRET || '';
const apiHeaders = { 'Content-Type': 'application/json', 'x-admin-secret': ADMIN_SECRET };

interface Message {
    role: 'user' | 'assistant';
    content: string;
    ts: number;
    from: string;
}

interface Conversation {
    id: string;
    phone: string;
    profileName: string;
    lastMessage: string;
    lastReply: string;
    updatedAt: number;
    createdAt: number;
    messageCount: number;
}

interface ConversationDetail {
    phone: string;
    profileName: string;
    messages: Message[];
    updatedAt: number;
}

interface WAStatus {
    status: 'disconnected' | 'qr' | 'connecting' | 'connected';
    connected: boolean;
    hasQR: boolean;
    phone: string | null;
}

function timeAgo(ts: number) {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return new Date(ts).toLocaleDateString();
}

export default function WhatsAppManager() {
    const [waStatus, setWaStatus] = useState<WAStatus>({ status: 'disconnected', connected: false, hasQR: false, phone: null });
    const [qrImage, setQrImage] = useState<string | null>(null);
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [selected, setSelected] = useState<string | null>(null);
    const [detail, setDetail] = useState<ConversationDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [detailLoading, setDetailLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [deleting, setDeleting] = useState<string | null>(null);
    const [connecting, setConnecting] = useState(false);
    const [disconnecting, setDisconnecting] = useState(false);
    const bottomRef = useRef<HTMLDivElement>(null);
    const pollRef = useRef<any>(null);

    useEffect(() => {
        fetchStatus();
        fetchConversations();
        pollRef.current = setInterval(fetchStatus, 4000);
        return () => clearInterval(pollRef.current);
    }, []);

    useEffect(() => {
        if (waStatus.hasQR) fetchQR();
        else setQrImage(null);
    }, [waStatus.hasQR, waStatus.status]);

    useEffect(() => {
        if (selected) fetchDetail(selected);
    }, [selected]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [detail]);

    async function fetchStatus() {
        try {
            const res = await fetch('/api/admin/whatsapp/status', { headers: apiHeaders });
            const data = await res.json();
            if (data.success) setWaStatus(data);
        } catch {}
    }

    async function fetchQR() {
        try {
            const res = await fetch('/api/admin/whatsapp/qr', { headers: apiHeaders });
            const data = await res.json();
            if (data.success) setQrImage(data.qr);
        } catch {}
    }

    async function fetchConversations() {
        setLoading(true);
        try {
            const res = await fetch('/api/admin/whatsapp/conversations', { headers: apiHeaders });
            const data = await res.json();
            if (data.success) setConversations(data.conversations);
        } catch {}
        setLoading(false);
    }

    async function fetchDetail(id: string) {
        setDetailLoading(true);
        try {
            const res = await fetch(`/api/admin/whatsapp/conversations/${id}`, { headers: apiHeaders });
            const data = await res.json();
            if (data.success) setDetail(data.conversation);
        } catch {}
        setDetailLoading(false);
    }

    async function handleConnect() {
        setConnecting(true);
        try {
            await fetch('/api/admin/whatsapp/connect', { method: 'POST', headers: apiHeaders });
        } catch {}
        setTimeout(() => setConnecting(false), 2000);
    }

    async function handleDisconnect() {
        if (!confirm('Disconnect WhatsApp? You will need to scan the QR code again to reconnect.')) return;
        setDisconnecting(true);
        try {
            await fetch('/api/admin/whatsapp/disconnect', { method: 'POST', headers: apiHeaders });
            setQrImage(null);
        } catch {}
        setDisconnecting(false);
    }

    async function handleDelete(id: string) {
        if (!confirm('Delete this conversation? This cannot be undone.')) return;
        setDeleting(id);
        try {
            await fetch(`/api/admin/whatsapp/conversations/${id}`, { method: 'DELETE', headers: apiHeaders });
            setConversations(prev => prev.filter(c => c.id !== id));
            if (selected === id) { setSelected(null); setDetail(null); }
        } catch {}
        setDeleting(null);
    }

    const filtered = conversations.filter(c =>
        c.profileName?.toLowerCase().includes(search.toLowerCase()) ||
        c.phone?.includes(search)
    );

    const statusColor = {
        connected: 'bg-green-500',
        qr: 'bg-yellow-500',
        connecting: 'bg-blue-500',
        disconnected: 'bg-gray-400',
    }[waStatus.status];

    const statusLabel = {
        connected: `Connected${waStatus.phone ? ` · +${waStatus.phone}` : ''}`,
        qr: 'Scan QR Code',
        connecting: 'Connecting...',
        disconnected: 'Disconnected',
    }[waStatus.status];

    return (
        <div className="h-full flex flex-col gap-4">
            {/* Connection Card */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 flex-shrink-0">
                <div className="flex items-center justify-between flex-wrap gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-11 h-11 bg-green-500 rounded-xl flex items-center justify-center shadow">
                            <i className="fab fa-whatsapp text-white text-2xl"></i>
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-gray-800">WhatsApp AI Support</h2>
                            <div className="flex items-center gap-2 mt-0.5">
                                <span className={`w-2 h-2 rounded-full ${statusColor} inline-block`}></span>
                                <span className="text-sm text-gray-500">{statusLabel}</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {waStatus.status === 'disconnected' && (
                            <button
                                onClick={handleConnect}
                                disabled={connecting}
                                className="flex items-center gap-2 px-4 py-2 bg-green-500 hover:bg-green-600 text-white rounded-lg text-sm font-semibold transition-colors shadow"
                            >
                                {connecting
                                    ? <><i className="fas fa-spinner fa-spin"></i> Connecting...</>
                                    : <><i className="fab fa-whatsapp"></i> Connect WhatsApp</>}
                            </button>
                        )}
                        {waStatus.status === 'connecting' && (
                            <span className="text-sm text-blue-600 flex items-center gap-2">
                                <i className="fas fa-spinner fa-spin"></i> Generating QR code...
                            </span>
                        )}
                        {waStatus.status === 'connected' && (
                            <button
                                onClick={handleDisconnect}
                                disabled={disconnecting}
                                className="flex items-center gap-2 px-4 py-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-sm font-semibold transition-colors border border-red-200"
                            >
                                {disconnecting
                                    ? <i className="fas fa-spinner fa-spin"></i>
                                    : <i className="fas fa-unlink"></i>} Disconnect
                            </button>
                        )}
                        <button
                            onClick={fetchConversations}
                            className="flex items-center gap-2 px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg text-sm transition-colors"
                        >
                            <i className="fas fa-sync-alt"></i>
                        </button>
                    </div>
                </div>

                {/* QR Code */}
                {waStatus.status === 'qr' && (
                    <div className="mt-5 flex flex-col items-center">
                        <p className="text-sm text-gray-600 mb-3 font-medium">
                            Open WhatsApp on your secondary phone → <strong>Linked Devices</strong> → <strong>Link a Device</strong> → scan this QR
                        </p>
                        {qrImage ? (
                            <img src={qrImage} alt="WhatsApp QR Code" className="w-56 h-56 rounded-xl border-4 border-green-400 shadow-lg" />
                        ) : (
                            <div className="w-56 h-56 rounded-xl border-2 border-dashed border-gray-300 flex items-center justify-center text-gray-400">
                                <i className="fas fa-spinner fa-spin text-2xl"></i>
                            </div>
                        )}
                        <p className="text-xs text-gray-400 mt-3">QR code refreshes automatically. Keep this page open while scanning.</p>
                    </div>
                )}

                {/* Connected info */}
                {waStatus.status === 'connected' && (
                    <div className="mt-3 flex items-center gap-2 bg-green-50 border border-green-200 rounded-lg px-4 py-2">
                        <i className="fas fa-check-circle text-green-500"></i>
                        <span className="text-sm text-green-700 font-medium">
                            WhatsApp is connected and actively replying to customer messages with AI
                        </span>
                    </div>
                )}
            </div>

            {/* Conversations Panel */}
            <div className="flex-1 flex gap-4 min-h-0">
                {/* List */}
                <div className="w-80 flex-shrink-0 bg-white rounded-xl border border-gray-200 shadow-sm flex flex-col min-h-0">
                    <div className="p-3 border-b border-gray-100">
                        <div className="relative">
                            <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                            <input
                                type="text"
                                placeholder="Search conversations..."
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-400"
                            />
                        </div>
                    </div>
                    <div className="flex-1 overflow-y-auto">
                        {loading ? (
                            <div className="flex items-center justify-center h-32 text-gray-400">
                                <i className="fas fa-spinner fa-spin mr-2"></i> Loading...
                            </div>
                        ) : filtered.length === 0 ? (
                            <div className="flex flex-col items-center justify-center h-40 text-gray-400 px-4 text-center">
                                <i className="fab fa-whatsapp text-4xl mb-2 text-green-300"></i>
                                <p className="text-sm font-medium">No conversations yet</p>
                                <p className="text-xs mt-1">Connect WhatsApp above and messages will appear here</p>
                            </div>
                        ) : (
                            filtered.map(conv => (
                                <div
                                    key={conv.id}
                                    onClick={() => setSelected(conv.id)}
                                    className={`flex items-start gap-3 p-3 cursor-pointer border-b border-gray-50 hover:bg-gray-50 transition-colors ${selected === conv.id ? 'bg-green-50 border-l-2 border-l-green-500' : ''}`}
                                >
                                    <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0">
                                        <span className="text-green-700 font-bold text-sm">
                                            {(conv.profileName || conv.phone).charAt(0).toUpperCase()}
                                        </span>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between">
                                            <span className="font-semibold text-sm text-gray-800 truncate">{conv.profileName || conv.phone}</span>
                                            <span className="text-xs text-gray-400 flex-shrink-0 ml-1">{timeAgo(conv.updatedAt)}</span>
                                        </div>
                                        <p className="text-xs text-gray-500 truncate mt-0.5">{conv.lastMessage}</p>
                                        <span className="text-xs text-green-600">{conv.messageCount} messages</span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* Thread */}
                <div className="flex-1 bg-white rounded-xl border border-gray-200 shadow-sm flex flex-col min-h-0">
                    {!selected ? (
                        <div className="flex-1 flex flex-col items-center justify-center text-gray-400">
                            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mb-4">
                                <i className="fab fa-whatsapp text-3xl text-green-400"></i>
                            </div>
                            <p className="font-medium text-gray-600">Select a conversation</p>
                            <p className="text-sm mt-1">to view the message thread</p>
                        </div>
                    ) : detailLoading ? (
                        <div className="flex-1 flex items-center justify-center text-gray-400">
                            <i className="fas fa-spinner fa-spin mr-2"></i> Loading messages...
                        </div>
                    ) : detail ? (
                        <>
                            <div className="p-4 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center">
                                        <span className="text-green-700 font-bold">
                                            {(detail.profileName || detail.phone).charAt(0).toUpperCase()}
                                        </span>
                                    </div>
                                    <div>
                                        <p className="font-bold text-gray-800">{detail.profileName || detail.phone}</p>
                                        <p className="text-xs text-gray-500">+{detail.phone}</p>
                                    </div>
                                </div>
                                <button
                                    onClick={() => handleDelete(selected)}
                                    disabled={deleting === selected}
                                    className="text-red-400 hover:text-red-600 transition-colors px-3 py-1.5 rounded-lg hover:bg-red-50 text-sm"
                                >
                                    {deleting === selected ? <i className="fas fa-spinner fa-spin"></i> : <><i className="fas fa-trash mr-1"></i>Delete</>}
                                </button>
                            </div>
                            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50">
                                {(detail.messages || []).map((msg, i) => (
                                    <div key={i} className={`flex ${msg.role === 'user' ? 'justify-start' : 'justify-end'}`}>
                                        <div className={`max-w-xs lg:max-w-md xl:max-w-lg px-4 py-2.5 rounded-2xl text-sm shadow-sm ${
                                            msg.role === 'user'
                                                ? 'bg-white text-gray-800 rounded-tl-sm border border-gray-100'
                                                : 'bg-green-500 text-white rounded-tr-sm'
                                        }`}>
                                            <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                                            <p className={`text-xs mt-1.5 ${msg.role === 'user' ? 'text-gray-400' : 'text-green-100'}`}>
                                                {msg.role === 'user' ? msg.from : '🤖 Eccohost AI'} · {timeAgo(msg.ts)}
                                            </p>
                                        </div>
                                    </div>
                                ))}
                                <div ref={bottomRef} />
                            </div>
                        </>
                    ) : null}
                </div>
            </div>
        </div>
    );
}

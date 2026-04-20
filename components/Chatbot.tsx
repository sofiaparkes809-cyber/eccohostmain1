import React, { useState, useRef, useEffect } from 'react';
import { useContent } from '../context/ContentContext';
import { useChat } from '../context/ChatContext';
import { useLiveChat } from '../context/LiveChatContext';
import { useCurrency } from '../context/CurrencyContext';
import { ref, onValue, set, get, push } from 'firebase/database';
import { db } from '../firebaseConfig';

interface Message {
    role: 'user' | 'model';
    text: string;
    attachment?: string; // Data URL for display
    timestamp?: number; 
}

// --- MARKDOWN RENDERER ---
const renderMarkdown = (text: string): React.ReactNode => {
    const lines = text.split('\n');
    const elements: React.ReactNode[] = [];
    let listItems: string[] = [];
    let listType: 'ul' | 'ol' | null = null;
    let keyCounter = 0;

    const flushList = () => {
        if (listItems.length === 0) return;
        if (listType === 'ol') {
            elements.push(
                <ol key={keyCounter++} className="list-decimal list-inside space-y-1 my-1 pl-1">
                    {listItems.map((item, i) => <li key={i} className="text-sm leading-relaxed">{inlineMarkdown(item)}</li>)}
                </ol>
            );
        } else {
            elements.push(
                <ul key={keyCounter++} className="list-disc list-inside space-y-1 my-1 pl-1">
                    {listItems.map((item, i) => <li key={i} className="text-sm leading-relaxed">{inlineMarkdown(item)}</li>)}
                </ul>
            );
        }
        listItems = [];
        listType = null;
    };

    for (const line of lines) {
        const olMatch = line.match(/^\s*\d+\.\s+(.*)/);
        const ulMatch = line.match(/^\s*[-*]\s+(.*)/);

        if (olMatch) {
            if (listType === 'ul') flushList();
            listType = 'ol';
            listItems.push(olMatch[1]);
        } else if (ulMatch) {
            if (listType === 'ol') flushList();
            listType = 'ul';
            listItems.push(ulMatch[1]);
        } else {
            flushList();
            if (line.trim() === '') {
                elements.push(<div key={keyCounter++} className="h-2" />);
            } else if (line.startsWith('### ')) {
                elements.push(<p key={keyCounter++} className="font-bold text-sm mt-2">{inlineMarkdown(line.slice(4))}</p>);
            } else if (line.startsWith('## ')) {
                elements.push(<p key={keyCounter++} className="font-bold text-sm mt-2">{inlineMarkdown(line.slice(3))}</p>);
            } else {
                elements.push(<p key={keyCounter++} className="text-sm leading-relaxed">{inlineMarkdown(line)}</p>);
            }
        }
    }
    flushList();
    return <div className="space-y-0.5">{elements}</div>;
};

const inlineMarkdown = (text: string): React.ReactNode => {
    const parts: React.ReactNode[] = [];
    let remaining = text;
    let key = 0;

    while (remaining.length > 0) {
        // Bold
        const boldMatch = remaining.match(/^(.*?)\*\*(.+?)\*\*(.*)/s);
        // Inline code
        const codeMatch = remaining.match(/^(.*?)`(.+?)`(.*)/s);
        // URL  (http/https)
        const urlMatch = remaining.match(/^(.*?)(https?:\/\/[^\s\])"']+)(.*)/s);

        const firstBold = boldMatch ? boldMatch[1].length : Infinity;
        const firstCode = codeMatch ? codeMatch[1].length : Infinity;
        const firstUrl  = urlMatch  ? urlMatch[1].length  : Infinity;
        const first = Math.min(firstBold, firstCode, firstUrl);

        if (first === Infinity) {
            parts.push(<span key={key++}>{remaining}</span>);
            break;
        }
        if (first === firstBold) {
            if (boldMatch[1]) parts.push(<span key={key++}>{boldMatch[1]}</span>);
            parts.push(<strong key={key++} className="font-semibold">{boldMatch[2]}</strong>);
            remaining = boldMatch[3];
        } else if (first === firstCode) {
            if (codeMatch[1]) parts.push(<span key={key++}>{codeMatch[1]}</span>);
            parts.push(<code key={key++} className="bg-gray-100 text-gray-800 text-xs px-1 py-0.5 rounded font-mono">{codeMatch[2]}</code>);
            remaining = codeMatch[3];
        } else {
            if (urlMatch[1]) parts.push(<span key={key++}>{urlMatch[1]}</span>);
            parts.push(
                <a key={key++} href={urlMatch[2]} target="_blank" rel="noopener noreferrer"
                   className="text-blue-600 underline underline-offset-2 hover:text-blue-800 break-all">
                    {urlMatch[2]}
                </a>
            );
            remaining = urlMatch[3];
        }
    }
    return <>{parts}</>;
};

// --- COOKIE HELPER ---
const setCookie = (name: string, value: string, days: number) => {
    let expires = "";
    if (days) {
        const date = new Date();
        date.setTime(date.getTime() + (days * 24 * 60 * 60 * 1000));
        expires = "; expires=" + date.toUTCString();
    }
    document.cookie = name + "=" + (value || "") + expires + "; path=/; SameSite=Lax";
};

const getCookie = (name: string) => {
    const nameEQ = name + "=";
    const ca = document.cookie.split(';');
    for (let i = 0; i < ca.length; i++) {
        let c = ca[i];
        while (c.charAt(0) === ' ') c = c.substring(1, c.length);
        if (c.indexOf(nameEQ) === 0) return c.substring(nameEQ.length, c.length);
    }
    return null;
};

// --- INLINE SVG ICONS ---
const Icons = {
    Chat: () => <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>,
    Close: () => <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>,
    Send: () => <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>,
    Paperclip: () => <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>,
    Robot: () => <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="10" rx="2"></rect><circle cx="12" cy="5" r="2"></circle><path d="M12 7v4"></path><line x1="8" y1="16" x2="8" y2="16"></line><line x1="16" y1="16" x2="16" y2="16"></line></svg>,
    User: () => <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>,
    Headset: () => <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"></path><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"></path></svg>,
    Ticket: () => <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>,
    Envelope: () => <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>,
    Check: () => <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>,
    Loader: () => <svg className="animate-spin" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="2" x2="12" y2="6"></line><line x1="12" y1="18" x2="12" y2="22"></line><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line><line x1="2" y1="12" x2="6" y2="12"></line><line x1="18" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line></svg>,
    LogOut: () => <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>,
    Trash: () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
};

const Chatbot: React.FC = () => {
    const { isOpen, setIsOpen, toggleChat } = useChat();
    const { startSession, sendMessage, endSession, currentSessionId, sessions, setTyping } = useLiveChat();
    const { content } = useContent();
    const { convertPrice, currency } = useCurrency();

    const [visitorId, setVisitorId] = useState<string | null>(null);

    useEffect(() => {
        let vid = getCookie('eccohost_visitor_id');
        if (!vid) {
            vid = 'v_' + Math.random().toString(36).substr(2, 9) + Date.now();
            setCookie('eccohost_visitor_id', vid, 30);
        }
        setVisitorId(vid);
    }, []);

    const [messages, setMessages] = useState<Message[]>([]);
    const messagesRef = useRef<Message[]>([]);
    const welcomeSentRef = useRef(false);
    useEffect(() => {
        messagesRef.current = messages;
    }, [messages]);

    const [hasLoadedHistory, setHasLoadedHistory] = useState(false);
    
    const [chatMode, setChatMode] = useState<'ai' | 'live'>(() => {
        const saved = localStorage.getItem('eccohost_chat_mode');
        return (saved === 'live' || saved === 'ai') ? saved : 'ai';
    });

    const [isMinimized, setIsMinimized] = useState(false);
    const [unreadCount, setUnreadCount] = useState(0);
    const prevAiMsgCountRef = useRef(0);
    const prevLiveMsgCountRef = useRef(0);

    const playNotificationSound = () => {
        try {
            const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = 'sine';
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.12);
            gain.gain.setValueAtTime(0, ctx.currentTime);
            gain.gain.linearRampToValueAtTime(0.25, ctx.currentTime + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.6);
        } catch { /* browser may block before user interaction */ }
    };

    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [showOptions, setShowOptions] = useState(false);
    const [showEndConfirmation, setShowEndConfirmation] = useState(false);
    

    const fileInputRef = useRef<HTMLInputElement>(null);
    const [selectedFile, setSelectedFile] = useState<string | null>(null);
    const [fileName, setFileName] = useState<string | null>(null);
    const [uploadError, setUploadError] = useState<string | null>(null);

    const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isTypingRef = useRef(false);
    
    const [showTicketForm, setShowTicketForm] = useState(false);
    const [ticketData, setTicketData] = useState({ name: '', email: '', subject: '', message: '' });
    const [ticketStatus, setTicketStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle');

    const [showPreChatForm, setShowPreChatForm] = useState(false);
    const [preChatData, setPreChatData] = useState({ name: '', email: '' });

    const messagesEndRef = useRef<HTMLDivElement>(null);
    
    useEffect(() => {
        if (!visitorId) return;

        const aiChatRef = ref(db, `ai_chats/${visitorId}/messages`);
        const unsubscribe = onValue(aiChatRef, (snapshot) => {
            const data = snapshot.val();
            if (data) {
                const loadedMessages = Object.values(data) as Message[];
                loadedMessages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
                setMessages(loadedMessages);
            }
            setHasLoadedHistory(true);
        }, (error) => {
            console.warn("Firebase read error:", error);
            setHasLoadedHistory(true);
        });

        return () => unsubscribe();
    }, [visitorId]);

    useEffect(() => {
        localStorage.setItem('eccohost_chat_mode', chatMode);
    }, [chatMode]);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        if (!showTicketForm && !showPreChatForm && !showEndConfirmation) {
            scrollToBottom();
        }
    }, [messages, isOpen, showTicketForm, showPreChatForm, sessions, currentSessionId, showOptions, selectedFile, showEndConfirmation, isLoading]);

    useEffect(() => {
        if (currentSessionId && sessions[currentSessionId]) {
            if (sessions[currentSessionId].status !== 'ended') {
                if (chatMode !== 'live') setChatMode('live');
                setShowOptions(false);
                setShowPreChatForm(false);
            } else {
                if (chatMode === 'live') {
                    setChatMode('ai');
                    const generateCloseMessage = async () => {
                        let closeText = `The live chat session has ended. 💬 I'm still here if you need anything — feel free to ask!`;
                        try {
                            const res = await fetch('/api/chat', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    messages: [{
                                        role: 'user',
                                        content: `You are Eccofy, the AI support assistant for Eccohost. The live chat session has just ended. Write a short, warm closing message (1-2 sentences) letting the visitor know the chat is now closed and you're still available as an AI assistant for any questions. Be friendly and vary the wording. Include one suitable emoji.`
                                    }]
                                })
                            });
                            if (res.ok) {
                                const data = await res.json();
                                const aiText = data.choices?.[0]?.message?.content;
                                if (aiText) closeText = aiText;
                            }
                        } catch { /* use default */ }
                        const msg: Message = { role: 'model', text: closeText, timestamp: Date.now() };
                        setMessages(prev => [...prev, msg]);
                        if (visitorId) push(ref(db, `ai_chats/${visitorId}/messages`), msg);
                    };
                    generateCloseMessage();
                }
            }
        } 
    }, [sessions, currentSessionId]);

    const getSystemInstruction = () => {
        return `You are Eccofy, the AI support assistant for Eccohost (eccohost.com) — a professional web hosting company offering Shared Hosting (from $0.90/mo), WordPress Hosting, VPS, and Cloud Hosting.

Formatting rules (MUST follow):
- Use numbered lists (1. 2. 3.) for step-by-step instructions.
- Use bullet points (- item) for feature lists or options.
- Use **bold** for important terms, UI buttons, or section headers.
- Keep paragraphs short — one idea per line.
- When referencing a URL, write it as a plain hyperlink on its own line, e.g.: https://eccohost.com/register
- Do NOT wrap URLs in "👉" emoji prefix or any decorative text.
- Do NOT use excessive emojis — at most one per response, only if genuinely helpful.
- Do NOT add a generic tip at the end of every message.
- Keep responses concise. If steps are long, break them into clear numbered steps.

Always refer to the website as eccohost.com (NOT eccohostdashboard.com).
If the user uploads an image, acknowledge that you can see it.
Tone: professional, helpful, and clear.`;
    };

    const generateWelcomeMessage = async () => {
        if (welcomeSentRef.current) return;
        if (messagesRef.current.length > 0) return;
        welcomeSentRef.current = true;

        setIsLoading(true);
        // Small delay so the opening animation finishes first
        await new Promise(resolve => setTimeout(resolve, 600));

        let welcomeText = `Hi, I am Eccofy! 👋 Welcome to Eccohost. I'm here to help you with anything you need — feel free to ask!`;

        try {
            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    messages: [{
                        role: 'user',
                        content: `You are Eccofy, the AI support assistant for Eccohost (a web hosting company). Write a short, warm, unique welcome greeting. IMPORTANT: always start with exactly "Hi, I am Eccofy!" then add one friendly sentence inviting the visitor to ask for help. Be creative and vary it each time. Include one relevant emoji somewhere. Do not mention prices or specific products.`
                    }]
                })
            });
            if (res.ok) {
                const data = await res.json();
                const aiText = data.choices?.[0]?.message?.content;
                if (aiText) welcomeText = aiText;
            }
        } catch {
            // Fall through to default message
        }

        if (messagesRef.current.length <= 1) {
            const msg: Message = { role: 'model', text: welcomeText, timestamp: Date.now() };
            setMessages(prev => [...prev, msg]);
            if (visitorId) push(ref(db, `ai_chats/${visitorId}/messages`), msg);
        }

        setIsLoading(false);
    };

    useEffect(() => {
        const timer = setTimeout(() => setIsOpen(true), 1000);
        return () => clearTimeout(timer);
    }, []);

    useEffect(() => {
        if (isOpen && hasLoadedHistory && !isLoading) {
            generateWelcomeMessage();
        }
    }, [isOpen, hasLoadedHistory]);

    // Clear badge when chat is fully open (not minimized)
    useEffect(() => {
        if (isOpen && !isMinimized) setUnreadCount(0);
    }, [isOpen, isMinimized]);

    // Track new incoming AI messages while minimized or closed
    useEffect(() => {
        const count = messages.length;
        const prev = prevAiMsgCountRef.current;
        if (count > prev) {
            const newMsgs = messages.slice(prev);
            if ((!isOpen || isMinimized) && newMsgs.some(m => m.role === 'model')) {
                setUnreadCount(c => c + newMsgs.filter(m => m.role === 'model').length);
                playNotificationSound();
            }
        }
        prevAiMsgCountRef.current = count;
    }, [messages]);

    // Track new agent messages in live session while minimized or closed
    useEffect(() => {
        if (!currentSessionId || !sessions[currentSessionId]) return;
        const liveMsgs = sessions[currentSessionId].messages;
        const count = liveMsgs.length;
        const prev = prevLiveMsgCountRef.current;
        if (count > prev) {
            const newMsgs = liveMsgs.slice(prev);
            if ((!isOpen || isMinimized) && newMsgs.some(m => m.sender === 'agent')) {
                setUnreadCount(c => c + newMsgs.filter(m => m.sender === 'agent').length);
                playNotificationSound();
            }
        }
        prevLiveMsgCountRef.current = count;
    }, [sessions, currentSessionId]);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setInput(e.target.value);
        if (chatMode === 'live' && currentSessionId) {
            if (!isTypingRef.current) {
                isTypingRef.current = true;
                setTyping(currentSessionId, 'user', true);
            }
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            typingTimeoutRef.current = setTimeout(() => {
                isTypingRef.current = false;
                setTyping(currentSessionId, 'user', false);
            }, 2000);
        }
    };

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
        if (!validTypes.includes(file.type)) {
            setUploadError("⚠️ PNG, JPG, WEBP only.");
            setTimeout(() => setUploadError(null), 3000);
            return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
            if (typeof reader.result === 'string') {
                setSelectedFile(reader.result);
                setFileName(file.name);
            }
        };
        reader.readAsDataURL(file);
    };

    const clearFile = () => {
        setSelectedFile(null);
        setFileName(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const SUPPORT_KEYWORDS = [
        'live chat', 'live support', 'human agent', 'human support', 'real agent', 'real person',
        'talk to someone', 'talk to a person', 'talk to agent', 'talk to support',
        'speak to someone', 'speak to a person', 'speak to agent', 'speak to support',
        'connect me to', 'transfer me', 'contact support', 'contact agent',
        'support agent', 'support staff', 'support team', 'customer support',
        'i need help from', 'chat with agent', 'chat with human', 'chat with support',
        'human assistance', 'agent please', 'need an agent', 'need a human',
        'open ticket', 'submit ticket', 'create ticket', 'raise ticket', 'file ticket',
        'raise a complaint', 'complaint', 'escalate',
    ];

    const wantsSupportContact = (text: string) =>
        SUPPORT_KEYWORDS.some(k => text.toLowerCase().includes(k));

    const handleStartLiveChat = () => {
        if (!preChatData.name.trim() || !preChatData.email.trim()) return;
        startSession(preChatData.name.trim(), preChatData.email.trim());
        setChatMode('live');
        setShowPreChatForm(false);
        setPreChatData({ name: '', email: '' });
    };

    const handleSubmitTicket = async () => {
        if (!ticketData.name.trim() || !ticketData.email.trim() || !ticketData.subject.trim() || !ticketData.message.trim()) return;
        setTicketStatus('sending');
        try {
            const newTicket = {
                ticketNumber: 'TKT-' + Date.now(),
                subject: ticketData.subject.trim(),
                clientName: ticketData.name.trim(),
                clientEmail: ticketData.email.trim(),
                department: 'General',
                priority: 'medium',
                status: 'open',
                message: ticketData.message.trim(),
                replies: {},
                createdAt: Date.now(),
                updatedAt: Date.now(),
            };
            await push(ref(db, 'tickets'), newTicket);
            setTicketStatus('success');
            // Add confirmation message to chat after a short delay
            setTimeout(() => {
                const confirmMsg: Message = {
                    role: 'model',
                    text: `✅ Your ticket has been submitted successfully! Our team will get back to you at **${ticketData.email}** as soon as possible. You can also track your ticket in your client area.`,
                    timestamp: Date.now()
                };
                if (visitorId) push(ref(db, `ai_chats/${visitorId}/messages`), confirmMsg);
                setShowTicketForm(false);
                setTicketData({ name: '', email: '', subject: '', message: '' });
                setTicketStatus('idle');
            }, 1500);
        } catch {
            setTicketStatus('error');
        }
    };

    const handleSend = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!input.trim() && !selectedFile) return;
        
        const userMessage = input.trim();
        const currentFile = selectedFile;
        const currentFileName = fileName;

        setInput('');
        clearFile();
        setShowOptions(false);

        if (chatMode === 'live' && currentSessionId) {
             sendMessage(
                 currentSessionId, 
                 userMessage || 'Sent an attachment', 
                 'user',
                 currentFile ? { type: 'image', url: currentFile, name: currentFileName || 'image' } : undefined
             );
             return;
        }

        const newMsg: Message = { role: 'user', text: userMessage, timestamp: Date.now() };
        if (currentFile) newMsg.attachment = currentFile;
        setMessages(prev => [...prev, newMsg]);
        if (visitorId) push(ref(db, `ai_chats/${visitorId}/messages`), newMsg);

        // Detect if user wants to reach support and show the option cards
        if (userMessage && wantsSupportContact(userMessage)) {
            const offerMsg: Message = {
                role: 'model',
                text: "Of course! I can connect you with our support team. Please choose how you'd like to get help:",
                timestamp: Date.now()
            };
            if (visitorId) push(ref(db, `ai_chats/${visitorId}/messages`), offerMsg);
            setShowOptions(true);
            return;
        }
        
        setIsLoading(true);

        try {
            const apiMessages = [
                { role: "system", content: getSystemInstruction() },
                ...messages.slice(-8).map(m => ({
                    role: m.role === 'model' ? 'assistant' : 'user',
                    content: m.text + (m.attachment ? ' [User uploaded an image]' : '')
                })),
                { role: "user", content: userMessage + (currentFile ? ' [User uploaded an image]' : '') }
            ];

            const response = await fetch("/api/chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ messages: apiMessages })
            });

            if (!response.ok) throw new Error(`API Error`);
            const data = await response.json();
            const text = data.choices?.[0]?.message?.content || "I'm having trouble processing that right now.";
            
            const aiMsg: Message = { role: 'model', text: text, timestamp: Date.now() };
            if (visitorId) push(ref(db, `ai_chats/${visitorId}/messages`), aiMsg);

        } catch (error) {
            console.error("Deepseek Error:", error);
            const errMsg: Message = { role: 'model', text: "Connection error. Please try again later.", timestamp: Date.now() };
            if (visitorId) push(ref(db, `ai_chats/${visitorId}/messages`), errMsg);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <>
            {/* Minimized bar — chat is still active but collapsed */}
            {isOpen && isMinimized && (
                <div
                    className="fixed bottom-20 right-6 z-[2147483647] flex items-center gap-3 px-4 py-3 rounded-2xl shadow-2xl w-72 transition-all"
                    style={{ background: chatMode === 'live' ? '#2563eb' : '#182035' }}
                >
                    <div className="w-9 h-9 bg-white/10 rounded-full flex items-center justify-center flex-shrink-0 cursor-pointer" onClick={() => setIsMinimized(false)}>
                        {chatMode === 'live' ? <Icons.User /> : <Icons.Robot />}
                    </div>
                    <div className="flex-1 min-w-0 cursor-pointer" onClick={() => setIsMinimized(false)}>
                        <div className="font-bold text-sm text-white">Eccofy</div>
                        <div className="text-[10px] text-white/60 truncate">
                            {chatMode === 'live' ? 'Live Support' : 'AI Support Assistant'}
                        </div>
                    </div>
                    {unreadCount > 0 && (
                        <span className="bg-red-500 text-white text-[11px] font-bold rounded-full min-w-[20px] h-5 flex items-center justify-center px-1 flex-shrink-0 animate-bounce cursor-pointer" onClick={() => setIsMinimized(false)}>
                            {unreadCount > 9 ? '9+' : unreadCount}
                        </span>
                    )}
                    <svg className="w-4 h-4 text-white/70 flex-shrink-0 cursor-pointer" onClick={() => setIsMinimized(false)} fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><polyline points="18 15 12 9 6 15"/></svg>
                    <button
                        onClick={() => { setIsOpen(false); setIsMinimized(false); }}
                        className="w-6 h-6 flex items-center justify-center text-white/50 hover:text-white transition-colors ml-1 flex-shrink-0"
                        title="Close chat"
                    >
                        <Icons.Close />
                    </button>
                </div>
            )}

            {isOpen && !isMinimized && (
                <div className="fixed bottom-24 left-4 right-4 md:right-6 md:left-auto md:w-96 bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col z-[2147483648]" style={{ height: '450px', maxHeight: 'calc(100vh - 14rem)' }}>
                    {showEndConfirmation && (
                        <div className="absolute inset-0 bg-black/60 z-50 flex items-center justify-center p-6 animate-fade-in backdrop-blur-sm">
                            <div className="bg-white rounded-2xl p-6 shadow-2xl w-full text-center">
                                <h3 className="text-xl font-bold text-gray-800 mb-2">End Conversation?</h3>
                                <div className="flex gap-3 mt-4">
                                    <button onClick={() => setShowEndConfirmation(false)} className="flex-1 py-3 bg-gray-100 rounded-xl font-bold">Cancel</button>
                                    <button onClick={() => { endSession(currentSessionId!); setShowEndConfirmation(false); }} className="flex-1 py-3 bg-red-500 text-white rounded-xl font-bold">End Chat</button>
                                </div>
                            </div>
                        </div>
                    )}

                    {showPreChatForm && (
                        <div className="absolute inset-0 bg-white z-50 flex flex-col p-6 overflow-y-auto">
                            <div className="flex items-center gap-3 mb-5">
                                <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 flex-shrink-0">
                                    <Icons.User />
                                </div>
                                <div>
                                    <h3 className="font-bold text-gray-800 text-base">Connect to Live Support</h3>
                                    <p className="text-xs text-gray-500">A real agent will join your session shortly</p>
                                </div>
                            </div>
                            <div className="space-y-3 flex-1">
                                <div>
                                    <label className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1.5 block">Your Name</label>
                                    <input
                                        type="text"
                                        value={preChatData.name}
                                        onChange={e => setPreChatData(p => ({ ...p, name: e.target.value }))}
                                        placeholder="Enter your name"
                                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary transition-colors"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1.5 block">Email Address</label>
                                    <input
                                        type="email"
                                        value={preChatData.email}
                                        onChange={e => setPreChatData(p => ({ ...p, email: e.target.value }))}
                                        placeholder="Enter your email"
                                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary transition-colors"
                                    />
                                </div>
                                <p className="text-xs text-gray-400 pt-1">Our support team is available 24/7. Average response time is under 2 minutes.</p>
                            </div>
                            <div className="flex gap-2 mt-5">
                                <button
                                    onClick={() => setShowPreChatForm(false)}
                                    className="flex-1 py-2.5 bg-gray-100 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-200 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleStartLiveChat}
                                    disabled={!preChatData.name.trim() || !preChatData.email.trim()}
                                    className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-bold disabled:opacity-40 hover:bg-blue-700 transition-colors"
                                >
                                    Start Live Chat
                                </button>
                            </div>
                        </div>
                    )}

                    {showTicketForm && (
                        <div className="absolute inset-0 bg-white z-50 flex flex-col overflow-y-auto">
                            {ticketStatus === 'success' ? (
                                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                                    <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mb-4">
                                        <svg className="w-8 h-8 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                                    </div>
                                    <h3 className="text-lg font-bold text-gray-800 mb-2">Ticket Submitted!</h3>
                                    <p className="text-sm text-gray-500">We'll get back to you at your email address shortly. Closing in a moment...</p>
                                </div>
                            ) : (
                                <>
                                    <div className="flex items-center gap-3 px-5 pt-5 pb-4 border-b border-gray-100">
                                        <div className="w-10 h-10 bg-orange-100 rounded-full flex items-center justify-center text-lg flex-shrink-0">🎫</div>
                                        <div>
                                            <h3 className="font-bold text-gray-800 text-base">Open a Support Ticket</h3>
                                            <p className="text-xs text-gray-500">We'll reply to your email within 24 hours</p>
                                        </div>
                                    </div>
                                    <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
                                        <div className="grid grid-cols-2 gap-3">
                                            <div>
                                                <label className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1 block">Name</label>
                                                <input type="text" value={ticketData.name} onChange={e => setTicketData(p => ({ ...p, name: e.target.value }))} placeholder="Your name" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-orange-400 transition-colors" />
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1 block">Email</label>
                                                <input type="email" value={ticketData.email} onChange={e => setTicketData(p => ({ ...p, email: e.target.value }))} placeholder="your@email.com" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-orange-400 transition-colors" />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1 block">Subject</label>
                                            <input type="text" value={ticketData.subject} onChange={e => setTicketData(p => ({ ...p, subject: e.target.value }))} placeholder="Brief description of your issue" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-orange-400 transition-colors" />
                                        </div>
                                        <div>
                                            <label className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1 block">Message</label>
                                            <textarea value={ticketData.message} onChange={e => setTicketData(p => ({ ...p, message: e.target.value }))} placeholder="Please describe your issue in detail..." rows={4} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-orange-400 transition-colors resize-none" />
                                        </div>
                                        {ticketStatus === 'error' && <p className="text-xs text-red-500">Something went wrong. Please try again.</p>}
                                    </div>
                                    <div className="flex gap-2 px-5 pb-5 pt-2">
                                        <button onClick={() => { setShowTicketForm(false); setShowOptions(true); }} className="flex-1 py-2.5 bg-gray-100 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-200 transition-colors">Back</button>
                                        <button
                                            onClick={handleSubmitTicket}
                                            disabled={ticketStatus === 'sending' || !ticketData.name.trim() || !ticketData.email.trim() || !ticketData.subject.trim() || !ticketData.message.trim()}
                                            className="flex-1 py-2.5 bg-orange-500 text-white rounded-xl text-sm font-bold disabled:opacity-40 hover:bg-orange-600 transition-colors"
                                        >
                                            {ticketStatus === 'sending' ? 'Submitting…' : 'Submit Ticket'}
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    <div className={`${chatMode === 'live' ? 'bg-blue-600' : 'bg-[#182035]'} p-4 flex justify-between items-center text-white transition-colors duration-500`}>
                        <div className="flex items-center">
                            <div className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center mr-3 relative">
                                {chatMode === 'live' ? <Icons.User /> : <Icons.Robot />}
                                <div className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-green-400 rounded-full border-2 border-secondary"></div>
                            </div>
                            <div>
                                <h3 className="font-bold">Eccofy</h3>
                                <span className="text-[10px] opacity-70 uppercase tracking-wider font-bold">
                                    {chatMode === 'live' ? 'Live Support' : 'Automated support agent'}
                                </span>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            {chatMode === 'live' && <button onClick={() => setShowEndConfirmation(true)} className="text-xs bg-red-500/20 px-2 py-1 rounded"><Icons.LogOut /></button>}
                            <button onClick={() => setIsMinimized(true)} className="hover:opacity-70"><Icons.Close /></button>
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-4 bg-gray-50 space-y-4 custom-scrollbar">
                        {chatMode === 'ai' ? (
                            messages.map((msg, idx) => (
                                <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                    <div className={`max-w-[80%] p-3 rounded-2xl text-sm ${msg.role === 'user' ? 'bg-primary text-white rounded-tr-none' : 'bg-white border border-gray-200 rounded-tl-none shadow-sm'}`}>
                                        {msg.attachment && <img src={msg.attachment} className="max-w-full rounded-lg mb-2 border border-black/5" alt="attachment" />}
                                        {msg.role === 'model'
                                            ? renderMarkdown(msg.text)
                                            : <div className="whitespace-pre-wrap leading-relaxed text-sm">{msg.text}</div>}
                                    </div>
                                </div>
                            ))
                        ) : (
                            currentSessionId && sessions[currentSessionId] && sessions[currentSessionId].messages.map((msg, idx) => {
                                if (msg.sender === 'system') return <div key={idx} className="text-center"><span className="text-[10px] bg-gray-200 px-2 py-1 rounded-full text-gray-500">{msg.text}</span></div>;
                                const isUser = msg.sender === 'user';
                                return (
                                    <div key={idx} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                                        <div className={`max-w-[80%] p-3 rounded-2xl text-sm ${isUser ? 'bg-primary text-white rounded-tr-none' : 'bg-white border border-gray-200 rounded-tl-none shadow-sm'}`}>
                                            {msg.attachment && <img src={msg.attachment.url} className="max-w-full rounded-lg mb-2" alt="attachment" />}
                                            {msg.text && <div className="leading-relaxed">{msg.text}</div>}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                        {/* AI thinking indicator */}
                        {isLoading && (
                            <div className="flex justify-start">
                                <div className="bg-white border border-gray-200 px-4 py-3 rounded-2xl rounded-tl-none shadow-sm flex items-center gap-1.5">
                                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0s'}}></div>
                                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0.15s'}}></div>
                                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0.3s'}}></div>
                                </div>
                            </div>
                        )}

                        {/* Live agent typing indicator */}
                        {chatMode === 'live' && currentSessionId && sessions[currentSessionId]?.typing?.agent && (
                            <div className="flex justify-start items-end gap-2">
                                <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0 mb-1">
                                    <svg className="w-3 h-3 text-blue-600" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/></svg>
                                </div>
                                <div className="bg-white border border-blue-100 px-4 py-3 rounded-2xl rounded-tl-none shadow-sm flex items-center gap-1.5">
                                    <div className="w-2 h-2 bg-blue-400 rounded-full animate-bounce" style={{animationDelay: '0s'}}></div>
                                    <div className="w-2 h-2 bg-blue-400 rounded-full animate-bounce" style={{animationDelay: '0.15s'}}></div>
                                    <div className="w-2 h-2 bg-blue-400 rounded-full animate-bounce" style={{animationDelay: '0.3s'}}></div>
                                </div>
                            </div>
                        )}

                        {/* Support option cards */}
                        {showOptions && chatMode === 'ai' && (
                            <div className="flex justify-start">
                                <div className="w-full max-w-[88%]">
                                    <div className="grid grid-cols-2 gap-2 mt-1">
                                        <button
                                            onClick={() => { setShowOptions(false); setShowTicketForm(true); }}
                                            className="flex flex-col items-center gap-2 p-4 bg-white border-2 border-orange-200 hover:border-orange-400 rounded-2xl text-center transition-all hover:shadow-md group"
                                        >
                                            <span className="text-2xl">🎫</span>
                                            <span className="text-sm font-bold text-gray-800">Open Ticket</span>
                                            <span className="text-[11px] text-gray-500 leading-tight">Get a response within 24 hours</span>
                                        </button>
                                        <button
                                            onClick={() => { setShowOptions(false); setShowPreChatForm(true); }}
                                            className="flex flex-col items-center gap-2 p-4 bg-white border-2 border-blue-200 hover:border-blue-500 rounded-2xl text-center transition-all hover:shadow-md group"
                                        >
                                            <span className="text-2xl">💬</span>
                                            <span className="text-sm font-bold text-gray-800">Live Chat</span>
                                            <span className="text-[11px] text-gray-500 leading-tight">Chat with a real agent now</span>
                                        </button>
                                    </div>
                                    <button
                                        onClick={() => setShowOptions(false)}
                                        className="mt-2 text-[11px] text-gray-400 hover:text-gray-600 w-full text-center"
                                    >
                                        Dismiss
                                    </button>
                                </div>
                            </div>
                        )}

                        <div ref={messagesEndRef} />
                    </div>

                    {/* Image Attachment Preview */}
                    {selectedFile && (
                        <div className="px-4 py-2 bg-white border-t border-gray-100 flex items-center">
                            <div className="relative h-12 w-12 mr-3 group">
                                <img src={selectedFile} className="h-full w-full object-cover rounded-lg border" alt="preview" />
                                <button onClick={clearFile} className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center">
                                    <Icons.Trash />
                                </button>
                            </div>
                            <div className="flex-1 overflow-hidden">
                                <div className="text-[10px] font-bold text-gray-400 uppercase">Ready to send</div>
                                <div className="text-xs text-gray-500 truncate">{fileName}</div>
                            </div>
                        </div>
                    )}

                    <div className="px-3 pb-1 pt-0 text-center bg-white">
                        <span className="text-[10px] text-gray-400 font-medium tracking-tight">Powered by Eccohost</span>
                    </div>

                    <form onSubmit={handleSend} className="p-3 bg-white border-t border-gray-100 flex items-center gap-2">
                        <input type="file" ref={fileInputRef} accept="image/*" className="hidden" onChange={handleFileSelect} />
                        <button type="button" onClick={() => fileInputRef.current?.click()} className="w-10 h-10 flex items-center justify-center text-gray-400 hover:text-primary">
                            <Icons.Paperclip />
                        </button>
                        <input 
                            type="text" 
                            value={input} 
                            onChange={handleInputChange} 
                            placeholder={selectedFile ? "Add a caption..." : "Ask me anything..."} 
                            className="flex-grow bg-gray-100 rounded-xl px-4 py-2 focus:outline-none text-sm" 
                        />
                        <button 
                            type="submit" 
                            disabled={!input.trim() && !selectedFile}
                            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${input.trim() || selectedFile ? 'bg-primary text-white shadow-lg' : 'bg-gray-100 text-gray-300'}`}
                        >
                            <Icons.Send />
                        </button>
                    </form>
                </div>
            )}
            
            {/* Only show floating button when the minimize bar is NOT active */}
            {!(isOpen && isMinimized) && (
                <div className="fixed bottom-6 right-6 z-[2147483647]">
                    <button
                        onClick={() => {
                            if (!isOpen) {
                                setIsOpen(true);
                                setIsMinimized(false);
                            } else {
                                setIsOpen(false);
                                setIsMinimized(false);
                            }
                        }}
                        className={`w-14 h-14 rounded-full shadow-lg flex items-center justify-center text-white bg-primary hover:bg-primaryDark transition-all active:scale-95 ${!isOpen && unreadCount > 0 ? 'animate-bounce' : ''}`}
                    >
                        {isOpen ? <Icons.Close /> : <Icons.Chat />}
                    </button>
                    {!isOpen && unreadCount > 0 && (
                        <span className="absolute -top-1 -right-1 min-w-[22px] h-[22px] bg-red-500 text-white text-[11px] font-bold rounded-full flex items-center justify-center px-1 shadow-md ring-2 ring-white pointer-events-none">
                            {unreadCount > 9 ? '9+' : unreadCount}
                        </span>
                    )}
                </div>
            )}
        </>
    );
};

export default Chatbot;

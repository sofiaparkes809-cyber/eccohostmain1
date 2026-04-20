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
    useEffect(() => {
        messagesRef.current = messages;
    }, [messages]);

    const [hasLoadedHistory, setHasLoadedHistory] = useState(false);
    
    const [chatMode, setChatMode] = useState<'ai' | 'live'>(() => {
        const saved = localStorage.getItem('eccohost_chat_mode');
        return (saved === 'live' || saved === 'ai') ? saved : 'ai';
    });

    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [showOptions, setShowOptions] = useState(false);
    const [showEndConfirmation, setShowEndConfirmation] = useState(false);
    
    const [unreadCount, setUnreadCount] = useState(0);
    const prevMessagesLengthRef = useRef(0);
    const isFirstLoadRef = useRef(true);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const [selectedFile, setSelectedFile] = useState<string | null>(null);
    const [fileName, setFileName] = useState<string | null>(null);
    const [uploadError, setUploadError] = useState<string | null>(null);

    const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isTypingRef = useRef(false);
    
    const [showTicketForm, setShowTicketForm] = useState(false);
    const [ticketData, setTicketData] = useState({ name: '', email: '', message: '' });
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
                    if(visitorId) {
                        push(ref(db, `ai_chats/${visitorId}/messages`), { 
                            role: 'model', 
                            text: 'Live chat session has ended. I am back to assist you!',
                            timestamp: Date.now()
                        });
                    }
                }
            }
        } 
    }, [sessions, currentSessionId]);

    const getSystemInstruction = () => {
        const baseUrl = "https://eccohost.com";
        return `You are Eccofy, a highly intelligent and helpful Support Agent for Eccohost. 
Tone: friendly, professional, and concise. 
Services: Shared Hosting (from $0.90/mo), WordPress Hosting, VPS, and Cloud Hosting.
If the user uploads an image, acknowledge that you can see it exists in their session.
ALWAYS provide a relevant page URL starting with "👉 ".`;
    };

    const generateWelcomeMessage = async () => {
        if (sessionStorage.getItem('eccohost_welcome_sent')) return;
        if (messagesRef.current.length > 0) return;

        setIsLoading(true);
        await new Promise(resolve => setTimeout(resolve, 2500));
        
        const welcomeText = `Hi there! 👋 Welcome to Eccohost! I'm Eccofy, your automated support representative. How can I help you today with your Eccohost services?`;
        const msg: Message = { role: 'model', text: welcomeText, timestamp: Date.now() };
        
        if (messagesRef.current.length === 0) {
            setMessages(prev => [...prev, msg]); 
            if (visitorId) push(ref(db, `ai_chats/${visitorId}/messages`), msg);
        }
        
        sessionStorage.setItem('eccohost_welcome_sent', 'true');
        setIsLoading(false);
    };

    useEffect(() => {
        const hasOpened = sessionStorage.getItem('eccohost_chat_auto_opened');
        if (!hasOpened) {
            const timer = setTimeout(() => {
                setIsOpen(true);
                sessionStorage.setItem('eccohost_chat_auto_opened', 'true');
            }, 1000); 
            return () => clearTimeout(timer);
        }
    }, []);

    useEffect(() => {
        if (isOpen && hasLoadedHistory && messages.length === 0 && !isLoading && !sessionStorage.getItem('eccohost_welcome_sent')) {
            generateWelcomeMessage();
        }
    }, [isOpen, hasLoadedHistory, messages.length]); 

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

    const handleSend = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!input.trim() && !selectedFile) return;
        
        const userMessage = input.trim();
        const currentFile = selectedFile;
        const currentFileName = fileName;

        setInput('');
        clearFile();
        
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

            const response = await fetch("/deepseek/v1/chat/completions", {
                method: "POST",
                headers: { 
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${process.env.API_KEY}`
                },
                body: JSON.stringify({
                    model: "deepseek-chat",
                    messages: apiMessages,
                    stream: false
                })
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
            {isOpen && (
                <div className="fixed bottom-24 left-4 right-4 md:right-6 md:left-auto md:w-96 bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col z-[2147483648]" style={{ height: '550px' }}>
                    {showEndConfirmation && (
                        <div className="absolute inset-0 bg-black/60 z-50 flex items-center justify-center p-6 animate-fade-in backdrop-blur-sm">
                            <div className="bg-white rounded-2xl p-6 shadow-2xl w-full text-center">
                                <h3 className="text-xl font-bold text-gray-800 mb-2">End Conversation?</h3>
                                <div className="flex gap-3 mt-4">
                                    <button onClick={() => setShowEndConfirmation(false)} className="flex-1 py-3 bg-gray-100 rounded-xl font-bold">Cancel</button>
                                    <button onClick={() => { endSession(currentSessionId!); setShowEndConfirmation(false); setChatMode('ai'); }} className="flex-1 py-3 bg-red-500 text-white rounded-xl font-bold">End Chat</button>
                                </div>
                            </div>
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
                            <button onClick={() => setIsOpen(false)} className="hover:opacity-70"><Icons.Close /></button>
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-4 bg-gray-50 space-y-4 custom-scrollbar">
                        {chatMode === 'ai' ? (
                            messages.map((msg, idx) => (
                                <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                    <div className={`max-w-[80%] p-3 rounded-2xl text-sm ${msg.role === 'user' ? 'bg-primary text-white rounded-tr-none' : 'bg-white border border-gray-200 rounded-tl-none shadow-sm'}`}>
                                        {msg.attachment && <img src={msg.attachment} className="max-w-full rounded-lg mb-2 border border-black/5" alt="attachment" />}
                                        <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>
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
                        {isLoading && (
                            <div className="flex justify-start">
                                <div className="bg-white border border-gray-200 px-4 py-2 rounded-2xl rounded-tl-none shadow-sm flex items-center gap-1">
                                    <div className="w-1.5 h-1.5 bg-gray-300 rounded-full animate-bounce" style={{animationDelay: '0s'}}></div>
                                    <div className="w-1.5 h-1.5 bg-gray-300 rounded-full animate-bounce" style={{animationDelay: '0.2s'}}></div>
                                    <div className="w-1.5 h-1.5 bg-gray-300 rounded-full animate-bounce" style={{animationDelay: '0.4s'}}></div>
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
            
            <div className="fixed bottom-6 right-6 z-[2147483647]">
                <button onClick={toggleChat} className="w-14 h-14 rounded-full shadow-lg flex items-center justify-center text-white bg-primary hover:bg-primaryDark transition-all active:scale-95">
                    {isOpen ? <Icons.Close /> : <Icons.Chat />}
                </button>
            </div>
        </>
    );
};

export default Chatbot;

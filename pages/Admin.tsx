import React, { useState, useEffect, useRef } from 'react';
import { useContent } from '../context/ContentContext';
import { ContentState, ChatSession, MenuItem, SubMenuItem } from '../types';
import { useLiveChat } from '../context/LiveChatContext';
import { db, auth } from '../firebaseConfig';
import { ref, update, get, set } from 'firebase/database';
import { 
    signInWithEmailAndPassword, 
    onAuthStateChanged, 
    signOut, 
    User, 
    updatePassword, 
    updateEmail 
} from 'firebase/auth';
import OverviewDashboard from '../components/admin/OverviewDashboard';
import ClientManager from '../components/admin/ClientManager';
import ServiceManager from '../components/admin/ServiceManager';
import ProductManager from '../components/admin/ProductManager';
import OrderManager from '../components/admin/OrderManager';
import InvoiceManager from '../components/admin/InvoiceManager';
import TicketManager from '../components/admin/TicketManager';
import DomainManager from '../components/admin/DomainManager';
import CancellationManager from '../components/admin/CancellationManager';
import UpgradeManager from '../components/admin/UpgradeManager';
import ServerConfig from '../components/admin/ServerConfig';
import ServerManager from '../components/admin/ServerManager';
import PromoCodeManager from '../components/admin/PromoCodeManager';
import WhmcsImport from '../components/admin/WhmcsImport';
import EmailMarketer from '../components/admin/EmailMarketer';
import ReportsManager from '../components/admin/ReportsManager';
import CronManager from '../components/admin/CronManager';
import WpHostingManager from '../components/admin/WpHostingManager';
import AiHostingManager from '../components/admin/AiHostingManager';
import EmailHostingManager from '../components/admin/EmailHostingManager';
import WhatsAppManager from '../components/admin/WhatsAppManager';
import KnowledgeBaseManager from '../components/admin/KnowledgeBaseManager';

const ADMIN_SECRET = import.meta.env.VITE_ADMIN_SECRET || '';

// --- Helper: Capitalize Keys for Labels ---
const formatLabel = (key: string) => {
    return key.replace(/([A-Z])/g, ' $1').replace(/^./, (str) => str.toUpperCase()).trim();
};

// --- Recursive Field Editor Component ---
const RecursiveField: React.FC<{
    data: any;
    label: string;
    onChange: (val: any) => void;
    depth?: number;
    parentType?: 'array' | 'object';
    path: string[];
}> = ({ data, label, onChange, depth = 0, parentType = 'object', path }) => {
    const [isCollapsed, setIsCollapsed] = useState(depth > 0); 

    if (typeof data === 'string') {
        const lowerLabel = label.toLowerCase();
        const isLong = data.length > 60 || lowerLabel === 'desc' || lowerLabel.includes('description') || lowerLabel === 'text' || lowerLabel === 'a'; 
        const isDate = lowerLabel.includes('date') || lowerLabel.includes('expiry') || lowerLabel.includes('time');
        const isColor = lowerLabel.includes('color') || lowerLabel.includes('background');

        return (
            <div className="mb-5">
                {label && <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">{label}</label>}
                {isDate ? (
                     <input 
                        type="datetime-local"
                        value={data.length > 16 ? data.substring(0, 16) : data}
                        onChange={(e) => onChange(e.target.value)}
                        className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm font-medium text-gray-700"
                    />
                ) : isColor ? (
                    <div className="flex gap-3 items-center">
                        <input 
                            type="color"
                            value={data}
                            onChange={(e) => onChange(e.target.value)}
                            className="h-10 w-14 rounded cursor-pointer border-0 p-0"
                        />
                        <input 
                            type="text"
                            value={data}
                            onChange={(e) => onChange(e.target.value)}
                            className="flex-1 px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm"
                        />
                    </div>
                ) : isLong ? (
                    <textarea 
                        value={data}
                        onChange={(e) => onChange(e.target.value)}
                        className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm leading-relaxed min-h-[100px]"
                        rows={3}
                    />
                ) : (
                    <input 
                        type="text"
                        value={data}
                        onChange={(e) => onChange(e.target.value)}
                        className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm text-gray-800 placeholder-gray-400"
                    />
                )}
            </div>
        );
    }

    if (typeof data === 'number') {
        return (
            <div className="mb-5">
                {label && <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">{label}</label>}
                <input 
                    type="number"
                    value={data}
                    onChange={(e) => onChange(Number(e.target.value))}
                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm font-mono"
                />
            </div>
        );
    }

    if (typeof data === 'boolean') {
        return (
            <div className="mb-5 flex items-center justify-between bg-gray-50 p-4 rounded-xl border border-gray-100">
                <label className="text-sm font-bold text-gray-700 mr-4 select-none cursor-pointer" onClick={() => onChange(!data)}>{label}</label>
                <button 
                    onClick={() => onChange(!data)}
                    className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${data ? 'bg-primary' : 'bg-gray-300'}`}
                >
                    <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${data ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
            </div>
        );
    }

    if (Array.isArray(data)) {
        return (
            <div className={`mb-8 border border-gray-200 rounded-2xl bg-white overflow-hidden shadow-sm ${depth > 0 ? 'mt-4' : ''}`}>
                <div 
                    className="flex justify-between items-center p-4 bg-gray-50/80 border-b border-gray-200 cursor-pointer hover:bg-gray-100 transition-colors" 
                    onClick={() => setIsCollapsed(!isCollapsed)}
                >
                    <div className="flex items-center">
                        <div className={`w-6 h-6 rounded-md bg-white border border-gray-200 flex items-center justify-center mr-3 text-gray-500 transition-transform ${isCollapsed ? '-rotate-90' : 'rotate-0'}`}>
                            <i className="fas fa-chevron-down text-xs"></i>
                        </div>
                        <label className="text-sm font-bold text-gray-800 uppercase tracking-wide cursor-pointer select-none">
                            {label} <span className="text-xs text-gray-400 font-normal ml-1">({data.length})</span>
                        </label>
                    </div>
                    <button 
                        onClick={(e) => {
                            e.stopPropagation();
                            let newItem;
                            if (data.length > 0) {
                                newItem = JSON.parse(JSON.stringify(data[data.length - 1]));
                            } else {
                                newItem = {}; 
                            }
                            onChange([...data, newItem]);
                            setIsCollapsed(false);
                        }}
                        className="text-xs bg-primary hover:bg-primaryDark text-white px-3 py-1.5 rounded-lg transition-colors shadow-sm font-bold flex items-center"
                    >
                        <i className="fas fa-plus mr-1.5"></i> Add
                    </button>
                </div>
                
                {!isCollapsed && (
                    <div className="p-4 space-y-4 bg-gray-50/30">
                        {data.map((item, idx) => {
                            const isObject = typeof item === 'object' && item !== null;
                            const itemTitle = isObject
                                ? (item.name || item.title || item.label || item.header || item.q || item.question || item.text) 
                                : null;

                            return (
                                <div key={idx} className="group relative bg-white border border-gray-200 rounded-xl shadow-sm transition-all hover:shadow-md hover:border-gray-300">
                                    <div className="absolute right-3 top-3 flex space-x-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                                        <button 
                                            onClick={() => {
                                                const newData = [...data];
                                                const clone = JSON.parse(JSON.stringify(item));
                                                newData.splice(idx + 1, 0, clone);
                                                onChange(newData);
                                            }}
                                            title="Duplicate"
                                            className="w-8 h-8 flex items-center justify-center bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors"
                                        >
                                            <i className="fas fa-copy text-xs"></i>
                                        </button>
                                        <button 
                                            onClick={() => {
                                                if(window.confirm('Delete this item?')) {
                                                    const newData = data.filter((_, i) => i !== idx);
                                                    onChange(newData);
                                                }
                                            }}
                                            title="Delete"
                                            className="w-8 h-8 flex items-center justify-center bg-red-50 text-red-600 rounded-lg hover:bg-red-100 transition-colors"
                                        >
                                            <i className="fas fa-trash text-xs"></i>
                                        </button>
                                    </div>
                                    
                                    <div className="p-5">
                                        <div className={`flex items-center gap-3 ${isObject ? 'mb-4 pb-2 border-b border-gray-100' : 'mb-2'}`}>
                                            <div className="w-6 h-6 rounded-full bg-gray-100 text-gray-500 text-[10px] font-bold flex items-center justify-center border border-gray-200 flex-shrink-0">
                                                {idx + 1}
                                            </div>
                                            {isObject && typeof itemTitle === 'string' && (
                                                <span className="text-sm font-bold text-gray-700 truncate max-w-[250px]">
                                                    {itemTitle.length > 40 ? itemTitle.substring(0, 40) + '...' : itemTitle}
                                                </span>
                                            )}
                                        </div>

                                        <div>
                                            <RecursiveField 
                                                data={item} 
                                                label="" 
                                                onChange={(newVal) => {
                                                    const newData = [...data];
                                                    newData[idx] = newVal;
                                                    onChange(newData);
                                                }}
                                                depth={depth + 1}
                                                parentType='array'
                                                path={[...path, idx.toString()]}
                                            />
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        );
    }

    if (typeof data === 'object' && data !== null) {
        if (parentType === 'array') {
             return (
                 <div className="grid grid-cols-1 gap-1">
                     {Object.keys(data).map((key) => (
                        <RecursiveField 
                            key={key}
                            data={data[key]}
                            label={formatLabel(key)} 
                            onChange={(newVal) => {
                                onChange({ ...data, [key]: newVal });
                            }}
                            depth={depth + 1}
                            path={[...path, key]}
                        />
                    ))}
                 </div>
             )
        }

        return (
            <div className={`mb-6 ${depth > 0 ? 'bg-white p-6 rounded-2xl border border-gray-100 shadow-sm' : ''}`}>
                {label && (
                    <div 
                        className="flex items-center justify-between mb-6 pb-2 border-b border-gray-100 cursor-pointer group" 
                        onClick={() => setIsCollapsed(!isCollapsed)}
                    >
                        <h4 className="text-lg font-bold text-gray-800 capitalize flex items-center group-hover:text-primary transition-colors">
                            {depth > 0 && (
                                <i className={`fas fa-chevron-down mr-3 text-sm text-gray-400 transition-transform ${isCollapsed ? '-rotate-90' : 'rotate-0'}`}></i>
                            )}
                            {label}
                        </h4>
                    </div>
                )}
                <div className={`${isCollapsed && depth > 0 ? 'hidden' : 'block'} animate-fade-in`}>
                    <div className="grid grid-cols-1 gap-2">
                        {Object.keys(data).map((key) => (
                            <RecursiveField 
                                key={key}
                                data={data[key]}
                                label={formatLabel(key)} 
                                onChange={(newVal) => {
                                    onChange({ ...data, [key]: newVal });
                                }}
                                depth={depth + 1}
                                path={[...path, key]}
                            />
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    return null;
};

// --- Custom Menu Manager ---
const MenuManager: React.FC<{
    items: MenuItem[];
    onChange: (items: MenuItem[]) => void;
}> = ({ items, onChange }) => {
    const [editingId, setEditingId] = useState<string | null>(null);

    const moveItem = (index: number, direction: 'up' | 'down') => {
        if (direction === 'up' && index === 0) return;
        if (direction === 'down' && index === items.length - 1) return;
        const newItems = [...items];
        const swapIndex = direction === 'up' ? index - 1 : index + 1;
        [newItems[index], newItems[swapIndex]] = [newItems[swapIndex], newItems[index]];
        onChange(newItems);
    };

    const deleteItem = (index: number) => {
        if(window.confirm('Delete this menu item?')) {
            const newItems = items.filter((_, i) => i !== index);
            onChange(newItems);
        }
    };

    const addParentItem = () => {
        const newItem: MenuItem = {
            id: `menu_${Date.now()}`,
            type: 'link',
            label: 'New Link',
            url: '/'
        };
        onChange([...items, newItem]);
    };

    const updateItem = (index: number, updated: MenuItem) => {
        const newItems = [...items];
        newItems[index] = updated;
        onChange(newItems);
    };

    return (
        <div className="space-y-6">
            <div className="flex justify-between items-center mb-6 bg-blue-50 p-4 rounded-xl border border-blue-100">
                <div>
                    <h3 className="font-bold text-gray-800 text-lg">Main Menu Structure</h3>
                    <p className="text-xs text-gray-500 mt-1">Manage global navigation links and dropdowns.</p>
                </div>
                <button onClick={addParentItem} className="bg-primary hover:bg-primaryDark text-white px-4 py-2 text-sm rounded-xl font-bold shadow-md transition-all flex items-center">
                    <i className="fas fa-plus mr-2"></i> Add Root Item
                </button>
            </div>

            <div className="space-y-3">
                {items.map((item, idx) => (
                    <div key={item.id || idx} className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-shadow">
                        <div className="flex items-center p-4 bg-white">
                            <div className="flex flex-col gap-1 mr-4 bg-gray-50 p-1 rounded-lg">
                                <button onClick={() => moveItem(idx, 'up')} disabled={idx === 0} className="w-6 h-6 flex items-center justify-center text-gray-400 hover:text-primary hover:bg-white rounded disabled:opacity-20 transition-colors"><i className="fas fa-chevron-up text-xs"></i></button>
                                <button onClick={() => moveItem(idx, 'down')} disabled={idx === items.length - 1} className="w-6 h-6 flex items-center justify-center text-gray-400 hover:text-primary hover:bg-white rounded disabled:opacity-20 transition-colors"><i className="fas fa-chevron-down text-xs"></i></button>
                            </div>
                            
                            <div className="flex-grow grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                                <div className="md:col-span-3">
                                    <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">Label</label>
                                    <input 
                                        type="text" 
                                        value={item.label} 
                                        onChange={(e) => updateItem(idx, { ...item, label: e.target.value })} 
                                        className="w-full border border-gray-200 bg-gray-50 focus:bg-white focus:border-primary rounded-lg px-3 py-2 text-sm font-bold outline-none transition-colors" 
                                    />
                                </div>
                                <div className="md:col-span-3">
                                    <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">Type</label>
                                    <select 
                                        value={item.type} 
                                        onChange={(e) => updateItem(idx, { ...item, type: e.target.value as 'link' | 'dropdown' })}
                                        className="w-full border border-gray-200 bg-gray-50 focus:bg-white focus:border-primary rounded-lg px-3 py-2 text-sm outline-none cursor-pointer"
                                    >
                                        <option value="link">Direct Link</option>
                                        <option value="dropdown">Dropdown Menu</option>
                                    </select>
                                </div>
                                <div className="md:col-span-5">
                                    <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">Action / Config</label>
                                    {item.type === 'link' ? (
                                        <input 
                                            type="text" 
                                            value={item.url || ''} 
                                            onChange={(e) => updateItem(idx, { ...item, url: e.target.value })} 
                                            className="w-full border border-gray-200 bg-gray-50 focus:bg-white focus:border-primary rounded-lg px-3 py-2 text-sm text-gray-600 outline-none" 
                                            placeholder="/path or https://"
                                        />
                                    ) : (
                                        <button 
                                            onClick={() => setEditingId(editingId === item.id ? null : item.id)} 
                                            className={`w-full text-xs font-bold px-3 py-2 rounded-lg border transition-colors flex items-center justify-center ${editingId === item.id ? 'bg-blue-50 text-blue-600 border-blue-200' : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'}`}
                                        >
                                            <i className="fas fa-list mr-2"></i> 
                                            {editingId === item.id ? 'Close Items' : `Edit Dropdown Items (${item.children?.length || 0})`}
                                        </button>
                                    )}
                                </div>
                                <div className="md:col-span-1 text-right flex items-end h-full pt-6">
                                    <button onClick={() => deleteItem(idx)} className="w-10 h-10 flex items-center justify-center text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors ml-auto"><i className="fas fa-trash"></i></button>
                                </div>
                            </div>
                        </div>

                        {item.type === 'dropdown' && editingId === item.id && (
                            <div className="p-6 bg-gray-50 border-t border-gray-200 animate-fade-in">
                                <RecursiveField 
                                    data={item.children || []}
                                    label="Dropdown Menu Items"
                                    onChange={(newChildren) => updateItem(idx, { ...item, children: newChildren })}
                                    parentType="array"
                                    path={['menu', idx.toString(), 'children']}
                                />
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};

// --- Live Chat Panel ---
const LiveChatPanel: React.FC = () => {
    const { sessions, joinSession, sendMessage, endSession, setTyping } = useLiveChat();
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
    const [messageInput, setMessageInput] = useState('');
    const [sidebarTab, setSidebarTab] = useState<'active' | 'history'>('active');
    const chatContainerRef = useRef<HTMLDivElement>(null);
    
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [selectedFile, setSelectedFile] = useState<string | null>(null); 
    const [fileName, setFileName] = useState<string | null>(null);
    const [uploadError, setUploadError] = useState<string | null>(null);

    const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isTypingRef = useRef(false);

    useEffect(() => {
        if (chatContainerRef.current) chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }, [selectedSessionId, sessions]);

    const handleSessionSelect = (sessionId: string) => {
        setSelectedSessionId(sessionId);
        if (sessions[sessionId]?.unreadCount > 0) update(ref(db, `chats/${sessionId}`), { unreadCount: 0 });
    };

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
        if (!validTypes.includes(file.type)) {
            setUploadError("⚠️ Only PNG, JPG, WEBP, and JPEG files are allowed.");
            if (fileInputRef.current) fileInputRef.current.value = ''; 
            setTimeout(() => setUploadError(null), 3000); 
            return;
        }
        if (file.size > 5 * 1024 * 1024) { 
            setUploadError("⚠️ File size must be less than 5MB.");
            if (fileInputRef.current) fileInputRef.current.value = ''; 
            setTimeout(() => setUploadError(null), 3000); 
            return;
        }

        setUploadError(null); 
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

    const handleSend = (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedSessionId || (!messageInput.trim() && !selectedFile)) return;
        
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        isTypingRef.current = false;
        setTyping(selectedSessionId, 'agent', false);

        sendMessage(
            selectedSessionId, 
            messageInput || (selectedFile ? 'Sent an attachment' : ''), 
            'agent',
            selectedFile ? { type: 'image', url: selectedFile, name: fileName || 'image' } : undefined
        );
        
        setMessageInput('');
        clearFile();
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setMessageInput(e.target.value);
        setUploadError(null);
        
        if (selectedSessionId) {
            if (!isTypingRef.current) {
                isTypingRef.current = true;
                setTyping(selectedSessionId, 'agent', true);
            }
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            typingTimeoutRef.current = setTimeout(() => {
                isTypingRef.current = false;
                setTyping(selectedSessionId, 'agent', false);
            }, 2000);
        }
    };

    const allSessions = Object.values(sessions) as ChatSession[];
    const activeSessions = allSessions.filter(s => s.status !== 'ended').sort((a, b) => b.lastUpdated - a.lastUpdated);
    const historySessions = allSessions.filter(s => s.status === 'ended').sort((a, b) => b.lastUpdated - a.lastUpdated);

    const groupSessionsByDate = (sessions: ChatSession[]) => {
        const groups: { [key: string]: ChatSession[] } = {};
        sessions.forEach(session => {
            const date = new Date(session.lastUpdated).toLocaleDateString(undefined, {
                weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
            });
            if (!groups[date]) groups[date] = [];
            groups[date].push(session);
        });
        return groups;
    };

    const groupedHistory = groupSessionsByDate(historySessions);

    return (
        <div className="flex h-full bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="w-80 border-r border-gray-200 bg-gray-50 flex flex-col">
                <div className="p-4 border-b border-gray-200 bg-white">
                    <div className="flex bg-gray-100 p-1 rounded-xl">
                        <button onClick={() => setSidebarTab('active')} className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${sidebarTab === 'active' ? 'bg-white text-primary shadow-sm' : 'text-gray-500'}`}>Active ({activeSessions.length})</button>
                        <button onClick={() => setSidebarTab('history')} className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${sidebarTab === 'history' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500'}`}>History</button>
                    </div>
                </div>
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                    {sidebarTab === 'active' ? (
                        activeSessions.length > 0 ? (
                            activeSessions.map(session => (
                                <div key={session.id} onClick={() => handleSessionSelect(session.id)} className={`p-4 border-b border-gray-100 cursor-pointer hover:bg-white transition-colors ${selectedSessionId === session.id ? 'bg-white border-l-4 border-l-primary' : ''}`}>
                                    <div className="flex justify-between mb-1">
                                        <span className="font-bold text-sm text-gray-800 truncate">{session.customerName}</span>
                                        {session.unreadCount > 0 && selectedSessionId !== session.id && <span className="bg-primary text-white text-[10px] font-bold px-1.5 rounded-full">{session.unreadCount}</span>}
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <div className="text-xs text-gray-500 truncate max-w-[120px]">{session.customerEmail}</div>
                                        <div className="text-[10px] text-gray-400">{new Date(session.lastUpdated).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
                                    </div>
                                </div>
                            ))
                        ) : <div className="p-8 text-center text-gray-400 text-xs">No active sessions.</div>
                    ) : (
                        Object.keys(groupedHistory).length > 0 ? (
                            Object.keys(groupedHistory).map(date => (
                                <div key={date}>
                                    <div className="bg-gray-100 px-4 py-2 text-[10px] font-bold text-gray-500 uppercase tracking-wide border-y border-gray-200 sticky top-0">{date}</div>
                                    {groupedHistory[date].map(session => (
                                        <div key={session.id} onClick={() => handleSessionSelect(session.id)} className={`p-4 border-b border-gray-100 cursor-pointer hover:bg-white transition-colors ${selectedSessionId === session.id ? 'bg-white border-l-4 border-l-gray-400' : ''}`}>
                                            <div className="flex justify-between mb-1">
                                                <span className="font-bold text-sm text-gray-800 truncate">{session.customerName}</span>
                                            </div>
                                            <div className="flex justify-between items-center">
                                                <div className="text-xs text-gray-500 truncate max-w-[140px]">{session.customerEmail}</div>
                                                <div className="text-[10px] text-gray-400">{new Date(session.lastUpdated).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ))
                        ) : <div className="p-8 text-center text-gray-400 text-xs">No history found.</div>
                    )}
                </div>
            </div>

            <div className="flex-1 flex flex-col bg-white">
                {selectedSessionId && sessions[selectedSessionId] ? (
                    <>
                        <div className="p-4 border-b border-gray-200 flex justify-between items-center bg-gray-50/50">
                            <div><h3 className="font-bold text-gray-800">{sessions[selectedSessionId].customerName}</h3><span className="text-xs text-gray-500">{sessions[selectedSessionId].customerEmail}</span></div>
                            <div className="flex gap-2">
                                {sessions[selectedSessionId].status === 'waiting' && <button onClick={() => joinSession(selectedSessionId, 'Support Agent')} className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-bold">Join</button>}
                                {sessions[selectedSessionId].status !== 'ended' && <button onClick={() => endSession(selectedSessionId)} className="text-red-500 bg-red-50 hover:bg-red-100 px-4 py-2 rounded-lg text-sm font-bold">End</button>}
                            </div>
                        </div>
                        <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-gray-50" ref={chatContainerRef}>
                            {sessions[selectedSessionId].messages.map((msg, idx) => (
                                <div key={idx} className={`flex ${msg.sender === 'agent' ? 'justify-end' : msg.sender === 'system' ? 'justify-center' : 'justify-start'}`}>
                                    {msg.sender === 'system' ? <span className="bg-gray-200 text-gray-500 text-[10px] px-3 py-1 rounded-full">{msg.text}</span> : (
                                        <div className={`max-w-[70%] p-3 rounded-2xl text-sm shadow-sm ${msg.sender === 'agent' ? 'bg-primary text-white rounded-tr-none' : 'bg-white text-gray-800 border border-gray-200 rounded-tl-none'}`}>
                                            {msg.attachment && msg.attachment.type === 'image' && <img src={msg.attachment.url} className="max-w-full h-auto rounded-lg mb-2" />}
                                            {msg.text}
                                        </div>
                                    )}
                                </div>
                            ))}
                            {/* User typing indicator */}
                            {sessions[selectedSessionId]?.typing?.user && sessions[selectedSessionId].status !== 'ended' && (
                                <div className="flex justify-start items-end gap-2">
                                    <div className="w-7 h-7 bg-gray-200 rounded-full flex items-center justify-center flex-shrink-0 mb-1 text-[11px] font-bold text-gray-500">
                                        {sessions[selectedSessionId].customerName?.[0]?.toUpperCase() || 'V'}
                                    </div>
                                    <div className="bg-white border border-gray-200 px-4 py-3 rounded-2xl rounded-tl-none shadow-sm flex items-center gap-1.5">
                                        <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0s'}}></div>
                                        <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0.15s'}}></div>
                                        <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0.3s'}}></div>
                                    </div>
                                </div>
                            )}
                        </div>
                        
                        {selectedFile && (
                            <div className="px-4 pb-2 bg-white flex items-center border-t border-gray-100 pt-2">
                                <div className="relative inline-block group">
                                    <img src={selectedFile} alt="preview" className="h-16 w-16 object-cover rounded-lg border border-gray-200" />
                                    <button 
                                        type="button"
                                        onClick={clearFile}
                                        className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs shadow-md hover:bg-red-600"
                                    >
                                        <i className="fas fa-times"></i>
                                    </button>
                                </div>
                                <span className="text-xs text-gray-500 ml-2 truncate max-w-[200px]">{fileName}</span>
                            </div>
                        )}

                        <form onSubmit={handleSend} className="p-4 border-t border-gray-200 bg-white flex gap-3 items-center">
                            <input 
                                type="file" 
                                ref={fileInputRef} 
                                accept="image/png, image/jpeg, image/jpg, image/webp"
                                className="hidden"
                                onChange={handleFileSelect}
                            />
                            <button 
                                type="button" 
                                onClick={() => fileInputRef.current?.click()}
                                className="w-10 h-10 flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-all flex-shrink-0"
                                title="Attach Image"
                            >
                                <i className="fas fa-paperclip"></i>
                            </button>

                            <input 
                                type="text" 
                                value={messageInput} 
                                onChange={handleInputChange} 
                                placeholder="Type reply..." 
                                className="flex-1 border border-gray-300 rounded-xl px-4 py-2 focus:outline-none focus:border-primary" 
                                disabled={sessions[selectedSessionId].status === 'ended'} 
                            />
                            <button type="submit" disabled={sessions[selectedSessionId].status === 'ended'} className="bg-primary text-white px-6 py-2 rounded-xl font-bold hover:bg-primaryDark disabled:opacity-50">Send</button>
                        </form>
                    </>
                ) : <div className="flex-1 flex items-center justify-center text-gray-400"><p>Select a chat</p></div>}
            </div>
        </div>
    );
};

// --- MAIN ADMIN COMPONENT ---
const Admin: React.FC = () => {
    const { content, updateContent, resetContent, syncWithDB } = useContent();
    
    const [user, setUser] = useState<User | null>(null);
    const [authLoading, setAuthLoading] = useState(true);
    const [loginEmail, setLoginEmail] = useState('');
    const [loginPassword, setLoginPassword] = useState('');
    const [loginError, setLoginError] = useState('');

    const [newEmail, setNewEmail] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmNewPassword, setConfirmNewPassword] = useState('');
    const [invoiceCurrency, setInvoiceCurrency] = useState('PKR');
    const [currencySaved, setCurrencySaved] = useState(false);

    type PaymentMethod = { id: string; name: string; type: string; accountName: string; accountNumber: string; iban: string; swift: string; instructions: string };
    const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
    const [pmLoading, setPmLoading] = useState(false);
    const [pmSaving, setPmSaving] = useState(false);
    const [pmMsg, setPmMsg] = useState('');
    const [editingPm, setEditingPm] = useState<PaymentMethod | null>(null);
    const [showPmForm, setShowPmForm] = useState(false);
    const PM_TYPES = ['Bank Transfer', 'Mobile Wallet', 'Credit / Debit Card', 'Cryptocurrency', 'PayPal', 'Stripe', 'Other'];
    const newPm = (): PaymentMethod => ({ id: 'pm_' + Date.now(), name: '', type: 'Bank Transfer', accountName: '', accountNumber: '', iban: '', swift: '', instructions: '' });
    
    const [activeTab, setActiveTab] = useState<'overview' | 'reports' | 'content' | 'menu' | 'chat' | 'clients' | 'services' | 'invoices' | 'tickets' | 'domains' | 'cancellations' | 'upgrades' | 'server' | 'promos' | 'email' | 'settings' | 'import' | 'payments' | 'orders' | 'products' | 'automation' | 'wphosting' | 'ai-hosting' | 'email-hosting' | 'whatsapp' | 'knowledgebase'>('overview');
    const [contentSection, setContentSection] = useState<string>('global'); 
    const [tempContent, setTempContent] = useState<ContentState | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isSyncing, setIsSyncing] = useState(false);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
            setUser(currentUser);
            if (currentUser) {
                setNewEmail(currentUser.email || '');
            }
            setAuthLoading(false);
        });
        return () => unsubscribe();
    }, []);

    // Sync tempContent with main context
    useEffect(() => {
        if (content) setTempContent(JSON.parse(JSON.stringify(content)));
    }, [content]);

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoginError('');
        try {
            await signInWithEmailAndPassword(auth, loginEmail, loginPassword);
        } catch (err: any) {
            setLoginError("Invalid Email or Password");
        }
    };

    const handleLogout = async () => {
        await signOut(auth);
    };

    const handleSave = async () => {
        if (tempContent) {
            setIsSaving(true);
            try {
                await updateContent(tempContent);
                alert('Published Successfully! Changes are now live for all users.');
            } catch (e) {
                alert('Save failed. Ensure you are logged in and have permission.');
            } finally {
                setIsSaving(false);
            }
        }
    };

    // --- DASHBOARD ORCHESTRATION: SYNC LOGIC ---
    const handleSync = async () => {
        if (window.confirm("Discard unsaved changes and fetch the latest version from the database?")) {
            // 1. Trigger Loading State
            setIsSyncing(true); 
            
            try {
                // 2. Request Data (Service Method with 10s Timeout)
                await syncWithDB();
                
                // 3. Update Local State: handled by useEffect[content] above
                alert("Successfully synced with the database.");
            } catch (err: any) {
                // 4. Handle Failures (Resilience Layer)
                alert(err.message || "Failed to sync. Please try again.");
            } finally {
                // 5. Finalize UI Lifecycle
                setIsSyncing(false);
            }
        }
    };

    const handleUpdateCredentials = async () => {
        if (!auth.currentUser) return;
        try {
            if (newEmail && newEmail !== auth.currentUser.email) {
                await updateEmail(auth.currentUser, newEmail);
                alert('Email updated successfully!');
            }
            if (newPassword) {
                if (newPassword !== confirmNewPassword) {
                    alert('Passwords do not match');
                    return;
                }
                await updatePassword(auth.currentUser, newPassword);
                alert('Password updated successfully!');
            }
            setNewPassword('');
            setConfirmNewPassword('');
        } catch (err: any) {
            alert('Error updating credentials: ' + err.message);
        }
    };

    useEffect(() => {
        get(ref(db, 'adminData/settings/invoiceCurrency')).then(snap => {
            if (snap.exists()) setInvoiceCurrency(snap.val());
        });
        loadPaymentMethods();
    }, []);

    const handleSaveCurrency = async (code: string) => {
        setInvoiceCurrency(code);
        await set(ref(db, 'adminData/settings/invoiceCurrency'), code);
        setCurrencySaved(true);
        setTimeout(() => setCurrencySaved(false), 2000);
    };

    const loadPaymentMethods = async () => {
        setPmLoading(true);
        try {
            const r = await fetch('/api/admin/payment-methods', { headers: { 'x-admin-secret': ADMIN_SECRET } });
            const j = await r.json();
            if (j.success) setPaymentMethods(j.methods || []);
        } catch {}
        setPmLoading(false);
    };

    const savePaymentMethods = async (methods: PaymentMethod[]) => {
        setPmSaving(true);
        setPmMsg('');
        try {
            const r = await fetch('/api/admin/payment-methods', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-admin-secret': ADMIN_SECRET },
                body: JSON.stringify({ methods }),
            });
            const j = await r.json();
            if (j.success) { setPaymentMethods(methods); setPmMsg('Saved successfully.'); setTimeout(() => setPmMsg(''), 2500); }
            else setPmMsg(j.error || 'Save failed.');
        } catch (e: any) { setPmMsg(e.message); }
        setPmSaving(false);
    };

    const deletePm = (id: string) => {
        const updated = paymentMethods.filter(m => m.id !== id);
        savePaymentMethods(updated);
    };

    const savePmForm = () => {
        if (!editingPm?.name) { setPmMsg('Method name is required.'); return; }
        const existing = paymentMethods.find(m => m.id === editingPm.id);
        const updated = existing
            ? paymentMethods.map(m => m.id === editingPm.id ? editingPm : m)
            : [...paymentMethods, editingPm];
        savePaymentMethods(updated);
        setEditingPm(null);
        setShowPmForm(false);
    };

    const contentSections = tempContent ? Object.keys(tempContent).filter(k => k !== 'metadata') : [];

    if (authLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary"></div>
            </div>
        );
    }

    if (!user) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4 font-sans">
                <div className="bg-white p-10 rounded-3xl shadow-xl w-full max-w-md border border-gray-100">
                    <div className="text-center mb-8">
                        <div className="w-16 h-16 bg-primary/10 rounded-2xl flex items-center justify-center text-primary text-3xl mx-auto mb-4">
                            <i className="fas fa-shield-alt"></i>
                        </div>
                        <h2 className="text-2xl font-bold text-gray-900">Admin Access</h2>
                        <p className="text-gray-500 text-sm mt-2">Please login to manage your website.</p>
                    </div>
                    <form onSubmit={handleLogin} className="space-y-5">
                        <input 
                            type="email" 
                            placeholder="Admin Email" 
                            className="w-full px-5 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-primary/20 outline-none transition-all" 
                            value={loginEmail} 
                            onChange={e => setLoginEmail(e.target.value)} 
                            required
                        />
                        <input 
                            type="password" 
                            placeholder="Password" 
                            className="w-full px-5 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-primary/20 outline-none transition-all" 
                            value={loginPassword} 
                            onChange={e => setLoginPassword(e.target.value)} 
                            required
                        />
                        {loginError && <div className="text-red-500 text-sm text-center font-bold">{loginError}</div>}
                        <button className="w-full bg-secondary hover:bg-gray-800 text-white font-bold py-3.5 rounded-xl transition-all shadow-lg shadow-secondary/20">Login to Dashboard</button>
                    </form>
                </div>
            </div>
        );
    }

    return (
        <div className="flex h-screen bg-gray-100 font-sans overflow-hidden">
            <aside className="w-64 bg-secondary text-white hidden md:flex flex-col flex-shrink-0 shadow-2xl relative z-20">
                <div className="h-20 flex items-center px-8 border-b border-white/10">
                    <i className="fas fa-server text-primary text-xl mr-3"></i>
                    <span className="font-bold text-lg tracking-tight">Eccohost Admin</span>
                </div>
                
                <nav className="flex-1 py-2 px-3 space-y-0.5 overflow-y-auto">
                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest px-2 pb-0.5 pt-1">Overview</div>
                    <button onClick={() => setActiveTab('overview')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'overview' ? 'bg-primary text-white shadow-lg shadow-primary/20 font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-tachometer-alt w-5 text-center mr-3"></i> Dashboard
                    </button>
                    <button onClick={() => setActiveTab('reports')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'reports' ? 'bg-teal-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-chart-bar w-5 text-center mr-3"></i> Reports
                    </button>
                    <button onClick={() => setActiveTab('server')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'server' ? 'bg-orange-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-network-wired w-5 text-center mr-3"></i> Server Management
                    </button>

                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest px-2 pb-0.5 pt-2">Business</div>
                    <button onClick={() => setActiveTab('orders')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'orders' ? 'bg-yellow-500 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-shopping-cart w-5 text-center mr-3"></i> Orders
                    </button>
                    <button onClick={() => setActiveTab('clients')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'clients' ? 'bg-blue-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-users w-5 text-center mr-3"></i> Clients
                    </button>
                    <button onClick={() => setActiveTab('products')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'products' ? 'bg-blue-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-box w-5 text-center mr-3"></i> Products
                    </button>
                    <button onClick={() => setActiveTab('services')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'services' ? 'bg-blue-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-server w-5 text-center mr-3"></i> Services
                    </button>
                    <button onClick={() => setActiveTab('invoices')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'invoices' ? 'bg-blue-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-file-invoice-dollar w-5 text-center mr-3"></i> Invoices
                    </button>
                    <button onClick={() => setActiveTab('tickets')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'tickets' ? 'bg-blue-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-ticket-alt w-5 text-center mr-3"></i> Support Tickets
                    </button>
                    <button onClick={() => setActiveTab('domains')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'domains' ? 'bg-blue-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-globe w-5 text-center mr-3"></i> Domains
                    </button>
                    <button onClick={() => setActiveTab('cancellations')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'cancellations' ? 'bg-red-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-times-circle w-5 text-center mr-3"></i> Cancellations
                    </button>
                    <button onClick={() => setActiveTab('upgrades')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'upgrades' ? 'bg-green-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-arrow-up w-5 text-center mr-3"></i> Upgrades
                    </button>
                    <button onClick={() => setActiveTab('promos')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'promos' ? 'bg-purple-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-tag w-5 text-center mr-3"></i> Promo Codes
                    </button>
                    <button onClick={() => setActiveTab('payments')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'payments' ? 'bg-emerald-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-credit-card w-5 text-center mr-3"></i> Payment Methods
                    </button>

                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest px-2 pb-0.5 pt-2">Marketing</div>
                    <button onClick={() => setActiveTab('email')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'email' ? 'bg-indigo-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-envelope-open-text w-5 text-center mr-3"></i> Email Marketer
                    </button>

                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest px-2 pb-0.5 pt-2">Website</div>
                    <button onClick={() => setActiveTab('content')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'content' ? 'bg-primary text-white shadow-lg shadow-primary/20 font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-layer-group w-5 text-center mr-3"></i> Content CMS
                    </button>
                    <button onClick={() => setActiveTab('menu')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'menu' ? 'bg-white text-secondary shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-compass w-5 text-center mr-3"></i> Menu Manager
                    </button>
                    <button onClick={() => setActiveTab('chat')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'chat' ? 'bg-blue-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-comments w-5 text-center mr-3"></i> Live Chat
                    </button>

                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest px-2 pb-0.5 pt-2">Products</div>
                    <button onClick={() => setActiveTab('wphosting')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'wphosting' ? 'bg-blue-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fab fa-wordpress w-5 text-center mr-3"></i> WP Hosting
                    </button>
                    <button onClick={() => setActiveTab('ai-hosting')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'ai-hosting' ? 'bg-purple-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-robot w-5 text-center mr-3"></i> AI Apps
                    </button>
                    <button onClick={() => setActiveTab('email-hosting')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'email-hosting' ? 'bg-blue-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-envelope w-5 text-center mr-3"></i> Email Hosting
                    </button>
                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest px-2 pb-0.5 pt-2">Messaging</div>
                    <button onClick={() => setActiveTab('whatsapp')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'whatsapp' ? 'bg-green-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fab fa-whatsapp w-5 text-center mr-3"></i> WhatsApp AI
                    </button>
                    <button onClick={() => setActiveTab('knowledgebase')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'knowledgebase' ? 'bg-purple-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-book w-5 text-center mr-3"></i> Knowledge Base
                    </button>
                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest px-2 pb-0.5 pt-2">System</div>
                    <button onClick={() => setActiveTab('automation')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'automation' ? 'bg-violet-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-robot w-5 text-center mr-3"></i> Automation
                    </button>
                    <button onClick={() => setActiveTab('import')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'import' ? 'bg-indigo-600 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-file-import w-5 mr-2.5 text-center"></i> WHMCS Import
                    </button>
                    <button onClick={() => setActiveTab('settings')} className={`w-full text-left px-3 py-2 rounded-xl flex items-center transition-all text-sm ${activeTab === 'settings' ? 'bg-gray-700 text-white shadow-lg font-bold' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}>
                        <i className="fas fa-cog w-5 text-center mr-3"></i> Settings
                    </button>
                </nav>

                <div className="p-4 border-t border-white/10">
                    <div className="px-4 py-2 text-xs text-gray-500 truncate mb-2">Logged in as: {user.email}</div>
                    <button onClick={handleLogout} className="w-full flex items-center justify-center px-4 py-2 rounded-xl text-red-400 hover:bg-white/5 transition-colors text-sm font-bold">
                        <i className="fas fa-sign-out-alt mr-2"></i> Logout
                    </button>
                </div>
            </aside>

            <div className="flex-1 flex flex-col h-full overflow-hidden relative">
                <header className="h-16 bg-white border-b border-gray-200 flex items-center justify-between px-4 md:px-8 flex-shrink-0 z-10">
                    <div className="flex items-center">
                        <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="md:hidden text-gray-500 text-xl mr-4"><i className="fas fa-bars"></i></button>
                        <h1 className="text-lg md:text-xl font-bold text-gray-800 capitalize">
                            {activeTab === 'overview' ? 'Dashboard Overview' :
                             activeTab === 'reports' ? 'Business Reports' :
                             activeTab === 'content' ? 'Content Management' :
                             activeTab === 'menu' ? 'Menu Manager' :
                             activeTab === 'chat' ? 'Live Chat' :
                             activeTab === 'orders' ? 'Orders' :
                             activeTab === 'clients' ? 'Client Management' :
                             activeTab === 'products' ? 'Products & Services' :
                             activeTab === 'services' ? 'Hosting Services' :
                             activeTab === 'invoices' ? 'Invoices & Billing' :
                             activeTab === 'tickets' ? 'Support Tickets' :
                             activeTab === 'domains' ? 'Domain Management' :
                             activeTab === 'cancellations' ? 'Cancellation Requests' :
                             activeTab === 'upgrades' ? 'Upgrade Requests' :
                             activeTab === 'server' ? 'WHM / cPanel Server' :
                             activeTab === 'promos' ? 'Promo Codes' :
                             activeTab === 'payments' ? 'Payment Methods' :
                             activeTab === 'email' ? 'Email Marketer' :
                             activeTab === 'import' ? 'WHMCS Import' :
                             activeTab === 'automation' ? 'Automation' :
                             activeTab === 'whatsapp' ? 'WhatsApp AI Support' :
                             activeTab === 'knowledgebase' ? 'AI Knowledge Base' :
                             'Settings'}
                        </h1>
                    </div>
                    <div className="flex items-center gap-3">
                        {(activeTab === 'content' || activeTab === 'menu') && (
                            <>
                                <button 
                                    onClick={handleSync} 
                                    disabled={isSyncing}
                                    className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2 rounded-lg text-sm font-bold transition-all flex items-center"
                                >
                                    {isSyncing ? <i className="fas fa-spinner fa-spin mr-2"></i> : <i className="fas fa-sync-alt mr-2"></i>}
                                    Sync Data
                                </button>
                                <button onClick={resetContent} className="text-red-500 text-xs md:text-sm font-bold hover:underline px-2 hidden md:block">Reset Default</button>
                                <button 
                                    onClick={handleSave} 
                                    disabled={isSaving}
                                    className={`bg-primary hover:bg-primaryDark text-white px-5 py-2 rounded-lg font-bold shadow-md shadow-primary/20 transition-all text-sm flex items-center ${isSaving ? 'opacity-70 cursor-not-allowed' : ''}`}
                                >
                                    {isSaving && <i className="fas fa-spinner fa-spin mr-2"></i>}
                                    {isSaving ? 'Saving...' : 'Save & Publish'}
                                </button>
                            </>
                        )}
                    </div>
                </header>

                <main className="flex-1 overflow-hidden bg-gray-100 p-0 md:p-6 relative">
                    {activeTab === 'overview' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <OverviewDashboard />
                        </div>
                    ) : activeTab === 'reports' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <ReportsManager />
                        </div>
                    ) : activeTab === 'orders' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <OrderManager />
                        </div>
                    ) : activeTab === 'clients' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <ClientManager />
                        </div>
                    ) : activeTab === 'products' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <ProductManager />
                        </div>
                    ) : activeTab === 'services' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <ServiceManager />
                        </div>
                    ) : activeTab === 'invoices' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <InvoiceManager />
                        </div>
                    ) : activeTab === 'tickets' ? (
                        <div className="h-full flex flex-col p-4 md:p-0" style={{ minHeight: 0 }}>
                            <TicketManager />
                        </div>
                    ) : activeTab === 'domains' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <DomainManager />
                        </div>
                    ) : activeTab === 'cancellations' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <CancellationManager />
                        </div>
                    ) : activeTab === 'upgrades' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <UpgradeManager />
                        </div>
                    ) : activeTab === 'server' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0 space-y-8">
                            <ServerManager />
                            <div className="border-t border-gray-200 pt-6">
                                <h3 className="text-sm font-bold text-gray-500 uppercase tracking-widest mb-4 px-1">Legacy WHM Config &amp; Bank Transfer</h3>
                                <ServerConfig />
                            </div>
                        </div>
                    ) : activeTab === 'promos' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <PromoCodeManager />
                        </div>
                    ) : activeTab === 'email' ? (
                        <div className="h-full flex flex-col p-4 md:p-0" style={{ minHeight: 0 }}>
                            <EmailMarketer />
                        </div>
                    ) : activeTab === 'payments' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-8">
                            <div className="max-w-2xl mx-auto">
                                <div className="flex items-center justify-between mb-6">
                                    <div>
                                        <h2 className="text-2xl font-bold text-gray-800">Payment Methods</h2>
                                        <p className="text-sm text-gray-400 mt-1">These appear on every invoice email so clients know how to pay you.</p>
                                    </div>
                                    <button onClick={() => { setEditingPm(newPm()); setShowPmForm(true); setPmMsg(''); }}
                                        className="bg-primary text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 shadow-sm">
                                        <i className="fas fa-plus"></i> Add Method
                                    </button>
                                </div>

                                {pmMsg && (
                                    <div className={`mb-4 px-4 py-3 rounded-xl text-sm ${pmMsg.includes('uccess') ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                                        {pmMsg}
                                    </div>
                                )}

                                {showPmForm && editingPm && (
                                    <div className="mb-6 bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
                                        <h4 className="font-bold text-gray-700">{paymentMethods.find(m => m.id === editingPm.id) ? 'Edit' : 'New'} Payment Method</h4>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div>
                                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Method Name *</label>
                                                <input value={editingPm.name} onChange={e => setEditingPm(p => p ? { ...p, name: e.target.value } : p)}
                                                    placeholder="e.g. Nayapay, HBL Bank" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-gray-50 focus:bg-white" />
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Type</label>
                                                <select value={editingPm.type} onChange={e => setEditingPm(p => p ? { ...p, type: e.target.value } : p)}
                                                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-gray-50 focus:bg-white">
                                                    {PM_TYPES.map(t => <option key={t}>{t}</option>)}
                                                </select>
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Account Name</label>
                                                <input value={editingPm.accountName} onChange={e => setEditingPm(p => p ? { ...p, accountName: e.target.value } : p)}
                                                    placeholder="Name on the account" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-gray-50 focus:bg-white" />
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Account / Phone Number</label>
                                                <input value={editingPm.accountNumber} onChange={e => setEditingPm(p => p ? { ...p, accountNumber: e.target.value } : p)}
                                                    placeholder="Account or mobile number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-gray-50 focus:bg-white" />
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">IBAN (optional)</label>
                                                <input value={editingPm.iban} onChange={e => setEditingPm(p => p ? { ...p, iban: e.target.value } : p)}
                                                    placeholder="PK00XXXX0000000000000000" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-gray-50 focus:bg-white" />
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">SWIFT / BIC (optional)</label>
                                                <input value={editingPm.swift} onChange={e => setEditingPm(p => p ? { ...p, swift: e.target.value } : p)}
                                                    placeholder="e.g. HABBPKKA" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-gray-50 focus:bg-white" />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Payment Instructions (optional)</label>
                                            <textarea value={editingPm.instructions} onChange={e => setEditingPm(p => p ? { ...p, instructions: e.target.value } : p)}
                                                rows={2} placeholder="e.g. After payment send screenshot to our support team..."
                                                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-gray-50 focus:bg-white resize-none" />
                                        </div>
                                        <div className="flex gap-2">
                                            <button onClick={savePmForm} disabled={pmSaving}
                                                className="bg-primary text-white px-5 py-2 rounded-xl font-bold text-sm flex items-center gap-2 disabled:opacity-60">
                                                {pmSaving ? <><i className="fas fa-spinner fa-spin"></i> Saving...</> : <><i className="fas fa-save"></i> Save Method</>}
                                            </button>
                                            <button onClick={() => { setShowPmForm(false); setEditingPm(null); }}
                                                className="bg-gray-100 text-gray-700 px-5 py-2 rounded-xl font-bold text-sm">Cancel</button>
                                        </div>
                                    </div>
                                )}

                                {pmLoading ? (
                                    <div className="text-gray-400 text-sm flex items-center gap-2 py-8 justify-center"><i className="fas fa-spinner fa-spin"></i> Loading...</div>
                                ) : paymentMethods.length === 0 && !showPmForm ? (
                                    <div className="bg-white border border-dashed border-gray-200 rounded-2xl p-12 text-center">
                                        <i className="fas fa-credit-card text-4xl text-gray-300 mb-3 block"></i>
                                        <div className="font-semibold text-gray-500">No payment methods configured</div>
                                        <div className="text-sm text-gray-400 mt-1">Add your bank accounts or mobile wallets so clients know how to pay.</div>
                                        <button onClick={() => { setEditingPm(newPm()); setShowPmForm(true); }}
                                            className="mt-4 bg-primary text-white px-5 py-2 rounded-xl font-bold text-sm">
                                            <i className="fas fa-plus mr-2"></i> Add First Method
                                        </button>
                                    </div>
                                ) : (
                                    <div className="space-y-3">
                                        {paymentMethods.map(m => (
                                            <div key={m.id} className="bg-white border border-gray-200 rounded-2xl p-5 flex items-start gap-4 shadow-sm">
                                                <div className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center flex-shrink-0">
                                                    <i className="fas fa-university text-emerald-600"></i>
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="font-bold text-gray-800">{m.name}</span>
                                                        {m.type && <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">{m.type}</span>}
                                                    </div>
                                                    {m.accountName && <div className="text-sm text-gray-500 mt-0.5">{m.accountName}</div>}
                                                    {m.accountNumber && <div className="text-sm font-mono text-gray-700 mt-0.5">{m.accountNumber}</div>}
                                                    {m.iban && <div className="text-xs font-mono text-gray-500 mt-0.5">IBAN: {m.iban}</div>}
                                                    {m.swift && <div className="text-xs font-mono text-gray-500">SWIFT: {m.swift}</div>}
                                                    {m.instructions && <div className="text-xs text-gray-400 mt-1 italic">{m.instructions}</div>}
                                                </div>
                                                <div className="flex items-center gap-2 flex-shrink-0">
                                                    <button onClick={() => { setEditingPm({ ...m }); setShowPmForm(true); setPmMsg(''); }}
                                                        className="px-3 py-1.5 text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg transition-all">
                                                        <i className="fas fa-edit mr-1"></i> Edit
                                                    </button>
                                                    <button onClick={() => { if (confirm(`Delete "${m.name}"?`)) deletePm(m.id); }}
                                                        className="px-3 py-1.5 text-xs font-bold bg-red-50 hover:bg-red-100 text-red-600 rounded-lg transition-all">
                                                        <i className="fas fa-trash"></i>
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    ) : activeTab === 'wphosting' ? (
                        <div className="h-full overflow-y-auto">
                            <WpHostingManager />
                        </div>
                    ) : activeTab === 'ai-hosting' ? (
                        <div className="h-full overflow-y-auto">
                            <AiHostingManager />
                        </div>
                    ) : activeTab === 'email-hosting' ? (
                        <div className="h-full overflow-y-auto">
                            <EmailHostingManager />
                        </div>
                    ) : activeTab === 'automation' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-6">
                            <CronManager />
                        </div>
                    ) : activeTab === 'import' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <WhmcsImport />
                        </div>
                    ) : activeTab === 'content' && tempContent ? (
                        <div className="flex flex-col md:flex-row h-full gap-6">
                            <div className="w-full md:w-64 bg-white md:rounded-2xl shadow-sm border-b md:border border-gray-200 md:h-full overflow-y-auto flex-shrink-0">
                                <div className="p-4 border-b border-gray-100 font-bold text-gray-400 text-xs uppercase tracking-wider sticky top-0 bg-white z-10">Pages & Sections</div>
                                <div className="p-2 space-y-1">
                                    {contentSections.map(section => (
                                        <button 
                                            key={section}
                                            onClick={() => setContentSection(section)}
                                            className={`w-full text-left px-4 py-2.5 rounded-lg text-sm font-medium transition-all ${contentSection === section ? 'bg-primary/10 text-primary' : 'text-gray-600 hover:bg-gray-50'}`}
                                        >
                                            {formatLabel(section)}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="flex-1 bg-white md:rounded-2xl shadow-sm border border-gray-200 h-full overflow-y-auto custom-scrollbar relative p-6 md:p-8">
                                <div className="max-w-4xl mx-auto pb-20">
                                    <div className="mb-8 border-b border-gray-100 pb-4">
                                        <h2 className="text-2xl font-bold text-gray-800">{formatLabel(contentSection)}</h2>
                                        <p className="text-gray-500 text-sm mt-1">Editing content for this section.</p>
                                    </div>
                                    <RecursiveField 
                                        data={tempContent[contentSection]} 
                                        label="" 
                                        onChange={(newVal) => setTempContent({ ...tempContent, [contentSection]: newVal })} 
                                        path={[contentSection]}
                                    />
                                </div>
                            </div>
                        </div>
                    ) : activeTab === 'menu' && tempContent ? (
                        <div className="h-full overflow-y-auto custom-scrollbar bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
                            <MenuManager items={tempContent.global.navigation.mainMenu} onChange={(newMenu) => {
                                const newContent = JSON.parse(JSON.stringify(tempContent));
                                newContent.global.navigation.mainMenu = newMenu;
                                setTempContent(newContent);
                            }} />
                        </div>
                    ) : activeTab === 'chat' ? (
                        <div className="h-full">
                            <LiveChatPanel />
                        </div>
                    ) : activeTab === 'whatsapp' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <WhatsAppManager />
                        </div>
                    ) : activeTab === 'knowledgebase' ? (
                        <div className="h-full overflow-y-auto p-4 md:p-0">
                            <KnowledgeBaseManager />
                        </div>
                    ) : (
                        <div className="max-w-2xl mx-auto bg-white rounded-2xl shadow-sm border border-gray-200 p-8 overflow-y-auto">
                            <h2 className="text-2xl font-bold text-gray-800 mb-6 border-b border-gray-100 pb-4">Admin Settings</h2>
                            <div className="space-y-6">
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-2">Invoice Currency</label>
                                    <p className="text-xs text-gray-400 mb-3">Currency symbol shown on all client invoices and billing displays.</p>
                                    <div className="flex gap-3 items-center">
                                        <select
                                            value={invoiceCurrency}
                                            onChange={e => handleSaveCurrency(e.target.value)}
                                            className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm font-semibold"
                                        >
                                            <option value="PKR">PKR — Pakistani Rupee (Rs)</option>
                                            <option value="USD">USD — US Dollar ($)</option>
                                            <option value="GBP">GBP — British Pound (£)</option>
                                            <option value="EUR">EUR — Euro (€)</option>
                                            <option value="AED">AED — UAE Dirham</option>
                                            <option value="INR">INR — Indian Rupee (₹)</option>
                                            <option value="CAD">CAD — Canadian Dollar (C$)</option>
                                            <option value="AUD">AUD — Australian Dollar (A$)</option>
                                        </select>
                                        {currencySaved && <span className="text-green-600 text-sm font-semibold flex items-center gap-1"><i className="fas fa-check-circle"></i> Saved</span>}
                                    </div>
                                </div>

                                <div className="border-t border-gray-100 pt-4">
                                    <div className="flex items-center justify-between mb-1">
                                        <div>
                                            <h3 className="text-sm font-bold text-gray-700">Payment Methods</h3>
                                            <p className="text-xs text-gray-400 mt-0.5">These appear on every invoice email so clients know how to pay you.</p>
                                        </div>
                                        <button onClick={() => { setEditingPm(newPm()); setShowPmForm(true); setPmMsg(''); }}
                                            className="bg-primary text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 shadow-sm">
                                            <i className="fas fa-plus"></i> Add Method
                                        </button>
                                    </div>

                                    {pmMsg && (
                                        <div className={`mt-3 px-4 py-2 rounded-xl text-sm ${pmMsg.includes('uccess') ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                                            {pmMsg}
                                        </div>
                                    )}

                                    {showPmForm && editingPm && (
                                        <div className="mt-4 bg-gray-50 border border-gray-200 rounded-2xl p-5 space-y-3">
                                            <h4 className="font-bold text-gray-700 text-sm">{paymentMethods.find(m => m.id === editingPm.id) ? 'Edit' : 'New'} Payment Method</h4>
                                            <div className="grid grid-cols-2 gap-3">
                                                <div>
                                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Method Name *</label>
                                                    <input value={editingPm.name} onChange={e => setEditingPm(p => p ? { ...p, name: e.target.value } : p)}
                                                        placeholder="e.g. Nayapay, HBL Bank" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white" />
                                                </div>
                                                <div>
                                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Type</label>
                                                    <select value={editingPm.type} onChange={e => setEditingPm(p => p ? { ...p, type: e.target.value } : p)}
                                                        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white">
                                                        {PM_TYPES.map(t => <option key={t}>{t}</option>)}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Account Name</label>
                                                    <input value={editingPm.accountName} onChange={e => setEditingPm(p => p ? { ...p, accountName: e.target.value } : p)}
                                                        placeholder="Name on the account" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white" />
                                                </div>
                                                <div>
                                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Account / Phone Number</label>
                                                    <input value={editingPm.accountNumber} onChange={e => setEditingPm(p => p ? { ...p, accountNumber: e.target.value } : p)}
                                                        placeholder="Account or mobile number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white" />
                                                </div>
                                                <div>
                                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">IBAN (optional)</label>
                                                    <input value={editingPm.iban} onChange={e => setEditingPm(p => p ? { ...p, iban: e.target.value } : p)}
                                                        placeholder="PK00XXXX0000000000000000" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white" />
                                                </div>
                                                <div>
                                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">SWIFT / BIC (optional)</label>
                                                    <input value={editingPm.swift} onChange={e => setEditingPm(p => p ? { ...p, swift: e.target.value } : p)}
                                                        placeholder="e.g. HABBPKKA" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white" />
                                                </div>
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1">Payment Instructions (optional)</label>
                                                <textarea value={editingPm.instructions} onChange={e => setEditingPm(p => p ? { ...p, instructions: e.target.value } : p)}
                                                    rows={2} placeholder="e.g. After payment send screenshot to our support team..."
                                                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white resize-none" />
                                            </div>
                                            <div className="flex gap-2 pt-1">
                                                <button onClick={savePmForm} disabled={pmSaving}
                                                    className="bg-primary text-white px-5 py-2 rounded-xl font-bold text-sm flex items-center gap-2 disabled:opacity-60">
                                                    {pmSaving ? <><i className="fas fa-spinner fa-spin"></i> Saving...</> : <><i className="fas fa-save"></i> Save</>}
                                                </button>
                                                <button onClick={() => { setShowPmForm(false); setEditingPm(null); }}
                                                    className="bg-gray-100 text-gray-700 px-5 py-2 rounded-xl font-bold text-sm">Cancel</button>
                                            </div>
                                        </div>
                                    )}

                                    {pmLoading ? (
                                        <div className="mt-4 text-gray-400 text-sm flex items-center gap-2"><i className="fas fa-spinner fa-spin"></i> Loading...</div>
                                    ) : paymentMethods.length === 0 && !showPmForm ? (
                                        <div className="mt-4 bg-gray-50 border border-dashed border-gray-200 rounded-2xl p-8 text-center text-gray-400">
                                            <i className="fas fa-credit-card text-3xl mb-2 block"></i>
                                            <div className="font-semibold text-sm text-gray-500">No payment methods configured</div>
                                            <div className="text-xs mt-1">Add your bank accounts or mobile wallets so clients know how to pay.</div>
                                        </div>
                                    ) : (
                                        <div className="mt-4 space-y-3">
                                            {paymentMethods.map(m => (
                                                <div key={m.id} className="bg-white border border-gray-200 rounded-2xl p-4 flex items-start gap-4">
                                                    <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                                                        <i className="fas fa-university text-primary"></i>
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className="font-bold text-gray-800 text-sm">{m.name}</span>
                                                            {m.type && <span className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full">{m.type}</span>}
                                                        </div>
                                                        {m.accountName && <div className="text-xs text-gray-500 mt-0.5">{m.accountName}</div>}
                                                        {m.accountNumber && <div className="text-xs font-mono text-gray-600 mt-0.5">{m.accountNumber}</div>}
                                                        {m.iban && <div className="text-xs font-mono text-gray-500 mt-0.5">IBAN: {m.iban}</div>}
                                                        {m.instructions && <div className="text-xs text-gray-400 mt-1 italic">{m.instructions}</div>}
                                                    </div>
                                                    <div className="flex items-center gap-2 flex-shrink-0">
                                                        <button onClick={() => { setEditingPm({ ...m }); setShowPmForm(true); setPmMsg(''); }}
                                                            className="px-3 py-1.5 text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg transition-all">
                                                            <i className="fas fa-edit mr-1"></i> Edit
                                                        </button>
                                                        <button onClick={() => { if (confirm(`Delete "${m.name}"?`)) deletePm(m.id); }}
                                                            className="px-3 py-1.5 text-xs font-bold bg-red-50 hover:bg-red-100 text-red-600 rounded-lg transition-all">
                                                            <i className="fas fa-trash"></i>
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="border-t border-gray-100 my-2"></div>
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-2">Admin Email</label>
                                    <input type="email" className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent outline-none" value={newEmail} onChange={e => setNewEmail(e.target.value)} />
                                </div>
                                <div className="border-t border-gray-100 my-6"></div>
                                <div>
                                    <h3 className="font-bold text-gray-800 mb-4">Change Password</h3>
                                    <div className="space-y-4">
                                        <input type="password" className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary outline-none" placeholder="New Password" value={newPassword} onChange={e => setNewPassword(e.target.value)} />
                                        <input type="password" className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary outline-none" placeholder="Confirm Password" value={confirmNewPassword} onChange={e => setConfirmNewPassword(e.target.value)} />
                                    </div>
                                </div>
                                <button onClick={handleUpdateCredentials} className="w-full bg-primary hover:bg-primaryDark text-white font-bold py-3 rounded-xl transition-all shadow-md mt-4">Update Credentials</button>
                            </div>
                        </div>
                    )}
                </main>
            </div>
        </div>
    );
};

export default Admin;

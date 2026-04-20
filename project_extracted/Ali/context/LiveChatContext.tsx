import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { ChatSession, ChatMessage, ChatAttachment } from '../types';
import { db } from '../firebaseConfig';
import { ref, push, set, update, onValue, DataSnapshot, increment } from 'firebase/database';

interface LiveChatContextType {
    sessions: { [id: string]: ChatSession };
    currentSessionId: string | null;
    startSession: (customerName: string, customerEmail: string) => string;
    sendMessage: (sessionId: string, text: string, sender: 'user' | 'agent' | 'system', attachment?: ChatAttachment) => void;
    joinSession: (sessionId: string, agentName: string) => void;
    endSession: (sessionId: string) => void;
    setTyping: (sessionId: string, sender: 'user' | 'agent', isTyping: boolean) => void;
    loadSessions: () => void; 
}

const LiveChatContext = createContext<LiveChatContextType | undefined>(undefined);

export const LiveChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [sessions, setSessions] = useState<{ [id: string]: ChatSession }>({});
    const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);

    // Initial Load & Real-time Listener
    useEffect(() => {
        const chatsRef = ref(db, 'chats');
        
        // Subscribe to changes
        const unsubscribe = onValue(chatsRef, (snapshot: DataSnapshot) => {
            const data = snapshot.val();
            if (data) {
                const formattedSessions: { [id: string]: ChatSession } = {};
                
                Object.keys(data).forEach(key => {
                    const sessionData = data[key];
                    
                    // CRITICAL SORTING FIX: 
                    // We sort by TIMESTAMP to ensure correct chronological order regardless of key generation.
                    // This fixes issues where messages might appear grouped by sender if keys aren't strictly sequential.
                    let messagesArray: ChatMessage[] = [];
                    if (sessionData.messages) {
                        messagesArray = Object.entries(sessionData.messages as { [key: string]: ChatMessage })
                            .sort((a, b) => (a[1].timestamp || 0) - (b[1].timestamp || 0)) // Sort by timestamp ascending
                            .map(([msgKey, msgValue]) => ({
                                ...msgValue,
                                id: msgKey // Ensure the ID matches the database key
                            }));
                    }

                    formattedSessions[key] = {
                        ...sessionData,
                        id: key, 
                        messages: messagesArray
                    };
                });
                
                setSessions(formattedSessions);
            } else {
                setSessions({});
            }
        });

        // Cleanup listener on unmount
        return () => unsubscribe();
    }, []);

    // Helper to persist current session ID in local storage for page reloads (client-side only)
    useEffect(() => {
        const savedId = localStorage.getItem('eccohost_current_session_id');
        if (savedId) setCurrentSessionId(savedId);
    }, []);

    useEffect(() => {
        if (currentSessionId) {
            localStorage.setItem('eccohost_current_session_id', currentSessionId);
        }
    }, [currentSessionId]);


    const startSession = useCallback((customerName: string, customerEmail: string): string => {
        // Create a new reference in 'chats'
        const chatsRef = ref(db, 'chats');
        const newSessionRef = push(chatsRef);
        const id = newSessionRef.key as string;

        const initialMessage: ChatMessage = {
            id: 'msg_init', 
            text: 'Waiting for an agent to join...',
            sender: 'system',
            timestamp: Date.now()
        };

        const newSessionData = {
            id,
            customerName: customerName || 'Visitor',
            customerEmail: customerEmail || '',
            status: 'waiting',
            lastUpdated: Date.now(),
            unreadCount: 1,
            typing: { user: false, agent: false }
        };

        // Write to Firebase
        set(newSessionRef, newSessionData).then(() => {
             // Add initial message using push to ensure correct ordering key
             const messagesRef = ref(db, `chats/${id}/messages`);
             push(messagesRef, initialMessage);
        });

        setCurrentSessionId(id);
        return id;
    }, []);

    const sendMessage = useCallback((sessionId: string, text: string, sender: 'user' | 'agent' | 'system', attachment?: ChatAttachment) => {
        if (!sessionId) return;

        const messagesRef = ref(db, `chats/${sessionId}/messages`);
        const sessionRef = ref(db, `chats/${sessionId}`);

        const newMessage: any = {
            text,
            sender,
            timestamp: Date.now()
        };

        if (attachment) {
            newMessage.attachment = attachment;
        }

        // Push message (Generates a time-based unique key)
        push(messagesRef, newMessage);

        // Update session metadata AND clear typing status for this sender
        const updates: any = {
            lastUpdated: Date.now(),
            [`typing/${sender}`]: false 
        };

        // If user sent message, increment unread count for admin
        if (sender === 'user') {
            updates['unreadCount'] = increment(1);
        }

        update(sessionRef, updates);

    }, []);

    const joinSession = useCallback((sessionId: string, agentName: string) => {
        if (!sessionId) return;
        const sessionRef = ref(db, `chats/${sessionId}`);
        
        update(sessionRef, {
            status: 'active',
            agentName: agentName
        });

        const messagesRef = ref(db, `chats/${sessionId}/messages`);
        push(messagesRef, {
            text: `${agentName} has joined the chat.`,
            sender: 'system',
            timestamp: Date.now()
        });
    }, []);

    const endSession = useCallback((sessionId: string) => {
        if (!sessionId) return;
        const sessionRef = ref(db, `chats/${sessionId}`);

        update(sessionRef, {
            status: 'ended',
            typing: { user: false, agent: false }
        });

        const messagesRef = ref(db, `chats/${sessionId}/messages`);
        push(messagesRef, {
            text: 'Chat ended.',
            sender: 'system',
            timestamp: Date.now()
        });

    }, []);

    const setTyping = useCallback((sessionId: string, sender: 'user' | 'agent', isTyping: boolean) => {
        if (!sessionId) return;
        const sessionRef = ref(db, `chats/${sessionId}/typing`);
        update(sessionRef, {
            [sender]: isTyping
        });
    }, []);

    const loadSessions = () => {};

    return (
        <LiveChatContext.Provider value={{ 
            sessions, 
            currentSessionId, 
            startSession, 
            sendMessage, 
            joinSession, 
            endSession, 
            setTyping,
            loadSessions 
        }}>
            {children}
        </LiveChatContext.Provider>
    );
};

export const useLiveChat = () => {
    const context = useContext(LiveChatContext);
    if (context === undefined) {
        throw new Error('useLiveChat must be used within a LiveChatProvider');
    }
    return context;
};
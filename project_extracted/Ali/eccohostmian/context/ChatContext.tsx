
import React, { createContext, useContext, useState, useEffect } from 'react';

interface ChatContextType {
    isOpen: boolean;
    setIsOpen: (isOpen: boolean) => void;
    toggleChat: () => void;
}

const ChatContext = createContext<ChatContextType | undefined>(undefined);

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    // Initialize from localStorage if available
    const [isOpen, setIsOpen] = useState(() => {
        if (typeof window !== 'undefined') {
            return localStorage.getItem('eccohost_chat_open') === 'true';
        }
        return false;
    });

    // Update localStorage whenever state changes
    useEffect(() => {
        localStorage.setItem('eccohost_chat_open', String(isOpen));
    }, [isOpen]);

    const toggleChat = () => setIsOpen(prev => !prev);
    const setIsOpenWrapper = (val: boolean) => setIsOpen(val);

    return (
        <ChatContext.Provider value={{ isOpen, setIsOpen: setIsOpenWrapper, toggleChat }}>
            {children}
        </ChatContext.Provider>
    );
};

export const useChat = () => {
    const context = useContext(ChatContext);
    if (context === undefined) {
        throw new Error('useChat must be used within a ChatProvider');
    }
    return context;
};

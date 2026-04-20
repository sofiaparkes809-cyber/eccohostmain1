import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { CartItem } from '../types';

interface CartContextType {
    items: CartItem[];
    addItem: (item: Omit<CartItem, 'id'>) => string;
    removeItem: (id: string) => void;
    updateItem: (id: string, updates: Partial<CartItem>) => void;
    clearCart: () => void;
    itemCount: number;
    isOpen: boolean;
    openCart: () => void;
    closeCart: () => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const CART_KEY = 'eccohost_cart';

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [items, setItems] = useState<CartItem[]>(() => {
        try {
            const stored = localStorage.getItem(CART_KEY);
            return stored ? JSON.parse(stored) : [];
        } catch {
            return [];
        }
    });
    const [isOpen, setIsOpen] = useState(false);

    useEffect(() => {
        try {
            localStorage.setItem(CART_KEY, JSON.stringify(items));
        } catch {}
    }, [items]);

    const addItem = useCallback((item: Omit<CartItem, 'id'>): string => {
        const id = `cart_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        setItems(prev => [...prev, { ...item, id }]);
        return id;
    }, []);

    const removeItem = useCallback((id: string) => {
        setItems(prev => prev.filter(i => i.id !== id));
    }, []);

    const updateItem = useCallback((id: string, updates: Partial<CartItem>) => {
        setItems(prev => prev.map(i => i.id === id ? { ...i, ...updates } : i));
    }, []);

    const clearCart = useCallback(() => {
        setItems([]);
        try { localStorage.removeItem(CART_KEY); } catch {}
    }, []);

    const openCart = useCallback(() => setIsOpen(true), []);
    const closeCart = useCallback(() => setIsOpen(false), []);

    return (
        <CartContext.Provider value={{
            items,
            addItem,
            removeItem,
            updateItem,
            clearCart,
            itemCount: items.length,
            isOpen,
            openCart,
            closeCart,
        }}>
            {children}
        </CartContext.Provider>
    );
};

export const useCart = (): CartContextType => {
    const ctx = useContext(CartContext);
    if (!ctx) throw new Error('useCart must be used within CartProvider');
    return ctx;
};

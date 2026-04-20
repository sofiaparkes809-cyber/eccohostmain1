import { useEffect, useState } from 'react';
import { ref, get } from 'firebase/database';
import { db } from '../firebaseConfig';

const CURRENCY_SYMBOLS: Record<string, string> = {
    PKR: 'Rs',
    USD: '$',
    GBP: '£',
    EUR: '€',
    AED: 'AED ',
    INR: '₹',
    CAD: 'C$',
    AUD: 'A$',
};

export interface AdminCurrency {
    code: string;
    symbol: string;
    format: (amount: number) => string;
}

const makeCurrency = (code: string): AdminCurrency => {
    const symbol = CURRENCY_SYMBOLS[code] ?? (code + ' ');
    return {
        code,
        symbol,
        format: (n: number) =>
            `${symbol}${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    };
};

const DEFAULT_CURRENCY = makeCurrency('PKR');

export function useAdminCurrency(): AdminCurrency {
    const [currency, setCurrency] = useState<AdminCurrency>(DEFAULT_CURRENCY);

    useEffect(() => {
        get(ref(db, 'adminData/settings/invoiceCurrency'))
            .then(snap => {
                const code = snap.exists() ? String(snap.val()) : 'PKR';
                setCurrency(makeCurrency(code));
            })
            .catch(() => { /* keep default */ });
    }, []);

    return currency;
}

export { makeCurrency };

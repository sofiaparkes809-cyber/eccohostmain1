import React, { createContext, useContext, useState, useEffect } from 'react';

interface CurrencyState {
    code: string;
    symbol: string;
    rate: number; // Rate relative to USD (Base)
}

interface CurrencyContextType {
    currency: CurrencyState;
    setCurrency: (code: string) => void;
    convertPrice: (basePrice: string | number) => string;
    availableCurrencies: string[];
    isLoading: boolean;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

// Default to PKR as requested
const DEFAULT_CURRENCY: CurrencyState = {
    code: 'PKR',
    symbol: 'Rs',
    rate: 278 // Fallback rate
};

// Common currencies configuration
const CURRENCY_CONFIG: { [key: string]: { symbol: string, countryCodes: string[] } } = {
    'USD': { symbol: '$', countryCodes: ['US', 'EC', 'SV', 'FM', 'MH', 'PW', 'TL', 'ZW'] },
    'PKR': { symbol: 'Rs', countryCodes: ['PK'] },
    'GBP': { symbol: '£', countryCodes: ['GB', 'IM', 'GG', 'JE'] },
    'EUR': { symbol: '€', countryCodes: ['DE', 'FR', 'IT', 'ES', 'NL', 'BE', 'AT', 'GR', 'FI', 'IE', 'PT'] },
    'INR': { symbol: '₹', countryCodes: ['IN'] },
    'CAD': { symbol: 'C$', countryCodes: ['CA'] },
    'AUD': { symbol: 'A$', countryCodes: ['AU'] },
    'AED': { symbol: 'AED', countryCodes: ['AE'] },
};

// Hardcoded rates to use if API fails
const FALLBACK_RATES: { [key: string]: number } = {
    'USD': 1,
    'PKR': 278.50,
    'GBP': 0.79,
    'EUR': 0.92,
    'INR': 83.50,
    'CAD': 1.36,
    'AUD': 1.52,
    'AED': 3.67
};

export const CurrencyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [currency, setCurrencyState] = useState<CurrencyState>(DEFAULT_CURRENCY);
    const [rates, setRates] = useState<{ [key: string]: number }>(FALLBACK_RATES);
    const [isLoading, setIsLoading] = useState(true);

    // 1. Fetch Exchange Rates and User Location
    useEffect(() => {
        const initCurrency = async () => {
            let currentRates = { ...FALLBACK_RATES };
            
            try {
                // A. Fetch Rates (Base USD)
                try {
                    const ratesRes = await fetch('https://api.exchangerate-api.com/v4/latest/USD');
                    if (ratesRes.ok) {
                        const ratesData = await ratesRes.json();
                        currentRates = ratesData.rates;
                        setRates(ratesData.rates);
                    } else {
                        console.warn("Exchange rate API unavailable, using fallback rates.");
                    }
                } catch (e) {
                    console.warn("Exchange rate network error, using fallback rates.");
                }

                // B. Detect User Location using api.db-ip.com (More reliable than ipwho.is)
                try {
                    const ipRes = await fetch('https://api.db-ip.com/v2/free/self');
                    if (ipRes.ok) {
                        const ipData = await ipRes.json();
                        // db-ip structure: { "ipAddress": "...", "countryCode": "PK", ... }
                        
                        const countryCode = ipData.countryCode;
                        let userCurrencyCode = 'USD'; // Default

                        // Reverse lookup in CURRENCY_CONFIG
                        for (const [curr, config] of Object.entries(CURRENCY_CONFIG)) {
                            if (config.countryCodes.includes(countryCode)) {
                                userCurrencyCode = curr;
                                break;
                            }
                        }

                        // Check if the detected currency is in our rates
                        if (userCurrencyCode && currentRates[userCurrencyCode]) {
                            setCurrencyState({
                                code: userCurrencyCode,
                                symbol: getSymbol(userCurrencyCode),
                                rate: currentRates[userCurrencyCode]
                            });
                        }
                    }
                } catch (e) {
                    console.warn("Location detection failed, defaulting to main currency.");
                }

            } catch (error) {
                console.error("Currency context unexpected error", error);
            } finally {
                setIsLoading(false);
            }
        };

        initCurrency();
    }, []);

    const getSymbol = (code: string) => {
        // Try to find symbol in config, otherwise use code
        const config = CURRENCY_CONFIG[code];
        if (config) return config.symbol;
        
        // Simple fallback map
        if (code === 'USD') return '$';
        if (code === 'EUR') return '€';
        if (code === 'GBP') return '£';
        return code + ' ';
    };

    const setCurrency = (code: string) => {
        if (rates[code]) {
            setCurrencyState({
                code,
                symbol: getSymbol(code),
                rate: rates[code]
            });
        }
    };

    // Helper to convert "$9.99" or 9.99 to "Rs 2,700"
    const convertPrice = (basePrice: string | number): string => {
        if (basePrice === null || basePrice === undefined) return "";
        
        let numericValue: number;

        if (typeof basePrice === 'string') {
            // Remove current currency symbols ($, Rs, etc) but keep numbers and decimals
            const cleanStr = basePrice.replace(/[^0-9.]/g, '');
            if (!cleanStr) return basePrice; // Return original if no number found (e.g. "Free")
            numericValue = parseFloat(cleanStr);
        } else {
            numericValue = basePrice;
        }

        const convertedValue = numericValue * currency.rate;

        // Formatting
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: currency.code,
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(convertedValue);
    };

    const availableCurrencies = Object.keys(rates).sort();

    return (
        <CurrencyContext.Provider value={{ currency, setCurrency, convertPrice, availableCurrencies, isLoading }}>
            {children}
        </CurrencyContext.Provider>
    );
};

export const useCurrency = () => {
    const context = useContext(CurrencyContext);
    if (context === undefined) {
        throw new Error('useCurrency must be used within a CurrencyProvider');
    }
    return context;
};
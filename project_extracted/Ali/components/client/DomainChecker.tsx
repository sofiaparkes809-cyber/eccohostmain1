import React, { useState } from 'react';
import { useContent } from '../../context/ContentContext';
import { useCurrency } from '../../context/CurrencyContext';

interface TldResult {
    tld: string;
    domain: string;
    price: string;
    renewalPrice: string;
    status: 'checking' | 'available' | 'unavailable' | 'error';
}

interface Props {
    onSelect: (domain: string, tld: string, price: number, renewalPrice: number) => void;
    initialSelected?: string;
}

const checkDomainAvailability = async (domain: string): Promise<'available' | 'unavailable' | 'error'> => {
    try {
        const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${domain}&type=SOA`, {
            headers: { 'Accept': 'application/dns-json' },
        });
        if (!res.ok) {
            const gRes = await fetch(`https://dns.google/resolve?name=${domain}&type=SOA`);
            if (gRes.ok) {
                const d = await gRes.json();
                if (d.Status === 0) return 'unavailable';
                if (d.Status === 3) return 'available';
                if (d.Status === 2 || d.Status === 5) return 'unavailable';
            }
            return 'error';
        }
        const data = await res.json();
        if (data.Status === 0 || data.Status === 2 || data.Status === 5) return 'unavailable';
        if (data.Status === 3) return 'available';
        return 'error';
    } catch {
        return 'error';
    }
};

const DomainChecker: React.FC<Props> = ({ onSelect, initialSelected }) => {
    const { content } = useContent();
    const { convertPrice } = useCurrency();
    const tlds: { extension: string; price: string; renewalPrice?: string }[] =
        (content as any).domains?.tlds || content.home?.hero?.tlds || [];
    const [input, setInput] = useState('');
    const [results, setResults] = useState<TldResult[]>([]);
    const [searching, setSearching] = useState(false);
    const [error, setError] = useState('');
    const [selected, setSelected] = useState<string | null>(initialSelected || null);

    const handleSearch = async () => {
        if (!input.trim()) { setError('Please enter a domain name to search.'); return; }
        let clean = input.trim().toLowerCase()
            .replace(/^(https?:\/\/)?(www\.)?/, '')
            .replace(/\/$/, '')
            .replace(/\s+/g, '');
        if (!/^[a-z0-9.-]+$/.test(clean)) {
            setError('Domain names can only contain letters (a–z), numbers (0–9), and hyphens (-).');
            return;
        }
        if (clean.startsWith('-') || clean.endsWith('-')) {
            setError('Domain names cannot start or end with a hyphen.');
            return;
        }
        if (clean.includes('..') || clean.startsWith('.')) {
            setError('Invalid domain format.');
            return;
        }
        setInput(clean);
        setError('');
        setResults([]);
        setSelected(null);
        const dotIdx = clean.lastIndexOf('.');
        const hasExt = dotIdx !== -1 && dotIdx < clean.length - 1;
        const sld = hasExt ? clean.substring(0, dotIdx) : clean;
        const userExt = hasExt ? clean.substring(dotIdx) : '';
        if (!sld) { setError('Please enter a valid domain name.'); return; }
        const arr: TldResult[] = [];
        if (hasExt) {
            const match = tlds.find(t => t.extension === userExt);
            arr.push({ tld: userExt, domain: clean, price: match?.price || 'Custom', renewalPrice: (match as any)?.renewalPrice || match?.price || 'Custom', status: 'checking' });
        }
        tlds.forEach(t => {
            if (t.extension !== userExt) {
                arr.push({ tld: t.extension, domain: sld + t.extension, price: t.price, renewalPrice: (t as any).renewalPrice || t.price, status: 'checking' });
            }
        });
        setResults(arr);
        setSearching(true);
        const promises = arr.map(async (item, i) => {
            await new Promise(r => setTimeout(r, i * 180));
            const status = await checkDomainAvailability(item.domain);
            setResults(prev => prev.map(r => r.domain === item.domain ? { ...r, status } : r));
        });
        await Promise.all(promises);
        setSearching(false);
    };

    return (
        <div>
            <div className="flex gap-2">
                <input
                    value={input}
                    onChange={e => { setInput(e.target.value); setError(''); }}
                    onKeyDown={e => e.key === 'Enter' && handleSearch()}
                    placeholder="Enter domain name (e.g. mybusiness or mybusiness.com)"
                    className="flex-1 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 bg-gray-50 focus:bg-white transition-all"
                />
                <button
                    onClick={handleSearch}
                    disabled={searching}
                    className="bg-secondary hover:bg-secondary/90 disabled:opacity-60 text-white font-bold px-4 py-3 rounded-xl text-sm transition-all whitespace-nowrap flex items-center gap-1.5">
                    {searching
                        ? <i className="fas fa-spinner fa-spin"></i>
                        : <><i className="fas fa-search"></i><span className="hidden sm:inline">Search</span></>
                    }
                </button>
            </div>

            {error && (
                <p className="text-red-500 text-xs mt-2 flex items-center gap-1">
                    <i className="fas fa-exclamation-circle"></i>{error}
                </p>
            )}

            {results.length > 0 && (
                <div className="mt-3 border border-gray-100 rounded-xl overflow-hidden shadow-sm">
                    {results.map((r, idx) => {
                        const canSelect = r.status === 'available' || r.status === 'error';
                        const isSelected = selected === r.domain;
                        return (
                            <div
                                key={r.domain}
                                className={`flex items-center justify-between gap-3 px-4 py-3 border-b border-gray-50 last:border-0 transition-all ${
                                    isSelected ? 'bg-primary/5' :
                                    r.status === 'unavailable' ? 'bg-gray-50/80 opacity-70' :
                                    idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'
                                }`}>
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    {r.status === 'checking' ? (
                                        <i className="fas fa-circle-notch fa-spin text-gray-300 flex-shrink-0 text-sm"></i>
                                    ) : r.status === 'available' ? (
                                        <i className="fas fa-check-circle text-green-500 flex-shrink-0 text-sm"></i>
                                    ) : r.status === 'unavailable' ? (
                                        <i className="fas fa-times-circle text-red-400 flex-shrink-0 text-sm"></i>
                                    ) : (
                                        <i className="fas fa-question-circle text-yellow-500 flex-shrink-0 text-sm"></i>
                                    )}
                                    <div className="min-w-0">
                                        <p className={`font-bold text-sm truncate ${r.status === 'unavailable' ? 'text-gray-400 line-through' : isSelected ? 'text-primary' : 'text-secondary'}`}>
                                            {r.domain}
                                        </p>
                                        <p className={`text-xs ${r.status === 'checking' ? 'text-gray-400' : r.status === 'available' ? 'text-green-600 font-medium' : r.status === 'unavailable' ? 'text-red-400' : 'text-yellow-600'}`}>
                                            {r.status === 'checking' ? 'Checking availability…'
                                             : r.status === 'available' ? 'Available to register'
                                             : r.status === 'unavailable' ? 'Already registered'
                                             : 'Status unclear — may be available'}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2.5 flex-shrink-0">
                                    <span className="font-extrabold text-secondary text-sm">
                                        {r.price === 'Custom' ? 'Custom' : convertPrice(r.price)}
                                    </span>
                                    {canSelect && r.status !== 'checking' && (
                                        <button
                                            onClick={() => {
                                                setSelected(r.domain);
                                                const priceNum = parseFloat(r.price.replace(/[^0-9.]/g, '')) || 0;
                                                const renewalPriceNum = parseFloat((r.renewalPrice || r.price).replace(/[^0-9.]/g, '')) || priceNum;
                                                onSelect(r.domain, r.tld, priceNum, renewalPriceNum);
                                            }}
                                            className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all ${isSelected ? 'bg-green-500 text-white' : 'bg-primary hover:bg-primaryDark text-white'}`}>
                                            {isSelected ? <><i className="fas fa-check mr-1"></i>Selected</> : 'Select'}
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default DomainChecker;

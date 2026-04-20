
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useContent } from '../context/ContentContext';
import { useCurrency } from '../context/CurrencyContext';

interface DomainResult {
    tld: string;
    domain: string;
    price: string;
    status: 'checking' | 'available' | 'unavailable' | 'error';
}

const Domains: React.FC = () => {
    const { content } = useContent();
    const { convertPrice } = useCurrency();
    
    // Use the dedicated TLD data from Domains content, falling back to home hero if empty
    // This allows Admin to add/remove TLDs for this specific page
    const tldData = (content.domains && content.domains.tlds) ? content.domains.tlds : content.home.hero.tlds;
    
    const [domainName, setDomainName] = useState('');
    const [results, setResults] = useState<DomainResult[]>([]);
    const [openFaq, setOpenFaq] = useState<number | null>(null);
    const [searchError, setSearchError] = useState('');

    // Reuse the robust checker logic from Home.tsx
    const checkDomainAvailability = async (domain: string): Promise<'available' | 'unavailable' | 'error'> => {
        try {
            // Using Cloudflare DoH - Querying SOA is more reliable for zone existence than A
            const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${domain}&type=SOA`, {
                headers: { 'Accept': 'application/dns-json' }
            });

            if (!response.ok) {
                // Try Google as backup
                 const gResponse = await fetch(`https://dns.google/resolve?name=${domain}&type=SOA`);
                 if (gResponse.ok) {
                     const gData = await gResponse.json();
                     if (gData.Status === 0) return 'unavailable'; // NOERROR
                     if (gData.Status === 3) return 'available';   // NXDOMAIN
                     if (gData.Status === 2 || gData.Status === 5) return 'unavailable'; 
                 }
                 return 'error';
            }
            
            const data = await response.json();
            // Status 0: NoError (Taken)
            // Status 2: ServFail (Broken/Taken)
            // Status 3: NXDomain (Available)
            // Status 5: Refused (Taken)
            
            if (data.Status === 0) return 'unavailable';
            if (data.Status === 2 || data.Status === 5) return 'unavailable';
            if (data.Status === 3) return 'available';
            
            return 'error';
        } catch (e) {
            console.warn("DNS check failed:", e);
            return 'error';
        }
    };

    const handleSearch = async () => {
        setSearchError('');
        setResults([]);

        if (!domainName) return;
        
        // 1. Auto-remove spaces and lowercase
        let cleanName = domainName.replace(/\s+/g, '').toLowerCase().trim();
        cleanName = cleanName.replace(/^(https?:\/\/)?(www\.)?/, '');

        // 2. VALIDATION RULES
        // Rule A: Check for valid characters (a-z, 0-9, hyphen, dot)
        const validCharsRegex = /^[a-z0-9.-]+$/;
        if (!validCharsRegex.test(cleanName)) {
            setSearchError("Domain names can only contain letters (a-z), numbers (0-9), and hyphens (-).");
            return;
        }

        // Rule B: Hyphen placement (cannot start or end with hyphen)
        if (cleanName.startsWith('-') || cleanName.endsWith('-')) {
            setSearchError("Domain names cannot start or end with a hyphen.");
            return;
        }
        
        // Rule C: Consecutive dots or empty parts (basic sanity check)
        if (cleanName.includes('..') || cleanName.startsWith('.')) {
             setSearchError("Invalid domain format.");
             return;
        }

        // Update input field to show the cleaned version
        setDomainName(cleanName);
        
        // Extract Extension
        const dotIndex = cleanName.lastIndexOf('.');
        const hasExtension = dotIndex !== -1 && dotIndex < cleanName.length - 1;
        
        let sld = cleanName;
        let userExtension = '';

        if (hasExtension) {
            sld = cleanName.substring(0, dotIndex);
            userExtension = cleanName.substring(dotIndex); // includes dot
        }
        
        if (!sld) {
            setSearchError("Please enter a valid domain name.");
            return;
        }

        const resultsArr: DomainResult[] = [];

        // 1. User specific extension
        if (hasExtension) {
            const adminTld = tldData.find((t: any) => t.extension === userExtension);
            const price = adminTld ? adminTld.price : 'Check Cart';

            resultsArr.push({
                tld: userExtension,
                domain: cleanName,
                price: price,
                status: 'checking'
            });
        }

        // 2. Admin recommendations
        tldData.forEach((tld: any) => {
            if (tld.extension !== userExtension) {
                resultsArr.push({
                    tld: tld.extension,
                    domain: sld + tld.extension,
                    price: tld.price,
                    status: 'checking'
                });
            }
        });

        setResults(resultsArr);

        // Check availability in parallel with staggered delay
        const promises = resultsArr.map(async (item, index) => {
            await new Promise(r => setTimeout(r, index * 200));
            const status = await checkDomainAvailability(item.domain);
            setResults(prev => prev.map((r) => r.domain === item.domain ? { ...r, status } : r));
        });

        await Promise.all(promises);
    };

    const handleKeyPress = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') handleSearch();
    }

    const getRegisterUrl = (domain: string, tldExt?: string, price?: string) => {
        const priceNum = price ? parseFloat(price.replace(/[^0-9.]/g, '')) || 0 : 0;
        return `/order?mode=domain&domain=${encodeURIComponent(domain)}&price=${priceNum}&tld=${encodeURIComponent(tldExt || '')}`;
    };

    const getTransferUrl = (domain: string, tldExt?: string) => {
        const whmcsUrl = content.global.whmcsUrl || "https://www.eccohost.com/securedlogin";
        let url = `${whmcsUrl}/cart.php?a=add&domain=transfer&query=${domain}`;
        
        if (tldExt) {
            const sld = domain.substring(0, domain.lastIndexOf(tldExt));
            url += `&sld=${sld}&tld=${tldExt}`;
        }
        return url;
    };

    const toggleFaq = (index: number) => setOpenFaq(openFaq === index ? null : index);

    // Helper for styling TLD cards
    const getTldColors = (ext: string) => {
        switch(ext) {
            case '.com': return { border: 'border-blue-500', text: 'text-blue-600', bg: 'bg-blue-50', btn: 'bg-blue-600 hover:bg-blue-700' };
            case '.pk': return { border: 'border-green-600', text: 'text-green-700', bg: 'bg-green-50', btn: 'bg-green-700 hover:bg-green-800' };
            case '.net': return { border: 'border-red-500', text: 'text-red-600', bg: 'bg-red-50', btn: 'bg-red-600 hover:bg-red-700' };
            case '.org': return { border: 'border-orange-500', text: 'text-orange-600', bg: 'bg-orange-50', btn: 'bg-orange-600 hover:bg-orange-700' };
            case '.io': return { border: 'border-purple-500', text: 'text-purple-600', bg: 'bg-purple-50', btn: 'bg-purple-600 hover:bg-purple-700' };
            case '.co': return { border: 'border-cyan-500', text: 'text-cyan-600', bg: 'bg-cyan-50', btn: 'bg-cyan-600 hover:bg-cyan-700' };
            default: return { border: 'border-gray-500', text: 'text-gray-600', bg: 'bg-gray-50', btn: 'bg-gray-800 hover:bg-gray-900' };
        }
    };

    // Static features list for Section 3
    const features = [
        { icon: "user-shield", title: "Free Privacy Protection", desc: "Keep your personal information safe from spammers and identity thieves with our free domain privacy protection." },
        { icon: "lock", title: "Domain Lock", desc: "Prevent unauthorized transfers of your domain with our easy-to-use domain locking feature." },
        { icon: "forward", title: "Email Forwarding", desc: "Create up to 100 alias email addresses and forward them to your existing email account." },
        { icon: "globe", title: "DNS Management", desc: "Full control over your DNS records. Manage A, MX, CNAME records and more from our dashboard." }
    ];

    // Static FAQ list for Section 5
    const faqs = [
        { q: "How long does it take to register a domain?", a: "Domain registration is instant! As soon as you complete your purchase, the domain is yours." },
        { q: "Can I transfer my domain to you?", a: "Yes, absolutely. We make the transfer process simple and stress-free. Plus, you'll get a free 1-year extension." },
        { q: "What is WHOIS Privacy?", a: "WHOIS Privacy hides your personal contact information from the public WHOIS database, protecting you from spam." },
        { q: "Do I own the domain?", a: "Yes, you are the full legal owner of any domain you register with us." }
    ];

    return (
        <div>
            {/* Section 1: Hero & Search */}
            <section className="bg-gradient-to-br from-secondary to-gray-900 text-white py-32 relative overflow-hidden">
                <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1557683316-973673baf926?ixlib=rb-4.0.3&auto=format&fit=crop&w=2000&q=80')] bg-cover bg-center opacity-10"></div>
                <div className="absolute top-20 right-20 w-64 h-64 bg-primary/20 rounded-full blur-3xl animate-pulse"></div>
                
                <div className="container mx-auto px-4 text-center relative z-10">
                    <h1 className="text-4xl md:text-6xl font-bold mb-6 animate-fade-in">Find Your Perfect Domain</h1>
                    <p className="text-xl text-gray-300 mb-10 max-w-2xl mx-auto animate-slide-up">
                        Secure your brand identity with the perfect domain name. Instant registration and easy management.
                    </p>
                    
                    <div className="max-w-3xl mx-auto">
                        <div className={`bg-white/10 backdrop-blur-md p-3 rounded-2xl shadow-xl border transition-all focus-within:ring-4 focus-within:ring-primary/20 animate-slide-up ${searchError ? 'border-red-400 ring-2 ring-red-400/20' : 'border-white/20'}`}>
                            <div className="flex flex-col md:flex-row gap-2">
                                <input 
                                    type="text" 
                                    placeholder="Search for your domain (e.g. mybusiness.com)" 
                                    className="flex-grow px-6 py-4 rounded-xl bg-white text-gray-900 focus:outline-none text-lg"
                                    value={domainName}
                                    onChange={(e) => setDomainName(e.target.value)}
                                    onKeyPress={handleKeyPress}
                                />
                                <button 
                                    onClick={handleSearch}
                                    className="bg-primary hover:bg-primaryDark text-white px-8 py-4 rounded-xl font-bold text-lg transition-all shadow-lg min-w-[140px]"
                                >
                                    Search
                                </button>
                            </div>
                        </div>
                        {searchError && (
                            <div className="mt-4 text-red-300 text-sm font-bold bg-red-900/30 px-4 py-2 rounded-lg border border-red-500/30 flex items-center justify-center animate-fade-in mx-auto max-w-2xl">
                                <i className="fas fa-exclamation-circle mr-2"></i> {searchError}
                            </div>
                        )}
                    </div>

                    {/* Results Area */}
                    {results.length > 0 && (
                        <div className="max-w-3xl mx-auto mt-8 bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-4 animate-slide-up text-left">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3 px-2">Search Results</h3>
                            <div className="space-y-2">
                                {results.map((res, idx) => {
                                    const displayPrice = res.price === 'Check Cart' ? 'Check Cart' : convertPrice(res.price);

                                    return (
                                        <div key={idx} className="flex flex-col sm:flex-row items-center justify-between bg-white/5 rounded-lg p-3 hover:bg-white/10 transition-colors gap-3 sm:gap-0">
                                            <div className="flex flex-col items-center sm:items-start">
                                                <span className="font-bold text-lg">{res.domain}</span>
                                                <span className="text-xs text-gray-400">{displayPrice}{res.price !== 'Check Cart' && '/yr'}</span>
                                            </div>
                                            
                                            {res.status === 'checking' && (
                                                <div className="flex items-center text-yellow-400">
                                                    <i className="fas fa-circle-notch fa-spin mr-2"></i> Checking...
                                                </div>
                                            )}
                                            
                                            {res.status === 'available' && (
                                                <div className="flex items-center">
                                                    <span className="text-green-400 font-bold mr-3 hidden sm:inline"><i className="fas fa-check mr-1"></i> Available</span>
                                                    <Link to={getRegisterUrl(res.domain, res.tld, res.price)} className="bg-primary hover:bg-primaryDark text-white px-4 py-2 rounded-lg text-sm font-bold transition-all shadow-lg">Register</Link>
                                                </div>
                                            )}
                                            
                                            {res.status === 'unavailable' && (
                                                <div className="flex items-center space-x-3">
                                                    <span className="text-red-400 font-bold flex items-center"><i className="fas fa-times-circle mr-1"></i> Taken</span>
                                                    <a href={getTransferUrl(res.domain, res.tld)} className="bg-white/10 hover:bg-white/20 border border-white/20 text-white px-4 py-2 rounded-lg text-sm font-bold transition-all">Transfer</a>
                                                </div>
                                            )}

                                            {/* Error state failsafe to Register */}
                                            {res.status === 'error' && (
                                                <div className="flex items-center">
                                                    <Link to={getRegisterUrl(res.domain, res.tld, res.price)} className="bg-primary hover:bg-primaryDark text-white px-4 py-2 rounded-lg text-sm font-bold transition-all shadow-lg">Register</Link>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            </section>

             {/* Section 2: Transparent Pricing (IMPROVED DESIGN) */}
             <section className="py-24 bg-gray-50">
                 <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <span className="text-primary font-bold tracking-wider uppercase text-sm mb-2 block">Simple & Clear</span>
                        <h2 className="text-3xl md:text-5xl font-bold mb-6 text-gray-900">Transparent Pricing</h2>
                        <p className="text-xl text-gray-600 max-w-2xl mx-auto">No hidden fees, no renewal surprises. Just great domains at great prices.</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-6 max-w-7xl mx-auto">
                        {tldData.map((tld: any, idx: number) => {
                            const colors = getTldColors(tld.extension);
                            const isPopular = tld.extension === '.com' || tld.extension === '.io';
                            
                            return (
                                <div key={idx} className={`bg-white rounded-2xl shadow-lg hover:shadow-2xl transition-all duration-300 transform hover:-translate-y-2 overflow-hidden border-t-4 ${colors.border}`}>
                                    <div className="p-6 text-center">
                                        {isPopular && (
                                            <div className="mb-4">
                                                <span className="bg-gray-900 text-white text-[10px] font-bold px-2 py-1 rounded uppercase tracking-wider">Popular</span>
                                            </div>
                                        )}
                                        <h3 className={`text-4xl font-black ${colors.text} mb-2`}>{tld.extension}</h3>
                                        <p className="text-gray-400 text-xs mb-6">World's favorite extension</p>
                                        
                                        <div className="flex items-center justify-center mb-6">
                                            <span className="text-3xl font-bold text-gray-800">{convertPrice(tld.price)}</span>
                                            <span className="text-gray-500 text-sm ml-1 self-end mb-1">/yr</span>
                                        </div>
                                        
                                        <Link 
                                            to={`/order?mode=domain&tld=${encodeURIComponent(tld.extension)}&price=${parseFloat(tld.price.replace(/[^0-9.]/g, '')) || 0}`}
                                            className={`block w-full py-3 rounded-xl font-bold text-white text-sm transition-all shadow-md hover:shadow-lg ${colors.btn}`}
                                        >
                                            Register
                                        </Link>
                                    </div>
                                    <div className={`py-2 text-center text-[10px] font-bold uppercase tracking-wider text-gray-500 ${colors.bg}`}>
                                        Renews at same price
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </section>

            {/* Section 3: Domain Features */}
            <section className="py-20 bg-white">
                <div className="container mx-auto px-4">
                     <div className="text-center mb-16">
                        <h2 className="text-3xl font-bold mb-4">More Than Just A Domain</h2>
                        <p className="text-gray-600">Every domain registration includes these powerful features for free.</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
                        {features.map((feat, idx) => (
                            <div key={idx} className="bg-gray-50 p-8 rounded-2xl shadow-sm border border-gray-100 hover:shadow-lg hover:bg-white transition-all duration-300 group">
                                <div className="w-14 h-14 bg-white text-primary rounded-xl flex items-center justify-center text-2xl mb-6 shadow-sm group-hover:bg-primary group-hover:text-white transition-all">
                                    <i className={`fas fa-${feat.icon}`}></i>
                                </div>
                                <h3 className="font-bold text-xl mb-3">{feat.title}</h3>
                                <p className="text-gray-600 text-sm leading-relaxed">{feat.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Section 4: Transfer */}
            <section className="py-20 bg-secondary text-white relative overflow-hidden">
                <div className="absolute top-0 right-0 w-full h-full opacity-10 pointer-events-none">
                     <i className="fas fa-exchange-alt absolute -right-20 top-20 text-[20rem]"></i>
                </div>
                <div className="container mx-auto px-4 relative z-10">
                    <div className="flex flex-col md:flex-row items-center justify-between gap-12">
                        <div className="md:w-1/2">
                            <span className="bg-primary/20 text-primary border border-primary/30 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider mb-4 inline-block">Easy Transfer</span>
                            <h2 className="text-3xl md:text-5xl font-bold mb-6">Already have a domain?</h2>
                            <p className="text-xl text-gray-300 mb-8">Move your domains to Eccohost and experience better management, lower renewal rates, and superior support.</p>
                            <ul className="space-y-4 mb-8">
                                <li className="flex items-center text-gray-300"><i className="fas fa-check-circle text-primary mr-3"></i> Keep remaining time + 1 year extension</li>
                                <li className="flex items-center text-gray-300"><i className="fas fa-check-circle text-primary mr-3"></i> Zero downtime during transfer</li>
                                <li className="flex items-center text-gray-300"><i className="fas fa-check-circle text-primary mr-3"></i> We handle the technical details</li>
                            </ul>
                            <a href={`${content.global.whmcsUrl || "https://www.eccohost.com/securedlogin"}/cart.php?a=add&domain=transfer`} className="bg-white text-secondary hover:bg-gray-100 px-8 py-4 rounded-xl font-bold inline-block transition-all">Transfer Your Domain</a>
                        </div>
                        <div className="md:w-1/2 flex justify-center">
                            <div className="bg-white/10 backdrop-blur-md border border-white/20 p-8 rounded-2xl max-w-md w-full">
                                <h3 className="font-bold text-xl mb-6 border-b border-white/10 pb-4">Transfer Checklist</h3>
                                <div className="space-y-4">
                                    <div className="flex items-start">
                                        <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-white font-bold text-sm mr-4 flex-shrink-0">1</div>
                                        <div><h4 className="font-bold">Unlock Domain</h4><p className="text-sm text-gray-400">Unlock your domain at your current registrar.</p></div>
                                    </div>
                                    <div className="flex items-start">
                                        <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-white font-bold text-sm mr-4 flex-shrink-0">2</div>
                                        <div><h4 className="font-bold">Get EPP Code</h4><p className="text-sm text-gray-400">Request the authorization (EPP) code.</p></div>
                                    </div>
                                    <div className="flex items-start">
                                        <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-white font-bold text-sm mr-4 flex-shrink-0">3</div>
                                        <div><h4 className="font-bold">Start Transfer</h4><p className="text-sm text-gray-400">Enter the domain in our search bar to begin.</p></div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Section 5: FAQ */}
            <section className="py-20 bg-white">
                <div className="container mx-auto px-4 max-w-3xl">
                     <div className="text-center mb-16">
                        <h2 className="text-3xl font-bold mb-4">Domain FAQ</h2>
                        <p className="text-gray-600">Common questions about registration and management.</p>
                    </div>
                    <div className="space-y-4">
                        {faqs.map((faq, index) => (
                            <div key={index} className="bg-gray-50 border border-gray-100 rounded-xl overflow-hidden">
                                <button 
                                    className="w-full px-6 py-5 text-left flex justify-between items-center focus:outline-none hover:bg-gray-100 transition-colors"
                                    onClick={() => toggleFaq(index)}
                                >
                                    <span className="font-bold text-gray-800">{faq.q}</span>
                                    <i className={`fas fa-chevron-down transition-transform duration-300 text-gray-400 ${openFaq === index ? 'transform rotate-180 text-primary' : ''}`}></i>
                                </button>
                                <div 
                                    className={`px-6 overflow-hidden transition-all duration-300 ${openFaq === index ? 'max-h-48 py-5 opacity-100 border-t border-gray-200' : 'max-h-0 py-0 opacity-0'}`}
                                >
                                    <p className="text-gray-600">{faq.a}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>
        </div>
    );
};

export default Domains;

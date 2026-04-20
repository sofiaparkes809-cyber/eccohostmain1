
import React, { useState, useEffect } from 'react';
import { useContent } from '../context/ContentContext';
import { useCurrency } from '../context/CurrencyContext';
import { Link } from 'react-router-dom';
import { Product } from '../types';

interface DomainResult {
    tld: string;
    domain: string;
    price: string;
    status: 'checking' | 'available' | 'unavailable' | 'error';
}

const Home: React.FC = () => {
    const [homeBillingCycle, setHomeBillingCycle] = useState('monthly');
    const [activeTab, setActiveTab] = useState<'features' | 'technical'>('features');
    const [domainName, setDomainName] = useState('');
    const [results, setResults] = useState<DomainResult[]>([]);
    const [searchError, setSearchError] = useState('');
    
    // Reviews Slider State
    const [currentReviewIndex, setCurrentReviewIndex] = useState(0);
    const [itemsPerPage, setItemsPerPage] = useState(1);

    const { content } = useContent();
    const { convertPrice } = useCurrency();
    const data = content.home;
    // null = Firebase hasn't responded yet; [] = responded with no matching products
    const [fbHomeProducts, setFbHomeProducts] = useState<Product[] | null>(null);

    useEffect(() => {
        // Use the server-side public endpoint so pricing loads for all visitors,
        // including logged-out users (Firebase security rules block unauthenticated reads).
        let cancelled = false;
        fetch('/api/products/public')
            .then(r => r.json())
            .then(data => {
                if (!cancelled) {
                    const products: Product[] = data.success ? data.products : [];
                    setFbHomeProducts(products);
                }
            })
            .catch(() => {
                if (!cancelled) setFbHomeProducts([]); // Fall back to static CMS pricing
            });
        return () => { cancelled = true; };
    }, []);

    const HOME_CYCLES = [
        { key: 'monthly',       label: 'Monthly',  suffix: '/mo',  prop: 'monthly'      as const },
        { key: 'quarterly',     label: '3 Months', suffix: '/3mo', prop: 'quarterly'    as const },
        { key: 'semi-annually', label: '6 Months', suffix: '/6mo', prop: 'semiAnnually' as const },
        { key: 'annually',      label: '1 Year',   suffix: '/yr',  prop: 'annually'     as const },
        { key: 'biennially',    label: '2 Years',  suffix: '/2yr', prop: 'biannually'   as const },
        { key: 'triennially',   label: '3 Years',  suffix: '/3yr', prop: 'triannually'  as const },
    ] as const;

    const homePlans = (fbHomeProducts !== null && fbHomeProducts.length > 0)
        ? [...fbHomeProducts]
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.createdAt - b.createdAt)
            .map(p => ({
                name: p.name,
                description: p.description,
                type: p.type,
                prices: {
                    monthly: p.pricing.monthly, quarterly: p.pricing.quarterly || 0,
                    semiAnnually: p.pricing.semiAnnually || 0, annually: p.pricing.annually,
                    biannually: p.pricing.biannually || 0, triannually: p.pricing.triannually || 0,
                },
                features: p.features,
                isPopular: p.isPopular ?? false,
                buttonText: p.buttonText || 'Get Started',
            }))
        : (data.pricing.plans as any[]).map((p: any) => ({
            ...p,
            type: 'shared',
            prices: {
                monthly: parseFloat(String(p.monthlyPrice || '0').replace(/[^0-9.]/g, '')) || 0,
                quarterly: 0, semiAnnually: 0,
                annually: parseFloat(String(p.yearlyPrice || '0').replace(/[^0-9.]/g, '')) || 0,
                biannually: 0, triannually: 0,
            },
        }));

    // While Firebase is loading (null), show all cycles to avoid a flash of wrong/fewer tabs.
    // Once Firebase responds, filter to only cycles that have a price > 0.
    const homeAvailCycles = fbHomeProducts === null
        ? [...HOME_CYCLES]
        : HOME_CYCLES.filter(c => homePlans.some((p: any) => (p.prices?.[c.prop] ?? 0) > 0));
    const homeActiveCycle = homeAvailCycles.find(c => c.key === homeBillingCycle) ?? homeAvailCycles[0];
    const getHomePrice = (plan: any) => plan.prices?.[homeActiveCycle?.prop ?? 'monthly'] ?? 0;

    // Enhanced DNS check using SOA records and handling SERVFAIL
    const checkDomainAvailability = async (domain: string): Promise<'available' | 'unavailable' | 'error'> => {
        try {
            // Using Cloudflare DoH - Querying SOA is more reliable for zone existence than A
            const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${domain}&type=SOA`, {
                headers: {
                    'Accept': 'application/dns-json'
                }
            });

            if (!response.ok) {
                // Try Google as backup if Cloudflare fails
                 const gResponse = await fetch(`https://dns.google/resolve?name=${domain}&type=SOA`);
                 if (gResponse.ok) {
                     const gData = await gResponse.json();
                     if (gData.Status === 0) return 'unavailable'; // NOERROR
                     if (gData.Status === 3) return 'available';   // NXDOMAIN
                     // Treat SERVFAIL (2) or REFUSED (5) as unavailable/taken to be safe
                     if (gData.Status === 2 || gData.Status === 5) return 'unavailable'; 
                 }
                 return 'error';
            }
            
            const data = await response.json();

            // Status 0: NoError (Domain exists) -> Unavailable
            // Status 2: ServFail (Broken configuration, likely registered) -> Unavailable
            // Status 3: NXDomain (Domain does not exist) -> Available
            // Status 5: Refused (Policy restrictions, likely registered) -> Unavailable
            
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
        
        // Remove protocol if user pasted it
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
        
        // Extract Extension if present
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

        // 1. If user typed an extension, add that specific domain FIRST
        if (hasExtension) {
            // Check if this extension is already in our admin list to get price
            const adminTld = data.hero.tlds.find((t: any) => t.extension === userExtension);
            const price = adminTld ? adminTld.price : 'Check Cart'; // Fallback if not in admin list

            resultsArr.push({
                tld: userExtension,
                domain: cleanName,
                price: price,
                status: 'checking'
            });
        }

        // 2. Add Admin Configured TLDs (filtering out the one user typed to avoid duplicate)
        data.hero.tlds.forEach((tld: any) => {
            if (tld.extension !== userExtension) {
                resultsArr.push({
                    tld: tld.extension,
                    domain: sld + tld.extension,
                    price: tld.price,
                    status: 'checking'
                });
            }
        });

        // 3. Initialize Results State
        setResults(resultsArr);

        // 4. Perform Checks in Parallel
        const promises = resultsArr.map(async (item, index) => {
            // Artificial small delay for staggered effect
            await new Promise(r => setTimeout(r, index * 200));
            
            const status = await checkDomainAvailability(item.domain);
            
            setResults(prev => prev.map((r) => 
                r.domain === item.domain ? { ...r, status } : r
            ));
        });

        await Promise.all(promises);
    };

    const handleKeyPress = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            handleSearch();
        }
    }

    const getRegisterUrl = (domain: string, tldExt?: string, price?: string) => {
        const priceNum = price ? parseFloat(price.replace(/[^0-9.]/g, '')) || 0 : 0;
        return `/order?mode=domain&domain=${encodeURIComponent(domain)}&price=${priceNum}&tld=${encodeURIComponent(tldExt || '')}`;
    };

    const getTransferUrl = (domain: string, tldExt?: string) => {
        return `/order?mode=domain&action=transfer&domain=${encodeURIComponent(domain)}&tld=${encodeURIComponent(tldExt || '')}`;
    };

    // --- CAROUSEL LOGIC ---
    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth >= 1024) setItemsPerPage(3);
            else if (window.innerWidth >= 768) setItemsPerPage(2);
            else setItemsPerPage(1);
        };
        
        // Initial call
        handleResize();
        
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const nextReview = () => {
        setCurrentReviewIndex((prev) => {
            const maxIndex = (data.reviews?.items.length || 0) - itemsPerPage;
            return prev >= maxIndex ? 0 : prev + 1;
        });
    };

    const prevReview = () => {
        setCurrentReviewIndex((prev) => {
            const maxIndex = (data.reviews?.items.length || 0) - itemsPerPage;
            return prev <= 0 ? maxIndex : prev - 1;
        });
    };

    // Auto Play
    useEffect(() => {
        const interval = setInterval(nextReview, 5000);
        return () => clearInterval(interval);
    }, [itemsPerPage, data.reviews]); 

    return (
        <div>
            {/* Hero Section */}
            <section className="hero-equal-height relative pt-32 pb-20 hero-bg text-white overflow-hidden">
                 {/* Shapes */}
                <div className="floating-shape shape-1"></div>
                <div className="floating-shape shape-2"></div>
                <div className="floating-shape shape-3"></div>
                
                <div className="container mx-auto px-4 relative z-10">
                    <div className="flex flex-col md:flex-row justify-between items-center">
                        <div className="md:w-1/2 mb-10 md:mb-0 text-center md:text-left">
                            <h1 className="text-4xl md:text-6xl font-bold mb-6 animate-fade-in leading-tight">
                                {data.hero.titlePart1} <span className="text-primary">{data.hero.titleHighlight}</span>
                            </h1>
                            <p className="text-xl md:text-2xl mb-10 max-w-2xl mx-auto md:mx-0 opacity-90 animate-slide-up">
                                {data.hero.subtitle}
                            </p>
                            
                            {/* Domain Search */}
                            <div className="max-w-xl mb-6">
                                <div className={`bg-white/10 backdrop-blur-md p-2 rounded-2xl border transition-all focus-within:ring-4 focus-within:ring-primary/20 ${searchError ? 'border-red-400 ring-2 ring-red-400/20' : 'border-white/20'}`}>
                                    <div className="flex flex-col md:flex-row">
                                        <input 
                                            type="text" 
                                            value={domainName}
                                            onChange={(e) => setDomainName(e.target.value)}
                                            onKeyPress={handleKeyPress}
                                            placeholder={data.hero.searchPlaceholder} 
                                            className="flex-grow px-6 py-4 rounded-xl md:rounded-r-none md:rounded-l-xl text-gray-800 focus:outline-none text-lg" 
                                        />
                                        <button 
                                            onClick={handleSearch}
                                            className="bg-primary hover:bg-primaryDark px-8 py-4 text-white font-bold rounded-xl md:rounded-l-none md:rounded-r-xl transition-all duration-300 mt-2 md:mt-0 min-w-[120px]"
                                        >
                                            {data.hero.searchButtonText}
                                        </button>
                                    </div>
                                </div>
                                {searchError && (
                                    <div className="mt-2 text-red-300 text-sm font-bold bg-red-900/30 px-4 py-2 rounded-lg border border-red-500/30 flex items-center animate-fade-in">
                                        <i className="fas fa-exclamation-circle mr-2"></i> {searchError}
                                    </div>
                                )}
                            </div>

                            {/* Search Results Area */}
                            {results.length > 0 && (
                                <div className="bg-white/10 backdrop-blur-xl border border-white/20 rounded-2xl p-4 mb-8 animate-slide-up max-w-xl">
                                    <h3 className="text-sm font-bold uppercase tracking-wider text-gray-400 mb-3 px-2">Search Results</h3>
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
                                                
                                                {/* Available State */}
                                                {(res.status === 'available') && (
                                                    <div className="flex items-center">
                                                        <span className="text-green-400 font-bold mr-3 hidden sm:inline">
                                                            <i className="fas fa-check mr-1"></i> Available
                                                        </span>
                                                        <Link 
                                                            to={getRegisterUrl(res.domain, res.tld, res.price)} 
                                                            className="bg-primary hover:bg-primaryDark text-white px-4 py-2 rounded-lg text-sm font-bold transition-all shadow-lg"
                                                        >
                                                            Register
                                                        </Link>
                                                    </div>
                                                )}
                                                
                                                {/* Unavailable State */}
                                                {res.status === 'unavailable' && (
                                                    <div className="flex items-center space-x-3">
                                                        <span className="text-red-400 font-bold flex items-center">
                                                            <i className="fas fa-times-circle mr-1"></i> Taken
                                                        </span>
                                                        <Link 
                                                            to={getTransferUrl(res.domain, res.tld)} 
                                                            className="bg-white/10 hover:bg-white/20 border border-white/20 text-white px-4 py-2 rounded-lg text-sm font-bold transition-all"
                                                        >
                                                            Transfer
                                                        </Link>
                                                    </div>
                                                )}

                                                {/* Error State - Fail Safe to Register */}
                                                {res.status === 'error' && (
                                                    <div className="flex items-center">
                                                        <Link 
                                                            to={getRegisterUrl(res.domain, res.tld, res.price)} 
                                                            className="bg-primary hover:bg-primaryDark text-white px-4 py-2 rounded-lg text-sm font-bold transition-all shadow-lg"
                                                        >
                                                            Register
                                                        </Link>
                                                    </div>
                                                )}
                                            </div>
                                        )})}
                                    </div>
                                </div>
                            )}
                            
                            {/* TLD List (Visual Only if no results) */}
                            {results.length === 0 && (
                                <div className="flex flex-wrap justify-center md:justify-start gap-4 animate-slide-up">
                                    {data.hero.tlds.map((tld: any, idx: number) => (
                                        <span 
                                            key={idx} 
                                            className="px-4 py-2 rounded-full border border-white/20 bg-white/10 text-sm font-medium backdrop-blur-sm"
                                        >
                                            {tld.extension} {convertPrice(tld.price)}
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Performance Card */}
                        <div className="md:w-1/2 flex justify-center relative mt-10 md:mt-0">
                            <div className="bg-white/10 backdrop-blur-xl border border-white/20 rounded-2xl p-8 w-full max-w-md shadow-2xl animate-float">
                                <div className="text-center mb-8">
                                    <h3 className="text-2xl font-bold mb-2">Performance Metrics</h3>
                                    <p className="text-white/70 text-sm">Average load times across our infrastructure</p>
                                </div>
                                <div className="space-y-6">
                                    {data.hero.stats.map((metric: any, idx: number) => (
                                        <div key={idx}>
                                            <div className="flex justify-between mb-2 text-sm">
                                                <span>{metric.label}</span>
                                                <span className="font-bold text-primary">{metric.value}</span>
                                            </div>
                                            <div className="h-2 bg-white/20 rounded-full overflow-hidden">
                                                <div className="h-full bg-primary rounded-full transition-all duration-1000 ease-out" style={{ width: metric.width }}></div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            {/* Float Badges */}
                            <div className="absolute -top-4 -right-4 bg-primary text-white p-4 rounded-2xl shadow-lg animate-bounce-slow hidden md:block">
                                <div className="text-center">
                                    <div className="text-2xl font-bold">A+</div>
                                    <div className="text-xs">Performance</div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Pricing Section (White) */}
            <section className="py-20 bg-white">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.pricing.title}</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto text-lg">{data.pricing.subtitle}</p>
                        
                        <div className="flex flex-wrap items-center justify-center gap-2 mt-8">
                            {homeAvailCycles.map(c => (
                                <button key={c.key} onClick={() => setHomeBillingCycle(c.key)}
                                    className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${homeBillingCycle === c.key ? 'bg-primary text-white shadow-md' : 'bg-white text-gray-600 hover:bg-gray-50 border border-gray-200'}`}>
                                    {c.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-6xl mx-auto">
                        {homePlans.map((plan: any, idx: number) => (
                            <div key={idx} className={`bg-white rounded-2xl shadow-xl overflow-hidden transition-all hover:-translate-y-2 duration-300 ${plan.isPopular ? 'border-2 border-primary transform md:-translate-y-4' : 'border border-gray-200'}`}>
                                {plan.isPopular && <div className="bg-primary text-white text-center py-2 font-bold text-sm uppercase tracking-wide">Most Popular</div>}
                                <div className="p-8 border-b border-gray-100">
                                    <h3 className="text-2xl font-bold mb-2">{plan.name}</h3>
                                    <p className="text-gray-600 mb-6 h-10">{plan.description}</p>
                                    <div className="mb-6 flex flex-wrap items-baseline gap-x-1">
                                        <span className="text-3xl font-bold text-gray-900 break-words">{convertPrice(`$${getHomePrice(plan).toFixed(2)}`)}</span>
                                        <span className="text-gray-500">{homeActiveCycle?.suffix ?? '/mo'}</span>
                                    </div>
                                    <Link to={`/order?plan=${encodeURIComponent(plan.name)}&monthly=${plan.prices?.monthly ?? 0}&yearly=${plan.prices?.annually ?? 0}&biennial=${plan.prices?.biannually ?? 0}&triennial=${plan.prices?.triannually ?? 0}&type=${plan.type || 'shared'}&billing=${homeBillingCycle}`} className={`block w-full text-center py-3 rounded-xl font-bold transition-all ${plan.isPopular ? 'bg-primary hover:bg-primaryDark text-white shadow-lg hover:shadow-xl' : 'bg-gray-100 hover:bg-gray-200 text-gray-800'}`}>
                                        {plan.buttonText}
                                    </Link>
                                </div>
                                <div className="p-8 bg-gray-50/50 h-full">
                                    <ul className="space-y-4">
                                        {plan.features.map((feature: string, fIdx: number) => (
                                            <li key={fIdx} className="flex items-center text-gray-700">
                                                <i className="fas fa-check text-primary mr-3 bg-primary/10 p-1 rounded-full text-xs"></i>
                                                <span>{feature}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

             {/* Features Section (Gray) */}
            <section className="py-20 bg-gray-50">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                         <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.features.title}</h2>
                         <p className="text-gray-600 max-w-2xl mx-auto text-lg">{data.features.subtitle}</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
                        {data.features.items.map((item: any, idx: number) => (
                             <div key={idx} className="bg-white rounded-2xl p-8 border border-gray-100 hover:-translate-y-2 transition-transform duration-300 shadow-sm hover:shadow-xl">
                                <div className="text-primary text-4xl mb-6 bg-primary/10 w-16 h-16 rounded-2xl flex items-center justify-center">
                                    <i className={`fas fa-${item.icon}`}></i>
                                </div>
                                <h3 className="text-xl font-bold mb-3">{item.title}</h3>
                                <p className="text-gray-600">{item.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Performance Section (White) */}
            <section className="py-20 bg-white">
                <div className="container mx-auto px-4">
                    <div className="flex flex-col lg:flex-row items-center justify-between gap-12">
                        <div className="lg:w-1/2">
                            <h2 className="text-3xl md:text-4xl font-bold mb-6">{data.performance.title}</h2>
                            <p className="text-gray-600 mb-8 text-lg">{data.performance.subtitle}</p>
                            <div className="space-y-6">
                                {data.performance.metrics.map((item: any, idx: number) => (
                                    <div key={idx} className="flex items-start">
                                        <div className="bg-primary/10 text-primary p-3 rounded-xl mr-4 flex-shrink-0">
                                            <i className={`fas fa-${item.icon}`}></i>
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-lg mb-1">{item.title}</h3>
                                            <p className="text-gray-600">{item.desc}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="lg:w-1/2 flex justify-center">
                            <div className="bg-gray-50 rounded-2xl p-8 shadow-2xl w-full max-w-md relative border border-gray-100">
                                <div className="text-center mb-8">
                                    <h3 className="text-2xl font-bold mb-2">Performance Metrics</h3>
                                    <p className="text-gray-600">Average load times across our infrastructure</p>
                                </div>
                                <div className="space-y-6">
                                     {data.performance.graph.map((metric: any, idx: number) => (
                                        <div key={idx}>
                                            <div className="flex justify-between mb-2 text-sm">
                                                <span>{metric.label}</span>
                                                <span className="font-bold text-primary">{metric.value}</span>
                                            </div>
                                            <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                                                <div className="h-full bg-primary rounded-full" style={{ width: metric.width }}></div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="absolute -top-4 -right-4 bg-primary text-white p-4 rounded-2xl shadow-lg animate-bounce-slow">
                                    <div className="text-center">
                                        <div className="text-2xl font-bold">A+</div>
                                        <div className="text-xs">Performance</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Security Section (Slate/Blue Tint) */}
            <section className="py-20 bg-slate-50">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.security.title}</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto text-lg">{data.security.subtitle}</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                        {data.security.items.map((item: any, idx: number) => (
                            <div key={idx} className="bg-white rounded-2xl p-8 card-hover border border-gray-100 shadow-sm hover:shadow-md transition-all">
                                <div className="text-primary text-4xl mb-6 bg-primary/10 w-16 h-16 rounded-2xl flex items-center justify-center">
                                    <i className={`fas fa-${item.icon}`}></i>
                                </div>
                                <h3 className="text-xl font-bold mb-3">{item.title}</h3>
                                <p className="text-gray-600">{item.desc}</p>
                            </div>
                        ))}
                    </div>
                    {data.security.button && data.security.button.show && (
                        <div className="mt-12 text-center">
                            {data.security.button.url && (data.security.button.url.startsWith('http') || data.security.button.url.startsWith('#')) ? (
                                <a href={data.security.button.url} className="bg-primary hover:bg-primaryDark text-white px-8 py-3 rounded-xl transition-all duration-300 font-medium shadow-lg hover:shadow-xl inline-block">
                                    {data.security.button.text}
                                </a>
                            ) : (
                                <Link to={data.security.button.url || '#'} className="bg-primary hover:bg-primaryDark text-white px-8 py-3 rounded-xl transition-all duration-300 font-medium shadow-lg hover:shadow-xl inline-block">
                                    {data.security.button.text}
                                </Link>
                            )}
                        </div>
                    )}
                </div>
            </section>

            {/* Tabbed Features Section (Dark) */}
            <section className="py-20 bg-secondary text-white relative overflow-hidden">
                <div className="absolute top-0 right-0 w-full h-full opacity-10 pointer-events-none">
                     <i className="fas fa-server absolute top-10 right-10 text-9xl"></i>
                     <i className="fas fa-microchip absolute bottom-10 left-10 text-9xl"></i>
                </div>

                <div className="container mx-auto px-4 relative z-10">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.tabbedFeatures.title}</h2>
                        <p className="text-gray-300 max-w-2xl mx-auto text-lg">{data.tabbedFeatures.subtitle}</p>
                    </div>
                    
                    {/* Tabs Navigation */}
                    <div className="flex justify-center mb-12">
                        <div className="bg-white/10 backdrop-blur-sm rounded-2xl shadow-lg p-1 inline-flex border border-white/10">
                            <button 
                                className={`py-3 px-6 rounded-xl font-medium transition-all duration-300 flex items-center ${activeTab === 'features' ? 'bg-primary text-white shadow-md' : 'text-gray-300 hover:text-white hover:bg-white/5'}`}
                                onClick={() => setActiveTab('features')}
                            >
                                <i className="fas fa-sliders-h mr-2"></i> {data.tabbedFeatures.tab1Label}
                            </button>
                            <button 
                                className={`py-3 px-6 rounded-xl font-medium transition-all duration-300 flex items-center ${activeTab === 'technical' ? 'bg-primary text-white shadow-md' : 'text-gray-300 hover:text-white hover:bg-white/5'}`}
                                onClick={() => setActiveTab('technical')}
                            >
                                <i className="fas fa-cog mr-2"></i> {data.tabbedFeatures.tab2Label}
                            </button>
                        </div>
                    </div>

                    {/* Tab Content */}
                    <div className="min-h-[400px]">
                        {activeTab === 'features' && (
                             <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 animate-fade-in">
                                {data.tabbedFeatures.generalFeatures.map((item: any, idx: number) => (
                                    <div key={idx} className="bg-white/5 backdrop-blur-sm rounded-2xl p-8 border border-white/10 hover:bg-white/10 transition-all duration-300">
                                        <div className="text-primary text-3xl mb-6 bg-primary/20 w-14 h-14 rounded-2xl flex items-center justify-center">
                                            <i className={`fas fa-${item.icon}`}></i>
                                        </div>
                                        <h5 className="text-xl font-bold mb-3">{item.title}</h5>
                                        <p className="text-gray-400 text-sm leading-relaxed">{item.desc}</p>
                                    </div>
                                ))}
                            </div>
                        )}

                        {activeTab === 'technical' && (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 animate-fade-in">
                                {data.tabbedFeatures.technicalFeatures.map((group: any, idx: number) => (
                                    <div key={idx} className="bg-white/5 backdrop-blur-sm rounded-2xl p-6 border border-white/10 hover:bg-white/10 transition-all duration-300">
                                        <div className="flex items-center mb-4">
                                            <div className="text-primary mr-3 text-lg bg-primary/20 p-2 rounded-lg">
                                                <i className={`fas fa-${group.icon}`}></i>
                                            </div>
                                            <h5 className="text-lg font-bold">{group.title}</h5>
                                        </div>
                                        <ul className="space-y-2">
                                            {group.items.map((item: string, i: number) => (
                                                <li key={i} className="flex items-start text-sm text-gray-400">
                                                    <i className="fas fa-check text-primary mt-1 mr-2 text-xs"></i> {item}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </section>

            {/* REVIEWS CAROUSEL SECTION (NEW) */}
            {data.reviews && (
                <section className="py-24 bg-gray-50 overflow-hidden">
                    <div className="container mx-auto px-4">
                        <div className="text-center mb-16">
                            <span className="text-primary font-bold tracking-wider uppercase text-sm mb-2 block">Testimonials</span>
                            <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.reviews.title}</h2>
                            <p className="text-gray-600 max-w-2xl mx-auto text-lg">{data.reviews.subtitle}</p>
                        </div>

                        <div className="relative max-w-7xl mx-auto">
                            {/* Navigation Arrows */}
                            <button 
                                onClick={prevReview}
                                className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white shadow-lg flex items-center justify-center text-gray-600 hover:text-primary hover:scale-110 transition-all focus:outline-none -ml-4 lg:-ml-12"
                            >
                                <i className="fas fa-chevron-left"></i>
                            </button>
                            
                            <button 
                                onClick={nextReview}
                                className="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white shadow-lg flex items-center justify-center text-gray-600 hover:text-primary hover:scale-110 transition-all focus:outline-none -mr-4 lg:-mr-12"
                            >
                                <i className="fas fa-chevron-right"></i>
                            </button>

                            {/* Carousel Track */}
                            <div className="overflow-hidden px-4 py-8 -my-8">
                                <div 
                                    className="flex transition-transform duration-500 ease-in-out"
                                    style={{ transform: `translateX(-${currentReviewIndex * (100 / itemsPerPage)}%)` }}
                                >
                                    {data.reviews.items.map((review: any, idx: number) => (
                                        <div 
                                            key={idx} 
                                            className="w-full flex-shrink-0 px-4"
                                            style={{ width: `${100 / itemsPerPage}%` }}
                                        >
                                            <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100 h-full flex flex-col hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1">
                                                {/* Stars */}
                                                <div className="flex text-yellow-400 mb-6 text-sm">
                                                    {[...Array(5)].map((_, i) => (
                                                        <i key={i} className={`fas fa-star ${i < review.stars ? '' : 'text-gray-200'}`}></i>
                                                    ))}
                                                </div>
                                                
                                                {/* Text */}
                                                <p className="text-gray-600 leading-relaxed mb-8 flex-grow italic">"{review.text}"</p>
                                                
                                                {/* User Info */}
                                                <div className="flex items-center mt-auto pt-6 border-t border-gray-50">
                                                    <div className="w-12 h-12 rounded-full overflow-hidden mr-4 bg-gray-100">
                                                        <img src={review.avatar} alt={review.name} className="w-full h-full object-cover" loading="lazy" />
                                                    </div>
                                                    <div>
                                                        <h4 className="font-bold text-gray-900 text-sm">{review.name}</h4>
                                                        <p className="text-xs text-gray-500 font-medium">{review.role}</p>
                                                    </div>
                                                    <div className="ml-auto text-gray-300 text-2xl opacity-20">
                                                        <i className="fas fa-quote-right"></i>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Dots Indicator */}
                            <div className="flex justify-center mt-8 space-x-2">
                                {[...Array(data.reviews.items.length - itemsPerPage + 1)].map((_, idx) => (
                                    <button
                                        key={idx}
                                        onClick={() => setCurrentReviewIndex(idx)}
                                        className={`h-2 rounded-full transition-all duration-300 ${idx === currentReviewIndex ? 'w-8 bg-primary' : 'w-2 bg-gray-300 hover:bg-gray-400'}`}
                                    ></button>
                                ))}
                            </div>
                        </div>
                    </div>
                </section>
            )}

             {/* CTA Section */}
             <section className="py-20 bg-gradient-to-r from-primary to-primaryDark text-white relative overflow-hidden">
                <div className="container mx-auto px-4 text-center relative z-10">
                    <h2 className="text-3xl md:text-5xl font-bold mb-6">{data.cta.title}</h2>
                    <p className="text-xl text-white/90 mb-10 max-w-2xl mx-auto">{data.cta.subtitle}</p>
                    <div className="flex flex-col sm:flex-row justify-center gap-4">
                        {data.cta.primaryBtn.show && (
                            <Link 
                                to={data.cta.primaryBtn.url || '#'} 
                                className="bg-white text-primary hover:bg-gray-100 px-10 py-4 rounded-xl font-bold text-lg transition-all shadow-xl hover:shadow-2xl hover:-translate-y-1"
                            >
                                {data.cta.primaryBtn.text}
                            </Link>
                        )}
                         {data.cta.secondaryBtn.show && (
                            <Link 
                                to={data.cta.secondaryBtn.url || '#'} 
                                className="bg-primaryDark border border-white/20 hover:bg-white/10 text-white px-10 py-4 rounded-xl font-bold text-lg transition-all"
                            >
                                {data.cta.secondaryBtn.text}
                            </Link>
                        )}
                    </div>
                </div>
            </section>
        </div>
    );
};

export default Home;

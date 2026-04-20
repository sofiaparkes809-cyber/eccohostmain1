
import React, { useState, useEffect } from 'react';
import { useContent } from '../context/ContentContext';
import { useCurrency } from '../context/CurrencyContext';
import { Link } from 'react-router-dom';
import { Product } from '../types';

const ALL_CYCLES_VPS = [
    { key: 'monthly',       label: 'Monthly',  suffix: '/mo',  prop: 'monthly'      as const },
    { key: 'quarterly',     label: '3 Months', suffix: '/3mo', prop: 'quarterly'    as const },
    { key: 'semi-annually', label: '6 Months', suffix: '/6mo', prop: 'semiAnnually' as const },
    { key: 'annually',      label: '1 Year',   suffix: '/yr',  prop: 'annually'     as const },
    { key: 'biennially',    label: '2 Years',  suffix: '/2yr', prop: 'biannually'   as const },
    { key: 'triennially',   label: '3 Years',  suffix: '/3yr', prop: 'triannually'  as const },
] as const;

const VPSHosting: React.FC = () => {
    const [billingCycle, setBillingCycle] = useState('monthly');
    const [openFaq, setOpenFaq] = useState<number | null>(null);
    const { content } = useContent();
    const { convertPrice } = useCurrency();
    const data = content.vpsHosting;
    const [fbProducts, setFbProducts] = useState<Product[]>([]);

    useEffect(() => {
        let cancelled = false;
        fetch('/api/products/public?type=vps')
            .then(r => r.json())
            .then(data => {
                if (!cancelled) setFbProducts(data.success ? data.products : []);
            })
            .catch(() => { if (!cancelled) setFbProducts([]); });
        return () => { cancelled = true; };
    }, []);

    const plans = fbProducts.length > 0
        ? [...fbProducts]
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.createdAt - b.createdAt)
            .map(p => ({
                name: p.name,
                description: p.description,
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
            prices: {
                monthly: parseFloat(String(p.monthlyPrice || '0').replace(/[^0-9.]/g, '')) || 0,
                quarterly: 0, semiAnnually: 0,
                annually: parseFloat(String(p.yearlyPrice || '0').replace(/[^0-9.]/g, '')) || 0,
                biannually: 0, triannually: 0,
            },
        }));

    const availableCycles = ALL_CYCLES_VPS.filter(c => plans.some((p: any) => (p.prices?.[c.prop] ?? 0) > 0));
    const activeCycle = availableCycles.find(c => c.key === billingCycle) ?? availableCycles[0];
    const getPrice = (plan: any) => plan.prices?.[activeCycle?.prop ?? 'monthly'] ?? 0;

    const toggleFaq = (index: number) => {
        setOpenFaq(openFaq === index ? null : index);
    };

    // Helper for flags
    const getFlag = (code: string) => {
        const flags: {[key: string]: string} = {
            'us': '🇺🇸', 'gb': '🇬🇧', 'de': '🇩🇪', 'sg': '🇸🇬', 'au': '🇦🇺', 'jp': '🇯🇵'
        };
        return flags[code] || '🏳️';
    };

    // Brand Colors for OS
    const getBrandColor = (icon: string) => {
        const colors: {[key: string]: string} = {
            'ubuntu': 'hover:text-orange-500',
            'centos': 'hover:text-purple-500',
            'debian': 'hover:text-red-500',
            'fedora': 'hover:text-blue-500',
            'windows': 'hover:text-blue-400',
            'linux': 'hover:text-yellow-500'
        };
        return colors[icon] || 'hover:text-primary';
    };

    // Approximate percentages for map markers
    const locationCoords: {[key: string]: {top: string, left: string}} = {
        "New York": { top: '35%', left: '28%' },
        "London": { top: '26%', left: '46%' },
        "Frankfurt": { top: '28%', left: '49%' },
        "Singapore": { top: '55%', left: '78%' },
        "Sydney": { top: '80%', left: '88%' },
        "Tokyo": { top: '38%', left: '85%' },
    };

    return (
        <div>
            {/* Hero Section */}
            <section className="bg-gray-900 text-white pt-32 pb-24 relative overflow-hidden">
                <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1558494949-ef010cbdcc31?ixlib=rb-4.0.3&auto=format&fit=crop&w=2000&q=80')] bg-cover bg-center opacity-10"></div>
                <div className="absolute inset-0 bg-gradient-to-b from-gray-900 via-gray-900/90 to-gray-900"></div>
                
                {/* Animated Tech Lines */}
                <div className="absolute top-0 left-0 w-full h-full overflow-hidden opacity-30 pointer-events-none">
                     <div className="absolute top-[20%] left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-blue-500 to-transparent animate-slide-right"></div>
                     <div className="absolute top-[60%] right-0 w-full h-[1px] bg-gradient-to-l from-transparent via-primary to-transparent animate-slide-left"></div>
                </div>

                <div className="container mx-auto px-4 relative z-10 text-center">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-sm font-medium mb-6 animate-fade-in">
                        <i className="fas fa-bolt"></i> {data.hero.badge}
                    </div>
                    <h1 className="text-4xl md:text-6xl font-bold mb-6 tracking-tight max-w-4xl mx-auto animate-slide-up">
                        {data.hero.title}
                    </h1>
                    <p className="text-xl text-gray-400 max-w-2xl mx-auto mb-10 animate-slide-up" style={{animationDelay: '0.1s'}}>
                        {data.hero.subtitle}
                    </p>

                    {/* Billing Cycle Tabs */}
                    <div className="flex flex-wrap items-center justify-center gap-2 mb-12 animate-slide-up" style={{animationDelay: '0.2s'}}>
                        {availableCycles.map(c => (
                            <button key={c.key} onClick={() => setBillingCycle(c.key)}
                                className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${billingCycle === c.key ? 'bg-primary text-white shadow-md' : 'bg-gray-700 text-gray-300 hover:bg-gray-600 border border-gray-600'}`}>
                                {c.label}
                            </button>
                        ))}
                    </div>

                    {/* VPS Pricing Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 text-left animate-slide-up" style={{animationDelay: '0.3s'}} id="plans">
                        {plans.map((plan: any, idx: number) => (
                            <div key={idx} className={`bg-gray-800 rounded-2xl p-6 border transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl hover:shadow-primary/10 ${plan.isPopular ? 'border-primary ring-1 ring-primary relative' : 'border-gray-700'}`}>
                                {plan.isPopular && <div className="absolute -top-3 left-1/2 transform -translate-x-1/2 bg-primary text-white text-xs font-bold px-3 py-1 rounded-full">BEST VALUE</div>}
                                <h3 className="text-xl font-bold mb-2">{plan.name}</h3>
                                <div className="mb-6 flex flex-wrap items-baseline gap-x-1">
                                    <span className="text-2xl font-bold text-white break-words">{convertPrice(`$${getPrice(plan).toFixed(2)}`)}</span>
                                    <span className="text-sm text-gray-400 font-normal">{activeCycle?.suffix ?? '/mo'}</span>
                                </div>
                                
                                <div className="space-y-4 mb-8">
                                    {plan.features.map((feature: string, i: number) => {
                                         return (
                                            <div key={i} className="flex justify-between border-b border-gray-700 pb-2">
                                                <span className="font-bold text-gray-300">{feature}</span>
                                            </div>
                                         )
                                    })}
                                </div>
                                
                                <Link to={`/order?plan=${encodeURIComponent(plan.name)}&monthly=${plan.prices?.monthly ?? 0}&yearly=${plan.prices?.annually ?? 0}&biennial=${plan.prices?.biannually ?? 0}&triennial=${plan.prices?.triannually ?? 0}&type=vps&billing=${billingCycle}`} className={`block w-full py-3 rounded-xl font-bold transition-colors text-center ${plan.isPopular ? 'bg-primary hover:bg-primaryDark text-white' : 'bg-gray-700 hover:bg-gray-600 text-white'}`}>
                                    {plan.buttonText}
                                </Link>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Section 2: OS Selection (Enhanced) */}
            <section className="py-20 bg-white">
                <div className="container mx-auto px-4 text-center">
                    <h2 className="text-3xl font-bold mb-4 text-gray-900">{data.osSection?.title || "Operating Systems"}</h2>
                    <p className="text-gray-600 max-w-2xl mx-auto mb-12">{data.osSection?.subtitle || "Choose from a wide range of Linux distributions and Windows Server versions."}</p>
                    <div className="flex flex-wrap justify-center gap-8 md:gap-16">
                        {data.osSection?.items.map((os: any, idx: number) => (
                            <div key={idx} className="flex flex-col items-center group cursor-pointer">
                                <div className={`w-20 h-20 bg-gray-50 rounded-2xl flex items-center justify-center text-4xl text-gray-400 group-hover:bg-white transition-all duration-300 shadow-sm group-hover:shadow-lg border border-gray-100 ${getBrandColor(os.icon)}`}>
                                    <i className={`fab fa-${os.icon}`}></i>
                                </div>
                                <span className={`mt-4 font-bold text-gray-700 group-hover:text-gray-900 transition-colors`}>{os.name}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

             {/* Section 3: Global Data Centers (Enhanced with Map) */}
            <section className="py-24 bg-[#0B1120] relative overflow-hidden">
                {/* Dotted World Map Background */}
                <div className="absolute inset-0 opacity-20 pointer-events-none" style={{
                    backgroundImage: 'url("https://upload.wikimedia.org/wikipedia/commons/2/23/World_map_polka_dots.svg")', 
                    backgroundRepeat: 'no-repeat', 
                    backgroundPosition: 'center', 
                    backgroundSize: '80%',
                    filter: 'invert(1) brightness(2)' 
                }}></div>
                
                {/* Location Markers - Dynamically Positioned */}
                <div className="absolute inset-0 pointer-events-none hidden lg:block max-w-6xl mx-auto relative h-full">
                     {data.locations?.items.map((loc: any, idx: number) => {
                         const coords = locationCoords[loc.city];
                         if (!coords) return null;
                         return (
                            <div key={idx} className="absolute flex flex-col items-center" style={{top: coords.top, left: coords.left}}>
                                <div className="relative flex items-center justify-center w-6 h-6 group">
                                    <div className="absolute w-full h-full bg-primary rounded-full animate-ping opacity-75"></div>
                                    <div className="relative w-2 h-2 bg-primary rounded-full shadow-[0_0_10px_rgba(65,208,103,1)]"></div>
                                    {/* Tooltip */}
                                    <div className="absolute bottom-full mb-2 bg-white text-gray-900 text-xs font-bold px-2 py-1 rounded shadow-lg whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity transform translate-y-2 group-hover:translate-y-0">
                                        {loc.city}
                                    </div>
                                </div>
                            </div>
                         );
                     })}
                </div>

                <div className="container mx-auto px-4 relative z-10 pt-10">
                    <div className="text-center mb-16">
                        <span className="text-primary font-bold tracking-wider uppercase text-sm mb-2 block">Network Infrastructure</span>
                        <h2 className="text-3xl md:text-5xl font-bold text-white mb-6">Global Data Centers</h2>
                        <p className="text-xl text-gray-400 max-w-2xl mx-auto">Strategically located premium data centers ensuring low latency and high redundancy worldwide.</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 max-w-6xl mx-auto">
                        {data.locations?.items.map((loc: any, idx: number) => (
                            <div key={idx} className="group relative bg-gray-800/40 backdrop-blur-md border border-white/5 rounded-2xl p-6 hover:bg-gray-800/80 transition-all duration-300 hover:-translate-y-1 hover:border-primary/50 hover:shadow-2xl hover:shadow-primary/5">
                                <div className="flex items-center justify-between mb-4">
                                    <div className="text-3xl bg-white/5 p-2 rounded-lg border border-white/5">{getFlag(loc.flag)}</div>
                                    <div className="flex items-center space-x-2 bg-green-900/30 px-3 py-1 rounded-full border border-green-500/30">
                                        <div className="w-1.5 h-1.5 rounded-full bg-green-50 animate-pulse"></div>
                                        <span className="text-green-400 text-[10px] font-bold uppercase tracking-wider">Online</span>
                                    </div>
                                </div>
                                
                                <h3 className="text-xl font-bold text-white mb-1">{loc.city}</h3>
                                <p className="text-white text-sm mb-6 flex items-center">
                                    <i className="fas fa-map-marker-alt text-primary mr-2"></i> {loc.country}
                                </p>
                                
                                {/* Network Visualization */}
                                <div className="space-y-3">
                                    <div className="flex justify-between text-xs text-gray-400 mb-1">
                                        <span>Capacity</span>
                                        <span className="text-primary font-mono">{Math.floor(Math.random() * 20) + 10}Tbps</span>
                                    </div>
                                    <div className="w-full bg-gray-700/50 h-1 rounded-full overflow-hidden">
                                        <div className="bg-gradient-to-r from-primary to-blue-500 h-full rounded-full transition-all duration-1000 opacity-80" style={{width: `${Math.random() * 30 + 40}%`}}></div>
                                    </div>
                                    <div className="flex justify-between items-center text-xs text-gray-500 mt-2 pt-3 border-t border-white/5">
                                        <div className="flex items-center"><i className="fas fa-network-wired mr-2 text-gray-600"></i> Carrier Neutral</div>
                                        <span className="text-white font-mono opacity-60">~{(idx + 1) * 8 + 3}ms</span>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Section 4: Enterprise Features (Original Enhanced) */}
            <section className="py-20 bg-white">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.features.title}</h2>
                        <p className="text-gray-600">{data.features.subtitle}</p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                        {data.features.items.map((feat: any, idx: number) => (
                            <div key={idx} className="bg-gray-50 p-8 rounded-2xl shadow-sm border border-gray-100 hover:-translate-y-1 transition-all">
                                <div className="w-12 h-12 bg-white rounded-xl flex items-center justify-center text-primary text-xl mb-6 shadow-sm border border-gray-100">
                                    <i className={`fas fa-${feat.icon}`}></i>
                                </div>
                                <h3 className="text-xl font-bold mb-3">{feat.title}</h3>
                                <p className="text-gray-600">{feat.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Section 5: Management Levels (New) */}
            <section className="py-20 bg-gray-900 text-white">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl font-bold mb-4">{data.management?.title}</h2>
                        <p className="text-gray-400">{data.management?.subtitle}</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl mx-auto">
                        {data.management?.levels.map((level: any, idx: number) => (
                            <div key={idx} className={`rounded-2xl p-8 border ${idx === 1 ? 'bg-primary/10 border-primary' : 'bg-gray-800 border-gray-700'}`}>
                                <div className="flex justify-between items-end mb-6">
                                    <h3 className="text-2xl font-bold">{level.title}</h3>
                                    <span className="text-xl font-bold text-primary">{level.price === "Free" ? level.price : convertPrice(level.price)}</span>
                                </div>
                                <ul className="space-y-4">
                                    {level.features.map((feat: string, i: number) => (
                                        <li key={i} className="flex items-center text-gray-300">
                                            <i className={`fas fa-${idx === 1 ? 'check-circle' : 'check'} text-primary mr-3`}></i>
                                            {feat}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Section 6: Control Panels & Use Cases (New) */}
            <section className="py-20 bg-gray-50">
                <div className="container mx-auto px-4">
                    <div className="flex flex-col lg:flex-row gap-12">
                        <div className="lg:w-1/2">
                            <h3 className="text-2xl font-bold mb-6 flex items-center">
                                <i className="fas fa-sliders-h text-primary mr-3"></i> Supported Control Panels
                            </h3>
                            <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100">
                                <ul className="space-y-4">
                                    {data.technical?.detailedGroups?.[0].items.map((item: string, i: number) => (
                                        <li key={i} className="flex items-center text-gray-700 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors">
                                            <i className="fas fa-chevron-right text-primary mr-3 text-xs"></i> {item}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                        <div className="lg:w-1/2">
                            <h3 className="text-2xl font-bold mb-6 flex items-center">
                                <i className="fas fa-briefcase text-primary mr-3"></i> Perfect For
                            </h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                {data.technical?.detailedGroups?.[1].items.map((item: string, i: number) => (
                                    <div key={i} className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm flex items-center hover:shadow-md transition-all">
                                        <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-blue-500 mr-3">
                                            <i className="fas fa-check text-xs"></i>
                                        </div>
                                        <span className="font-medium text-gray-800">{item}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Section 7: FAQ (Gray) */}
            <section className="py-20 bg-white">
                <div className="container mx-auto px-4 max-w-4xl">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.faq.title}</h2>
                        <p className="text-gray-600">{data.faq.subtitle}</p>
                    </div>
                    
                    <div className="space-y-4">
                        {data.faq.items.map((faq: any, index: number) => (
                            <div key={index} className="border border-gray-200 rounded-xl overflow-hidden bg-gray-50">
                                <button 
                                    className="w-full px-6 py-5 text-left flex justify-between items-center bg-gray-50 hover:bg-gray-100 focus:outline-none"
                                    onClick={() => toggleFaq(index)}
                                >
                                    <span className="font-bold text-lg text-gray-800">{faq.q}</span>
                                    <i className={`fas fa-chevron-down transition-transform duration-300 text-gray-400 ${openFaq === index ? 'transform rotate-180 text-primary' : ''}`}></i>
                                </button>
                                <div 
                                    className={`px-6 overflow-hidden transition-all duration-300 ease-in-out ${openFaq === index ? 'max-h-48 py-5 opacity-100' : 'max-h-0 py-0 opacity-0'}`}
                                >
                                    <p className="text-gray-600 leading-relaxed">{faq.a}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

             {/* CTA */}
             <section className="py-20 bg-gradient-to-r from-blue-900 to-gray-900 text-white text-center">
                <div className="container mx-auto px-4">
                    <h2 className="text-3xl md:text-5xl font-bold mb-6">{data.cta.title}</h2>
                    <p className="text-xl text-gray-300 mb-10 max-w-2xl mx-auto">{data.cta.subtitle}</p>
                    <div className="flex flex-col sm:flex-row justify-center gap-4">
                        {data.cta.primaryBtn.show && (
                            data.cta.primaryBtn.url && (data.cta.primaryBtn.url.startsWith('http') || data.cta.primaryBtn.url.startsWith('#')) ? (
                                <a href={data.cta.primaryBtn.url} className="bg-primary hover:bg-primaryDark text-white px-10 py-4 rounded-xl font-bold text-lg transition-all shadow-xl hover:shadow-2xl hover:-translate-y-1">
                                    {data.cta.primaryBtn.text}
                                </a>
                            ) : (
                                <Link to={data.cta.primaryBtn.url || '#'} className="bg-primary hover:bg-primaryDark text-white px-10 py-4 rounded-xl font-bold text-lg transition-all shadow-xl hover:shadow-2xl hover:-translate-y-1">
                                    {data.cta.primaryBtn.text}
                                </Link>
                            )
                        )}
                    </div>
                </div>
            </section>
        </div>
    );
};

export default VPSHosting;

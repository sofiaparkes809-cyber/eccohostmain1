
import React, { useState, useEffect } from 'react';
import { useContent } from '../context/ContentContext';
import { useCurrency } from '../context/CurrencyContext';
import { Link } from 'react-router-dom';
import { Product } from '../types';

const ALL_CYCLES_WP = [
    { key: 'monthly',       label: 'Monthly',  suffix: '/mo',  prop: 'monthly'      as const },
    { key: 'quarterly',     label: '3 Months', suffix: '/3mo', prop: 'quarterly'    as const },
    { key: 'semi-annually', label: '6 Months', suffix: '/6mo', prop: 'semiAnnually' as const },
    { key: 'annually',      label: '1 Year',   suffix: '/yr',  prop: 'annually'     as const },
    { key: 'biennially',    label: '2 Years',  suffix: '/2yr', prop: 'biannually'   as const },
    { key: 'triennially',   label: '3 Years',  suffix: '/3yr', prop: 'triannually'  as const },
] as const;

const WordPressHosting: React.FC = () => {
    const [billingCycle, setBillingCycle] = useState('monthly');
    const { content } = useContent();
    const { convertPrice } = useCurrency();
    const data = content.wordpressHosting;
    const [adminPackages, setAdminPackages] = useState<any[]>([]);
    const [fbProducts, setFbProducts] = useState<Product[]>([]);

    useEffect(() => {
        fetch('/api/wp-hosting/client/packages')
            .then(r => r.json())
            .then(d => {
                if (d.success && d.packages?.length) {
                    const mapped = d.packages
                        .filter((p: any) => p.visible !== false)
                        .map((p: any) => ({
                            ...p,
                            prices: {
                                monthly: parseFloat(p.priceMonthly ?? p.monthlyPrice ?? 0) || 0,
                                quarterly: 0, semiAnnually: 0,
                                annually: parseFloat(p.priceYearly ?? p.yearlyPrice ?? 0) || 0,
                                biannually: 0, triannually: 0,
                            },
                            buttonText: 'Get Started',
                            packageId: p.id,
                        }));
                    setAdminPackages(mapped);
                }
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetch('/api/products/public?type=wordpress')
            .then(r => r.json())
            .then(data => {
                if (!cancelled) setFbProducts(data.success ? data.products : []);
            })
            .catch(() => { if (!cancelled) setFbProducts([]); });
        return () => { cancelled = true; };
    }, []);

    const fbPlans = fbProducts.length > 0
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

    const plans = adminPackages.length > 0 ? adminPackages : fbPlans;

    const availableCycles = ALL_CYCLES_WP.filter(c => plans.some((p: any) => (p.prices?.[c.prop] ?? 0) > 0));
    const activeCycle = availableCycles.find(c => c.key === billingCycle) ?? availableCycles[0];
    const getPrice = (plan: any) => plan.prices?.[activeCycle?.prop ?? 'monthly'] ?? 0;

    return (
        <div>
            {/* WP Hero */}
            <section className="wordpress-hero-bg py-24 relative overflow-hidden text-white">
                <div className="absolute inset-0 overflow-hidden">
                    <div className="absolute top-0 left-0 w-72 h-72 bg-primary/20 rounded-full blur-3xl animate-pulse"></div>
                    <div className="absolute top-1/2 right-0 w-96 h-96 bg-accent/20 rounded-full blur-3xl animate-pulse"></div>
                </div>
                <div className="absolute top-20 left-10 animate-bounce-slow text-white/20 text-4xl"><i className="fab fa-wordpress-simple"></i></div>
                <div className="absolute top-40 right-20 animate-bounce-slow text-white/20 text-3xl"><i className="fab fa-elementor"></i></div>
                <div className="absolute bottom-20 left-20 animate-bounce-slow text-white/20 text-4xl"><i className="fab fa-woocommerce"></i></div>
                
                <div className="container mx-auto px-4 relative z-10">
                    <div className="flex flex-col lg:flex-row items-center justify-between">
                        <div className="lg:w-1/2 mb-12 lg:mb-0">
                            <div className="inline-flex items-center bg-white/10 backdrop-blur-md px-6 py-3 rounded-full mb-6 border border-white/20">
                                <span className="w-3 h-3 bg-primary rounded-full mr-3 animate-pulse"></span>
                                <span className="font-medium">{data.hero.badge}</span>
                            </div>
                            <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold mb-6 leading-tight">
                                {data.hero.title}
                            </h1>
                            <p className="text-xl text-gray-300 mb-8 max-w-lg leading-relaxed">
                                {data.hero.subtitle}
                            </p>
                            <div className="grid grid-cols-2 gap-4 mb-8">
                                {data.hero.highlights.map((item: any, idx: number) => (
                                    <div key={idx} className="flex items-center text-white font-medium">
                                        <i className={`fas fa-${item.icon} text-primary mr-3 text-lg`}></i> {item.text}
                                    </div>
                                ))}
                            </div>
                            <div className="flex flex-col sm:flex-row gap-4 mb-8">
                                {data.hero.primaryBtn.show && (
                                    data.hero.primaryBtn.url && (data.hero.primaryBtn.url.startsWith('http') || data.hero.primaryBtn.url.startsWith('#')) ? (
                                        <a href={data.hero.primaryBtn.url} className="bg-primary hover:bg-primaryDark px-8 py-4 rounded-xl font-bold text-lg transition-all shadow-2xl hover:shadow-3xl transform hover:scale-105 flex items-center justify-center text-white">
                                            <i className="fab fa-wordpress mr-3 text-xl"></i> {data.hero.primaryBtn.text}
                                        </a>
                                    ) : (
                                        <Link to={data.hero.primaryBtn.url || '#'} className="bg-primary hover:bg-primaryDark px-8 py-4 rounded-xl font-bold text-lg transition-all shadow-2xl hover:shadow-3xl transform hover:scale-105 flex items-center justify-center text-white">
                                            <i className="fab fa-wordpress mr-3 text-xl"></i> {data.hero.primaryBtn.text}
                                        </Link>
                                    )
                                )}
                                {data.hero.secondaryBtn.show && (
                                    data.hero.secondaryBtn.url && (data.hero.secondaryBtn.url.startsWith('http') || data.hero.secondaryBtn.url.startsWith('#')) ? (
                                        <a href={data.hero.secondaryBtn.url} className="bg-white/10 hover:bg-white/20 backdrop-blur-md px-8 py-4 rounded-xl font-bold text-lg transition-all border border-white/20 transform hover:scale-105 flex items-center justify-center text-white">
                                            <i className="fas fa-play-circle mr-3 text-xl"></i> {data.hero.secondaryBtn.text}
                                        </a>
                                    ) : (
                                        <Link to={data.hero.secondaryBtn.url || '#'} className="bg-white/10 hover:bg-white/20 backdrop-blur-md px-8 py-4 rounded-xl font-bold text-lg transition-all border border-white/20 transform hover:scale-105 flex items-center justify-center text-white">
                                            <i className="fas fa-play-circle mr-3 text-xl"></i> {data.hero.secondaryBtn.text}
                                        </Link>
                                    )
                                )}
                            </div>
                             <div className="flex items-center justify-between">
                                <div className="flex items-center">
                                    <div className="flex -space-x-3 mr-4">
                                        <div className="w-10 h-10 bg-gradient-to-r from-primary to-primaryDark rounded-full border-2 border-secondary flex items-center justify-center"><i className="fas fa-check text-white text-sm"></i></div>
                                        <div className="w-10 h-10 bg-gradient-to-r from-accent to-blue-600 rounded-full border-2 border-secondary flex items-center justify-center"><i className="fas fa-star text-white text-sm"></i></div>
                                        <div className="w-10 h-10 bg-gradient-to-r from-primary to-accent rounded-full border-2 border-secondary flex items-center justify-center"><i className="fas fa-heart text-white text-sm"></i></div>
                                    </div>
                                    <div>
                                        <p className="text-gray-300 text-sm">Trusted by</p>
                                        <p className="text-white font-bold">10,000+ WordPress Sites</p>
                                    </div>
                                </div>
                                <div className="text-right">
                                    <div className="text-2xl font-bold text-primary">4.9/5</div>
                                    <div className="flex text-yellow-400 text-sm">
                                        <i className="fas fa-star"></i><i className="fas fa-star"></i><i className="fas fa-star"></i><i className="fas fa-star"></i><i className="fas fa-star-half-alt"></i>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Interactive Dashboard Graphic */}
                        <div className="lg:w-1/2 flex justify-center perspective-1000">
                            <div className="bg-white/10 backdrop-blur-lg border border-white/20 rounded-3xl p-8 w-full max-w-md shadow-2xl transform rotate-1 hover:rotate-0 transition-all duration-500">
                                <div className="flex justify-between items-center mb-8">
                                    <div className="flex items-center text-white font-bold text-xl"><i className="fab fa-wordpress text-primary text-2xl mr-3"></i> WP Dashboard</div>
                                    <div className="flex space-x-2">
                                        <div className="w-3 h-3 rounded-full bg-red-400"></div>
                                        <div className="w-3 h-3 rounded-full bg-yellow-400"></div>
                                        <div className="w-3 h-3 rounded-full bg-green-400"></div>
                                    </div>
                                </div>
                                <div className="space-y-6 mb-8">
                                    <div className="bg-white/5 p-4 rounded-2xl">
                                        <div className="flex justify-between items-center mb-3">
                                            <span className="text-gray-300 font-medium">Site Health</span> 
                                            <span className="text-primary font-bold text-lg">Excellent</span>
                                        </div>
                                        <div className="h-3 bg-white/10 rounded-full overflow-hidden"><div className="h-full w-[98%] bg-gradient-to-r from-primary to-primaryDark rounded-full"></div></div>
                                    </div>
                                    <div className="bg-white/5 p-4 rounded-2xl">
                                        <div className="flex justify-between items-center mb-3">
                                            <span className="text-gray-300 font-medium">Performance</span> 
                                            <span className="text-primary font-bold text-lg">A+</span>
                                        </div>
                                        <div className="h-3 bg-white/10 rounded-full overflow-hidden"><div className="h-full w-[96%] bg-gradient-to-r from-accent to-blue-600 rounded-full"></div></div>
                                    </div>
                                    <div className="bg-white/5 p-4 rounded-2xl">
                                        <div className="flex justify-between items-center mb-3">
                                            <span className="text-gray-300 font-medium">Security</span> 
                                            <span className="text-primary font-bold text-lg">Protected</span>
                                        </div>
                                        <div className="h-3 bg-white/10 rounded-full overflow-hidden"><div className="h-full w-[100%] bg-gradient-to-r from-primary to-green-500 rounded-full"></div></div>
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <button className="bg-primary/30 hover:bg-primary/50 text-white py-3 rounded-xl transition-all duration-300 text-sm font-medium flex items-center justify-center"><i className="fas fa-plus mr-2"></i> New Post</button>
                                    <button className="bg-white/10 hover:bg-white/20 text-white py-3 rounded-xl transition-all duration-300 text-sm font-medium flex items-center justify-center"><i className="fas fa-cog mr-2"></i> Settings</button>
                                </div>
                                 <div className="mt-6 pt-6 border-t border-white/10">
                                    <div className="grid grid-cols-3 gap-4 text-center">
                                        <div>
                                            <div className="text-2xl font-bold text-primary">120ms</div>
                                            <div className="text-xs text-gray-400">TTFB</div>
                                        </div>
                                        <div>
                                            <div className="text-2xl font-bold text-accent">0.8s</div>
                                            <div className="text-xs text-gray-400">Load Time</div>
                                        </div>
                                        <div>
                                            <div className="text-2xl font-bold text-primary">99.98%</div>
                                            <div className="text-xs text-gray-400">Uptime</div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                             <div className="absolute -top-6 -right-6 bg-gradient-to-r from-primary to-primaryDark text-white p-5 rounded-2xl shadow-2xl animate-float">
                                <div className="text-center">
                                    <i className="fab fa-wordpress text-2xl mb-1"></i>
                                    <div className="text-xs font-bold">Optimized</div>
                                </div>
                            </div>
                             <div className="absolute -bottom-6 -left-6 bg-gradient-to-r from-accent to-blue-600 text-white p-5 rounded-2xl shadow-2xl animate-float">
                                <div className="text-center">
                                    <i className="fas fa-bolt text-2xl mb-1"></i>
                                    <div className="text-xs font-bold">Fast</div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <div className="absolute bottom-8 left-1/2 transform -translate-x-1/2 animate-bounce">
                    <div className="w-6 h-10 border-2 border-white rounded-full flex justify-center">
                        <div className="w-1 h-3 bg-white rounded-full mt-2 animate-pulse"></div>
                    </div>
                </div>
            </section>

             {/* WordPress Features Section (Gray) */}
            <section className="py-20 bg-gray-50">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.features.title}</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto text-lg">{data.features.subtitle}</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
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

             {/* Pricing (White) */}
             <section className="py-20 bg-white" id="plans">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.pricing.title}</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto text-lg">{data.pricing.subtitle}</p>
                        <div className="flex flex-wrap items-center justify-center gap-2 mt-8">
                            {availableCycles.map(c => (
                                <button key={c.key} onClick={() => setBillingCycle(c.key)}
                                    className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${billingCycle === c.key ? 'bg-primary text-white shadow-md' : 'bg-white text-gray-600 hover:bg-gray-50 border border-gray-200'}`}>
                                    {c.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* 4-Column Plan Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 max-w-7xl mx-auto">
                        {plans.map((plan: any, idx: number) => (
                            <div key={idx} className={`relative rounded-2xl flex flex-col transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl ${plan.isPopular ? 'bg-white border-2 border-primary shadow-2xl ring-4 ring-primary/10' : 'bg-gray-50 border border-gray-200 shadow-md'}`}>
                                {(plan.isPopular || plan.badge) && (
                                    <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-primary text-white text-xs font-bold px-5 py-1.5 rounded-full shadow-lg whitespace-nowrap">
                                        {plan.badge || 'MOST POPULAR'}
                                    </div>
                                )}

                                {/* Header */}
                                <div className="p-6 border-b border-gray-100">
                                    <h3 className="text-xl font-bold text-gray-900 mb-1">{plan.name}</h3>
                                    <p className="text-gray-500 text-sm mb-4 leading-snug">{plan.description}</p>
                                    <div className="mb-5 flex flex-wrap items-baseline gap-x-1">
                                        <span className="text-3xl font-extrabold text-gray-900 break-words">{convertPrice(`$${getPrice(plan).toFixed(2)}`)}</span>
                                        <span className="text-gray-500 text-sm">{activeCycle?.suffix ?? '/mo'}</span>
                                    </div>
                                    <Link
                                        to={`/order?plan=${encodeURIComponent(plan.name)}&monthly=${plan.prices?.monthly ?? 0}&yearly=${plan.prices?.annually ?? 0}&biennial=${plan.prices?.biannually ?? 0}&triennial=${plan.prices?.triannually ?? 0}&type=wordpress&billing=${billingCycle}${plan.packageId ? `&productId=${encodeURIComponent(plan.packageId)}` : ''}`}
                                        className={`block w-full text-center py-3 rounded-xl font-bold text-sm transition-all duration-300 ${plan.isPopular ? 'bg-primary hover:bg-primaryDark text-white shadow-lg' : 'bg-gray-200 hover:bg-gray-300 text-gray-800'}`}
                                    >
                                        {plan.buttonText}
                                    </Link>
                                </div>

                                {/* Key Specs Bar */}
                                <div className="grid grid-cols-3 text-center divide-x divide-gray-100 border-b border-gray-100 bg-gray-50/60">
                                    <div className="py-3 px-1">
                                        <div className="text-lg font-bold text-primary">{plan.sites}</div>
                                        <div className="text-[10px] text-gray-500 uppercase tracking-wide">Sites</div>
                                    </div>
                                    <div className="py-3 px-1">
                                        <div className="text-lg font-bold text-primary">{plan.diskGB >= 1000 ? `${plan.diskGB/1000}TB` : `${plan.diskGB}GB`}</div>
                                        <div className="text-[10px] text-gray-500 uppercase tracking-wide">Storage</div>
                                    </div>
                                    <div className="py-3 px-1">
                                        <div className="text-lg font-bold text-primary">{plan.phpWorkers}</div>
                                        <div className="text-[10px] text-gray-500 uppercase tracking-wide">Workers</div>
                                    </div>
                                </div>

                                {/* Resource Specs */}
                                <div className="p-5 border-b border-gray-100 space-y-2">
                                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Resources</p>
                                    <div className="flex justify-between text-sm">
                                        <span className="text-gray-600">Databases</span>
                                        <span className="font-semibold text-gray-800">{plan.databases}</span>
                                    </div>
                                    <div className="flex justify-between text-sm">
                                        <span className="text-gray-600">Subdomains</span>
                                        <span className="font-semibold text-gray-800">Unlimited</span>
                                    </div>
                                    <div className="flex justify-between text-sm">
                                        <span className="text-gray-600">PHP Memory</span>
                                        <span className="font-semibold text-gray-800">{plan.phpMemoryMB} MB</span>
                                    </div>
                                    <div className="flex justify-between text-sm">
                                        <span className="text-gray-600">Max Exec Time</span>
                                        <span className="font-semibold text-gray-800">{plan.phpMaxExecSec}s</span>
                                    </div>
                                    <div className="flex justify-between text-sm">
                                        <span className="text-gray-600">Upload Limit</span>
                                        <span className="font-semibold text-gray-800">{plan.uploadSizeMB} MB</span>
                                    </div>
                                    <div className="flex justify-between text-sm">
                                        <span className="text-gray-600">Backups</span>
                                        <span className="font-semibold text-gray-800">{plan.backups}</span>
                                    </div>
                                </div>

                                {/* Features List */}
                                {Array.isArray(plan.features) && plan.features.length > 0 && (
                                    <div className="p-5 flex-1 space-y-2">
                                        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Included Features</p>
                                        {plan.features.map((feat: string, i: number) => (
                                            <div key={i} className="flex items-start gap-2 text-sm">
                                                <i className="fas fa-check-circle text-primary text-xs flex-shrink-0 mt-0.5" />
                                                <span className="text-gray-700">{feat}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>

                    {/* Feature Comparison Table */}
                    <div className="mt-20 max-w-7xl mx-auto overflow-x-auto">
                        <h3 className="text-2xl font-bold text-center mb-8 text-gray-900">Full Feature Comparison</h3>
                        <table className="w-full border-collapse">
                            <thead>
                                <tr className="border-b-2 border-gray-200">
                                    <th className="text-left py-4 px-4 text-gray-500 font-semibold text-sm w-48">Feature</th>
                                    {plans.map((plan: any, i: number) => (
                                        <th key={i} className={`py-4 px-4 text-center text-sm font-bold ${plan.isPopular ? 'text-primary' : 'text-gray-700'}`}>
                                            {plan.name}
                                            {plan.isPopular && <span className="ml-2 bg-primary/10 text-primary text-xs px-2 py-0.5 rounded-full">Popular</span>}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {[
                                    { label: 'WordPress Sites', key: 'sites' },
                                    { label: 'NVMe Storage', key: 'diskGB', format: (v: number) => v >= 1000 ? `${v/1000} TB` : `${v} GB` },
                                    { label: 'Bandwidth', val: 'Unlimited' },
                                    { label: 'MySQL Databases', key: 'databases' },
                                    { label: 'Subdomains', val: 'Unlimited' },
                                    { label: 'PHP Workers', key: 'phpWorkers' },
                                    { label: 'PHP Memory Limit', key: 'phpMemoryMB', format: (v: number) => `${v} MB` },
                                    { label: 'Max Execution Time', key: 'phpMaxExecSec', format: (v: number) => `${v} seconds` },
                                    { label: 'Max Upload Size', key: 'uploadSizeMB', format: (v: number) => `${v} MB` },
                                    { label: 'Automated Backups', key: 'backups' },
                                    { label: 'Free SSL Certificate', bool: true, boolKey: () => true },
                                    { label: 'WP-CLI Access', bool: true, boolKey: () => true },
                                    { label: 'Auto WP Updates', bool: true, boolKey: () => true },
                                    { label: 'Staging Environment', bool: true, boolKey: (p: any) => p.staging },
                                    { label: 'Free CDN', bool: true, boolKey: (p: any) => p.cdn },
                                    { label: 'Redis Object Cache', bool: true, boolKey: (p: any) => p.redis },
                                    { label: 'Priority Support', bool: true, boolKey: (p: any) => p.prioritySupport },
                                ].map((row, rowIdx) => (
                                    <tr key={rowIdx} className={rowIdx % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                                        <td className="py-3.5 px-4 text-sm font-medium text-gray-700">{row.label}</td>
                                        {plans.map((plan: any, i: number) => {
                                            if (row.bool) {
                                                const isTrue = (row.boolKey as any)(plan);
                                                return (
                                                    <td key={i} className="py-3.5 px-4 text-center">
                                                        {isTrue
                                                            ? <i className="fas fa-check text-primary text-sm" />
                                                            : <i className="fas fa-times text-gray-300 text-sm" />
                                                        }
                                                    </td>
                                                );
                                            }
                                            if (row.val) return <td key={i} className="py-3.5 px-4 text-center text-sm text-gray-700 font-medium">{row.val}</td>;
                                            const raw = plan[row.key as string];
                                            const display = row.format ? row.format(raw) : (raw ?? '—');
                                            return <td key={i} className={`py-3.5 px-4 text-center text-sm font-semibold ${plan.isPopular ? 'text-primary' : 'text-gray-800'}`}>{display}</td>;
                                        })}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>

            {/* Performance Section (Dark Mode) */}
            <section className="py-20 bg-gray-900 text-white relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-full opacity-20 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')]"></div>
                <div className="container mx-auto px-4 relative z-10">
                    <div className="flex flex-col lg:flex-row items-center justify-between">
                         <div className="lg:w-1/2 mb-12 lg:mb-0">
                             <div className="max-w-lg">
                                <span className="text-primary font-bold tracking-wider uppercase text-sm mb-2 block">Premium Speed</span>
                                <h2 className="text-3xl md:text-4xl font-bold mb-6">Optimized WordPress Performance</h2>
                                <p className="text-gray-400 mb-8 text-lg">Our WordPress hosting is engineered for maximum speed with cutting-edge technology stack.</p>
                                <div className="space-y-6">
                                    <div className="flex items-start">
                                        <div className="bg-primary/20 text-primary p-3 rounded-xl mr-4 flex-shrink-0"><i className="fas fa-tachometer-alt"></i></div>
                                        <div><h3 className="font-bold text-lg mb-1">LiteSpeed Web Server</h3><p className="text-gray-400">High-performance server technology with built-in caching for faster WordPress sites.</p></div>
                                    </div>
                                    <div className="flex items-start">
                                        <div className="bg-primary/20 text-primary p-3 rounded-xl mr-4 flex-shrink-0"><i className="fas fa-database"></i></div>
                                        <div><h3 className="font-bold text-lg mb-1">NVMe SSD Storage</h3><p className="text-gray-400">Up to 7x faster than traditional SSD drives for optimal database performance.</p></div>
                                    </div>
                                    <div className="flex items-start">
                                        <div className="bg-primary/20 text-primary p-3 rounded-xl mr-4 flex-shrink-0"><i className="fas fa-globe"></i></div>
                                        <div><h3 className="font-bold text-lg mb-1">Global CDN</h3><p className="text-gray-400">Content delivered from the nearest server for lightning-fast load times worldwide.</p></div>
                                    </div>
                                </div>
                             </div>
                         </div>
                         <div className="lg:w-1/2 flex justify-center">
                             <div className="relative w-full max-w-md">
                                <div className="bg-white/10 backdrop-blur-md rounded-2xl p-8 shadow-2xl w-full text-white border border-white/10">
                                    <div className="text-center mb-8">
                                        <h3 className="text-2xl font-bold mb-2">Performance Comparison</h3>
                                        <p className="text-white/80">Our WordPress vs Standard Hosting</p>
                                    </div>
                                    <div className="space-y-6">
                                        <div>
                                            <div className="flex justify-between mb-2"><span>Page Load Time</span> <span className="font-bold text-primary">0.8s</span></div>
                                            <div className="h-2 bg-white/10 rounded-full overflow-hidden"><div className="h-full bg-primary rounded-full w-[85%]"></div></div>
                                            <div className="text-xs text-white/50 mt-1">Standard hosting: 2.3s</div>
                                        </div>
                                        <div>
                                            <div className="flex justify-between mb-2"><span>TTFB</span> <span className="font-bold text-primary">120ms</span></div>
                                            <div className="h-2 bg-white/10 rounded-full overflow-hidden"><div className="h-full bg-primary rounded-full w-[90%]"></div></div>
                                            <div className="text-xs text-white/50 mt-1">Standard hosting: 450ms</div>
                                        </div>
                                        <div>
                                            <div className="flex justify-between mb-2"><span>Uptime</span> <span className="font-bold text-primary">99.98%</span></div>
                                            <div className="h-2 bg-white/10 rounded-full overflow-hidden"><div className="h-full bg-primary rounded-full w-[99%]"></div></div>
                                            <div className="text-xs text-white/50 mt-1">Industry average: 99.9%</div>
                                        </div>
                                    </div>
                                </div>
                                <div className="absolute -top-4 -right-4 bg-primary text-white p-4 rounded-2xl shadow-lg animate-float">
                                    <div className="text-center">
                                        <div className="text-2xl font-bold">4x</div>
                                        <div className="text-xs">Faster</div>
                                    </div>
                                </div>
                             </div>
                         </div>
                    </div>
                </div>
            </section>

            {/* Security Section (White) */}
            <section className="py-20 bg-white">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">WordPress-Specific Security</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto text-lg">Protect your WordPress site with our multi-layered security approach</p>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                        {/* Security Feature 1 */}
                        <div className="bg-gray-50 rounded-2xl p-8 card-hover border border-gray-100">
                            <div className="text-primary text-4xl mb-6 bg-primary/10 w-16 h-16 rounded-2xl flex items-center justify-center">
                                <i className="fas fa-shield-alt"></i>
                            </div>
                            <h3 className="text-xl font-bold mb-3">WordPress Firewall</h3>
                            <p className="text-gray-600">Advanced web application firewall specifically configured for WordPress to block malicious traffic.</p>
                        </div>
                        
                        {/* Security Feature 2 */}
                        <div className="bg-gray-50 rounded-2xl p-8 card-hover border border-gray-100">
                            <div className="text-primary text-4xl mb-6 bg-primary/10 w-16 h-16 rounded-2xl flex items-center justify-center">
                                <i className="fas fa-bug"></i>
                            </div>
                            <h3 className="text-xl font-bold mb-3">Malware Scanning</h3>
                            <p className="text-gray-600">Automated daily malware scans with immediate alerts and one-click removal for infected files.</p>
                        </div>
                        
                        {/* Security Feature 3 */}
                        <div className="bg-gray-50 rounded-2xl p-8 card-hover border border-gray-100">
                            <div className="text-primary text-4xl mb-6 bg-primary/10 w-16 h-16 rounded-2xl flex items-center justify-center">
                                <i className="fas fa-lock"></i>
                            </div>
                            <h3 className="text-xl font-bold mb-3">Brute Force Protection</h3>
                            <p className="text-gray-600">Advanced protection against brute force attacks on your WordPress login page.</p>
                        </div>
                    </div>
                    
                    <div className="mt-12 text-center">
                        <button className="bg-primary hover:bg-primaryDark text-white px-8 py-3 rounded-xl transition-all duration-300 font-medium shadow-lg hover:shadow-xl">
                            Explore Security Features
                        </button>
                    </div>
                </div>
            </section>

            {/* WordPress Migration Section (Blue Tint) */}
            <section className="py-20 bg-blue-50">
                <div className="container mx-auto px-4">
                    <div className="flex flex-col lg:flex-row items-center justify-between">
                        <div className="lg:w-1/2 mb-12 lg:mb-0 order-2 lg:order-1">
                            <div className="max-w-lg ml-auto">
                                <h2 className="text-3xl md:text-4xl font-bold mb-6">Free WordPress Migration</h2>
                                <p className="text-gray-600 mb-8 text-lg">We'll move your existing WordPress site to our platform for free. No downtime, no hassle.</p>
                                
                                <div className="space-y-6">
                                    <div className="flex items-start">
                                        <div className="bg-white text-primary p-3 rounded-xl mr-4 flex-shrink-0 shadow-sm">
                                            <i className="fas fa-sync"></i>
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-lg mb-1">Zero Downtime</h3>
                                            <p className="text-gray-600">Your site remains live during the migration process with no interruption to visitors.</p>
                                        </div>
                                    </div>
                                    
                                    <div className="flex items-start">
                                        <div className="bg-white text-primary p-3 rounded-xl mr-4 flex-shrink-0 shadow-sm">
                                            <i className="fas fa-cogs"></i>
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-lg mb-1">Expert Migration</h3>
                                            <p className="text-gray-600">Our WordPress experts handle the entire migration process from start to finish.</p>
                                        </div>
                                    </div>
                                    
                                    <div className="flex items-start">
                                        <div className="bg-white text-primary p-3 rounded-xl mr-4 flex-shrink-0 shadow-sm">
                                            <i className="fas fa-check-circle"></i>
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-lg mb-1">Post-Migration Testing</h3>
                                            <p className="text-gray-600">We thoroughly test your site after migration to ensure everything works perfectly.</p>
                                        </div>
                                    </div>
                                </div>
                                
                                <div className="mt-8">
                                    {data.migration?.button?.url && (data.migration.button.url.startsWith('http') || data.migration.button.url.startsWith('#')) ? (
                                        <a href={data.migration.button.url} className="bg-primary hover:bg-primaryDark text-white px-8 py-3 rounded-xl transition-all duration-300 font-medium shadow-lg hover:shadow-xl inline-block text-center">
                                            Request Free Migration
                                        </a>
                                    ) : (
                                        <Link to={data.migration?.button?.url || '/contact'} className="bg-primary hover:bg-primaryDark text-white px-8 py-3 rounded-xl transition-all duration-300 font-medium shadow-lg hover:shadow-xl inline-block text-center">
                                            Request Free Migration
                                        </Link>
                                    )}
                                </div>
                            </div>
                        </div>
                        
                        <div className="lg:w-1/2 flex justify-center order-1 lg:order-2">
                            <div className="relative">
                                <div className="bg-white rounded-2xl p-8 shadow-xl w-full max-w-md border border-gray-100">
                                    <div className="text-center mb-8">
                                        <h3 className="text-2xl font-bold mb-2">Migration Process</h3>
                                        <p className="text-gray-500">We make it simple and stress-free</p>
                                    </div>
                                    
                                    <div className="space-y-6">
                                        <div className="flex items-center">
                                            <div className="bg-blue-100 text-blue-600 w-8 h-8 rounded-full flex items-center justify-center mr-4 font-bold">1</div>
                                            <div>
                                                <h4 className="font-bold text-gray-800">Submit Request</h4>
                                                <p className="text-gray-500 text-sm">Provide your current hosting details</p>
                                            </div>
                                        </div>
                                        
                                        <div className="flex items-center">
                                            <div className="bg-blue-100 text-blue-600 w-8 h-8 rounded-full flex items-center justify-center mr-4 font-bold">2</div>
                                            <div>
                                                <h4 className="font-bold text-gray-800">We Migrate</h4>
                                                <p className="text-gray-500 text-sm">Our experts handle the entire process</p>
                                            </div>
                                        </div>
                                        
                                        <div className="flex items-center">
                                            <div className="bg-blue-100 text-blue-600 w-8 h-8 rounded-full flex items-center justify-center mr-4 font-bold">3</div>
                                            <div>
                                                <h4 className="font-bold text-gray-800">Testing & Review</h4>
                                                <p className="text-gray-500 text-sm">We test everything before going live</p>
                                            </div>
                                        </div>
                                        
                                        <div className="flex items-center">
                                            <div className="bg-blue-100 text-blue-600 w-8 h-8 rounded-full flex items-center justify-center mr-4 font-bold">4</div>
                                            <div>
                                                <h4 className="font-bold text-gray-800">Go Live</h4>
                                                <p className="text-gray-500 text-sm">Your site is live on our fast servers</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                
                                {/* Floating elements */}
                                <div className="absolute -bottom-4 -left-4 bg-primary text-white p-4 rounded-2xl shadow-lg animate-float">
                                    <div className="text-center">
                                        <i className="fas fa-truck-loading text-xl"></i>
                                        <div className="text-xs mt-1">Free</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

             {/* CTA Section */}
            <section className="py-20 bg-gradient-to-br from-secondary to-gray-900 text-white relative overflow-hidden">
                 {/* Floating Shapes */}
                <div className="floating-shape shape-1"></div>
                <div className="floating-shape shape-2"></div>
                <div className="floating-shape shape-3"></div>
                
                <div className="container mx-auto px-4 text-center relative z-10">
                    <h2 className="text-3xl md:text-4xl font-bold mb-6">{data.cta.title}</h2>
                    <p className="text-xl mb-10 max-w-2xl mx-auto">{data.cta.subtitle}</p>
                    <div className="flex flex-col md:flex-row justify-center gap-5">
                        {data.cta.primaryBtn.show && (
                            data.cta.primaryBtn.url && (data.cta.primaryBtn.url.startsWith('http') || data.cta.primaryBtn.url.startsWith('#')) ? (
                                <a href={data.cta.primaryBtn.url} className="bg-primary hover:bg-primaryDark text-white px-8 py-4 rounded-xl font-bold text-lg transition-all duration-300 shadow-lg hover:shadow-xl inline-block text-center">
                                    {data.cta.primaryBtn.text}
                                </a>
                            ) : (
                                <Link to={data.cta.primaryBtn.url || '#'} className="bg-primary hover:bg-primaryDark text-white px-8 py-4 rounded-xl font-bold text-lg transition-all duration-300 shadow-lg hover:shadow-xl inline-block text-center">
                                    {data.cta.primaryBtn.text}
                                </Link>
                            )
                        )}
                        <Link to={data.cta.secondaryBtn?.url || '/contact'} className="bg-transparent border-2 border-white hover:bg-white hover:text-secondary px-8 py-4 rounded-xl font-bold text-lg transition-all duration-300 inline-block text-center">
                            Free Migration
                        </Link>
                    </div>
                    <p className="mt-8 text-white/80">30-day money-back guarantee. Free domain included with annual plans.</p>
                </div>
                
                <div className="absolute top-1/4 left-10 w-6 h-6 bg-primary/30 rounded-full animate-pulse-slow"></div>
                <div className="absolute top-1/3 right-20 w-10 h-10 bg-accent/20 rounded-full animate-pulse-slow"></div>
            </section>
        </div>
    );
};

export default WordPressHosting;


import React, { useState, useEffect } from 'react';
import { useContent } from '../context/ContentContext';
import { useCurrency } from '../context/CurrencyContext';
import { Link } from 'react-router-dom';
import { Product } from '../types';

const ALL_CYCLES_RESELLER = [
    { key: 'monthly',       label: 'Monthly',  suffix: '/mo',  prop: 'monthly'      as const },
    { key: 'quarterly',     label: '3 Months', suffix: '/3mo', prop: 'quarterly'    as const },
    { key: 'semi-annually', label: '6 Months', suffix: '/6mo', prop: 'semiAnnually' as const },
    { key: 'annually',      label: '1 Year',   suffix: '/yr',  prop: 'annually'     as const },
    { key: 'biennially',    label: '2 Years',  suffix: '/2yr', prop: 'biannually'   as const },
    { key: 'triennially',   label: '3 Years',  suffix: '/3yr', prop: 'triannually'  as const },
] as const;

const ResellerHosting: React.FC = () => {
    const [billingCycle, setBillingCycle] = useState('monthly');
    const [openFaq, setOpenFaq] = useState<number | null>(null);
    const { content } = useContent();
    const { convertPrice } = useCurrency();
    const data = content.resellerHosting;
    const [fbProducts, setFbProducts] = useState<Product[]>([]);

    useEffect(() => {
        let cancelled = false;
        fetch('/api/products/public?type=reseller')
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

    const availableCycles = ALL_CYCLES_RESELLER.filter(c => plans.some((p: any) => (p.prices?.[c.prop] ?? 0) > 0));
    const activeCycle = availableCycles.find(c => c.key === billingCycle) ?? availableCycles[0];
    const getPrice = (plan: any) => plan.prices?.[activeCycle?.prop ?? 'monthly'] ?? 0;

    const toggleFaq = (index: number) => {
        setOpenFaq(openFaq === index ? null : index);
    };

    return (
        <div>
            {/* 1. Hero Section */}
            <section className="bg-secondary text-white pt-32 pb-24 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-1/2 h-full bg-gradient-to-l from-gray-800 to-transparent opacity-50"></div>
                <div className="container mx-auto px-4 relative z-10">
                    <div className="max-w-3xl">
                        <div className="inline-block bg-primary/20 border border-primary/30 px-4 py-1 rounded-full text-sm font-semibold mb-6 text-primary">
                            {data.hero.badge}
                        </div>
                        <h1 className="text-4xl md:text-6xl font-bold mb-6 leading-tight">
                            {data.hero.title}
                        </h1>
                        <p className="text-xl text-gray-300 mb-10 leading-relaxed max-w-2xl">
                            {data.hero.subtitle}
                        </p>
                        
                        <div className="flex flex-col sm:flex-row gap-4 mb-12">
                            {data.hero.primaryBtn.show && (
                                data.hero.primaryBtn.url && (data.hero.primaryBtn.url.startsWith('http') || data.hero.primaryBtn.url.startsWith('#')) ? (
                                    <a href={data.hero.primaryBtn.url} className="bg-primary hover:bg-primaryDark text-white px-8 py-4 rounded-xl font-bold transition-all shadow-lg hover:shadow-xl hover:-translate-y-1 text-center">
                                        {data.hero.primaryBtn.text}
                                    </a>
                                ) : (
                                    <Link to={data.hero.primaryBtn.url || '#'} className="bg-primary hover:bg-primaryDark text-white px-8 py-4 rounded-xl font-bold transition-all shadow-lg hover:shadow-xl hover:-translate-y-1 text-center">
                                        {data.hero.primaryBtn.text}
                                    </Link>
                                )
                            )}
                            {data.hero.secondaryBtn.show && (
                                data.hero.secondaryBtn.url && (data.hero.secondaryBtn.url.startsWith('http') || data.hero.secondaryBtn.url.startsWith('#')) ? (
                                    <a href={data.hero.secondaryBtn.url} className="border border-white/20 hover:bg-white/10 text-white px-8 py-4 rounded-xl font-bold transition-all text-center">
                                        {data.hero.secondaryBtn.text}
                                    </a>
                                ) : (
                                    <Link to={data.hero.secondaryBtn.url || '#'} className="border border-white/20 hover:bg-white/10 text-white px-8 py-4 rounded-xl font-bold transition-all text-center">
                                        {data.hero.secondaryBtn.text}
                                    </Link>
                                )
                            )}
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                            <div className="flex items-center space-x-2">
                                <i className="fas fa-check-circle text-primary"></i>
                                <span className="font-medium">100% White Label</span>
                            </div>
                            <div className="flex items-center space-x-2">
                                <i className="fas fa-check-circle text-primary"></i>
                                <span className="font-medium">Free WHMCS</span>
                            </div>
                            <div className="flex items-center space-x-2">
                                <i className="fas fa-check-circle text-primary"></i>
                                <span className="font-medium">Free SSL</span>
                            </div>
                            <div className="flex items-center space-x-2">
                                <i className="fas fa-check-circle text-primary"></i>
                                <span className="font-medium">NVMe Storage</span>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* 2. Pricing Plans */}
            <section className="py-20 bg-gray-50" id="plans">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-12">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.pricing.title}</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto">{data.pricing.subtitle}</p>
                        
                        <div className="flex flex-wrap items-center justify-center gap-2 mt-8">
                            {availableCycles.map(c => (
                                <button key={c.key} onClick={() => setBillingCycle(c.key)}
                                    className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${billingCycle === c.key ? 'bg-primary text-white shadow-md' : 'bg-white text-gray-600 hover:bg-gray-50 border border-gray-200'}`}>
                                    {c.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-6xl mx-auto">
                        {plans.map((plan: any, idx: number) => (
                            <div key={idx} className={`bg-white rounded-2xl p-8 shadow-lg border transition-all duration-300 hover:-translate-y-2 ${plan.isPopular ? 'border-primary ring-4 ring-primary/5' : 'border-gray-100'}`}>
                                {plan.isPopular && <span className="bg-primary text-white px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide mb-4 inline-block">Best Value</span>}
                                <h3 className="text-2xl font-bold mb-2">{plan.name}</h3>
                                <p className="text-gray-500 mb-6">{plan.description}</p>
                                <div className="mb-6 flex flex-wrap items-baseline gap-x-1">
                                    <span className="text-3xl font-bold text-gray-900 break-words">{convertPrice(`$${getPrice(plan).toFixed(2)}`)}</span>
                                    <span className="text-lg text-gray-400 font-normal">{activeCycle?.suffix ?? '/mo'}</span>
                                </div>
                                
                                <Link to={`/order?plan=${encodeURIComponent(plan.name)}&monthly=${plan.prices?.monthly ?? 0}&yearly=${plan.prices?.annually ?? 0}&biennial=${plan.prices?.biannually ?? 0}&triennial=${plan.prices?.triannually ?? 0}&type=reseller&billing=${billingCycle}`} className={`block w-full py-3 rounded-xl font-bold mb-8 transition-colors text-center ${plan.isPopular ? 'bg-primary text-white hover:bg-primaryDark' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}>
                                    {plan.buttonText}
                                </Link>

                                <ul className="space-y-3">
                                    {plan.features.map((feat: string, i: number) => (
                                        <li key={i} className="flex items-start text-sm text-gray-600">
                                            <i className="fas fa-check text-primary mt-1 mr-3"></i> {feat}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

             {/* 3. The Power of WHM & cPanel (New Section) */}
             <section className="py-20 bg-white border-b border-gray-100">
                <div className="container mx-auto px-4">
                    <div className="flex flex-col md:flex-row items-center gap-16">
                        <div className="md:w-1/2">
                            <div className="bg-gray-900 rounded-xl p-6 shadow-2xl rotate-3 hover:rotate-0 transition-transform duration-500">
                                <div className="flex items-center justify-between mb-4 border-b border-gray-700 pb-2">
                                    <span className="text-white font-bold">WHM (Your View)</span>
                                    <div className="flex space-x-1"><div className="w-2 h-2 rounded-full bg-red-500"></div><div className="w-2 h-2 rounded-full bg-yellow-500"></div><div className="w-2 h-2 rounded-full bg-green-500"></div></div>
                                </div>
                                <div className="space-y-2">
                                    <div className="h-2 bg-gray-700 rounded w-3/4"></div>
                                    <div className="h-2 bg-gray-700 rounded w-1/2"></div>
                                    <div className="grid grid-cols-2 gap-2 mt-4">
                                        <div className="bg-gray-800 h-20 rounded"></div>
                                        <div className="bg-gray-800 h-20 rounded"></div>
                                        <div className="bg-gray-800 h-20 rounded"></div>
                                        <div className="bg-gray-800 h-20 rounded"></div>
                                    </div>
                                </div>
                            </div>
                            <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-xl -mt-20 ml-12 relative z-10 -rotate-3 hover:rotate-0 transition-transform duration-500">
                                <div className="flex items-center justify-between mb-4 border-b border-gray-100 pb-2">
                                    <span className="text-gray-800 font-bold">cPanel (Client View)</span>
                                </div>
                                <div className="grid grid-cols-4 gap-3">
                                    {[1,2,3,4,5,6,7,8].map(i => <div key={i} className="bg-gray-50 h-12 rounded flex items-center justify-center"><i className="fas fa-cube text-gray-300"></i></div>)}
                                </div>
                            </div>
                        </div>
                        <div className="md:w-1/2">
                            <h2 className="text-3xl font-bold mb-6">Complete Control with WHM & cPanel</h2>
                            <p className="text-gray-600 mb-6 text-lg leading-relaxed">
                                As a reseller, you get access to <strong>Web Host Manager (WHM)</strong>, allowing you to create and manage individual cPanel accounts for your clients.
                            </p>
                            <ul className="space-y-4 mb-8">
                                <li className="flex items-start">
                                    <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary mr-4 flex-shrink-0"><i className="fas fa-users-cog"></i></div>
                                    <div>
                                        <h4 className="font-bold">Create Packages</h4>
                                        <p className="text-sm text-gray-500">Define your own hosting plans with specific disk space and bandwidth limits.</p>
                                    </div>
                                </li>
                                <li className="flex items-start">
                                    <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary mr-4 flex-shrink-0"><i className="fas fa-sliders-h"></i></div>
                                    <div>
                                        <h4 className="font-bold">Resource Control</h4>
                                        <p className="text-sm text-gray-500">Monitor usage and suspend accounts that violate your terms.</p>
                                    </div>
                                </li>
                                <li className="flex items-start">
                                    <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary mr-4 flex-shrink-0"><i className="fas fa-paint-brush"></i></div>
                                    <div>
                                        <h4 className="font-bold">Custom Branding</h4>
                                        <p className="text-sm text-gray-500">Brand the cPanel interface with your own logo and company name.</p>
                                    </div>
                                </li>
                            </ul>
                        </div>
                    </div>
                </div>
            </section>

            {/* 4. Reseller Features Grid */}
            <section className="py-20 bg-gray-50">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl font-bold mb-4">{data.features.title}</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto">{data.features.subtitle}</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                        {data.features.items.map((item: any, idx: number) => (
                            <div key={idx} className="bg-white p-8 rounded-xl shadow-sm hover:shadow-lg transition-all border border-gray-100">
                                <div className="w-14 h-14 bg-gray-50 text-primary rounded-xl flex items-center justify-center text-2xl mb-6">
                                    <i className={`fas fa-${item.icon}`}></i>
                                </div>
                                <h3 className="font-bold text-xl mb-3">{item.title}</h3>
                                <p className="text-gray-600 leading-relaxed">{item.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

             {/* 5. Technical Specifications (Redesigned) */}
             <section className="py-24 bg-gray-900 text-white relative overflow-hidden">
                {/* Background Gradients */}
                <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none">
                     <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-primary/20 rounded-full blur-[100px] animate-pulse-slow"></div>
                     <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-blue-600/20 rounded-full blur-[100px] animate-pulse-slow" style={{animationDelay: '1s'}}></div>
                </div>

                <div className="container mx-auto px-4 relative z-10">
                    <div className="text-center mb-20">
                        <span className="text-primary font-bold tracking-wider uppercase text-sm mb-3 block">Infrastructure</span>
                        <h2 className="text-3xl md:text-5xl font-bold mb-6">{data.technical?.title}</h2>
                        <p className="text-xl text-gray-400 max-w-2xl mx-auto leading-relaxed">{data.technical?.subtitle}</p>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-6xl mx-auto">
                        {data.technical?.detailedGroups?.map((group: any, idx: number) => (
                            <div key={idx} className="group relative bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-8 hover:bg-white/10 transition-all duration-500 hover:-translate-y-2 hover:shadow-2xl hover:shadow-primary/10">
                                {/* Giant Faded Icon */}
                                <div className="absolute -top-6 -right-6 text-9xl text-white opacity-[0.03] group-hover:opacity-[0.07] transition-opacity rotate-12 group-hover:rotate-0 duration-500 pointer-events-none">
                                    <i className={`fas fa-${group.icon}`}></i>
                                </div>
                                
                                <div className="flex items-center mb-8 relative">
                                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary to-green-600 flex items-center justify-center text-white text-2xl shadow-lg shadow-primary/20 mr-5 group-hover:scale-110 group-hover:rotate-3 transition-all duration-300">
                                        <i className={`fas fa-${group.icon}`}></i>
                                    </div>
                                    <div>
                                        <h3 className="text-2xl font-bold mb-1 group-hover:text-primary transition-colors">{group.title}</h3>
                                        <div className="h-1 w-12 bg-primary/30 rounded-full group-hover:w-full transition-all duration-500"></div>
                                    </div>
                                </div>
                                
                                <div className="grid grid-cols-1 gap-4">
                                    {group.items.map((spec: string, i: number) => (
                                        <div key={i} className="flex items-start p-3 rounded-xl hover:bg-white/5 transition-colors border border-transparent hover:border-white/5">
                                            <div className="mt-1 mr-4 min-w-[20px] text-primary">
                                                <i className="fas fa-check-circle"></i>
                                            </div>
                                            <span className="text-gray-300 font-medium group-hover:text-white transition-colors">{spec}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* 6. WHMCS Automation */}
            <section className="py-20 bg-secondary text-white relative overflow-hidden">
                <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-20"></div>
                <div className="container mx-auto px-4 relative z-10 text-center">
                    <div className="inline-block p-4 rounded-full bg-white/10 mb-6 backdrop-blur-sm">
                        <span className="font-bold tracking-wider uppercase text-sm">Automated Billing</span>
                    </div>
                    <h2 className="text-3xl md:text-5xl font-bold mb-6">Free WHMCS License Included</h2>
                    <p className="text-xl text-gray-300 mb-10 max-w-2xl mx-auto">WHMCS is the industry standard for web hosting billing and automation. It handles signups, provisioning, billing, and support.</p>
                    
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-4xl mx-auto text-left mt-12">
                        <div className="bg-white/5 p-6 rounded-xl border border-white/10">
                            <h4 className="font-bold text-xl mb-2 flex items-center"><i className="fas fa-file-invoice-dollar mr-3 text-primary"></i> Automated Billing</h4>
                            <p className="text-gray-400 text-sm">Send recurring invoices and collect payments automatically via PayPal, Stripe, and more.</p>
                        </div>
                        <div className="bg-white/5 p-6 rounded-xl border border-white/10">
                            <h4 className="font-bold text-xl mb-2 flex items-center"><i className="fas fa-server mr-3 text-primary"></i> Auto Provisioning</h4>
                            <p className="text-gray-400 text-sm">Accounts are automatically created on the server as soon as the client pays.</p>
                        </div>
                        <div className="bg-white/5 p-6 rounded-xl border border-white/10">
                            <h4 className="font-bold text-xl mb-2 flex items-center"><i className="fas fa-headset mr-3 text-primary"></i> Support System</h4>
                            <p className="text-gray-400 text-sm">Built-in ticket system to handle customer support requests efficiently.</p>
                        </div>
                    </div>
                </div>
            </section>

            {/* 7. FAQ */}
            <section className="py-20 bg-gray-50">
                <div className="container mx-auto px-4 max-w-3xl">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl font-bold mb-4">{data.faq.title}</h2>
                        <p className="text-gray-600">{data.faq.subtitle}</p>
                    </div>
                    <div className="space-y-4">
                        {data.faq.items.map((faq: any, index: number) => (
                            <div key={index} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                                <button 
                                    className="w-full px-6 py-4 text-left flex justify-between items-center focus:outline-none"
                                    onClick={() => toggleFaq(index)}
                                >
                                    <span className="font-bold text-gray-800">{faq.q}</span>
                                    <i className={`fas fa-chevron-down transition-transform duration-300 text-gray-400 ${openFaq === index ? 'transform rotate-180 text-primary' : ''}`}></i>
                                </button>
                                <div 
                                    className={`px-6 overflow-hidden transition-all duration-300 ${openFaq === index ? 'max-h-48 py-4 opacity-100 border-t border-gray-50' : 'max-h-0 py-0 opacity-0'}`}
                                >
                                    <p className="text-gray-600">{faq.a}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* 8. CTA */}
            <section className="py-20 bg-primary text-white text-center">
                <div className="container mx-auto px-4">
                    <h2 className="text-3xl md:text-5xl font-bold mb-6">{data.cta.title}</h2>
                    <p className="text-xl text-white/90 mb-10 max-w-2xl mx-auto">{data.cta.subtitle}</p>
                    {data.cta.primaryBtn.show && (
                        data.cta.primaryBtn.url && (data.cta.primaryBtn.url.startsWith('http') || data.cta.primaryBtn.url.startsWith('#')) ? (
                            <a href={data.cta.primaryBtn.url} className="bg-white text-primary hover:bg-gray-100 px-10 py-4 rounded-xl font-bold text-lg transition-all shadow-xl hover:shadow-2xl hover:-translate-y-1 inline-block">
                                {data.cta.primaryBtn.text}
                            </a>
                        ) : (
                            <Link to={data.cta.primaryBtn.url || '#'} className="bg-white text-primary hover:bg-gray-100 px-10 py-4 rounded-xl font-bold text-lg transition-all shadow-xl hover:shadow-2xl hover:-translate-y-1 inline-block">
                                {data.cta.primaryBtn.text}
                            </Link>
                        )
                    )}
                </div>
            </section>
        </div>
    );
};

export default ResellerHosting;

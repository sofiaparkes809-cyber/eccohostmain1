import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useContent } from '../context/ContentContext';
import { useCurrency } from '../context/CurrencyContext';
import { Product } from '../types';

const ALL_CYCLES_CLOUD = [
    { key: 'monthly',       label: 'Monthly',  suffix: '/mo',  prop: 'monthly'      as const },
    { key: 'quarterly',     label: '3 Months', suffix: '/3mo', prop: 'quarterly'    as const },
    { key: 'semi-annually', label: '6 Months', suffix: '/6mo', prop: 'semiAnnually' as const },
    { key: 'annually',      label: '1 Year',   suffix: '/yr',  prop: 'annually'     as const },
    { key: 'biennially',    label: '2 Years',  suffix: '/2yr', prop: 'biannually'   as const },
    { key: 'triennially',   label: '3 Years',  suffix: '/3yr', prop: 'triannually'  as const },
] as const;

const CloudHosting: React.FC = () => {
    const [billingCycle, setBillingCycle] = useState('monthly');
    const [openFaq, setOpenFaq] = useState<number | null>(null);
    const { content } = useContent();
    const { convertPrice } = useCurrency();
    const data = content.cloudHosting;
    const [fbProducts, setFbProducts] = useState<Product[]>([]);

    useEffect(() => {
        let cancelled = false;
        fetch('/api/products/public?type=cloud')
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

    const availableCycles = ALL_CYCLES_CLOUD.filter(c => plans.some((p: any) => (p.prices?.[c.prop] ?? 0) > 0));
    const activeCycle = availableCycles.find(c => c.key === billingCycle) ?? availableCycles[0];
    const getPrice = (plan: any) => plan.prices?.[activeCycle?.prop ?? 'monthly'] ?? 0;

    const toggleFaq = (index: number) => {
        setOpenFaq(openFaq === index ? null : index);
    };

    return (
        <div>
            {/* 1. Hero Section */}
            <section className="bg-gradient-to-r from-gray-900 to-secondary text-white pt-32 pb-24 relative overflow-hidden">
                <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1451187580459-43490279c0fa?ixlib=rb-4.0.3&auto=format&fit=crop&w=2072&q=80')] bg-cover bg-center opacity-10"></div>
                <div className="container mx-auto px-4 relative z-10">
                    <div className="max-w-3xl">
                        <div className="inline-block bg-blue-600/20 border border-blue-500/30 px-4 py-1 rounded-full text-sm font-semibold mb-6 text-blue-400 backdrop-blur-sm">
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
                                <a href={data.hero.primaryBtn.url} className="bg-primary hover:bg-primaryDark text-white px-8 py-4 rounded-xl font-bold transition-all shadow-lg hover:shadow-xl hover:-translate-y-1 text-center">
                                    {data.hero.primaryBtn.text}
                                </a>
                            )}
                            {data.hero.secondaryBtn.show && (
                                <a href={data.hero.secondaryBtn.url} className="bg-white/10 hover:bg-white/20 backdrop-blur-md text-white px-8 py-4 rounded-xl font-bold transition-all border border-white/20 text-center">
                                    {data.hero.secondaryBtn.text}
                                </a>
                            )}
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                            {data.hero.highlights && data.hero.highlights.map((item: any, idx: number) => (
                                <div key={idx} className="flex items-center space-x-2">
                                    <i className={`fas fa-${item.icon} text-primary`}></i>
                                    <span className="font-medium">{item.text}</span>
                                </div>
                            ))}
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
                            <div key={idx} className={`bg-white rounded-2xl p-8 shadow-lg border transition-all duration-300 hover:-translate-y-2 ${plan.isPopular ? 'border-primary ring-4 ring-primary/5 relative z-10' : 'border-gray-100'}`}>
                                {plan.isPopular && <span className="bg-primary text-white px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide mb-4 inline-block">Most Popular</span>}
                                <h3 className="text-2xl font-bold mb-2">{plan.name}</h3>
                                <p className="text-gray-500 mb-6">{plan.description}</p>
                                <div className="mb-6 flex flex-wrap items-baseline gap-x-1">
                                    <span className="text-3xl font-bold text-gray-900 break-words">{convertPrice(`$${getPrice(plan).toFixed(2)}`)}</span>
                                    <span className="text-lg text-gray-400 font-normal">{activeCycle?.suffix ?? '/mo'}</span>
                                </div>
                                <Link to={`/order?plan=${encodeURIComponent(plan.name)}&monthly=${plan.prices?.monthly ?? 0}&yearly=${plan.prices?.annually ?? 0}&biennial=${plan.prices?.biannually ?? 0}&triennial=${plan.prices?.triannually ?? 0}&type=cloud&billing=${billingCycle}`} className={`block w-full py-3 rounded-xl font-bold mb-8 transition-colors text-center ${plan.isPopular ? 'bg-primary text-white hover:bg-primaryDark' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}>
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

            {/* 3. Features Grid */}
            <section className="py-20 bg-white" id="features">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl font-bold mb-4">{data.features.title}</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto">{data.features.subtitle}</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                        {data.features.items.map((item: any, idx: number) => (
                            <div key={idx} className="bg-gray-50 p-8 rounded-xl shadow-sm hover:shadow-lg transition-all border border-gray-100 group">
                                <div className="w-14 h-14 bg-white text-primary rounded-xl flex items-center justify-center text-2xl mb-6 shadow-sm group-hover:bg-primary group-hover:text-white transition-all">
                                    <i className={`fas fa-${item.icon}`}></i>
                                </div>
                                <h3 className="font-bold text-xl mb-3">{item.title}</h3>
                                <p className="text-gray-600 leading-relaxed">{item.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

             {/* 4. Technical Specifications */}
             <section className="py-24 bg-gray-900 text-white relative overflow-hidden">
                <div className="container mx-auto px-4 relative z-10">
                    <div className="text-center mb-20">
                        <span className="text-primary font-bold tracking-wider uppercase text-sm mb-3 block">Under the Hood</span>
                        <h2 className="text-3xl md:text-5xl font-bold mb-6">{data.technical?.title}</h2>
                        <p className="text-xl text-gray-400 max-w-2xl mx-auto leading-relaxed">{data.technical?.subtitle}</p>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-12 max-w-5xl mx-auto">
                        {data.technical?.detailedGroups?.map((group: any, idx: number) => (
                            <div key={idx} className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-8 hover:bg-white/10 transition-all duration-300">
                                <div className="flex items-center mb-8">
                                    <div className="w-14 h-14 rounded-2xl bg-primary/20 flex items-center justify-center text-primary text-2xl mr-5">
                                        <i className={`fas fa-${group.icon}`}></i>
                                    </div>
                                    <h3 className="text-2xl font-bold">{group.title}</h3>
                                </div>
                                
                                <div className="space-y-4">
                                    {group.items.map((spec: string, i: number) => (
                                        <div key={i} className="flex items-center p-3 rounded-xl bg-white/5 border border-white/5">
                                            <i className="fas fa-check-circle text-primary mr-3"></i>
                                            <span className="text-gray-300 font-medium">{spec}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* 5. FAQ */}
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
                                    className="w-full px-6 py-4 text-left flex justify-between items-center focus:outline-none hover:bg-gray-50 transition-colors"
                                    onClick={() => toggleFaq(index)}
                                >
                                    <span className="font-bold text-gray-800">{faq.q}</span>
                                    <i className={`fas fa-chevron-down transition-transform duration-300 text-gray-400 ${openFaq === index ? 'transform rotate-180 text-primary' : ''}`}></i>
                                </button>
                                <div 
                                    className={`px-6 overflow-hidden transition-all duration-300 ${openFaq === index ? 'max-h-48 py-4 opacity-100 border-t border-gray-100' : 'max-h-0 py-0 opacity-0'}`}
                                >
                                    <p className="text-gray-600">{faq.a}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* 6. CTA */}
            <section className="py-20 bg-primary text-white text-center">
                <div className="container mx-auto px-4">
                    <h2 className="text-3xl md:text-5xl font-bold mb-6">{data.cta.title}</h2>
                    <p className="text-xl text-white/90 mb-10 max-w-2xl mx-auto">{data.cta.subtitle}</p>
                    {data.cta.primaryBtn.show && (
                        <a href={data.cta.primaryBtn.url} className="bg-white text-primary hover:bg-gray-100 px-10 py-4 rounded-xl font-bold text-lg transition-all shadow-xl hover:shadow-2xl hover:-translate-y-1 inline-block">
                            {data.cta.primaryBtn.text}
                        </a>
                    )}
                </div>
            </section>
        </div>
    );
};

export default CloudHosting;

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useContent } from '../context/ContentContext';
import { useCurrency } from '../context/CurrencyContext';

const SharedHosting: React.FC = () => {
    const [isYearly, setIsYearly] = useState(false);
    const [openFaq, setOpenFaq] = useState<number | null>(null);
    const { content } = useContent();
    const { convertPrice } = useCurrency();
    const data = content.sharedHosting;

    const toggleFaq = (index: number) => {
        setOpenFaq(openFaq === index ? null : index);
    };

    return (
        <div>
            {/* Hero Section */}
            <section className="bg-gradient-to-br from-secondary to-gray-900 text-white pt-24 pb-48 relative overflow-hidden">
                <div className="absolute inset-0 overflow-hidden">
                     <div className="absolute top-0 right-0 w-96 h-96 bg-primary/10 rounded-full blur-3xl animate-pulse"></div>
                     <div className="absolute bottom-0 left-0 w-64 h-64 bg-accent/10 rounded-full blur-3xl animate-pulse" style={{animationDelay: '1s'}}></div>
                </div>
                {/* Floating Shapes */}
                <div className="absolute top-20 left-10 w-12 h-12 border-4 border-white/10 rounded-full animate-bounce-slow"></div>
                <div className="absolute bottom-32 right-10 w-20 h-20 bg-primary/10 rounded-lg rotate-12 animate-float"></div>

                <div className="container mx-auto px-4 text-center relative z-10">
                    <span className="inline-block py-1 px-3 rounded-full bg-primary/20 text-primary border border-primary/30 text-sm font-semibold mb-6 backdrop-blur-sm">
                        {data.hero.badge}
                    </span>
                    <h1 className="text-4xl md:text-6xl font-bold mb-6 leading-tight max-w-4xl mx-auto">
                        {data.hero.title}
                    </h1>
                    <p className="text-xl text-gray-300 max-w-2xl mx-auto mb-10 leading-relaxed">
                        {data.hero.subtitle}
                    </p>
                    
                    {/* Pricing Toggle */}
                    <div className="flex items-center justify-center mb-8 cursor-pointer" onClick={() => setIsYearly(!isYearly)}>
                        <span className={`mr-4 text-lg font-medium ${!isYearly ? 'text-white' : 'text-gray-400'}`}>Monthly</span>
                        <div className={`w-16 h-8 rounded-full p-1 transition-colors duration-300 ${isYearly ? 'bg-primary' : 'bg-gray-700'}`}>
                            <div className={`bg-white w-6 h-6 rounded-full shadow-md transform transition-transform duration-300 ${isYearly ? 'translate-x-8' : 'translate-x-0'}`}></div>
                        </div>
                        <span className={`ml-4 text-lg font-medium ${isYearly ? 'text-white' : 'text-gray-400'}`}>
                            Yearly <span className="text-xs bg-yellow-400 text-gray-900 px-2 py-0.5 rounded-full ml-1 font-bold">SAVE 30%</span>
                        </span>
                    </div>
                </div>
            </section>
            
            {/* Pricing Plans */}
            <section className="relative -mt-32 pb-20 px-4" id="plans">
                 <div className="container mx-auto">
                     <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-6xl mx-auto">
                        {data.pricing.plans.map((plan: any, idx: number) => (
                            <div key={idx} className={`bg-white rounded-2xl p-8 shadow-2xl transition-all duration-300 hover:-translate-y-2 ${plan.isPopular ? 'border-2 border-primary relative z-10 transform md:-translate-y-4' : 'border border-gray-100'}`}>
                                {plan.isPopular && <div className="bg-primary text-white font-bold text-center text-xs uppercase tracking-widest py-1 px-3 rounded-b-lg absolute top-0 left-1/2 transform -translate-x-1/2">Most Popular</div>}
                                <div className="text-center border-b border-gray-100 pb-6 mb-6">
                                    <h3 className="text-2xl font-bold mb-2 text-gray-900">{plan.name}</h3>
                                    <p className="text-gray-500 mb-6 h-10 flex items-center justify-center">{plan.description}</p>
                                    <div className="text-4xl font-bold mb-2 text-gray-900 flex justify-center items-end">
                                        {convertPrice(isYearly ? plan.yearlyPrice : plan.monthlyPrice)} 
                                        <span className="text-lg font-normal text-gray-400 ml-1 mb-1">{isYearly ? '/yr' : '/mo'}</span>
                                    </div>
                                    <div className="text-sm text-gray-400 mb-6">{isYearly ? 'Billed yearly' : 'Billed monthly'}</div>
                                    <Link to={`/order?plan=${encodeURIComponent(plan.name)}&monthly=${(plan.monthlyPrice||'$0').replace(/[^0-9.]/g,'')}&yearly=${(plan.yearlyPrice||'$0').replace(/[^0-9.]/g,'')}&renewalMonthly=${((plan.renewalMonthlyPrice||plan.monthlyPrice||'$0')).replace(/[^0-9.]/g,'')}&renewalYearly=${((plan.renewalYearlyPrice||plan.yearlyPrice||'$0')).replace(/[^0-9.]/g,'')}&type=shared&billing=${isYearly ? 'yearly' : 'monthly'}`} className={`block w-full py-4 rounded-xl font-bold transition-all shadow-lg text-center ${plan.isPopular ? 'bg-primary text-white hover:bg-primaryDark hover:shadow-xl' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}>
                                        {plan.buttonText}
                                    </Link>
                                </div>
                                <ul className="space-y-4">
                                    {plan.features.map((f: string, i: number) => (
                                        <li key={i} className="flex items-start text-sm text-gray-600">
                                            <i className="fas fa-check-circle text-primary mt-1 mr-3 text-base"></i>
                                            <span>{f}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                     </div>
                 </div>
            </section>

            {/* Section 1: Features Grid (Gray) */}
            <section className="py-20 bg-gray-50">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.features.title}</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto">{data.features.subtitle}</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                        {data.features.items.map((item: any, idx: number) => (
                            <div key={idx} className="p-8 border border-gray-200 rounded-2xl hover:shadow-xl transition-all duration-300 bg-white group">
                                <div className="w-14 h-14 bg-gray-50 rounded-xl shadow-sm flex items-center justify-center text-primary text-2xl mb-6 group-hover:bg-primary group-hover:text-white transition-all">
                                    <i className={`fas fa-${item.icon}`}></i>
                                </div>
                                <h3 className="text-xl font-bold mb-3 group-hover:text-primary transition-colors">{item.title}</h3>
                                <p className="text-gray-600 leading-relaxed">{item.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* NEW: 1-Click Apps Section (White) */}
            {data.applications && (
                <section className="py-20 bg-white border-t border-gray-100">
                    <div className="container mx-auto px-4">
                         <div className="text-center mb-16">
                            <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.applications.title}</h2>
                            <p className="text-gray-600 max-w-2xl mx-auto">{data.applications.subtitle}</p>
                        </div>
                        <div className="flex flex-wrap justify-center gap-8 md:gap-12">
                            {data.applications.apps.map((app: any, idx: number) => (
                                <div key={idx} className="flex flex-col items-center group cursor-pointer">
                                    <div className="w-24 h-24 bg-gray-50 rounded-full shadow-sm flex items-center justify-center text-4xl text-gray-400 group-hover:text-primary group-hover:scale-110 group-hover:shadow-lg transition-all duration-300 border border-gray-100">
                                        <i className={`fab fa-${app.icon}`}></i>
                                    </div>
                                    <span className="mt-4 font-bold text-gray-700 group-hover:text-primary transition-colors">{app.name}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            )}

            {/* Section 2: Technical Specifications (Dark) */}
            <section className="py-20 bg-secondary text-white relative overflow-hidden">
                <div className="absolute top-0 right-0 w-full h-full opacity-10 pointer-events-none">
                     <i className="fas fa-server absolute top-10 right-10 text-9xl"></i>
                     <i className="fas fa-microchip absolute bottom-10 left-10 text-9xl"></i>
                </div>
                <div className="container mx-auto px-4 relative z-10">
                     <div className="text-center mb-16">
                        <span className="text-primary font-bold tracking-wider uppercase text-sm mb-2 block">Under the Hood</span>
                        <h2 className="text-3xl md:text-4xl font-bold mb-6">{data.technical.title}</h2>
                        <p className="text-gray-300 max-w-2xl mx-auto text-lg">{data.technical.subtitle}</p>
                    </div>

                    {data.technical.detailedGroups ? (
                        // Detailed Grid Layout
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
                            {data.technical.detailedGroups.map((group: any, idx: number) => (
                                <div key={idx} className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl p-6 hover:bg-white/10 transition-colors">
                                    <div className="flex items-center mb-4">
                                        <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center text-primary mr-3">
                                            <i className={`fas fa-${group.icon}`}></i>
                                        </div>
                                        <h3 className="font-bold text-lg">{group.title}</h3>
                                    </div>
                                    <ul className="space-y-3">
                                        {group.items.map((item: string, i: number) => (
                                            <li key={i} className="flex items-start text-sm text-gray-300">
                                                <i className="fas fa-check text-primary mt-1 mr-2 text-xs"></i> {item}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    ) : (
                        // Fallback to simple list if no detailed groups
                         <div className="flex flex-col lg:flex-row items-center gap-12">
                            <div className="lg:w-1/2">
                                <div className="space-y-6">
                                    <div className="flex items-start">
                                        <div className="w-12 h-12 rounded-full bg-primary/20 flex items-center justify-center text-primary text-xl shrink-0 mr-4">
                                            <i className="fas fa-tachometer-alt"></i>
                                        </div>
                                        <div>
                                            <h3 className="text-xl font-bold mb-2">LiteSpeed Web Server</h3>
                                            <p className="text-gray-400">Up to 75x faster than Apache. Includes LSCache for WordPress acceleration.</p>
                                        </div>
                                    </div>
                                    <div className="flex items-start">
                                        <div className="w-12 h-12 rounded-full bg-primary/20 flex items-center justify-center text-primary text-xl shrink-0 mr-4">
                                            <i className="fas fa-hdd"></i>
                                        </div>
                                        <div>
                                            <h3 className="text-xl font-bold mb-2">NVMe SSD Storage</h3>
                                            <p className="text-gray-400">Enterprise-grade NVMe drives provide 7x faster read/write speeds than standard SSDs.</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="lg:w-1/2">
                                <div className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl p-8">
                                    <h3 className="text-xl font-bold mb-6 border-b border-white/10 pb-4">Technical Specs</h3>
                                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        {data.technical.specs.map((spec: string, i: number) => (
                                            <li key={i} className="flex items-center text-gray-300">
                                                <i className="fas fa-check text-primary mr-3 text-xs"></i> {spec}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </section>

            {/* Section 5: FAQ (Slate) */}
            <section className="py-20 bg-slate-50">
                <div className="container mx-auto px-4 max-w-4xl">
                    <div className="text-center mb-16">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">{data.faq.title}</h2>
                        <p className="text-gray-600">{data.faq.subtitle}</p>
                    </div>
                    
                    <div className="space-y-4">
                        {data.faq.items.map((faq: any, index: number) => (
                            <div key={index} className="border border-gray-200 rounded-xl overflow-hidden transition-all hover:border-gray-300 bg-white">
                                <button 
                                    className="w-full px-6 py-5 text-left flex justify-between items-center bg-white hover:bg-gray-50 focus:outline-none"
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
             <section className="py-20 bg-gradient-to-r from-primary to-primaryDark text-white relative overflow-hidden">
                <div className="container mx-auto px-4 text-center relative z-10">
                    <h2 className="text-3xl md:text-5xl font-bold mb-6">{data.cta.title}</h2>
                    <p className="text-xl text-white/90 mb-10 max-w-2xl mx-auto">{data.cta.subtitle}</p>
                    <div className="flex flex-col sm:flex-row justify-center gap-4">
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
                </div>
            </section>
        </div>
    );
};

export default SharedHosting;

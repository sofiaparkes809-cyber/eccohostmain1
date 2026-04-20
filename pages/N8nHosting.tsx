
import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useCurrency } from '../context/CurrencyContext';

interface AiPlan {
    id: string;
    name: string;
    description: string;
    features: string[];
    isPopular: boolean;
    sortOrder: number;
    buttonText: string;
    app?: string;
    pricing: { monthly?: number; annually?: number };
}

const FEATURES = [
    {
        icon: 'fa-project-diagram',
        title: 'Visual Workflow Builder',
        desc: 'Design automation workflows with a drag-and-drop interface. Connect 400+ apps and services without writing a single line of code.',
    },
    {
        icon: 'fa-lock',
        title: 'Your Data Stays Private',
        desc: 'Unlike cloud-based tools, your self-hosted n8n keeps sensitive data on your own infrastructure — no third-party data exposure.',
    },
    {
        icon: 'fa-infinity',
        title: 'Unlimited Executions',
        desc: 'No artificial execution limits or per-task fees. Run as many workflows as your server can handle, 24/7.',
    },
    {
        icon: 'fa-puzzle-piece',
        title: '400+ Native Integrations',
        desc: 'Connect Slack, Google Workspace, GitHub, databases, AI models, webhooks, and hundreds more — all built in.',
    },
    {
        icon: 'fa-server',
        title: 'Managed & Always On',
        desc: 'We handle server setup, SSL certificates, updates, and monitoring so you can focus on building automations.',
    },
    {
        icon: 'fa-code',
        title: 'Custom Code Nodes',
        desc: 'Extend any workflow with JavaScript or Python code nodes. Full flexibility when you need logic beyond drag-and-drop.',
    },
];

const STEPS = [
    {
        num: '01',
        icon: 'fa-mouse-pointer',
        title: 'Choose Your Plan',
        desc: 'Pick the plan that fits your team size and workflow volume. All plans include a fully-managed n8n instance.',
    },
    {
        num: '02',
        icon: 'fa-cogs',
        title: 'We Set Everything Up',
        desc: 'Our team provisions your server, installs n8n, configures SSL, and hands you a ready-to-use dashboard URL.',
    },
    {
        num: '03',
        icon: 'fa-rocket',
        title: 'Start Automating',
        desc: 'Log in, build your first workflow, and watch your manual tasks disappear — usually within 24 hours of ordering.',
    },
];

const FAQS = [
    {
        q: 'What is n8n and why should I self-host it?',
        a: 'n8n is a powerful workflow automation tool similar to Zapier or Make, but open-source and self-hostable. Self-hosting means your data never leaves your own server — critical for businesses handling sensitive information — and there are no per-execution fees.',
    },
    {
        q: 'How long does provisioning take?',
        a: 'Most instances are live within 24 hours of order confirmation and payment. You will receive your n8n URL via email as soon as setup is complete.',
    },
    {
        q: 'Do I need technical knowledge to use n8n?',
        a: "No. n8n's visual editor is beginner-friendly. We handle all the server administration, so you only interact with the n8n interface itself — no command-line knowledge required.",
    },
    {
        q: 'Can I connect n8n to my existing tools?',
        a: 'Yes. n8n has 400+ built-in integrations including Google Workspace, Slack, HubSpot, Airtable, PostgreSQL, OpenAI, and virtually any service with a REST API via the HTTP Request node.',
    },
    {
        q: 'What happens if my server goes down?',
        a: 'We monitor your instance around the clock and respond to outages proactively. Scheduled workflows resume automatically once the server is restored. For critical workloads, ask about our uptime SLA options.',
    },
    {
        q: 'Can I upgrade my plan later?',
        a: 'Absolutely. Contact our support team at any time to upgrade your server resources. Upgrades are applied with zero workflow disruption.',
    },
];

const N8nHosting: React.FC = () => {
    const { convertPrice } = useCurrency();
    const [plans, setPlans] = useState<AiPlan[]>([]);
    const [openFaq, setOpenFaq] = useState<number | null>(null);
    const [plansLoaded, setPlansLoaded] = useState(false);

    useEffect(() => {
        let cancelled = false;
        fetch('/api/ai-plans/public')
            .then(r => r.json())
            .then(data => {
                if (!cancelled) {
                    const raw: AiPlan[] = data.success ? data.plans : [];
                    const n8nPlans = raw
                        .filter(p => !p.app || p.app === 'n8n')
                        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
                    setPlans(n8nPlans);
                    setPlansLoaded(true);
                }
            })
            .catch(() => { if (!cancelled) setPlansLoaded(true); });
        return () => { cancelled = true; };
    }, []);

    return (
        <div>
            {/* 1. Hero */}
            <section className="bg-secondary text-white pt-32 pb-24 relative overflow-hidden">
                <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute top-[-10%] right-[-5%] w-[500px] h-[500px] bg-primary/10 rounded-full blur-[120px]" />
                    <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-blue-600/10 rounded-full blur-[100px]" />
                </div>
                <div className="container mx-auto px-4 relative z-10">
                    <div className="max-w-3xl">
                        <div className="inline-flex items-center gap-2 bg-primary/20 border border-primary/30 px-4 py-1.5 rounded-full text-sm font-semibold mb-6 text-primary">
                            <i className="fas fa-robot text-xs" />
                            Self-Hosted AI Automation
                        </div>
                        <h1 className="text-4xl md:text-6xl font-bold mb-6 leading-tight">
                            Automate Everything with{' '}
                            <span className="text-primary">Self-Hosted n8n</span>
                        </h1>
                        <p className="text-xl text-gray-300 mb-10 leading-relaxed max-w-2xl">
                            Get a fully managed n8n instance on your own server. Unlimited workflows,
                            400+ integrations, zero data exposure — ready in 24 hours.
                        </p>
                        <div className="flex flex-col sm:flex-row gap-4 mb-12">
                            <a href="#plans" className="bg-primary hover:bg-primaryDark text-white px-8 py-4 rounded-xl font-bold transition-all shadow-lg hover:shadow-xl hover:-translate-y-1 text-center">
                                See Plans & Pricing
                            </a>
                            <a href="#how-it-works" className="border border-white/20 hover:bg-white/10 text-white px-8 py-4 rounded-xl font-bold transition-all text-center">
                                How It Works
                            </a>
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-sm">
                            {[
                                'Managed Hosting',
                                'Free SSL',
                                'Zero Execution Fees',
                                '24/7 Monitoring',
                            ].map(label => (
                                <div key={label} className="flex items-center gap-2">
                                    <i className="fas fa-check-circle text-primary flex-shrink-0" />
                                    <span className="font-medium">{label}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </section>

            {/* 2. Pricing Plans */}
            <section className="py-20 bg-gray-50" id="plans">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-14">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">
                            Simple, Transparent Pricing
                        </h2>
                        <p className="text-gray-600 max-w-2xl mx-auto">
                            All plans include a dedicated n8n instance, managed updates, SSL, and backups.
                            Pay monthly with no lock-in.
                        </p>
                    </div>

                    {!plansLoaded && (
                        <div className="text-center py-16 text-gray-400">
                            <i className="fas fa-spinner fa-spin text-3xl" />
                        </div>
                    )}

                    {plansLoaded && plans.length === 0 && (
                        <div className="text-center py-16">
                            <div className="w-16 h-16 bg-gray-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                                <i className="fas fa-robot text-gray-400 text-2xl" />
                            </div>
                            <p className="text-gray-500 text-lg font-medium mb-2">Plans coming soon</p>
                            <p className="text-gray-400 text-sm">
                                Contact us for custom n8n hosting pricing.
                            </p>
                            <Link
                                to="/contact"
                                className="inline-flex items-center gap-2 mt-6 bg-primary text-white px-6 py-3 rounded-xl font-bold hover:bg-primaryDark transition-all"
                            >
                                <i className="fas fa-envelope" /> Contact Us
                            </Link>
                        </div>
                    )}

                    {plansLoaded && plans.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 max-w-6xl mx-auto">
                            {plans.map((plan) => {
                                const monthlyUsd = plan.pricing?.monthly ?? 0;
                                const orderUrl = `/order?productType=ai&app=n8n&planId=${encodeURIComponent(plan.id)}&plan=${encodeURIComponent(plan.name)}&monthly=${monthlyUsd}&type=ai`;
                                return (
                                    <div
                                        key={plan.id}
                                        className={`bg-white rounded-2xl p-8 shadow-lg border transition-all duration-300 hover:-translate-y-2 ${plan.isPopular ? 'border-primary ring-4 ring-primary/5' : 'border-gray-100'}`}
                                    >
                                        {plan.isPopular && (
                                            <span className="bg-primary text-white px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide mb-4 inline-block">
                                                Most Popular
                                            </span>
                                        )}
                                        <h3 className="text-2xl font-bold mb-2">{plan.name}</h3>
                                        <p className="text-gray-500 mb-6 text-sm">{plan.description}</p>
                                        <div className="mb-6 flex items-baseline gap-1">
                                            <span className="text-4xl font-bold text-gray-900">
                                                {convertPrice(`$${monthlyUsd.toFixed(2)}`)}
                                            </span>
                                            <span className="text-lg text-gray-400 font-normal">/mo</span>
                                        </div>
                                        <Link
                                            to={orderUrl}
                                            className={`block w-full py-3 rounded-xl font-bold mb-8 transition-colors text-center ${plan.isPopular ? 'bg-primary text-white hover:bg-primaryDark' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}
                                        >
                                            {plan.buttonText || 'Get Started'}
                                        </Link>
                                        <ul className="space-y-3">
                                            {(plan.features || []).map((feat, i) => (
                                                <li key={i} className="flex items-start text-sm text-gray-600">
                                                    <i className="fas fa-check text-primary mt-1 mr-3 flex-shrink-0" />
                                                    {feat}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </section>

            {/* 3. Features Grid */}
            <section className="py-20 bg-white border-b border-gray-100">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-16">
                        <span className="text-primary font-bold tracking-wider uppercase text-sm mb-3 block">
                            Why n8n
                        </span>
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">
                            Everything You Need to Automate at Scale
                        </h2>
                        <p className="text-gray-600 max-w-2xl mx-auto">
                            n8n gives you the power of enterprise automation tools without the enterprise price tag
                            or the vendor lock-in.
                        </p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 max-w-6xl mx-auto">
                        {FEATURES.map((f, idx) => (
                            <div key={idx} className="bg-gray-50 p-8 rounded-2xl hover:shadow-lg transition-all border border-gray-100">
                                <div className="w-14 h-14 bg-primary/10 text-primary rounded-xl flex items-center justify-center text-2xl mb-6">
                                    <i className={`fas ${f.icon}`} />
                                </div>
                                <h3 className="font-bold text-xl mb-3">{f.title}</h3>
                                <p className="text-gray-600 leading-relaxed text-sm">{f.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* 4. How It Works */}
            <section className="py-24 bg-gray-900 text-white relative overflow-hidden" id="how-it-works">
                <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-primary/20 rounded-full blur-[100px]" />
                    <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-blue-600/20 rounded-full blur-[100px]" />
                </div>
                <div className="container mx-auto px-4 relative z-10">
                    <div className="text-center mb-16">
                        <span className="text-primary font-bold tracking-wider uppercase text-sm mb-3 block">
                            Getting Started
                        </span>
                        <h2 className="text-3xl md:text-5xl font-bold mb-4">
                            Up and Running in 3 Steps
                        </h2>
                        <p className="text-xl text-gray-400 max-w-xl mx-auto">
                            We take care of every technical detail so you go straight to building automations.
                        </p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-5xl mx-auto">
                        {STEPS.map((s, idx) => (
                            <div key={idx} className="relative bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-8 hover:bg-white/10 transition-all duration-500 hover:-translate-y-2">
                                <div className="text-5xl font-black text-primary/20 mb-4">{s.num}</div>
                                <div className="w-12 h-12 bg-primary/20 rounded-xl flex items-center justify-center mb-5">
                                    <i className={`fas ${s.icon} text-primary text-xl`} />
                                </div>
                                <h3 className="text-xl font-bold mb-3">{s.title}</h3>
                                <p className="text-gray-400 leading-relaxed text-sm">{s.desc}</p>
                                {idx < STEPS.length - 1 && (
                                    <div className="hidden md:block absolute top-1/2 -right-4 text-primary/30 text-2xl">
                                        <i className="fas fa-chevron-right" />
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* 5. Integration Logos / Social Proof */}
            <section className="py-20 bg-white">
                <div className="container mx-auto px-4 text-center">
                    <h2 className="text-2xl font-bold text-gray-800 mb-4">
                        Connect n8n to the Tools You Already Use
                    </h2>
                    <p className="text-gray-500 mb-12 max-w-xl mx-auto">
                        400+ integrations built in. If it has an API, n8n can talk to it.
                    </p>
                    <div className="flex flex-wrap justify-center gap-4 max-w-4xl mx-auto">
                        {[
                            { icon: 'fa-google', label: 'Google Workspace', color: 'text-red-500' },
                            { icon: 'fa-slack', label: 'Slack', color: 'text-purple-500' },
                            { icon: 'fa-github', label: 'GitHub', color: 'text-gray-800' },
                            { icon: 'fa-database', label: 'PostgreSQL', color: 'text-blue-600' },
                            { icon: 'fa-envelope', label: 'Email / SMTP', color: 'text-yellow-500' },
                            { icon: 'fa-brain', label: 'OpenAI', color: 'text-green-600' },
                            { icon: 'fa-trello', label: 'Trello', color: 'text-blue-500' },
                            { icon: 'fa-globe', label: 'Any REST API', color: 'text-primary' },
                        ].map((item, idx) => (
                            <div key={idx} className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-5 py-3 hover:shadow-md transition-all">
                                <i className={`fab ${item.icon} ${item.color} text-xl`} />
                                <span className="font-semibold text-gray-700 text-sm">{item.label}</span>
                            </div>
                        ))}
                        <div className="flex items-center gap-2 bg-primary/5 border border-primary/20 rounded-xl px-5 py-3">
                            <i className="fas fa-plus text-primary" />
                            <span className="font-semibold text-primary text-sm">400+ more</span>
                        </div>
                    </div>
                </div>
            </section>

            {/* 6. FAQ */}
            <section className="py-20 bg-gray-50">
                <div className="container mx-auto px-4">
                    <div className="text-center mb-14">
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">
                            Frequently Asked Questions
                        </h2>
                        <p className="text-gray-600 max-w-xl mx-auto">
                            Everything you need to know about our managed n8n hosting.
                        </p>
                    </div>
                    <div className="max-w-3xl mx-auto space-y-4">
                        {FAQS.map((faq, idx) => (
                            <div key={idx} className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm">
                                <button
                                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                                    className="w-full text-left px-6 py-5 flex justify-between items-start gap-4 hover:bg-gray-50 transition-colors"
                                >
                                    <span className="font-bold text-gray-800 text-sm md:text-base">{faq.q}</span>
                                    <i className={`fas fa-chevron-down text-gray-400 flex-shrink-0 mt-0.5 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
                                </button>
                                {openFaq === idx && (
                                    <div className="px-6 pb-5 text-gray-600 text-sm leading-relaxed border-t border-gray-50 pt-4">
                                        {faq.a}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Bottom CTA */}
            <section className="py-20 bg-secondary text-white">
                <div className="container mx-auto px-4 text-center">
                    <div className="max-w-2xl mx-auto">
                        <div className="w-16 h-16 bg-primary/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
                            <i className="fas fa-robot text-primary text-3xl" />
                        </div>
                        <h2 className="text-3xl md:text-4xl font-bold mb-4">
                            Ready to Automate Your Business?
                        </h2>
                        <p className="text-gray-300 text-lg mb-8">
                            Get your managed n8n instance live within 24 hours. No server management, no
                            headaches — just powerful automation.
                        </p>
                        <div className="flex flex-col sm:flex-row gap-4 justify-center">
                            <a
                                href="#plans"
                                className="bg-primary hover:bg-primaryDark text-white px-8 py-4 rounded-xl font-bold transition-all shadow-lg hover:shadow-xl hover:-translate-y-1"
                            >
                                <i className="fas fa-rocket mr-2" />
                                Get Started Today
                            </a>
                            <Link
                                to="/contact"
                                className="border border-white/20 hover:bg-white/10 text-white px-8 py-4 rounded-xl font-bold transition-all"
                            >
                                <i className="fas fa-comments mr-2" />
                                Talk to Sales
                            </Link>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
};

export default N8nHosting;

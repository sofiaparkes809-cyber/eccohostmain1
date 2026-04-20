import React, { useState } from 'react';
import { useContent } from '../context/ContentContext';
import { useChat } from '../context/ChatContext';
import { Link } from 'react-router-dom';

const Support: React.FC = () => {
    const { content } = useContent();
    const { setIsOpen: setChatOpen } = useChat();
    const data = content.support;
    const [searchTerm, setSearchTerm] = useState('');

    const KB_URL = "https://www.eccohost.com/securedlogin/index.php?rp=/knowledgebase";

    return (
        <div className="bg-gray-50 min-h-screen font-sans">
            {/* 1. Hero Search Section */}
            <div className="bg-secondary relative overflow-hidden pb-32 pt-32">
                 {/* Background Elements */}
                <div className="absolute top-0 right-0 w-1/2 h-full bg-gradient-to-l from-gray-800 to-transparent opacity-30 pointer-events-none"></div>
                <div className="absolute -top-20 -left-20 w-96 h-96 bg-primary/10 rounded-full blur-3xl animate-pulse"></div>
                <div className="absolute bottom-0 right-0 w-64 h-64 bg-accent/10 rounded-full blur-3xl"></div>
                
                <div className="container mx-auto px-4 text-center relative z-10">
                    <span className="text-primary font-bold tracking-wider uppercase text-sm mb-4 block animate-fade-in">Support Center</span>
                    <h1 className="text-4xl md:text-6xl font-bold text-white mb-8 animate-slide-up">
                        {data.title || "How can we help you?"}
                    </h1>
                    
                    {/* Search Bar */}
                    <div className="max-w-2xl mx-auto relative animate-slide-up" style={{ animationDelay: '0.1s' }}>
                        <div className="relative group">
                            <div className="absolute inset-y-0 left-0 pl-6 flex items-center pointer-events-none">
                                <i className="fas fa-search text-gray-400 text-xl group-focus-within:text-primary transition-colors"></i>
                            </div>
                            <input 
                                type="text" 
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search for answers (e.g. 'how to install wordpress')" 
                                className="w-full py-5 pl-16 pr-6 rounded-2xl text-gray-900 bg-white shadow-2xl border-2 border-transparent focus:border-primary focus:outline-none text-lg transition-all" 
                            />
                            <button className="absolute right-3 top-3 bottom-3 bg-primary hover:bg-primaryDark text-white px-6 rounded-xl font-bold transition-all">
                                Search
                            </button>
                        </div>
                        <div className="mt-4 text-gray-400 text-sm">
                            Popular: <span className="text-gray-300 hover:text-white cursor-pointer underline decoration-dotted mx-1">DNS Setup</span>, <span className="text-gray-300 hover:text-white cursor-pointer underline decoration-dotted mx-1">Invoice</span>, <span className="text-gray-300 hover:text-white cursor-pointer underline decoration-dotted mx-1">SSL</span>
                        </div>
                    </div>
                </div>
            </div>
            
            {/* 2. Main Channel Cards (Overlapping) */}
            <div className="container mx-auto px-4 relative z-20 -mt-20">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {data.items.map((item: any, idx: number) => {
                        const isExternal = item.url && (item.url.startsWith('http') || item.url.startsWith('https'));
                        const isLiveChat = item.title === 'Live Chat' || item.url === '#';
                        const className = "bg-white p-8 rounded-2xl shadow-xl hover:shadow-2xl transition-all duration-300 transform hover:-translate-y-2 border border-gray-100 flex flex-col items-center text-center group h-full cursor-pointer";
                        
                        const CardContent = (
                            <>
                                <div className="w-20 h-20 bg-gray-50 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-primary group-hover:text-white transition-colors duration-300">
                                    <i className={`fas fa-${item.icon} text-3xl text-primary group-hover:text-white`}></i>
                                </div>
                                <h3 className="text-xl font-bold text-gray-800 mb-2">{item.title}</h3>
                                <p className="text-gray-500 mb-6">{item.desc}</p>
                                <span className="text-primary font-bold text-sm flex items-center mt-auto group-hover:underline">
                                    Access Now <i className="fas fa-arrow-right ml-2 text-xs transition-transform group-hover:translate-x-1"></i>
                                </span>
                            </>
                        );

                        if (isLiveChat) {
                             return (
                                <div key={idx} onClick={() => setChatOpen(true)} className={className}>
                                    {CardContent}
                                </div>
                            );
                        }

                        if (isExternal) {
                             return (
                                <a href={item.url} key={idx} className={className}>
                                    {CardContent}
                                </a>
                            );
                        }
                        
                        return (
                            <Link to={item.url || '#'} key={idx} className={className}>
                                {CardContent}
                            </Link>
                        );
                    })}
                </div>
            </div>
            
            {/* 3. Browse by Topic (DYNAMIC) */}
            <div className="container mx-auto px-4 py-24">
                <div className="text-center mb-16">
                    <h2 className="text-3xl font-bold text-gray-900 mb-4">Browse by Topic</h2>
                    <p className="text-gray-600 max-w-2xl mx-auto">Find detailed documentation and tutorials for every part of your hosting experience.</p>
                </div>
                
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-6">
                    {data.topics && data.topics.map((topic: any, idx: number) => {
                        const isExternal = topic.url && (topic.url.startsWith('http') || topic.url.startsWith('https'));
                        const className = "bg-white p-6 rounded-xl shadow-sm border border-gray-200 hover:border-primary/50 hover:shadow-md transition-all cursor-pointer text-center group block h-full flex flex-col items-center justify-center";
                        
                        const Content = (
                            <>
                                <div className="w-12 h-12 mx-auto bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mb-4 text-xl group-hover:bg-primary group-hover:text-white transition-colors">
                                    <i className={`${topic.isFab ? 'fab' : 'fas'} fa-${topic.icon}`}></i>
                                </div>
                                <h4 className="font-bold text-gray-800 mb-1">{topic.title}</h4>
                                <p className="text-xs text-gray-500">{topic.desc}</p>
                            </>
                        );

                        if (isExternal) {
                            return (
                                <a href={topic.url} key={idx} className={className}>
                                    {Content}
                                </a>
                            );
                        }

                        return (
                            <Link to={topic.url || '#'} key={idx} className={className}>
                                {Content}
                            </Link>
                        );
                    })}
                </div>
            </div>

            {/* 4. Popular Articles & System Status */}
            <div className="bg-white py-20 border-t border-gray-100">
                <div className="container mx-auto px-4">
                    <div className="flex flex-col lg:flex-row gap-16">
                        {/* Articles */}
                        <div className="lg:w-2/3">
                            <h3 className="text-2xl font-bold text-gray-900 mb-8 flex items-center">
                                <i className="fas fa-star text-yellow-400 mr-3"></i> Popular Articles
                            </h3>
                            <div className="space-y-4">
                                {data.popularArticles && data.popularArticles.map((article: any, idx: number) => (
                                    <a 
                                        href={article.url || '#'} 
                                        key={idx} 
                                        className="group flex items-center justify-between p-4 rounded-xl border border-gray-100 hover:bg-gray-50 hover:border-gray-200 transition-all cursor-pointer"
                                    >
                                        <div className="flex items-center">
                                            <i className="fas fa-file-alt text-gray-300 mr-4 group-hover:text-primary transition-colors"></i>
                                            <span className="font-medium text-gray-700 group-hover:text-primary transition-colors">{article.title}</span>
                                        </div>
                                        <i className="fas fa-chevron-right text-gray-300 text-sm group-hover:translate-x-1 transition-transform"></i>
                                    </a>
                                ))}
                            </div>
                            <div className="mt-8">
                                <a href={KB_URL} className="text-primary font-bold hover:underline">
                                    View Knowledge Base <i className="fas fa-arrow-right ml-1"></i>
                                </a>
                            </div>
                        </div>

                        {/* System Status Widget */}
                        <div className="lg:w-1/3">
                            <div className="bg-secondary text-white rounded-2xl p-8 shadow-2xl relative overflow-hidden">
                                <div className="absolute top-0 right-0 w-32 h-32 bg-primary/20 rounded-full blur-2xl -mr-10 -mt-10"></div>
                                <div className="relative z-10">
                                    <h3 className="text-xl font-bold mb-6 flex items-center">
                                        <i className="fas fa-server mr-3"></i> System Status
                                    </h3>
                                    
                                    <div className="space-y-5">
                                        <div className="flex items-center justify-between">
                                            <span className="text-gray-300">Web Hosting</span>
                                            <span className="flex items-center text-green-400 text-sm font-bold bg-green-400/10 px-2 py-1 rounded">
                                                <div className="w-2 h-2 bg-green-400 rounded-full mr-2 animate-pulse"></div> Operational
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-gray-300">Domain Services</span>
                                            <span className="flex items-center text-green-400 text-sm font-bold bg-green-400/10 px-2 py-1 rounded">
                                                <div className="w-2 h-2 bg-green-400 rounded-full mr-2 animate-pulse"></div> Operational
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-gray-300">Client Area</span>
                                            <span className="flex items-center text-green-400 text-sm font-bold bg-green-400/10 px-2 py-1 rounded">
                                                <div className="w-2 h-2 bg-green-400 rounded-full mr-2 animate-pulse"></div> Operational
                                            </span>
                                        </div>
                                    </div>

                                    <div className="mt-8 pt-6 border-t border-gray-700 text-sm text-gray-400 flex justify-between">
                                        <span>Last updated: Just now</span>
                                        <a href="#" className="text-white hover:text-primary transition-colors">View History</a>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* 5. CTA Footer */}
            <div className="container mx-auto px-4 py-24 text-center">
                <div className="max-w-3xl mx-auto bg-blue-50 rounded-3xl p-10 md:p-16 border border-blue-100">
                    <h2 className="text-3xl font-bold text-gray-900 mb-4">Still need help?</h2>
                    <p className="text-xl text-gray-600 mb-8">Our support team is available 24/7 to assist you with any questions or issues.</p>
                    <div className="flex flex-col sm:flex-row justify-center gap-4">
                        <Link to="/contact" className="bg-primary hover:bg-primaryDark text-white px-8 py-4 rounded-xl font-bold shadow-lg hover:shadow-xl transition-all hover:-translate-y-1">
                            Open a Ticket
                        </Link>
                        <a href="tel:+15551234567" className="bg-white text-gray-800 border border-gray-200 hover:bg-gray-50 px-8 py-4 rounded-xl font-bold transition-all">
                            Call Us
                        </a>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Support;
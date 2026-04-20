
import React from 'react';
import { useContent } from '../context/ContentContext';
import { Link } from 'react-router-dom';

const RefundPolicy: React.FC = () => {
    const { content } = useContent();
    const data = content.refundPolicy;

    return (
        <div className="bg-gray-50 min-h-screen">
            {/* Header */}
            <div className="bg-secondary text-white py-20 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-64 h-64 bg-accent/10 rounded-full blur-3xl"></div>
                <div className="container mx-auto px-4 text-center relative z-10">
                    <h1 className="text-4xl md:text-5xl font-bold mb-4">{data.header.title}</h1>
                    <p className="text-gray-400 max-w-2xl mx-auto">{data.header.subtitle}</p>
                </div>
            </div>

            {/* Content */}
            <div className="container mx-auto px-4 py-16 -mt-10 relative z-20">
                <div className="bg-white rounded-3xl shadow-xl p-8 md:p-12 border border-gray-100 text-gray-600 leading-relaxed max-w-4xl mx-auto">
                    
                    <div className="bg-blue-50 border-l-4 border-primary p-6 mb-8 rounded-r-xl">
                        <h3 className="font-bold text-gray-900 text-lg mb-2">{data.intro.title}</h3>
                        <p>{data.intro.text}</p>
                    </div>

                    <div className="space-y-6">
                        {data.sections.map((section: any, idx: number) => (
                            <section key={idx} className="flex items-start">
                                <i className={`fas fa-${section.icon} ${section.iconColor || 'text-primary'} mt-1 mr-4 text-lg`}></i>
                                <div>
                                    <h4 className="font-bold text-gray-800 mb-1">{section.title}</h4>
                                    <p>{section.text}</p>
                                </div>
                            </section>
                        ))}
                    </div>

                    <div className="mt-12 pt-8 border-t border-gray-100 text-center">
                        <p className="mb-4">{data.footer.text}</p>
                        {data.footer.buttonUrl.startsWith('http') ? (
                            <a href={data.footer.buttonUrl} className="bg-primary hover:bg-primaryDark text-white px-6 py-3 rounded-xl font-bold transition-all inline-block">
                                {data.footer.buttonText}
                            </a>
                        ) : (
                            <Link to={data.footer.buttonUrl} className="bg-primary hover:bg-primaryDark text-white px-6 py-3 rounded-xl font-bold transition-all inline-block">
                                {data.footer.buttonText}
                            </Link>
                        )}
                    </div>

                </div>
            </div>
        </div>
    );
};

export default RefundPolicy;

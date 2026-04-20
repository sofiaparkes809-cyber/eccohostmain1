
import React from 'react';
import { useContent } from '../context/ContentContext';

const Terms: React.FC = () => {
    const { content } = useContent();
    const data = content.terms;

    return (
        <div className="bg-gray-50 min-h-screen">
            {/* Header */}
            <div className="bg-secondary text-white py-20 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-3xl"></div>
                <div className="container mx-auto px-4 text-center relative z-10">
                    <h1 className="text-4xl md:text-5xl font-bold mb-4">{data.header.title}</h1>
                    <p className="text-gray-400 max-w-2xl mx-auto">{data.header.subtitle}</p>
                </div>
            </div>

            {/* Content */}
            <div className="container mx-auto px-4 py-16 -mt-10 relative z-20">
                <div className="bg-white rounded-3xl shadow-xl p-8 md:p-12 border border-gray-100 text-gray-600 leading-relaxed space-y-8">
                    
                    {data.sections.map((section: any, idx: number) => (
                        <section key={idx}>
                            <h3 className="text-xl font-bold text-gray-800 mb-3 border-b border-gray-100 pb-2">{section.title}</h3>
                            <div className="whitespace-pre-wrap">{section.content}</div>
                        </section>
                    ))}

                </div>
            </div>
        </div>
    );
};

export default Terms;

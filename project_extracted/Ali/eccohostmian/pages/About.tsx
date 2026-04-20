import React from 'react';

const About: React.FC = () => {
    return (
        <div>
            <div className="bg-gradient-to-br from-gray-900 to-secondary text-white py-24">
                <div className="container mx-auto px-4 text-center max-w-3xl">
                    <h1 className="text-4xl md:text-5xl font-bold mb-6">About Eccohost</h1>
                    <p className="text-xl text-gray-300">We are a team of passionate developers, system administrators, and support specialists dedicated to providing the best hosting experience possible.</p>
                </div>
            </div>
            
            <div className="container mx-auto px-4 py-20">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-center -mt-32 relative z-10">
                    <div className="p-10 bg-white rounded-2xl shadow-xl hover:-translate-y-2 transition-transform duration-300">
                        <div className="text-5xl font-bold text-primary mb-2">10+</div>
                        <div className="text-gray-500 font-medium">Years Experience</div>
                    </div>
                    <div className="p-10 bg-white rounded-2xl shadow-xl hover:-translate-y-2 transition-transform duration-300">
                        <div className="text-5xl font-bold text-primary mb-2">50k+</div>
                        <div className="text-gray-500 font-medium">Websites Hosted</div>
                    </div>
                    <div className="p-10 bg-white rounded-2xl shadow-xl hover:-translate-y-2 transition-transform duration-300">
                        <div className="text-5xl font-bold text-primary mb-2">24/7</div>
                        <div className="text-gray-500 font-medium">Support Availability</div>
                    </div>
                </div>

                <div className="mt-24 max-w-4xl mx-auto">
                    <div className="text-center mb-12">
                        <h2 className="text-3xl font-bold mb-4">Our Mission</h2>
                        <p className="text-gray-600 text-lg">To provide affordable, reliable, and high-performance web hosting solutions that empower individuals and businesses to thrive online.</p>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
                        <div>
                            <img src="https://images.unsplash.com/photo-1522071820081-009f0129c71c?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80" alt="Team" className="rounded-2xl shadow-lg" />
                        </div>
                        <div className="space-y-6">
                            <h3 className="text-2xl font-bold text-gray-800">Why We Started</h3>
                            <p className="text-gray-600 leading-relaxed">
                                Eccohost began with a simple idea: hosting shouldn't be complicated. We saw a gap in the market for a provider that offered both enterprise-grade performance and a beginner-friendly experience.
                            </p>
                            <p className="text-gray-600 leading-relaxed">
                                Today, we serve thousands of customers worldwide, but our core values remain the same. We believe in transparency, reliability, and putting our customers first.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default About;
import React, { useState } from 'react';
import emailjs from '@emailjs/browser';
import { useContent } from '../context/ContentContext';

const Contact: React.FC = () => {
    const { content } = useContent();
    const data = content.contact;
    
    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        email: '',
        message: ''
    });
    const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
    const [errorMessage, setErrorMessage] = useState('');

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setStatus('submitting');
        setErrorMessage('');

        // --- EMAILJS CONFIGURATION ---
        const SERVICE_ID = "service_gzmmr0s"; 
        const TEMPLATE_ID = "template_fityrcm";        // Admin Notification Template
        const AUTO_REPLY_TEMPLATE_ID = "template_bqkshub"; // Auto-Reply Template
        const PUBLIC_KEY = "nDXUUY3fmHYYt6_nT"; 

        // 1. Params for the email sent to Eccohost Support (Admin)
        // Updated to match the template variables: {{name}}, {{email}}, {{message}}, {{time}}
        const templateParams = {
            name: `${formData.firstName} ${formData.lastName}`, // Maps to {{name}}
            email: formData.email,                               // Maps to {{email}}
            message: formData.message,                           // Maps to {{message}}
            time: new Date().toLocaleString(),                   // Maps to {{time}}
            reply_to: formData.email
        };

        // 2. Params for the auto-reply sent to the User
        const autoReplyParams = {
            to_name: `${formData.firstName} ${formData.lastName}`,
            to_email: formData.email,      
            user_email: formData.email,    
            message: formData.message,     
            reply_to: "support@eccohost.com" 
        };

        try {
            // Send Admin Notification First
            await emailjs.send(SERVICE_ID, TEMPLATE_ID, templateParams, PUBLIC_KEY);

            // Attempt Auto-Reply (Best Effort)
            try {
                await emailjs.send(SERVICE_ID, AUTO_REPLY_TEMPLATE_ID, autoReplyParams, PUBLIC_KEY);
            } catch (autoReplyError) {
                console.warn("Auto-reply failed to send (non-critical):", autoReplyError);
            }

            setStatus('success');
            setFormData({ firstName: '', lastName: '', email: '', message: '' });
            setTimeout(() => setStatus('idle'), 8000);
        } catch (error: any) {
            console.error("EmailJS Main Error:", error);
            setStatus('error');
            // Generic user-facing error to avoid transitive disclosure
            setErrorMessage("Failed to send message. Please check your connection and try again later.");
        }
    };

    return (
        <div>
            {/* Header Section */}
            <div className="bg-secondary text-white py-20">
                <div className="container mx-auto px-4 text-center">
                    <h1 className="text-4xl md:text-5xl font-bold mb-4">{data.header.title}</h1>
                    <p className="text-xl text-gray-400 max-w-2xl mx-auto">{data.header.subtitle}</p>
                </div>
            </div>

            <div className="container mx-auto px-4 py-20 -mt-10 relative z-10">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 bg-white rounded-3xl shadow-xl p-8 lg:p-12 border border-gray-100">
                    <div>
                        <h2 className="text-3xl font-bold mb-6 text-gray-800">{data.info.title}</h2>
                        <p className="text-gray-600 mb-8 text-lg">{data.info.subtitle}</p>
                        
                        <div className="space-y-8">
                            {data.info.details.map((item: any, idx: number) => (
                                <div key={idx} className="flex items-start">
                                    <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center text-primary mr-6 text-xl flex-shrink-0">
                                        <i className={`fas fa-${item.icon}`}></i>
                                    </div>
                                    <div>
                                        <h4 className="font-bold text-lg mb-1">{item.title}</h4>
                                        <p className="text-gray-500">{item.text}</p>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="mt-12">
                            <h4 className="font-bold text-lg mb-4">{data.info.socialTitle}</h4>
                            <div className="flex space-x-4">
                                {data.info.socialLinks.map((link: any, idx: number) => (
                                    <a href={link.url} key={idx} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 hover:bg-primary hover:text-white transition-all">
                                        <i className={`fab fa-${link.icon}`}></i>
                                    </a>
                                ))}
                            </div>
                        </div>
                    </div>
                    
                    <div className="bg-gray-50 p-8 rounded-2xl">
                        {status === 'success' ? (
                            <div className="h-full flex flex-col items-center justify-center text-center p-6 animate-fade-in">
                                <div className="w-20 h-20 bg-green-100 text-green-500 rounded-full flex items-center justify-center text-3xl mb-4">
                                    <i className="fas fa-check"></i>
                                </div>
                                <h3 className="text-2xl font-bold text-gray-800 mb-2">Message Sent!</h3>
                                <p className="text-gray-600">Thank you for contacting us. We have received your message and will respond shortly.</p>
                                <button 
                                    onClick={() => setStatus('idle')}
                                    className="mt-6 text-primary font-bold hover:underline"
                                >
                                    Send another message
                                </button>
                            </div>
                        ) : (
                            <form className="space-y-6" onSubmit={handleSubmit}>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-sm font-bold mb-2 text-gray-700">First Name</label>
                                        <input 
                                            type="text" 
                                            name="firstName"
                                            value={formData.firstName}
                                            onChange={handleChange}
                                            required
                                            className="w-full bg-white border border-gray-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all" 
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-bold mb-2 text-gray-700">Last Name</label>
                                        <input 
                                            type="text" 
                                            name="lastName"
                                            value={formData.lastName}
                                            onChange={handleChange}
                                            required
                                            className="w-full bg-white border border-gray-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all" 
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-sm font-bold mb-2 text-gray-700">Email</label>
                                    <input 
                                        type="email" 
                                        name="email"
                                        value={formData.email}
                                        onChange={handleChange}
                                        required
                                        className="w-full bg-white border border-gray-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all" 
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-bold mb-2 text-gray-700">Message</label>
                                    <textarea 
                                        name="message"
                                        value={formData.message}
                                        onChange={handleChange}
                                        required
                                        className="w-full bg-white border border-gray-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all h-32"
                                    ></textarea>
                                </div>
                                
                                {status === 'error' && (
                                    <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm text-center">
                                        {errorMessage}
                                    </div>
                                )}

                                <button 
                                    type="submit" 
                                    disabled={status === 'submitting'}
                                    className={`w-full bg-primary text-white font-bold py-4 rounded-xl hover:bg-primaryDark transition-all shadow-lg hover:shadow-xl transform hover:-translate-y-1 ${status === 'submitting' ? 'opacity-75 cursor-not-allowed' : ''}`}
                                >
                                    {status === 'submitting' ? (
                                        <span><i className="fas fa-spinner fa-spin mr-2"></i> Sending...</span>
                                    ) : (
                                        'Send Message'
                                    )}
                                </button>
                            </form>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Contact;
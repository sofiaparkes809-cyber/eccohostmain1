import React, { useState, useEffect, useRef } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useContent } from '../context/ContentContext';
import { useCurrency } from '../context/CurrencyContext';
import { useChat } from '../context/ChatContext';
import { useCart } from '../context/CartContext';
import Chatbot from './Chatbot';
import CartDrawer from './CartDrawer';
import { MenuItem, SubMenuItem, FooterColumn, SocialLink } from '../types';
import { auth } from '../firebaseConfig';
import { onAuthStateChanged, signOut } from 'firebase/auth';

const Layout: React.FC = () => {
    const [isScrolled, setIsScrolled] = useState(false);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [authUser, setAuthUser] = useState<{ email: string; displayName: string | null } | null>(null);
    const [userMenuOpen, setUserMenuOpen] = useState(false);
    const [navLogoError, setNavLogoError] = useState(false);
    const [footerLogoError, setFooterLogoError] = useState(false);
    const userMenuRef = useRef<HTMLDivElement>(null);
    const location = useLocation();
    const navigate = useNavigate();

    // Connect to CMS Data, Currency, Chat, and Cart
    const { content, isLoaded } = useContent();
    const { currency, setCurrency, convertPrice } = useCurrency();
    const { toggleChat, setIsOpen: setChatOpen } = useChat();
    const { itemCount, openCart } = useCart();
    const globalData = content.global;
    const navData = globalData.navigation;
    const footerData = globalData.footer;
    const notification = globalData.notificationBar;

    // Firebase auth state
    useEffect(() => {
        const unsub = onAuthStateChanged(auth, user => {
            if (user) {
                setAuthUser({ email: user.email || '', displayName: user.displayName });
            } else {
                setAuthUser(null);
            }
        });
        return () => unsub();
    }, []);

    // Close user dropdown when clicking outside
    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
                setUserMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const handleSignOut = async () => {
        try {
            await signOut(auth);
            setUserMenuOpen(false);
            navigate('/');
        } catch (_) {}
    };

    // Derive a short display name from email or displayName
    const userFirstName = authUser
        ? (authUser.displayName?.split(' ')[0]) || authUser.email.split('@')[0]
        : null;

    // Reset mobile menu on route change
    useEffect(() => {
        setMobileMenuOpen(false);
    }, [location]);

    // Handle scroll effect
    useEffect(() => {
        const handleScroll = () => {
            if (window.scrollY > 50) {
                setIsScrolled(true);
            } else {
                setIsScrolled(false);
            }
        };

        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    // Check Notification Expiration
    const showNotification = notification?.show && 
        (!notification.expiryDate || new Date(notification.expiryDate) > new Date());

    const navLinkClass = "text-white hover:text-primary transition-all duration-300 font-medium cursor-pointer flex items-center";
    const dropdownItemClass = "flex items-center p-3 hover:bg-gray-50 rounded-xl transition-all";

    // Common currencies for the selector
    const commonCurrencies = ['PKR', 'USD', 'GBP', 'EUR', 'AED', 'CAD', 'AUD'];

    // Helper to render icon classes correctly
    const getIconClass = (iconName: string) => {
        if (!iconName) return '';
        if (iconName.includes(' ')) return iconName; 
        return `fas fa-${iconName}`; 
    };

    return (
        <div className="flex flex-col min-h-screen">
            {/* Notification Bar — hidden until Firebase content is confirmed (prevents stale flash) */}
            {showNotification && (
                <div 
                    className={`relative z-[70] text-white py-2 px-4 text-center text-sm font-medium transition-opacity duration-200 ${isLoaded ? 'opacity-100' : 'opacity-0'}`}
                    style={{ backgroundColor: notification.backgroundColor || '#41D067' }}
                >
                    <div className="container mx-auto flex justify-center items-center gap-2 flex-wrap">
                        <span>{notification.text}</span>
                        {notification.linkUrl && (
                             <Link to={notification.linkUrl} className="underline hover:text-white/80 font-bold">
                                {notification.linkText || "Learn More"}
                             </Link>
                        )}
                        {notification.expiryDate && (
                            <span className="text-xs bg-white/20 px-2 py-0.5 rounded ml-2 hidden sm:inline-block" title={`Expires: ${new Date(notification.expiryDate).toLocaleString()}`}>
                                <i className="fas fa-clock mr-1"></i> Limited Time
                            </span>
                        )}
                    </div>
                </div>
            )}

            {/* Top Bar - Added relative and z-[60] to sit above sticky header */}
            <div className="relative z-[60] bg-gradient-to-r from-gray-900 to-secondary text-white py-2 text-sm border-b border-white/5">
                <div className="container mx-auto px-4">
                    <div className="flex flex-col md:flex-row justify-between items-center">
                        <div className="flex flex-wrap gap-4 mb-2 md:mb-0 justify-center md:justify-start items-center">
                            <a href={`tel:${globalData.topBar.phone}`} className="hover:text-primary transition-all duration-300">
                                <span className="fas fa-phone mr-1"></span> {globalData.topBar.phone}
                            </a>
                            <span className="hidden md:inline text-gray-600">|</span>
                            {/* Live Chat Trigger */}
                            <button 
                                onClick={() => setChatOpen(true)}
                                className="hover:text-primary transition-all duration-300 focus:outline-none"
                            >
                                <span className="fas fa-comments mr-1"></span> {globalData.topBar.whatsapp}
                            </button>
                            <span className="hidden md:inline text-gray-600">|</span>
                            {/* Currency Selector */}
                            <div className="relative group inline-block">
                                <button className="flex items-center hover:text-primary transition-colors text-xs bg-white/10 px-2 py-1 rounded">
                                    <span className="font-bold mr-1">{currency.code}</span>
                                    <i className="fas fa-chevron-down text-[10px]"></i>
                                </button>
                                <div className="absolute hidden group-hover:block left-0 pt-2 w-24 z-50">
                                    <div className="bg-white text-gray-800 rounded shadow-xl py-1 border border-gray-200">
                                        {commonCurrencies.map(code => (
                                            <button 
                                                key={code}
                                                onClick={() => setCurrency(code)}
                                                className={`block w-full text-left px-3 py-1 text-xs hover:bg-gray-100 ${currency.code === code ? 'font-bold text-primary' : ''}`}
                                            >
                                                {code}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="flex space-x-4 items-center">
                            {authUser ? (
                                <div className="relative" ref={userMenuRef}>
                                    <button
                                        onClick={() => setUserMenuOpen(o => !o)}
                                        className="flex items-center gap-2 hover:text-primary transition-colors focus:outline-none"
                                    >
                                        <span className="w-6 h-6 rounded-full bg-primary/30 flex items-center justify-center text-[11px] font-bold text-primary uppercase">
                                            {userFirstName?.[0] || '?'}
                                        </span>
                                        <span className="text-sm font-medium">{userFirstName}</span>
                                        <i className={`fas fa-chevron-down text-[10px] transition-transform ${userMenuOpen ? 'rotate-180' : ''}`}></i>
                                    </button>
                                    {userMenuOpen && (
                                        <div className="absolute right-0 top-full mt-2 w-48 bg-white text-gray-800 rounded-xl shadow-2xl border border-gray-100 overflow-hidden z-50">
                                            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50">
                                                <p className="text-xs font-bold text-gray-900 truncate">{userFirstName}</p>
                                                <p className="text-[11px] text-gray-500 truncate">{authUser.email}</p>
                                            </div>
                                            <Link
                                                to="/client-area"
                                                onClick={() => setUserMenuOpen(false)}
                                                className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 text-sm font-medium text-gray-700 transition-colors"
                                            >
                                                <i className="fas fa-th-large text-primary text-xs w-4 text-center"></i>
                                                Dashboard
                                            </Link>
                                            <button
                                                onClick={handleSignOut}
                                                className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-red-50 text-sm font-medium text-red-600 transition-colors"
                                            >
                                                <i className="fas fa-sign-out-alt text-xs w-4 text-center"></i>
                                                Sign Out
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <>
                                    <Link to="/client-area" className="hover:text-primary transition-all duration-300">
                                        <span className="fas fa-user mr-1"></span> {globalData.topBar.loginText}
                                    </Link>
                                    <Link to="/client-area?mode=register" className="hover:text-primary transition-all duration-300">
                                        <span className="fas fa-lock mr-1"></span> {globalData.topBar.registerText}
                                    </Link>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Header & Navigation */}
            <header className={`sticky top-0 z-50 transition-all duration-300 ${isScrolled ? 'bg-secondary/95 backdrop-blur-md shadow-lg py-3' : 'bg-secondary py-4'}`}>
                <div className="container mx-auto px-4 flex justify-between items-center">
                    <div className="flex items-center">
                        <Link to="/" className="flex items-center">
                            <img
                                src={navData.logoUrl && !navLogoError ? navData.logoUrl : '/logo.png'}
                                alt={navData.logoText}
                                className="h-10 md:h-12 w-auto object-contain"
                                onError={() => setNavLogoError(true)}
                            />
                        </Link>
                    </div>

                    {/* Desktop Navigation */}
                    <nav className="hidden md:flex space-x-8 items-center">
                        {navData.mainMenu && navData.mainMenu.map((item: MenuItem, idx: number) => {
                            if (item.type === 'link') {
                                return (
                                    <Link key={idx} to={item.url || '/'} className={navLinkClass}>
                                        {item.label}
                                    </Link>
                                );
                            } else if (item.type === 'dropdown') {
                                const isWide = item.columns && item.columns > 1;
                                const widthClass = isWide ? 'w-96' : 'w-64';
                                const gridClass = isWide ? 'grid grid-cols-2 gap-2' : '';

                                return (
                                    <div key={idx} className="group relative">
                                        <button className={`${navLinkClass} focus:outline-none`}>
                                            {item.label} <i className="fas fa-chevron-down ml-1 text-xs opacity-70"></i>
                                        </button>
                                        <div className={`absolute hidden group-hover:block left-0 pt-4 ${widthClass} z-50`}>
                                            <div className={`bg-white text-gray-800 rounded-xl shadow-2xl p-4 border border-gray-100 ${gridClass}`}>
                                                {item.children?.map((child: SubMenuItem, cIdx: number) => (
                                                    <Link key={cIdx} to={child.url} className={dropdownItemClass}>
                                                        {child.icon && (
                                                            <i className={`${getIconClass(child.icon)} text-primary mr-3 ${isWide ? 'text-xl' : ''}`}></i>
                                                        )}
                                                        <div>
                                                            <div className="font-medium text-sm">{child.text}</div>
                                                            {child.desc && (
                                                                <div className="text-xs text-gray-500">
                                                                    {child.desc} 
                                                                    {child.priceText && <strong> {convertPrice(child.priceText)}</strong>}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </Link>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                );
                            }
                            return null;
                        })}
                    </nav>

                    <div className="flex items-center space-x-3">
                        {/* Cart Icon */}
                        <button
                            onClick={openCart}
                            className="relative w-10 h-10 flex items-center justify-center text-white hover:text-primary hover:bg-white/10 rounded-xl transition-all duration-200"
                            aria-label="Shopping cart"
                        >
                            <i className="fas fa-shopping-cart text-lg"></i>
                            {itemCount > 0 && (
                                <span className="absolute -top-1 -right-1 bg-primary text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center shadow-md">
                                    {itemCount > 9 ? '9+' : itemCount}
                                </span>
                            )}
                        </button>
                        {authUser ? (
                            <Link
                                to="/client-area"
                                className="hidden md:flex items-center gap-2 bg-primary hover:bg-primaryDark text-white px-5 py-2.5 rounded-xl transition-all duration-300 font-medium shadow-lg hover:shadow-xl hover:-translate-y-0.5"
                            >
                                <span className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-[10px] font-bold uppercase">
                                    {userFirstName?.[0] || '?'}
                                </span>
                                Dashboard
                            </Link>
                        ) : (
                            <Link
                                to="/client-area"
                                className="hidden md:block bg-primary hover:bg-primaryDark text-white px-5 py-2.5 rounded-xl transition-all duration-300 font-medium shadow-lg hover:shadow-xl hover:-translate-y-0.5"
                            >
                                {navData.clientAreaBtn?.text || "Client Area"}
                            </Link>
                        )}
                        <button 
                            className="md:hidden text-white text-2xl focus:outline-none"
                            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                        >
                            <i className={`fas ${mobileMenuOpen ? 'fa-times' : 'fa-bars'}`}></i>
                        </button>
                    </div>
                </div>

                {/* Mobile Menu */}
                <div className={`md:hidden bg-secondary border-t border-gray-800 overflow-hidden transition-all duration-300 ${mobileMenuOpen ? 'max-h-screen py-4' : 'max-h-0'}`}>
                    <div className="container mx-auto px-4 flex flex-col space-y-2">
                        {navData.mainMenu && navData.mainMenu.map((item: MenuItem, idx: number) => {
                            if (item.type === 'link') {
                                return (
                                    <Link key={idx} to={item.url || '/'} className="text-white hover:text-primary py-2 flex items-center">
                                        <i className="fas fa-chevron-right w-8 text-center text-xs"></i> {item.label}
                                    </Link>
                                );
                            } else {
                                return (
                                    <div key={idx}>
                                        <div className="border-t border-gray-800 my-2"></div>
                                        <span className="text-gray-500 text-xs font-bold uppercase tracking-wider pl-8">{item.label}</span>
                                        {item.children?.map((child: SubMenuItem, cIdx: number) => (
                                            <Link key={cIdx} to={child.url} className="text-white hover:text-primary py-2 pl-4 flex items-center">
                                                <i className={`${getIconClass(child.icon || 'chevron-right')} w-8 text-center`}></i> {child.text}
                                            </Link>
                                        ))}
                                    </div>
                                );
                            }
                        })}

                        {/* Mobile Login / Register / Dashboard */}
                        <div className="border-t border-gray-800 my-2 pt-2">
                            {authUser ? (
                                <div className="space-y-2">
                                    <div className="flex items-center gap-3 px-2 py-2 bg-white/5 rounded-lg">
                                        <span className="w-8 h-8 rounded-full bg-primary/30 flex items-center justify-center text-sm font-bold text-primary uppercase flex-shrink-0">
                                            {userFirstName?.[0] || '?'}
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-white text-sm font-semibold truncate">{userFirstName}</p>
                                            <p className="text-gray-400 text-xs truncate">{authUser.email}</p>
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        <Link to="/client-area" className="flex-1 text-center py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primaryDark transition-colors">
                                            <i className="fas fa-th-large mr-1.5"></i> Dashboard
                                        </Link>
                                        <button onClick={handleSignOut} className="flex-1 text-center py-2 bg-white/10 text-white rounded-lg text-sm font-medium hover:bg-red-500/20 hover:text-red-300 transition-colors">
                                            <i className="fas fa-sign-out-alt mr-1.5"></i> Sign Out
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className="flex gap-2">
                                    <Link to="/client-area" className="flex-1 text-center py-2 bg-white/10 text-white rounded-lg text-sm font-medium hover:bg-white/20 transition-colors">
                                        <span className="fas fa-user mr-1.5"></span> {globalData.topBar.loginText || 'Login'}
                                    </Link>
                                    <Link to="/client-area?mode=register" className="flex-1 text-center py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primaryDark transition-colors">
                                        <span className="fas fa-user-plus mr-1.5"></span> {globalData.topBar.registerText || 'Register'}
                                    </Link>
                                </div>
                            )}
                        </div>

                        {/* Mobile Currency Selector */}
                        <div className="border-t border-gray-800 my-2 pt-2">
                             <span className="text-gray-500 text-xs font-bold uppercase tracking-wider pl-8 block mb-2">Currency</span>
                             <div className="flex flex-wrap gap-2 pl-8">
                                {commonCurrencies.map(code => (
                                    <button 
                                        key={code}
                                        onClick={() => setCurrency(code)}
                                        className={`px-3 py-1 rounded text-xs border ${currency.code === code ? 'bg-primary border-primary text-white' : 'border-gray-600 text-gray-400'}`}
                                    >
                                        {code}
                                    </button>
                                ))}
                             </div>
                        </div>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-grow">
                <Outlet />
            </main>

            {/* Cart Drawer */}
            <CartDrawer />

            {/* Chatbot & WhatsApp */}
            <Chatbot />
            <a 
                href="https://wa.me/923130162757" 
                target="_blank" 
                rel="noopener noreferrer"
                className="fixed bottom-6 left-6 z-[100] w-16 h-16 bg-[#25D366] text-white rounded-full shadow-lg hover:shadow-xl hover:scale-110 transition-all duration-300 flex items-center justify-center text-3xl"
                aria-label="Chat on WhatsApp"
            >
                <i className="fab fa-whatsapp"></i>
            </a>

            {/* Footer */}
            <footer className="bg-secondary text-white py-16 border-t border-white/5">
                <div className="container mx-auto px-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
                        {/* Company Info */}
                        <div>
                            <div className="flex items-center mb-6">
                                <img
                                    src={footerData.logoUrl && !footerLogoError ? footerData.logoUrl : '/logo.png'}
                                    alt={footerData.logoText || 'Eccohost'}
                                    className="h-10 w-auto object-contain"
                                    onError={() => setFooterLogoError(true)}
                                />
                            </div>
                            <p className="text-gray-400 mb-6 leading-relaxed">{footerData.companyDesc}</p>
                            <div className="flex space-x-4">
                                {footerData.socialLinks && footerData.socialLinks.map((link: SocialLink, idx: number) => (
                                    <a key={idx} href={link.url} className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center text-gray-400 hover:text-white hover:bg-primary transition-all duration-300">
                                        <i className={`fab fa-${link.icon}`}></i>
                                    </a>
                                ))}
                            </div>
                        </div>
                        
                        {/* Dynamic Columns (Services, Support, etc.) */}
                        {footerData.columns && footerData.columns.map((col: FooterColumn, cIdx: number) => (
                            <div key={cIdx}>
                                <h3 className="text-lg font-bold mb-6 border-b border-primary/30 inline-block pb-2">{col.title}</h3>
                                <ul className="space-y-3">
                                    {col.links.map((link, lIdx) => (
                                        <li key={lIdx}>
                                            {link.url.startsWith('http') ? (
                                                <a href={link.url} className="text-gray-400 hover:text-primary transition-all duration-300 flex items-center group">
                                                    <i className="fas fa-chevron-right text-xs mr-2 text-primary opacity-0 group-hover:opacity-100 transition-opacity"></i>
                                                    <span className="group-hover:translate-x-1 transition-transform">{link.text}</span>
                                                </a>
                                            ) : (
                                                <Link to={link.url} className="text-gray-400 hover:text-primary transition-all duration-300 flex items-center group">
                                                    <i className="fas fa-chevron-right text-xs mr-2 text-primary opacity-0 group-hover:opacity-100 transition-opacity"></i>
                                                    <span className="group-hover:translate-x-1 transition-transform">{link.text}</span>
                                                </Link>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                        
                        {/* Contact & Newsletter */}
                        <div>
                            <h3 className="text-lg font-bold mb-6 border-b border-primary/30 inline-block pb-2">Contact</h3>
                            <ul className="space-y-4">
                                <li className="flex items-start group">
                                    <i className="fas fa-map-marker-alt text-primary mr-3 mt-1 group-hover:animate-bounce"></i>
                                    <span className="text-gray-400">{footerData.address}</span>
                                </li>
                                <li className="flex items-center group">
                                    <i className="fas fa-phone text-primary mr-3 group-hover:rotate-12 transition-transform"></i>
                                    <span className="text-gray-400">{footerData.phone}</span>
                                </li>
                                <li className="flex items-center group">
                                    <i className="fas fa-envelope text-primary mr-3 group-hover:scale-110 transition-transform"></i>
                                    <span className="text-gray-400">{footerData.email}</span>
                                </li>
                            </ul>
                            
                            <div className="mt-6 bg-white/5 border border-white/10 rounded-xl p-4">
                                <h4 className="font-bold mb-2 text-sm">Newsletter</h4>
                                <div className="flex">
                                    <input type="email" placeholder="Email address" className="w-full bg-gray-900 border border-gray-700 rounded-l-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-primary" />
                                    <button className="bg-primary hover:bg-primaryDark text-white px-3 rounded-r-lg transition-all duration-300">
                                        <i className="fas fa-paper-plane"></i>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    
                    <div className="border-t border-gray-800 mt-12 pt-8 text-center text-gray-500 text-sm">
                        <p>{footerData.copyright} | <a href="#" className="hover:text-primary">Privacy Policy</a> | <a href="#" className="hover:text-primary">Terms of Service</a></p>
                    </div>
                </div>
            </footer>
        </div>
    );
};

export default Layout;
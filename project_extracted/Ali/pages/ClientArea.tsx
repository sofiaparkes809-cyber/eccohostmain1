import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { auth, db } from '../firebaseConfig';
import {
    onAuthStateChanged,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
    sendEmailVerification,
    User,
} from 'firebase/auth';
import { ref, onValue, set } from 'firebase/database';
import { logUserIp, getClientIp } from '../utils/ipLogger';
import { Client, HostingService, Invoice, SupportTicket, Domain } from '../types';
import ClientDashboard from '../components/client/ClientDashboard';
import ClientServices from '../components/client/ClientServices';
import ClientInvoices from '../components/client/ClientInvoices';
import ClientTickets from '../components/client/ClientTickets';
import ClientDomains from '../components/client/ClientDomains';
import ClientProfile from '../components/client/ClientProfile';

type Tab = 'dashboard' | 'services' | 'invoices' | 'tickets' | 'domains' | 'profile';

const NAV: { id: Tab; label: string; icon: string; badge?: (s: any) => number }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: 'fa-th-large' },
    { id: 'services', label: 'My Services', icon: 'fa-server' },
    { id: 'invoices', label: 'Invoices', icon: 'fa-file-invoice-dollar', badge: (invoices: Invoice[]) => invoices.filter(i => i.status === 'unpaid' || i.status === 'overdue').length },
    { id: 'tickets', label: 'Support', icon: 'fa-headset', badge: (tickets: SupportTicket[]) => tickets.filter(t => t.status === 'open' || t.status === 'customer-reply').length },
    { id: 'domains', label: 'Domains', icon: 'fa-globe' },
    { id: 'profile', label: 'My Profile', icon: 'fa-user-circle' },
];

const ClientArea: React.FC = () => {
    const [user, setUser] = useState<User | null>(null);
    const [authLoading, setAuthLoading] = useState(true);

    const [allClients, setAllClients] = useState<Client[]>([]);
    const [allServices, setAllServices] = useState<HostingService[]>([]);
    const [allInvoices, setAllInvoices] = useState<Invoice[]>([]);
    const [allTickets, setAllTickets] = useState<SupportTicket[]>([]);
    const [allDomains, setAllDomains] = useState<Domain[]>([]);
    const [dataLoading, setDataLoading] = useState(false);

    const [clientOverride, setClientOverride] = useState<Client | null>(null);

    const [activeTab, setActiveTab] = useState<Tab>('dashboard');
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [profileOpen, setProfileOpen] = useState(false);

    const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [name, setName] = useState('');
    const [authError, setAuthError] = useState('');
    const [authSuccess, setAuthSuccess] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [showPw, setShowPw] = useState(false);
    const [currentIp, setCurrentIp] = useState<string>('');
    const [ipNoticeVisible, setIpNoticeVisible] = useState(true);
    const [justVerified, setJustVerified] = useState(false);
    const [verifyBannerDismissed, setVerifyBannerDismissed] = useState(false);
    const [resendingVerification, setResendingVerification] = useState(false);
    const [resendCooldown, setResendCooldown] = useState(0);

    const profileRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const unsub = onAuthStateChanged(auth, u => {
            setUser(u);
            setAuthLoading(false);
            if (u && u.emailVerified) {
                const key = `ev_${u.uid}`;
                if (localStorage.getItem(key) === 'pending') {
                    localStorage.setItem(key, 'verified');
                    setJustVerified(true);
                    setTimeout(() => setJustVerified(false), 8000);
                }
            }
        });
        return unsub;
    }, []);

    useEffect(() => {
        if (!user || user.emailVerified) return;
        const key = `ev_${user.uid}`;
        if (!localStorage.getItem(key)) localStorage.setItem(key, 'pending');
        const interval = setInterval(async () => {
            try {
                await user.reload();
                const fresh = auth.currentUser;
                if (fresh?.emailVerified) {
                    const k = `ev_${fresh.uid}`;
                    if (localStorage.getItem(k) === 'pending') {
                        localStorage.setItem(k, 'verified');
                        setJustVerified(true);
                        setTimeout(() => setJustVerified(false), 8000);
                    }
                    setUser({ ...fresh });
                    clearInterval(interval);
                }
            } catch (_) {}
        }, 5000);
        return () => clearInterval(interval);
    }, [user]);

    useEffect(() => {
        if (resendCooldown <= 0) return;
        const t = setInterval(() => setResendCooldown(c => c - 1), 1000);
        return () => clearInterval(t);
    }, [resendCooldown]);

    useEffect(() => {
        if (!user) {
            setAllClients([]); setAllServices([]); setAllInvoices([]); setAllTickets([]); setAllDomains([]);
            setClientOverride(null);
            return;
        }
        setDataLoading(true);
        let resolved = 0;
        const tryDone = () => { resolved++; if (resolved >= 5) setDataLoading(false); };
        const timeout = setTimeout(() => setDataLoading(false), 10000);

        const u1 = onValue(ref(db, 'adminData/clients'), snap => {
            setAllClients(snap.exists() ? Object.values(snap.val() as Record<string, Client>) : []);
            tryDone();
        }, () => tryDone());

        const u2 = onValue(ref(db, 'adminData/services'), snap => {
            setAllServices(snap.exists() ? Object.values(snap.val() as Record<string, HostingService>) : []);
            tryDone();
        }, () => tryDone());

        const u3 = onValue(ref(db, 'adminData/invoices'), snap => {
            setAllInvoices(snap.exists() ? Object.values(snap.val() as Record<string, Invoice>) : []);
            tryDone();
        }, () => tryDone());

        const u4 = onValue(ref(db, 'adminData/tickets'), snap => {
            setAllTickets(snap.exists() ? Object.values(snap.val() as Record<string, SupportTicket>) : []);
            tryDone();
        }, () => tryDone());

        const u5 = onValue(ref(db, 'adminData/domains'), snap => {
            setAllDomains(snap.exists() ? Object.values(snap.val() as Record<string, Domain>) : []);
            tryDone();
        }, () => tryDone());

        return () => { clearTimeout(timeout); u1(); u2(); u3(); u4(); u5(); };
    }, [user]);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const myClient = clientOverride || allClients.find(c => c.email.toLowerCase() === (user?.email || '').toLowerCase()) || null;
    const myServices = myClient ? allServices.filter(s => s.clientId === myClient.id) : [];
    const myInvoices = myClient ? allInvoices.filter(i => i.clientId === myClient.id) : [];
    const myTickets = allTickets.filter(t => t.clientEmail.toLowerCase() === (user?.email || '').toLowerCase());
    const myDomains = myClient ? allDomains.filter(d => d.clientId === myClient.id) : [];

    useEffect(() => {
        if (user) {
            getClientIp().then(ip => { if (ip && ip !== 'unknown') setCurrentIp(ip); });
        }
    }, [user]);

    const handleAuth = async (e: React.FormEvent) => {
        e.preventDefault();
        setAuthError('');
        setAuthSuccess('');
        setSubmitting(true);

        if (mode === 'forgot') {
            try {
                const r = await fetch('/api/email/forgot-password', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email }),
                });
                const data = await r.json();
                if (!data.success) throw new Error(data.error || 'Failed to send reset email.');
                setAuthSuccess('Password reset email sent! Check your inbox (and spam folder).');
            } catch (err: any) {
                setAuthError(err.message || 'Failed to send reset email. Please try again.');
            } finally {
                setSubmitting(false);
            }
            return;
        }

        try {
            if (mode === 'login') {
                const cred = await signInWithEmailAndPassword(auth, email, password);
                logUserIp(cred.user.uid).then(ip => { if (ip && ip !== 'unknown') setCurrentIp(ip); });
            } else {
                if (!name.trim()) { setAuthError('Please enter your full name.'); setSubmitting(false); return; }
                const cred = await createUserWithEmailAndPassword(auth, email, password);
                const existingRecord = allClients.find(c => c.email.toLowerCase() === email.toLowerCase());
                if (!existingRecord) {
                    const id = `client_${cred.user.uid}`;
                    const newClient: Client = {
                        id, name: name.trim(), email: email.toLowerCase(),
                        phone: '', company: '', address: '', city: '', country: '',
                        status: 'active', createdAt: Date.now(),
                    };
                    await set(ref(db, `adminData/clients/${id}`), newClient);
                }
                fetch('/api/email/send-verification', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ uid: cred.user.uid, name: name.trim(), email: email.toLowerCase() }),
                }).catch(() => {});
                fetch('/api/email/welcome', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: name.trim(), email: email.toLowerCase() }),
                }).catch(() => {});
            }
        } catch (err: any) {
            const msgs: Record<string, string> = {
                'auth/user-not-found': 'No account found with this email.',
                'auth/wrong-password': 'Incorrect password. Please try again.',
                'auth/invalid-credential': 'Invalid email or password.',
                'auth/email-already-in-use': 'An account with this email already exists.',
                'auth/weak-password': 'Password must be at least 6 characters.',
                'auth/invalid-email': 'Please enter a valid email address.',
                'auth/too-many-requests': 'Too many attempts. Please wait and try again.',
            };
            setAuthError(msgs[err.code] || err.message || 'Something went wrong. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleResendVerification = async () => {
        if (!auth.currentUser || resendCooldown > 0) return;
        setResendingVerification(true);
        try {
            await sendEmailVerification(auth.currentUser);
            setResendCooldown(60);
        } catch (_) {}
        setResendingVerification(false);
    };

    const handleSignOut = async () => {
        await signOut(auth);
        setActiveTab('dashboard');
        setProfileOpen(false);
    };

    const getBadge = (nav: typeof NAV[0]) => {
        if (!nav.badge) return 0;
        if (nav.id === 'invoices') return nav.badge(myInvoices);
        if (nav.id === 'tickets') return nav.badge(myTickets);
        return 0;
    };

    if (authLoading) return (
        <div className="min-h-screen bg-gray-50 flex items-center justify-center">
            <div className="flex flex-col items-center gap-3">
                <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
                <p className="text-gray-500 text-sm font-medium">Loading...</p>
            </div>
        </div>
    );

    if (!user) return (
        <div className="min-h-screen bg-gradient-to-br from-secondary via-secondary to-secondary/90 flex items-center justify-center p-4">
            <div className="w-full max-w-md">
                <div className="text-center mb-8">
                    <Link to="/" className="inline-flex items-center gap-2 mb-6">
                        <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shadow-lg">
                            <i className="fas fa-cloud text-white text-lg"></i>
                        </div>
                        <span className="text-2xl font-extrabold text-white">Eccohost</span>
                    </Link>
                    <h1 className="text-3xl font-extrabold text-white">
                        {mode === 'login' ? 'Client Area' : mode === 'register' ? 'Create Account' : 'Reset Password'}
                    </h1>
                    <p className="text-white/60 mt-2">
                        {mode === 'login' ? 'Sign in to manage your services' : mode === 'register' ? 'Join Eccohost today' : 'We\'ll email you a reset link'}
                    </p>
                </div>

                <div className="bg-white rounded-3xl shadow-2xl p-8">
                    {mode !== 'forgot' && (
                        <div className="flex rounded-2xl bg-gray-100 p-1 mb-6">
                            {(['login', 'register'] as const).map(m => (
                                <button key={m} onClick={() => { setMode(m); setAuthError(''); setAuthSuccess(''); }}
                                    className={`flex-1 py-2 rounded-xl text-sm font-bold transition-all ${mode === m ? 'bg-white shadow-sm text-secondary' : 'text-gray-500 hover:text-gray-700'}`}>
                                    {m === 'login' ? 'Sign In' : 'Register'}
                                </button>
                            ))}
                        </div>
                    )}

                    {mode === 'forgot' && (
                        <div className="mb-5">
                            <button onClick={() => { setMode('login'); setAuthError(''); setAuthSuccess(''); }}
                                className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 mb-4">
                                <i className="fas fa-arrow-left text-xs"></i> Back to Sign In
                            </button>
                            <h2 className="text-lg font-bold text-secondary">Reset Your Password</h2>
                            <p className="text-sm text-gray-500 mt-1">Enter your email and we'll send you a reset link.</p>
                        </div>
                    )}

                    <form onSubmit={handleAuth} className="space-y-4">
                        {mode === 'register' && (
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1.5">Full Name</label>
                                <div className="relative">
                                    <i className="fas fa-user absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 text-sm"></i>
                                    <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="John Smith" required
                                        className="w-full border border-gray-200 rounded-xl pl-10 pr-4 py-3 text-sm outline-none focus:border-primary transition-colors" />
                                </div>
                            </div>
                        )}
                        <div>
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1.5">Email Address</label>
                            <div className="relative">
                                <i className="fas fa-envelope absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 text-sm"></i>
                                <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required
                                    className="w-full border border-gray-200 rounded-xl pl-10 pr-4 py-3 text-sm outline-none focus:border-primary transition-colors" />
                            </div>
                        </div>
                        {mode !== 'forgot' && (
                            <div>
                                <div className="flex items-center justify-between mb-1.5">
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wide">Password</label>
                                    {mode === 'login' && (
                                        <button type="button" onClick={() => { setMode('forgot'); setAuthError(''); setAuthSuccess(''); }}
                                            className="text-xs text-primary hover:underline font-medium">
                                            Forgot password?
                                        </button>
                                    )}
                                </div>
                                <div className="relative">
                                    <i className="fas fa-lock absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 text-sm"></i>
                                    <input type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                                        placeholder={mode === 'register' ? 'Min. 6 characters' : 'Your password'} required
                                        className="w-full border border-gray-200 rounded-xl pl-10 pr-11 py-3 text-sm outline-none focus:border-primary transition-colors" />
                                    <button type="button" onClick={() => setShowPw(!showPw)}
                                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                                        <i className={`fas fa-eye${showPw ? '-slash' : ''} text-sm`}></i>
                                    </button>
                                </div>
                            </div>
                        )}

                        {authError && (
                            <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2">
                                <i className="fas fa-exclamation-circle text-red-500 mt-0.5 flex-shrink-0 text-sm"></i>
                                <p className="text-sm text-red-700">{authError}</p>
                            </div>
                        )}

                        {authSuccess && (
                            <div className="bg-green-50 border border-green-200 rounded-xl p-3 flex items-start gap-2">
                                <i className="fas fa-check-circle text-green-500 mt-0.5 flex-shrink-0 text-sm"></i>
                                <p className="text-sm text-green-700">{authSuccess}</p>
                            </div>
                        )}

                        <button type="submit" disabled={submitting}
                            className="w-full bg-primary hover:bg-primaryDark text-white py-3 rounded-xl font-bold text-sm transition-all disabled:opacity-60 flex items-center justify-center gap-2 shadow-sm">
                            {submitting
                                ? <><i className="fas fa-spinner fa-spin"></i> Please wait...</>
                                : mode === 'login' ? 'Sign In to Client Area'
                                : mode === 'register' ? 'Create Account'
                                : 'Send Reset Link'}
                        </button>
                    </form>
                </div>

                <p className="text-center text-white/50 text-sm mt-6">
                    <Link to="/" className="hover:text-white transition-colors flex items-center justify-center gap-1">
                        <i className="fas fa-arrow-left text-xs"></i> Back to Eccohost.com
                    </Link>
                </p>
            </div>
        </div>
    );

    return (
        <div className="min-h-screen bg-gray-50 flex">
            {sidebarOpen && (
                <div className="fixed inset-0 bg-black/50 z-40 lg:hidden" onClick={() => setSidebarOpen(false)}></div>
            )}

            <aside className={`fixed inset-y-0 left-0 z-50 w-64 bg-secondary flex flex-col transition-transform lg:translate-x-0 lg:static lg:z-auto ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
                <div className="flex items-center gap-3 px-6 py-5 border-b border-white/10">
                    <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center flex-shrink-0">
                        <i className="fas fa-cloud text-white text-sm"></i>
                    </div>
                    <div>
                        <p className="font-extrabold text-white text-sm leading-tight">Eccohost</p>
                        <p className="text-white/40 text-xs">Client Portal</p>
                    </div>
                </div>

                <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
                    {NAV.map(item => {
                        const badge = getBadge(item);
                        const active = activeTab === item.id;
                        return (
                            <button key={item.id} onClick={() => { setActiveTab(item.id); setSidebarOpen(false); }}
                                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all ${active ? 'bg-primary text-white shadow-sm' : 'text-white/60 hover:bg-white/10 hover:text-white'}`}>
                                <i className={`fas ${item.icon} w-4 text-center flex-shrink-0`}></i>
                                <span>{item.label}</span>
                                {badge > 0 && (
                                    <span className={`ml-auto text-xs font-bold px-2 py-0.5 rounded-full ${active ? 'bg-white/20 text-white' : 'bg-red-500 text-white'}`}>{badge}</span>
                                )}
                            </button>
                        );
                    })}
                </nav>

                <div className="px-3 py-4 border-t border-white/10">
                    <button onClick={handleSignOut}
                        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold text-white/50 hover:bg-white/10 hover:text-white transition-all">
                        <i className="fas fa-sign-out-alt w-4 text-center"></i>
                        <span>Sign Out</span>
                    </button>
                </div>
            </aside>

            <div className="flex-1 flex flex-col min-w-0">
                <header className="bg-white border-b border-gray-100 shadow-sm sticky top-0 z-30">
                    <div className="flex items-center justify-between px-4 py-3">
                        <div className="flex items-center gap-3">
                            <button onClick={() => setSidebarOpen(!sidebarOpen)} className="lg:hidden text-gray-500 hover:text-gray-700">
                                <i className="fas fa-bars text-lg"></i>
                            </button>
                            <div>
                                <p className="font-bold text-secondary text-sm">{NAV.find(n => n.id === activeTab)?.label}</p>
                                <p className="text-xs text-gray-400 hidden sm:block">Client Area</p>
                            </div>
                        </div>

                        <div className="relative" ref={profileRef}>
                            <button onClick={() => setProfileOpen(!profileOpen)}
                                className="flex items-center gap-2.5 hover:bg-gray-50 rounded-xl px-3 py-2 transition-colors">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-primaryDark flex items-center justify-center text-xs font-bold text-white flex-shrink-0">
                                    {(myClient?.name || user.email || 'C').charAt(0).toUpperCase()}
                                </div>
                                <div className="hidden sm:block text-left">
                                    <p className="text-xs font-bold text-secondary leading-tight">{myClient?.name || user.email?.split('@')[0]}</p>
                                    <p className="text-xs text-gray-400 leading-tight">{user.email}</p>
                                </div>
                                <i className={`fas fa-chevron-${profileOpen ? 'up' : 'down'} text-gray-400 text-xs ml-1`}></i>
                            </button>

                            {profileOpen && (
                                <div className="absolute right-0 top-full mt-2 w-52 bg-white rounded-2xl shadow-xl border border-gray-100 py-2 z-50">
                                    <div className="px-4 py-2 border-b border-gray-100 mb-1">
                                        <p className="text-xs font-bold text-secondary truncate">{myClient?.name || 'Client'}</p>
                                        <p className="text-xs text-gray-400 truncate">{user.email}</p>
                                    </div>
                                    <button onClick={() => { setActiveTab('profile'); setProfileOpen(false); }}
                                        className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 transition-colors">
                                        <i className="fas fa-user-cog w-4 text-center text-gray-400"></i> My Profile
                                    </button>
                                    <button onClick={handleSignOut}
                                        className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors">
                                        <i className="fas fa-sign-out-alt w-4 text-center"></i> Sign Out
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </header>

                <main className="flex-1 overflow-y-auto p-4 sm:p-6">
                    {dataLoading ? (
                        <div className="flex flex-col items-center justify-center h-64 gap-3">
                            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
                            <p className="text-gray-500 text-sm">Loading your account data...</p>
                        </div>
                    ) : (
                        <>
                            {justVerified && (
                                <div className="mb-4 bg-green-50 border border-green-200 rounded-xl px-4 py-3 flex items-start gap-3 text-sm animate-fade-in">
                                    <i className="fas fa-check-circle text-green-500 flex-shrink-0 mt-0.5 text-base"></i>
                                    <div className="flex-1">
                                        <p className="font-semibold text-green-800">Email verified — thank you!</p>
                                        <p className="text-green-700 mt-0.5">Your email address has been confirmed. Your account is fully active.</p>
                                    </div>
                                    <button onClick={() => setJustVerified(false)} className="text-green-400 hover:text-green-600 transition-colors flex-shrink-0">
                                        <i className="fas fa-times text-xs"></i>
                                    </button>
                                </div>
                            )}
                            {user && !user.emailVerified && !verifyBannerDismissed && (
                                <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-start gap-3 text-sm">
                                    <i className="fas fa-envelope text-amber-500 flex-shrink-0 mt-0.5 text-base"></i>
                                    <div className="flex-1">
                                        <p className="font-semibold text-amber-800">Please verify your email address</p>
                                        <p className="text-amber-700 mt-0.5">
                                            We sent a verification link to <span className="font-medium">{user.email}</span>. Check your inbox (and spam folder) and click the link to activate your account.
                                        </p>
                                        <button
                                            onClick={handleResendVerification}
                                            disabled={resendingVerification || resendCooldown > 0}
                                            className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 border border-amber-300 bg-white hover:bg-amber-50 px-3 py-1.5 rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                                        >
                                            {resendingVerification ? (
                                                <><i className="fas fa-spinner fa-spin"></i> Sending…</>
                                            ) : resendCooldown > 0 ? (
                                                <><i className="fas fa-clock"></i> Resend in {resendCooldown}s</>
                                            ) : (
                                                <><i className="fas fa-paper-plane"></i> Resend verification email</>
                                            )}
                                        </button>
                                    </div>
                                    <button onClick={() => setVerifyBannerDismissed(true)} className="text-amber-400 hover:text-amber-600 transition-colors flex-shrink-0">
                                        <i className="fas fa-times text-xs"></i>
                                    </button>
                                </div>
                            )}
                            {ipNoticeVisible && currentIp && currentIp !== 'unknown' && (
                                <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex items-center gap-3 text-sm">
                                    <i className="fas fa-shield-alt text-amber-500 flex-shrink-0"></i>
                                    <p className="text-amber-800 flex-1">
                                        For your security, your IP address <span className="font-mono font-bold text-amber-900">{currentIp}</span> and the time of this login have been recorded.
                                    </p>
                                    <button onClick={() => setIpNoticeVisible(false)} className="text-amber-400 hover:text-amber-600 transition-colors flex-shrink-0">
                                        <i className="fas fa-times text-xs"></i>
                                    </button>
                                </div>
                            )}
                            {!myClient && activeTab !== 'profile' && (
                                <div className="mb-5 bg-blue-50 border border-blue-200 rounded-2xl p-4 flex items-start gap-3">
                                    <i className="fas fa-info-circle text-blue-500 mt-0.5 flex-shrink-0"></i>
                                    <div>
                                        <p className="font-semibold text-blue-800">Account not yet linked</p>
                                        <p className="text-sm text-blue-700 mt-0.5">Your account is set up but no service record was found for your email. Please contact support or wait for your account to be activated by our team.</p>
                                    </div>
                                </div>
                            )}
                            {activeTab === 'dashboard' && <ClientDashboard client={myClient} services={myServices} invoices={myInvoices} tickets={myTickets} domains={myDomains} onTabChange={tab => setActiveTab(tab as Tab)} />}
                            {activeTab === 'services' && <ClientServices services={myServices} loading={false} client={myClient} />}
                            {activeTab === 'invoices' && <ClientInvoices invoices={myInvoices} loading={false} />}
                            {activeTab === 'tickets' && <ClientTickets tickets={myTickets} client={myClient} userEmail={user.email || ''} loading={false} />}
                            {activeTab === 'domains' && <ClientDomains domains={myDomains} loading={false} client={myClient} />}
                            {activeTab === 'profile' && <ClientProfile client={myClient} onUpdate={updated => setClientOverride(updated)} />}
                        </>
                    )}
                </main>
            </div>
        </div>
    );
};

export default ClientArea;

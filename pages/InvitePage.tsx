import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { auth } from '../firebaseConfig';
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    updateProfile,
    sendEmailVerification,
    sendPasswordResetEmail,
} from 'firebase/auth';

type InviteInfo = { email: string; name: string; clientId: string };
type Stage = 'loading' | 'ready' | 'signin' | 'success' | 'error' | 'used' | 'expired';

const InvitePage: React.FC = () => {
    const { token } = useParams<{ token: string }>();
    const navigate = useNavigate();

    const [stage, setStage] = useState<Stage>('loading');
    const [info, setInfo] = useState<InviteInfo | null>(null);
    const [errorMsg, setErrorMsg] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPass, setShowPass] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [resetSent, setResetSent] = useState(false);
    const [resetting, setResetting] = useState(false);

    useEffect(() => {
        if (!token) { setStage('error'); setErrorMsg('Invalid invite link.'); return; }
        fetch(`/api/invite/info?token=${encodeURIComponent(token)}`)
            .then(r => r.json())
            .then(data => {
                if (data.success) {
                    setInfo({ email: data.email, name: data.name, clientId: data.clientId });
                    setStage('ready');
                } else if (data.error?.includes('already been used')) {
                    setStage('used');
                } else if (data.error?.includes('expired')) {
                    setStage('expired');
                } else {
                    setStage('error'); setErrorMsg(data.error || 'Invalid invite link.');
                }
            })
            .catch(() => { setStage('error'); setErrorMsg('Could not load invite. Please check your link.'); });
    }, [token]);

    const linkAccount = async (idToken: string) => {
        const resp = await fetch('/api/invite/accept', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, idToken }),
        });
        const result = await resp.json();
        if (result.success) {
            setStage('success');
        } else {
            setErrorMsg(result.error || 'Could not link your account. Please contact support.');
        }
    };

    const handleSignUp = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!info || !token) return;
        if (password.length < 8) { setErrorMsg('Password must be at least 8 characters.'); return; }
        if (password !== confirmPassword) { setErrorMsg('Passwords do not match.'); return; }
        setErrorMsg('');
        setSubmitting(true);
        try {
            const cred = await createUserWithEmailAndPassword(auth, info.email, password);
            await updateProfile(cred.user, { displayName: info.name });
            try { await sendEmailVerification(cred.user); } catch { }
            const idToken = await cred.user.getIdToken();
            await linkAccount(idToken);
        } catch (err: any) {
            if (err.code === 'auth/email-already-in-use') {
                setStage('signin');
                setConfirmPassword('');
                setErrorMsg('');
            } else {
                setErrorMsg(err.message || 'Something went wrong. Please try again.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleSignIn = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!info || !token) return;
        if (!password) { setErrorMsg('Please enter your password.'); return; }
        setErrorMsg('');
        setSubmitting(true);
        try {
            const cred = await signInWithEmailAndPassword(auth, info.email, password);
            const idToken = await cred.user.getIdToken();
            await linkAccount(idToken);
        } catch (err: any) {
            if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
                setErrorMsg('Incorrect password. Please try again.');
            } else if (err.code === 'auth/too-many-requests') {
                setErrorMsg('Too many attempts. Please wait a few minutes and try again.');
            } else {
                setErrorMsg(err.message || 'Sign in failed. Please try again.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleForgotPassword = async () => {
        if (!info?.email) return;
        setResetting(true);
        setErrorMsg('');
        try {
            await sendPasswordResetEmail(auth, info.email);
            setResetSent(true);
        } catch {
            setErrorMsg('Could not send reset email. Please try again.');
        } finally {
            setResetting(false);
        }
    };

    const containerCls = 'min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center p-4';
    const cardCls = 'bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden';

    if (stage === 'loading') return (
        <div className={containerCls}>
            <div className={cardCls + ' p-12 flex flex-col items-center gap-4'}>
                <div className="w-12 h-12 rounded-full border-4 border-blue-500 border-t-transparent animate-spin"></div>
                <p className="text-gray-500 font-medium">Verifying invite link…</p>
            </div>
        </div>
    );

    if (stage === 'used') return (
        <div className={containerCls}>
            <div className={cardCls + ' p-10 text-center'}>
                <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
                    <i className="fas fa-check-circle text-3xl text-green-500"></i>
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Already Activated</h2>
                <p className="text-gray-500 mb-6">This invite has already been used to create an account.</p>
                <button onClick={() => navigate('/client-area')} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-xl transition-colors">
                    Go to Client Area
                </button>
            </div>
        </div>
    );

    if (stage === 'expired') return (
        <div className={containerCls}>
            <div className={cardCls + ' p-10 text-center'}>
                <div className="w-16 h-16 rounded-full bg-amber-100 flex items-center justify-center mx-auto mb-4">
                    <i className="fas fa-clock text-3xl text-amber-500"></i>
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Invite Expired</h2>
                <p className="text-gray-500">This invite link has expired (links are valid for 7 days). Please contact your hosting provider for a new link.</p>
            </div>
        </div>
    );

    if (stage === 'error') return (
        <div className={containerCls}>
            <div className={cardCls + ' p-10 text-center'}>
                <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
                    <i className="fas fa-exclamation-triangle text-3xl text-red-500"></i>
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Invalid Link</h2>
                <p className="text-gray-500">{errorMsg}</p>
            </div>
        </div>
    );

    if (stage === 'success') return (
        <div className={containerCls}>
            <div className={cardCls + ' p-10 text-center'}>
                <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
                    <i className="fas fa-check-circle text-3xl text-green-500"></i>
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Account Linked!</h2>
                <p className="text-gray-500 mb-2">Welcome, <strong>{info?.name}</strong>! Your account is now linked and all your existing services are ready.</p>
                <p className="text-xs text-gray-400 mb-6">You can now access the client area with {info?.email}.</p>
                <button onClick={() => navigate('/client-area')} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-xl transition-colors">
                    <i className="fas fa-arrow-right mr-2"></i>Go to My Client Area
                </button>
            </div>
        </div>
    );

    const headerGradient = stage === 'signin'
        ? 'bg-gradient-to-r from-indigo-600 to-blue-600'
        : 'bg-gradient-to-r from-blue-600 to-blue-700';

    return (
        <div className={containerCls}>
            <div className={cardCls}>
                <div className={`${headerGradient} p-8 text-white text-center`}>
                    <div className="w-14 h-14 rounded-full bg-white/20 flex items-center justify-center mx-auto mb-4">
                        <i className={`fas fa-${stage === 'signin' ? 'sign-in-alt' : 'envelope-open-text'} text-2xl`}></i>
                    </div>
                    <h1 className="text-2xl font-bold mb-1">
                        {stage === 'signin' ? 'Sign In to Link Account' : "You're Invited!"}
                    </h1>
                    <p className="text-blue-100 text-sm">
                        {stage === 'signin' ? 'Use your existing password to connect your account' : 'Set up your client area access'}
                    </p>
                </div>

                <div className="p-8">
                    {stage === 'signin' && (
                        <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-4 mb-6">
                            <p className="text-sm text-indigo-800 font-medium">
                                <i className="fas fa-info-circle mr-2 text-indigo-500"></i>
                                You already have an account with this email.
                            </p>
                            <p className="text-xs text-indigo-600 mt-1">
                                Enter your existing password below to link your account to your client record.
                            </p>
                        </div>
                    )}

                    <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 mb-6">
                        <p className="text-sm text-blue-800">
                            <i className="fas fa-user-circle mr-2 text-blue-500"></i>
                            {stage === 'signin' ? 'Linking account for' : 'Creating account for'} <strong>{info?.name}</strong>
                        </p>
                        <p className="text-xs text-blue-600 mt-1">
                            <i className="fas fa-envelope mr-2"></i>{info?.email}
                        </p>
                    </div>

                    <form onSubmit={stage === 'signin' ? handleSignIn : handleSignUp} className="space-y-4">
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Email Address</label>
                            <input
                                type="email"
                                value={info?.email || ''}
                                readOnly
                                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm bg-gray-50 text-gray-500 cursor-not-allowed"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                                {stage === 'signin' ? 'Your Password' : 'Create Password'} *
                            </label>
                            <div className="relative">
                                <input
                                    type={showPass ? 'text' : 'password'}
                                    value={password}
                                    onChange={e => setPassword(e.target.value)}
                                    required
                                    minLength={stage === 'signin' ? 1 : 8}
                                    placeholder={stage === 'signin' ? 'Enter your existing password' : 'Minimum 8 characters'}
                                    className="w-full px-4 py-3 pr-11 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-gray-50 focus:bg-white transition-all"
                                />
                                <button type="button" onClick={() => setShowPass(!showPass)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                                    <i className={`fas fa-eye${showPass ? '-slash' : ''} text-sm`}></i>
                                </button>
                            </div>
                        </div>

                        {stage === 'ready' && (
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Confirm Password *</label>
                                <input
                                    type={showPass ? 'text' : 'password'}
                                    value={confirmPassword}
                                    onChange={e => setConfirmPassword(e.target.value)}
                                    required
                                    placeholder="Re-enter your password"
                                    className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-gray-50 focus:bg-white transition-all"
                                />
                            </div>
                        )}

                        {errorMsg && (
                            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
                                <i className="fas fa-exclamation-circle mr-2"></i>{errorMsg}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={submitting}
                            className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2"
                        >
                            {submitting ? (
                                <><i className="fas fa-spinner fa-spin"></i>{stage === 'signin' ? 'Signing In…' : 'Activating Account…'}</>
                            ) : stage === 'signin' ? (
                                <><i className="fas fa-link"></i>Sign In & Link Account</>
                            ) : (
                                <><i className="fas fa-lock-open"></i>Activate My Account</>
                            )}
                        </button>

                        {stage === 'signin' && (
                            <>
                                {resetSent ? (
                                    <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-sm text-green-700 text-center">
                                        <i className="fas fa-check-circle mr-2"></i>
                                        Password reset email sent to <strong>{info?.email}</strong>. Check your inbox, then come back and sign in.
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={handleForgotPassword}
                                        disabled={resetting}
                                        className="w-full text-sm text-blue-500 hover:text-blue-700 py-1 transition-colors disabled:opacity-50"
                                    >
                                        {resetting ? <><i className="fas fa-spinner fa-spin mr-1"></i>Sending reset email…</> : 'Forgot your password? Send a reset link'}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => { setStage('ready'); setPassword(''); setErrorMsg(''); setResetSent(false); }}
                                    className="w-full text-sm text-gray-400 hover:text-gray-600 py-1 transition-colors"
                                >
                                    ← Back to create a new account instead
                                </button>
                            </>
                        )}
                    </form>

                    <p className="text-center text-xs text-gray-400 mt-5">
                        Already linked your account?{' '}
                        <button onClick={() => navigate('/client-area')} className="text-blue-500 hover:underline font-medium">Sign in here</button>
                    </p>
                </div>
            </div>
        </div>
    );
};

export default InvitePage;

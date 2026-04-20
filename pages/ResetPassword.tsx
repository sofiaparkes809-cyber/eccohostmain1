import React, { useState, useEffect } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { auth } from '../firebaseConfig';
import { signInWithCustomToken } from 'firebase/auth';
import { useContent } from '../context/ContentContext';

// Proxy through our own server so Firebase domain restrictions never touch the browser.
async function serverVerifyOobCode(oobCode: string): Promise<string> {
    const res = await fetch('/api/auth/verify-reset-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oobCode }),
    });
    const data = await res.json();
    if (!data.success) throw Object.assign(new Error(data.error || 'Invalid code'), { code: data.code || 'INVALID' });
    return data.email as string;
}

async function serverConfirmPasswordReset(oobCode: string, newPassword: string): Promise<void> {
    const res = await fetch('/api/auth/confirm-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oobCode, newPassword }),
    });
    const data = await res.json();
    if (!data.success) throw Object.assign(new Error(data.error || 'Reset failed'), { code: data.code || 'INVALID' });
}

type PageMode = 'loading' | 'reset' | 'setup' | 'success' | 'error';

const EyeIcon = ({ open }: { open: boolean }) => open ? (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
    </svg>
) : (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
    </svg>
);

const ResetPassword: React.FC = () => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { siteContent } = useContent();

    const oobCode    = searchParams.get('oobCode') || '';
    const isSetup    = searchParams.get('setup') === '1';
    const preRegToken = searchParams.get('preRegToken') || '';
    const emailParam  = searchParams.get('email') || '';

    const [pageMode, setPageMode]       = useState<PageMode>('loading');
    const [verifiedEmail, setVerifiedEmail] = useState('');
    const [password, setPassword]       = useState('');
    const [confirmPw, setConfirmPw]     = useState('');
    const [showPw, setShowPw]           = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);
    const [submitting, setSubmitting]   = useState(false);
    const [error, setError]             = useState('');
    const [successMsg, setSuccessMsg]   = useState('');

    const logoUrl: string = (siteContent as any)?.global?.navigation?.logoUrl || '';
    const [logoImgError, setLogoImgError] = useState(false);

    useEffect(() => {
        if (isSetup && preRegToken && emailParam) {
            setVerifiedEmail(decodeURIComponent(emailParam));
            setPageMode('setup');
            return;
        }
        if (oobCode) {
            serverVerifyOobCode(oobCode)
                .then(email => {
                    setVerifiedEmail(email);
                    setPageMode('reset');
                })
                .catch(() => {
                    setPageMode('error');
                });
            return;
        }
        setPageMode('error');
    }, [oobCode, isSetup, preRegToken, emailParam]);

    const validate = (): string => {
        if (password.length < 8) return 'Password must be at least 8 characters.';
        if (password !== confirmPw) return 'Passwords do not match.';
        return '';
    };

    const handleReset = async (e: React.FormEvent) => {
        e.preventDefault();
        const err = validate();
        if (err) { setError(err); return; }
        setSubmitting(true);
        setError('');
        try {
            await serverConfirmPasswordReset(oobCode, password);
            setSuccessMsg('Your password has been reset successfully.');
            setPageMode('success');
        } catch (err: any) {
            const code = (err.code || '').toUpperCase();
            if (code === 'EXPIRED') {
                setError('This reset link has expired. Please request a new one.');
            } else if (code === 'INVALID') {
                setError('This reset link is invalid or has already been used. Please request a new one.');
            } else if (code === 'WEAK_PASSWORD') {
                setError('Password is too weak. Please use at least 8 characters.');
            } else {
                setError('Something went wrong. Please try again or request a new reset link.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleSetup = async (e: React.FormEvent) => {
        e.preventDefault();
        const err = validate();
        if (err) { setError(err); return; }
        setSubmitting(true);
        setError('');
        try {
            // All user creation happens server-side via Admin SDK to avoid
            // Firebase's auth/unauthorized-domain restriction on eccohost.com
            const res = await fetch('/api/auth/activate-imported-account', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ preRegToken, email: verifiedEmail, password }),
            });
            const data = await res.json();
            if (!data.success) {
                setError(data.error || 'Account activation failed. Please try again or contact support.');
                return;
            }
            // Sign in with the custom token returned by the server
            await signInWithCustomToken(auth, data.customToken);
            setSuccessMsg('Your account is set up. All your services and order history are now accessible.');
            setPageMode('success');
        } catch (err: any) {
            setError('Something went wrong. Please try again or contact support.');
        } finally {
            setSubmitting(false);
        }
    };

    const strengthLevel = (pw: string) => {
        if (!pw) return 0;
        let score = 0;
        if (pw.length >= 8)  score++;
        if (pw.length >= 12) score++;
        if (/[A-Z]/.test(pw)) score++;
        if (/[0-9]/.test(pw)) score++;
        if (/[^A-Za-z0-9]/.test(pw)) score++;
        return score;
    };

    const strength = strengthLevel(password);
    const strengthLabels = ['', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'];
    const strengthColors = ['', 'bg-red-400', 'bg-yellow-400', 'bg-yellow-300', 'bg-green-400', 'bg-primary'];

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col">
            {/* Top bar */}
            <div className="h-1 bg-gradient-to-r from-primary to-primaryDark" />

            {/* Header */}
            <div className="bg-white border-b border-gray-100 px-4 py-4">
                <div className="max-w-md mx-auto">
                    <Link to="/" className="inline-flex items-center gap-3 group">
                        <img
                            src={logoUrl && !logoImgError ? logoUrl : '/logo.png'}
                            alt="Eccohost"
                            className="h-9 w-auto"
                            onError={() => setLogoImgError(true)}
                        />
                        <span className="text-secondary font-bold text-xl tracking-tight">Eccohost</span>
                    </Link>
                </div>
            </div>

            {/* Main content */}
            <div className="flex-1 flex items-center justify-center px-4 py-12">
                <div className="w-full max-w-md">
                    {/* Loading */}
                    {pageMode === 'loading' && (
                        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 text-center">
                            <div className="w-12 h-12 rounded-full border-4 border-primary border-t-transparent animate-spin mx-auto mb-4" />
                            <p className="text-gray-500 text-sm">Verifying your link…</p>
                        </div>
                    )}

                    {/* Error state */}
                    {pageMode === 'error' && (
                        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 text-center">
                            <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
                                <svg className="w-8 h-8 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                            </div>
                            <h2 className="text-xl font-bold text-secondary mb-2">Link Invalid or Expired</h2>
                            <p className="text-gray-500 text-sm mb-6">This password reset link is no longer valid. Links expire after 1 hour and can only be used once.</p>
                            <Link
                                to="/client-area"
                                className="inline-flex items-center gap-2 bg-primary hover:bg-primaryDark text-white font-semibold px-6 py-3 rounded-xl transition-colors text-sm"
                            >
                                Request a new link
                            </Link>
                        </div>
                    )}

                    {/* Success state */}
                    {pageMode === 'success' && (
                        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 text-center">
                            <div className="w-16 h-16 bg-green-50 border-2 border-green-200 rounded-full flex items-center justify-center mx-auto mb-4">
                                <svg className="w-8 h-8 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                </svg>
                            </div>
                            <h2 className="text-xl font-bold text-secondary mb-2">
                                {isSetup ? 'Account Activated!' : 'Password Updated!'}
                            </h2>
                            <p className="text-gray-500 text-sm mb-6">{successMsg}</p>
                            <button
                                onClick={() => navigate('/client-area')}
                                className="w-full bg-primary hover:bg-primaryDark text-white font-semibold py-3 rounded-xl transition-colors text-sm"
                            >
                                Go to Client Area
                            </button>
                        </div>
                    )}

                    {/* Reset / Setup form */}
                    {(pageMode === 'reset' || pageMode === 'setup') && (
                        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                            {/* Card header */}
                            <div className="px-8 pt-8 pb-6 border-b border-gray-50">
                                <div className="flex items-center gap-3 mb-4">
                                    <div className="w-10 h-10 bg-green-50 border border-green-200 rounded-xl flex items-center justify-center">
                                        {pageMode === 'setup' ? (
                                            <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                            </svg>
                                        ) : (
                                            <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                            </svg>
                                        )}
                                    </div>
                                    <div>
                                        <h1 className="text-lg font-bold text-secondary">
                                            {pageMode === 'setup' ? 'Activate Your Account' : 'Choose a New Password'}
                                        </h1>
                                        <p className="text-xs text-gray-400 mt-0.5">
                                            {pageMode === 'setup'
                                                ? 'Create a password to access your services'
                                                : 'Enter a strong password to secure your account'}
                                        </p>
                                    </div>
                                </div>
                                {/* Account badge */}
                                <div className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2.5">
                                    <svg className="w-4 h-4 text-gray-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                                    </svg>
                                    <span className="text-sm text-secondary font-medium truncate">{verifiedEmail}</span>
                                </div>
                            </div>

                            <form
                                onSubmit={pageMode === 'setup' ? handleSetup : handleReset}
                                className="px-8 py-6 space-y-5"
                            >
                                {/* Error banner */}
                                {error && (
                                    <div className="flex items-start gap-2.5 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                                        <svg className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                                            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                        </svg>
                                        <p className="text-sm text-red-700">{error}</p>
                                    </div>
                                )}

                                {/* New password */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                        New Password
                                    </label>
                                    <div className="relative">
                                        <input
                                            type={showPw ? 'text' : 'password'}
                                            value={password}
                                            onChange={e => setPassword(e.target.value)}
                                            required
                                            minLength={8}
                                            autoComplete="new-password"
                                            placeholder="Minimum 8 characters"
                                            className="w-full px-4 py-3 pr-11 border border-gray-200 rounded-xl text-sm text-secondary placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPw(v => !v)}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                            tabIndex={-1}
                                        >
                                            <EyeIcon open={showPw} />
                                        </button>
                                    </div>
                                    {/* Strength indicator */}
                                    {password.length > 0 && (
                                        <div className="mt-2">
                                            <div className="flex gap-1 mb-1">
                                                {[1, 2, 3, 4, 5].map(i => (
                                                    <div
                                                        key={i}
                                                        className={`h-1 flex-1 rounded-full transition-all duration-300 ${
                                                            i <= strength ? strengthColors[strength] : 'bg-gray-100'
                                                        }`}
                                                    />
                                                ))}
                                            </div>
                                            {strength > 0 && (
                                                <p className="text-xs text-gray-400">{strengthLabels[strength]}</p>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Confirm password */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                        Confirm Password
                                    </label>
                                    <div className="relative">
                                        <input
                                            type={showConfirm ? 'text' : 'password'}
                                            value={confirmPw}
                                            onChange={e => setConfirmPw(e.target.value)}
                                            required
                                            autoComplete="new-password"
                                            placeholder="Re-enter your password"
                                            className={`w-full px-4 py-3 pr-11 border rounded-xl text-sm text-secondary placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors ${
                                                confirmPw && confirmPw !== password
                                                    ? 'border-red-300 bg-red-50/30'
                                                    : 'border-gray-200'
                                            }`}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowConfirm(v => !v)}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                            tabIndex={-1}
                                        >
                                            <EyeIcon open={showConfirm} />
                                        </button>
                                    </div>
                                    {confirmPw && password && confirmPw !== password && (
                                        <p className="text-xs text-red-500 mt-1">Passwords don't match</p>
                                    )}
                                    {confirmPw && password && confirmPw === password && (
                                        <p className="text-xs text-primary mt-1 flex items-center gap-1">
                                            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                                                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                            </svg>
                                            Passwords match
                                        </p>
                                    )}
                                </div>

                                {/* Submit */}
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="w-full bg-primary hover:bg-primaryDark disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold py-3.5 rounded-xl transition-colors text-sm flex items-center justify-center gap-2"
                                >
                                    {submitting ? (
                                        <>
                                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                            {pageMode === 'setup' ? 'Activating account…' : 'Updating password…'}
                                        </>
                                    ) : (
                                        pageMode === 'setup' ? 'Activate Account' : 'Update Password'
                                    )}
                                </button>

                                <p className="text-center text-xs text-gray-400">
                                    Remember your password?{' '}
                                    <Link to="/client-area" className="text-primary font-medium hover:underline">
                                        Sign in
                                    </Link>
                                </p>
                            </form>
                        </div>
                    )}
                </div>
            </div>

            {/* Footer */}
            <div className="py-4 text-center">
                <p className="text-xs text-gray-400">
                    &copy; {new Date().getFullYear()} Eccohost. All rights reserved.{' '}
                    <Link to="/client-area" className="text-primary hover:underline">Client Area</Link>
                </p>
            </div>
        </div>
    );
};

export default ResetPassword;

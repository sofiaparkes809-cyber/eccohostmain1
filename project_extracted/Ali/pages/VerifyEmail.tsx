import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { auth } from '../firebaseConfig';
import { applyActionCode } from 'firebase/auth';

const VerifyEmail: React.FC = () => {
    const [searchParams] = useSearchParams();
    const [status, setStatus] = useState<'loading' | 'success' | 'error' | 'invalid'>('loading');
    const [errorMsg, setErrorMsg] = useState('');

    useEffect(() => {
        const mode = searchParams.get('mode');
        const oobCode = searchParams.get('oobCode');

        if (mode !== 'verifyEmail' || !oobCode) {
            setStatus('invalid');
            return;
        }

        applyActionCode(auth, oobCode)
            .then(() => setStatus('success'))
            .catch((err: any) => {
                const msgs: Record<string, string> = {
                    'auth/expired-action-code': 'This verification link has expired. Please request a new one.',
                    'auth/invalid-action-code': 'This verification link is invalid or has already been used.',
                    'auth/user-disabled': 'This account has been disabled.',
                    'auth/user-not-found': 'No account found for this link.',
                };
                setErrorMsg(msgs[err.code] || 'Verification failed. Please try again or contact support.');
                setStatus('error');
            });
    }, [searchParams]);

    return (
        <div className="min-h-screen bg-gradient-to-br from-secondary via-secondary to-secondary/90 flex items-center justify-center p-4">
            <div className="w-full max-w-md text-center">
                <Link to="/" className="inline-flex items-center gap-2 mb-8">
                    <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shadow-lg">
                        <i className="fas fa-cloud text-white text-lg"></i>
                    </div>
                    <span className="text-2xl font-extrabold text-white">Eccohost</span>
                </Link>

                <div className="bg-white rounded-3xl shadow-2xl p-8">
                    {status === 'loading' && (
                        <div className="flex flex-col items-center gap-4 py-4">
                            <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
                            <p className="text-gray-600 font-medium">Verifying your email address...</p>
                        </div>
                    )}

                    {status === 'success' && (
                        <div className="flex flex-col items-center gap-4">
                            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center">
                                <i className="fas fa-check-circle text-green-500 text-3xl"></i>
                            </div>
                            <h1 className="text-2xl font-extrabold text-secondary">Email Verified!</h1>
                            <p className="text-gray-500 text-sm leading-relaxed">
                                Your email address has been successfully verified. You can now access all features of your account.
                            </p>
                            <Link to="/client-area"
                                className="w-full bg-primary hover:bg-primaryDark text-white py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-sm mt-2">
                                <i className="fas fa-arrow-right"></i> Go to Client Area
                            </Link>
                        </div>
                    )}

                    {status === 'error' && (
                        <div className="flex flex-col items-center gap-4">
                            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center">
                                <i className="fas fa-times-circle text-red-500 text-3xl"></i>
                            </div>
                            <h1 className="text-2xl font-extrabold text-secondary">Verification Failed</h1>
                            <p className="text-gray-500 text-sm leading-relaxed">{errorMsg}</p>
                            <Link to="/client-area"
                                className="w-full bg-primary hover:bg-primaryDark text-white py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-sm mt-2">
                                Back to Client Area
                            </Link>
                        </div>
                    )}

                    {status === 'invalid' && (
                        <div className="flex flex-col items-center gap-4">
                            <div className="w-16 h-16 bg-yellow-100 rounded-full flex items-center justify-center">
                                <i className="fas fa-exclamation-triangle text-yellow-500 text-3xl"></i>
                            </div>
                            <h1 className="text-2xl font-extrabold text-secondary">Invalid Link</h1>
                            <p className="text-gray-500 text-sm leading-relaxed">
                                This link is not valid. Please use the link from your verification email.
                            </p>
                            <Link to="/client-area"
                                className="w-full bg-primary hover:bg-primaryDark text-white py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-sm mt-2">
                                Back to Client Area
                            </Link>
                        </div>
                    )}
                </div>

                <p className="text-center text-white/50 text-sm mt-6">
                    <Link to="/" className="hover:text-white transition-colors flex items-center justify-center gap-1">
                        <i className="fas fa-arrow-left text-xs"></i> Back to Eccohost.com
                    </Link>
                </p>
            </div>
        </div>
    );
};

export default VerifyEmail;

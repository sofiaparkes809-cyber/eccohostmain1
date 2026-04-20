import React, { useState } from 'react';

const COUNTRIES = [
    'Afghanistan','Albania','Algeria','Andorra','Angola','Argentina','Armenia','Australia','Austria','Azerbaijan',
    'Bahrain','Bangladesh','Belarus','Belgium','Bolivia','Bosnia and Herzegovina','Brazil','Bulgaria','Cambodia',
    'Canada','Chile','China','Colombia','Croatia','Cuba','Cyprus','Czech Republic','Denmark','Ecuador','Egypt',
    'Estonia','Ethiopia','Finland','France','Georgia','Germany','Ghana','Greece','Guatemala','Honduras','Hungary',
    'India','Indonesia','Iran','Iraq','Ireland','Israel','Italy','Jamaica','Japan','Jordan','Kazakhstan','Kenya',
    'Kuwait','Latvia','Lebanon','Libya','Lithuania','Luxembourg','Malaysia','Malta','Mexico','Moldova','Morocco',
    'Nepal','Netherlands','New Zealand','Nigeria','Norway','Oman','Pakistan','Palestine','Panama','Paraguay',
    'Peru','Philippines','Poland','Portugal','Qatar','Romania','Russia','Saudi Arabia','Serbia','Singapore',
    'Slovakia','Slovenia','South Africa','South Korea','Spain','Sri Lanka','Sudan','Sweden','Switzerland',
    'Syria','Taiwan','Tanzania','Thailand','Tunisia','Turkey','Ukraine','United Arab Emirates',
    'United Kingdom','United States','Uruguay','Uzbekistan','Venezuela','Vietnam','Yemen','Zimbabwe',
];

const POPULAR_DIALS = [
    { code: 'PK', dial: '+92',  flag: '🇵🇰', name: 'Pakistan' },
    { code: 'AE', dial: '+971', flag: '🇦🇪', name: 'UAE' },
    { code: 'GB', dial: '+44',  flag: '🇬🇧', name: 'UK' },
    { code: 'US', dial: '+1',   flag: '🇺🇸', name: 'USA' },
    { code: 'IN', dial: '+91',  flag: '🇮🇳', name: 'India' },
    { code: 'SA', dial: '+966', flag: '🇸🇦', name: 'Saudi Arabia' },
];

const ALL_DIALS = [
    { code: 'AF', dial: '+93',   flag: '🇦🇫', name: 'Afghanistan' },
    { code: 'AL', dial: '+355',  flag: '🇦🇱', name: 'Albania' },
    { code: 'DZ', dial: '+213',  flag: '🇩🇿', name: 'Algeria' },
    { code: 'AR', dial: '+54',   flag: '🇦🇷', name: 'Argentina' },
    { code: 'AM', dial: '+374',  flag: '🇦🇲', name: 'Armenia' },
    { code: 'AU', dial: '+61',   flag: '🇦🇺', name: 'Australia' },
    { code: 'AT', dial: '+43',   flag: '🇦🇹', name: 'Austria' },
    { code: 'AZ', dial: '+994',  flag: '🇦🇿', name: 'Azerbaijan' },
    { code: 'BH', dial: '+973',  flag: '🇧🇭', name: 'Bahrain' },
    { code: 'BD', dial: '+880',  flag: '🇧🇩', name: 'Bangladesh' },
    { code: 'BY', dial: '+375',  flag: '🇧🇾', name: 'Belarus' },
    { code: 'BE', dial: '+32',   flag: '🇧🇪', name: 'Belgium' },
    { code: 'BO', dial: '+591',  flag: '🇧🇴', name: 'Bolivia' },
    { code: 'BA', dial: '+387',  flag: '🇧🇦', name: 'Bosnia' },
    { code: 'BR', dial: '+55',   flag: '🇧🇷', name: 'Brazil' },
    { code: 'BG', dial: '+359',  flag: '🇧🇬', name: 'Bulgaria' },
    { code: 'KH', dial: '+855',  flag: '🇰🇭', name: 'Cambodia' },
    { code: 'CA', dial: '+1',    flag: '🇨🇦', name: 'Canada' },
    { code: 'CL', dial: '+56',   flag: '🇨🇱', name: 'Chile' },
    { code: 'CN', dial: '+86',   flag: '🇨🇳', name: 'China' },
    { code: 'CO', dial: '+57',   flag: '🇨🇴', name: 'Colombia' },
    { code: 'HR', dial: '+385',  flag: '🇭🇷', name: 'Croatia' },
    { code: 'CU', dial: '+53',   flag: '🇨🇺', name: 'Cuba' },
    { code: 'CY', dial: '+357',  flag: '🇨🇾', name: 'Cyprus' },
    { code: 'CZ', dial: '+420',  flag: '🇨🇿', name: 'Czech Republic' },
    { code: 'DK', dial: '+45',   flag: '🇩🇰', name: 'Denmark' },
    { code: 'EC', dial: '+593',  flag: '🇪🇨', name: 'Ecuador' },
    { code: 'EG', dial: '+20',   flag: '🇪🇬', name: 'Egypt' },
    { code: 'EE', dial: '+372',  flag: '🇪🇪', name: 'Estonia' },
    { code: 'ET', dial: '+251',  flag: '🇪🇹', name: 'Ethiopia' },
    { code: 'FI', dial: '+358',  flag: '🇫🇮', name: 'Finland' },
    { code: 'FR', dial: '+33',   flag: '🇫🇷', name: 'France' },
    { code: 'GE', dial: '+995',  flag: '🇬🇪', name: 'Georgia' },
    { code: 'DE', dial: '+49',   flag: '🇩🇪', name: 'Germany' },
    { code: 'GH', dial: '+233',  flag: '🇬🇭', name: 'Ghana' },
    { code: 'GR', dial: '+30',   flag: '🇬🇷', name: 'Greece' },
    { code: 'GT', dial: '+502',  flag: '🇬🇹', name: 'Guatemala' },
    { code: 'HN', dial: '+504',  flag: '🇭🇳', name: 'Honduras' },
    { code: 'HU', dial: '+36',   flag: '🇭🇺', name: 'Hungary' },
    { code: 'ID', dial: '+62',   flag: '🇮🇩', name: 'Indonesia' },
    { code: 'IR', dial: '+98',   flag: '🇮🇷', name: 'Iran' },
    { code: 'IQ', dial: '+964',  flag: '🇮🇶', name: 'Iraq' },
    { code: 'IE', dial: '+353',  flag: '🇮🇪', name: 'Ireland' },
    { code: 'IL', dial: '+972',  flag: '🇮🇱', name: 'Israel' },
    { code: 'IT', dial: '+39',   flag: '🇮🇹', name: 'Italy' },
    { code: 'JM', dial: '+1876', flag: '🇯🇲', name: 'Jamaica' },
    { code: 'JP', dial: '+81',   flag: '🇯🇵', name: 'Japan' },
    { code: 'JO', dial: '+962',  flag: '🇯🇴', name: 'Jordan' },
    { code: 'KZ', dial: '+7',    flag: '🇰🇿', name: 'Kazakhstan' },
    { code: 'KE', dial: '+254',  flag: '🇰🇪', name: 'Kenya' },
    { code: 'KW', dial: '+965',  flag: '🇰🇼', name: 'Kuwait' },
    { code: 'LV', dial: '+371',  flag: '🇱🇻', name: 'Latvia' },
    { code: 'LB', dial: '+961',  flag: '🇱🇧', name: 'Lebanon' },
    { code: 'LY', dial: '+218',  flag: '🇱🇾', name: 'Libya' },
    { code: 'LT', dial: '+370',  flag: '🇱🇹', name: 'Lithuania' },
    { code: 'LU', dial: '+352',  flag: '🇱🇺', name: 'Luxembourg' },
    { code: 'MY', dial: '+60',   flag: '🇲🇾', name: 'Malaysia' },
    { code: 'MT', dial: '+356',  flag: '🇲🇹', name: 'Malta' },
    { code: 'MX', dial: '+52',   flag: '🇲🇽', name: 'Mexico' },
    { code: 'MD', dial: '+373',  flag: '🇲🇩', name: 'Moldova' },
    { code: 'MA', dial: '+212',  flag: '🇲🇦', name: 'Morocco' },
    { code: 'NP', dial: '+977',  flag: '🇳🇵', name: 'Nepal' },
    { code: 'NL', dial: '+31',   flag: '🇳🇱', name: 'Netherlands' },
    { code: 'NZ', dial: '+64',   flag: '🇳🇿', name: 'New Zealand' },
    { code: 'NG', dial: '+234',  flag: '🇳🇬', name: 'Nigeria' },
    { code: 'NO', dial: '+47',   flag: '🇳🇴', name: 'Norway' },
    { code: 'OM', dial: '+968',  flag: '🇴🇲', name: 'Oman' },
    { code: 'PS', dial: '+970',  flag: '🇵🇸', name: 'Palestine' },
    { code: 'PA', dial: '+507',  flag: '🇵🇦', name: 'Panama' },
    { code: 'PY', dial: '+595',  flag: '🇵🇾', name: 'Paraguay' },
    { code: 'PE', dial: '+51',   flag: '🇵🇪', name: 'Peru' },
    { code: 'PH', dial: '+63',   flag: '🇵🇭', name: 'Philippines' },
    { code: 'PL', dial: '+48',   flag: '🇵🇱', name: 'Poland' },
    { code: 'PT', dial: '+351',  flag: '🇵🇹', name: 'Portugal' },
    { code: 'QA', dial: '+974',  flag: '🇶🇦', name: 'Qatar' },
    { code: 'RO', dial: '+40',   flag: '🇷🇴', name: 'Romania' },
    { code: 'RU', dial: '+7',    flag: '🇷🇺', name: 'Russia' },
    { code: 'RS', dial: '+381',  flag: '🇷🇸', name: 'Serbia' },
    { code: 'SG', dial: '+65',   flag: '🇸🇬', name: 'Singapore' },
    { code: 'SK', dial: '+421',  flag: '🇸🇰', name: 'Slovakia' },
    { code: 'SI', dial: '+386',  flag: '🇸🇮', name: 'Slovenia' },
    { code: 'ZA', dial: '+27',   flag: '🇿🇦', name: 'South Africa' },
    { code: 'KR', dial: '+82',   flag: '🇰🇷', name: 'South Korea' },
    { code: 'ES', dial: '+34',   flag: '🇪🇸', name: 'Spain' },
    { code: 'LK', dial: '+94',   flag: '🇱🇰', name: 'Sri Lanka' },
    { code: 'SD', dial: '+249',  flag: '🇸🇩', name: 'Sudan' },
    { code: 'SE', dial: '+46',   flag: '🇸🇪', name: 'Sweden' },
    { code: 'CH', dial: '+41',   flag: '🇨🇭', name: 'Switzerland' },
    { code: 'SY', dial: '+963',  flag: '🇸🇾', name: 'Syria' },
    { code: 'TW', dial: '+886',  flag: '🇹🇼', name: 'Taiwan' },
    { code: 'TZ', dial: '+255',  flag: '🇹🇿', name: 'Tanzania' },
    { code: 'TH', dial: '+66',   flag: '🇹🇭', name: 'Thailand' },
    { code: 'TN', dial: '+216',  flag: '🇹🇳', name: 'Tunisia' },
    { code: 'TR', dial: '+90',   flag: '🇹🇷', name: 'Turkey' },
    { code: 'UA', dial: '+380',  flag: '🇺🇦', name: 'Ukraine' },
    { code: 'UY', dial: '+598',  flag: '🇺🇾', name: 'Uruguay' },
    { code: 'UZ', dial: '+998',  flag: '🇺🇿', name: 'Uzbekistan' },
    { code: 'VE', dial: '+58',   flag: '🇻🇪', name: 'Venezuela' },
    { code: 'VN', dial: '+84',   flag: '🇻🇳', name: 'Vietnam' },
    { code: 'YE', dial: '+967',  flag: '🇾🇪', name: 'Yemen' },
    { code: 'ZW', dial: '+263',  flag: '🇿🇼', name: 'Zimbabwe' },
];

function getPasswordStrength(pw: string): { score: 0|1|2|3|4; label: string; textColor: string; barColor: string } {
    if (!pw) return { score: 0, label: '', textColor: '', barColor: '' };
    let score = 0;
    if (pw.length >= 6) score++;
    if (pw.length >= 8) score++;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
    if (/\d/.test(pw) || /[^a-zA-Z0-9]/.test(pw)) score++;
    const labels    = ['', 'Very Weak', 'Weak', 'Fair', 'Strong'];
    const textColors = ['', 'text-red-500', 'text-orange-500', 'text-yellow-600', 'text-green-600'];
    const barColors  = ['', 'bg-red-500',   'bg-orange-400',   'bg-yellow-400',   'bg-green-500'];
    return { score: score as 0|1|2|3|4, label: labels[score], textColor: textColors[score], barColor: barColors[score] };
}

export interface RegFormData {
    firstName: string;
    lastName: string;
    email: string;
    dialCode: string;
    phone: string;
    company: string;
    address: string;
    city: string;
    postalCode: string;
    country: string;
    password: string;
    confirmPassword: string;
    notes: string;
}

interface Props {
    data: RegFormData;
    onChange: (field: keyof RegFormData, value: string) => void;
    preRegToken: string;
    onEmailVerified: (token: string) => void;
    showNotes?: boolean;
    error?: string;
}

const InputClass = 'w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all bg-white';

const RegisterForm: React.FC<Props> = ({ data, onChange, preRegToken, onEmailVerified, showNotes, error }) => {
    const [codeSent, setCodeSent] = useState(false);
    const [code, setCode] = useState('');
    const [sending, setSending] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const [codeError, setCodeError] = useState('');
    const [cooldown, setCooldown] = useState(0);
    const [showPw, setShowPw] = useState(false);
    const [showConfirmPw, setShowConfirmPw] = useState(false);
    const [isImported, setIsImported] = useState(false);
    const [checkingImport, setCheckingImport] = useState(false);

    const emailVerified = !!preRegToken;
    const pwStrength = getPasswordStrength(data.password);
    const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email);

    const handleEmailBlur = async () => {
        if (!isValidEmail || emailVerified) return;
        setCheckingImport(true);
        try {
            const res = await fetch('/api/email/check-imported', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: data.email }),
            });
            const result = await res.json();
            if (result.exists && result.preRegToken) {
                setIsImported(true);
                onEmailVerified(result.preRegToken);
            }
        } catch {
            // Silent — fall back to normal OTP flow
        }
        setCheckingImport(false);
    };

    const startCooldown = () => {
        setCooldown(60);
        const timer = setInterval(() => {
            setCooldown(c => {
                if (c <= 1) { clearInterval(timer); return 0; }
                return c - 1;
            });
        }, 1000);
    };

    const handleSendCode = async () => {
        if (!isValidEmail || sending || emailVerified || cooldown > 0) return;
        setSending(true);
        setCodeError('');
        try {
            const res = await fetch('/api/email/pre-register-code', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: data.email }),
            });
            const result = await res.json();
            if (result.success) {
                setCodeSent(true);
                startCooldown();
            } else {
                setCodeError(result.error || 'Failed to send code. Please try again.');
            }
        } catch {
            setCodeError('Failed to send code. Please check your connection.');
        }
        setSending(false);
    };

    const handleVerifyCode = async () => {
        if (code.length !== 6 || verifying) return;
        setVerifying(true);
        setCodeError('');
        try {
            const res = await fetch('/api/email/verify-pre-register-code', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: data.email, code }),
            });
            const result = await res.json();
            if (result.success) {
                onEmailVerified(result.preRegToken);
                setCode('');
                setCodeError('');
            } else {
                setCodeError(result.error || 'Incorrect or expired code.');
            }
        } catch {
            setCodeError('Verification failed. Please try again.');
        }
        setVerifying(false);
    };

    return (
        <div className="space-y-4">
            {/* First Name + Last Name */}
            <div className="grid grid-cols-2 gap-4">
                <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                        First Name <span className="text-red-400">*</span>
                    </label>
                    <input
                        type="text"
                        value={data.firstName}
                        onChange={e => onChange('firstName', e.target.value)}
                        placeholder="John"
                        className={InputClass}
                    />
                </div>
                <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                        Last Name <span className="text-red-400">*</span>
                    </label>
                    <input
                        type="text"
                        value={data.lastName}
                        onChange={e => onChange('lastName', e.target.value)}
                        placeholder="Smith"
                        className={InputClass}
                    />
                </div>
            </div>

            {/* Email + Send Code */}
            <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                    Email Address <span className="text-red-400">*</span>
                </label>
                <div className="flex gap-2">
                    <div className="relative flex-1">
                        <i className="fas fa-envelope absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 text-sm pointer-events-none"></i>
                        <input
                            type="email"
                            value={data.email}
                            onChange={e => { if (!emailVerified) onChange('email', e.target.value); }}
                            onBlur={handleEmailBlur}
                            placeholder="you@example.com"
                            disabled={emailVerified}
                            className={`w-full border rounded-xl pl-10 pr-10 py-2.5 text-sm outline-none transition-all ${
                                emailVerified
                                    ? 'bg-green-50 border-green-300 text-green-800 cursor-default'
                                    : 'border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/10 bg-white'
                            }`}
                        />
                        {(emailVerified || checkingImport) && (
                            <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-green-500">
                                {checkingImport
                                    ? <i className="fas fa-spinner fa-spin text-gray-400"></i>
                                    : <i className="fas fa-check-circle"></i>
                                }
                            </span>
                        )}
                    </div>
                    {!emailVerified && !checkingImport && (
                        <button
                            type="button"
                            onClick={handleSendCode}
                            disabled={!isValidEmail || sending || cooldown > 0}
                            className="px-4 py-2.5 bg-primary text-white text-sm font-bold rounded-xl disabled:opacity-50 disabled:cursor-not-allowed hover:bg-primaryDark transition-all whitespace-nowrap"
                        >
                            {sending
                                ? <i className="fas fa-spinner fa-spin"></i>
                                : cooldown > 0
                                    ? `Resend (${cooldown}s)`
                                    : codeSent ? 'Resend Code' : 'Send Code'}
                        </button>
                    )}
                </div>
                {emailVerified && (
                    <p className="text-xs text-green-600 font-semibold mt-1.5">
                        <i className="fas fa-check-circle mr-1"></i>
                        {isImported
                            ? 'Existing account found — no verification needed'
                            : 'Email verified successfully'}
                    </p>
                )}
            </div>

            {/* OTP Code Input */}
            {codeSent && !emailVerified && (
                <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                        Verification Code <span className="text-red-400">*</span>
                    </label>
                    <p className="text-xs text-gray-400 mb-2">
                        We sent a 6-digit code to <strong className="text-gray-600">{data.email}</strong>. Check your inbox (and spam folder).
                    </p>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            inputMode="numeric"
                            value={code}
                            onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="000000"
                            maxLength={6}
                            className="flex-1 border border-gray-200 rounded-xl px-4 py-2.5 text-center tracking-[0.4em] font-mono text-lg outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 bg-white"
                        />
                        <button
                            type="button"
                            onClick={handleVerifyCode}
                            disabled={code.length !== 6 || verifying}
                            className="px-5 py-2.5 bg-green-600 hover:bg-green-700 text-white text-sm font-bold rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                        >
                            {verifying ? <i className="fas fa-spinner fa-spin"></i> : 'Verify'}
                        </button>
                    </div>
                </div>
            )}

            {codeError && (
                <p className="text-xs text-red-500 -mt-1">
                    <i className="fas fa-exclamation-circle mr-1"></i>{codeError}
                </p>
            )}

            {/* Phone with Dial Code */}
            <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Phone Number</label>
                <div className="flex gap-2">
                    <select
                        value={data.dialCode}
                        onChange={e => onChange('dialCode', e.target.value)}
                        className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 bg-white"
                        style={{ minWidth: '90px' }}
                    >
                        {POPULAR_DIALS.map(d => (
                            <option key={`pop-${d.code}`} value={d.dial}>{d.flag} {d.dial}</option>
                        ))}
                        <option disabled>──────────</option>
                        {ALL_DIALS.map(d => (
                            <option key={`all-${d.code}`} value={d.dial}>{d.flag} {d.dial} ({d.name})</option>
                        ))}
                    </select>
                    <input
                        type="tel"
                        value={data.phone}
                        onChange={e => onChange('phone', e.target.value)}
                        placeholder="300 1234567"
                        className={`flex-1 ${InputClass}`}
                    />
                </div>
            </div>

            {/* Company */}
            <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Company (Optional)</label>
                <input
                    type="text"
                    value={data.company}
                    onChange={e => onChange('company', e.target.value)}
                    placeholder="Acme Inc."
                    className={InputClass}
                />
            </div>

            {/* Street Address */}
            <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                    Street Address <span className="text-red-400">*</span>
                </label>
                <input
                    type="text"
                    value={data.address}
                    onChange={e => onChange('address', e.target.value)}
                    placeholder="123 Main Street"
                    className={InputClass}
                />
            </div>

            {/* City + Postal Code */}
            <div className="grid grid-cols-2 gap-4">
                <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                        City <span className="text-red-400">*</span>
                    </label>
                    <input
                        type="text"
                        value={data.city}
                        onChange={e => onChange('city', e.target.value)}
                        placeholder="Karachi"
                        className={InputClass}
                    />
                </div>
                <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                        Postal / ZIP Code <span className="text-red-400">*</span>
                    </label>
                    <input
                        type="text"
                        value={data.postalCode}
                        onChange={e => onChange('postalCode', e.target.value)}
                        placeholder="75500"
                        className={InputClass}
                    />
                </div>
            </div>

            {/* Country */}
            <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                    Country <span className="text-red-400">*</span>
                </label>
                <select
                    value={data.country}
                    onChange={e => onChange('country', e.target.value)}
                    className={InputClass}
                >
                    {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
            </div>

            {/* Password */}
            <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                    Password <span className="text-red-400">*</span>
                </label>
                <div className="relative">
                    <i className="fas fa-lock absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 text-sm pointer-events-none"></i>
                    <input
                        type={showPw ? 'text' : 'password'}
                        value={data.password}
                        onChange={e => onChange('password', e.target.value)}
                        placeholder="Min. 8 characters"
                        className="w-full border border-gray-200 rounded-xl pl-10 pr-10 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all bg-white"
                    />
                    <button
                        type="button"
                        onClick={() => setShowPw(v => !v)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                    >
                        <i className={`fas fa-eye${showPw ? '-slash' : ''} text-sm`}></i>
                    </button>
                </div>
                {data.password && (
                    <div className="mt-2">
                        <div className="flex gap-1 mb-1">
                            {([1, 2, 3, 4] as const).map(i => (
                                <div
                                    key={i}
                                    className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${i <= pwStrength.score ? pwStrength.barColor : 'bg-gray-200'}`}
                                />
                            ))}
                        </div>
                        <p className={`text-xs font-semibold ${pwStrength.textColor}`}>{pwStrength.label}</p>
                    </div>
                )}
            </div>

            {/* Confirm Password */}
            <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                    Confirm Password <span className="text-red-400">*</span>
                </label>
                <div className="relative">
                    <i className="fas fa-lock absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 text-sm pointer-events-none"></i>
                    <input
                        type={showConfirmPw ? 'text' : 'password'}
                        value={data.confirmPassword}
                        onChange={e => onChange('confirmPassword', e.target.value)}
                        placeholder="Repeat password"
                        className={`w-full border rounded-xl pl-10 pr-10 py-2.5 text-sm outline-none focus:ring-2 transition-all bg-white ${
                            data.confirmPassword && data.password !== data.confirmPassword
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-100'
                                : 'border-gray-200 focus:border-primary focus:ring-primary/10'
                        }`}
                    />
                    <button
                        type="button"
                        onClick={() => setShowConfirmPw(v => !v)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                    >
                        <i className={`fas fa-eye${showConfirmPw ? '-slash' : ''} text-sm`}></i>
                    </button>
                </div>
                {data.confirmPassword && data.password !== data.confirmPassword && (
                    <p className="text-xs text-red-500 mt-1">
                        <i className="fas fa-times-circle mr-1"></i>Passwords do not match
                    </p>
                )}
            </div>

            {/* Notes (optional, shown in checkout) */}
            {showNotes && (
                <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Additional Notes</label>
                    <textarea
                        value={data.notes}
                        onChange={e => onChange('notes', e.target.value)}
                        rows={3}
                        placeholder="Any special requirements or notes for your order..."
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 resize-none bg-white"
                    />
                </div>
            )}

            {/* General error */}
            {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
                    <i className="fas fa-exclamation-triangle mr-2"></i>{error}
                </div>
            )}
        </div>
    );
};

export default RegisterForm;

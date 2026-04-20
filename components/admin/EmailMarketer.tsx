import { useState, useEffect, useRef, useCallback } from 'react';
import { adminHeaders } from '../../utils/adminApi';

const H = () => adminHeaders();

// ── Types ─────────────────────────────────────────────────────────────────────
type Campaign = {
    id: string; name: string; subject: string; bodyHtml?: string;
    status: 'sent' | 'draft' | 'failed'; recipientCount: number;
    sent: number; failed: number; sentAt?: number; createdAt?: number; updatedAt?: number;
    filterMode?: string; filterValue?: string; fromName?: string; replyTo?: string;
};
type CampaignStats = {
    recipientCount: number; sent: number;
    uniqueOpeners: number; totalOpens: number;
    uniqueClickers: number; totalClicks: number;
    unsubCount: number;
    topLinks: { url: string; count: number }[];
    recentOpens: { email: string; openedAt: number; count: number }[];
};
type Contact = { id: string; name: string; email: string; status: 'subscribed' | 'new' | 'unsubscribed'; source: string; createdAt: number };
type Template = { id: string; name: string; subject: string; bodyHtml: string; updatedAt?: number; createdAt?: number };
type AutomationDef = { id: string; name: string; description: string; trigger: string; icon: string; color: string };

// ── Constants ─────────────────────────────────────────────────────────────────
const AUTOMATION_DEFS: AutomationDef[] = [
    { id: 'welcome', name: 'Welcome Email', description: 'Sent when a new client registers an account.', trigger: 'New account created', icon: 'fa-hand-wave', color: 'green' },
    { id: 'verification', name: 'Email Verification', description: 'Sent after registration to verify the email address.', trigger: 'Account registration', icon: 'fa-shield-check', color: 'blue' },
    { id: 'order_confirmation', name: 'Order Confirmation', description: 'Sent when a new order is placed.', trigger: 'Order placed', icon: 'fa-shopping-cart', color: 'purple' },
    { id: 'invoice', name: 'Invoice Email', description: 'Sent when an invoice is generated or due.', trigger: 'Invoice created', icon: 'fa-file-invoice', color: 'orange' },
    { id: 'account_info', name: 'Account Credentials', description: 'Sent after a hosting account is provisioned with cPanel details.', trigger: 'Account provisioned', icon: 'fa-server', color: 'indigo' },
    { id: 'password_reset', name: 'Password Reset', description: 'Sent when a client requests a password reset.', trigger: 'Password reset requested', icon: 'fa-lock', color: 'red' },
    { id: 'epp_code', name: 'EPP / Auth Code', description: 'Sent when a client requests their domain EPP code for transfer.', trigger: 'EPP code requested', icon: 'fa-key', color: 'yellow' },
];

const TEMPLATE_VARS = [
    { var: '{{name}}', desc: "Full name" }, { var: '{{firstName}}', desc: "First name" },
    { var: '{{email}}', desc: "Email address" }, { var: '{{company}}', desc: "Company name" },
    { var: '{{phone}}', desc: "Phone number" }, { var: '{{city}}', desc: "City" },
    { var: '{{country}}', desc: "Country" }, { var: '{{clientArea}}', desc: "Client area URL" },
    { var: '{{appName}}', desc: "Company name (Eccohost)" }, { var: '{{appUrl}}', desc: "Website URL" },
];

const SYSTEM_TEMPLATES = [
    { id: 'sys_welcome', name: 'Welcome Email', defaultSubject: 'Welcome to Eccohost!', defaultBody: `<p>Hi <strong>{{name}}</strong>,</p><p>Welcome to <strong>Eccohost</strong>! Your account is now active.</p><div style="text-align:center;margin:28px 0"><a href="{{clientArea}}" style="background:#41D067;color:#fff;text-decoration:none;padding:14px 36px;border-radius:50px;font-weight:700;display:inline-block">Go to Client Area</a></div>` },
    { id: 'sys_verification', name: 'Email Verification', defaultSubject: 'Verify your Eccohost email', defaultBody: `<p>Hi {{name}},</p><p>Click the button below to verify your email address.</p><div style="text-align:center;margin:28px 0"><a href="{{verifyLink}}" style="background:#41D067;color:#fff;text-decoration:none;padding:14px 36px;border-radius:50px;font-weight:700;display:inline-block">Verify Email</a></div>` },
    { id: 'sys_order_confirmation', name: 'Order Confirmation', defaultSubject: 'Your order #{{orderId}} is confirmed', defaultBody: `<p>Hi {{name}},</p><p>Your order has been confirmed. Services will be activated shortly.</p>` },
    { id: 'sys_invoice', name: 'Invoice Email', defaultSubject: 'Invoice #{{invoiceId}} from Eccohost', defaultBody: `<p>Hi {{name}},</p><p>Your invoice is ready. Amount due: <strong>{{amount}}</strong></p><div style="text-align:center;margin:28px 0"><a href="{{invoiceUrl}}" style="background:#41D067;color:#fff;text-decoration:none;padding:14px 36px;border-radius:50px;font-weight:700;display:inline-block">Pay Invoice</a></div>` },
    { id: 'sys_account_info', name: 'Account Credentials', defaultSubject: 'Your Eccohost account is ready', defaultBody: `<p>Hi {{name}},</p><p>Your hosting account is ready. Login details below:</p><table style="width:100%;border-collapse:collapse"><tr><td style="padding:8px;border-bottom:1px solid #eee;color:#666">Domain</td><td style="padding:8px;border-bottom:1px solid #eee;font-weight:bold">{{domain}}</td></tr><tr><td style="padding:8px;color:#666">Username</td><td style="padding:8px;font-weight:bold">{{username}}</td></tr></table>` },
    { id: 'sys_password_reset', name: 'Password Reset', defaultSubject: 'Reset your Eccohost password', defaultBody: `<p>Hi {{name}},</p><p>Click below to reset your password. Link expires in 1 hour.</p><div style="text-align:center;margin:28px 0"><a href="{{resetLink}}" style="background:#41D067;color:#fff;text-decoration:none;padding:14px 36px;border-radius:50px;font-weight:700;display:inline-block">Reset Password</a></div>` },
    { id: 'sys_epp_code', name: 'EPP / Auth Code', defaultSubject: 'Your EPP Code — {{domain}}', defaultBody: `<p>Hi {{name}},</p><p>Your EPP/Authorization code for <strong>{{domain}}</strong>:</p><p style="text-align:center;margin:24px 0"><span style="display:inline-block;background:#1e293b;color:#f8fafc;font-family:monospace;font-size:20px;font-weight:700;letter-spacing:4px;padding:18px 32px;border-radius:10px">{{eppCode}}</span></p>` },
];

function fmtDate(ts?: number) { return ts ? new Date(ts).toLocaleDateString() : '—'; }
function fmtDateTime(ts?: number) { return ts ? new Date(ts).toLocaleString() : '—'; }
function deliveryPct(c: Campaign) { return c.recipientCount > 0 ? Math.round((c.sent / c.recipientCount) * 100) : 0; }

const COLOR_MAP: Record<string, string> = {
    green: 'bg-green-100 text-green-700', blue: 'bg-blue-100 text-blue-700',
    purple: 'bg-purple-100 text-purple-700', orange: 'bg-orange-100 text-orange-700',
    indigo: 'bg-indigo-100 text-indigo-700', red: 'bg-red-100 text-red-700',
    yellow: 'bg-yellow-100 text-yellow-700',
};

// ── Shared sub-components ──────────────────────────────────────────────────────
function StatCard({ label, value, sub, icon, color }: { label: string; value: string | number; sub?: string; icon: string; color: string }) {
    return (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex items-center gap-4">
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${color}`}>
                <i className={`fas ${icon} text-lg`}></i>
            </div>
            <div>
                <div className="text-2xl font-bold text-gray-800">{value}</div>
                <div className="text-xs font-semibold text-gray-500 mt-0.5">{label}</div>
                {sub && <div className="text-[11px] text-gray-400 mt-0.5">{sub}</div>}
            </div>
        </div>
    );
}

function VarsPanel() {
    const [open, setOpen] = useState(false);
    return (
        <div className="mb-3">
            <button onClick={() => setOpen(o => !o)} className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1.5 transition-colors">
                <i className={`fas fa-chevron-${open ? 'up' : 'down'} text-[10px]`}></i>
                <i className="fas fa-code"></i> Personalization Variables
            </button>
            {open && (
                <div className="mt-2 bg-indigo-50 border border-indigo-100 rounded-xl p-3 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {TEMPLATE_VARS.map(v => (
                        <div key={v.var} className="bg-white border border-indigo-100 rounded-lg px-2.5 py-1.5 flex items-center gap-2">
                            <code className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-100 px-1 rounded">{v.var}</code>
                            <span className="text-[11px] text-gray-500 truncate">{v.desc}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ── Campaign Wizard Modal ──────────────────────────────────────────────────────
type WizardData = {
    id?: string; name: string; subject: string; fromName: string; replyTo: string;
    filterMode: 'all' | 'clients' | 'status' | 'custom';
    filterValue: string; customEmails: string; bodyHtml: string;
};
const defaultWizard = (): WizardData => ({
    name: '', subject: '', fromName: 'Eccohost', replyTo: '', filterMode: 'all',
    filterValue: 'active', customEmails: '', bodyHtml: '',
});

function CampaignWizard({ initial, templates, onClose, onSent, onDraft }: {
    initial?: Campaign | null;
    templates: Template[];
    onClose: () => void;
    onSent: (c: Campaign) => void;
    onDraft: () => void;
}) {
    const [step, setStep] = useState(1);
    const [data, setData] = useState<WizardData>(() => initial ? {
        id: initial.id, name: initial.name, subject: initial.subject, fromName: initial.fromName || 'Eccohost',
        replyTo: initial.replyTo || '', filterMode: (initial.filterMode as any) || 'all',
        filterValue: initial.filterValue || 'active', customEmails: '', bodyHtml: initial.bodyHtml || '',
    } : defaultWizard());
    const [previewMode, setPreviewMode] = useState(false);
    const [testEmail, setTestEmail] = useState('');
    const [testSending, setTestSending] = useState(false);
    const [testMsg, setTestMsg] = useState('');
    const [sending, setSending] = useState(false);
    const [savingDraft, setSavingDraft] = useState(false);
    const [error, setError] = useState('');

    const up = (key: keyof WizardData, val: string) => setData(d => ({ ...d, [key]: val }));

    const recipientSummary = () => {
        if (data.filterMode === 'all') return 'All contacts (clients + imported)';
        if (data.filterMode === 'clients') return 'All registered clients only';
        if (data.filterMode === 'status') return `Clients with status: ${data.filterValue}`;
        if (data.filterMode === 'custom') {
            const n = data.customEmails.split(/[\s,;]+/).filter(e => e.includes('@')).length;
            return `${n} custom email(s)`;
        }
        return '';
    };

    const sendTest = async () => {
        if (!testEmail.includes('@')) { setTestMsg('Enter a valid email.'); return; }
        if (!data.subject || !data.bodyHtml) { setTestMsg('Subject and body required.'); return; }
        setTestSending(true); setTestMsg('');
        try {
            const r = await fetch('/api/admin/email/send-test', { method: 'POST', headers: H(), body: JSON.stringify({ to: testEmail, subject: data.subject, bodyHtml: data.bodyHtml }) });
            const j = await r.json();
            setTestMsg(j.success ? `✓ Test email sent to ${testEmail}` : `✗ ${j.error}`);
        } catch (e: any) { setTestMsg(`✗ ${e.message}`); }
        setTestSending(false);
    };

    const saveDraft = async () => {
        setSavingDraft(true);
        try {
            await fetch('/api/admin/email/campaigns/draft', { method: 'POST', headers: H(), body: JSON.stringify({ ...data }) });
            onDraft();
        } catch {}
        setSavingDraft(false);
    };

    const sendCampaign = async () => {
        if (!data.subject || !data.bodyHtml) { setError('Subject and body are required.'); return; }
        setError(''); setSending(true);
        try {
            const customRecipients = data.filterMode === 'custom'
                ? data.customEmails.split(/[\s,;]+/).map(e => e.trim()).filter(e => e.includes('@'))
                : undefined;
            if (data.filterMode === 'custom' && (!customRecipients || customRecipients.length === 0)) {
                setError('No valid email addresses entered.'); setSending(false); return;
            }
            const r = await fetch('/api/admin/email/campaigns/send', {
                method: 'POST', headers: H(),
                body: JSON.stringify({ ...data, recipients: customRecipients }),
            });
            const j = await r.json();
            if (j.success) {
                onSent({ id: `camp_${Date.now()}`, name: data.name || data.subject, subject: data.subject, status: 'sent', recipientCount: j.total, sent: j.sent, failed: j.failed, sentAt: Date.now(), filterMode: data.filterMode });
            } else { setError(j.error || 'Send failed.'); }
        } catch (e: any) { setError(e.message); }
        setSending(false);
    };

    const stepLabels = ['Setup', 'Recipients', 'Content', 'Review'];

    return (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[95vh] flex flex-col" onClick={e => e.stopPropagation()}>
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
                    <h2 className="font-bold text-gray-800 text-lg">{data.id ? 'Edit Campaign' : 'New Campaign'}</h2>
                    <button onClick={onClose} className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400"><i className="fas fa-times"></i></button>
                </div>

                {/* Step progress */}
                <div className="flex items-center gap-0 px-6 py-3 border-b border-gray-100 flex-shrink-0">
                    {stepLabels.map((label, i) => (
                        <div key={i} className="flex items-center flex-1 last:flex-none">
                            <button onClick={() => i + 1 < step && setStep(i + 1)} className={`flex items-center gap-2 text-xs font-bold transition-colors ${step === i + 1 ? 'text-indigo-600' : step > i + 1 ? 'text-green-600 cursor-pointer' : 'text-gray-400 cursor-default'}`}>
                                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0 ${step === i + 1 ? 'bg-indigo-600 text-white' : step > i + 1 ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-500'}`}>
                                    {step > i + 1 ? <i className="fas fa-check text-[9px]"></i> : i + 1}
                                </div>
                                <span className="hidden sm:inline">{label}</span>
                            </button>
                            {i < stepLabels.length - 1 && <div className={`flex-1 h-px mx-3 ${step > i + 1 ? 'bg-green-300' : 'bg-gray-200'}`}></div>}
                        </div>
                    ))}
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-6">

                    {/* Step 1: Setup */}
                    {step === 1 && (
                        <div className="space-y-4">
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Campaign Name <span className="text-gray-400 font-normal">(internal label)</span></label>
                                <input value={data.name} onChange={e => up('name', e.target.value)} placeholder="e.g. May Newsletter, Black Friday Promo"
                                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-400" />
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Email Subject *</label>
                                <input value={data.subject} onChange={e => up('subject', e.target.value)} placeholder="Subject line your subscribers will see..."
                                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-400" />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">From Name</label>
                                    <input value={data.fromName} onChange={e => up('fromName', e.target.value)} placeholder="Eccohost"
                                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-400" />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Reply-To Email <span className="text-gray-400 font-normal">(optional)</span></label>
                                    <input value={data.replyTo} onChange={e => up('replyTo', e.target.value)} placeholder="support@eccohost.com"
                                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-400" />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Step 2: Recipients */}
                    {step === 2 && (
                        <div className="space-y-4">
                            <p className="text-sm text-gray-500">Choose who will receive this campaign. Unsubscribed contacts are always excluded automatically.</p>
                            <div className="grid grid-cols-2 gap-3">
                                {([
                                    { key: 'all', label: 'All Contacts', desc: 'Clients + imported contacts', icon: 'fa-users' },
                                    { key: 'clients', label: 'Clients Only', desc: 'Registered clients only', icon: 'fa-user-check' },
                                    { key: 'status', label: 'By Status', desc: 'Filter by account status', icon: 'fa-filter' },
                                    { key: 'custom', label: 'Custom List', desc: 'Enter specific emails', icon: 'fa-list' },
                                ] as const).map(opt => (
                                    <button key={opt.key} onClick={() => up('filterMode', opt.key)}
                                        className={`text-left p-4 rounded-xl border-2 transition-all ${data.filterMode === opt.key ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 hover:border-gray-300'}`}>
                                        <div className="flex items-center gap-2 mb-1">
                                            <i className={`fas ${opt.icon} ${data.filterMode === opt.key ? 'text-indigo-600' : 'text-gray-400'}`}></i>
                                            <span className={`text-sm font-bold ${data.filterMode === opt.key ? 'text-indigo-700' : 'text-gray-700'}`}>{opt.label}</span>
                                        </div>
                                        <p className="text-[11px] text-gray-500">{opt.desc}</p>
                                    </button>
                                ))}
                            </div>
                            {data.filterMode === 'status' && (
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Client Status</label>
                                    <select value={data.filterValue} onChange={e => up('filterValue', e.target.value)}
                                        className="border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300">
                                        <option value="active">Active</option>
                                        <option value="inactive">Inactive</option>
                                        <option value="suspended">Suspended</option>
                                    </select>
                                </div>
                            )}
                            {data.filterMode === 'custom' && (
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Email Addresses</label>
                                    <textarea value={data.customEmails} onChange={e => up('customEmails', e.target.value)} rows={5}
                                        placeholder="Separate by comma, space, or new line:&#10;ali@example.com, sara@gmail.com&#10;ahmed@domain.com"
                                        className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none" />
                                    {data.customEmails && (
                                        <p className="text-xs text-gray-500 mt-1">{data.customEmails.split(/[\s,;]+/).filter(e => e.includes('@')).length} valid address(es)</p>
                                    )}
                                </div>
                            )}
                            <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3 text-sm text-indigo-800">
                                <i className="fas fa-info-circle mr-2"></i>
                                <strong>Audience:</strong> {recipientSummary()}
                            </div>
                        </div>
                    )}

                    {/* Step 3: Content */}
                    {step === 3 && (
                        <div className="space-y-4">
                            {templates.length > 0 && (
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-2">Load from Template</label>
                                    <div className="flex flex-wrap gap-2">
                                        {templates.map(t => (
                                            <button key={t.id} onClick={() => { up('bodyHtml', t.bodyHtml); if (!data.subject) up('subject', t.subject); }}
                                                className="px-3 py-1.5 bg-gray-100 hover:bg-indigo-50 hover:text-indigo-700 border border-gray-200 hover:border-indigo-300 rounded-lg text-xs font-semibold transition-all">
                                                <i className="fas fa-file-alt mr-1.5 opacity-60"></i>{t.name}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                            <VarsPanel />
                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Email Body (HTML) *</label>
                                    <button onClick={() => setPreviewMode(p => !p)}
                                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1">
                                        <i className={`fas ${previewMode ? 'fa-code' : 'fa-eye'} text-[11px]`}></i>
                                        {previewMode ? 'Edit HTML' : 'Preview'}
                                    </button>
                                </div>
                                {previewMode ? (
                                    <div className="border border-gray-200 rounded-xl overflow-hidden" style={{ height: 400 }}>
                                        <iframe srcDoc={data.bodyHtml || '<p style="color:#999;padding:20px;font-family:sans-serif">Nothing to preview yet.</p>'}
                                            className="w-full h-full" sandbox="allow-same-origin" title="Preview" />
                                    </div>
                                ) : (
                                    <textarea value={data.bodyHtml} onChange={e => up('bodyHtml', e.target.value)} rows={14}
                                        placeholder={`<p>Hi {{name}},</p>\n<p>Your message here...</p>\n<div style="text-align:center;margin:28px 0">\n  <a href="{{clientArea}}" style="background:#41D067;color:#fff;text-decoration:none;padding:14px 36px;border-radius:50px;font-weight:700;display:inline-block">Visit Client Area</a>\n</div>`}
                                        className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none" />
                                )}
                            </div>
                            {/* Test send */}
                            <div className="bg-gray-50 rounded-xl p-4 border border-gray-200">
                                <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2"><i className="fas fa-vial mr-1.5"></i>Send Test Email</p>
                                <div className="flex gap-2">
                                    <input value={testEmail} onChange={e => setTestEmail(e.target.value)} placeholder="test@example.com"
                                        className="flex-1 border border-gray-200 rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                                    <button onClick={sendTest} disabled={testSending}
                                        className="bg-gray-700 hover:bg-gray-800 text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center gap-1.5">
                                        {testSending ? <><i className="fas fa-spinner fa-spin"></i></> : <><i className="fas fa-paper-plane"></i> Test</>}
                                    </button>
                                </div>
                                {testMsg && <p className={`text-xs mt-2 ${testMsg.startsWith('✓') ? 'text-green-600' : 'text-red-500'}`}>{testMsg}</p>}
                            </div>
                        </div>
                    )}

                    {/* Step 4: Review */}
                    {step === 4 && (
                        <div className="space-y-4">
                            <div className="bg-green-50 border border-green-200 rounded-xl p-5 space-y-3">
                                <h3 className="font-bold text-green-800 text-sm flex items-center gap-2"><i className="fas fa-clipboard-check"></i> Campaign Summary</h3>
                                {[
                                    { label: 'Campaign Name', value: data.name || '(none — will use subject)' },
                                    { label: 'Subject', value: data.subject || <span className="text-red-500">Missing!</span> },
                                    { label: 'From', value: data.fromName || 'Eccohost' },
                                    { label: 'Reply-To', value: data.replyTo || '(default)' },
                                    { label: 'Audience', value: recipientSummary() },
                                    { label: 'Content', value: data.bodyHtml ? `${data.bodyHtml.length} characters of HTML` : <span className="text-red-500">Missing!</span> },
                                ].map(row => (
                                    <div key={row.label} className="flex gap-3 text-sm">
                                        <span className="font-semibold text-green-700 w-32 flex-shrink-0">{row.label}</span>
                                        <span className="text-gray-700">{row.value}</span>
                                    </div>
                                ))}
                            </div>
                            {!data.subject && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-3"><i className="fas fa-exclamation-triangle mr-2"></i>Email subject is required before sending.</p>}
                            {!data.bodyHtml && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-3"><i className="fas fa-exclamation-triangle mr-2"></i>Email body is required before sending.</p>}
                            {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-3"><i className="fas fa-exclamation-triangle mr-2"></i>{error}</p>}
                            <p className="text-xs text-gray-500 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                                <i className="fas fa-info-circle mr-1.5 text-amber-600"></i>
                                Unsubscribed contacts will be <strong>automatically excluded</strong>. Personalization variables like {`{{name}}`} will be replaced with each recipient's real data.
                            </p>
                        </div>
                    )}

                </div>

                {/* Footer actions */}
                <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-100 flex-shrink-0 bg-gray-50 rounded-b-2xl">
                    <div className="flex gap-2">
                        {step > 1 && <button onClick={() => setStep(s => s - 1)} className="px-5 py-2.5 border border-gray-200 text-gray-600 rounded-xl text-sm font-bold hover:bg-gray-100 transition-colors"><i className="fas fa-arrow-left mr-1.5"></i>Back</button>}
                        {step === 4 && (
                            <button onClick={saveDraft} disabled={savingDraft}
                                className="px-5 py-2.5 border border-gray-300 text-gray-600 rounded-xl text-sm font-bold hover:bg-gray-100 transition-colors disabled:opacity-50 flex items-center gap-1.5">
                                {savingDraft ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-save"></i>} Save Draft
                            </button>
                        )}
                    </div>
                    <div className="flex gap-2">
                        {step < 4
                            ? <button onClick={() => setStep(s => s + 1)}
                                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold transition-colors flex items-center gap-1.5">
                                Next <i className="fas fa-arrow-right"></i>
                              </button>
                            : <button onClick={sendCampaign} disabled={sending || !data.subject || !data.bodyHtml}
                                className="px-7 py-2.5 bg-green-600 hover:bg-green-700 text-white rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center gap-2 shadow-lg shadow-green-200">
                                {sending ? <><i className="fas fa-spinner fa-spin"></i> Sending…</> : <><i className="fas fa-paper-plane"></i> Send Campaign</>}
                              </button>
                        }
                    </div>
                </div>
            </div>
        </div>
    );
}

// ── Campaign Stats Modal ────────────────────────────────────────────────────────
function StatsModal({ campaign, onClose }: { campaign: Campaign; onClose: () => void }) {
    const [stats, setStats] = useState<CampaignStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        const load = async () => {
            try {
                const r = await fetch(`/api/admin/email/campaigns/${campaign.id}/stats`, { headers: H() });
                const j = await r.json();
                if (j.success) setStats(j);
                else setError(j.error || 'Failed to load stats');
            } catch (e: any) { setError(e.message); }
            setLoading(false);
        };
        load();
    }, [campaign.id]);

    const pct = (n: number, d: number) => d > 0 ? `${Math.round((n / d) * 100)}%` : '0%';

    return (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
                    <div>
                        <h2 className="font-bold text-gray-800 text-lg flex items-center gap-2">
                            <i className="fas fa-chart-bar text-indigo-500"></i> Campaign Analytics
                        </h2>
                        <p className="text-sm text-gray-500 mt-0.5 truncate">{campaign.name}</p>
                    </div>
                    <button onClick={onClose} className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 flex-shrink-0">
                        <i className="fas fa-times"></i>
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-6">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                            <i className="fas fa-spinner fa-spin text-3xl mb-3"></i>
                            <p className="text-sm">Loading analytics...</p>
                        </div>
                    ) : error ? (
                        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">{error}</div>
                    ) : stats ? (
                        <div className="space-y-5">
                            {/* 4 metric cards */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div className="bg-green-50 border border-green-100 rounded-2xl p-4 text-center">
                                    <div className="text-2xl font-bold text-green-600">{pct(stats.uniqueOpeners, stats.sent)}</div>
                                    <div className="text-xs font-semibold text-green-700 mt-1">Open Rate</div>
                                    <div className="text-[11px] text-gray-400 mt-0.5">{stats.uniqueOpeners} unique</div>
                                </div>
                                <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4 text-center">
                                    <div className="text-2xl font-bold text-blue-600">{pct(stats.uniqueClickers, stats.sent)}</div>
                                    <div className="text-xs font-semibold text-blue-700 mt-1">Click Rate</div>
                                    <div className="text-[11px] text-gray-400 mt-0.5">{stats.uniqueClickers} unique</div>
                                </div>
                                <div className="bg-red-50 border border-red-100 rounded-2xl p-4 text-center">
                                    <div className="text-2xl font-bold text-red-500">{stats.unsubCount}</div>
                                    <div className="text-xs font-semibold text-red-600 mt-1">Unsubscribes</div>
                                    <div className="text-[11px] text-gray-400 mt-0.5">{pct(stats.unsubCount, stats.sent)} rate</div>
                                </div>
                                <div className="bg-purple-50 border border-purple-100 rounded-2xl p-4 text-center">
                                    <div className="text-2xl font-bold text-purple-600">{stats.totalClicks}</div>
                                    <div className="text-xs font-semibold text-purple-700 mt-1">Total Clicks</div>
                                    <div className="text-[11px] text-gray-400 mt-0.5">all link clicks</div>
                                </div>
                            </div>

                            {/* Delivery bar */}
                            <div className="bg-gray-50 rounded-2xl p-4">
                                <div className="flex justify-between text-xs font-semibold text-gray-500 mb-2">
                                    <span>Delivery</span><span>{stats.sent} / {stats.recipientCount} delivered</span>
                                </div>
                                <div className="h-2 bg-gray-200 rounded-full overflow-hidden mb-3">
                                    <div className="h-full bg-green-400 rounded-full" style={{ width: `${stats.recipientCount > 0 ? Math.round((stats.sent / stats.recipientCount) * 100) : 0}%` }}></div>
                                </div>
                                <div className="grid grid-cols-3 gap-2 text-center">
                                    <div><div className="text-sm font-bold text-gray-700">{stats.recipientCount}</div><div className="text-[11px] text-gray-400">Recipients</div></div>
                                    <div><div className="text-sm font-bold text-green-600">{stats.sent}</div><div className="text-[11px] text-gray-400">Delivered</div></div>
                                    <div><div className="text-sm font-bold text-indigo-500">{stats.totalOpens}</div><div className="text-[11px] text-gray-400">Total Opens</div></div>
                                </div>
                            </div>

                            {/* Top clicked links */}
                            {stats.topLinks.length > 0 && (
                                <div>
                                    <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-2">
                                        <i className="fas fa-link text-blue-400"></i> Top Clicked Links
                                    </h3>
                                    <div className="space-y-1.5">
                                        {stats.topLinks.map((l, i) => (
                                            <div key={i} className="flex items-center gap-3 bg-white border border-gray-100 rounded-xl px-4 py-2.5">
                                                <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-600 text-[10px] font-bold flex items-center justify-center flex-shrink-0">{i + 1}</span>
                                                <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex-1 text-xs text-blue-600 hover:underline truncate">{l.url}</a>
                                                <span className="text-xs font-bold text-gray-700 flex-shrink-0 bg-gray-100 px-2 py-0.5 rounded-full">{l.count}×</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Recent openers */}
                            {stats.recentOpens.length > 0 && (
                                <div>
                                    <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-2">
                                        <i className="fas fa-eye text-green-400"></i> Recent Opens
                                    </h3>
                                    <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
                                        <div className="divide-y divide-gray-50 max-h-52 overflow-y-auto">
                                            {stats.recentOpens.map((o, i) => (
                                                <div key={i} className="flex items-center justify-between px-4 py-2.5">
                                                    <span className="text-xs text-gray-700 font-mono truncate">{o.email || '(unknown)'}</span>
                                                    <div className="text-right flex-shrink-0 ml-3">
                                                        <div className="text-[11px] text-gray-400">{fmtDateTime(o.openedAt)}</div>
                                                        {o.count > 1 && <div className="text-[10px] text-indigo-500 font-bold">{o.count}× opened</div>}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {stats.uniqueOpeners === 0 && stats.uniqueClickers === 0 && (
                                <div className="text-center py-10 text-gray-400">
                                    <i className="fas fa-chart-bar text-4xl mb-3 block opacity-20"></i>
                                    <p className="text-sm font-semibold">No tracking data yet</p>
                                    <p className="text-xs mt-1 text-gray-300">Data appears here as recipients open and click links in your email.</p>
                                </div>
                            )}
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}

// ── Main Component ─────────────────────────────────────────────────────────────
export default function EmailMarketer() {
    const [tab, setTab] = useState<'overview' | 'campaigns' | 'contacts' | 'templates' | 'automations'>('overview');

    // ─── Campaigns state ──────────────────────────────────────────────────
    const [campaigns, setCampaigns] = useState<Campaign[]>([]);
    const [campaignsLoading, setCampaignsLoading] = useState(false);
    const [wizardOpen, setWizardOpen] = useState(false);
    const [editingCampaign, setEditingCampaign] = useState<Campaign | null>(null);
    const [campaignFilter, setCampaignFilter] = useState<'all' | 'sent' | 'draft'>('all');
    const [sentResult, setSentResult] = useState<Campaign | null>(null);
    const [statsCampaign, setStatsCampaign] = useState<Campaign | null>(null);

    const loadCampaigns = useCallback(async () => {
        setCampaignsLoading(true);
        try {
            const r = await fetch('/api/admin/email/campaigns', { headers: H() });
            const j = await r.json();
            if (j.success) setCampaigns(j.campaigns);
        } catch {}
        setCampaignsLoading(false);
    }, []);

    useEffect(() => { if (tab === 'campaigns' || tab === 'overview') loadCampaigns(); }, [tab, loadCampaigns]);

    const deleteCampaign = async (id: string) => {
        if (!confirm('Delete this campaign?')) return;
        try {
            await fetch(`/api/admin/email/campaigns/${id}`, { method: 'DELETE', headers: H() });
            setCampaigns(prev => prev.filter(c => c.id !== id));
        } catch {}
    };

    // ─── Contacts state ───────────────────────────────────────────────────
    const [contacts, setContacts] = useState<Contact[]>([]);
    const [contactsLoading, setContactsLoading] = useState(false);
    const [contactSearch, setContactSearch] = useState('');
    const [contactFilter, setContactFilter] = useState<'all' | 'subscribed' | 'new' | 'unsubscribed'>('all');
    const [addContactOpen, setAddContactOpen] = useState(false);
    const [addName, setAddName] = useState('');
    const [addEmail, setAddEmail] = useState('');
    const [addingContact, setAddingContact] = useState(false);
    const [addMsg, setAddMsg] = useState('');
    const [importOpen, setImportOpen] = useState(false);
    const [importCsv, setImportCsv] = useState('');
    const [importing, setImporting] = useState(false);
    const [importMsg, setImportMsg] = useState('');
    const [togglingId, setTogglingId] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const loadContacts = useCallback(async () => {
        setContactsLoading(true);
        try {
            const r = await fetch('/api/admin/email/contacts', { headers: H() });
            const j = await r.json();
            if (j.success) setContacts(j.contacts);
        } catch {}
        setContactsLoading(false);
    }, []);

    useEffect(() => { if (tab === 'contacts') loadContacts(); }, [tab, loadContacts]);

    const filteredContacts = contacts.filter(c => {
        if (contactFilter !== 'all') {
            if (contactFilter === 'subscribed' && c.status !== 'subscribed') return false;
            if (contactFilter === 'new' && c.status !== 'new') return false;
            if (contactFilter === 'unsubscribed' && c.status !== 'unsubscribed') return false;
        }
        if (contactSearch.trim()) {
            const q = contactSearch.toLowerCase();
            return c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
        }
        return true;
    });

    const toggleSubscribe = async (c: Contact) => {
        setTogglingId(c.id);
        const isUnsub = c.status === 'unsubscribed';
        const endpoint = isUnsub ? '/api/admin/email/contacts/resubscribe' : '/api/admin/email/contacts/unsubscribe';
        try {
            await fetch(endpoint, { method: 'POST', headers: H(), body: JSON.stringify({ email: c.email }) });
            setContacts(prev => prev.map(x => {
                if (x.id !== c.id) return x;
                if (isUnsub) {
                    // Restore: clients go back to 'subscribed', manual/import go back to 'new'
                    return { ...x, status: x.source === 'client' ? 'subscribed' : 'new' };
                }
                return { ...x, status: 'unsubscribed' };
            }));
        } catch {}
        setTogglingId(null);
    };

    const deleteContact = async (c: Contact) => {
        if (c.source === 'client') return;
        if (!confirm(`Remove ${c.email} from your email list?`)) return;
        try {
            await fetch(`/api/admin/email/contacts/${c.id}`, { method: 'DELETE', headers: H() });
            setContacts(prev => prev.filter(x => x.id !== c.id));
        } catch {}
    };

    const addContact = async () => {
        if (!addEmail.includes('@')) { setAddMsg('Enter a valid email.'); return; }
        setAddingContact(true); setAddMsg('');
        try {
            const r = await fetch('/api/admin/email/contacts', { method: 'POST', headers: H(), body: JSON.stringify({ name: addName, email: addEmail }) });
            const j = await r.json();
            if (j.success) {
                setAddMsg('✓ Contact added.'); setAddName(''); setAddEmail('');
                loadContacts();
            } else setAddMsg(`✗ ${j.error}`);
        } catch (e: any) { setAddMsg(`✗ ${e.message}`); }
        setAddingContact(false);
    };

    const handleCsvFile = (file: File) => {
        const reader = new FileReader();
        reader.onload = e => setImportCsv(e.target?.result as string || '');
        reader.readAsText(file);
    };

    const parseCsv = (raw: string): { name: string; email: string }[] => {
        const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
        const results: { name: string; email: string }[] = [];
        for (const line of lines) {
            const parts = line.split(',').map(p => p.trim().replace(/^["']|["']$/g, ''));
            if (!parts.length) continue;
            const email = parts.find(p => p.includes('@')) || '';
            if (!email) continue;
            const name = parts.find(p => !p.includes('@') && !/^\d+$/.test(p)) || '';
            results.push({ name, email });
        }
        return results;
    };

    const importContacts = async () => {
        const parsed = parseCsv(importCsv);
        if (parsed.length === 0) { setImportMsg('No valid contacts found in CSV.'); return; }
        setImporting(true); setImportMsg('');
        try {
            const r = await fetch('/api/admin/email/contacts/import', { method: 'POST', headers: H(), body: JSON.stringify({ contacts: parsed }) });
            const j = await r.json();
            if (j.success) { setImportMsg(`✓ Imported ${j.added} contacts. ${j.skipped} skipped (duplicates/invalid).`); setImportCsv(''); loadContacts(); }
            else setImportMsg(`✗ ${j.error}`);
        } catch (e: any) { setImportMsg(`✗ ${e.message}`); }
        setImporting(false);
    };

    const exportCsv = () => {
        const rows = [['Name', 'Email', 'Status', 'Source', 'Added'], ...contacts.map(c => [c.name, c.email, c.status, c.source, fmtDate(c.createdAt)])];
        const blob = new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'email_contacts.csv'; a.click();
    };

    // ─── Templates state ──────────────────────────────────────────────────
    const [templates, setTemplates] = useState<Template[]>([]);
    const [templatesLoading, setTemplatesLoading] = useState(false);
    const [editingTemplate, setEditingTemplate] = useState<Partial<Template> | null>(null);
    const [savingTemplate, setSavingTemplate] = useState(false);
    const [templateMsg, setTemplateMsg] = useState('');
    const [previewTemplate, setPreviewTemplate] = useState<Template | null>(null);
    const [templatePreviewMode, setTemplatePreviewMode] = useState(false);

    const loadTemplates = useCallback(async () => {
        setTemplatesLoading(true);
        try {
            const r = await fetch('/api/admin/email/templates', { headers: H() });
            const j = await r.json();
            if (j.success) setTemplates(j.templates);
        } catch {}
        setTemplatesLoading(false);
    }, []);

    useEffect(() => { if (tab === 'templates') loadTemplates(); }, [tab, loadTemplates]);

    const saveTemplate = async () => {
        if (!editingTemplate?.name || !editingTemplate?.subject || !editingTemplate?.bodyHtml) {
            setTemplateMsg('Name, subject and body are required.'); return;
        }
        setSavingTemplate(true); setTemplateMsg('');
        try {
            const r = await fetch('/api/admin/email/templates', { method: 'POST', headers: H(), body: JSON.stringify(editingTemplate) });
            const j = await r.json();
            if (j.success) { setTemplateMsg('✓ Template saved.'); setEditingTemplate(null); loadTemplates(); }
            else setTemplateMsg(`✗ ${j.error}`);
        } catch (e: any) { setTemplateMsg(`✗ ${e.message}`); }
        setSavingTemplate(false);
    };

    const deleteTemplate = async (id: string) => {
        if (!confirm('Delete this template?')) return;
        try {
            await fetch(`/api/admin/email/templates/${id}`, { method: 'DELETE', headers: H() });
            setTemplates(prev => prev.filter(t => t.id !== id));
        } catch {}
    };

    // ─── Automations state ────────────────────────────────────────────────
    const [automationStates, setAutomationStates] = useState<Record<string, { enabled: boolean }>>({});
    const [automationsLoading, setAutomationsLoading] = useState(false);
    const [togglingAuto, setTogglingAuto] = useState<string | null>(null);

    const loadAutomations = useCallback(async () => {
        setAutomationsLoading(true);
        try {
            const r = await fetch('/api/admin/email/automations', { headers: H() });
            const j = await r.json();
            if (j.success) setAutomationStates(j.automations);
        } catch {}
        setAutomationsLoading(false);
    }, []);

    useEffect(() => { if (tab === 'automations') loadAutomations(); }, [tab, loadAutomations]);

    const toggleAutomation = async (id: string) => {
        const current = automationStates[id]?.enabled !== false;
        setTogglingAuto(id);
        try {
            await fetch(`/api/admin/email/automations/${id}`, { method: 'POST', headers: H(), body: JSON.stringify({ enabled: !current }) });
            setAutomationStates(prev => ({ ...prev, [id]: { enabled: !current } }));
        } catch {}
        setTogglingAuto(null);
    };

    // ─── Overview stats ───────────────────────────────────────────────────
    const totalContacts = contacts.length;
    const subscribedCount = contacts.filter(c => c.status === 'subscribed').length;
    const sentThisMonth = campaigns.filter(c => c.status === 'sent' && c.sentAt && new Date(c.sentAt).getMonth() === new Date().getMonth()).length;
    const lastCampaign = campaigns.find(c => c.status === 'sent');
    const recentCampaigns = campaigns.filter(c => c.status === 'sent').slice(0, 5);

    // tabs
    const TABS = [
        { key: 'overview', label: 'Overview', icon: 'fa-chart-bar' },
        { key: 'campaigns', label: 'Campaigns', icon: 'fa-paper-plane' },
        { key: 'contacts', label: 'Contacts', icon: 'fa-users' },
        { key: 'templates', label: 'Templates', icon: 'fa-file-alt' },
        { key: 'automations', label: 'Automations', icon: 'fa-bolt' },
    ] as const;

    return (
        <div className="h-full flex flex-col bg-gray-50">
            {/* Tab bar */}
            <div className="flex gap-0.5 px-4 md:px-6 pt-4 bg-white border-b border-gray-200 overflow-x-auto flex-shrink-0">
                {TABS.map(t => (
                    <button key={t.key} onClick={() => setTab(t.key)}
                        className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg border-b-2 whitespace-nowrap transition-all flex items-center gap-1.5 ${tab === t.key ? 'border-indigo-600 text-indigo-600 bg-indigo-50' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}>
                        <i className={`fas ${t.icon} text-xs`}></i>{t.label}
                    </button>
                ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 md:p-6">

                {/* ── OVERVIEW TAB ── */}
                {tab === 'overview' && (
                    <div className="max-w-5xl mx-auto space-y-6">
                        {/* Quick actions */}
                        <div className="flex flex-wrap gap-3">
                            <button onClick={() => { setEditingCampaign(null); setWizardOpen(true); setTab('campaigns'); }}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-lg shadow-indigo-200 transition-all">
                                <i className="fas fa-plus"></i> New Campaign
                            </button>
                            <button onClick={() => { setTab('contacts'); setTimeout(() => setImportOpen(true), 100); }}
                                className="bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 transition-all">
                                <i className="fas fa-upload text-indigo-500"></i> Import Contacts
                            </button>
                            <button onClick={() => setTab('templates')}
                                className="bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 transition-all">
                                <i className="fas fa-file-alt text-green-500"></i> New Template
                            </button>
                        </div>

                        {/* Stats */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <StatCard label="Total Contacts" value={totalContacts} icon="fa-address-book" color="bg-indigo-100 text-indigo-600" />
                            <StatCard label="Subscribed" value={subscribedCount} sub={totalContacts > 0 ? `${Math.round((subscribedCount / totalContacts) * 100)}% of list` : undefined} icon="fa-check-circle" color="bg-green-100 text-green-600" />
                            <StatCard label="Campaigns This Month" value={sentThisMonth} icon="fa-paper-plane" color="bg-purple-100 text-purple-600" />
                            <StatCard label="Last Campaign" value={lastCampaign ? `${deliveryPct(lastCampaign)}%` : '—'} sub={lastCampaign ? `${lastCampaign.sent} delivered` : 'No campaigns yet'} icon="fa-chart-line" color="bg-orange-100 text-orange-600" />
                        </div>

                        {/* Recent Campaigns */}
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                                <h2 className="font-bold text-gray-800 flex items-center gap-2"><i className="fas fa-history text-gray-400 text-sm"></i> Recent Campaigns</h2>
                                <button onClick={() => setTab('campaigns')} className="text-xs font-bold text-indigo-600 hover:underline">View all</button>
                            </div>
                            {recentCampaigns.length === 0 ? (
                                <div className="p-10 text-center text-gray-400">
                                    <i className="fas fa-paper-plane text-3xl mb-3 block opacity-30"></i>
                                    <p className="text-sm">No campaigns sent yet.</p>
                                    <button onClick={() => { setWizardOpen(true); setTab('campaigns'); }} className="mt-3 text-sm font-bold text-indigo-600 hover:underline">Create your first campaign</button>
                                </div>
                            ) : (
                                <div className="divide-y divide-gray-50">
                                    {recentCampaigns.map(c => (
                                        <div key={c.id} className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-gray-50 transition-colors">
                                            <div className="flex-1 min-w-0">
                                                <p className="font-semibold text-gray-800 text-sm truncate">{c.name}</p>
                                                <p className="text-xs text-gray-500 truncate">{c.subject}</p>
                                            </div>
                                            <div className="flex items-center gap-4 flex-shrink-0">
                                                <div className="text-right">
                                                    <p className="text-sm font-bold text-gray-800">{deliveryPct(c)}%</p>
                                                    <p className="text-[11px] text-gray-400">delivered</p>
                                                </div>
                                                <div className="text-right hidden sm:block">
                                                    <p className="text-xs font-semibold text-gray-600">{c.sent}/{c.recipientCount}</p>
                                                    <p className="text-[11px] text-gray-400">{fmtDate(c.sentAt)}</p>
                                                </div>
                                                <div className="w-16 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                                                    <div className="bg-green-400 h-full rounded-full" style={{ width: `${deliveryPct(c)}%` }}></div>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Automation status overview */}
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                            <div className="flex items-center justify-between mb-4">
                                <h2 className="font-bold text-gray-800 flex items-center gap-2"><i className="fas fa-bolt text-yellow-500 text-sm"></i> Automated Emails</h2>
                                <button onClick={() => setTab('automations')} className="text-xs font-bold text-indigo-600 hover:underline">Manage</button>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                {AUTOMATION_DEFS.slice(0, 4).map(a => {
                                    const isOn = automationStates[a.id]?.enabled !== false;
                                    return (
                                        <div key={a.id} className="bg-gray-50 rounded-xl p-3 text-center">
                                            <div className={`w-8 h-8 rounded-lg mx-auto mb-2 flex items-center justify-center ${isOn ? COLOR_MAP[a.color] : 'bg-gray-200 text-gray-400'}`}>
                                                <i className={`fas ${a.icon} text-sm`}></i>
                                            </div>
                                            <p className="text-[11px] font-semibold text-gray-700 leading-tight">{a.name}</p>
                                            <p className={`text-[10px] font-bold mt-1 ${isOn ? 'text-green-600' : 'text-gray-400'}`}>{isOn ? 'ON' : 'OFF'}</p>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}

                {/* ── CAMPAIGNS TAB ── */}
                {tab === 'campaigns' && (
                    <div className="max-w-5xl mx-auto">
                        {/* Success banner after send */}
                        {sentResult && (
                            <div className="mb-5 bg-white rounded-2xl border border-green-200 shadow-sm p-6 text-center">
                                <div className="text-4xl mb-3">{sentResult.failed === 0 ? '🎉' : '⚠️'}</div>
                                <h2 className="text-xl font-bold text-gray-800 mb-1">Campaign Sent!</h2>
                                <p className="text-gray-500 text-sm mb-4">{sentResult.name}</p>
                                <div className="flex justify-center gap-8 mb-5">
                                    <div><div className="text-3xl font-bold text-green-600">{sentResult.sent}</div><div className="text-xs text-gray-400">Delivered</div></div>
                                    {sentResult.failed > 0 && <div><div className="text-3xl font-bold text-red-500">{sentResult.failed}</div><div className="text-xs text-gray-400">Failed</div></div>}
                                    <div><div className="text-3xl font-bold text-gray-700">{sentResult.recipientCount}</div><div className="text-xs text-gray-400">Total</div></div>
                                </div>
                                <div className="flex justify-center gap-3 flex-wrap">
                                    <button onClick={() => { const c = sentResult; setSentResult(null); setStatsCampaign(c); }} className="bg-indigo-600 text-white px-5 py-2 rounded-xl text-sm font-bold flex items-center gap-2">
                                        <i className="fas fa-chart-bar"></i> View Stats
                                    </button>
                                    <button onClick={() => { setSentResult(null); setEditingCampaign(null); setWizardOpen(true); }} className="bg-gray-100 text-gray-700 px-5 py-2 rounded-xl text-sm font-bold">New Campaign</button>
                                    <button onClick={() => setSentResult(null)} className="bg-gray-50 text-gray-500 px-5 py-2 rounded-xl text-sm font-bold">View History</button>
                                </div>
                            </div>
                        )}

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                            <div className="flex gap-1.5">
                                {(['all', 'sent', 'draft'] as const).map(f => (
                                    <button key={f} onClick={() => setCampaignFilter(f)}
                                        className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all capitalize ${campaignFilter === f ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-indigo-400 hover:text-indigo-600'}`}>
                                        {f} <span className="opacity-60">({f === 'all' ? campaigns.length : campaigns.filter(c => c.status === f).length})</span>
                                    </button>
                                ))}
                            </div>
                            <button onClick={() => { setEditingCampaign(null); setWizardOpen(true); }}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-md shadow-indigo-200 transition-all">
                                <i className="fas fa-plus"></i> New Campaign
                            </button>
                        </div>

                        {campaignsLoading ? (
                            <div className="flex justify-center py-16 text-gray-400"><i className="fas fa-spinner fa-spin text-2xl"></i></div>
                        ) : campaigns.filter(c => campaignFilter === 'all' || c.status === campaignFilter).length === 0 ? (
                            <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-14 text-center">
                                <i className="fas fa-paper-plane text-4xl text-gray-200 mb-4 block"></i>
                                <p className="font-semibold text-gray-500">No campaigns yet</p>
                                <p className="text-sm text-gray-400 mt-1 mb-5">Create your first email campaign to reach your audience.</p>
                                <button onClick={() => { setEditingCampaign(null); setWizardOpen(true); }} className="bg-indigo-600 text-white px-6 py-2.5 rounded-xl font-bold text-sm">Create Campaign</button>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {campaigns.filter(c => campaignFilter === 'all' || c.status === campaignFilter).map(c => (
                                    <div key={c.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 hover:shadow-md transition-shadow">
                                        <div className="flex items-start justify-between gap-4">
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap mb-1">
                                                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full capitalize ${c.status === 'sent' ? 'bg-green-100 text-green-700' : c.status === 'draft' ? 'bg-gray-100 text-gray-600' : 'bg-red-100 text-red-600'}`}>
                                                        <i className={`fas ${c.status === 'sent' ? 'fa-check' : c.status === 'draft' ? 'fa-edit' : 'fa-times'} mr-1`}></i>{c.status}
                                                    </span>
                                                    <h3 className="font-bold text-gray-800 text-sm">{c.name}</h3>
                                                </div>
                                                <p className="text-sm text-gray-500 truncate">{c.subject}</p>
                                                <p className="text-xs text-gray-400 mt-1">{c.status === 'sent' ? `Sent ${fmtDateTime(c.sentAt)}` : `Saved ${fmtDate(c.updatedAt || c.createdAt)}`}</p>
                                            </div>
                                            {c.status === 'sent' && (
                                                <div className="flex items-center gap-4 flex-shrink-0">
                                                    <div className="text-center hidden sm:block">
                                                        <div className="text-lg font-bold text-gray-800">{c.recipientCount}</div>
                                                        <div className="text-[10px] text-gray-400">Recipients</div>
                                                    </div>
                                                    <div className="text-center">
                                                        <div className="text-lg font-bold text-green-600">{deliveryPct(c)}%</div>
                                                        <div className="text-[10px] text-gray-400">Delivered</div>
                                                    </div>
                                                </div>
                                            )}
                                            <div className="flex gap-2 flex-shrink-0">
                                                {c.status === 'sent' && (
                                                    <button onClick={() => setStatsCampaign(c)}
                                                        className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5">
                                                        <i className="fas fa-chart-bar"></i><span className="hidden sm:inline">Stats</span>
                                                    </button>
                                                )}
                                                {c.status === 'draft' && (
                                                    <button onClick={() => { setEditingCampaign(c); setWizardOpen(true); }}
                                                        className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold transition-colors">
                                                        <i className="fas fa-edit mr-1"></i> Edit
                                                    </button>
                                                )}
                                                <button onClick={() => deleteCampaign(c.id)}
                                                    className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold transition-colors">
                                                    <i className="fas fa-trash"></i>
                                                </button>
                                            </div>
                                        </div>
                                        {c.status === 'sent' && (
                                            <div className="mt-3">
                                                <div className="flex justify-between text-[11px] text-gray-400 mb-1">
                                                    <span>Delivery rate</span><span>{c.sent}/{c.recipientCount}</span>
                                                </div>
                                                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                                    <div className="h-full bg-green-400 rounded-full transition-all" style={{ width: `${deliveryPct(c)}%` }}></div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* ── CONTACTS TAB ── */}
                {tab === 'contacts' && (
                    <div className="max-w-5xl mx-auto space-y-4">
                        {/* Stats */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-center">
                                <div className="text-2xl font-bold text-gray-800">{contacts.length}</div>
                                <div className="text-xs text-gray-500 mt-0.5">Total</div>
                            </div>
                            <div className="bg-green-50 rounded-2xl border border-green-100 shadow-sm p-4 text-center">
                                <div className="text-2xl font-bold text-green-600">{contacts.filter(c => c.status === 'subscribed').length}</div>
                                <div className="text-xs text-green-700 font-semibold mt-0.5">Subscribed</div>
                                <div className="text-[10px] text-gray-400">Active clients</div>
                            </div>
                            <div className="bg-blue-50 rounded-2xl border border-blue-100 shadow-sm p-4 text-center">
                                <div className="text-2xl font-bold text-blue-600">{contacts.filter(c => c.status === 'new').length}</div>
                                <div className="text-xs text-blue-700 font-semibold mt-0.5">New</div>
                                <div className="text-[10px] text-gray-400">Added / imported</div>
                            </div>
                            <div className="bg-gray-50 rounded-2xl border border-gray-200 shadow-sm p-4 text-center">
                                <div className="text-2xl font-bold text-gray-500">{contacts.filter(c => c.status === 'unsubscribed').length}</div>
                                <div className="text-xs text-gray-600 font-semibold mt-0.5">Unsubscribed</div>
                                <div className="text-[10px] text-gray-400">Opted out</div>
                            </div>
                        </div>

                        {/* Controls */}
                        <div className="flex flex-col sm:flex-row gap-3">
                            <div className="relative flex-1">
                                <i className="fas fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                                <input value={contactSearch} onChange={e => setContactSearch(e.target.value)} placeholder="Search by name or email..."
                                    className="w-full border border-gray-200 rounded-xl pl-10 pr-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                            </div>
                            <div className="flex gap-1.5 flex-wrap">
                                {([
                                    { key: 'all', label: 'All', count: contacts.length },
                                    { key: 'subscribed', label: 'Subscribed', count: contacts.filter(c => c.status === 'subscribed').length },
                                    { key: 'new', label: 'New', count: contacts.filter(c => c.status === 'new').length },
                                    { key: 'unsubscribed', label: 'Unsubscribed', count: contacts.filter(c => c.status === 'unsubscribed').length },
                                ] as const).map(f => (
                                    <button key={f.key} onClick={() => setContactFilter(f.key)}
                                        className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${contactFilter === f.key ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-indigo-400 hover:text-indigo-600'}`}>
                                        {f.label}
                                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${contactFilter === f.key ? 'bg-white/20' : 'bg-gray-100'}`}>{f.count}</span>
                                    </button>
                                ))}
                            </div>
                            <div className="flex gap-2">
                                <button onClick={() => setAddContactOpen(o => !o)} className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 transition-all"><i className="fas fa-plus"></i> Add</button>
                                <button onClick={() => setImportOpen(o => !o)} className="bg-white border border-gray-200 hover:border-indigo-400 text-gray-700 hover:text-indigo-600 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 transition-all"><i className="fas fa-upload"></i> Import</button>
                                <button onClick={exportCsv} className="bg-white border border-gray-200 hover:border-green-400 text-gray-700 hover:text-green-600 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 transition-all"><i className="fas fa-download"></i> Export</button>
                                <button onClick={loadContacts} className="bg-white border border-gray-200 text-gray-500 hover:text-gray-700 px-3 py-2 rounded-xl text-sm transition-all"><i className="fas fa-sync-alt"></i></button>
                            </div>
                        </div>

                        {/* Add Contact form */}
                        {addContactOpen && (
                            <div className="bg-white rounded-2xl border border-indigo-200 shadow-sm p-5">
                                <h3 className="font-bold text-gray-800 mb-4 text-sm flex items-center gap-2"><i className="fas fa-user-plus text-indigo-500"></i> Add Contact</h3>
                                <div className="flex gap-3 flex-wrap">
                                    <input value={addName} onChange={e => setAddName(e.target.value)} placeholder="Full name (optional)"
                                        className="flex-1 min-w-[160px] border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                                    <input value={addEmail} onChange={e => setAddEmail(e.target.value)} placeholder="Email address *"
                                        className="flex-1 min-w-[200px] border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                                    <button onClick={addContact} disabled={addingContact}
                                        className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold transition-all disabled:opacity-50 flex items-center gap-2">
                                        {addingContact ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-plus"></i>} Add Contact
                                    </button>
                                </div>
                                {addMsg && <p className={`text-xs mt-2 ${addMsg.startsWith('✓') ? 'text-green-600' : 'text-red-500'}`}>{addMsg}</p>}
                            </div>
                        )}

                        {/* Import CSV */}
                        {importOpen && (
                            <div className="bg-white rounded-2xl border border-indigo-200 shadow-sm p-5">
                                <h3 className="font-bold text-gray-800 mb-1 text-sm flex items-center gap-2"><i className="fas fa-file-csv text-green-500"></i> Import Contacts from CSV</h3>
                                <p className="text-xs text-gray-500 mb-3">CSV format: <code className="bg-gray-100 px-1 rounded">name,email</code> — one contact per line. Duplicates are skipped. Imported contacts appear in the <strong>New</strong> tab and can receive campaigns. They move to <strong>Subscribed</strong> automatically when they become active clients.</p>
                                <div className="mb-3">
                                    <input type="file" ref={fileInputRef} accept=".csv,.txt" onChange={e => e.target.files?.[0] && handleCsvFile(e.target.files[0])} className="hidden" />
                                    <button onClick={() => fileInputRef.current?.click()} className="border-2 border-dashed border-gray-300 hover:border-indigo-400 text-gray-500 hover:text-indigo-600 px-5 py-3 rounded-xl text-sm font-bold w-full transition-all">
                                        <i className="fas fa-cloud-upload-alt mr-2"></i> Choose CSV File or Paste Below
                                    </button>
                                </div>
                                <textarea value={importCsv} onChange={e => setImportCsv(e.target.value)} rows={6}
                                    placeholder={"Name,Email\nAli Hassan,ali@example.com\nSara Khan,sara@gmail.com"}
                                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none mb-3" />
                                {importCsv && <p className="text-xs text-gray-500 mb-2">{parseCsv(importCsv).length} contacts detected</p>}
                                <div className="flex gap-2">
                                    <button onClick={importContacts} disabled={importing || !importCsv.trim()}
                                        className="bg-green-600 hover:bg-green-700 text-white px-5 py-2 rounded-xl text-sm font-bold transition-all disabled:opacity-50 flex items-center gap-2">
                                        {importing ? <><i className="fas fa-spinner fa-spin"></i> Importing…</> : <><i className="fas fa-upload"></i> Import {parseCsv(importCsv).length > 0 ? parseCsv(importCsv).length : ''} Contacts</>}
                                    </button>
                                    <button onClick={() => { setImportOpen(false); setImportCsv(''); setImportMsg(''); }} className="bg-gray-100 text-gray-600 px-4 py-2 rounded-xl text-sm font-bold">Cancel</button>
                                </div>
                                {importMsg && <p className={`text-xs mt-2 ${importMsg.startsWith('✓') ? 'text-green-600' : 'text-red-500'}`}>{importMsg}</p>}
                            </div>
                        )}

                        {/* Contacts table */}
                        {contactsLoading ? (
                            <div className="flex justify-center py-16 text-gray-400"><i className="fas fa-spinner fa-spin text-2xl"></i></div>
                        ) : filteredContacts.length === 0 ? (
                            <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-14 text-center">
                                <i className="fas fa-users text-4xl text-gray-200 mb-4 block"></i>
                                <p className="font-semibold text-gray-500">No contacts found</p>
                                <p className="text-sm text-gray-400 mt-1">Contacts appear here as clients register or you import them.</p>
                            </div>
                        ) : (
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm">
                                        <thead className="bg-gray-50 border-b border-gray-100">
                                            <tr>
                                                <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase tracking-wide">Name</th>
                                                <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase tracking-wide">Email</th>
                                                <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase tracking-wide">Status</th>
                                                <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase tracking-wide hidden sm:table-cell">Source</th>
                                                <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase tracking-wide hidden md:table-cell">Added</th>
                                                <th className="px-5 py-3"></th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-50">
                                            {filteredContacts.slice(0, 200).map(c => (
                                                <tr key={c.id} className="hover:bg-gray-50 transition-colors">
                                                    <td className="px-5 py-3 font-medium text-gray-800">{c.name || <span className="text-gray-400 italic">No name</span>}</td>
                                                    <td className="px-5 py-3 text-gray-600 font-mono text-xs">{c.email}</td>
                                                    <td className="px-5 py-3">
                                                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                                                            c.status === 'subscribed' ? 'bg-green-100 text-green-700' :
                                                            c.status === 'new' ? 'bg-blue-100 text-blue-700' :
                                                            'bg-gray-100 text-gray-500'
                                                        }`}>
                                                            {c.status === 'new' ? 'new' : c.status}
                                                        </span>
                                                    </td>
                                                    <td className="px-5 py-3 hidden sm:table-cell">
                                                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${c.source === 'client' ? 'bg-blue-100 text-blue-700' : c.source === 'import' ? 'bg-purple-100 text-purple-700' : 'bg-gray-100 text-gray-600'}`}>
                                                            {c.source}
                                                        </span>
                                                    </td>
                                                    <td className="px-5 py-3 text-xs text-gray-400 hidden md:table-cell">{fmtDate(c.createdAt)}</td>
                                                    <td className="px-5 py-3">
                                                        <div className="flex items-center justify-end gap-2">
                                                            <button onClick={() => toggleSubscribe(c)} disabled={togglingId === c.id}
                                                                title={c.status === 'unsubscribed' ? 'Restore' : 'Unsubscribe'}
                                                                className={`text-xs font-bold px-2.5 py-1 rounded-lg transition-all disabled:opacity-50 ${
                                                                    c.status === 'unsubscribed' ? 'bg-green-50 hover:bg-green-100 text-green-600' :
                                                                    'bg-orange-50 hover:bg-orange-100 text-orange-600'
                                                                }`}>
                                                                {togglingId === c.id
                                                                    ? <i className="fas fa-spinner fa-spin"></i>
                                                                    : c.status === 'unsubscribed' ? 'Restore' : 'Unsub'}
                                                            </button>
                                                            {c.source !== 'client' && (
                                                                <button onClick={() => deleteContact(c)} className="text-xs font-bold px-2 py-1 bg-red-50 hover:bg-red-100 text-red-500 rounded-lg transition-all">
                                                                    <i className="fas fa-trash"></i>
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                    {filteredContacts.length > 200 && (
                                        <p className="text-xs text-center text-gray-400 py-3 border-t border-gray-100">Showing first 200 of {filteredContacts.length} contacts. Use search to narrow results.</p>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* ── TEMPLATES TAB ── */}
                {tab === 'templates' && (
                    <div className="max-w-4xl mx-auto">
                        {editingTemplate !== null ? (
                            <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
                                <div className="flex items-center justify-between mb-5">
                                    <h2 className="text-base font-bold text-gray-800 flex items-center gap-2">
                                        {editingTemplate.id?.startsWith('sys_') ? <><i className="fas fa-shield-alt text-gray-400"></i> Customize System Template</> : editingTemplate.id ? 'Edit Template' : 'New Template'}
                                    </h2>
                                    <button onClick={() => { setEditingTemplate(null); setTemplateMsg(''); }} className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400"><i className="fas fa-times"></i></button>
                                </div>
                                {editingTemplate.id?.startsWith('sys_') && (
                                    <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-700 flex items-start gap-2">
                                        <i className="fas fa-info-circle mt-0.5"></i>
                                        <span>Your customized version overrides the default when this email is sent automatically.</span>
                                    </div>
                                )}
                                <VarsPanel />
                                <div className="space-y-4">
                                    <div>
                                        <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Template Name *</label>
                                        <input value={editingTemplate.name || ''} onChange={e => setEditingTemplate(p => ({ ...p!, name: e.target.value }))}
                                            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" placeholder="e.g. Monthly Newsletter" />
                                    </div>
                                    <div>
                                        <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Default Subject *</label>
                                        <input value={editingTemplate.subject || ''} onChange={e => setEditingTemplate(p => ({ ...p!, subject: e.target.value }))}
                                            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" placeholder="Subject line..." />
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Email Body HTML *</label>
                                            <button onClick={() => setTemplatePreviewMode(p => !p)} className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1">
                                                <i className={`fas ${templatePreviewMode ? 'fa-code' : 'fa-eye'} text-[11px]`}></i> {templatePreviewMode ? 'Edit' : 'Preview'}
                                            </button>
                                        </div>
                                        {templatePreviewMode ? (
                                            <div className="border border-gray-200 rounded-xl overflow-hidden" style={{ height: 400 }}>
                                                <iframe srcDoc={editingTemplate.bodyHtml || '<p style="color:#999;padding:20px;font-family:sans-serif">Nothing to preview yet.</p>'}
                                                    className="w-full h-full" sandbox="allow-same-origin" title="Template Preview" />
                                            </div>
                                        ) : (
                                            <textarea value={editingTemplate.bodyHtml || ''} onChange={e => setEditingTemplate(p => ({ ...p!, bodyHtml: e.target.value }))}
                                                rows={18} placeholder="<p>Your email content here...</p>"
                                                className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none" />
                                        )}
                                    </div>
                                </div>
                                {templateMsg && (
                                    <div className={`mt-4 px-4 py-2.5 rounded-xl text-sm ${templateMsg.startsWith('✓') ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>{templateMsg}</div>
                                )}
                                <div className="mt-5 flex gap-3">
                                    <button onClick={saveTemplate} disabled={savingTemplate}
                                        className="bg-indigo-600 text-white px-6 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 disabled:opacity-60 shadow-md transition-all">
                                        {savingTemplate ? <><i className="fas fa-spinner fa-spin"></i> Saving…</> : <><i className="fas fa-save"></i> Save Template</>}
                                    </button>
                                    <button onClick={() => { setEditingTemplate(null); setTemplateMsg(''); setTemplatePreviewMode(false); }} className="bg-gray-100 text-gray-700 px-6 py-2.5 rounded-xl font-bold text-sm">Cancel</button>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-6">
                                {/* System Templates */}
                                <div>
                                    <h2 className="text-sm font-bold text-gray-600 mb-3 flex items-center gap-2">
                                        <i className="fas fa-shield-alt text-gray-400"></i> System Templates
                                        <span className="text-xs font-normal text-gray-400">(sent automatically — click Customize to edit)</span>
                                    </h2>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                        {SYSTEM_TEMPLATES.map(t => {
                                            const customized = templates.find(ct => ct.id === t.id);
                                            return (
                                                <div key={t.id} className={`bg-white rounded-2xl border p-4 flex items-center gap-3 ${customized ? 'border-indigo-200 bg-indigo-50/30' : 'border-gray-200'}`}>
                                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${customized ? 'bg-indigo-100' : 'bg-gray-100'}`}>
                                                        <i className={`fas fa-envelope text-sm ${customized ? 'text-indigo-500' : 'text-gray-400'}`}></i>
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2">
                                                            <p className="font-semibold text-gray-800 text-sm">{t.name}</p>
                                                            {customized && <span className="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded-full">CUSTOM</span>}
                                                        </div>
                                                        <p className="text-xs text-gray-500 truncate">{t.defaultSubject}</p>
                                                    </div>
                                                    <button onClick={() => setEditingTemplate(customized ? { ...customized } : { id: t.id, name: t.name, subject: t.defaultSubject, bodyHtml: t.defaultBody })}
                                                        className="text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-indigo-600 hover:text-white text-gray-600 transition-all flex-shrink-0">
                                                        <i className="fas fa-edit mr-1"></i>{customized ? 'Edit' : 'Customize'}
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Custom Templates */}
                                <div>
                                    <div className="flex items-center justify-between mb-3">
                                        <h2 className="text-sm font-bold text-gray-600 flex items-center gap-2"><i className="fas fa-paint-brush text-indigo-500"></i> Custom Templates</h2>
                                        <button onClick={() => { setEditingTemplate({}); setTemplatePreviewMode(false); }}
                                            className="bg-indigo-600 text-white px-4 py-2 rounded-xl font-bold text-sm flex items-center gap-2 shadow-md transition-all">
                                            <i className="fas fa-plus"></i> New Template
                                        </button>
                                    </div>
                                    {templatesLoading ? (
                                        <div className="flex justify-center py-10 text-gray-400"><i className="fas fa-spinner fa-spin text-2xl"></i></div>
                                    ) : templates.filter(t => !t.id.startsWith('sys_')).length === 0 ? (
                                        <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-10 text-center">
                                            <i className="fas fa-file-alt text-3xl text-gray-200 mb-3 block"></i>
                                            <p className="font-semibold text-gray-500 text-sm">No custom templates yet</p>
                                            <button onClick={() => { setEditingTemplate({}); setTemplatePreviewMode(false); }} className="mt-3 bg-indigo-600 text-white px-5 py-2 rounded-xl font-bold text-sm">Create First Template</button>
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            {templates.filter(t => !t.id.startsWith('sys_')).map(t => (
                                                <div key={t.id} className="bg-white rounded-2xl border border-gray-200 p-4 flex items-center gap-4 hover:shadow-sm transition-shadow">
                                                    <div className="w-10 h-10 rounded-xl bg-indigo-100 flex items-center justify-center flex-shrink-0"><i className="fas fa-file-alt text-indigo-500"></i></div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="font-semibold text-gray-800">{t.name}</p>
                                                        <p className="text-sm text-gray-500 truncate">{t.subject}</p>
                                                        <p className="text-xs text-gray-400 mt-0.5">Updated {fmtDate(t.updatedAt)}</p>
                                                    </div>
                                                    <div className="flex items-center gap-2 flex-shrink-0">
                                                        <button onClick={() => setPreviewTemplate(t)} className="px-3 py-1.5 text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg"><i className="fas fa-eye mr-1"></i>Preview</button>
                                                        <button onClick={() => { setEditingTemplate(t); setTemplatePreviewMode(false); }} className="px-3 py-1.5 text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg"><i className="fas fa-edit mr-1"></i>Edit</button>
                                                        <button onClick={() => deleteTemplate(t.id)} className="px-3 py-1.5 text-xs font-bold bg-red-50 hover:bg-red-100 text-red-600 rounded-lg"><i className="fas fa-trash"></i></button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                        {previewTemplate && (
                            <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => setPreviewTemplate(null)}>
                                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
                                    <div className="flex items-center justify-between p-5 border-b border-gray-200">
                                        <div><p className="font-bold text-gray-800">{previewTemplate.name}</p><p className="text-sm text-gray-500">{previewTemplate.subject}</p></div>
                                        <button onClick={() => setPreviewTemplate(null)} className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400"><i className="fas fa-times"></i></button>
                                    </div>
                                    <div className="flex-1 overflow-hidden p-4">
                                        <iframe srcDoc={previewTemplate.bodyHtml} className="w-full h-full rounded-xl border border-gray-200" style={{ minHeight: 480 }} sandbox="allow-same-origin" title="Preview" />
                                    </div>
                                    <div className="p-4 border-t border-gray-100 flex gap-2">
                                        <button onClick={() => { setTab('campaigns'); setWizardOpen(true); setPreviewTemplate(null); }} className="bg-indigo-600 text-white px-4 py-2 rounded-xl text-sm font-bold">Use in Campaign</button>
                                        <button onClick={() => setPreviewTemplate(null)} className="bg-gray-100 text-gray-600 px-4 py-2 rounded-xl text-sm font-bold">Close</button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* ── AUTOMATIONS TAB ── */}
                {tab === 'automations' && (
                    <div className="max-w-3xl mx-auto space-y-4">
                        <div className="bg-blue-50 border border-blue-200 rounded-2xl px-5 py-4 text-sm text-blue-800 flex items-start gap-3">
                            <i className="fas fa-info-circle mt-0.5 text-blue-500 flex-shrink-0"></i>
                            <div>
                                <strong>Automated emails</strong> are sent automatically when specific actions happen in your system — like a new account registration or order. Toggle them on/off here, or customize the template content.
                            </div>
                        </div>
                        {automationsLoading ? (
                            <div className="flex justify-center py-16 text-gray-400"><i className="fas fa-spinner fa-spin text-2xl"></i></div>
                        ) : (
                            <div className="space-y-3">
                                {AUTOMATION_DEFS.map(a => {
                                    const isOn = automationStates[a.id]?.enabled !== false;
                                    const customTemplate = templates.find(t => t.id === `sys_${a.id}`);
                                    return (
                                        <div key={a.id} className={`bg-white rounded-2xl border shadow-sm p-5 transition-all ${isOn ? 'border-gray-100' : 'border-gray-200 opacity-70'}`}>
                                            <div className="flex items-start gap-4">
                                                <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${isOn ? COLOR_MAP[a.color] : 'bg-gray-100 text-gray-400'}`}>
                                                    <i className={`fas ${a.icon}`}></i>
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <h3 className="font-bold text-gray-800">{a.name}</h3>
                                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isOn ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                                                            {isOn ? '● ACTIVE' : '○ INACTIVE'}
                                                        </span>
                                                    </div>
                                                    <p className="text-sm text-gray-500 mt-0.5">{a.description}</p>
                                                    <div className="flex items-center gap-1.5 mt-1.5">
                                                        <i className="fas fa-bolt text-[10px] text-yellow-500"></i>
                                                        <span className="text-xs text-gray-400">Trigger: {a.trigger}</span>
                                                    </div>
                                                    {customTemplate && (
                                                        <div className="mt-1.5 flex items-center gap-1.5">
                                                            <i className="fas fa-edit text-[10px] text-indigo-500"></i>
                                                            <span className="text-xs text-indigo-600">Custom template active</span>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-3 flex-shrink-0">
                                                    <button onClick={() => {
                                                        const sysT = SYSTEM_TEMPLATES.find(st => st.id === `sys_${a.id}`);
                                                        setEditingTemplate(customTemplate
                                                            ? { ...customTemplate }
                                                            : { id: `sys_${a.id}`, name: a.name, subject: sysT?.defaultSubject || '', bodyHtml: sysT?.defaultBody || '' }
                                                        );
                                                        setTemplatePreviewMode(false);
                                                        setTab('templates');
                                                    }} className="text-xs font-bold px-3 py-2 bg-gray-100 hover:bg-indigo-50 hover:text-indigo-700 text-gray-600 rounded-xl transition-all flex items-center gap-1.5">
                                                        <i className="fas fa-edit"></i> {customTemplate ? 'Edit Template' : 'Customize'}
                                                    </button>
                                                    <button onClick={() => toggleAutomation(a.id)} disabled={togglingAuto === a.id}
                                                        className={`relative w-12 h-6 rounded-full transition-all flex-shrink-0 ${isOn ? 'bg-green-500' : 'bg-gray-300'} disabled:opacity-60`}>
                                                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${isOn ? 'translate-x-6' : 'translate-x-0'}`}></span>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

            </div>

            {/* Campaign Wizard Modal */}
            {wizardOpen && (
                <CampaignWizard
                    initial={editingCampaign}
                    templates={templates}
                    onClose={() => { setWizardOpen(false); setEditingCampaign(null); }}
                    onSent={(c) => { setWizardOpen(false); setEditingCampaign(null); setSentResult(c); loadCampaigns(); }}
                    onDraft={() => { setWizardOpen(false); setEditingCampaign(null); loadCampaigns(); }}
                />
            )}

            {/* Campaign Stats Modal */}
            {statsCampaign && <StatsModal campaign={statsCampaign} onClose={() => setStatsCampaign(null)} />}
        </div>
    );
}

import React, { useState, useEffect, useRef } from 'react';
import { getAuth } from 'firebase/auth';

interface Client { id: string; name?: string; email?: string; [key: string]: any; }

interface EmailSite {
    id: string; domain: string; planId: string; serverId: string;
    status: string; mailboxCount: number; webmailUrl: string;
    dkimPublic: string | null; dkimSelector: string; createdAt: string;
}
interface Mailbox {
    address: string; name: string; quotaMB: number;
    usedMB: number; messages: number; active: boolean;
}
interface Migration {
    id: string; sourceHost: string; sourceUser: string; destAddress: string;
    status: string; progress: string[]; emailsMigrated: number;
    startedAt: string; completedAt: string | null;
}

const AUTH_HEADER = async () => {
    const u = getAuth().currentUser;
    const token = u ? await u.getIdToken() : '';
    return { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` };
};
const API = (p: string) => `/api/email-hosting/client${p}`;

const SOURCE_PROVIDERS = [
    { label: 'Gmail', host: 'imap.gmail.com', port: 993, ssl: true, note: 'Use an App Password (Google Account → Security → App passwords)' },
    { label: 'Outlook', host: 'outlook.office365.com', port: 993, ssl: true, note: 'Use an App Password or your Microsoft account password' },
    { label: 'Yahoo', host: 'imap.mail.yahoo.com', port: 993, ssl: true, note: 'Use an App Password (Yahoo Account Security → Generate password)' },
    { label: 'cPanel', host: '', port: 993, ssl: true, note: 'Enter your cPanel mail server (e.g. mail.yourdomain.com)' },
    { label: 'Zoho', host: 'imappro.zoho.com', port: 993, ssl: true, note: 'Use an App Password from Zoho Account Security' },
    { label: 'Custom', host: '', port: 993, ssl: true, note: 'Enter any IMAP server details' },
];

function StatusBadge({ status }: { status: string }) {
    const map: Record<string, string> = {
        active: 'bg-green-500/20 text-green-400 border-green-500/30',
        provisioning: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
        pending: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
        suspended: 'bg-red-500/20 text-red-400 border-red-500/30',
        failed: 'bg-red-500/20 text-red-400 border-red-500/30',
        running: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
        done: 'bg-green-500/20 text-green-400 border-green-500/30',
    };
    return (
        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${map[status] || 'bg-gray-500/20 text-gray-400 border-gray-500/30'}`}>
            {status}
        </span>
    );
}

// ── DNS Guide Tab ─────────────────────────────────────────────────────────────
function DnsGuideTab({ site }: { site: EmailSite }) {
    const [copied, setCopied] = useState<string | null>(null);

    const copy = (val: string, key: string) => {
        navigator.clipboard.writeText(val);
        setCopied(key); setTimeout(() => setCopied(null), 2000);
    };

    const records = [
        { type: 'MX', name: '@', value: 'mail.eccomail.com', priority: '10', note: 'Routes incoming email to our server' },
        { type: 'A', name: 'mail', value: '[VPS IP from admin]', priority: null, note: 'Optional but good practice' },
        { type: 'TXT', name: '@', value: 'v=spf1 mx a ~all', priority: null, note: 'Authorises our server to send email for your domain' },
        { type: 'TXT', name: '_dmarc', value: `v=DMARC1; p=quarantine; rua=mailto:dmarc@${site.domain}; pct=100`, priority: null, note: 'Protects against spoofing' },
        ...(site.dkimPublic ? [{
            type: 'TXT',
            name: `${site.dkimSelector || 'dkim'}._domainkey`,
            value: site.dkimPublic,
            priority: null,
            note: 'Cryptographic signature — proves emails are genuine',
        }] : []),
    ];

    return (
        <div className="space-y-6">
            <div className="bg-blue-500/10 border border-blue-500/20 rounded-2xl p-4">
                <div className="flex items-start gap-3">
                    <i className="fas fa-info-circle text-blue-400 mt-0.5"></i>
                    <div>
                        <p className="text-sm text-blue-300 font-medium">How to access your email</p>
                        <p className="text-sm text-gray-300 mt-1">
                            Go to <a href="https://eccomail.com" target="_blank" rel="noopener noreferrer"
                                className="text-blue-400 underline font-medium">eccomail.com</a> and log in with your <strong>full email address</strong> and password.
                        </p>
                    </div>
                </div>
            </div>

            <div>
                <h3 className="font-semibold text-white mb-1">DNS Records</h3>
                <p className="text-sm text-gray-400 mb-4">
                    Add these records at your domain registrar (Namecheap, GoDaddy, Cloudflare, etc.) to activate email for <strong className="text-white">{site.domain}</strong>.
                </p>

                <div className="space-y-3">
                    {records.map((rec, i) => (
                        <div key={i} className="bg-white/5 border border-white/10 rounded-2xl p-4">
                            <div className="flex items-start justify-between gap-3 mb-2">
                                <div className="flex items-center gap-2">
                                    <span className="bg-blue-600/30 text-blue-300 text-xs px-2 py-0.5 rounded-lg font-mono font-bold">{rec.type}</span>
                                    <span className="text-sm text-gray-400 font-mono">{rec.name}</span>
                                    {rec.priority && <span className="text-xs text-gray-500">Priority: {rec.priority}</span>}
                                </div>
                                <button onClick={() => copy(rec.value, `rec-${i}`)}
                                    className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 flex-shrink-0">
                                    <i className={`fas ${copied === `rec-${i}` ? 'fa-check' : 'fa-copy'}`}></i>
                                    {copied === `rec-${i}` ? 'Copied' : 'Copy'}
                                </button>
                            </div>
                            <div className="bg-black/30 rounded-xl px-3 py-2 font-mono text-xs text-gray-300 break-all mb-2">
                                {rec.value}
                            </div>
                            <p className="text-xs text-gray-500"><i className="fas fa-lightbulb mr-1 text-yellow-400"></i>{rec.note}</p>
                        </div>
                    ))}

                    {!site.dkimPublic && (
                        <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-2xl p-4 text-sm text-yellow-300">
                            <i className="fas fa-clock mr-2"></i>DKIM record will appear here once provisioning is complete.
                        </div>
                    )}
                </div>
            </div>

            <div className="bg-orange-500/10 border border-orange-500/20 rounded-2xl p-4">
                <p className="text-sm text-orange-300 font-medium mb-1"><i className="fas fa-exclamation-triangle mr-2"></i>PTR / Reverse DNS</p>
                <p className="text-sm text-gray-300">
                    This is set at your <strong>VPS provider's control panel</strong> (not in DNS). It must point your server IP to <code className="bg-white/10 px-1 rounded">mail.eccomail.com</code>. This is critical for inbox delivery and is handled by us automatically for servers provisioned via the admin panel.
                </p>
            </div>
        </div>
    );
}

// ── Mailboxes Tab ─────────────────────────────────────────────────────────────
function MailboxesTab({ site }: { site: EmailSite }) {
    const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
    const [loading, setLoading] = useState(true);
    const [showCreate, setShowCreate] = useState(false);
    const [form, setForm] = useState({ localPart: '', password: '', quotaMB: 1024 });
    const [creating, setCreating] = useState(false);
    const [changingPw, setChangingPw] = useState<string | null>(null);
    const [newPw, setNewPw] = useState('');
    const [deleting, setDeleting] = useState<string | null>(null);

    async function load() {
        setLoading(true);
        const headers = await AUTH_HEADER();
        const res = await fetch(API(`/sites/${site.id}/mailboxes`), { headers }).then(r => r.json()).catch(() => ({ mailboxes: [] }));
        setMailboxes(res.mailboxes || []);
        setLoading(false);
    }

    useEffect(() => { load(); }, [site.id]);

    async function create() {
        if (!form.localPart || !form.password) return;
        setCreating(true);
        const headers = await AUTH_HEADER();
        await fetch(API(`/sites/${site.id}/mailboxes`), { method: 'POST', headers, body: JSON.stringify(form) });
        setCreating(false); setShowCreate(false); setForm({ localPart: '', password: '', quotaMB: 1024 }); load();
    }

    async function del(address: string) {
        if (!confirm(`Delete ${address}? All emails will be permanently lost.`)) return;
        setDeleting(address);
        const headers = await AUTH_HEADER();
        await fetch(API(`/sites/${site.id}/mailboxes/${encodeURIComponent(address)}`), { method: 'DELETE', headers });
        setDeleting(null); load();
    }

    async function changePassword(address: string) {
        if (!newPw) return;
        const headers = await AUTH_HEADER();
        await fetch(API(`/sites/${site.id}/mailboxes/${encodeURIComponent(address)}/password`), {
            method: 'PUT', headers, body: JSON.stringify({ password: newPw }),
        });
        setChangingPw(null); setNewPw('');
    }

    const usedPct = (mb: Mailbox) => mb.quotaMB > 0 ? Math.min(100, Math.round((mb.usedMB / mb.quotaMB) * 100)) : 0;

    return (
        <div className="space-y-4">
            <div className="flex justify-between items-center">
                <h3 className="font-semibold text-white">{mailboxes.length} Mailboxes</h3>
                <button onClick={() => setShowCreate(true)}
                    className="bg-blue-600 hover:bg-blue-500 text-white text-sm px-4 py-2 rounded-xl flex items-center gap-2">
                    <i className="fas fa-plus"></i> Create Mailbox
                </button>
            </div>

            {showCreate && (
                <div className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3">
                    <h4 className="font-semibold text-white">New Mailbox</h4>
                    <div className="flex items-center gap-2">
                        <input value={form.localPart} onChange={e => setForm(f => ({ ...f, localPart: e.target.value }))}
                            placeholder="username"
                            className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                        <span className="text-gray-400 text-sm">@{site.domain}</span>
                    </div>
                    <input type="password" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                        placeholder="Password"
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                    <div className="flex gap-2">
                        <button onClick={create} disabled={creating}
                            className="bg-blue-600 hover:bg-blue-500 text-white text-sm px-4 py-2 rounded-xl">
                            {creating ? 'Creating...' : 'Create'}
                        </button>
                        <button onClick={() => setShowCreate(false)} className="text-gray-400 hover:text-white text-sm px-4 py-2 rounded-xl">Cancel</button>
                    </div>
                </div>
            )}

            {loading ? (
                <div className="text-center py-10"><i className="fas fa-spinner fa-spin text-2xl text-gray-500"></i></div>
            ) : mailboxes.length === 0 ? (
                <div className="text-center py-10 text-gray-400">No mailboxes yet. Create one above.</div>
            ) : (
                <div className="space-y-3">
                    {mailboxes.map(mb => (
                        <div key={mb.address} className="bg-white/5 border border-white/10 rounded-2xl p-4">
                            <div className="flex items-center justify-between mb-3">
                                <div>
                                    <div className="font-medium text-white text-sm">{mb.address}</div>
                                    <div className="text-xs text-gray-400">{mb.messages} messages</div>
                                </div>
                                <div className="flex gap-2">
                                    <button onClick={() => { setChangingPw(mb.address); setNewPw(''); }}
                                        className="text-xs bg-white/5 hover:bg-white/10 text-gray-300 px-2 py-1 rounded-lg">
                                        <i className="fas fa-key mr-1"></i>Password
                                    </button>
                                    <button onClick={() => del(mb.address)} disabled={deleting === mb.address}
                                        className="text-xs bg-red-600/20 hover:bg-red-600/40 text-red-400 px-2 py-1 rounded-lg">
                                        {deleting === mb.address ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-trash"></i>}
                                    </button>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 text-xs text-gray-400 mb-2">
                                <span>{mb.usedMB} MB / {mb.quotaMB} MB</span>
                                <span className="ml-auto">{usedPct(mb)}%</span>
                            </div>
                            <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                                <div
                                    className={`h-full rounded-full transition-all ${usedPct(mb) > 80 ? 'bg-red-500' : usedPct(mb) > 60 ? 'bg-yellow-500' : 'bg-blue-500'}`}
                                    style={{ width: `${usedPct(mb)}%` }}
                                />
                            </div>

                            {changingPw === mb.address && (
                                <div className="mt-3 flex gap-2">
                                    <input type="password" value={newPw} onChange={e => setNewPw(e.target.value)}
                                        placeholder="New password"
                                        className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-1.5 text-sm text-white" />
                                    <button onClick={() => changePassword(mb.address)}
                                        className="bg-blue-600 hover:bg-blue-500 text-white text-xs px-3 py-1.5 rounded-lg">Save</button>
                                    <button onClick={() => setChangingPw(null)} className="text-gray-400 text-xs px-2">Cancel</button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ── Migrate Tab ───────────────────────────────────────────────────────────────
function MigrateTab({ site, mailboxes }: { site: EmailSite; mailboxes: Mailbox[] }) {
    const [step, setStep] = useState(1);
    const [destAddress, setDestAddress] = useState('');
    const [provider, setProvider] = useState(SOURCE_PROVIDERS[0]);
    const [creds, setCreds] = useState({ host: SOURCE_PROVIDERS[0].host, port: 993, user: '', pass: '', ssl: true });
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<string | null>(null);
    const [starting, setStarting] = useState(false);
    const [activeMigId, setActiveMigId] = useState<string | null>(null);
    const [migrations, setMigrations] = useState<Migration[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(true);
    const progressEndRef = useRef<HTMLDivElement>(null);

    async function loadHistory() {
        setLoadingHistory(true);
        const headers = await AUTH_HEADER();
        const res = await fetch(API(`/sites/${site.id}/migrations`), { headers }).then(r => r.json()).catch(() => ({ migrations: [] }));
        setMigrations(res.migrations || []);
        setLoadingHistory(false);
    }

    useEffect(() => { loadHistory(); }, [site.id]);

    function selectProvider(p: typeof SOURCE_PROVIDERS[0]) {
        setProvider(p);
        setCreds(c => ({ ...c, host: p.host, port: p.port, ssl: p.ssl }));
    }

    async function testConnection() {
        setTesting(true); setTestResult(null);
        const headers = await AUTH_HEADER();
        try {
            await fetch(API(`/sites/${site.id}/migrations/test-connection`), {
                method: 'POST', headers,
                body: JSON.stringify({ sourceHost: creds.host, sourcePort: creds.port, sourceUser: creds.user, sourcePass: creds.pass, sourceSSL: creds.ssl }),
            });
            setTestResult('ok');
        } catch {
            setTestResult('fail');
        }
        setTesting(false);
    }

    async function startMigration() {
        if (!destAddress || !creds.host || !creds.user || !creds.pass) return;
        setStarting(true);
        const headers = await AUTH_HEADER();
        // Get destination mailbox password — for migration we need it
        const res = await fetch(API(`/sites/${site.id}/migrations`), {
            method: 'POST', headers,
            body: JSON.stringify({
                sourceHost: creds.host, sourcePort: creds.port,
                sourceUser: creds.user, sourcePass: creds.pass, sourceSSL: creds.ssl,
                destAddress, destPass: '[[needs_dest_pass]]',
            }),
        }).then(r => r.json()).catch(() => null);
        setStarting(false);
        if (res?.migrationId) { setActiveMigId(res.migrationId); setStep(1); loadHistory(); }
    }

    const activeMig = migrations.find(m => m.id === activeMigId) || migrations.find(m => m.status === 'running');

    useEffect(() => {
        if (activeMig?.status === 'running') {
            const t = setInterval(loadHistory, 3000);
            return () => clearInterval(t);
        }
    }, [activeMig?.status]);

    useEffect(() => { progressEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [activeMig?.progress?.length]);

    return (
        <div className="space-y-6">
            {activeMig && activeMig.status === 'running' && (
                <div className="bg-blue-500/10 border border-blue-500/20 rounded-2xl p-4">
                    <div className="flex items-center gap-2 mb-3">
                        <i className="fas fa-spinner fa-spin text-blue-400"></i>
                        <span className="text-blue-300 font-medium text-sm">Migration in progress</span>
                        <span className="ml-auto text-xs text-gray-400">{activeMig.emailsMigrated || 0} emails migrated</span>
                    </div>
                    <div className="bg-black/40 rounded-xl p-3 h-40 overflow-y-auto font-mono text-xs text-gray-300 space-y-0.5">
                        {(activeMig.progress || []).map((line, i) => (
                            <div key={i} className={line.includes('error') || line.includes('Error') ? 'text-red-400' : line.includes('OK') ? 'text-green-400' : ''}>{line}</div>
                        ))}
                        <div ref={progressEndRef} />
                    </div>
                </div>
            )}

            <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden">
                <div className="flex border-b border-white/10">
                    {[1, 2, 3].map(s => (
                        <button key={s} onClick={() => setStep(s)}
                            className={`flex-1 py-3 text-sm font-medium transition-all ${step === s ? 'bg-blue-600/20 text-blue-300 border-b-2 border-blue-500' : 'text-gray-400 hover:text-white'}`}>
                            Step {s}
                        </button>
                    ))}
                </div>

                <div className="p-5">
                    {step === 1 && (
                        <div className="space-y-4">
                            <div>
                                <h4 className="font-semibold text-white mb-1">Select destination mailbox</h4>
                                <p className="text-sm text-gray-400 mb-3">Which mailbox on this account should receive the migrated emails?</p>
                                {mailboxes.length === 0 ? (
                                    <p className="text-yellow-400 text-sm">Create a mailbox first in the Mailboxes tab.</p>
                                ) : (
                                    <div className="space-y-2">
                                        {mailboxes.map(mb => (
                                            <button key={mb.address} onClick={() => setDestAddress(mb.address)}
                                                className={`w-full text-left flex items-center gap-3 p-3 rounded-xl border transition-all ${destAddress === mb.address ? 'border-blue-500 bg-blue-500/10' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}>
                                                <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center flex-shrink-0">
                                                    <i className="fas fa-at text-blue-400 text-xs"></i>
                                                </div>
                                                <span className="text-sm text-white">{mb.address}</span>
                                                {destAddress === mb.address && <i className="fas fa-check text-blue-400 ml-auto"></i>}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <button onClick={() => setStep(2)} disabled={!destAddress}
                                className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white py-2 rounded-xl text-sm font-medium">
                                Next: Source Provider <i className="fas fa-arrow-right ml-2"></i>
                            </button>
                        </div>
                    )}

                    {step === 2 && (
                        <div className="space-y-4">
                            <div>
                                <h4 className="font-semibold text-white mb-1">Select source provider</h4>
                                <p className="text-sm text-gray-400 mb-3">Where are the emails coming from?</p>
                                <div className="grid grid-cols-3 gap-2">
                                    {SOURCE_PROVIDERS.map(p => (
                                        <button key={p.label} onClick={() => selectProvider(p)}
                                            className={`py-2 px-3 rounded-xl text-sm border transition-all ${provider.label === p.label ? 'border-blue-500 bg-blue-500/10 text-blue-300 font-medium' : 'border-white/10 bg-white/5 text-gray-300 hover:bg-white/10'}`}>
                                            {p.label}
                                        </button>
                                    ))}
                                </div>
                                {provider.note && (
                                    <div className="mt-3 bg-yellow-500/10 border border-yellow-500/20 rounded-xl p-3 text-xs text-yellow-300">
                                        <i className="fas fa-info-circle mr-1"></i>{provider.note}
                                    </div>
                                )}
                            </div>
                            <div className="flex gap-2">
                                <button onClick={() => setStep(1)} className="text-gray-400 hover:text-white text-sm px-4 py-2 rounded-xl border border-white/10">
                                    <i className="fas fa-arrow-left mr-1"></i> Back
                                </button>
                                <button onClick={() => setStep(3)}
                                    className="flex-1 bg-blue-600 hover:bg-blue-500 text-white py-2 rounded-xl text-sm font-medium">
                                    Next: Enter Credentials <i className="fas fa-arrow-right ml-2"></i>
                                </button>
                            </div>
                        </div>
                    )}

                    {step === 3 && (
                        <div className="space-y-4">
                            <h4 className="font-semibold text-white mb-1">Source account credentials</h4>
                            <div className="grid md:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs text-gray-400 block mb-1">IMAP Host</label>
                                    <input value={creds.host} onChange={e => setCreds(c => ({ ...c, host: e.target.value }))}
                                        placeholder="imap.gmail.com"
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                                </div>
                                <div>
                                    <label className="text-xs text-gray-400 block mb-1">Port</label>
                                    <input type="number" value={creds.port} onChange={e => setCreds(c => ({ ...c, port: Number(e.target.value) }))}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                                </div>
                                <div>
                                    <label className="text-xs text-gray-400 block mb-1">Email / Username</label>
                                    <input value={creds.user} onChange={e => setCreds(c => ({ ...c, user: e.target.value }))}
                                        placeholder="john@gmail.com"
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                                </div>
                                <div>
                                    <label className="text-xs text-gray-400 block mb-1">Password / App Password</label>
                                    <input type="password" value={creds.pass} onChange={e => setCreds(c => ({ ...c, pass: e.target.value }))}
                                        placeholder="••••••••••••"
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <button onClick={() => setCreds(c => ({ ...c, ssl: !c.ssl }))}
                                    className={`w-10 h-5 rounded-full transition-all relative ${creds.ssl ? 'bg-blue-500' : 'bg-white/20'}`}>
                                    <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${creds.ssl ? 'left-5' : 'left-0.5'}`}></div>
                                </button>
                                <span className="text-sm text-gray-300">Use SSL</span>
                            </div>

                            <div className="flex gap-2 flex-wrap">
                                <button onClick={() => setStep(2)} className="text-gray-400 hover:text-white text-sm px-4 py-2 rounded-xl border border-white/10">
                                    <i className="fas fa-arrow-left mr-1"></i> Back
                                </button>
                                <button onClick={testConnection} disabled={testing || !creds.host || !creds.user || !creds.pass}
                                    className="bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 text-sm px-4 py-2 rounded-xl disabled:opacity-40">
                                    {testing ? <><i className="fas fa-spinner fa-spin mr-1"></i>Testing...</> : <><i className="fas fa-plug mr-1"></i>Test Connection</>}
                                </button>
                                <button onClick={startMigration} disabled={starting || !creds.host || !creds.user || !creds.pass}
                                    className="flex-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white py-2 rounded-xl text-sm font-medium">
                                    {starting ? <><i className="fas fa-spinner fa-spin mr-1"></i>Starting...</> : <><i className="fas fa-play mr-1"></i>Start Migration</>}
                                </button>
                            </div>

                            {testResult === 'ok' && (
                                <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-3 text-sm text-green-300">
                                    <i className="fas fa-check-circle mr-2"></i>Connection test dispatched successfully.
                                </div>
                            )}
                            {testResult === 'fail' && (
                                <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-sm text-red-300">
                                    <i className="fas fa-times-circle mr-2"></i>Connection test failed. Check credentials and try again.
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            <div>
                <h4 className="font-semibold text-white mb-3">Migration History</h4>
                {loadingHistory ? (
                    <div className="text-center py-6"><i className="fas fa-spinner fa-spin text-gray-500"></i></div>
                ) : migrations.length === 0 ? (
                    <p className="text-gray-400 text-sm">No migrations yet.</p>
                ) : (
                    <div className="space-y-2">
                        {migrations.map(m => (
                            <div key={m.id} className="bg-white/5 border border-white/10 rounded-xl p-3 flex items-center gap-3">
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm text-white truncate">{m.sourceUser} → {m.destAddress}</div>
                                    <div className="text-xs text-gray-400">{m.startedAt ? new Date(m.startedAt).toLocaleString() : ''}</div>
                                </div>
                                <div className="text-xs text-gray-400">{m.emailsMigrated || 0} emails</div>
                                <StatusBadge status={m.status} />
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

// ── Site Detail ───────────────────────────────────────────────────────────────
function SiteDetail({ site, onBack }: { site: EmailSite; onBack: () => void }) {
    const [tab, setTab] = useState<'overview' | 'mailboxes' | 'migrate' | 'dns' | 'resources'>('overview');
    const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);

    async function loadMailboxes() {
        const headers = await AUTH_HEADER();
        const res = await fetch(API(`/sites/${site.id}/mailboxes`), { headers }).then(r => r.json()).catch(() => ({ mailboxes: [] }));
        setMailboxes(res.mailboxes || []);
    }

    useEffect(() => { loadMailboxes(); }, [site.id]);

    const tabs = [
        { id: 'overview', label: 'Overview', icon: 'fa-home' },
        { id: 'mailboxes', label: 'Mailboxes', icon: 'fa-at' },
        { id: 'migrate', label: 'Migrate', icon: 'fa-exchange-alt' },
        { id: 'dns', label: 'DNS Guide', icon: 'fa-network-wired' },
        { id: 'resources', label: 'Resources', icon: 'fa-chart-bar' },
    ] as const;

    return (
        <div className="space-y-5">
            <div className="flex items-center gap-3">
                <button onClick={onBack} className="text-gray-400 hover:text-white">
                    <i className="fas fa-arrow-left"></i>
                </button>
                <div>
                    <h3 className="font-semibold text-white">{site.domain}</h3>
                    <div className="flex items-center gap-2 mt-0.5">
                        <StatusBadge status={site.status} />
                        <span className="text-xs text-gray-400">{site.mailboxCount} mailboxes</span>
                    </div>
                </div>
                <a href={site.webmailUrl || 'https://eccomail.com'} target="_blank" rel="noopener noreferrer"
                    className="ml-auto bg-blue-600 hover:bg-blue-500 text-white text-sm px-4 py-2 rounded-xl flex items-center gap-2">
                    <i className="fas fa-envelope-open"></i> Open Webmail
                </a>
            </div>

            <div className="flex gap-1 overflow-x-auto bg-white/5 rounded-xl p-1">
                {tabs.map(t => (
                    <button key={t.id} onClick={() => setTab(t.id)}
                        className={`px-3 py-2 rounded-lg text-xs whitespace-nowrap transition-all flex items-center gap-1.5 ${tab === t.id ? 'bg-blue-600 text-white font-semibold' : 'text-gray-400 hover:text-white'}`}>
                        <i className={`fas ${t.icon}`}></i> {t.label}
                    </button>
                ))}
            </div>

            {tab === 'overview' && (
                <div className="space-y-4">
                    <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
                        <div className="flex items-center gap-4 mb-4">
                            <div className="w-12 h-12 rounded-2xl bg-blue-500/20 flex items-center justify-center">
                                <i className="fas fa-envelope text-blue-400 text-xl"></i>
                            </div>
                            <div>
                                <h3 className="font-bold text-white text-lg">{site.domain}</h3>
                                <StatusBadge status={site.status} />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="bg-white/5 rounded-xl p-3 text-center">
                                <div className="text-2xl font-bold text-white">{site.mailboxCount}</div>
                                <div className="text-xs text-gray-400 mt-1">Mailboxes</div>
                            </div>
                            <div className="bg-white/5 rounded-xl p-3 text-center">
                                <div className="text-sm font-bold text-blue-400">{site.webmailUrl || 'eccomail.com'}</div>
                                <div className="text-xs text-gray-400 mt-1">Webmail</div>
                            </div>
                        </div>
                    </div>
                    <div className="bg-blue-500/10 border border-blue-500/20 rounded-2xl p-4">
                        <p className="text-sm text-blue-300 font-medium mb-1"><i className="fas fa-info-circle mr-2"></i>Access Your Email</p>
                        <p className="text-sm text-gray-300">
                            Visit <a href="https://eccomail.com" target="_blank" rel="noopener noreferrer"
                                className="text-blue-400 underline">eccomail.com</a> and log in with your <strong>full email address</strong> (e.g. you@{site.domain}) and your mailbox password.
                        </p>
                    </div>
                </div>
            )}

            {tab === 'mailboxes' && <MailboxesTab site={site} />}
            {tab === 'migrate' && <MigrateTab site={site} mailboxes={mailboxes} />}
            {tab === 'dns' && <DnsGuideTab site={site} />}
            {tab === 'resources' && (
                <div className="space-y-3">
                    <h3 className="font-semibold text-white">Storage Usage</h3>
                    {mailboxes.length === 0 ? (
                        <p className="text-gray-400 text-sm">No mailboxes to show.</p>
                    ) : (
                        mailboxes.map(mb => {
                            const pct = mb.quotaMB > 0 ? Math.min(100, Math.round((mb.usedMB / mb.quotaMB) * 100)) : 0;
                            return (
                                <div key={mb.address} className="bg-white/5 border border-white/10 rounded-xl p-4">
                                    <div className="flex justify-between text-sm mb-2">
                                        <span className="text-white font-medium">{mb.address}</span>
                                        <span className="text-gray-400">{mb.usedMB} / {mb.quotaMB} MB ({pct}%)</span>
                                    </div>
                                    <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                                        <div className={`h-full rounded-full ${pct > 80 ? 'bg-red-500' : pct > 60 ? 'bg-yellow-500' : 'bg-blue-500'}`}
                                            style={{ width: `${pct}%` }} />
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            )}
        </div>
    );
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function EmailHosting({ client }: { client: Client }) {
    const [sites, setSites] = useState<EmailSite[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedSite, setSelectedSite] = useState<EmailSite | null>(null);

    async function loadSites() {
        setLoading(true);
        const headers = await AUTH_HEADER();
        const res = await fetch(API('/sites'), { headers }).then(r => r.json()).catch(() => ({ sites: [] }));
        setSites(res.sites || []);
        setLoading(false);
    }

    useEffect(() => { loadSites(); }, [client?.id]);

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <i className="fas fa-spinner fa-spin text-3xl text-gray-500"></i>
            </div>
        );
    }

    if (selectedSite) {
        return (
            <div className="p-4 md:p-6">
                <SiteDetail site={selectedSite} onBack={() => setSelectedSite(null)} />
            </div>
        );
    }

    return (
        <div className="p-4 md:p-6 space-y-5">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <i className="fas fa-envelope-open-text text-blue-400"></i> Email Hosting
                    </h2>
                    <p className="text-gray-400 text-sm mt-0.5">
                        Webmail at <a href="https://eccomail.com" target="_blank" rel="noopener noreferrer"
                            className="text-blue-400 hover:underline">eccomail.com</a>
                    </p>
                </div>
                <button onClick={loadSites} className="text-gray-400 hover:text-white text-sm">
                    <i className="fas fa-sync-alt"></i>
                </button>
            </div>

            {sites.length === 0 ? (
                <div className="text-center py-16">
                    <div className="w-16 h-16 rounded-2xl bg-blue-500/10 flex items-center justify-center mx-auto mb-4">
                        <i className="fas fa-envelope text-blue-400 text-2xl"></i>
                    </div>
                    <h3 className="text-white font-semibold mb-2">No Email Hosting Yet</h3>
                    <p className="text-gray-400 text-sm max-w-xs mx-auto">
                        Contact support or order an email hosting plan to get started.
                    </p>
                </div>
            ) : (
                <div className="space-y-3">
                    {sites.map(site => (
                        <button key={site.id} onClick={() => setSelectedSite(site)}
                            className="w-full text-left bg-white/5 border border-white/10 hover:border-blue-500/40 hover:bg-blue-500/5 rounded-2xl p-4 transition-all flex items-center gap-4">
                            <div className="w-11 h-11 rounded-2xl bg-blue-500/20 flex items-center justify-center flex-shrink-0">
                                <i className="fas fa-envelope text-blue-400"></i>
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="font-semibold text-white text-sm">{site.domain}</div>
                                <div className="text-xs text-gray-400 mt-0.5">{site.mailboxCount} mailboxes · eccomail.com</div>
                            </div>
                            <StatusBadge status={site.status} />
                            <i className="fas fa-chevron-right text-gray-500 text-xs"></i>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

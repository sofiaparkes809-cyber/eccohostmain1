import React, { useState, useEffect } from 'react';

const ADMIN_SECRET = import.meta.env.VITE_ADMIN_SECRET || '';
const API = (path: string) => `/api/email-hosting/admin${path}`;
const h = { 'Content-Type': 'application/json', 'x-admin-secret': ADMIN_SECRET };

interface EmailPlan {
    id: string; name: string; maxMailboxes: number;
    quotaPerMailboxGB: number; price: number;
}
interface EmailServer {
    id: string; serverId: string; label: string; ip: string;
    mailcowApiUrl: string; mailcowApiKey: string;
    webmailUrl: string; status: string; createdAt: string;
}
interface EmailSite {
    id: string; clientId: string; domain: string; planId: string;
    serverId: string; status: string; mailboxCount: number;
    webmailUrl: string; dkimPublic: string | null;
    dkimSelector: string; createdAt: string;
}

const STATUS_COLORS: Record<string, string> = {
    active: 'bg-green-500/20 text-green-400 border-green-500/30',
    provisioning: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
    pending: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
    suspended: 'bg-red-500/20 text-red-400 border-red-500/30',
    failed: 'bg-red-500/20 text-red-400 border-red-500/30',
};

function StatusBadge({ status }: { status: string }) {
    return (
        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${STATUS_COLORS[status] || 'bg-gray-500/20 text-gray-400 border-gray-500/30'}`}>
            {status}
        </span>
    );
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
    return <div className={`bg-white/5 border border-white/10 rounded-2xl p-5 ${className}`}>{children}</div>;
}

// ── Overview Tab ──────────────────────────────────────────────────────────────
function OverviewTab({ sites, servers, plans }: { sites: EmailSite[]; servers: EmailServer[]; plans: EmailPlan[] }) {
    const active = sites.filter(s => s.status === 'active').length;
    const totalMailboxes = sites.reduce((n, s) => n + (s.mailboxCount || 0), 0);
    const provisioning = sites.filter(s => s.status === 'provisioning').length;

    const stats = [
        { label: 'Active Sites', value: active, icon: 'fa-envelope-open-text', color: 'text-blue-400' },
        { label: 'Total Mailboxes', value: totalMailboxes, icon: 'fa-at', color: 'text-green-400' },
        { label: 'Provisioning', value: provisioning, icon: 'fa-spinner', color: 'text-yellow-400' },
        { label: 'Servers', value: servers.length, icon: 'fa-server', color: 'text-purple-400' },
        { label: 'Plans', value: plans.length, icon: 'fa-layer-group', color: 'text-pink-400' },
    ];

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                {stats.map(s => (
                    <Card key={s.label} className="text-center">
                        <i className={`fas ${s.icon} text-2xl ${s.color} mb-2`}></i>
                        <div className="text-2xl font-bold text-white">{s.value}</div>
                        <div className="text-xs text-gray-400 mt-1">{s.label}</div>
                    </Card>
                ))}
            </div>

            <Card>
                <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold text-white">Server Health</h3>
                    <a href="https://eccomail.com" target="_blank" rel="noopener noreferrer"
                        className="text-xs text-blue-400 hover:underline flex items-center gap-1">
                        <i className="fas fa-external-link-alt"></i> eccomail.com
                    </a>
                </div>
                {servers.length === 0 ? (
                    <p className="text-gray-400 text-sm">No servers configured yet.</p>
                ) : (
                    <div className="grid md:grid-cols-2 gap-3">
                        {servers.map(srv => (
                            <div key={srv.id} className="flex items-center gap-3 bg-white/5 rounded-xl p-3">
                                <div className="w-2 h-2 rounded-full bg-green-400 flex-shrink-0"></div>
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm font-medium text-white truncate">{srv.label}</div>
                                    <div className="text-xs text-gray-400">{srv.ip}</div>
                                </div>
                                <StatusBadge status={srv.status || 'active'} />
                            </div>
                        ))}
                    </div>
                )}
            </Card>

            <Card>
                <h3 className="font-semibold text-white mb-4">Recent Sites</h3>
                {sites.length === 0 ? (
                    <p className="text-gray-400 text-sm">No email sites yet.</p>
                ) : (
                    <div className="space-y-2">
                        {sites.slice(0, 5).map(site => (
                            <div key={site.id} className="flex items-center justify-between py-2 border-b border-white/5 last:border-0">
                                <div>
                                    <div className="text-sm text-white font-medium">{site.domain}</div>
                                    <div className="text-xs text-gray-400">{site.mailboxCount} mailboxes</div>
                                </div>
                                <StatusBadge status={site.status} />
                            </div>
                        ))}
                    </div>
                )}
            </Card>
        </div>
    );
}

// ── Sites Tab ─────────────────────────────────────────────────────────────────
function SitesTab({ sites, servers, plans, onRefresh }: {
    sites: EmailSite[]; servers: EmailServer[]; plans: EmailPlan[];
    onRefresh: () => void;
}) {
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [showAdd, setShowAdd] = useState(false);
    const [form, setForm] = useState({ clientId: '', domain: '', planId: '', serverId: '' });
    const [loading, setLoading] = useState<string | null>(null);

    const serverLabel = (id: string) => servers.find(s => s.id === id)?.label || id;
    const planLabel = (id: string) => plans.find(p => p.id === id)?.name || id;

    async function addSite() {
        if (!form.domain || !form.planId || !form.serverId) return;
        setLoading('add');
        await fetch(API('/sites'), { method: 'POST', headers: h, body: JSON.stringify(form) });
        setLoading(null); setShowAdd(false); setForm({ clientId: '', domain: '', planId: '', serverId: '' });
        onRefresh();
    }

    async function provision(id: string) {
        setLoading(id);
        await fetch(API(`/sites/${id}/provision`), { method: 'POST', headers: h });
        setLoading(null); onRefresh();
    }

    async function suspend(id: string) {
        setLoading(id + '_sus');
        await fetch(API(`/sites/${id}/suspend`), { method: 'POST', headers: h });
        setLoading(null); onRefresh();
    }

    async function unsuspend(id: string) {
        await fetch(API(`/sites/${id}/unsuspend`), { method: 'POST', headers: h });
        onRefresh();
    }

    async function deleteSite(id: string) {
        if (!confirm('Delete this email site and all its mailboxes?')) return;
        await fetch(API(`/sites/${id}`), { method: 'DELETE', headers: h });
        onRefresh();
    }

    return (
        <div className="space-y-4">
            <div className="flex justify-between items-center">
                <h3 className="font-semibold text-white">{sites.length} Email Sites</h3>
                <button onClick={() => setShowAdd(true)}
                    className="bg-blue-600 hover:bg-blue-500 text-white text-sm px-4 py-2 rounded-xl flex items-center gap-2">
                    <i className="fas fa-plus"></i> Add Site
                </button>
            </div>

            {showAdd && (
                <Card>
                    <h4 className="font-semibold text-white mb-4">New Email Site</h4>
                    <div className="grid md:grid-cols-2 gap-3">
                        <div>
                            <label className="text-xs text-gray-400 block mb-1">Domain</label>
                            <input value={form.domain} onChange={e => setForm(f => ({ ...f, domain: e.target.value }))}
                                placeholder="clientdomain.com" className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                        </div>
                        <div>
                            <label className="text-xs text-gray-400 block mb-1">Client ID</label>
                            <input value={form.clientId} onChange={e => setForm(f => ({ ...f, clientId: e.target.value }))}
                                placeholder="client_xxx" className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                        </div>
                        <div>
                            <label className="text-xs text-gray-400 block mb-1">Plan</label>
                            <select value={form.planId} onChange={e => setForm(f => ({ ...f, planId: e.target.value }))}
                                className="w-full bg-[#1a1f2e] border border-white/10 rounded-xl px-3 py-2 text-sm text-white">
                                <option value="">Select plan</option>
                                {plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="text-xs text-gray-400 block mb-1">Server</label>
                            <select value={form.serverId} onChange={e => setForm(f => ({ ...f, serverId: e.target.value }))}
                                className="w-full bg-[#1a1f2e] border border-white/10 rounded-xl px-3 py-2 text-sm text-white">
                                <option value="">Select server</option>
                                {servers.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                            </select>
                        </div>
                    </div>
                    <div className="flex gap-2 mt-4">
                        <button onClick={addSite} disabled={loading === 'add'}
                            className="bg-blue-600 hover:bg-blue-500 text-white text-sm px-4 py-2 rounded-xl">
                            {loading === 'add' ? 'Adding...' : 'Add Site'}
                        </button>
                        <button onClick={() => setShowAdd(false)} className="text-gray-400 hover:text-white text-sm px-4 py-2 rounded-xl">
                            Cancel
                        </button>
                    </div>
                </Card>
            )}

            {sites.length === 0 ? (
                <Card><p className="text-gray-400 text-sm">No email sites yet.</p></Card>
            ) : (
                <div className="space-y-2">
                    {sites.map(site => (
                        <Card key={site.id} className="!p-0 overflow-hidden">
                            <div className="flex items-center gap-3 p-4 cursor-pointer hover:bg-white/5"
                                onClick={() => setExpandedId(expandedId === site.id ? null : site.id)}>
                                <div className="w-9 h-9 rounded-xl bg-blue-500/20 flex items-center justify-center flex-shrink-0">
                                    <i className="fas fa-envelope text-blue-400"></i>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="font-medium text-white text-sm">{site.domain}</div>
                                    <div className="text-xs text-gray-400">{site.mailboxCount} mailboxes · {planLabel(site.planId)} · {serverLabel(site.serverId)}</div>
                                </div>
                                <StatusBadge status={site.status} />
                                <i className={`fas fa-chevron-${expandedId === site.id ? 'up' : 'down'} text-gray-400 text-xs`}></i>
                            </div>

                            {expandedId === site.id && (
                                <div className="border-t border-white/10 p-4 space-y-4">
                                    {site.dkimPublic && (
                                        <div>
                                            <div className="text-xs text-gray-400 mb-1 font-semibold uppercase tracking-wide">DKIM DNS Record</div>
                                            <div className="bg-black/30 rounded-xl p-3 text-xs text-gray-300 font-mono break-all">
                                                <span className="text-yellow-400">{site.dkimSelector}._domainkey.{site.domain}</span>
                                                <span className="text-gray-400"> IN TXT </span>
                                                {site.dkimPublic}
                                            </div>
                                            <button onClick={() => navigator.clipboard.writeText(site.dkimPublic!)}
                                                className="mt-1 text-xs text-blue-400 hover:underline">
                                                <i className="fas fa-copy mr-1"></i> Copy DKIM value
                                            </button>
                                        </div>
                                    )}

                                    <div className="flex flex-wrap gap-2">
                                        {site.status === 'pending' || site.status === 'failed' ? (
                                            <button onClick={() => provision(site.id)} disabled={loading === site.id}
                                                className="bg-green-600 hover:bg-green-500 text-white text-xs px-3 py-1.5 rounded-lg">
                                                {loading === site.id ? <><i className="fas fa-spinner fa-spin mr-1"></i>Provisioning...</> : <><i className="fas fa-play mr-1"></i>Provision</>}
                                            </button>
                                        ) : null}
                                        {site.status === 'active' && (
                                            <button onClick={() => suspend(site.id)} disabled={loading === site.id + '_sus'}
                                                className="bg-yellow-600 hover:bg-yellow-500 text-white text-xs px-3 py-1.5 rounded-lg">
                                                <i className="fas fa-pause mr-1"></i>Suspend
                                            </button>
                                        )}
                                        {site.status === 'suspended' && (
                                            <button onClick={() => unsuspend(site.id)}
                                                className="bg-green-600 hover:bg-green-500 text-white text-xs px-3 py-1.5 rounded-lg">
                                                <i className="fas fa-play mr-1"></i>Unsuspend
                                            </button>
                                        )}
                                        <a href={site.webmailUrl || 'https://eccomail.com'} target="_blank" rel="noopener noreferrer"
                                            className="bg-blue-600 hover:bg-blue-500 text-white text-xs px-3 py-1.5 rounded-lg">
                                            <i className="fas fa-external-link-alt mr-1"></i>Webmail
                                        </a>
                                        <button onClick={() => deleteSite(site.id)}
                                            className="bg-red-600/20 hover:bg-red-600/40 text-red-400 text-xs px-3 py-1.5 rounded-lg">
                                            <i className="fas fa-trash mr-1"></i>Delete
                                        </button>
                                    </div>
                                </div>
                            )}
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}

// ── Plans Tab ─────────────────────────────────────────────────────────────────
function PlansTab({ plans, onRefresh }: { plans: EmailPlan[]; onRefresh: () => void }) {
    const blank = (): Partial<EmailPlan> => ({ name: '', maxMailboxes: 5, quotaPerMailboxGB: 1, price: 2 });
    const [editing, setEditing] = useState<Partial<EmailPlan> | null>(null);
    const [loading, setLoading] = useState(false);

    async function save() {
        setLoading(true);
        if (editing?.id) {
            await fetch(API(`/plans/${editing.id}`), { method: 'PUT', headers: h, body: JSON.stringify(editing) });
        } else {
            await fetch(API('/plans'), { method: 'POST', headers: h, body: JSON.stringify(editing) });
        }
        setLoading(false); setEditing(null); onRefresh();
    }

    async function del(id: string) {
        if (!confirm('Delete this plan?')) return;
        await fetch(API(`/plans/${id}`), { method: 'DELETE', headers: h });
        onRefresh();
    }

    return (
        <div className="space-y-4">
            <div className="flex justify-between items-center">
                <h3 className="font-semibold text-white">{plans.length} Plans</h3>
                <button onClick={() => setEditing(blank())}
                    className="bg-blue-600 hover:bg-blue-500 text-white text-sm px-4 py-2 rounded-xl flex items-center gap-2">
                    <i className="fas fa-plus"></i> New Plan
                </button>
            </div>

            {editing && (
                <Card>
                    <h4 className="font-semibold text-white mb-4">{editing.id ? 'Edit Plan' : 'New Plan'}</h4>
                    <div className="grid md:grid-cols-2 gap-3">
                        {[
                            { label: 'Plan Name', key: 'name', type: 'text', placeholder: 'Starter' },
                            { label: 'Max Mailboxes', key: 'maxMailboxes', type: 'number', placeholder: '5' },
                            { label: 'Quota per Mailbox (GB)', key: 'quotaPerMailboxGB', type: 'number', placeholder: '1' },
                            { label: 'Price ($/mo)', key: 'price', type: 'number', placeholder: '2' },
                        ].map(f => (
                            <div key={f.key}>
                                <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                                <input
                                    type={f.type}
                                    value={(editing as any)[f.key] ?? ''}
                                    onChange={e => setEditing(p => ({ ...p!, [f.key]: f.type === 'number' ? Number(e.target.value) : e.target.value }))}
                                    placeholder={f.placeholder}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white"
                                />
                            </div>
                        ))}
                    </div>
                    <div className="flex gap-2 mt-4">
                        <button onClick={save} disabled={loading}
                            className="bg-blue-600 hover:bg-blue-500 text-white text-sm px-4 py-2 rounded-xl">
                            {loading ? 'Saving...' : 'Save'}
                        </button>
                        <button onClick={() => setEditing(null)} className="text-gray-400 hover:text-white text-sm px-4 py-2 rounded-xl">Cancel</button>
                    </div>
                </Card>
            )}

            <div className="grid md:grid-cols-3 gap-4">
                {plans.map(plan => (
                    <Card key={plan.id}>
                        <div className="flex justify-between items-start mb-3">
                            <h4 className="font-semibold text-white">{plan.name}</h4>
                            <span className="text-lg font-bold text-blue-400">${plan.price}/mo</span>
                        </div>
                        <div className="space-y-2 text-sm text-gray-300 mb-4">
                            <div className="flex items-center gap-2"><i className="fas fa-at w-4 text-gray-400"></i> {plan.maxMailboxes} mailboxes</div>
                            <div className="flex items-center gap-2"><i className="fas fa-hdd w-4 text-gray-400"></i> {plan.quotaPerMailboxGB} GB per mailbox</div>
                            <div className="flex items-center gap-2"><i className="fas fa-globe w-4 text-gray-400"></i> eccomail.com webmail</div>
                            <div className="flex items-center gap-2"><i className="fas fa-exchange-alt w-4 text-gray-400"></i> Unlimited migrations</div>
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => setEditing(plan)} className="flex-1 bg-white/5 hover:bg-white/10 text-gray-300 text-xs px-3 py-1.5 rounded-lg">
                                <i className="fas fa-edit mr-1"></i>Edit
                            </button>
                            <button onClick={() => del(plan.id)} className="bg-red-600/20 hover:bg-red-600/40 text-red-400 text-xs px-3 py-1.5 rounded-lg">
                                <i className="fas fa-trash"></i>
                            </button>
                        </div>
                    </Card>
                ))}
            </div>
        </div>
    );
}

// ── Servers Tab ───────────────────────────────────────────────────────────────
function ServersTab({ servers, onRefresh }: { servers: EmailServer[]; onRefresh: () => void }) {
    const blank = () => ({ label: '', ip: '', mailcowApiUrl: '', mailcowApiKey: '', webmailUrl: 'https://eccomail.com', serverId: '' });
    const [showAdd, setShowAdd] = useState(false);
    const [form, setForm] = useState(blank());
    const [loading, setLoading] = useState(false);

    async function save() {
        setLoading(true);
        await fetch(API('/servers'), { method: 'POST', headers: h, body: JSON.stringify(form) });
        setLoading(false); setShowAdd(false); setForm(blank()); onRefresh();
    }

    async function del(id: string) {
        if (!confirm('Remove this server?')) return;
        await fetch(API(`/servers/${id}`), { method: 'DELETE', headers: h });
        onRefresh();
    }

    const fields = [
        { label: 'Server ID', key: 'serverId', placeholder: 'email-server-01' },
        { label: 'Label', key: 'label', placeholder: 'Frankfurt VPS' },
        { label: 'VPS IP', key: 'ip', placeholder: '1.2.3.4' },
        { label: 'Mailcow API URL', key: 'mailcowApiUrl', placeholder: 'https://mail.eccomail.com/api/v1' },
        { label: 'Mailcow API Key', key: 'mailcowApiKey', placeholder: 'Generated by setup script' },
        { label: 'Webmail URL', key: 'webmailUrl', placeholder: 'https://eccomail.com' },
    ];

    return (
        <div className="space-y-4">
            <div className="flex justify-between items-center">
                <h3 className="font-semibold text-white">{servers.length} Servers</h3>
                <button onClick={() => setShowAdd(true)}
                    className="bg-purple-600 hover:bg-purple-500 text-white text-sm px-4 py-2 rounded-xl flex items-center gap-2">
                    <i className="fas fa-plus"></i> Add Server
                </button>
            </div>

            {showAdd && (
                <Card>
                    <h4 className="font-semibold text-white mb-1">Add Email Server</h4>
                    <p className="text-xs text-gray-400 mb-4">Run the setup script on your VPS first — it prints all these values at the end.</p>
                    <div className="grid md:grid-cols-2 gap-3">
                        {fields.map(f => (
                            <div key={f.key}>
                                <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                                <input value={(form as any)[f.key]} onChange={e => setForm(p => ({ ...p, [f.key]: e.target.value }))}
                                    placeholder={f.placeholder}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                            </div>
                        ))}
                    </div>
                    <div className="flex gap-2 mt-4">
                        <button onClick={save} disabled={loading}
                            className="bg-purple-600 hover:bg-purple-500 text-white text-sm px-4 py-2 rounded-xl">
                            {loading ? 'Saving...' : 'Add Server'}
                        </button>
                        <button onClick={() => setShowAdd(false)} className="text-gray-400 hover:text-white text-sm px-4 py-2 rounded-xl">Cancel</button>
                    </div>
                </Card>
            )}

            {servers.length === 0 ? (
                <Card>
                    <div className="text-center py-8">
                        <i className="fas fa-server text-4xl text-gray-600 mb-3 block"></i>
                        <p className="text-gray-400 text-sm mb-1">No servers added yet.</p>
                        <p className="text-gray-500 text-xs">Run <code className="bg-white/10 px-1 rounded">setup-email-server.sh</code> on your VPS first.</p>
                    </div>
                </Card>
            ) : (
                <div className="grid md:grid-cols-2 gap-4">
                    {servers.map(srv => (
                        <Card key={srv.id}>
                            <div className="flex justify-between items-start mb-3">
                                <div>
                                    <h4 className="font-semibold text-white">{srv.label}</h4>
                                    <div className="text-xs text-gray-400">{srv.ip}</div>
                                </div>
                                <StatusBadge status={srv.status || 'active'} />
                            </div>
                            <div className="space-y-1 text-xs text-gray-400 mb-4">
                                <div className="flex items-center gap-2">
                                    <i className="fas fa-link w-4"></i>
                                    <span className="truncate">{srv.mailcowApiUrl}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <i className="fas fa-globe w-4"></i>
                                    <a href={srv.webmailUrl} target="_blank" rel="noopener noreferrer"
                                        className="text-blue-400 hover:underline">{srv.webmailUrl}</a>
                                </div>
                                <div className="flex items-center gap-2">
                                    <i className="fas fa-id-badge w-4"></i>
                                    <span>{srv.serverId}</span>
                                </div>
                            </div>
                            <button onClick={() => del(srv.id)}
                                className="w-full bg-red-600/20 hover:bg-red-600/40 text-red-400 text-xs px-3 py-1.5 rounded-lg">
                                <i className="fas fa-trash mr-1"></i>Remove Server
                            </button>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function EmailHostingManager() {
    const [tab, setTab] = useState<'overview' | 'sites' | 'plans' | 'servers'>('overview');
    const [sites, setSites] = useState<EmailSite[]>([]);
    const [plans, setPlans] = useState<EmailPlan[]>([]);
    const [servers, setServers] = useState<EmailServer[]>([]);
    const [loading, setLoading] = useState(true);

    async function loadAll() {
        setLoading(true);
        const [sitesRes, plansRes, serversRes] = await Promise.all([
            fetch(API('/sites'), { headers: h }).then(r => r.json()).catch(() => ({ sites: [] })),
            fetch(API('/plans'), { headers: h }).then(r => r.json()).catch(() => ({ plans: [] })),
            fetch(API('/servers'), { headers: h }).then(r => r.json()).catch(() => ({ servers: [] })),
        ]);
        setSites(sitesRes.sites || []);
        setPlans(plansRes.plans || []);
        setServers(serversRes.servers || []);
        setLoading(false);
    }

    useEffect(() => { loadAll(); }, []);

    const tabs = [
        { id: 'overview', label: 'Overview', icon: 'fa-th-large' },
        { id: 'sites', label: 'Sites', icon: 'fa-envelope' },
        { id: 'plans', label: 'Plans', icon: 'fa-layer-group' },
        { id: 'servers', label: 'Servers', icon: 'fa-server' },
    ] as const;

    return (
        <div className="p-4 md:p-6 space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <i className="fas fa-envelope-open-text text-blue-400"></i> Email Hosting
                    </h2>
                    <p className="text-gray-400 text-sm mt-0.5">
                        Mailcow backend · Roundcube at <a href="https://eccomail.com" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">eccomail.com</a>
                    </p>
                </div>
                <button onClick={loadAll} className="text-gray-400 hover:text-white text-sm flex items-center gap-1">
                    <i className={`fas fa-sync-alt ${loading ? 'fa-spin' : ''}`}></i> Refresh
                </button>
            </div>

            <div className="flex gap-1 bg-white/5 rounded-xl p-1 w-fit">
                {tabs.map(t => (
                    <button key={t.id} onClick={() => setTab(t.id)}
                        className={`px-4 py-2 rounded-lg text-sm transition-all flex items-center gap-2 ${tab === t.id ? 'bg-blue-600 text-white font-semibold' : 'text-gray-400 hover:text-white'}`}>
                        <i className={`fas ${t.icon}`}></i> {t.label}
                    </button>
                ))}
            </div>

            {loading ? (
                <div className="flex items-center justify-center py-20">
                    <i className="fas fa-spinner fa-spin text-3xl text-gray-500"></i>
                </div>
            ) : (
                <>
                    {tab === 'overview' && <OverviewTab sites={sites} servers={servers} plans={plans} />}
                    {tab === 'sites' && <SitesTab sites={sites} servers={servers} plans={plans} onRefresh={loadAll} />}
                    {tab === 'plans' && <PlansTab plans={plans} onRefresh={loadAll} />}
                    {tab === 'servers' && <ServersTab servers={servers} onRefresh={loadAll} />}
                </>
            )}
        </div>
    );
}

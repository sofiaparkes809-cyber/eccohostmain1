import React, { useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, set, get } from 'firebase/database';
import { adminHeaders } from '../../utils/adminApi';

interface WhmcsCredentials { whmcsUrl: string; identifier: string; secret: string; }
interface FetchedData {
    clients: any[];
    services: any[];
    invoices: any[];
    domains: any[];
    tickets: any[];
}
interface ImportResult { imported: number; skipped: number; errors: number; }
interface AllResults { clients: ImportResult; services: ImportResult; invoices: ImportResult; domains: ImportResult; tickets: ImportResult; }

function mapClientStatus(s: string): string {
    const m: Record<string, string> = { Active: 'active', Inactive: 'inactive', Closed: 'inactive', Banned: 'inactive' };
    return m[s] || 'active';
}
function mapServiceStatus(s: string): string {
    const m: Record<string, string> = { Active: 'active', Suspended: 'suspended', Terminated: 'cancelled', Cancelled: 'cancelled', Pending: 'pending' };
    return m[s] || 'active';
}
function mapInvoiceStatus(s: string): string {
    const m: Record<string, string> = { Paid: 'paid', Unpaid: 'unpaid', Overdue: 'overdue', Cancelled: 'cancelled', Collections: 'overdue', Draft: 'unpaid' };
    return m[s] || 'unpaid';
}
function mapDomainStatus(s: string): string {
    const m: Record<string, string> = { Active: 'active', Expired: 'expired', Cancelled: 'cancelled', Pending: 'pending', Transferred: 'transferred', Redemption: 'expired', Suspended: 'suspended' };
    return m[s] || 'active';
}
function mapTicketStatus(s: string): string {
    const m: Record<string, string> = { Open: 'open', 'Answered': 'answered', 'Customer-Reply': 'open', Closed: 'closed', 'In Progress': 'open', 'On Hold': 'on-hold' };
    return m[s] || 'open';
}
function mapTicketPriority(s: string): string {
    const m: Record<string, string> = { Low: 'low', Medium: 'medium', High: 'high', Urgent: 'urgent' };
    return m[s] || 'medium';
}
function mapBillingCycle(s: string): string {
    const m: Record<string, string> = { Monthly: 'monthly', Quarterly: 'quarterly', 'Semi-Annually': 'semi-annually', Annually: 'annually', Biennially: 'annually', Triennially: 'annually', 'One Time': 'annually', Free: 'monthly' };
    return m[s] || 'monthly';
}
function safeFloat(v: any): number { const n = parseFloat(v); return isNaN(n) ? 0 : n; }
function safeInt(v: any): number { const n = parseInt(v); return isNaN(n) ? 0 : n; }
function safeDate(v: any): number { if (!v || v === '0000-00-00' || v === '0000-00-00 00:00:00') return Date.now(); const t = new Date(v).getTime(); return isNaN(t) ? Date.now() : t; }
function emptyResult(): ImportResult { return { imported: 0, skipped: 0, errors: 0 }; }

const DATA_TYPES = [
    { key: 'clients',  icon: 'fa-users',               label: 'Clients',          desc: 'Names, emails, addresses, phone numbers',         color: 'blue'   },
    { key: 'services', icon: 'fa-server',               label: 'Hosting Services', desc: 'Active and historical hosting subscriptions',     color: 'green'  },
    { key: 'invoices', icon: 'fa-file-invoice-dollar',  label: 'Invoices',         desc: 'All invoices and payment records',                color: 'purple' },
    { key: 'domains',  icon: 'fa-globe',                label: 'Domains',          desc: 'Registered domains with expiry and status',       color: 'orange' },
    { key: 'tickets',  icon: 'fa-headset',              label: 'Support Tickets',  desc: 'Open, answered, and closed support tickets',      color: 'red'    },
];

const WhmcsImport: React.FC = () => {
    const [step, setStep] = useState<'connect' | 'select' | 'fetch' | 'review' | 'importing' | 'done'>('connect');
    const [creds, setCreds] = useState<WhmcsCredentials>({ whmcsUrl: '', identifier: '', secret: '' });
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

    const [selected, setSelected] = useState<Record<string, boolean>>({ clients: true, services: true, invoices: true, domains: true, tickets: true });
    const [skipExisting, setSkipExisting] = useState(true);

    const [fetching, setFetching] = useState(false);
    const [fetchError, setFetchError] = useState('');
    const [fetchedData, setFetchedData] = useState<FetchedData | null>(null);

    const [importProgress, setImportProgress] = useState({ phase: '', current: 0, total: 0 });
    const [importResults, setImportResults] = useState<AllResults | null>(null);

    const handleTest = async () => {
        setTesting(true);
        setTestResult(null);
        try {
            const res = await fetch('/api/whmcs-import/test', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify(creds),
            });
            const data = await res.json();
            if (data.success) {
                const clientCount = data.totalClients ? ` Found ${data.totalClients} client${data.totalClients !== 1 ? 's' : ''} in WHMCS.` : '';
                setTestResult({ ok: true, msg: `Connected successfully!${clientCount}` });
            } else {
                setTestResult({ ok: false, msg: data.error || 'Connection failed.' });
            }
        } catch {
            setTestResult({ ok: false, msg: 'Network error — could not reach the server.' });
        } finally {
            setTesting(false);
        }
    };

    const handleFetch = async () => {
        setFetching(true);
        setFetchError('');
        setFetchedData(null);
        const what = Object.keys(selected).filter(k => selected[k]);
        try {
            const res = await fetch('/api/whmcs-import/fetch', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({ ...creds, what }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Fetch failed.');
            setFetchedData({
                clients: data.data.clients || [],
                services: data.data.services || [],
                invoices: data.data.invoices || [],
                domains: data.data.domains || [],
                tickets: data.data.tickets || [],
            });
            setStep('review');
        } catch (err: any) {
            setFetchError(err.message || 'Failed to fetch data from WHMCS.');
        } finally {
            setFetching(false);
        }
    };

    const runImport = async (
        label: string,
        key: keyof FetchedData,
        fbPath: (id: any) => string,
        transform: (item: any, clientName: string) => any,
        needsClient: boolean,
    ): Promise<ImportResult> => {
        const result = emptyResult();
        if (!selected[key] || !fetchedData || fetchedData[key].length === 0) return result;
        const items = fetchedData[key];
        setImportProgress({ phase: `Importing ${label}…`, current: 0, total: items.length });
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const fbId = fbPath(item.id);
            try {
                if (skipExisting) {
                    const snap = await get(ref(db, `adminData/${key}/${fbId}`));
                    if (snap.exists()) { result.skipped++; setImportProgress(p => ({ ...p, current: i + 1 })); continue; }
                }
                let clientName = '';
                if (needsClient) {
                    const clientId = item.userid || item.clientid;
                    if (clientId) {
                        const cSnap = await get(ref(db, `adminData/clients/client_whmcs_${clientId}`));
                        clientName = cSnap.exists() ? cSnap.val().name : `WHMCS Client #${clientId}`;
                    }
                }
                await set(ref(db, `adminData/${key}/${fbId}`), transform(item, clientName));
                result.imported++;
            } catch { result.errors++; }
            setImportProgress(p => ({ ...p, current: i + 1 }));
        }
        return result;
    };

    const handleImport = async () => {
        if (!fetchedData) return;
        setStep('importing');

        const clientsResult = await runImport('clients', 'clients', id => `client_whmcs_${id}`, (wc) => ({
            id: `client_whmcs_${wc.id}`,
            name: `${wc.firstname || ''} ${wc.lastname || ''}`.trim() || wc.email,
            email: (wc.email || '').toLowerCase(),
            phone: wc.phonenumber || '',
            company: wc.companyname || '',
            address: wc.address1 || '',
            city: wc.city || '',
            country: wc.countryname || wc.country || '',
            status: mapClientStatus(wc.status),
            createdAt: safeDate(wc.datecreated),
            whmcsId: safeInt(wc.id),
        }), false);

        const servicesResult = await runImport('services', 'services', id => `svc_whmcs_${id}`, (ws, clientName) => ({
            id: `svc_whmcs_${ws.id}`,
            clientId: `client_whmcs_${ws.clientid}`,
            clientName,
            planName: ws.name || ws.productname || 'Unknown',
            domain: ws.domain || '',
            price: safeFloat(ws.recurringamount || ws.amount || ws.firstpaymentamount),
            billingCycle: mapBillingCycle(ws.billingcycle || ''),
            status: mapServiceStatus(ws.status),
            startDate: ws.regdate || ws.registrationdate || new Date().toISOString().split('T')[0],
            expiryDate: (ws.nextduedate && ws.nextduedate !== '0000-00-00' && ws.nextduedate !== '0000-00-00 00:00:00') ? ws.nextduedate : '',
            cpanelUsername: ws.username || '',
            notes: `Imported from WHMCS (ID: ${ws.id})`,
            whmcsId: safeInt(ws.id),
            createdAt: safeDate(ws.regdate),
        }), true);

        const invoicesResult = await runImport('invoices', 'invoices', id => `inv_whmcs_${id}`, (wi, clientName) => ({
            id: `inv_whmcs_${wi.id}`,
            invoiceNumber: `WHMCS-${wi.id}`,
            clientId: `client_whmcs_${wi.userid}`,
            clientName,
            total: safeFloat(wi.total),
            status: mapInvoiceStatus(wi.status),
            createdAt: safeDate(wi.date),
            dueDate: wi.duedate || '',
            paidDate: wi.datepaid || '',
            notes: wi.notes || `Imported from WHMCS (Invoice ID: ${wi.id})`,
            items: [{ description: wi.notes || `WHMCS Invoice #${wi.id}`, amount: safeFloat(wi.total) }],
            whmcsId: safeInt(wi.id),
        }), true);

        const domainsResult = await runImport('domains', 'domains', id => `dom_whmcs_${id}`, (wd, clientName) => ({
            id: `dom_whmcs_${wd.id}`,
            domain: wd.domainname || '',
            clientId: `client_whmcs_${wd.userid}`,
            clientName,
            status: mapDomainStatus(wd.status),
            registrationDate: wd.registrationdate || '',
            expiryDate: wd.expirydate || '',
            registrar: wd.registrar || '',
            type: wd.type || 'Register',
            dnsManagement: wd.dnsmanagement === 'on' || wd.dnsmanagement === '1',
            idProtection: wd.idprotection === 'on' || wd.idprotection === '1',
            autoRenew: wd.autorenew === 'on' || wd.autorenew === '1',
            notes: `Imported from WHMCS (ID: ${wd.id})`,
            whmcsId: safeInt(wd.id),
            createdAt: safeDate(wd.registrationdate),
        }), true);

        const ticketsResult = await runImport('tickets', 'tickets', id => `ticket_whmcs_${id}`, (wt, clientName) => ({
            id: `ticket_whmcs_${wt.id}`,
            ticketId: wt.tid || `WHMCS-${wt.id}`,
            clientId: `client_whmcs_${wt.userid}`,
            clientName: wt.name || clientName,
            clientEmail: wt.email || '',
            department: wt.deptname || 'General',
            subject: wt.subject || '(No subject)',
            status: mapTicketStatus(wt.status),
            priority: mapTicketPriority(wt.urgency),
            lastReply: wt.lastreply || '',
            createdAt: safeDate(wt.date),
            notes: `Imported from WHMCS (Ticket ID: ${wt.id})`,
            whmcsId: safeInt(wt.id),
            replies: [],
        }), true);

        setImportResults({ clients: clientsResult, services: servicesResult, invoices: invoicesResult, domains: domainsResult, tickets: ticketsResult });
        setStep('done');
    };

    const reset = () => {
        setStep('connect');
        setCreds({ whmcsUrl: '', identifier: '', secret: '' });
        setTestResult(null);
        setFetchedData(null);
        setFetchError('');
        setImportResults(null);
        setSelected({ clients: true, services: true, invoices: true, domains: true, tickets: true });
    };

    const totalSelected = Object.values(selected).filter(Boolean).length;

    const stepOrder = ['connect', 'select', 'review', 'done'];
    const stepIndex = (s: string) => stepOrder.indexOf(s) >= 0 ? stepOrder.indexOf(s) : (s === 'fetch' ? 1 : s === 'importing' ? 2 : 0);

    return (
        <div className="max-w-2xl mx-auto p-6">
            <div className="mb-6">
                <div className="flex items-center gap-3 mb-1">
                    <div className="w-9 h-9 bg-indigo-100 rounded-xl flex items-center justify-center">
                        <i className="fas fa-file-import text-indigo-600 text-sm"></i>
                    </div>
                    <h2 className="text-xl font-extrabold text-secondary">Import from WHMCS</h2>
                </div>
                <p className="text-sm text-gray-500 ml-12">Connect to your live WHMCS installation and import clients, invoices, services, domains, and tickets into your dashboard.</p>
            </div>

            <div className="flex items-center gap-1.5 mb-8">
                {['connect', 'select', 'review', 'done'].map((s, i) => {
                    const labels: Record<string, string> = { connect: 'Connect', select: 'Select', review: 'Review', done: 'Done' };
                    const curIdx = stepIndex(step);
                    const thisIdx = i;
                    const active = curIdx === thisIdx;
                    const past = curIdx > thisIdx;
                    return (
                        <React.Fragment key={s}>
                            <div className={`flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full transition-all ${active ? 'bg-indigo-600 text-white' : past ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'}`}>
                                {past && <i className="fas fa-check text-[10px]"></i>}
                                {i + 1}. {labels[s]}
                            </div>
                            {i < 3 && <div className={`flex-1 h-px ${past ? 'bg-green-300' : 'bg-gray-200'}`}></div>}
                        </React.Fragment>
                    );
                })}
            </div>

            {step === 'connect' && (
                <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
                    <h3 className="font-bold text-secondary mb-1">WHMCS API Credentials</h3>
                    <p className="text-xs text-gray-500 mb-5">Found in WHMCS Admin → <strong>Setup → API Credentials</strong>.</p>
                    <div className="space-y-4">
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1.5">WHMCS URL <span className="text-red-500">*</span></label>
                            <input value={creds.whmcsUrl} onChange={e => setCreds(c => ({ ...c, whmcsUrl: e.target.value }))}
                                placeholder="https://eccohost.com/securedlogin"
                                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                            <p className="text-xs text-gray-400 mt-1">The folder where WHMCS is installed — e.g. <strong>https://eccohost.com/securedlogin</strong>. If your admin URL is <em>/securedlogin/admin/</em>, your WHMCS root is <em>/securedlogin</em>.</p>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1.5">API Identifier <span className="text-red-500">*</span></label>
                            <input value={creds.identifier} onChange={e => setCreds(c => ({ ...c, identifier: e.target.value }))}
                                placeholder="e.g. HR6j0c55XkX8d1voMKbKb…"
                                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1.5">API Secret <span className="text-red-500">*</span></label>
                            <input type="password" value={creds.secret} onChange={e => setCreds(c => ({ ...c, secret: e.target.value }))}
                                placeholder="Your API secret"
                                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                        </div>
                    </div>

                    <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 mt-5 text-sm text-blue-800">
                        <p className="font-semibold mb-1.5"><i className="fas fa-info-circle mr-1.5"></i>How to get API credentials</p>
                        <ol className="list-decimal list-inside text-xs space-y-1 text-blue-700">
                            <li>Log in to your WHMCS Admin Panel</li>
                            <li>Go to <strong>Setup → API Credentials</strong></li>
                            <li>Click <strong>Generate New API Credential</strong></li>
                            <li>Set role to <strong>Full Administrator</strong></li>
                            <li>Copy the Identifier and Secret shown</li>
                        </ol>
                    </div>

                    {testResult && (
                        <div className={`mt-4 px-4 py-3 rounded-xl text-sm font-medium flex items-center gap-2 ${testResult.ok ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                            <i className={`fas ${testResult.ok ? 'fa-check-circle' : 'fa-times-circle'}`}></i>
                            {testResult.msg}
                        </div>
                    )}

                    <div className="flex gap-3 mt-6">
                        <button onClick={handleTest} disabled={testing || !creds.whmcsUrl || !creds.identifier || !creds.secret}
                            className="flex-1 border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 font-bold py-2.5 rounded-xl text-sm transition-all disabled:opacity-50">
                            {testing ? <><i className="fas fa-spinner fa-spin mr-2"></i>Testing…</> : <><i className="fas fa-plug mr-2"></i>Test Connection</>}
                        </button>
                        <button onClick={() => setStep('select')} disabled={!creds.whmcsUrl || !creds.identifier || !creds.secret}
                            className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2.5 rounded-xl text-sm transition-all disabled:opacity-50">
                            Next <i className="fas fa-arrow-right ml-1.5"></i>
                        </button>
                    </div>
                </div>
            )}

            {step === 'select' && (
                <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
                    <h3 className="font-bold text-secondary mb-1">What to Import</h3>
                    <p className="text-xs text-gray-500 mb-5">Select all data types you want to bring in from WHMCS.</p>

                    <div className="space-y-2.5 mb-5">
                        {DATA_TYPES.map(item => (
                            <label key={item.key} className={`flex items-center gap-4 p-4 rounded-xl border-2 cursor-pointer transition-all ${selected[item.key] ? `border-${item.color}-300 bg-${item.color}-50` : 'border-gray-200 bg-gray-50 hover:border-gray-300'}`}>
                                <input type="checkbox" checked={!!selected[item.key]} onChange={e => setSelected(s => ({ ...s, [item.key]: e.target.checked }))} className="w-4 h-4 accent-indigo-600" />
                                <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${selected[item.key] ? `bg-${item.color}-100` : 'bg-gray-200'}`}>
                                    <i className={`fas ${item.icon} text-sm ${selected[item.key] ? `text-${item.color}-600` : 'text-gray-400'}`}></i>
                                </div>
                                <div>
                                    <p className="font-bold text-sm text-secondary">{item.label}</p>
                                    <p className="text-xs text-gray-500">{item.desc}</p>
                                </div>
                            </label>
                        ))}
                    </div>

                    <label className="flex items-start gap-3 p-4 rounded-xl border border-gray-200 bg-amber-50 cursor-pointer mb-5">
                        <input type="checkbox" checked={skipExisting} onChange={e => setSkipExisting(e.target.checked)} className="w-4 h-4 mt-0.5 accent-amber-600" />
                        <div>
                            <p className="font-bold text-sm text-amber-800">Skip existing records</p>
                            <p className="text-xs text-amber-700">Records that were already imported (same WHMCS ID) will be skipped instead of overwritten. Recommended.</p>
                        </div>
                    </label>

                    {fetchError && (
                        <div className="mb-4 px-4 py-3 rounded-xl text-sm text-red-700 bg-red-50 border border-red-200 flex items-start gap-2">
                            <i className="fas fa-times-circle mt-0.5 flex-shrink-0"></i>
                            <span>{fetchError}</span>
                        </div>
                    )}

                    {fetching && (
                        <div className="mb-4 px-4 py-3 rounded-xl bg-indigo-50 border border-indigo-100 text-sm text-indigo-700 flex items-center gap-3">
                            <i className="fas fa-spinner fa-spin"></i>
                            Fetching from WHMCS — this may take a minute for large datasets…
                        </div>
                    )}

                    <div className="flex gap-3">
                        <button onClick={() => setStep('connect')} className="border border-gray-300 bg-white text-gray-600 font-bold py-2.5 px-5 rounded-xl text-sm hover:bg-gray-50 transition-all">
                            <i className="fas fa-arrow-left mr-1.5"></i> Back
                        </button>
                        <button onClick={handleFetch} disabled={fetching || totalSelected === 0}
                            className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2.5 rounded-xl text-sm transition-all disabled:opacity-50">
                            {fetching ? <><i className="fas fa-spinner fa-spin mr-2"></i>Fetching…</> : <><i className="fas fa-download mr-2"></i>Fetch {totalSelected} Type{totalSelected !== 1 ? 's' : ''} from WHMCS</>}
                        </button>
                    </div>
                </div>
            )}

            {step === 'review' && fetchedData && (
                <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
                    <h3 className="font-bold text-secondary mb-1">Review — Ready to Import</h3>
                    <p className="text-xs text-gray-500 mb-5">Records fetched successfully. Review counts before importing.</p>

                    <div className="grid grid-cols-5 gap-2 mb-6">
                        {DATA_TYPES.map(item => {
                            const count = selected[item.key] ? (fetchedData[item.key as keyof FetchedData] || []).length : 0;
                            const en = selected[item.key];
                            return (
                                <div key={item.key} className={`rounded-xl p-3 text-center border ${en ? 'border-gray-200 bg-gray-50' : 'border-gray-100 bg-white opacity-40'}`}>
                                    <i className={`fas ${item.icon} text-base mb-1.5 text-${item.color}-500 block`}></i>
                                    <p className="text-xl font-extrabold text-secondary leading-none">{en ? count.toLocaleString() : '—'}</p>
                                    <p className="text-[10px] text-gray-500 font-semibold mt-1 leading-tight">{item.label}</p>
                                </div>
                            );
                        })}
                    </div>

                    {selected['clients'] && fetchedData.clients.length > 0 && (
                        <div className="mb-5">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Client Preview (first 3)</p>
                            <div className="rounded-xl overflow-hidden border border-gray-100">
                                <table className="w-full text-xs">
                                    <thead><tr className="bg-gray-50">
                                        <th className="text-left px-3 py-2 font-semibold text-gray-500">Name</th>
                                        <th className="text-left px-3 py-2 font-semibold text-gray-500">Email</th>
                                        <th className="text-left px-3 py-2 font-semibold text-gray-500">Status</th>
                                    </tr></thead>
                                    <tbody>
                                        {fetchedData.clients.slice(0, 3).map((c, i) => (
                                            <tr key={i} className="border-t border-gray-100">
                                                <td className="px-3 py-2 font-medium text-secondary">{`${c.firstname} ${c.lastname}`.trim()}</td>
                                                <td className="px-3 py-2 text-gray-500">{c.email}</td>
                                                <td className="px-3 py-2"><span className="px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-semibold">{c.status}</span></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800 mb-6">
                        <p className="font-semibold mb-1"><i className="fas fa-exclamation-triangle mr-1.5"></i>Before you import</p>
                        <ul className="text-xs space-y-1 text-amber-700 list-disc list-inside">
                            <li>This writes directly to your Firebase database</li>
                            <li>Imported clients do <strong>not</strong> get Firebase Auth accounts (they register normally via the client portal)</li>
                            <li>{skipExisting ? 'Records with the same WHMCS ID will be skipped' : 'Existing records with the same WHMCS ID will be overwritten'}</li>
                            <li>Large datasets (1,000+ records) may take several minutes</li>
                        </ul>
                    </div>

                    <div className="flex gap-3">
                        <button onClick={() => setStep('select')} className="border border-gray-300 bg-white text-gray-600 font-bold py-2.5 px-5 rounded-xl text-sm hover:bg-gray-50 transition-all">
                            <i className="fas fa-arrow-left mr-1.5"></i> Back
                        </button>
                        <button onClick={handleImport} className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2.5 rounded-xl text-sm transition-all">
                            <i className="fas fa-file-import mr-2"></i>Start Import
                        </button>
                    </div>
                </div>
            )}

            {step === 'importing' && (
                <div className="bg-white rounded-2xl border border-gray-200 p-8 shadow-sm text-center">
                    <div className="w-14 h-14 bg-indigo-100 rounded-full flex items-center justify-center mx-auto mb-4">
                        <i className="fas fa-spinner fa-spin text-indigo-600 text-xl"></i>
                    </div>
                    <h3 className="font-bold text-secondary text-lg mb-1">{importProgress.phase || 'Preparing…'}</h3>
                    {importProgress.total > 0 ? (
                        <>
                            <p className="text-sm text-gray-500 mb-4">{importProgress.current.toLocaleString()} of {importProgress.total.toLocaleString()} records</p>
                            <div className="w-full bg-gray-100 rounded-full h-3 overflow-hidden">
                                <div className="bg-indigo-600 h-3 rounded-full transition-all duration-300"
                                    style={{ width: `${Math.round((importProgress.current / importProgress.total) * 100)}%` }} />
                            </div>
                            <p className="text-xs text-gray-400 mt-2">{Math.round((importProgress.current / importProgress.total) * 100)}% complete</p>
                        </>
                    ) : (
                        <p className="text-sm text-gray-400">Starting up…</p>
                    )}
                    <p className="text-xs text-gray-400 mt-6">Please keep this tab open until the import completes.</p>
                </div>
            )}

            {step === 'done' && importResults && (
                <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
                    <div className="text-center mb-6">
                        <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-3">
                            <i className="fas fa-check text-green-600 text-2xl"></i>
                        </div>
                        <h3 className="font-extrabold text-secondary text-xl">Import Complete!</h3>
                        <p className="text-sm text-gray-500 mt-1">Your WHMCS data has been imported into the dashboard.</p>
                    </div>

                    <div className="space-y-2.5 mb-6">
                        {DATA_TYPES.map(item => {
                            const r = importResults[item.key as keyof AllResults];
                            if (!selected[item.key]) return null;
                            return (
                                <div key={item.key} className="flex items-center gap-4 bg-gray-50 rounded-xl p-4 border border-gray-100">
                                    <div className={`w-9 h-9 bg-${item.color}-100 rounded-xl flex items-center justify-center flex-shrink-0`}>
                                        <i className={`fas ${item.icon} text-${item.color}-600 text-sm`}></i>
                                    </div>
                                    <div className="flex-1">
                                        <p className="font-bold text-sm text-secondary">{item.label}</p>
                                    </div>
                                    <div className="flex gap-3 text-xs flex-wrap justify-end">
                                        <span className="text-green-700 font-bold whitespace-nowrap"><i className="fas fa-check mr-1"></i>{r.imported.toLocaleString()} imported</span>
                                        {r.skipped > 0 && <span className="text-amber-600 font-semibold whitespace-nowrap"><i className="fas fa-forward mr-1"></i>{r.skipped.toLocaleString()} skipped</span>}
                                        {r.errors > 0 && <span className="text-red-600 font-semibold whitespace-nowrap"><i className="fas fa-times mr-1"></i>{r.errors.toLocaleString()} errors</span>}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 text-sm text-blue-800 mb-5">
                        <p className="font-semibold mb-1.5"><i className="fas fa-info-circle mr-1.5"></i>Where to find your imported data</p>
                        <ul className="text-xs text-blue-700 list-disc list-inside space-y-1">
                            <li><strong>Clients</strong> → Client Management</li>
                            <li><strong>Services</strong> → Hosting Services</li>
                            <li><strong>Invoices</strong> → Invoices &amp; Billing</li>
                            <li><strong>Domains</strong> → Domain Management</li>
                            <li><strong>Tickets</strong> → Support Tickets</li>
                        </ul>
                    </div>

                    <button onClick={reset} className="w-full border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 font-bold py-2.5 rounded-xl text-sm transition-all">
                        <i className="fas fa-redo mr-2"></i>Start Another Import
                    </button>
                </div>
            )}
        </div>
    );
};

export default WhmcsImport;

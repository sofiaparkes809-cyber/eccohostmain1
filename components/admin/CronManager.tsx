import React, { useEffect, useState, useCallback } from 'react';

const ADMIN_SECRET = import.meta.env.VITE_ADMIN_SECRET || '';
const adminHeaders = { 'Content-Type': 'application/json', 'X-Admin-Secret': ADMIN_SECRET };

interface CronConfig {
    autoSuspendEnabled: boolean;
    gracePeriodDays: number;
    invoiceLeadDays: number;
    reminderDays: number[];
}

interface CronAction {
    serviceId?: string;
    invoiceId?: string;
    domain?: string;
    client?: string;
    action: string;
    status: 'success' | 'error' | 'skipped';
    note?: string;
    invoiceNumber?: string;
    amount?: number;
}

interface CronLog {
    _key: string;
    jobId: string;
    jobLabel: string;
    timestamp: string;
    processed: number;
    skipped: number;
    totalActions?: number;
    status: 'success' | 'error';
    actions: CronAction[];
    error?: string;
}

interface CronStatus {
    [jobId: string]: { lastRun: string; lastStatus: string; lastProcessed: number };
}

const JOBS = [
    { id: 'invoice_generator', label: 'Invoice Generator', icon: 'fa-file-invoice', color: 'blue', desc: 'Generates renewal invoices 14 days before service expiry' },
    { id: 'reminder_emails', label: 'Reminder Emails', icon: 'fa-envelope', color: 'indigo', desc: 'Sends staged reminders at 14, 7, 3 and 1 day before expiry' },
    { id: 'overdue_marker', label: 'Overdue Marker', icon: 'fa-exclamation-triangle', color: 'yellow', desc: 'Marks unpaid invoices as overdue when due date passes' },
    { id: 'auto_suspend', label: 'Auto Suspend', icon: 'fa-ban', color: 'red', desc: 'Suspends services overdue past the grace period (if enabled)' },
] as const;

type JobId = typeof JOBS[number]['id'];

const colorMap: Record<string, string> = {
    blue: 'bg-blue-50 border-blue-100 text-blue-700',
    indigo: 'bg-indigo-50 border-indigo-100 text-indigo-700',
    yellow: 'bg-yellow-50 border-yellow-100 text-yellow-700',
    red: 'bg-red-50 border-red-100 text-red-700',
};
const iconBgMap: Record<string, string> = {
    blue: 'bg-blue-100 text-blue-600',
    indigo: 'bg-indigo-100 text-indigo-600',
    yellow: 'bg-yellow-100 text-yellow-700',
    red: 'bg-red-100 text-red-600',
};

function fmtDate(iso: string) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function timeAgo(iso: string) {
    if (!iso) return '—';
    const diff = Date.now() - new Date(iso).getTime();
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
}

export default function CronManager() {
    const [config, setConfig] = useState<CronConfig>({ autoSuspendEnabled: false, gracePeriodDays: 3, invoiceLeadDays: 14, reminderDays: [14, 7, 3, 1] });
    const [cronStatus, setCronStatus] = useState<CronStatus>({});
    const [logs, setLogs] = useState<CronLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [running, setRunning] = useState<Record<string, boolean>>({});
    const [saving, setSaving] = useState(false);
    const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [expandedLog, setExpandedLog] = useState<string | null>(null);
    const [filterJob, setFilterJob] = useState<string>('all');
    const [reminderInput, setReminderInput] = useState('14,7,3,1');
    const [configDirty, setConfigDirty] = useState(false);
    const [fixingInvoices, setFixingInvoices] = useState(false);
    const [fixInvoicesResult, setFixInvoicesResult] = useState<{ fixed: number; skipped: number } | null>(null);
    const [exchangeRate, setExchangeRate] = useState<string>('');
    const [exchangeRateSaving, setExchangeRateSaving] = useState(false);

    const fetchData = useCallback(async () => {
        try {
            const [cfgRes, logsRes, rateRes] = await Promise.all([
                fetch('/api/admin/cron/config', { headers: adminHeaders }),
                fetch('/api/admin/cron/logs?limit=100', { headers: adminHeaders }),
                fetch('/api/admin/settings/exchange-rate', { headers: adminHeaders }),
            ]);
            const cfgData = await cfgRes.json();
            const logsData = await logsRes.json();
            const rateData = await rateRes.json();
            if (cfgData.success) {
                setConfig(cfgData.config);
                setReminderInput((cfgData.config.reminderDays || [14, 7, 3, 1]).join(','));
            }
            if (logsData.success) {
                setLogs(logsData.logs || []);
                setCronStatus(logsData.status || {});
            }
            if (rateData.success && rateData.rate != null) {
                setExchangeRate(String(rateData.rate));
            }
        } catch (e: any) {
            setMsg({ type: 'error', text: 'Failed to load automation data.' });
        } finally {
            setLoading(false);
        }
    }, []);

    const saveExchangeRate = async () => {
        const rate = parseFloat(exchangeRate);
        if (isNaN(rate) || rate <= 0) { setMsg({ type: 'error', text: 'Exchange rate must be a positive number.' }); return; }
        setExchangeRateSaving(true);
        setMsg(null);
        try {
            const res = await fetch('/api/admin/settings/exchange-rate', {
                method: 'PUT',
                headers: adminHeaders,
                body: JSON.stringify({ rate }),
            });
            const data = await res.json();
            if (data.success) {
                setMsg({ type: 'success', text: `Exchange rate saved: 1 USD = ${rate} (local currency).` });
            } else {
                setMsg({ type: 'error', text: data.error || 'Failed to save exchange rate.' });
            }
        } catch (e: any) {
            setMsg({ type: 'error', text: e.message });
        } finally {
            setExchangeRateSaving(false);
        }
    };

    useEffect(() => { fetchData(); }, [fetchData]);

    const saveConfig = async () => {
        setSaving(true);
        setMsg(null);
        try {
            const parsedDays = reminderInput.split(',').map(d => parseInt(d.trim(), 10)).filter(d => d > 0 && !isNaN(d));
            const body: Partial<CronConfig> = {
                autoSuspendEnabled: config.autoSuspendEnabled,
                gracePeriodDays: config.gracePeriodDays,
                invoiceLeadDays: config.invoiceLeadDays,
                reminderDays: parsedDays.length ? parsedDays : [14, 7, 3, 1],
            };
            const res = await fetch('/api/admin/cron/config', { method: 'PUT', headers: adminHeaders, body: JSON.stringify(body) });
            const data = await res.json();
            if (data.success) {
                setMsg({ type: 'success', text: 'Configuration saved successfully.' });
                setConfigDirty(false);
                setConfig(prev => ({ ...prev, reminderDays: body.reminderDays! }));
            } else {
                setMsg({ type: 'error', text: data.error || 'Failed to save config.' });
            }
        } catch (e: any) {
            setMsg({ type: 'error', text: e.message });
        } finally {
            setSaving(false);
        }
    };

    const triggerJob = async (jobId: string) => {
        setRunning(prev => ({ ...prev, [jobId]: true }));
        setMsg(null);
        try {
            const res = await fetch(`/api/admin/cron/run/${jobId}`, { method: 'POST', headers: adminHeaders });
            const data = await res.json();
            if (data.success) {
                setMsg({ type: 'success', text: `Job "${JOBS.find(j => j.id === jobId)?.label}" completed — ${data.result?.processed || 0} processed.` });
                await fetchData();
            } else {
                setMsg({ type: 'error', text: data.error || 'Job failed.' });
            }
        } catch (e: any) {
            setMsg({ type: 'error', text: e.message });
        } finally {
            setRunning(prev => ({ ...prev, [jobId]: false }));
        }
    };

    const fixZeroInvoices = async () => {
        setFixingInvoices(true);
        setFixInvoicesResult(null);
        setMsg(null);
        try {
            const res = await fetch('/api/admin/fix-zero-invoices', { method: 'POST', headers: adminHeaders });
            const data = await res.json();
            if (data.success) {
                setFixInvoicesResult({ fixed: data.fixed, skipped: data.skipped });
                const rateNote = data.exchangeRate && data.exchangeRate !== 1 ? ` (rate: 1 USD = ${data.exchangeRate})` : '';
                setMsg({ type: 'success', text: `Recalculated ${data.fixed} invoice(s)${rateNote}. ${data.skipped} already correct or no match found.` });
            } else {
                setMsg({ type: 'error', text: data.error || 'Fix failed.' });
            }
        } catch (e: any) {
            setMsg({ type: 'error', text: e.message });
        } finally {
            setFixingInvoices(false);
        }
    };

    const filteredLogs = filterJob === 'all' ? logs : logs.filter(l => l.jobId === filterJob);

    if (loading) return (
        <div className="flex items-center justify-center h-64">
            <div className="text-center">
                <i className="fas fa-spinner fa-spin text-3xl text-primary mb-3"></i>
                <p className="text-gray-500">Loading automation data...</p>
            </div>
        </div>
    );

    return (
        <div className="space-y-6 pb-10">
            {/* Header */}
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                    <h2 className="text-xl font-bold text-gray-800">Automation Center</h2>
                    <p className="text-sm text-gray-500 mt-0.5">Schedule-driven jobs that handle invoicing, reminders and suspensions</p>
                </div>
                <button onClick={fetchData} className="flex items-center gap-2 px-4 py-2 bg-gray-100 hover:bg-gray-200 rounded-xl text-sm font-bold text-gray-700 transition-all">
                    <i className="fas fa-sync-alt"></i> Refresh
                </button>
            </div>

            {/* Alert */}
            {msg && (
                <div className={`flex items-start gap-3 px-4 py-3 rounded-xl text-sm font-medium ${msg.type === 'success' ? 'bg-green-50 border border-green-200 text-green-800' : 'bg-red-50 border border-red-200 text-red-800'}`}>
                    <i className={`fas ${msg.type === 'success' ? 'fa-check-circle text-green-500' : 'fa-exclamation-circle text-red-500'} mt-0.5`}></i>
                    <span className="flex-1">{msg.text}</span>
                    <button onClick={() => setMsg(null)} className="opacity-60 hover:opacity-100"><i className="fas fa-times"></i></button>
                </div>
            )}

            {/* Job Status Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {JOBS.map(job => {
                    const st = cronStatus[job.id];
                    const isRunning = running[job.id];
                    return (
                        <div key={job.id} className={`rounded-2xl border p-4 flex flex-col gap-3 ${colorMap[job.color]}`}>
                            <div className="flex items-start justify-between">
                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${iconBgMap[job.color]}`}>
                                    <i className={`fas ${job.icon} text-base`}></i>
                                </div>
                                {st && (
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${st.lastStatus === 'success' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                        {st.lastStatus === 'success' ? 'OK' : 'Error'}
                                    </span>
                                )}
                            </div>
                            <div>
                                <div className="font-bold text-sm">{job.label}</div>
                                <div className="text-[11px] opacity-70 mt-0.5 leading-relaxed">{job.desc}</div>
                            </div>
                            {st ? (
                                <div className="text-[11px] opacity-70 space-y-0.5">
                                    <div>Last run: <strong>{timeAgo(st.lastRun)}</strong></div>
                                    <div>Processed: <strong>{st.lastProcessed}</strong></div>
                                </div>
                            ) : (
                                <div className="text-[11px] opacity-60">Never run</div>
                            )}
                            <button
                                onClick={() => triggerJob(job.id)}
                                disabled={isRunning || !!Object.values(running).find(Boolean)}
                                className="mt-auto flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-white/60 hover:bg-white/90 font-bold text-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {isRunning ? <><i className="fas fa-spinner fa-spin"></i> Running...</> : <><i className="fas fa-play"></i> Run Now</>}
                            </button>
                        </div>
                    );
                })}
            </div>

            {/* Maintenance Tools */}
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <div className="flex-1">
                    <div className="flex items-center gap-2">
                        <i className="fas fa-wrench text-amber-600"></i>
                        <span className="font-bold text-sm text-amber-800">Fix Zero-Amount Invoices</span>
                    </div>
                    <p className="text-[11px] text-amber-700 mt-0.5">
                        Recalculates invoice amounts for services with no stored price, looking up the product catalog and applying the USD exchange rate above.
                        Set your exchange rate first, then click Fix Now.
                        {fixInvoicesResult && <span className="ml-2 font-semibold">Last run: fixed {fixInvoicesResult.fixed}, skipped {fixInvoicesResult.skipped}</span>}
                    </p>
                </div>
                <button
                    onClick={fixZeroInvoices}
                    disabled={fixingInvoices}
                    className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                    {fixingInvoices ? <><i className="fas fa-spinner fa-spin"></i> Fixing...</> : <><i className="fas fa-hammer"></i> Fix Now</>}
                </button>
            </div>

            {/* Configuration */}
            <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <i className="fas fa-sliders-h text-gray-400"></i>
                        <h3 className="font-bold text-gray-800">Configuration</h3>
                    </div>
                    {configDirty && (
                        <span className="text-xs text-orange-600 font-bold bg-orange-50 px-2 py-0.5 rounded-full">Unsaved changes</span>
                    )}
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Auto Suspend Toggle */}
                    <div className="col-span-full">
                        <div className={`flex items-start gap-4 p-4 rounded-xl border-2 transition-all ${config.autoSuspendEnabled ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-gray-50'}`}>
                            <button
                                onClick={() => { setConfig(p => ({ ...p, autoSuspendEnabled: !p.autoSuspendEnabled })); setConfigDirty(true); }}
                                className={`relative w-12 h-6 rounded-full transition-all flex-shrink-0 mt-0.5 ${config.autoSuspendEnabled ? 'bg-red-500' : 'bg-gray-300'}`}
                            >
                                <span className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${config.autoSuspendEnabled ? 'left-7' : 'left-1'}`}></span>
                            </button>
                            <div>
                                <div className="font-bold text-gray-800 flex items-center gap-2">
                                    Auto Suspend
                                    {config.autoSuspendEnabled
                                        ? <span className="text-[10px] bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded-full">ENABLED</span>
                                        : <span className="text-[10px] bg-gray-200 text-gray-500 font-bold px-2 py-0.5 rounded-full">DISABLED</span>
                                    }
                                </div>
                                <p className="text-sm text-gray-500 mt-0.5">
                                    When enabled, services with overdue invoices will be automatically suspended after the grace period.
                                    <strong className="text-gray-700"> Accounts are never deleted automatically</strong> — only admins can terminate hosting accounts.
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Grace Period */}
                    <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">Grace Period (days after expiry)</label>
                        <div className="flex items-center gap-3">
                            <input
                                type="number" min={0} max={30}
                                value={config.gracePeriodDays}
                                onChange={e => { setConfig(p => ({ ...p, gracePeriodDays: parseInt(e.target.value) || 0 })); setConfigDirty(true); }}
                                className="w-24 px-3 py-2 border border-gray-300 rounded-xl text-sm font-bold focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                            />
                            <span className="text-sm text-gray-500">days before suspension kicks in after expiry</span>
                        </div>
                    </div>

                    {/* Invoice Lead Time */}
                    <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">Invoice Lead Time (days before expiry)</label>
                        <div className="flex items-center gap-3">
                            <input
                                type="number" min={1} max={60}
                                value={config.invoiceLeadDays}
                                onChange={e => { setConfig(p => ({ ...p, invoiceLeadDays: parseInt(e.target.value) || 14 })); setConfigDirty(true); }}
                                className="w-24 px-3 py-2 border border-gray-300 rounded-xl text-sm font-bold focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                            />
                            <span className="text-sm text-gray-500">days before expiry to generate renewal invoice</span>
                        </div>
                    </div>

                    {/* USD → Local Currency Exchange Rate */}
                    <div className="col-span-full">
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">
                            USD → Local Currency Exchange Rate
                            <span className="ml-2 text-xs font-normal text-gray-400">(used when product prices are in USD and invoices are in local currency, e.g. PKR)</span>
                        </label>
                        <div className="flex items-center gap-3 flex-wrap">
                            <div className="flex items-center gap-2 bg-gray-50 border border-gray-300 rounded-xl px-3 py-2">
                                <span className="text-xs font-bold text-gray-500">1 USD =</span>
                                <input
                                    type="number" min={1} step={0.01}
                                    value={exchangeRate}
                                    onChange={e => setExchangeRate(e.target.value)}
                                    placeholder="e.g. 280"
                                    className="w-28 bg-transparent text-sm font-bold focus:outline-none"
                                />
                                <span className="text-xs font-bold text-gray-500">local currency</span>
                            </div>
                            <button
                                onClick={saveExchangeRate}
                                disabled={exchangeRateSaving}
                                className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {exchangeRateSaving ? <><i className="fas fa-spinner fa-spin"></i> Saving...</> : <><i className="fas fa-save"></i> Save Rate</>}
                            </button>
                            {exchangeRate && parseFloat(exchangeRate) > 0 && (
                                <span className="text-xs text-indigo-600 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-full font-semibold">
                                    $20 USD = {(20 * parseFloat(exchangeRate)).toLocaleString()} local
                                </span>
                            )}
                        </div>
                        <p className="text-[11px] text-gray-400 mt-1.5">
                            Products with USD prices are multiplied by this rate when generating invoices and fixing zero-amount invoices.
                        </p>
                    </div>

                    {/* Reminder Days */}
                    <div className="col-span-full">
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">Reminder Days (comma-separated)</label>
                        <div className="flex items-center gap-3 flex-wrap">
                            <input
                                type="text"
                                value={reminderInput}
                                onChange={e => { setReminderInput(e.target.value); setConfigDirty(true); }}
                                placeholder="14,7,3,1"
                                className="w-48 px-3 py-2 border border-gray-300 rounded-xl text-sm font-bold focus:ring-2 focus:ring-primary focus:border-transparent outline-none font-mono"
                            />
                            <span className="text-sm text-gray-500">days before expiry to send reminder emails</span>
                        </div>
                        <div className="flex gap-2 mt-2 flex-wrap">
                            {(reminderInput.split(',').map(d => parseInt(d.trim(), 10)).filter(d => !isNaN(d) && d > 0)).map(day => (
                                <span key={day} className="text-xs bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold px-2.5 py-1 rounded-full">
                                    {day} day{day !== 1 ? 's' : ''} before
                                </span>
                            ))}
                        </div>
                    </div>

                    <div className="col-span-full flex justify-end">
                        <button
                            onClick={saveConfig}
                            disabled={saving || !configDirty}
                            className="flex items-center gap-2 px-6 py-2.5 bg-primary hover:bg-primaryDark text-white font-bold rounded-xl transition-all shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {saving ? <><i className="fas fa-spinner fa-spin"></i> Saving...</> : <><i className="fas fa-save"></i> Save Configuration</>}
                        </button>
                    </div>
                </div>
            </div>

            {/* Schedule Info */}
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5">
                <h4 className="font-bold text-blue-800 mb-3 flex items-center gap-2"><i className="fas fa-clock"></i> Scheduled Times (UTC)</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                    {[
                        { job: 'Invoice Generator', time: '08:00 UTC', icon: 'fa-file-invoice' },
                        { job: 'Reminder Emails', time: '09:00 UTC', icon: 'fa-envelope' },
                        { job: 'Overdue Marker', time: '00:05 UTC', icon: 'fa-exclamation-triangle' },
                        { job: 'Auto Suspend', time: '10:00 UTC', icon: 'fa-ban' },
                    ].map(s => (
                        <div key={s.job} className="flex items-center gap-2 text-blue-700">
                            <i className={`fas ${s.icon} w-4 text-center text-blue-500`}></i>
                            <span className="font-bold">{s.job}:</span>
                            <span className="font-mono">{s.time}</span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Activity Logs */}
            <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between flex-wrap gap-3">
                    <div className="flex items-center gap-2">
                        <i className="fas fa-history text-gray-400"></i>
                        <h3 className="font-bold text-gray-800">Automation Log</h3>
                        <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">{filteredLogs.length} entries</span>
                    </div>
                    <select
                        value={filterJob}
                        onChange={e => setFilterJob(e.target.value)}
                        className="text-sm border border-gray-200 rounded-xl px-3 py-1.5 focus:ring-2 focus:ring-primary outline-none text-gray-700 font-medium"
                    >
                        <option value="all">All Jobs</option>
                        {JOBS.map(j => <option key={j.id} value={j.id}>{j.label}</option>)}
                    </select>
                </div>

                {filteredLogs.length === 0 ? (
                    <div className="text-center py-16 text-gray-400">
                        <i className="fas fa-history text-4xl mb-3 opacity-40"></i>
                        <p className="font-medium">No automation runs yet</p>
                        <p className="text-sm">Run a job manually or wait for the daily schedule</p>
                    </div>
                ) : (
                    <div className="divide-y divide-gray-50">
                        {filteredLogs.map(log => (
                            <div key={log._key} className="px-6 py-4">
                                <div className="flex items-start justify-between gap-4">
                                    <div className="flex items-start gap-3 flex-1 min-w-0">
                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 ${log.status === 'success' ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'}`}>
                                            <i className={`fas ${log.status === 'success' ? 'fa-check' : 'fa-times'} text-xs`}></i>
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="font-bold text-gray-800 text-sm">{log.jobLabel}</span>
                                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${log.status === 'success' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                    {log.status.toUpperCase()}
                                                </span>
                                            </div>
                                            <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-3 flex-wrap">
                                                <span title={fmtDate(log.timestamp)}>{timeAgo(log.timestamp)} — {fmtDate(log.timestamp)}</span>
                                                <span className="text-green-600 font-medium"><i className="fas fa-check-circle mr-1"></i>{log.processed} processed</span>
                                                <span className="text-gray-400"><i className="fas fa-forward mr-1"></i>{log.skipped} skipped</span>
                                                {log.totalActions !== undefined && log.totalActions > 100 && (
                                                    <span className="text-orange-500 font-medium" title={`${log.totalActions} total actions; only first 100 stored to keep log size lean`}>
                                                        <i className="fas fa-cut mr-1"></i>{log.totalActions.toLocaleString()} total actions
                                                    </span>
                                                )}
                                            </div>
                                            {log.error && <div className="text-xs text-red-600 mt-1 bg-red-50 px-2 py-1 rounded font-mono">{log.error}</div>}
                                        </div>
                                    </div>
                                    {(log.actions && log.actions.length > 0) && (
                                        <button
                                            onClick={() => setExpandedLog(expandedLog === log._key ? null : log._key)}
                                            className="text-xs text-primary font-bold hover:underline flex-shrink-0 mt-1"
                                        >
                                            {expandedLog === log._key ? 'Hide' : `Details (${Math.min(log.actions.length, 100)}${(log.totalActions || 0) > 100 ? ' of ' + (log.totalActions || 0).toLocaleString() : ''})`}
                                        </button>
                                    )}
                                </div>

                                {expandedLog === log._key && log.actions && log.actions.length > 0 && (
                                    <div className="mt-3 rounded-xl border border-gray-100 overflow-hidden">
                                        <table className="w-full text-xs">
                                            <thead>
                                                <tr className="bg-gray-50 border-b border-gray-100">
                                                    <th className="text-left px-3 py-2 font-bold text-gray-500 uppercase tracking-wide">Domain / Item</th>
                                                    <th className="text-left px-3 py-2 font-bold text-gray-500 uppercase tracking-wide">Client</th>
                                                    <th className="text-left px-3 py-2 font-bold text-gray-500 uppercase tracking-wide">Action</th>
                                                    <th className="text-center px-3 py-2 font-bold text-gray-500 uppercase tracking-wide">Result</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-50">
                                                {log.actions.map((a, idx) => (
                                                    <tr key={idx} className="hover:bg-gray-50">
                                                        <td className="px-3 py-2 font-mono text-gray-700">{a.domain || a.invoiceNumber || '—'}</td>
                                                        <td className="px-3 py-2 text-gray-600">{a.client || '—'}</td>
                                                        <td className="px-3 py-2 text-gray-700">{a.action}</td>
                                                        <td className="px-3 py-2 text-center">
                                                            {a.status === 'success'
                                                                ? <span className="text-green-600 font-bold"><i className="fas fa-check-circle"></i></span>
                                                                : a.status === 'error'
                                                                ? <span className="text-red-500 font-bold" title={a.note || ''}><i className="fas fa-times-circle"></i></span>
                                                                : <span className="text-gray-400"><i className="fas fa-minus"></i></span>
                                                            }
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

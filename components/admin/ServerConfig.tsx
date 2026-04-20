import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set } from 'firebase/database';
import { WhmConfig, BankTransfer } from '../../types';
import { adminHeaders } from '../../utils/adminApi';

const emptyConfig = (): WhmConfig => ({ host: '', token: '', defaultPackage: '', defaultNameservers: 'ns1.yourdomain.com,ns2.yourdomain.com', bankTransfer: { bankName: '', accountName: '', accountNumber: '', iban: '', swift: '', currency: 'USD', instructions: '' } });

const emptyBank = (): BankTransfer => ({ bankName: '', accountName: '', accountNumber: '', iban: '', swift: '', currency: 'USD', instructions: '' });

const ServerConfig: React.FC = () => {
    const [config, setConfig] = useState<WhmConfig>(emptyConfig());
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
    const [packages, setPackages] = useState<string[]>([]);
    const [loadingPkgs, setLoadingPkgs] = useState(false);
    const [showToken, setShowToken] = useState(false);
    const [accounts, setAccounts] = useState<any[]>([]);
    const [loadingAccounts, setLoadingAccounts] = useState(false);
    const [activeTab, setActiveTab] = useState<'config' | 'payment' | 'accounts' | 'email'>('config');
    const [bankSaving, setBankSaving] = useState(false);
    const [smtp, setSmtp] = useState({ host: '', port: '587', user: '', pass: '', fromName: '', fromEmail: '', secure: false });
    const [smtpLoading, setSmtpLoading] = useState(false);
    const [smtpSaving, setSmtpSaving] = useState(false);
    const [smtpSaved, setSmtpSaved] = useState(false);
    const [smtpTesting, setSmtpTesting] = useState(false);
    const [smtpTestTo, setSmtpTestTo] = useState('');
    const [smtpTestResult, setSmtpTestResult] = useState<{ success: boolean; message: string } | null>(null);
    const [emailProvider, setEmailProvider] = useState<'customerio' | 'smtp'>('customerio');
    const [providerSaving, setProviderSaving] = useState(false);

    useEffect(() => {
        const unsub = onValue(ref(db, 'adminData/whmConfig'), snap => {
            if (snap.exists()) setConfig(snap.val());
        }, () => {});
        return () => unsub();
    }, []);

    const loadSmtp = async () => {
        setSmtpLoading(true);
        try {
            const [smtpRes, providerRes] = await Promise.all([
                fetch('/api/admin/email-smtp', { headers: adminHeaders() }),
                fetch('/api/admin/email-provider', { headers: adminHeaders() }),
            ]);
            const smtpData = await smtpRes.json();
            const providerData = await providerRes.json();
            if (smtpData.success && smtpData.config) setSmtp(prev => ({ ...prev, ...smtpData.config }));
            if (providerData.success) setEmailProvider(providerData.provider || 'customerio');
        } catch { }
        setSmtpLoading(false);
    };

    const saveProvider = async (p: 'customerio' | 'smtp') => {
        setProviderSaving(true);
        try {
            const res = await fetch('/api/admin/email-provider', { method: 'POST', headers: { ...adminHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: p }) });
            const data = await res.json();
            if (data.success) setEmailProvider(p);
            else alert('Failed to save: ' + data.error);
        } catch (err: any) { alert('Error: ' + err.message); }
        setProviderSaving(false);
    };

    const saveSmtp = async () => {
        setSmtpSaving(true); setSmtpSaved(false);
        try {
            const res = await fetch('/api/admin/email-smtp', { method: 'POST', headers: { ...adminHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(smtp) });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Save failed');
            setSmtpSaved(true); setTimeout(() => setSmtpSaved(false), 3000);
        } catch (err: any) { alert('Failed to save: ' + err.message); }
        setSmtpSaving(false);
    };

    const testSmtp = async () => {
        if (!smtpTestTo.trim()) { alert('Enter a recipient email to test.'); return; }
        setSmtpTesting(true); setSmtpTestResult(null);
        try {
            const res = await fetch('/api/admin/email-smtp/test', { method: 'POST', headers: { ...adminHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ to: smtpTestTo.trim() }) });
            const data = await res.json();
            setSmtpTestResult({ success: data.success, message: data.message || data.error || (data.success ? 'Test email sent!' : 'Failed') });
        } catch (err: any) { setSmtpTestResult({ success: false, message: err.message }); }
        setSmtpTesting(false);
    };

    const handleSave = async () => {
        if (!config.host.trim() || !config.token.trim()) return alert('WHM host and API token are required.');
        setSaving(true);
        try {
            await set(ref(db, 'adminData/whmConfig'), config);
            const serverRes = await fetch('/api/whm/config', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify(config),
            });
            const serverData = await serverRes.json();
            if (!serverData.success) throw new Error(serverData.error || 'Failed to save to server.');
            alert('WHM configuration saved successfully. Auto-login is now enabled for clients.');
        } catch (err: any) {
            alert('Warning: ' + (err?.message || 'Could not save config to server. Auto-login may not work until the server is restarted.'));
        } finally {
            setSaving(false);
        }
    };

    const handleTest = async () => {
        if (!config.host.trim() || !config.token.trim()) return alert('Enter WHM host and API token first.');
        setTesting(true);
        setTestResult(null);
        try {
            const res = await fetch('/api/whm/test', { headers: adminHeaders() });
            const data = await res.json();
            setTestResult(data.success
                ? { success: true, message: `Connected to ${data.host} — WHM version: ${data.version}` }
                : { success: false, message: data.error || 'Connection failed.' }
            );
        } catch {
            setTestResult({ success: false, message: 'Could not reach the API server. Make sure the backend is running.' });
        } finally {
            setTesting(false);
        }
    };

    const loadPackages = async () => {
        if (!config.host.trim() || !config.token.trim()) return alert('Enter and save WHM credentials first.');
        setLoadingPkgs(true);
        try {
            const res = await fetch('/api/whm/packages', { headers: adminHeaders() });
            const data = await res.json();
            if (data.success) setPackages(data.packages);
            else alert('Failed to load packages: ' + data.error);
        } catch {
            alert('Could not reach API server.');
        } finally {
            setLoadingPkgs(false);
        }
    };

    const handleSaveBank = async () => {
        setBankSaving(true);
        try {
            const bank: BankTransfer = config.bankTransfer || emptyBank();
            await set(ref(db, 'adminData/whmConfig/bankTransfer'), bank);
            await fetch('/api/bank-config/sync', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify(bank),
            });
            alert('Bank transfer details saved successfully.');
        } catch (err: any) {
            alert('Failed to save: ' + err.message);
        } finally {
            setBankSaving(false);
        }
    };

    const setBank = (field: keyof BankTransfer, value: string) => {
        setConfig(prev => ({ ...prev, bankTransfer: { ...(prev.bankTransfer || emptyBank()), [field]: value } }));
    };

    const loadAccounts = async () => {
        if (!config.host.trim() || !config.token.trim()) return alert('Configure and save WHM credentials first.');
        setLoadingAccounts(true);
        try {
            const res = await fetch('/api/whm/accounts', { headers: adminHeaders() });
            const data = await res.json();
            if (data.success) setAccounts(data.accounts);
            else alert('Failed to load accounts: ' + data.error);
        } catch {
            alert('Could not reach API server.');
        } finally {
            setLoadingAccounts(false);
        }
    };

    return (
        <div className="space-y-6">
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex gap-3">
                <i className="fas fa-info-circle text-blue-500 mt-0.5 flex-shrink-0"></i>
                <div className="text-sm text-blue-700">
                    <p className="font-bold mb-1">How WHM Integration Works</p>
                    <p>Enter your WHM server details below. When you provision a service in the <strong>Services</strong> tab, the system will automatically create a cPanel account on your WHM server. Clients can then log in directly from their Client Area.</p>
                    <p className="mt-1">For security, your WHM API token is stored in Firebase (admin-only) and all WHM API calls are routed through the backend server — never exposed to the browser.</p>
                </div>
            </div>

            <div className="flex gap-2 border-b border-gray-200 flex-wrap">
                {(['config', 'payment', 'accounts', 'email'] as const).map(tab => (
                    <button key={tab} onClick={() => { setActiveTab(tab); if (tab === 'accounts' && accounts.length === 0) loadAccounts(); if (tab === 'email') loadSmtp(); }}
                        className={`px-5 py-2.5 text-sm font-bold capitalize transition-all border-b-2 -mb-px ${activeTab === tab ? 'text-primary border-primary' : 'text-gray-500 border-transparent hover:text-gray-800'}`}>
                        {tab === 'config' ? 'Server Configuration' : tab === 'payment' ? 'Bank Transfer' : tab === 'accounts' ? 'cPanel Accounts' : 'Email (SMTP)'}
                    </button>
                ))}
            </div>

            {activeTab === 'config' && (
                <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-5">
                    <div className="flex items-center gap-3 pb-2 border-b border-gray-100">
                        <div className="w-10 h-10 rounded-xl bg-orange-100 flex items-center justify-center">
                            <i className="fas fa-server text-orange-500"></i>
                        </div>
                        <div>
                            <h3 className="font-bold text-gray-800">WHM Server Details</h3>
                            <p className="text-xs text-gray-500">Configure your WebHost Manager connection</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1.5">WHM Hostname / IP Address <span className="text-red-500">*</span></label>
                            <input type="text" value={config.host} onChange={e => setConfig({ ...config, host: e.target.value })}
                                placeholder="e.g. whm.yourdomain.com or 192.168.1.1"
                                className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                            <p className="text-xs text-gray-400 mt-1">The WHM server connects on port 2087 (HTTPS)</p>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1.5">WHM API Token <span className="text-red-500">*</span></label>
                            <div className="relative">
                                <input type={showToken ? 'text' : 'password'} value={config.token} onChange={e => setConfig({ ...config, token: e.target.value })}
                                    placeholder="Paste your WHM API token here"
                                    className="w-full px-3.5 pr-10 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                                <button onClick={() => setShowToken(!showToken)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                                    <i className={`fas fa-${showToken ? 'eye-slash' : 'eye'} text-sm`}></i>
                                </button>
                            </div>
                            <p className="text-xs text-gray-400 mt-1">Generate in WHM → API Tokens</p>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1.5">Default Hosting Package</label>
                            <div className="flex gap-2">
                                <input type="text" value={config.defaultPackage} onChange={e => setConfig({ ...config, defaultPackage: e.target.value })}
                                    placeholder="e.g. starter_plan"
                                    className="flex-1 px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                                <button onClick={loadPackages} disabled={loadingPkgs} className="px-3 py-2.5 border border-gray-200 rounded-xl text-xs text-gray-600 hover:bg-gray-50 whitespace-nowrap disabled:opacity-50">
                                    {loadingPkgs ? <i className="fas fa-spinner fa-spin"></i> : 'Load Packages'}
                                </button>
                            </div>
                            {packages.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    {packages.map(p => (
                                        <button key={p} onClick={() => setConfig({ ...config, defaultPackage: p })}
                                            className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all ${config.defaultPackage === p ? 'bg-primary text-white border-primary' : 'bg-gray-50 text-gray-600 border-gray-200 hover:border-primary hover:text-primary'}`}>
                                            {p}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1.5">Default Nameservers</label>
                            <input type="text" value={config.defaultNameservers} onChange={e => setConfig({ ...config, defaultNameservers: e.target.value })}
                                placeholder="ns1.yourdomain.com,ns2.yourdomain.com"
                                className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                            <p className="text-xs text-gray-400 mt-1">Shown to clients after provisioning</p>
                        </div>
                    </div>

                    {testResult && (
                        <div className={`p-3.5 rounded-xl flex items-start gap-2.5 text-sm ${testResult.success ? 'bg-green-50 border border-green-200 text-green-700' : 'bg-red-50 border border-red-200 text-red-700'}`}>
                            <i className={`fas fa-${testResult.success ? 'check-circle' : 'times-circle'} mt-0.5`}></i>
                            <span>{testResult.message}</span>
                        </div>
                    )}

                    <div className="flex gap-3 pt-1">
                        <button onClick={handleTest} disabled={testing} className="flex items-center gap-2 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-all">
                            {testing ? <><i className="fas fa-spinner fa-spin"></i> Testing...</> : <><i className="fas fa-plug"></i> Test Connection</>}
                        </button>
                        <button onClick={handleSave} disabled={saving} className="flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primaryDark text-white rounded-xl text-sm font-bold shadow-sm disabled:opacity-50 transition-all">
                            {saving ? <><i className="fas fa-spinner fa-spin"></i> Saving...</> : <><i className="fas fa-save"></i> Save Configuration</>}
                        </button>
                    </div>

                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-800 space-y-1.5">
                        <p className="font-bold flex items-center gap-1.5"><i className="fas fa-key"></i> How to get your WHM API Token:</p>
                        <ol className="list-decimal ml-4 space-y-1">
                            <li>Log in to WHM as <strong>root</strong></li>
                            <li>Go to <strong>Development → API Tokens</strong></li>
                            <li>Click <strong>Generate Token</strong>, give it a name</li>
                            <li>Copy the token and paste it above</li>
                        </ol>
                        <p className="mt-2">The API token must have permissions for: <code className="bg-amber-100 px-1 rounded">createacct</code>, <code className="bg-amber-100 px-1 rounded">removeacct</code>, <code className="bg-amber-100 px-1 rounded">suspendacct</code>, <code className="bg-amber-100 px-1 rounded">create_user_session</code></p>
                    </div>
                </div>
            )}

            {activeTab === 'payment' && (
                <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-5">
                    <div className="flex items-center gap-3 pb-2 border-b border-gray-100">
                        <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center">
                            <i className="fas fa-university text-blue-500"></i>
                        </div>
                        <div>
                            <h3 className="font-bold text-gray-800">Bank Transfer Details</h3>
                            <p className="text-xs text-gray-500">These details will be shown to customers when they place an order</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {[
                            { label: 'Bank Name', field: 'bankName' as const, placeholder: 'e.g. First National Bank' },
                            { label: 'Account Name', field: 'accountName' as const, placeholder: 'e.g. Eccohost Ltd' },
                            { label: 'Account Number', field: 'accountNumber' as const, placeholder: 'e.g. 00123456789' },
                            { label: 'Currency', field: 'currency' as const, placeholder: 'e.g. USD, EUR, GBP' },
                            { label: 'IBAN (Optional)', field: 'iban' as const, placeholder: 'e.g. GB29NWBK60161331926819' },
                            { label: 'SWIFT / BIC (Optional)', field: 'swift' as const, placeholder: 'e.g. NWBKGB2L' },
                        ].map(({ label, field, placeholder }) => (
                            <div key={field}>
                                <label className="block text-xs font-bold text-gray-600 mb-1.5">{label}</label>
                                <input
                                    type="text"
                                    value={config.bankTransfer?.[field] || ''}
                                    onChange={e => setBank(field, e.target.value)}
                                    placeholder={placeholder}
                                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all"
                                />
                            </div>
                        ))}
                        <div className="md:col-span-2">
                            <label className="block text-xs font-bold text-gray-600 mb-1.5">Payment Instructions (Optional)</label>
                            <textarea
                                value={config.bankTransfer?.instructions || ''}
                                onChange={e => setBank('instructions', e.target.value)}
                                placeholder="e.g. Please use your order number as the payment reference. Allow 1-2 business days for confirmation."
                                rows={3}
                                className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all resize-none"
                            />
                        </div>
                    </div>

                    <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-xs text-blue-700">
                        <p className="font-bold mb-1"><i className="fas fa-info-circle mr-1"></i>How this works</p>
                        <p>When a customer places an order, they will see these bank details and the exact amount to transfer. The invoice in their Client Area will remain as "Unpaid" until you manually mark it as paid after confirming the bank transfer.</p>
                    </div>

                    <button onClick={handleSaveBank} disabled={bankSaving} className="flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primaryDark text-white rounded-xl text-sm font-bold shadow-sm disabled:opacity-50 transition-all">
                        {bankSaving ? <><i className="fas fa-spinner fa-spin"></i> Saving...</> : <><i className="fas fa-save"></i> Save Bank Details</>}
                    </button>
                </div>
            )}

            {activeTab === 'accounts' && (
                <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                    <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                        <div>
                            <h3 className="font-bold text-gray-800">Active cPanel Accounts</h3>
                            <p className="text-xs text-gray-500 mt-0.5">All accounts provisioned on your WHM server</p>
                        </div>
                        <button onClick={loadAccounts} disabled={loadingAccounts} className="flex items-center gap-2 px-4 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-all">
                            {loadingAccounts ? <><i className="fas fa-spinner fa-spin"></i> Loading...</> : <><i className="fas fa-sync-alt"></i> Refresh</>}
                        </button>
                    </div>
                    {loadingAccounts ? (
                        <div className="flex items-center justify-center h-48"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
                    ) : accounts.length === 0 ? (
                        <div className="p-12 text-center text-gray-400">
                            <i className="fas fa-users text-4xl mb-3 block opacity-30"></i>
                            <p className="font-medium">No accounts loaded. Click Refresh to fetch from WHM server.</p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Username</th>
                                        <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Domain</th>
                                        <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Package</th>
                                        <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Disk Used</th>
                                        <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-50">
                                    {accounts.map(a => (
                                        <tr key={a.user} className="hover:bg-gray-50/70 transition-colors">
                                            <td className="px-5 py-3.5 font-mono font-bold text-gray-800 text-xs">{a.user}</td>
                                            <td className="px-5 py-3.5 text-gray-700">{a.domain}</td>
                                            <td className="px-5 py-3.5 text-gray-500 hidden md:table-cell">{a.plan || '—'}</td>
                                            <td className="px-5 py-3.5 text-gray-500 hidden lg:table-cell">{a.diskused || '0'} / {a.disklimit === '0' ? 'Unlimited' : a.disklimit}</td>
                                            <td className="px-5 py-3.5">
                                                <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${a.suspended ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                                                    {a.suspended ? 'Suspended' : 'Active'}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}
            {activeTab === 'email' && (
                <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-5">
                    <div className="flex items-center gap-3 pb-2 border-b border-gray-100">
                        <div className="w-10 h-10 rounded-xl bg-indigo-100 flex items-center justify-center">
                            <i className="fas fa-envelope text-indigo-500"></i>
                        </div>
                        <div>
                            <h3 className="font-bold text-gray-800">SMTP Email Settings</h3>
                            <p className="text-xs text-gray-500">Configure outgoing email (used when Customer.io is not set up)</p>
                        </div>
                    </div>

                    {smtpLoading ? (
                        <div className="flex items-center justify-center py-8"><div className="animate-spin rounded-full h-7 w-7 border-t-2 border-b-2 border-primary"></div></div>
                    ) : (
                        <div className="space-y-4">
                            <div>
                                <p className="text-xs font-bold text-gray-600 mb-3 uppercase tracking-wider">Active Email Provider</p>
                                <div className="grid grid-cols-2 gap-3">
                                    {([
                                        { key: 'customerio', label: 'Customer.io', icon: 'fa-paper-plane', desc: 'Transactional email via Customer.io API' },
                                        { key: 'smtp', label: 'SMTP', icon: 'fa-server', desc: 'Send via your own mail server' },
                                    ] as const).map(p => (
                                        <button key={p.key} onClick={() => saveProvider(p.key)} disabled={providerSaving}
                                            className={`flex items-start gap-3 px-4 py-3 rounded-xl border-2 text-left transition-all ${emailProvider === p.key ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300 bg-white'}`}>
                                            <i className={`fas ${p.icon} mt-0.5 ${emailProvider === p.key ? 'text-primary' : 'text-gray-400'}`}></i>
                                            <div>
                                                <p className={`text-sm font-bold ${emailProvider === p.key ? 'text-primary' : 'text-gray-700'}`}>{p.label}</p>
                                                <p className="text-xs text-gray-500">{p.desc}</p>
                                            </div>
                                            {emailProvider === p.key && <i className="fas fa-check-circle text-primary ml-auto mt-0.5"></i>}
                                        </button>
                                    ))}
                                </div>
                                {emailProvider === 'customerio' && (
                                    <div className="mt-2 bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-700">
                                        Customer.io uses the <strong>CUSTOMERIO_API_KEY</strong> environment variable. If it's set, emails will send automatically.
                                    </div>
                                )}
                            </div>

                            {emailProvider === 'smtp' && (
                            <div className="border-t border-gray-100 pt-4">
                            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-700">
                                Configure your SMTP server below. Common providers: Gmail, Zoho Mail, SendGrid (SMTP relay), or your cPanel email account.
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1.5">SMTP Host <span className="text-red-500">*</span></label>
                                    <input type="text" value={smtp.host} onChange={e => setSmtp(s => ({ ...s, host: e.target.value }))}
                                        placeholder="e.g. smtp.gmail.com or mail.yourdomain.com"
                                        className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1.5">SMTP Port</label>
                                    <select value={smtp.port} onChange={e => setSmtp(s => ({ ...s, port: e.target.value }))}
                                        className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all">
                                        <option value="587">587 (TLS — recommended)</option>
                                        <option value="465">465 (SSL)</option>
                                        <option value="25">25 (Plain — not recommended)</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1.5">Username / Email <span className="text-red-500">*</span></label>
                                    <input type="email" value={smtp.user} onChange={e => setSmtp(s => ({ ...s, user: e.target.value }))}
                                        placeholder="e.g. noreply@eccohost.com"
                                        className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1.5">Password / App Password</label>
                                    <input type="password" value={smtp.pass} onChange={e => setSmtp(s => ({ ...s, pass: e.target.value }))}
                                        placeholder="Leave blank to keep existing password"
                                        className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                                    <p className="text-xs text-gray-400 mt-1">For Gmail, use an <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener" className="text-primary underline">App Password</a></p>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1.5">From Name</label>
                                    <input type="text" value={smtp.fromName} onChange={e => setSmtp(s => ({ ...s, fromName: e.target.value }))}
                                        placeholder="e.g. Eccohost"
                                        className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1.5">From Email Address</label>
                                    <input type="email" value={smtp.fromEmail} onChange={e => setSmtp(s => ({ ...s, fromEmail: e.target.value }))}
                                        placeholder="e.g. noreply@eccohost.com"
                                        className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                                </div>
                            </div>

                            <div className="flex items-center gap-3 pt-2">
                                <button onClick={saveSmtp} disabled={smtpSaving}
                                    className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primary/90 disabled:opacity-50 transition-all flex items-center gap-2">
                                    {smtpSaving ? <><i className="fas fa-spinner fa-spin text-xs"></i> Saving...</> : <><i className="fas fa-save text-xs"></i> Save Settings</>}
                                </button>
                                {smtpSaved && <span className="text-green-600 text-sm font-semibold flex items-center gap-1"><i className="fas fa-check-circle"></i> Saved!</span>}
                            </div>

                            <div className="border-t border-gray-100 pt-4">
                                <p className="text-xs font-bold text-gray-600 mb-3">Test Email Configuration</p>
                                <div className="flex gap-3">
                                    <input type="email" value={smtpTestTo} onChange={e => setSmtpTestTo(e.target.value)}
                                        placeholder="Send test email to..."
                                        className="flex-1 px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                                    <button onClick={testSmtp} disabled={smtpTesting}
                                        className="px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700 disabled:opacity-50 transition-all whitespace-nowrap flex items-center gap-2">
                                        {smtpTesting ? <><i className="fas fa-spinner fa-spin text-xs"></i> Sending...</> : <><i className="fas fa-paper-plane text-xs"></i> Send Test</>}
                                    </button>
                                </div>
                                {smtpTestResult && (
                                    <div className={`mt-3 p-3 rounded-xl text-sm font-medium flex items-center gap-2 ${smtpTestResult.success ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                                        <i className={`fas fa-${smtpTestResult.success ? 'check-circle' : 'times-circle'}`}></i>
                                        {smtpTestResult.message}
                                    </div>
                                )}
                            </div>
                            </div>
                            )}
                        </div>
                    )}
                </div>
            )}

        </div>
    );
};

export default ServerConfig;

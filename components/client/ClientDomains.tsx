import React, { useState, useEffect } from 'react';
import { Domain, DnsRecord, Client, Invoice, BankTransfer } from '../../types';
import { db } from '../../firebaseConfig';
import { ref, update, set, remove, get } from 'firebase/database';
import { useContent } from '../../context/ContentContext';
import { useCurrency } from '../../context/CurrencyContext';
import DomainChecker from './DomainChecker';
import InvoiceModal from './InvoiceModal';
import CancellationModal from './CancellationModal';

interface Props { domains: Domain[]; loading: boolean; client?: Client | null; }
type DomainTab = 'overview' | 'nameservers' | 'dns' | 'epp' | 'settings';

const STATUS_STYLES: Record<string, string> = {
    active: 'bg-green-100 text-green-700',
    expired: 'bg-red-100 text-red-700',
    'expiring-soon': 'bg-yellow-100 text-yellow-700',
    transferred: 'bg-gray-100 text-gray-600',
    pending: 'bg-green-100 text-green-700',
    'pending-transfer': 'bg-yellow-100 text-yellow-700',
};

const STATUS_LABELS: Record<string, string> = {
    active: 'Active',
    expired: 'Expired',
    'expiring-soon': 'Expiring Soon',
    transferred: 'Transferred',
    pending: 'Pending',
    'pending-transfer': 'Awaiting Transfer',
};
const getStatusLabel = (status: string) => STATUS_LABELS[status] || status.replace(/-/g, ' ');

const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA'] as const;
const TTL_OPTIONS = [300, 600, 900, 1800, 3600, 7200, 14400, 43200, 86400];

interface ToastState { msg: string; type: 'success' | 'info' | 'warn' | 'error'; }

const ClientDomains: React.FC<Props> = ({ domains, loading, client }) => {
    const { content } = useContent();
    const { convertPrice, currency } = useCurrency();
    const fmtLocal = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [activeTabs, setActiveTabs] = useState<Record<string, DomainTab>>({});
    const [toast, setToast] = useState<ToastState | null>(null);
    const [saving, setSaving] = useState<string | null>(null);

    const [nsForm, setNsForm] = useState<Record<string, string>>({});
    const [eppVisible, setEppVisible] = useState<Record<string, boolean>>({});

    const [dnsModal, setDnsModal] = useState<{ domainId: string; record?: DnsRecord } | null>(null);
    const [dnsForm, setDnsForm] = useState({ type: 'A' as DnsRecord['type'], name: '@', value: '', ttl: 3600, priority: 10 });
    const [dnsConfirmDelete, setDnsConfirmDelete] = useState<{ domainId: string; record: DnsRecord } | null>(null);

    const [regOpen, setRegOpen] = useState(false);
    const [regMode, setRegMode] = useState<'register' | 'transfer'>('register');
    const [regSelected, setRegSelected] = useState<{ domain: string; tld: string; price: number } | null>(null);
    const [regConfirmOpen, setRegConfirmOpen] = useState(false);
    const [regSubmitting, setRegSubmitting] = useState(false);
    const [regSuccess, setRegSuccess] = useState<{ orderNumber: string; invoiceNumber: string; total: number; email?: string; emailSent?: boolean } | null>(null);
    const [regError, setRegError] = useState('');
    const [regInvoice, setRegInvoice] = useState<Invoice | null>(null);
    const [showRegInvoice, setShowRegInvoice] = useState(false);
    const [xferDomain, setXferDomain] = useState('');
    const [xferEppCode, setXferEppCode] = useState('');
    const [xferPrice, setXferPrice] = useState(0);
    const [xferConfirmOpen, setXferConfirmOpen] = useState(false);
    const [xferSubmitting, setXferSubmitting] = useState(false);
    const [xferError, setXferError] = useState('');
    const [xferSuccess, setXferSuccess] = useState<{ orderNumber: string; invoiceNumber: string; total: number; email?: string; emailSent?: boolean } | null>(null);
    const [xferInvoice, setXferInvoice] = useState<Invoice | null>(null);
    const [showXferInvoice, setShowXferInvoice] = useState(false);
    const [bankConfig, setBankConfig] = useState<BankTransfer | null>(null);
    const [cancelModal, setCancelModal] = useState<Domain | null>(null);
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [eppSending, setEppSending] = useState<string | null>(null);

    useEffect(() => {
        get(ref(db, 'adminData/whmConfig/bankTransfer')).then(snap => {
            if (snap.exists()) { const d = snap.val(); if (d?.bankName) setBankConfig(d); }
        }).catch(() => {});
    }, []);

    useEffect(() => {
        if (regMode !== 'transfer' || !xferDomain || !xferDomain.includes('.')) { setXferPrice(0); return; }
        const tlds = ((content as any).domains?.tlds || content.home?.hero?.tlds || []) as Array<{ tld: string; price: number; transferPrice?: number }>;
        const suffix = xferDomain.split('.').slice(1).join('.');
        const matches = tlds
            .filter(t => suffix.endsWith((t.tld || '').replace(/^\./, '')))
            .sort((a, b) => (b.tld || '').length - (a.tld || '').length);
        const best = matches[0];
        if (!best) { setXferPrice(0); return; }
        const tp = best.transferPrice;
        const numTp = typeof tp === 'string' ? parseFloat(tp as string) : (tp as number);
        setXferPrice(numTp && numTp > 0 ? numTp : best.price || 0);
    }, [regMode, xferDomain, content]);

    const handleTransferOrder = async () => {
        if (!client || !xferDomain.trim()) return;
        setXferSubmitting(true);
        setXferError('');
        try {
            const [invoiceSnap, orderSnap] = await Promise.all([
                get(ref(db, 'adminData/invoices')),
                get(ref(db, 'adminData/orders')),
            ]);
            const invoiceCount = invoiceSnap.exists() ? Object.keys(invoiceSnap.val()).length : 0;
            const orderCount = orderSnap.exists() ? Object.keys(orderSnap.val()).length : 0;
            const invoiceNumber = `INV-${String(invoiceCount + 1).padStart(4, '0')}`;
            const orderNumber = `ORD-${String(orderCount + 1).padStart(4, '0')}`;
            const invoiceId = `inv_${Date.now()}`;
            const orderId = `order_${Date.now()}`;
            const domainId = `dom_${Date.now() + 1}`;
            const dueDate = new Date(); dueDate.setDate(dueDate.getDate() + 7);
            const fmt = (d: Date) => d.toISOString().split('T')[0];

            const _rate = currency.rate > 1 ? currency.rate : 278.50;
            const convertToLocal = (n: number) => Math.round(n * _rate * 100) / 100;
            const localPrice = convertToLocal(xferPrice);

            const invoiceObj: Invoice = {
                id: invoiceId, invoiceNumber,
                clientId: client.id, clientName: client.name,
                total: localPrice, status: 'unpaid',
                dueDate: fmt(dueDate), paidDate: '',
                notes: `Domain Transfer: ${xferDomain}`,
                items: [{ description: `Domain Transfer — ${xferDomain} (1 Year)`, amount: localPrice }],
                createdAt: Date.now(),
            };

            await set(ref(db, `adminData/invoices/${invoiceId}`), invoiceObj);

            await set(ref(db, `adminData/orders/${orderId}`), {
                id: orderId, orderNumber,
                planName: `Domain: ${xferDomain}`, planType: 'domain',
                price: localPrice, billingCycle: 'annually',
                domain: xferDomain, domainAction: 'transfer',
                eppCode: xferEppCode,
                clientId: client.id, firstName: client.name.split(' ')[0] || client.name,
                lastName: client.name.split(' ').slice(1).join(' ') || '',
                email: client.email, phone: client.phone || '',
                status: 'pending', invoiceId, domainId, createdAt: Date.now(),
            });

            await set(ref(db, `adminData/domains/${domainId}`), {
                id: domainId, domain: xferDomain,
                tld: xferDomain.includes('.') ? '.' + xferDomain.split('.').slice(1).join('.') : '',
                registrar: 'Pending Transfer',
                clientId: client.id, clientName: client.name,
                status: 'pending-transfer',
                registrationDate: '', expiryDate: '',
                autoRenew: false, locked: false, whoisPrivacy: false,
                ns1: '', ns2: '', ns3: '', ns4: '', nameservers: '',
                eppCode: xferEppCode, dnsRecords: {}, orderId,
                notes: `Transfer requested via order ${orderNumber}`,
                createdAt: Date.now() + 1,
            });

            setXferInvoice(invoiceObj);
            setXferSuccess({ orderNumber, invoiceNumber, total: localPrice, email: client.email });
            setXferConfirmOpen(false);

            const emailPayload = {
                name: client.name || client.email, email: client.email,
                orderNumber, planName: xferDomain, planType: 'domain',
                domain: xferDomain, total: localPrice, invoiceNumber,
                dueDate: fmt(dueDate),
                items: [{ description: `Domain Transfer — ${xferDomain} (1 Year)`, amount: localPrice }],
            };
            Promise.all([
                fetch('/api/email/order-confirmation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(emailPayload) }).then(r => r.json()).catch(() => ({ success: false })),
                fetch('/api/email/invoice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...emailPayload, paymentMethods: bankConfig ? [bankConfig.bankName] : [] }) }).then(r => r.json()).catch(() => ({ success: false })),
            ]).then(([orderRes, invoiceRes]) => {
                setXferSuccess(prev => prev ? { ...prev, emailSent: !!(orderRes?.success && invoiceRes?.success) } : prev);
            });
        } catch { setXferError('Something went wrong. Please try again.'); }
        finally { setXferSubmitting(false); }
    };

    const handleRegisterOrder = async () => {
        if (!client || !regSelected) return;
        setRegSubmitting(true);
        setRegError('');
        try {
            const [invoiceSnap, orderSnap] = await Promise.all([
                get(ref(db, 'adminData/invoices')),
                get(ref(db, 'adminData/orders')),
            ]);
            const invoiceCount = invoiceSnap.exists() ? Object.keys(invoiceSnap.val()).length : 0;
            const orderCount = orderSnap.exists() ? Object.keys(orderSnap.val()).length : 0;
            const invoiceNumber = `INV-${String(invoiceCount + 1).padStart(4, '0')}`;
            const orderNumber = `ORD-${String(orderCount + 1).padStart(4, '0')}`;
            const invoiceId = `inv_${Date.now()}`;
            const orderId = `order_${Date.now()}`;
            const domainId = `dom_${Date.now() + 1}`;
            const dueDate = new Date(); dueDate.setDate(dueDate.getDate() + 7);
            const fmt = (d: Date) => d.toISOString().split('T')[0];
            const expiryDate = new Date(); expiryDate.setFullYear(expiryDate.getFullYear() + 1);

            const _rate = currency.rate > 1 ? currency.rate : 278.50;
            const convertToLocal = (n: number) => Math.round(n * _rate * 100) / 100;
            const localPrice = convertToLocal(regSelected.price);

            const invoiceObj: Invoice = {
                id: invoiceId, invoiceNumber,
                clientId: client.id, clientName: client.name,
                total: localPrice, status: 'unpaid',
                dueDate: fmt(dueDate), paidDate: '',
                notes: `Domain Registration: ${regSelected.domain}`,
                items: [{ description: `Domain Registration — ${regSelected.domain} (1 Year)`, amount: localPrice }],
                createdAt: Date.now(),
            };

            await set(ref(db, `adminData/invoices/${invoiceId}`), invoiceObj);

            await set(ref(db, `adminData/orders/${orderId}`), {
                id: orderId, orderNumber,
                planName: `Domain: ${regSelected.domain}`, planType: 'domain',
                price: localPrice, billingCycle: 'annually',
                domain: regSelected.domain, domainAction: 'register',
                clientId: client.id, firstName: client.name.split(' ')[0] || client.name,
                lastName: client.name.split(' ').slice(1).join(' ') || '',
                email: client.email, phone: client.phone || '',
                status: 'pending', invoiceId, domainId, createdAt: Date.now(),
            });

            await set(ref(db, `adminData/domains/${domainId}`), {
                id: domainId, domain: regSelected.domain,
                tld: regSelected.tld, registrar: 'Eccohost',
                clientId: client.id, clientName: client.name,
                status: 'pending', registrationDate: fmt(new Date()),
                expiryDate: fmt(expiryDate), autoRenew: true,
                locked: false, whoisPrivacy: false,
                ns1: '', ns2: '', ns3: '', ns4: '', nameservers: '',
                eppCode: '', dnsRecords: {}, orderId,
                createdAt: Date.now() + 1,
            });

            setRegInvoice(invoiceObj);
            const emailAddr = client.email || '';
            setRegSuccess({ orderNumber, invoiceNumber, total: localPrice, email: emailAddr });
            setRegConfirmOpen(false);

            if (emailAddr) {
                const emailPayload = {
                    name: client.name || emailAddr,
                    email: emailAddr,
                    orderNumber,
                    planName: regSelected.domain,
                    planType: 'domain',
                    domain: regSelected.domain,
                    total: localPrice,
                    invoiceNumber,
                    dueDate: fmt(dueDate),
                    items: [{ description: `Domain Registration — ${regSelected.domain} (1 Year)`, amount: localPrice }],
                    clientPhone: client.phone || '',
                    clientCompany: client.company || '',
                    clientAddress: client.address || '',
                    clientCity: client.city || '',
                    clientCountry: client.country || '',
                };
                Promise.all([
                    fetch('/api/email/order-confirmation', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(emailPayload),
                    }).then(r => r.json()).catch(() => ({ success: false })),
                    fetch('/api/email/invoice', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ ...emailPayload, paymentMethods: bankConfig ? [bankConfig.bankName] : [] }),
                    }).then(r => r.json()).catch(() => ({ success: false })),
                ]).then(([orderRes, invoiceRes]) => {
                    setRegSuccess(prev => prev ? { ...prev, emailSent: !!(orderRes?.success && invoiceRes?.success) } : prev);
                });
            }
        } catch { setRegError('Something went wrong. Please try again.'); }
        finally { setRegSubmitting(false); }
    };

    const showToast = (msg: string, type: ToastState['type'] = 'success') => {
        setToast({ msg, type });
        setTimeout(() => setToast(null), 6000);
    };

    const getDays = (dateStr: string) => {
        if (!dateStr) return null;
        return Math.ceil((new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    };

    const setTab = (domainId: string, tab: DomainTab) =>
        setActiveTabs(p => ({ ...p, [domainId]: tab }));

    const getTab = (domainId: string): DomainTab =>
        activeTabs[domainId] || 'overview';

    const toggleExpand = (domainId: string) => {
        setExpandedId(prev => prev === domainId ? null : domainId);
    };

    const handleSaveNameservers = async (domain: Domain) => {
        setSaving('ns-' + domain.id);
        try {
            const ns1 = nsForm[`${domain.id}_ns1`] ?? domain.ns1 ?? '';
            const ns2 = nsForm[`${domain.id}_ns2`] ?? domain.ns2 ?? '';
            const ns3 = nsForm[`${domain.id}_ns3`] ?? domain.ns3 ?? '';
            const ns4 = nsForm[`${domain.id}_ns4`] ?? domain.ns4 ?? '';
            const nameservers = [ns1, ns2, ns3, ns4].filter(Boolean).join(', ');
            await update(ref(db, `adminData/domains/${domain.id}`), { ns1, ns2, ns3, ns4, nameservers });
            showToast('Nameserver update request submitted. Changes may take 24–48 hours to propagate worldwide.', 'success');
        } catch {
            showToast('Failed to update nameservers. Please try again.', 'error');
        } finally { setSaving(null); }
    };

    const openAddDns = (domainId: string) => {
        setDnsForm({ type: 'A', name: '@', value: '', ttl: 3600, priority: 10 });
        setDnsModal({ domainId });
    };
    const openEditDns = (domainId: string, record: DnsRecord) => {
        setDnsForm({ type: record.type, name: record.name, value: record.value, ttl: record.ttl, priority: record.priority ?? 10 });
        setDnsModal({ domainId, record });
    };

    const handleSaveDns = async () => {
        if (!dnsModal) return;
        if (!dnsForm.value.trim()) { showToast('Record value is required.', 'error'); return; }
        setSaving('dns');
        try {
            const isEdit = !!dnsModal.record;
            const recordId = isEdit ? dnsModal.record!.id : `dns_${Date.now()}`;
            const record: DnsRecord = {
                id: recordId, type: dnsForm.type, name: dnsForm.name || '@',
                value: dnsForm.value.trim(), ttl: dnsForm.ttl,
                priority: ['MX', 'SRV'].includes(dnsForm.type) ? dnsForm.priority : undefined,
                createdAt: isEdit ? (dnsModal.record!.createdAt) : Date.now(),
            };
            await set(ref(db, `adminData/domains/${dnsModal.domainId}/dnsRecords/${recordId}`), record);
            setDnsModal(null);
            showToast(
                isEdit
                    ? 'DNS record updated successfully. Changes will propagate across the internet within 24 hours.'
                    : 'DNS record added successfully. Changes will propagate within 24 hours.',
                'success'
            );
        } catch {
            showToast('Failed to save DNS record. Please try again.', 'error');
        } finally { setSaving(null); }
    };

    const handleDeleteDns = async () => {
        if (!dnsConfirmDelete) return;
        setSaving('dns-del');
        try {
            await remove(ref(db, `adminData/domains/${dnsConfirmDelete.domainId}/dnsRecords/${dnsConfirmDelete.record.id}`));
            setDnsConfirmDelete(null);
            showToast('DNS record deleted. Changes will propagate within 24 hours.', 'success');
        } catch {
            showToast('Failed to delete DNS record.', 'error');
        } finally { setSaving(null); }
    };

    const handleEppReveal = (domainId: string) =>
        setEppVisible(p => ({ ...p, [domainId]: !p[domainId] }));

    const handleEppEmail = async (domain: Domain, overrideCode?: string) => {
        if (!client?.email) { showToast('No email address on file. Please update your profile.', 'warn'); return; }
        const code = overrideCode || domain.eppCode;
        if (!code) { showToast('No EPP code found for this domain. Please generate one first.', 'warn'); return; }
        setEppSending(domain.id);
        try {
            const res = await fetch('/api/email/epp-code', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: client.name || client.email, email: client.email, domain: domain.domain, eppCode: code }),
            });
            const j = await res.json();
            if (j.success) {
                showToast(`EPP code for ${domain.domain} has been sent to ${client.email}. Please check your inbox.`, 'success');
            } else {
                showToast('Failed to send email. Please try again or contact support.', 'error');
            }
        } catch {
            showToast('Failed to send email. Please check your connection and try again.', 'error');
        } finally { setEppSending(null); }
    };

    const handleEppRegenerate = async (domain: Domain) => {
        if (!window.confirm('Regenerate your EPP code? Your old code will stop working immediately.')) return;
        setSaving('epp-' + domain.id);
        try {
            const newEppCode = Math.random().toString(36).substring(2, 10).toUpperCase() + '-' + Math.random().toString(36).substring(2, 6).toUpperCase();
            await update(ref(db, `adminData/domains/${domain.id}`), { eppCode: newEppCode });
            showToast('EPP code regenerated. The old code is no longer valid.', 'success');
        } catch {
            showToast('Failed to regenerate EPP code.', 'error');
        } finally { setSaving(null); }
    };

    const handleToggleSetting = async (domain: Domain, field: 'locked' | 'whoisPrivacy' | 'autoRenew') => {
        setSaving(field + '-' + domain.id);
        const newVal = !domain[field];
        try {
            await update(ref(db, `adminData/domains/${domain.id}`), { [field]: newVal });
            const messages: Record<string, [string, string]> = {
                locked: [
                    'Domain lock has been enabled. Your domain is now protected against unauthorized transfers.',
                    'Domain lock has been disabled. Your domain can now be transferred to another registrar.',
                ],
                whoisPrivacy: [
                    'WHOIS privacy protection has been enabled. Your contact information is now hidden from public WHOIS.',
                    'WHOIS privacy protection has been disabled. Your contact details are now visible in WHOIS.',
                ],
                autoRenew: [
                    'Auto-renewal has been enabled. Your domain will renew automatically before expiry.',
                    'Auto-renewal has been disabled. Please remember to renew your domain manually before it expires.',
                ],
            };
            showToast(messages[field][newVal ? 0 : 1], 'success');
        } catch {
            showToast('Failed to update setting. Please try again.', 'error');
        } finally { setSaving(null); }
    };

    const handleRenewRequest = () =>
        showToast('Your renewal request has been submitted. Our team will send you an invoice shortly. You can also visit the Billing section to pay now.', 'info');

    const copyToClipboard = (text: string, label = 'Copied') => {
        navigator.clipboard.writeText(text).then(() => showToast(`${label} copied to clipboard.`, 'success')).catch(() => showToast('Could not copy — please select and copy manually.', 'warn'));
    };

    if (loading) return (
        <div className="flex items-center justify-center h-48">
            <i className="fas fa-spinner fa-spin text-2xl text-primary"></i>
        </div>
    );

    const expiringSoon = domains.filter(d => { const days = getDays(d.expiryDate); return days !== null && days > 0 && days <= 30; });
    const filtered = statusFilter === 'all' ? domains : domains.filter(d => d.status === statusFilter);

    const filterTabs: { key: string; label: string }[] = [
        { key: 'all', label: 'All' },
        { key: 'active', label: 'Active' },
        { key: 'pending', label: 'Pending' },
        { key: 'pending-transfer', label: 'Awaiting Transfer' },
    ];

    const InputClass = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary bg-gray-50 focus:bg-white transition-colors font-mono';
    const LabelClass = 'block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5';

    const TAB_DEFS: { id: DomainTab; label: string; icon: string }[] = [
        { id: 'overview', label: 'Overview', icon: 'fa-info-circle' },
        { id: 'nameservers', label: 'Nameservers', icon: 'fa-server' },
        { id: 'dns', label: 'DNS Records', icon: 'fa-list' },
        { id: 'epp', label: 'EPP Code', icon: 'fa-key' },
        { id: 'settings', label: 'Settings', icon: 'fa-cog' },
    ];

    return (
        <div>
            {/* Toast */}
            {toast && (
                <div className={`fixed top-5 right-5 z-[9999] max-w-sm shadow-2xl rounded-2xl px-5 py-4 flex items-start gap-3 animate-fade-in border ${
                    toast.type === 'success' ? 'bg-green-50 border-green-200 text-green-800' :
                    toast.type === 'error' ? 'bg-red-50 border-red-200 text-red-800' :
                    toast.type === 'warn' ? 'bg-yellow-50 border-yellow-200 text-yellow-800' :
                    'bg-green-50 border-green-200 text-secondary'
                }`}>
                    <i className={`fas mt-0.5 flex-shrink-0 ${
                        toast.type === 'success' ? 'fa-check-circle text-green-500' :
                        toast.type === 'error' ? 'fa-exclamation-circle text-red-500' :
                        toast.type === 'warn' ? 'fa-exclamation-triangle text-yellow-500' :
                        'fa-info-circle text-primary'
                    }`}></i>
                    <p className="text-sm font-medium leading-snug">{toast.msg}</p>
                    <button onClick={() => setToast(null)} className="ml-auto text-gray-400 hover:text-gray-600 flex-shrink-0">
                        <i className="fas fa-times text-xs"></i>
                    </button>
                </div>
            )}

            <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
                <div>
                    <h1 className="text-2xl font-bold text-secondary">My Domains</h1>
                    <p className="text-gray-500 mt-1">Manage your registered domain names — nameservers, DNS, and more</p>
                </div>
                {client && (
                    <button
                        onClick={() => {
                            const opening = !regOpen;
                            setRegOpen(opening);
                            if (opening) {
                                setRegSelected(null); setRegError(''); setRegSuccess(null); setRegInvoice(null); setShowRegInvoice(false); setRegConfirmOpen(false);
                                setXferDomain(''); setXferEppCode(''); setXferPrice(0); setXferError(''); setXferSuccess(null); setXferInvoice(null); setShowXferInvoice(false); setXferConfirmOpen(false);
                            }
                        }}
                        className="flex items-center gap-2 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm">
                        <i className={`fas ${regOpen ? 'fa-times' : 'fa-plus'}`}></i>
                        {regOpen ? 'Cancel' : 'Add a Domain'}
                    </button>
                )}
            </div>

            {regOpen && client && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm mb-6 overflow-hidden">
                    {/* Mode tabs */}
                    <div className="flex border-b border-gray-200">
                        {(['register', 'transfer'] as const).map(mode => (
                            <button key={mode} onClick={() => { setRegMode(mode); setRegSelected(null); setRegError(''); setRegSuccess(null); setRegConfirmOpen(false); setXferError(''); setXferSuccess(null); setXferConfirmOpen(false); }}
                                className={`flex-1 flex items-center justify-center gap-2 px-6 py-4 text-sm font-bold transition-colors border-b-2 ${regMode === mode ? 'border-primary text-primary bg-primary/5' : 'border-transparent text-gray-500 hover:text-gray-700 bg-white'}`}>
                                <i className={`fas ${mode === 'register' ? 'fa-globe' : 'fa-exchange-alt'}`}></i>
                                {mode === 'register' ? 'Register New Domain' : 'Transfer Domain'}
                            </button>
                        ))}
                    </div>

                    <div className="p-6">
                        {/* ── Registration mode ── */}
                        {regMode === 'register' && (
                            regSuccess ? (
                                <div className="py-2 space-y-4">
                                    <div className="text-center">
                                        <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-3">
                                            <i className="fas fa-check-circle text-green-500 text-2xl"></i>
                                        </div>
                                        <h3 className="text-lg font-extrabold text-gray-800 mb-1">Order Confirmed!</h3>
                                        <p className="text-gray-500 text-sm">Your domain registration request is now being processed.</p>
                                        {regSuccess.email && (
                                            <p className="text-xs text-gray-400 mt-1">
                                                {regSuccess.emailSent === undefined ? <>Sending confirmation to <strong className="text-gray-600">{regSuccess.email}</strong>&hellip;</>
                                                    : regSuccess.emailSent ? <>Confirmation sent to <strong className="text-gray-600">{regSuccess.email}</strong></>
                                                        : <>Email to <strong className="text-gray-600">{regSuccess.email}</strong> failed — check spam or contact support.</>}
                                            </p>
                                        )}
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-4 text-left space-y-2 border border-gray-100">
                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Order Summary</p>
                                        {[{ label: 'Order', value: regSuccess.orderNumber }, { label: 'Invoice', value: regSuccess.invoiceNumber }, { label: 'Domain', value: regSelected?.domain || '' }, { label: 'Period', value: '1 Year' }, { label: 'Amount Due', value: fmtLocal(regSuccess.total) }].map(row => (
                                            <div key={row.label} className="flex justify-between text-sm border-b border-gray-100 pb-1.5 last:border-0 last:pb-0">
                                                <span className="text-gray-400">{row.label}</span>
                                                <span className="font-bold text-secondary">{row.value}</span>
                                            </div>
                                        ))}
                                    </div>
                                    {bankConfig && (
                                        <div className="rounded-xl border border-primary/20 overflow-hidden">
                                            <div className="bg-primary px-4 py-3"><p className="font-bold text-white text-sm flex items-center gap-2"><i className="fas fa-university"></i>Payment Instructions</p></div>
                                            <div className="bg-primary/5 px-4 py-3 border-b border-primary/10">
                                                <p className="text-xs text-gray-500">Transfer amount</p>
                                                <p className="text-xl font-extrabold text-gray-900">{fmtLocal(regSuccess.total)}</p>
                                                <p className="text-xs text-gray-400 mt-0.5">Use <strong className="text-gray-700">{regSuccess.orderNumber}</strong> as your payment reference</p>
                                            </div>
                                            <div className="bg-white px-4 py-3 space-y-2">
                                                {[{ label: 'Bank', value: bankConfig.bankName }, { label: 'Account Name', value: bankConfig.accountName }, { label: 'Account Number', value: bankConfig.accountNumber }, ...(bankConfig.iban ? [{ label: 'IBAN', value: bankConfig.iban }] : []), ...(bankConfig.swift ? [{ label: 'SWIFT / BIC', value: bankConfig.swift }] : [])].map(row => (
                                                    <div key={row.label} className="flex justify-between text-sm border-b border-gray-50 pb-1.5 last:border-0">
                                                        <span className="text-gray-400">{row.label}</span>
                                                        <span className="font-semibold text-gray-800">{row.value}</span>
                                                    </div>
                                                ))}
                                            </div>
                                            {bankConfig.instructions && <div className="px-4 py-2.5 bg-green-50 border-t border-green-100"><p className="text-xs text-secondary"><i className="fas fa-info-circle mr-1.5 text-primary"></i>{bankConfig.instructions}</p></div>}
                                        </div>
                                    )}
                                    <div className="flex flex-wrap gap-3 justify-center pt-1">
                                        {regInvoice && <button onClick={() => setShowRegInvoice(true)} className="flex items-center gap-2 bg-secondary hover:bg-secondary/90 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-all shadow-sm"><i className="fas fa-file-invoice"></i>View Invoice</button>}
                                        <button onClick={() => setRegOpen(false)} className="flex items-center gap-2 border border-gray-200 text-gray-600 hover:bg-gray-50 font-semibold px-5 py-2.5 rounded-xl text-sm transition-all">Done</button>
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <DomainChecker onSelect={(domain, tld, price) => { setRegSelected({ domain, tld, price }); setRegConfirmOpen(true); setRegError(''); }} />
                                    {regConfirmOpen && regSelected && (
                                        <div className="bg-gray-50 rounded-xl border border-gray-200 p-4 space-y-3 mt-2">
                                            <div className="flex items-center gap-2 mb-1"><i className="fas fa-shopping-cart text-primary text-sm"></i><p className="font-bold text-secondary">Confirm Registration Order</p></div>
                                            <div className="space-y-1.5 text-sm">
                                                <div className="flex justify-between"><span className="text-gray-500">Domain</span><span className="font-semibold text-secondary">{regSelected.domain}</span></div>
                                                <div className="flex justify-between"><span className="text-gray-500">Period</span><span className="font-semibold">1 Year</span></div>
                                                <div className="flex justify-between"><span className="text-gray-500">Price</span><span className="font-bold text-primary">${regSelected.price > 0 ? regSelected.price.toFixed(2) : 'To be confirmed'}</span></div>
                                            </div>
                                            <p className="text-xs text-gray-400"><i className="fas fa-info-circle mr-1"></i>An invoice will be created and your domain activated upon payment confirmation.</p>
                                            {regError && <p className="text-red-500 text-sm"><i className="fas fa-exclamation-circle mr-1"></i>{regError}</p>}
                                            <div className="flex gap-2 pt-1">
                                                <button onClick={() => setRegConfirmOpen(false)} className="px-4 py-2 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100 transition-colors">Cancel</button>
                                                <button onClick={handleRegisterOrder} disabled={regSubmitting} className="flex-1 bg-primary hover:bg-primaryDark disabled:opacity-60 text-white font-bold py-2 rounded-xl text-sm transition-all">
                                                    {regSubmitting ? <><i className="fas fa-spinner fa-spin mr-2"></i>Placing Order…</> : <><i className="fas fa-lock mr-2"></i>Confirm Order</>}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )
                        )}

                        {/* ── Transfer mode ── */}
                        {regMode === 'transfer' && (
                            xferSuccess ? (
                                <div className="py-2 space-y-4">
                                    <div className="text-center">
                                        <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-3">
                                            <i className="fas fa-check-circle text-primary text-2xl"></i>
                                        </div>
                                        <h3 className="text-lg font-extrabold text-gray-800 mb-1">Transfer Request Submitted!</h3>
                                        <p className="text-gray-500 text-sm">Your domain transfer request has been received and will be processed within 5–7 days.</p>
                                        {xferSuccess.email && (
                                            <p className="text-xs text-gray-400 mt-1">
                                                {xferSuccess.emailSent === undefined ? <>Sending confirmation to <strong className="text-gray-600">{xferSuccess.email}</strong>&hellip;</>
                                                    : xferSuccess.emailSent ? <>Confirmation sent to <strong className="text-gray-600">{xferSuccess.email}</strong></>
                                                        : <>Email to <strong className="text-gray-600">{xferSuccess.email}</strong> failed — check spam or contact support.</>}
                                            </p>
                                        )}
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-4 text-left space-y-2 border border-gray-100">
                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Transfer Summary</p>
                                        {[{ label: 'Order', value: xferSuccess.orderNumber }, { label: 'Invoice', value: xferSuccess.invoiceNumber }, { label: 'Domain', value: xferDomain }, { label: 'Period', value: '1 Year' }, { label: 'Amount Due', value: fmtLocal(xferSuccess.total) }].map(row => (
                                            <div key={row.label} className="flex justify-between text-sm border-b border-gray-100 pb-1.5 last:border-0 last:pb-0">
                                                <span className="text-gray-400">{row.label}</span>
                                                <span className="font-bold text-secondary">{row.value}</span>
                                            </div>
                                        ))}
                                    </div>
                                    {bankConfig && (
                                        <div className="rounded-xl border border-primary/20 overflow-hidden">
                                            <div className="bg-primary px-4 py-3"><p className="font-bold text-white text-sm flex items-center gap-2"><i className="fas fa-university"></i>Payment Instructions</p></div>
                                            <div className="bg-primary/5 px-4 py-3 border-b border-primary/10">
                                                <p className="text-xs text-gray-500">Transfer amount</p>
                                                <p className="text-xl font-extrabold text-gray-900">{fmtLocal(xferSuccess.total)}</p>
                                                <p className="text-xs text-gray-400 mt-0.5">Use <strong className="text-gray-700">{xferSuccess.orderNumber}</strong> as your payment reference</p>
                                            </div>
                                            <div className="bg-white px-4 py-3 space-y-2">
                                                {[{ label: 'Bank', value: bankConfig.bankName }, { label: 'Account Name', value: bankConfig.accountName }, { label: 'Account Number', value: bankConfig.accountNumber }, ...(bankConfig.iban ? [{ label: 'IBAN', value: bankConfig.iban }] : []), ...(bankConfig.swift ? [{ label: 'SWIFT / BIC', value: bankConfig.swift }] : [])].map(row => (
                                                    <div key={row.label} className="flex justify-between text-sm border-b border-gray-50 pb-1.5 last:border-0">
                                                        <span className="text-gray-400">{row.label}</span>
                                                        <span className="font-semibold text-gray-800">{row.value}</span>
                                                    </div>
                                                ))}
                                            </div>
                                            {bankConfig.instructions && <div className="px-4 py-2.5 bg-green-50 border-t border-green-100"><p className="text-xs text-secondary"><i className="fas fa-info-circle mr-1.5 text-primary"></i>{bankConfig.instructions}</p></div>}
                                        </div>
                                    )}
                                    <div className="flex flex-wrap gap-3 justify-center pt-1">
                                        {xferInvoice && <button onClick={() => setShowXferInvoice(true)} className="flex items-center gap-2 bg-secondary hover:bg-secondary/90 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-all shadow-sm"><i className="fas fa-file-invoice"></i>View Invoice</button>}
                                        <button onClick={() => setRegOpen(false)} className="flex items-center gap-2 border border-gray-200 text-gray-600 hover:bg-gray-50 font-semibold px-5 py-2.5 rounded-xl text-sm transition-all">Done</button>
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <p className="text-sm text-gray-500">Enter your domain name and the EPP / Authorization Code provided by your current registrar to begin the transfer.</p>
                                    <div className="space-y-3">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Domain Name</label>
                                            <input value={xferDomain} onChange={e => { setXferDomain(e.target.value.toLowerCase().trim()); setXferConfirmOpen(false); }}
                                                placeholder="e.g. yourdomain.com"
                                                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors" />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">EPP / Authorization Code</label>
                                            <input value={xferEppCode} onChange={e => setXferEppCode(e.target.value)}
                                                placeholder="Authorization code from your current registrar"
                                                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors" />
                                        </div>
                                    </div>
                                    {xferDomain.includes('.') && (
                                        <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
                                            <div>
                                                <p className="text-xs font-bold text-orange-700 uppercase tracking-wider">Transfer Price</p>
                                                {xferPrice > 0
                                                    ? <p className="font-bold text-orange-900 text-lg mt-0.5">{fmtLocal((() => { const _r = currency.rate > 1 ? currency.rate : 278.50; return Math.round(xferPrice * _r * 100) / 100; })())}</p>
                                                    : <p className="text-sm text-orange-700 mt-0.5">To be confirmed by our team</p>
                                                }
                                            </div>
                                            <button onClick={() => { setXferConfirmOpen(true); setXferError(''); }}
                                                disabled={!xferEppCode.trim()}
                                                className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-bold px-4 py-2 rounded-xl text-sm transition-colors whitespace-nowrap">
                                                Continue
                                            </button>
                                        </div>
                                    )}
                                    {xferConfirmOpen && (
                                        <div className="bg-gray-50 rounded-xl border border-gray-200 p-4 space-y-3 mt-2">
                                            <div className="flex items-center gap-2 mb-1"><i className="fas fa-exchange-alt text-orange-500 text-sm"></i><p className="font-bold text-secondary">Confirm Transfer Order</p></div>
                                            <div className="space-y-1.5 text-sm">
                                                <div className="flex justify-between"><span className="text-gray-500">Domain</span><span className="font-semibold text-secondary">{xferDomain}</span></div>
                                                <div className="flex justify-between"><span className="text-gray-500">Period</span><span className="font-semibold">1 Year</span></div>
                                                <div className="flex justify-between"><span className="text-gray-500">Price</span><span className="font-bold text-orange-600">{xferPrice > 0 ? fmtLocal((() => { const _r = currency.rate > 1 ? currency.rate : 278.50; return Math.round(xferPrice * _r * 100) / 100; })()) : 'To be confirmed'}</span></div>
                                            </div>
                                            <p className="text-xs text-gray-400"><i className="fas fa-info-circle mr-1"></i>Domain transfers take 5–7 days. You will be notified by email once the transfer completes.</p>
                                            {xferError && <p className="text-red-500 text-sm"><i className="fas fa-exclamation-circle mr-1"></i>{xferError}</p>}
                                            <div className="flex gap-2 pt-1">
                                                <button onClick={() => setXferConfirmOpen(false)} className="px-4 py-2 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100 transition-colors">Cancel</button>
                                                <button onClick={handleTransferOrder} disabled={xferSubmitting} className="flex-1 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold py-2 rounded-xl text-sm transition-all">
                                                    {xferSubmitting ? <><i className="fas fa-spinner fa-spin mr-2"></i>Submitting…</> : <><i className="fas fa-exchange-alt mr-2"></i>Confirm Transfer</>}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )
                        )}
                    </div>
                </div>
            )}

            {showRegInvoice && regInvoice && (
                <InvoiceModal invoice={regInvoice} onClose={() => setShowRegInvoice(false)} />
            )}

            {showXferInvoice && xferInvoice && (
                <InvoiceModal invoice={xferInvoice} onClose={() => setShowXferInvoice(false)} />
            )}

            {expiringSoon.length > 0 && (
                <div className="mb-5 bg-yellow-50 border border-yellow-200 rounded-2xl p-4 flex items-start gap-3">
                    <i className="fas fa-clock text-yellow-500 mt-0.5 flex-shrink-0"></i>
                    <div>
                        <p className="font-semibold text-yellow-800">{expiringSoon.length} domain{expiringSoon.length > 1 ? 's' : ''} expiring soon</p>
                        <p className="text-sm text-yellow-700 mt-0.5">Please renew before expiry to avoid losing your domain name.</p>
                    </div>
                    <button onClick={handleRenewRequest} className="ml-auto text-xs font-bold bg-yellow-200 text-yellow-800 px-3 py-1.5 rounded-lg hover:bg-yellow-300 transition-colors whitespace-nowrap flex-shrink-0">Renew Now</button>
                </div>
            )}

            {domains.length > 0 && (
                <div className="flex gap-2 flex-wrap mb-4">
                    {filterTabs.map(tab => {
                        const count = tab.key === 'all' ? domains.length : domains.filter(d => d.status === tab.key).length;
                        if (tab.key !== 'all' && count === 0) return null;
                        return (
                            <button key={tab.key} onClick={() => setStatusFilter(tab.key)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                                    statusFilter === tab.key
                                        ? 'bg-secondary text-white border-secondary'
                                        : 'bg-white text-gray-500 border-gray-200 hover:border-secondary hover:text-secondary'
                                }`}>
                                {tab.label}
                                <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] ${statusFilter === tab.key ? 'bg-white/20' : 'bg-gray-100'}`}>{count}</span>
                            </button>
                        );
                    })}
                </div>
            )}

            {filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-100 p-14 text-center">
                    <i className="fas fa-globe text-5xl text-gray-200 mb-4 block"></i>
                    {statusFilter === 'all' ? (
                        <>
                            <p className="font-semibold text-gray-500 text-lg">No domains yet</p>
                            <p className="text-sm text-gray-400 mt-1">Domains you register during checkout will appear here</p>
                            {client && !regOpen && (
                                <button onClick={() => setRegOpen(true)} className="mt-4 bg-primary hover:bg-primaryDark text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-all">
                                    <i className="fas fa-plus mr-2"></i>Register a Domain
                                </button>
                            )}
                        </>
                    ) : (
                        <>
                            <p className="font-semibold text-gray-500 text-lg">No {getStatusLabel(statusFilter).toLowerCase()} domains</p>
                            <button onClick={() => setStatusFilter('all')} className="mt-3 text-sm text-primary font-semibold hover:underline">View all domains</button>
                        </>
                    )}
                </div>
            ) : (
                <div className="space-y-3">
                    {filtered.map(domain => {
                        const days = getDays(domain.expiryDate);
                        const isExpanded = expandedId === domain.id;
                        const isDomainActive = domain.status === 'active';
                        const activeTab = getTab(domain.id);
                        const dnsRecords = domain.dnsRecords ? Object.values(domain.dnsRecords) : [];
                        const ns1Val = nsForm[`${domain.id}_ns1`] ?? domain.ns1 ?? '';
                        const ns2Val = nsForm[`${domain.id}_ns2`] ?? domain.ns2 ?? '';
                        const ns3Val = nsForm[`${domain.id}_ns3`] ?? domain.ns3 ?? '';
                        const ns4Val = nsForm[`${domain.id}_ns4`] ?? domain.ns4 ?? '';

                        return (
                            <div key={domain.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                                {/* Domain Header Row */}
                                <div className="flex items-center gap-4 p-5">
                                    <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-secondary to-blue-700 flex items-center justify-center flex-shrink-0">
                                        <i className="fas fa-globe text-white text-sm"></i>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="font-bold text-secondary text-base truncate">{domain.domain}</p>
                                        <div className="flex items-center gap-2 flex-wrap mt-0.5">
                                            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${STATUS_STYLES[domain.status] || 'bg-gray-100 text-gray-600'}`}>
                                                {getStatusLabel(domain.status)}
                                            </span>
                                            {domain.locked && <span className="text-xs font-semibold text-gray-500 flex items-center gap-1"><i className="fas fa-lock text-[10px]"></i>Locked</span>}
                                            {domain.autoRenew && <span className="text-xs text-green-600 font-semibold flex items-center gap-1"><i className="fas fa-sync-alt text-[10px]"></i>Auto-Renew</span>}
                                            {days !== null && days > 0 && days <= 30 && <span className="text-xs font-bold text-yellow-600">{days}d to expire</span>}
                                            {days !== null && days <= 0 && <span className="text-xs font-bold text-red-600">Expired</span>}
                                        </div>
                                    </div>
                                    <div className="text-right flex-shrink-0 hidden sm:block">
                                        <p className="text-xs text-gray-400">Expires</p>
                                        <p className="text-sm font-semibold text-gray-700">{domain.expiryDate || '—'}</p>
                                    </div>
                                    <button onClick={() => toggleExpand(domain.id)}
                                        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all flex-shrink-0 ${
                                            isExpanded
                                                ? 'bg-secondary text-white'
                                                : isDomainActive
                                                    ? 'bg-gray-100 text-gray-700 hover:bg-secondary hover:text-white'
                                                    : 'bg-gray-100 text-gray-400 cursor-pointer'
                                        }`}>
                                        <i className={`fas ${isExpanded ? 'fa-times' : isDomainActive ? 'fa-cog' : 'fa-lock'} text-xs`}></i>
                                        {isExpanded ? 'Close' : isDomainActive ? 'Manage' : 'View Info'}
                                    </button>
                                </div>

                                {/* Expanded Management Panel */}
                                {isExpanded && !isDomainActive && (() => {
                                    const statusMessages: Record<string, { icon: string; color: string; title: string; body: string }> = {
                                        pending:           { icon: 'fa-hourglass-half',    color: 'blue',   title: 'Domain Pending Activation',  body: 'Your domain is currently being set up. Management features will become available once the domain is fully activated by our team.' },
                                        'pending-transfer':{ icon: 'fa-exchange-alt',       color: 'orange', title: 'Domain Transfer In Progress', body: 'Your domain transfer request has been received and is being processed. This can take 5–7 days. You will be notified by email once the transfer is complete.' },
                                        expired:           { icon: 'fa-exclamation-circle', color: 'red',    title: 'Domain Expired',             body: 'This domain has expired. Please contact our support team to renew it and restore full management access.' },
                                        'expiring-soon':   { icon: 'fa-clock',              color: 'yellow', title: 'Domain Expiring Soon',        body: 'This domain status requires attention. Please contact support to renew and restore full management access.' },
                                        transferred:       { icon: 'fa-sign-out-alt',       color: 'purple', title: 'Domain Transferred Away',     body: 'This domain has been transferred to another registrar. Management through the client area is no longer available.' },
                                    };
                                    const msg = statusMessages[domain.status] || { icon: 'fa-lock', color: 'gray', title: 'Management Unavailable', body: 'Management features are not available for this domain. Please contact support for assistance.' };
                                    const colorMap: Record<string, string> = { blue: 'bg-blue-50 border-blue-200 text-blue-800', red: 'bg-red-50 border-red-200 text-red-800', yellow: 'bg-yellow-50 border-yellow-200 text-yellow-800', purple: 'bg-purple-50 border-purple-200 text-purple-800', orange: 'bg-orange-50 border-orange-200 text-orange-800', gray: 'bg-gray-50 border-gray-200 text-gray-700' };
                                    const iconColorMap: Record<string, string> = { blue: 'text-blue-400', red: 'text-red-400', yellow: 'text-yellow-400', purple: 'text-purple-400', orange: 'text-orange-400', gray: 'text-gray-400' };
                                    return (
                                        <div className="border-t border-gray-100 p-5">
                                            <div className={`rounded-2xl border p-5 flex items-start gap-4 ${colorMap[msg.color]}`}>
                                                <i className={`fas ${msg.icon} text-2xl mt-0.5 flex-shrink-0 ${iconColorMap[msg.color]}`}></i>
                                                <div className="flex-1">
                                                    <p className="font-bold text-base mb-1">{msg.title}</p>
                                                    <p className="text-sm leading-relaxed opacity-80">{msg.body}</p>
                                                </div>
                                            </div>
                                            <div className="mt-4 grid grid-cols-2 md:grid-cols-3 gap-3">
                                                {[
                                                    { label: 'Domain', value: domain.domain },
                                                    { label: 'Registrar', value: domain.registrar || 'Eccohost' },
                                                    { label: 'Status', value: getStatusLabel(domain.status) },
                                                    { label: 'Registered', value: domain.registrationDate || '—' },
                                                    { label: 'Expires', value: domain.expiryDate || '—' },
                                                    { label: 'Nameservers', value: domain.nameservers || '—' },
                                                ].map(row => (
                                                    <div key={row.label} className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">{row.label}</p>
                                                        <p className="text-sm font-semibold text-gray-700 break-words">{row.value}</p>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })()}

                                {isExpanded && isDomainActive && (
                                    <div className="border-t border-gray-100">
                                        {/* Tab Bar */}
                                        <div className="flex gap-0 border-b border-gray-100 overflow-x-auto">
                                            {TAB_DEFS.map(tab => (
                                                <button key={tab.id} onClick={() => setTab(domain.id, tab.id)}
                                                    className={`flex items-center gap-1.5 px-4 py-3 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${
                                                        activeTab === tab.id
                                                            ? 'border-primary text-primary bg-primary/5'
                                                            : 'border-transparent text-gray-500 hover:text-gray-700'
                                                    }`}>
                                                    <i className={`fas ${tab.icon} text-[10px]`}></i>
                                                    {tab.label}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="p-5">
                                            {/* Overview Tab */}
                                            {activeTab === 'overview' && (
                                                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                                                    {[
                                                        { label: 'Domain Name', value: domain.domain },
                                                        { label: 'Registrar', value: domain.registrar || 'Eccohost' },
                                                        { label: 'Status', value: getStatusLabel(domain.status) },
                                                        { label: 'Registration Date', value: domain.registrationDate || '—' },
                                                        { label: 'Expiry Date', value: domain.expiryDate || '—' },
                                                        { label: 'Auto-Renew', value: domain.autoRenew ? 'Enabled' : 'Disabled' },
                                                        { label: 'Domain Lock', value: domain.locked ? 'Locked' : 'Unlocked' },
                                                        { label: 'WHOIS Privacy', value: domain.whoisPrivacy ? 'Enabled' : 'Disabled' },
                                                        { label: 'Nameservers', value: domain.nameservers || 'Not configured' },
                                                    ].map(row => (
                                                        <div key={row.label} className="bg-gray-50 rounded-xl p-3">
                                                            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">{row.label}</p>
                                                            <p className="text-sm font-semibold text-gray-800 break-words">{row.value}</p>
                                                        </div>
                                                    ))}
                                                    <div className="col-span-2 md:col-span-3 pt-2">
                                                        <button onClick={handleRenewRequest} className="bg-primary text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-primaryDark transition-colors">
                                                            <i className="fas fa-redo mr-2"></i>Request Renewal
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Nameservers Tab */}
                                            {activeTab === 'nameservers' && (
                                                <div className="space-y-4 max-w-lg">
                                                    <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-sm text-secondary flex items-start gap-2">
                                                        <i className="fas fa-info-circle mt-0.5 text-primary flex-shrink-0"></i>
                                                        Changing nameservers will redirect your domain to a new DNS provider. Changes may take <strong className="mx-1">24–48 hours</strong> to propagate worldwide.
                                                    </div>
                                                    {(['ns1', 'ns2', 'ns3', 'ns4'] as const).map((ns, i) => {
                                                        const val = [ns1Val, ns2Val, ns3Val, ns4Val][i];
                                                        return (
                                                            <div key={ns}>
                                                                <label className={LabelClass}>Nameserver {i + 1} {i < 2 ? '*' : '(optional)'}</label>
                                                                <input type="text" value={val}
                                                                    onChange={e => setNsForm(p => ({ ...p, [`${domain.id}_${ns}`]: e.target.value }))}
                                                                    placeholder={`ns${i + 1}.example.com`}
                                                                    className={InputClass} />
                                                            </div>
                                                        );
                                                    })}
                                                    <button onClick={() => handleSaveNameservers(domain)} disabled={saving === 'ns-' + domain.id}
                                                        className="bg-primary text-white px-6 py-2.5 rounded-xl font-bold text-sm hover:bg-primaryDark transition-colors disabled:opacity-60">
                                                        {saving === 'ns-' + domain.id ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : <><i className="fas fa-save mr-2"></i>Update Nameservers</>}
                                                    </button>
                                                </div>
                                            )}

                                            {/* DNS Records Tab */}
                                            {activeTab === 'dns' && (
                                                <div className="space-y-4">
                                                    <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-700 flex items-start gap-2">
                                                        <i className="fas fa-info-circle mt-0.5 text-gray-400 flex-shrink-0"></i>
                                                        DNS changes propagate across the internet within <strong className="mx-1">1–24 hours</strong>. Manage your A, CNAME, MX, TXT records below.
                                                    </div>
                                                    <div className="flex items-center justify-between">
                                                        <p className="text-sm font-bold text-gray-600">{dnsRecords.length} record{dnsRecords.length !== 1 ? 's' : ''}</p>
                                                        <button onClick={() => openAddDns(domain.id)}
                                                            className="bg-primary text-white px-4 py-2 rounded-xl font-bold text-xs hover:bg-primaryDark transition-colors">
                                                            <i className="fas fa-plus mr-1.5"></i>Add Record
                                                        </button>
                                                    </div>
                                                    {dnsRecords.length === 0 ? (
                                                        <div className="text-center py-8 bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200">
                                                            <i className="fas fa-list text-3xl text-gray-300 mb-2 block"></i>
                                                            <p className="text-gray-500 text-sm font-medium">No DNS records yet</p>
                                                            <p className="text-gray-400 text-xs mt-1">Click "Add Record" to add your first DNS entry</p>
                                                        </div>
                                                    ) : (
                                                        <div className="overflow-x-auto rounded-xl border border-gray-200">
                                                            <table className="w-full text-sm">
                                                                <thead className="bg-gray-50 border-b border-gray-200">
                                                                    <tr>
                                                                        <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase tracking-wider">Type</th>
                                                                        <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase tracking-wider">Name</th>
                                                                        <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase tracking-wider">Value</th>
                                                                        <th className="text-left px-4 py-2.5 text-xs font-bold text-gray-500 uppercase tracking-wider hidden md:table-cell">TTL</th>
                                                                        <th className="px-4 py-2.5"></th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody className="divide-y divide-gray-100">
                                                                    {dnsRecords.map(record => (
                                                                        <tr key={record.id} className="hover:bg-gray-50 transition-colors">
                                                                            <td className="px-4 py-3">
                                                                                <span className="px-2 py-0.5 rounded-lg bg-secondary/10 text-secondary text-xs font-bold font-mono">{record.type}</span>
                                                                            </td>
                                                                            <td className="px-4 py-3 font-mono text-xs text-gray-700 max-w-[120px] truncate">{record.name}</td>
                                                                            <td className="px-4 py-3 font-mono text-xs text-gray-700 max-w-[180px] truncate">
                                                                                {record.value}
                                                                                {record.priority !== undefined && <span className="ml-1 text-gray-400">(pri:{record.priority})</span>}
                                                                            </td>
                                                                            <td className="px-4 py-3 text-xs text-gray-500 hidden md:table-cell">{record.ttl}s</td>
                                                                            <td className="px-4 py-3">
                                                                                <div className="flex items-center justify-end gap-1">
                                                                                    <button onClick={() => openEditDns(domain.id, record)} className="w-7 h-7 flex items-center justify-center text-primary hover:bg-green-50 rounded-lg transition-colors"><i className="fas fa-edit text-xs"></i></button>
                                                                                    <button onClick={() => setDnsConfirmDelete({ domainId: domain.id, record })} className="w-7 h-7 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors"><i className="fas fa-trash text-xs"></i></button>
                                                                                </div>
                                                                            </td>
                                                                        </tr>
                                                                    ))}
                                                                </tbody>
                                                            </table>
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            {/* EPP Code Tab */}
                                            {activeTab === 'epp' && (
                                                <div className="space-y-4 max-w-lg">
                                                    <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800 flex items-start gap-2">
                                                        <i className="fas fa-shield-alt mt-0.5 text-amber-500 flex-shrink-0"></i>
                                                        <div>
                                                            <p className="font-bold mb-0.5">EPP / Authorization Code</p>
                                                            <p>This code is required to transfer your domain to another registrar. Keep it confidential and only share it with your new registrar during the transfer process.</p>
                                                        </div>
                                                    </div>
                                                    <div className="bg-white border border-gray-200 rounded-xl p-4">
                                                        <p className={LabelClass}>Authorization Code</p>
                                                        <div className="flex items-center gap-2 mt-1">
                                                            <div className="flex-1 bg-gray-100 rounded-lg px-4 py-2.5 font-mono text-sm text-gray-800 tracking-widest border border-gray-200">
                                                                {eppVisible[domain.id] ? (domain.eppCode || 'Not generated yet') : '••••••••••••••••'}
                                                            </div>
                                                            <button onClick={() => handleEppReveal(domain.id)}
                                                                className="px-3 py-2.5 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-50 transition-colors whitespace-nowrap">
                                                                <i className={`fas ${eppVisible[domain.id] ? 'fa-eye-slash' : 'fa-eye'} mr-1`}></i>
                                                                {eppVisible[domain.id] ? 'Hide' : 'Reveal'}
                                                            </button>
                                                            {eppVisible[domain.id] && domain.eppCode && (
                                                                <button onClick={() => copyToClipboard(domain.eppCode!, 'EPP code')}
                                                                    className="px-3 py-2.5 bg-primary text-white rounded-lg text-xs font-bold hover:bg-primaryDark transition-colors">
                                                                    <i className="fas fa-copy mr-1"></i>Copy
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-col sm:flex-row gap-2">
                                                        <button onClick={() => handleEppEmail(domain)}
                                                            disabled={eppSending === domain.id || !domain.eppCode}
                                                            className="flex-1 border border-gray-200 text-gray-700 px-4 py-2.5 rounded-xl font-bold text-sm hover:bg-gray-50 transition-colors disabled:opacity-50">
                                                            {eppSending === domain.id
                                                                ? <><i className="fas fa-spinner fa-spin mr-2"></i>Sending…</>
                                                                : <><i className="fas fa-envelope mr-2"></i>Send to Email</>}
                                                        </button>
                                                        <button onClick={() => handleEppRegenerate(domain)} disabled={saving === 'epp-' + domain.id}
                                                            className="flex-1 border border-red-200 text-red-600 px-4 py-2.5 rounded-xl font-bold text-sm hover:bg-red-50 transition-colors disabled:opacity-60">
                                                            {saving === 'epp-' + domain.id ? <><i className="fas fa-spinner fa-spin mr-2"></i>Regenerating...</> : <><i className="fas fa-sync-alt mr-2"></i>Regenerate Code</>}
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Settings Tab */}
                                            {activeTab === 'settings' && (
                                                <div className="space-y-3 max-w-lg">
                                                    {[
                                                        {
                                                            field: 'locked' as const, value: domain.locked ?? false,
                                                            title: 'Domain Lock',
                                                            desc: 'Prevents unauthorized transfers to another registrar. Recommended to keep enabled.',
                                                            icon: 'fa-lock', iconColor: 'text-blue-500',
                                                        },
                                                        {
                                                            field: 'whoisPrivacy' as const, value: domain.whoisPrivacy ?? false,
                                                            title: 'WHOIS Privacy',
                                                            desc: 'Hides your personal contact information from public WHOIS databases.',
                                                            icon: 'fa-user-shield', iconColor: 'text-purple-500',
                                                        },
                                                        {
                                                            field: 'autoRenew' as const, value: domain.autoRenew ?? false,
                                                            title: 'Auto-Renewal',
                                                            desc: 'Automatically renews this domain before it expires to prevent loss.',
                                                            icon: 'fa-sync-alt', iconColor: 'text-green-500',
                                                        },
                                                    ].map(setting => (
                                                        <div key={setting.field} className="flex items-center justify-between bg-gray-50 rounded-2xl p-4 border border-gray-100">
                                                            <div className="flex items-start gap-3">
                                                                <div className={`w-9 h-9 rounded-xl bg-white border border-gray-200 flex items-center justify-center flex-shrink-0`}>
                                                                    <i className={`fas ${setting.icon} text-sm ${setting.iconColor}`}></i>
                                                                </div>
                                                                <div>
                                                                    <p className="font-bold text-gray-800 text-sm">{setting.title}</p>
                                                                    <p className="text-xs text-gray-500 mt-0.5">{setting.desc}</p>
                                                                </div>
                                                            </div>
                                                            <button
                                                                onClick={() => handleToggleSetting(domain, setting.field)}
                                                                disabled={saving === setting.field + '-' + domain.id}
                                                                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full transition-colors duration-200 disabled:opacity-60 ${setting.value ? 'bg-primary' : 'bg-gray-300'}`}>
                                                                {saving === setting.field + '-' + domain.id
                                                                    ? <i className="fas fa-spinner fa-spin text-white text-xs absolute inset-0 m-auto"></i>
                                                                    : <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 mt-0.5 ml-0.5 ${setting.value ? 'translate-x-5' : 'translate-x-0'}`} />}
                                                            </button>
                                                        </div>
                                                    ))}
                                                    <div className="pt-2 border-t border-gray-100">
                                                        <p className="text-xs text-gray-400 mb-3">Need to make changes not available here? Contact our support team for assistance.</p>
                                                        <button onClick={handleRenewRequest}
                                                            className="bg-primary text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-primaryDark transition-colors">
                                                            <i className="fas fa-redo mr-2"></i>Request Domain Renewal
                                                        </button>
                                                        {(domain.status === 'active' || domain.status === 'expiring-soon') && (
                                                            <button onClick={() => setCancelModal(domain)}
                                                                className="flex items-center gap-2 px-5 py-2.5 border border-red-200 text-red-500 hover:bg-red-50 rounded-xl font-bold text-sm transition-colors">
                                                                <i className="fas fa-times-circle"></i>Request Cancellation
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {/* DNS Add/Edit Modal */}
            {dnsModal && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setDnsModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                            <h3 className="font-bold text-gray-800">{dnsModal.record ? 'Edit DNS Record' : 'Add DNS Record'}</h3>
                            <button onClick={() => setDnsModal(null)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg"><i className="fas fa-times"></i></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className={LabelClass}>Record Type</label>
                                    <select value={dnsForm.type} onChange={e => setDnsForm(p => ({ ...p, type: e.target.value as DnsRecord['type'] }))}
                                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary bg-gray-50 cursor-pointer">
                                        {DNS_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className={LabelClass}>TTL (seconds)</label>
                                    <select value={dnsForm.ttl} onChange={e => setDnsForm(p => ({ ...p, ttl: Number(e.target.value) }))}
                                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary bg-gray-50 cursor-pointer">
                                        {TTL_OPTIONS.map(t => <option key={t} value={t}>{t >= 3600 ? `${t / 3600}h` : `${t / 60}m`} ({t}s)</option>)}
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className={LabelClass}>Host / Name</label>
                                <input type="text" value={dnsForm.name} onChange={e => setDnsForm(p => ({ ...p, name: e.target.value }))}
                                    placeholder="@ or subdomain" className={InputClass} />
                                <p className="text-xs text-gray-400 mt-1">Use @ for the root domain</p>
                            </div>
                            <div>
                                <label className={LabelClass}>Value / Content</label>
                                <input type="text" value={dnsForm.value} onChange={e => setDnsForm(p => ({ ...p, value: e.target.value }))}
                                    placeholder={dnsForm.type === 'A' ? '192.168.1.1' : dnsForm.type === 'CNAME' ? 'target.example.com' : dnsForm.type === 'MX' ? 'mail.example.com' : dnsForm.type === 'TXT' ? 'v=spf1 include:... ~all' : 'value'}
                                    className={InputClass} />
                            </div>
                            {['MX', 'SRV'].includes(dnsForm.type) && (
                                <div>
                                    <label className={LabelClass}>Priority</label>
                                    <input type="number" value={dnsForm.priority} onChange={e => setDnsForm(p => ({ ...p, priority: Number(e.target.value) }))}
                                        min={0} max={65535} className={InputClass} />
                                </div>
                            )}
                        </div>
                        <div className="flex gap-3 px-6 py-4 border-t border-gray-100">
                            <button onClick={() => setDnsModal(null)} className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors">Cancel</button>
                            <button onClick={handleSaveDns} disabled={saving === 'dns'} className="flex-1 bg-primary text-white py-2.5 rounded-xl text-sm font-bold hover:bg-primaryDark transition-colors disabled:opacity-60">
                                {saving === 'dns' ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : dnsModal.record ? 'Update Record' : 'Add Record'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {cancelModal && client && (
                <CancellationModal
                    domain={cancelModal}
                    clientId={client.id}
                    clientName={client.name || ''}
                    onClose={() => setCancelModal(null)}
                    onSubmitted={() => {
                        setCancelModal(null);
                        setToast({ msg: 'Cancellation request submitted. Our team will review it shortly.', type: 'success' });
                    }}
                />
            )}

            {/* DNS Delete Confirm */}
            {dnsConfirmDelete && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setDnsConfirmDelete(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center" onClick={e => e.stopPropagation()}>
                        <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                            <i className="fas fa-trash text-red-500 text-xl"></i>
                        </div>
                        <h3 className="font-bold text-gray-800 text-lg mb-1">Delete DNS Record?</h3>
                        <p className="text-gray-500 text-sm mb-1">
                            <span className="font-mono bg-gray-100 px-2 py-0.5 rounded text-xs">{dnsConfirmDelete.record.type}</span> {dnsConfirmDelete.record.name}
                        </p>
                        <p className="text-gray-400 text-xs mb-5">This action cannot be undone.</p>
                        <div className="flex gap-3">
                            <button onClick={() => setDnsConfirmDelete(null)} className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl font-bold hover:bg-gray-50 transition-colors text-sm">Cancel</button>
                            <button onClick={handleDeleteDns} disabled={saving === 'dns-del'} className="flex-1 bg-red-500 text-white py-2.5 rounded-xl font-bold hover:bg-red-600 transition-colors text-sm disabled:opacity-60">
                                {saving === 'dns-del' ? <i className="fas fa-spinner fa-spin"></i> : 'Delete'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ClientDomains;

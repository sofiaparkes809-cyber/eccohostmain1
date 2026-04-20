import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove } from 'firebase/database';
import { HostingService, Client, WhmConfig, Product } from '../../types';
import { adminHeaders } from '../../utils/adminApi';

const STATUS_STYLES: Record<HostingService['status'], string> = {
    active: 'bg-green-100 text-green-700',
    suspended: 'bg-yellow-100 text-yellow-700',
    cancelled: 'bg-red-100 text-red-700',
    pending: 'bg-blue-100 text-blue-700',
};

const BILLING_KEY_MAP: Record<HostingService['billingCycle'], keyof Product['pricing']> = {
    monthly: 'monthly',
    quarterly: 'quarterly',
    'semi-annually': 'semiAnnually',
    annually: 'annually',
};

const emptyService = (): Omit<HostingService, 'id' | 'createdAt'> => ({
    clientId: '', clientName: '', planName: '', domain: '', price: 0,
    billingCycle: 'monthly', status: 'active', startDate: '', expiryDate: '', notes: '',
    productId: '', whmPackage: '', isReseller: false,
});

const ServiceManager: React.FC = () => {
    const [services, setServices] = useState<HostingService[]>([]);
    const [clients, setClients] = useState<Client[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [whmConfig, setWhmConfig] = useState<WhmConfig | null>(null);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<'all' | HostingService['status']>('all');
    const [modalOpen, setModalOpen] = useState(false);
    const [editingService, setEditingService] = useState<HostingService | null>(null);
    const [form, setForm] = useState(emptyService());
    const [saving, setSaving] = useState(false);
    const [provisioningId, setProvisioningId] = useState<string | null>(null);
    const [provisionResult, setProvisionResult] = useState<{ service: HostingService; username: string; password: string; server: string } | null>(null);
    const [sendingAccountEmail, setSendingAccountEmail] = useState(false);
    const [accountEmailSent, setAccountEmailSent] = useState(false);
    const [transferModal, setTransferModal] = useState<HostingService | null>(null);
    const [transferEmail, setTransferEmail] = useState('');
    const [transferring, setTransferring] = useState(false);
    const [cancelModal, setCancelModal] = useState<HostingService | null>(null);
    const [cancelReason, setCancelReason] = useState('');
    const [cancelType, setCancelType] = useState<'immediate' | 'end-of-period'>('immediate');
    const [cancelling, setCancelling] = useState(false);
    const [adminUpgradeModal, setAdminUpgradeModal] = useState<HostingService | null>(null);
    const [adminUpgradeProdId, setAdminUpgradeProdId] = useState('');
    const [adminUpgradeCycle, setAdminUpgradeCycle] = useState<HostingService['billingCycle']>('monthly');
    const [adminUpgrading, setAdminUpgrading] = useState(false);
    const [changePwModal, setChangePwModal] = useState<HostingService | null>(null);
    const [newPw, setNewPw] = useState('');
    const [confirmPw, setConfirmPw] = useState('');
    const [changingPw, setChangingPw] = useState(false);
    const [changePwError, setChangePwError] = useState('');
    const [changePwSuccess, setChangePwSuccess] = useState(false);
    const [wpLoginLoading, setWpLoginLoading] = useState<Record<string, boolean>>({});
    const [sslLoading, setSslLoading] = useState<Record<string, boolean>>({});
    const [sslSuccess, setSslSuccess] = useState<Record<string, boolean>>({});
    const [sslError, setSslError] = useState<Record<string, string>>({});
    const [wpCredModal, setWpCredModal] = useState<HostingService | null>(null);
    const [wpCredUser, setWpCredUser] = useState('');
    const [wpCredPass, setWpCredPass] = useState('');
    const [savingWpCred, setSavingWpCred] = useState(false);
    const [wpCredError, setWpCredError] = useState('');
    const [wpCredSuccess, setWpCredSuccess] = useState(false);

    const [assignOpen, setAssignOpen] = useState(false);
    const [assignClientId, setAssignClientId] = useState('');
    const [assignUsername, setAssignUsername] = useState('');
    const [assignLooking, setAssignLooking] = useState(false);
    const [assignLookupError, setAssignLookupError] = useState('');
    const [assignAccount, setAssignAccount] = useState<{ user: string; domain: string; plan: string; diskused: string; disklimit: string } | null>(null);
    const [assignPlanName, setAssignPlanName] = useState('');
    const [assignDomain, setAssignDomain] = useState('');
    const [assignPrice, setAssignPrice] = useState('0');
    const [assignCycle, setAssignCycle] = useState<HostingService['billingCycle']>('monthly');
    const [assignStartDate, setAssignStartDate] = useState('');
    const [assignExpiryDate, setAssignExpiryDate] = useState('');
    const [assignNotes, setAssignNotes] = useState('');
    const [assignSaving, setAssignSaving] = useState(false);
    const [assignWhmAccounts, setAssignWhmAccounts] = useState<{ user: string; domain: string; plan: string }[]>([]);
    const [assignLoadingList, setAssignLoadingList] = useState(false);
    const [assignIsReseller, setAssignIsReseller] = useState(false);

    useEffect(() => {
        const unsub1 = onValue(ref(db, 'adminData/services'), snap => {
            const data: HostingService[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => b.createdAt - a.createdAt);
            setServices(data);
            setLoading(false);
        }, () => { setLoading(false); });
        const unsub2 = onValue(ref(db, 'adminData/clients'), snap => {
            setClients(snap.exists() ? Object.values(snap.val()) : []);
        }, () => {});
        const unsub3 = onValue(ref(db, 'adminData/whmConfig'), snap => {
            setWhmConfig(snap.exists() ? snap.val() : null);
        }, () => {});
        const unsub4 = onValue(ref(db, 'adminData/products'), snap => {
            const data: Product[] = snap.exists() ? Object.values(snap.val()) : [];
            setProducts(data.filter(p => p.status === 'active'));
        }, () => {});
        return () => { unsub1(); unsub2(); unsub3(); unsub4(); };
    }, []);

    const handleSendAccountEmail = async () => {
        if (!provisionResult) return;
        const client = clients.find(c => c.id === provisionResult.service.clientId);
        if (!client?.email) return alert('No client email found for this service.');
        setSendingAccountEmail(true);
        try {
            const res = await fetch('/api/email/account-info', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({
                    name: client.name,
                    email: client.email,
                    cpanelUsername: provisionResult.username,
                    cpanelPassword: provisionResult.password,
                    domain: provisionResult.service.domain,
                    serverHostname: provisionResult.server,
                    nameservers: 'ns1.eccohost.com, ns2.eccohost.com',
                }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Failed to send email.');
            setAccountEmailSent(true);
        } catch (err: any) {
            alert('Failed to send email: ' + err.message);
        } finally {
            setSendingAccountEmail(false);
        }
    };

    const handleProvision = async (service: HostingService) => {
        if (service.cpanelProvisioned) {
            if (!window.confirm(`This service already has a cPanel account (${service.cpanelUsername}). Re-provision and overwrite?`)) return;
        }
        if (!whmConfig?.host || !whmConfig?.token) {
            return alert('WHM is not configured. Go to WHM / cPanel tab and enter your server credentials first.');
        }
        const client = clients.find(c => c.id === service.clientId);
        const username = service.domain.split('.')[0].toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
        const password = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6).toUpperCase() + '!';
        setProvisioningId(service.id);
        try {
            const res = await fetch('/api/whm/provision', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({
                    domain: service.domain,
                    username,
                    password,
                    email: client?.email || '',
                    packageName: service.whmPackage || whmConfig.defaultPackage || '',
                }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Provisioning failed.');
            const updated: HostingService = {
                ...service,
                cpanelUsername: data.username,
                cpanelPassword: data.password,
                cpanelServer: whmConfig.host,
                cpanelProvisioned: true,
                status: 'active',
            };
            await set(ref(db, `adminData/services/${service.id}`), updated);
            setProvisionResult({ service: updated, username: data.username, password: data.password, server: whmConfig.host });
        } catch (err: any) {
            alert('Provisioning failed: ' + (err?.message || 'Unknown error'));
        } finally {
            setProvisioningId(null);
        }
    };

    const handleSuspendCpanel = async (service: HostingService) => {
        if (!service.cpanelUsername) return alert('No cPanel account linked to this service.');
        if (!whmConfig?.host || !whmConfig?.token) return alert('WHM is not configured.');
        if (!window.confirm(`Suspend cPanel account "${service.cpanelUsername}"?`)) return;
        try {
            const res = await fetch('/api/whm/suspend', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({ username: service.cpanelUsername }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error);
            await set(ref(db, `adminData/services/${service.id}`), { ...service, status: 'suspended' });
        } catch (err: any) {
            alert('Suspend failed: ' + err.message);
        }
    };

    const handleUnsuspendCpanel = async (service: HostingService) => {
        if (!service.cpanelUsername) return alert('No cPanel account linked to this service.');
        if (!whmConfig?.host || !whmConfig?.token) return alert('WHM is not configured.');
        try {
            const res = await fetch('/api/whm/unsuspend', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({ username: service.cpanelUsername }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error);
            await set(ref(db, `adminData/services/${service.id}`), { ...service, status: 'active' });
        } catch (err: any) {
            alert('Unsuspend failed: ' + err.message);
        }
    };

    const handleClientChange = (clientId: string) => {
        const client = clients.find(c => c.id === clientId);
        setForm(prev => ({ ...prev, clientId, clientName: client ? client.name : '' }));
    };

    const handleProductChange = (productId: string) => {
        if (!productId) {
            setForm(prev => ({ ...prev, productId: '', whmPackage: '' }));
            return;
        }
        const product = products.find(p => p.id === productId);
        if (!product) return;
        const billingKey = BILLING_KEY_MAP[form.billingCycle];
        const price = product.pricing[billingKey] || product.pricing.monthly || 0;
        setForm(prev => ({
            ...prev,
            productId,
            planName: product.name,
            whmPackage: product.whmPackage || '',
            price,
        }));
    };

    const handleBillingCycleChange = (cycle: HostingService['billingCycle']) => {
        const product = form.productId ? products.find(p => p.id === form.productId) : null;
        const price = product ? (product.pricing[BILLING_KEY_MAP[cycle]] || product.pricing.monthly || form.price) : form.price;
        setForm(prev => ({ ...prev, billingCycle: cycle, price }));
    };

    const handleTransfer = async () => {
        if (!transferModal) return;
        const target = clients.find(c => c.email.trim().toLowerCase() === transferEmail.trim().toLowerCase());
        if (!target) { alert(`No client found with email "${transferEmail.trim()}". Make sure the client is registered in the system.`); return; }
        if (!window.confirm(`Transfer service "${transferModal.domain}" from "${transferModal.clientName}" to "${target.name} (${target.email})"?\n\nThe service will appear in the new client's portal immediately.`)) return;
        setTransferring(true);
        try {
            await set(ref(db, `adminData/services/${transferModal.id}`), {
                ...transferModal,
                clientId: target.id,
                clientName: target.name,
                notes: [transferModal.notes, `[Transferred from ${transferModal.clientName} to ${target.name} on ${new Date().toLocaleDateString()}]`].filter(Boolean).join('\n'),
            });
            setTransferModal(null);
            setTransferEmail('');
        } catch (err: any) {
            alert('Transfer failed: ' + (err?.message || 'Unknown error'));
        } finally {
            setTransferring(false);
        }
    };

    const openAdd = () => { setEditingService(null); setForm(emptyService()); setModalOpen(true); };
    const openEdit = (s: HostingService) => {
        setEditingService(s);
        setForm({
            clientId: s.clientId, clientName: s.clientName, planName: s.planName,
            domain: s.domain, price: s.price, billingCycle: s.billingCycle,
            status: s.status, startDate: s.startDate, expiryDate: s.expiryDate,
            notes: s.notes || '', productId: s.productId || '', whmPackage: s.whmPackage || '',
            isReseller: s.isReseller || false,
        });
        setModalOpen(true);
    };

    const handleSave = async () => {
        if (!form.planName.trim() || !form.domain.trim()) return alert('Plan name and domain are required.');
        setSaving(true);
        try {
            const id = editingService ? editingService.id : `svc_${Date.now()}`;
            await set(ref(db, `adminData/services/${id}`), { ...form, id, createdAt: editingService ? editingService.createdAt : Date.now() });
            setModalOpen(false);
        } catch (err: any) {
            alert('Failed to save: ' + (err?.message || 'Permission denied. Check your Firebase rules.'));
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (!window.confirm('Delete this service?')) return;
        try {
            await remove(ref(db, `adminData/services/${id}`));
        } catch (err: any) {
            alert('Failed to delete: ' + (err?.message || 'Permission denied.'));
        }
    };

    const handleAdminCancel = async () => {
        if (!cancelModal) return;
        if (!cancelReason.trim()) { alert('Please provide a cancellation reason.'); return; }
        setCancelling(true);
        try {
            const now = Date.now();
            const reqId = `cancel_${now}`;
            await set(ref(db, `adminData/cancellationRequests/${reqId}`), {
                id: reqId,
                type: 'service',
                serviceId: cancelModal.id,
                clientId: cancelModal.clientId,
                clientName: cancelModal.clientName,
                itemName: cancelModal.planName,
                domain: cancelModal.domain,
                cpanelUsername: cancelModal.cpanelUsername || '',
                reason: cancelReason.trim(),
                cancelType,
                status: 'processed',
                requestedAt: now,
                processedAt: now,
                notes: '[Admin initiated cancellation]',
            });
            await set(ref(db, `adminData/services/${cancelModal.id}`), {
                ...cancelModal,
                status: 'cancelled',
                cancelledAt: now,
                cancellationReason: cancelReason.trim(),
            });
            setCancelModal(null);
            setCancelReason('');
            setCancelType('immediate');
        } catch (err: any) {
            alert('Failed to cancel service: ' + (err?.message || 'Unknown error'));
        } finally {
            setCancelling(false);
        }
    };

    const ADMIN_BILLING_LABELS: Record<string, string> = {
        monthly: 'Monthly', quarterly: 'Quarterly', 'semi-annually': 'Semi-Annually',
        annually: 'Annually (1 Yr)', biennially: 'Biennially (2 Yr)', triennially: 'Triennially (3 Yr)',
    };

    const getAdminUpgradePrice = (prod: Product, cycle: HostingService['billingCycle']): number => {
        const map: Record<string, number> = {
            monthly: prod.pricing.monthly, quarterly: prod.pricing.quarterly,
            'semi-annually': prod.pricing.semiAnnually, annually: prod.pricing.annually,
            biennially: +(prod.pricing.annually * 2).toFixed(2),
            triennially: +(prod.pricing.annually * 3).toFixed(2),
        };
        return map[cycle] ?? 0;
    };

    const handleAdminUpgrade = async () => {
        if (!adminUpgradeModal || !adminUpgradeProdId) return;
        const prod = products.find(p => p.id === adminUpgradeProdId);
        if (!prod) return;
        setAdminUpgrading(true);
        try {
            const price = getAdminUpgradePrice(prod, adminUpgradeCycle);
            const billingMonths: Record<string, number> = {
                monthly: 1, quarterly: 3, 'semi-annually': 6,
                annually: 12, biennially: 24, triennially: 36,
            };
            const months = billingMonths[adminUpgradeCycle] ?? 12;
            const newExpiry = new Date();
            newExpiry.setMonth(newExpiry.getMonth() + months);
            const whmPkg = prod.whmPackage || adminUpgradeModal.whmPackage || '';
            const resellerPattern = /reseller|^r\d/i;
            const newIsReseller = resellerPattern.test(prod.name) || resellerPattern.test(whmPkg);
            await set(ref(db, `adminData/services/${adminUpgradeModal.id}`), {
                ...adminUpgradeModal,
                planName: prod.name,
                billingCycle: adminUpgradeCycle,
                price,
                productId: adminUpgradeProdId,
                whmPackage: whmPkg,
                expiryDate: newExpiry.toISOString().split('T')[0],
                isReseller: newIsReseller,
                notes: [adminUpgradeModal.notes, `[Admin upgraded from ${adminUpgradeModal.planName} (${adminUpgradeModal.billingCycle}) to ${prod.name} (${adminUpgradeCycle}) on ${new Date().toLocaleDateString()}]`].filter(Boolean).join('\n'),
            });

            if (adminUpgradeModal.cpanelUsername && adminUpgradeModal.cpanelProvisioned && whmPkg) {
                try {
                    const res = await fetch('/api/whm/changepackage', {
                        method: 'POST',
                        headers: adminHeaders(),
                        body: JSON.stringify({ username: adminUpgradeModal.cpanelUsername, packageName: whmPkg }),
                    });
                    const data = await res.json();
                    if (!data.success) {
                        alert(`Service updated in database, but WHM package change failed: ${data.error}\n\nYou may need to manually change the cPanel package to "${whmPkg}".`);
                    } else {
                        alert(`Service upgraded successfully!\ncPanel package changed to "${whmPkg}".`);
                    }
                } catch {
                    alert(`Service updated in database. Could not reach WHM server to change package — please change cPanel package to "${whmPkg}" manually.`);
                }
            }

            setAdminUpgradeModal(null);
            setAdminUpgradeProdId('');
            setAdminUpgradeCycle('monthly');
        } catch (err: any) {
            alert('Failed to upgrade service: ' + (err?.message || 'Unknown error'));
        } finally {
            setAdminUpgrading(false);
        }
    };

    const handleChangePw = async () => {
        if (!changePwModal?.cpanelUsername) { setChangePwError('No cPanel account linked.'); return; }
        if (newPw.length < 8) { setChangePwError('Password must be at least 8 characters.'); return; }
        if (newPw !== confirmPw) { setChangePwError('Passwords do not match.'); return; }
        setChangingPw(true); setChangePwError('');
        try {
            const res = await fetch('/api/whm/changepassword', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({ username: changePwModal.cpanelUsername, newPassword: newPw }),
            });
            const data = await res.json();
            if (!data.success) { setChangePwError(data.error || 'Failed to change password.'); return; }
            setChangePwSuccess(true);
            setTimeout(() => { setChangePwModal(null); setChangePwSuccess(false); setNewPw(''); setConfirmPw(''); }, 2500);
        } catch { setChangePwError('Network error. Please try again.'); }
        finally { setChangingPw(false); }
    };

    const handleSaveWpCred = async () => {
        if (!wpCredModal) return;
        if (!wpCredUser.trim()) { setWpCredError('Username is required.'); return; }
        if (!wpCredPass.trim()) { setWpCredError('Password is required.'); return; }
        setSavingWpCred(true); setWpCredError(''); setWpCredSuccess(false);
        try {
            await set(ref(db, `adminData/services/${wpCredModal.id}/wpAdminUsername`), wpCredUser.trim());
            await set(ref(db, `adminData/services/${wpCredModal.id}/wpAdminPassword`), wpCredPass.trim());
            setWpCredSuccess(true);
            setTimeout(() => { setWpCredModal(null); setWpCredUser(''); setWpCredPass(''); setWpCredSuccess(false); }, 1200);
        } catch (e: any) { setWpCredError(e.message || 'Failed to save credentials.'); }
        finally { setSavingWpCred(false); }
    };

    const handleInstallSsl = async (s: HostingService) => {
        if (!s.cpanelUsername) { alert('No cPanel account linked to this service.'); return; }
        setSslLoading(prev => ({ ...prev, [s.id]: true }));
        setSslError(prev => ({ ...prev, [s.id]: '' }));
        setSslSuccess(prev => ({ ...prev, [s.id]: false }));
        try {
            const res = await fetch('/api/whm/install-ssl', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({ username: s.cpanelUsername, domain: s.domain }),
            });
            const data = await res.json();
            if (!data.success) { setSslError(prev => ({ ...prev, [s.id]: data.error || 'SSL installation failed.' })); return; }
            setSslSuccess(prev => ({ ...prev, [s.id]: true }));
            setTimeout(() => setSslSuccess(prev => ({ ...prev, [s.id]: false })), 8000);
        } catch { setSslError(prev => ({ ...prev, [s.id]: 'Network error. Please try again.' })); }
        finally { setSslLoading(prev => ({ ...prev, [s.id]: false })); }
    };

    const wpLoadingPage = (domain: string) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Logging in to WordPress…</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{min-height:100vh;display:flex;align-items:center;justify-content:center;
       background:linear-gradient(135deg,#1a1a2e 0%,#16213e 50%,#0f3460 100%);
       font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#fff}
  .card{text-align:center;padding:3rem 2.5rem;max-width:420px;width:90%}
  .wp-icon{width:80px;height:80px;margin:0 auto 2rem;background:#21759b;border-radius:50%;
           display:flex;align-items:center;justify-content:center;
           box-shadow:0 0 40px rgba(33,117,155,0.5)}
  .wp-icon svg{width:48px;height:48px;fill:#fff}
  .spinner{width:56px;height:56px;border:4px solid rgba(255,255,255,0.15);
           border-top-color:#21759b;border-radius:50%;animation:spin 0.9s linear infinite;margin:0 auto 2rem}
  @keyframes spin{to{transform:rotate(360deg)}}
  h1{font-size:1.5rem;font-weight:700;margin-bottom:0.75rem;letter-spacing:-0.01em}
  p{font-size:0.95rem;color:rgba(255,255,255,0.6);line-height:1.6}
  .domain{display:inline-block;margin-top:1rem;padding:0.35rem 0.9rem;
          background:rgba(255,255,255,0.08);border-radius:999px;
          font-size:0.8rem;color:rgba(255,255,255,0.5);letter-spacing:0.02em}
  .dots span{animation:blink 1.4s infinite;opacity:0}
  .dots span:nth-child(2){animation-delay:.2s}
  .dots span:nth-child(3){animation-delay:.4s}
  @keyframes blink{0%,80%,100%{opacity:0}40%{opacity:1}}
</style>
</head>
<body>
<div class="card">
  <div class="wp-icon">
    <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 2C6.486 2 2 6.486 2 12s4.486 10 10 10 10-4.486 10-10S17.514 2 12 2zm0 1.5c1.788 0 3.45.498 4.868 1.362L5.862 16.868A8.464 8.464 0 013.5 12c0-4.687 3.813-8.5 8.5-8.5zm0 17c-1.788 0-3.45-.498-4.868-1.362l11.006-12.006A8.464 8.464 0 0120.5 12c0 4.687-3.813 8.5-8.5 8.5z"/>
    </svg>
  </div>
  <div class="spinner"></div>
  <h1>Logging you in<span class="dots"><span>.</span><span>.</span><span>.</span></span></h1>
  <p>Securely connecting you to your WordPress dashboard. This usually takes 15–20 seconds.</p>
  <div class="domain">${domain}</div>
</div>
</body>
</html>`;

    const handleWpLogin = async (s: HostingService) => {
        if (!s.cpanelUsername) { alert('No cPanel account linked to this service.'); return; }
        setWpLoginLoading(prev => ({ ...prev, [s.id]: true }));
        const newTab = window.open('about:blank', '_blank');
        if (newTab) {
            newTab.document.open();
            newTab.document.write(wpLoadingPage(s.domain || s.cpanelUsername || ''));
            newTab.document.close();
        }
        try {
            const res = await fetch('/api/whm/wp-autologin', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({
                    username: s.cpanelUsername,
                    domain: s.domain,
                    serviceId: s.id,
                }),
            });
            const data = await res.json();
            if (data.success && data.url && newTab) {
                newTab.location.href = data.url;
            } else {
                newTab?.close();
                alert(data.error || 'Could not generate WordPress login URL.');
            }
        } catch { newTab?.close(); alert('Network error. Please try again.'); }
        finally { setWpLoginLoading(prev => ({ ...prev, [s.id]: false })); }
    };

    const openAssign = () => {
        const today = new Date().toISOString().split('T')[0];
        const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        setAssignClientId(clients[0]?.id || '');
        setAssignUsername('');
        setAssignAccount(null);
        setAssignLookupError('');
        setAssignPlanName('');
        setAssignDomain('');
        setAssignPrice('0');
        setAssignCycle('monthly');
        setAssignStartDate(today);
        setAssignExpiryDate(nextYear);
        setAssignNotes('');
        setAssignWhmAccounts([]);
        setAssignIsReseller(false);
        setAssignOpen(true);
        // Auto-load WHM account list when modal opens
        loadWhmAccountList();
    };

    const loadWhmAccountList = async () => {
        setAssignLoadingList(true);
        try {
            const res = await fetch('/api/whm/accounts', { headers: adminHeaders() });
            const data = await res.json();
            if (data.success && Array.isArray(data.accounts)) {
                setAssignWhmAccounts(data.accounts.map((a: any) => ({ user: a.user, domain: a.domain, plan: a.plan || '' })));
            }
        } catch { /* silently ignore — manual lookup still works */ }
        finally { setAssignLoadingList(false); }
    };

    const handleSelectWhmAccount = (user: string) => {
        const acct = assignWhmAccounts.find(a => a.user === user);
        if (!acct) return;
        setAssignUsername(acct.user);
        setAssignDomain(acct.domain);
        setAssignPlanName(acct.plan);
        setAssignAccount({ user: acct.user, domain: acct.domain, plan: acct.plan, diskused: '', disklimit: '' });
        setAssignLookupError('');
        // Auto-detect reseller based on plan name
        setAssignIsReseller(/reseller|^r\d/i.test(acct.plan));
    };

    const handleLookupAccount = async () => {
        if (!assignUsername.trim()) return setAssignLookupError('Enter a cPanel username first.');
        setAssignLooking(true);
        setAssignLookupError('');
        setAssignAccount(null);
        try {
            const res = await fetch(`/api/whm/account?username=${encodeURIComponent(assignUsername.trim())}`, { headers: adminHeaders() });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Account not found.');
            const acct = data.account;
            setAssignAccount(acct);
            setAssignDomain(acct.domain || '');
            setAssignPlanName(acct.plan || '');
            // Auto-detect reseller from plan name
            setAssignIsReseller(/reseller|^r\d/i.test(acct.plan || ''));
        } catch (err: any) {
            setAssignLookupError(err.message || 'Lookup failed.');
        } finally {
            setAssignLooking(false);
        }
    };

    const handleAssignSave = async () => {
        if (!assignClientId) return alert('Select a client.');
        if (!assignUsername.trim()) return alert('Enter a cPanel username.');
        if (!assignDomain.trim()) return alert('Domain is required.');
        if (!assignPlanName.trim()) return alert('Plan name is required.');
        if (!assignStartDate || !assignExpiryDate) return alert('Start and expiry dates are required.');
        setAssignSaving(true);
        try {
            const client = clients.find(c => c.id === assignClientId);
            const id = `svc_${Date.now()}`;
            const service: HostingService = {
                id,
                clientId: assignClientId,
                clientName: client?.name || '',
                planName: assignPlanName.trim(),
                domain: assignDomain.trim(),
                price: parseFloat(assignPrice) || 0,
                billingCycle: assignCycle,
                status: 'active',
                startDate: assignStartDate,
                expiryDate: assignExpiryDate,
                notes: assignNotes.trim(),
                createdAt: Date.now(),
                cpanelUsername: assignUsername.trim(),
                cpanelServer: whmConfig?.host || '',
                cpanelProvisioned: true,
                isReseller: assignIsReseller,
            };
            await set(ref(db, `adminData/services/${id}`), service);
            setAssignOpen(false);
        } catch (err: any) {
            alert('Failed to assign service: ' + (err?.message || 'Unknown error'));
        } finally {
            setAssignSaving(false);
        }
    };

    const filtered = services.filter(s => {
        const matchSearch = !search || s.domain.toLowerCase().includes(search.toLowerCase()) || s.clientName.toLowerCase().includes(search.toLowerCase()) || s.planName.toLowerCase().includes(search.toLowerCase());
        const matchStatus = filterStatus === 'all' || s.status === filterStatus;
        return matchSearch && matchStatus;
    });

    const isExpiringSoon = (date: string) => {
        const exp = new Date(date).getTime();
        const diff = exp - Date.now();
        return diff > 0 && diff < 30 * 24 * 60 * 60 * 1000;
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                    <input type="text" placeholder="Search by domain, client, plan..." value={search} onChange={e => setSearch(e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all" />
                </div>
                <select value={filterStatus} onChange={e => setFilterStatus(e.target.value as any)} className="px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="pending">Pending</option>
                    <option value="suspended">Suspended</option>
                    <option value="cancelled">Cancelled</option>
                </select>
                <button onClick={openAssign} className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all flex items-center gap-2 whitespace-nowrap">
                    <i className="fas fa-link"></i> Assign Service
                </button>
                <button onClick={openAdd} className="bg-primary hover:bg-primaryDark text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all flex items-center gap-2 whitespace-nowrap">
                    <i className="fas fa-plus"></i> Add Service
                </button>
            </div>

            {provisioningId && (
                <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 flex items-center gap-3 text-sm text-orange-800">
                    <i className="fas fa-spinner fa-spin text-orange-500"></i>
                    <span><strong>Creating cPanel account...</strong> This can take 30–60 seconds. Please do not close this tab or navigate away.</span>
                </div>
            )}

            {loading ? (
                <div className="flex items-center justify-center h-48"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                    <i className="fas fa-server text-4xl mb-3 block opacity-30"></i>
                    <p className="font-medium">{services.length === 0 ? 'No services yet. Add a hosting service.' : 'No services match your search.'}</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Domain / Plan</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Client</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Price</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Status</th>
                                    <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Expiry</th>
                                    <th className="px-5 py-3"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {filtered.map(s => (
                                    <tr key={s.id} className="hover:bg-gray-50/70 transition-colors">
                                        <td className="px-5 py-4">
                                            <div className="font-bold text-gray-800 flex items-center gap-2">
                                                {s.domain}
                                                {(s.isReseller || /reseller|^r\d/i.test(s.planName || s.whmPackage || '')) && (
                                                    <span className="text-xs font-bold text-purple-600 bg-purple-100 px-1.5 py-0.5 rounded-full">WHM</span>
                                                )}
                                            </div>
                                            <div className="text-gray-500 text-xs mt-0.5">{s.planName}</div>
                                        </td>
                                        <td className="px-5 py-4 text-gray-600 hidden md:table-cell">{s.clientName || '—'}</td>
                                        <td className="px-5 py-4 text-gray-800 font-bold hidden lg:table-cell">${s.price} <span className="text-gray-400 font-normal text-xs">/{s.billingCycle}</span></td>
                                        <td className="px-5 py-4">
                                            <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${STATUS_STYLES[s.status]}`}>{s.status}</span>
                                        </td>
                                        <td className="px-5 py-4 hidden lg:table-cell">
                                            <span className={`text-xs font-medium ${isExpiringSoon(s.expiryDate) ? 'text-orange-600 font-bold' : 'text-gray-500'}`}>
                                                {s.expiryDate ? new Date(s.expiryDate).toLocaleDateString() : '—'}
                                                {isExpiringSoon(s.expiryDate) && <span className="ml-1 text-orange-500">⚠</span>}
                                            </span>
                                        </td>
                                        <td className="px-5 py-4 text-right">
                                            <div className="flex gap-1 justify-end items-center">
                                                {s.cpanelProvisioned ? (
                                                    <>
                                                        <span className="text-xs font-mono text-green-600 bg-green-50 px-2 py-0.5 rounded-full mr-1 hidden xl:inline-flex items-center gap-1"><i className="fas fa-check-circle text-xs"></i>{s.cpanelUsername}</span>
                                                        {s.status === 'suspended' ? (
                                                            <button onClick={() => handleUnsuspendCpanel(s)} title="Unsuspend cPanel" className="h-8 px-2 flex items-center gap-1 text-green-600 hover:bg-green-50 rounded-lg transition-colors text-xs font-bold"><i className="fas fa-play"></i></button>
                                                        ) : (
                                                            <button onClick={() => handleSuspendCpanel(s)} title="Suspend cPanel" className="h-8 px-2 flex items-center gap-1 text-yellow-600 hover:bg-yellow-50 rounded-lg transition-colors text-xs font-bold"><i className="fas fa-pause"></i></button>
                                                        )}
                                                    </>
                                                ) : (
                                                    <button onClick={() => handleProvision(s)} disabled={provisioningId === s.id} title="Provision cPanel account"
                                                        className="h-8 px-2.5 flex items-center gap-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50 border border-orange-200 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-wait">
                                                        {provisioningId === s.id ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-rocket"></i>}
                                                        <span className="hidden sm:inline">{provisioningId === s.id ? 'Creating account...' : 'Provision'}</span>
                                                    </button>
                                                )}
                                                <button onClick={() => openEdit(s)} className="w-8 h-8 flex items-center justify-center text-blue-500 hover:bg-blue-50 rounded-lg transition-colors" title="Edit"><i className="fas fa-edit text-xs"></i></button>
                                                {s.status !== 'cancelled' && (
                                                    <button onClick={() => { setAdminUpgradeModal(s); setAdminUpgradeProdId(s.productId || ''); setAdminUpgradeCycle(s.billingCycle); }} className="w-8 h-8 flex items-center justify-center text-green-500 hover:bg-green-50 rounded-lg transition-colors" title="Upgrade plan"><i className="fas fa-arrow-up text-xs"></i></button>
                                                )}
                                                {s.cpanelProvisioned && s.status === 'active' && (
                                                    <button onClick={() => handleInstallSsl(s)} disabled={sslLoading[s.id]} className="w-8 h-8 flex items-center justify-center text-green-600 hover:bg-green-50 rounded-lg transition-colors disabled:opacity-50" title={sslSuccess[s.id] ? 'SSL Activated!' : sslError[s.id] || 'Install Free SSL'}>
                                                        {sslLoading[s.id] ? <i className="fas fa-spinner fa-spin text-xs"></i> : sslSuccess[s.id] ? <i className="fas fa-check text-xs text-green-600"></i> : <i className="fas fa-lock text-xs"></i>}
                                                    </button>
                                                )}
                                                {s.cpanelProvisioned && s.status === 'active' && (
                                                    <button onClick={() => handleWpLogin(s)} disabled={wpLoginLoading[s.id]} className="w-8 h-8 flex items-center justify-center text-blue-500 hover:bg-blue-50 rounded-lg transition-colors disabled:opacity-50" title="WordPress Admin Login"><i className={wpLoginLoading[s.id] ? 'fas fa-spinner fa-spin text-xs' : 'fab fa-wordpress text-sm'}></i></button>
                                                )}
                                                {s.cpanelProvisioned && (
                                                    <button onClick={() => { setWpCredModal(s); setWpCredUser(s.wpAdminUsername || ''); setWpCredPass(s.wpAdminPassword || ''); setWpCredError(''); setWpCredSuccess(false); }} className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${s.wpAdminUsername ? 'text-green-600 hover:bg-green-50' : 'text-gray-400 hover:bg-gray-50'}`} title={s.wpAdminUsername ? 'WP Credentials saved — click to update' : 'Set WordPress admin credentials'}><i className="fas fa-user-shield text-xs"></i></button>
                                                )}
                                                {s.cpanelProvisioned && (
                                                    <button onClick={() => { setChangePwModal(s); setNewPw(''); setConfirmPw(''); setChangePwError(''); setChangePwSuccess(false); }} className="w-8 h-8 flex items-center justify-center text-indigo-500 hover:bg-indigo-50 rounded-lg transition-colors" title="Change cPanel password"><i className="fas fa-key text-xs"></i></button>
                                                )}
                                                <button onClick={() => { setTransferModal(s); setTransferEmail(''); }} className="w-8 h-8 flex items-center justify-center text-purple-500 hover:bg-purple-50 rounded-lg transition-colors" title="Transfer to another client"><i className="fas fa-exchange-alt text-xs"></i></button>
                                                {s.status !== 'cancelled' && (
                                                    <button onClick={() => { setCancelModal(s); setCancelReason(''); setCancelType('immediate'); }} className="w-8 h-8 flex items-center justify-center text-orange-500 hover:bg-orange-50 rounded-lg transition-colors" title="Cancel service"><i className="fas fa-ban text-xs"></i></button>
                                                )}
                                                <button onClick={() => handleDelete(s.id)} className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors" title="Delete"><i className="fas fa-trash text-xs"></i></button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                        Showing {filtered.length} of {services.length} services
                    </div>
                </div>
            )}

            {transferModal && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !transferring && setTransferModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-5">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                    <i className="fas fa-exchange-alt text-purple-500"></i>
                                </div>
                                <div>
                                    <h2 className="text-lg font-bold text-gray-800">Transfer Service</h2>
                                    <p className="text-sm text-gray-500 truncate max-w-[220px]">{transferModal.domain} · {transferModal.planName}</p>
                                </div>
                            </div>
                            <button onClick={() => setTransferModal(null)} disabled={transferring} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg disabled:opacity-50">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <div className="space-y-4">
                            <div className="bg-gray-50 rounded-xl p-4 text-sm space-y-2">
                                <div className="flex justify-between">
                                    <span className="text-gray-500">Current owner</span>
                                    <span className="font-semibold text-gray-800">{transferModal.clientName}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-gray-500">Service</span>
                                    <span className="font-semibold text-gray-800">{transferModal.domain}</span>
                                </div>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Transfer to (new client's email)</label>
                                <input type="email" value={transferEmail} onChange={e => setTransferEmail(e.target.value)}
                                    placeholder="newclient@example.com"
                                    onKeyDown={e => e.key === 'Enter' && handleTransfer()}
                                    className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-400/20 focus:border-purple-400 bg-gray-50 focus:bg-white transition-all" />
                            </div>
                            <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-3">
                                <p className="text-xs text-yellow-800 flex items-start gap-2">
                                    <i className="fas fa-info-circle text-yellow-500 mt-0.5 flex-shrink-0"></i>
                                    The service will immediately appear in the new client's portal. A transfer note will be added to the service record.
                                </p>
                            </div>
                        </div>
                        <div className="flex gap-3 mt-6">
                            <button onClick={() => setTransferModal(null)} disabled={transferring}
                                className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                Cancel
                            </button>
                            <button onClick={handleTransfer} disabled={transferring || !transferEmail.trim()}
                                className="flex-1 bg-purple-600 hover:bg-purple-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                {transferring
                                    ? <><i className="fas fa-spinner fa-spin"></i>Transferring...</>
                                    : <><i className="fas fa-exchange-alt"></i>Transfer Service</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {adminUpgradeModal && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !adminUpgrading && setAdminUpgradeModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-5">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                    <i className="fas fa-arrow-up text-green-600"></i>
                                </div>
                                <div>
                                    <h2 className="text-lg font-bold text-gray-800">Upgrade Service</h2>
                                    <p className="text-sm text-gray-500 truncate max-w-[240px]">{adminUpgradeModal.clientName} — {adminUpgradeModal.domain}</p>
                                </div>
                            </div>
                            <button onClick={() => setAdminUpgradeModal(null)} disabled={adminUpgrading} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg disabled:opacity-50">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <div className="bg-gray-50 rounded-xl p-4 mb-5 text-sm">
                            <p className="text-xs font-bold text-gray-400 uppercase mb-2">Current Plan</p>
                            <p className="font-semibold text-gray-800">{adminUpgradeModal.planName} · <span className="text-gray-500 font-normal">{ADMIN_BILLING_LABELS[adminUpgradeModal.billingCycle] || adminUpgradeModal.billingCycle}</span></p>
                            <p className="text-gray-600 mt-0.5">${adminUpgradeModal.price.toFixed(2)}</p>
                        </div>
                        <div className="space-y-5">
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 block">Select New Plan</label>
                                {products.length === 0 ? (
                                    <p className="text-sm text-gray-400">No active products found.</p>
                                ) : (
                                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                                        {products.map(p => {
                                            const price = getAdminUpgradePrice(p, adminUpgradeCycle);
                                            const isSelected = adminUpgradeProdId === p.id;
                                            return (
                                                <button key={p.id} onClick={() => setAdminUpgradeProdId(p.id)}
                                                    className={`w-full p-3 rounded-xl border-2 text-left transition-all ${isSelected ? 'border-green-400 bg-green-50' : 'border-gray-200 hover:border-gray-300'}`}>
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-2">
                                                            <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${isSelected ? 'border-green-500 bg-green-500' : 'border-gray-300'}`}>
                                                                {isSelected && <i className="fas fa-check text-white text-[8px]"></i>}
                                                            </div>
                                                            <div>
                                                                <p className="text-sm font-semibold text-gray-800">{p.name}</p>
                                                                <p className="text-xs text-gray-400 capitalize">{p.type}</p>
                                                            </div>
                                                        </div>
                                                        <p className="text-sm font-bold text-gray-700">${price.toFixed(2)}</p>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 block">Billing Cycle</label>
                                <div className="grid grid-cols-2 gap-2">
                                    {(['monthly', 'quarterly', 'semi-annually', 'annually', 'biennially', 'triennially'] as HostingService['billingCycle'][]).map(c => (
                                        <button key={c} onClick={() => setAdminUpgradeCycle(c)}
                                            className={`px-3 py-2 rounded-xl border-2 text-sm font-semibold transition-all text-left ${adminUpgradeCycle === c ? 'border-green-400 bg-green-50 text-green-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                                            {ADMIN_BILLING_LABELS[c]}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            {adminUpgradeProdId && (() => {
                                const prod = products.find(p => p.id === adminUpgradeProdId);
                                if (!prod) return null;
                                const newPrice = getAdminUpgradePrice(prod, adminUpgradeCycle);
                                return (
                                    <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-sm">
                                        <p className="text-xs font-bold text-green-700 uppercase tracking-wide mb-2">Summary</p>
                                        <div className="flex justify-between"><span className="text-gray-600">New plan</span><span className="font-semibold">{prod.name}</span></div>
                                        <div className="flex justify-between mt-1"><span className="text-gray-600">Billing</span><span className="font-semibold">{ADMIN_BILLING_LABELS[adminUpgradeCycle]}</span></div>
                                        <div className="flex justify-between mt-2 pt-2 border-t border-green-200"><span className="font-bold text-green-700">New price</span><span className="font-bold text-green-700">${newPrice.toFixed(2)}</span></div>
                                    </div>
                                );
                            })()}
                        </div>
                        <div className="flex gap-3 mt-6">
                            <button onClick={() => setAdminUpgradeModal(null)} disabled={adminUpgrading}
                                className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                Cancel
                            </button>
                            <button onClick={handleAdminUpgrade} disabled={adminUpgrading || !adminUpgradeProdId}
                                className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                {adminUpgrading
                                    ? <><i className="fas fa-spinner fa-spin"></i>Upgrading...</>
                                    : <><i className="fas fa-arrow-up"></i>Apply Upgrade</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {cancelModal && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !cancelling && setCancelModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-5">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-red-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                    <i className="fas fa-ban text-red-500"></i>
                                </div>
                                <div>
                                    <h2 className="text-lg font-bold text-gray-800">Cancel Service</h2>
                                    <p className="text-sm text-gray-500 truncate max-w-[220px]">{cancelModal.domain} · {cancelModal.planName}</p>
                                </div>
                            </div>
                            <button onClick={() => setCancelModal(null)} disabled={cancelling} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg disabled:opacity-50">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <div className="space-y-4">
                            <div className="bg-gray-50 rounded-xl p-4 text-sm space-y-2">
                                {[
                                    { label: 'Client',  value: cancelModal.clientName },
                                    { label: 'Domain',  value: cancelModal.domain },
                                    { label: 'Plan',    value: cancelModal.planName },
                                    { label: 'Status',  value: cancelModal.status },
                                ].map(row => (
                                    <div key={row.label} className="flex justify-between">
                                        <span className="text-gray-500">{row.label}</span>
                                        <span className="font-semibold text-gray-800 capitalize">{row.value}</span>
                                    </div>
                                ))}
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 block">Cancellation Type</label>
                                <div className="grid grid-cols-2 gap-2">
                                    {(['immediate', 'end-of-period'] as const).map(t => (
                                        <button key={t} onClick={() => setCancelType(t)}
                                            className={`px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-all ${cancelType === t ? 'border-red-400 bg-red-50 text-red-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                                            {t === 'immediate' ? 'Immediate' : 'End of Period'}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Cancellation Reason <span className="text-red-400">*</span></label>
                                <textarea
                                    value={cancelReason}
                                    onChange={e => setCancelReason(e.target.value)}
                                    placeholder="Describe the reason for cancellation (e.g. non-payment, client request, fraud)..."
                                    rows={3}
                                    className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-red-400/20 focus:border-red-400 bg-gray-50 focus:bg-white transition-all resize-none"
                                />
                            </div>
                            <div className="bg-red-50 border border-red-200 rounded-xl p-3">
                                <p className="text-xs text-red-700 flex items-start gap-2">
                                    <i className="fas fa-exclamation-triangle text-red-500 mt-0.5 flex-shrink-0"></i>
                                    This will immediately set the service status to <strong>Cancelled</strong> and record the reason. The client will see this in their cancelled services tab.
                                </p>
                            </div>
                        </div>
                        <div className="flex gap-3 mt-6">
                            <button onClick={() => setCancelModal(null)} disabled={cancelling}
                                className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                Back
                            </button>
                            <button onClick={handleAdminCancel} disabled={cancelling || !cancelReason.trim()}
                                className="flex-1 bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                {cancelling
                                    ? <><i className="fas fa-spinner fa-spin"></i>Cancelling...</>
                                    : <><i className="fas fa-ban"></i>Cancel Service</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {provisionResult && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
                        <div className="p-6 border-b border-gray-100">
                            <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
                                    <i className="fas fa-check-circle text-green-500 text-xl"></i>
                                </div>
                                <div>
                                    <h3 className="font-bold text-gray-800 text-lg">Account Provisioned!</h3>
                                    <p className="text-sm text-gray-500">{provisionResult.service.domain} is ready</p>
                                </div>
                            </div>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="bg-gray-50 rounded-xl p-4 space-y-3 text-sm">
                                {[
                                    { label: 'Domain', value: provisionResult.service.domain },
                                    { label: 'Server', value: provisionResult.server },
                                    { label: 'Username', value: provisionResult.username, mono: true },
                                    { label: 'Password', value: provisionResult.password, mono: true, sensitive: true },
                                    { label: 'cPanel URL', value: `https://${provisionResult.server}:2083`, link: true },
                                ].map(row => (
                                    <div key={row.label} className="flex items-center justify-between gap-3">
                                        <span className="text-gray-500 font-medium flex-shrink-0">{row.label}</span>
                                        {row.link ? (
                                            <a href={row.value} target="_blank" rel="noreferrer" className="font-mono text-xs text-blue-600 hover:underline truncate">{row.value}</a>
                                        ) : (
                                            <span className={`${row.mono ? 'font-mono text-xs bg-white border border-gray-200 px-2 py-0.5 rounded' : 'font-semibold'} text-gray-800 truncate`}>{row.value}</span>
                                        )}
                                    </div>
                                ))}
                            </div>
                            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700 flex gap-2">
                                <i className="fas fa-exclamation-triangle mt-0.5 flex-shrink-0"></i>
                                <span>Save these credentials now. The password is stored in Firebase but visible only in the admin panel. Share the cPanel URL and credentials with your client securely.</span>
                            </div>
                        </div>
                        <div className="p-6 border-t border-gray-100 space-y-3">
                            {accountEmailSent ? (
                                <div className="bg-green-50 border border-green-200 rounded-xl p-3 flex items-center gap-2 text-sm text-green-700">
                                    <i className="fas fa-check-circle"></i>
                                    <span>Account info email sent to client!</span>
                                </div>
                            ) : (
                                <button onClick={handleSendAccountEmail} disabled={sendingAccountEmail}
                                    className="w-full bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-all disabled:opacity-60 flex items-center justify-center gap-2">
                                    {sendingAccountEmail ? <><i className="fas fa-spinner fa-spin"></i> Sending...</> : <><i className="fas fa-envelope"></i> Send Account Info to Client</>}
                                </button>
                            )}
                            <button onClick={() => { setProvisionResult(null); setAccountEmailSent(false); }} className="w-full bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-all">
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {modalOpen && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-gray-100">
                            <h3 className="font-bold text-gray-800 text-lg">{editingService ? 'Edit Service' : 'Add New Service'}</h3>
                            <button onClick={() => setModalOpen(false)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg"><i className="fas fa-times"></i></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                {products.length > 0 && (
                                    <div className="col-span-2">
                                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Product / Package</label>
                                        <select value={form.productId} onChange={e => handleProductChange(e.target.value)}
                                            className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer focus:border-primary focus:ring-2 focus:ring-primary/20">
                                            <option value="">— Select a product (optional) —</option>
                                            {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                                        </select>
                                        {form.productId && form.whmPackage && (
                                            <div className="mt-1.5 flex items-center gap-1.5 text-xs text-green-700 bg-green-50 rounded-lg px-3 py-1.5">
                                                <i className="fas fa-cube text-green-500 text-[10px]"></i>
                                                <span>WHM Package: <strong className="font-mono">{form.whmPackage}</strong> — will be used on provision</span>
                                            </div>
                                        )}
                                    </div>
                                )}
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Client</label>
                                    <select value={form.clientId} onChange={e => handleClientChange(e.target.value)} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option value="">— Select Client —</option>
                                        {clients.map(c => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}
                                    </select>
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Domain *</label>
                                    <input type="text" value={form.domain} onChange={e => setForm(prev => ({ ...prev, domain: e.target.value }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="example.com" />
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Plan Name *</label>
                                    <input type="text" value={form.planName} onChange={e => setForm(prev => ({ ...prev, planName: e.target.value }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" placeholder="Starter Shared Hosting" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Price ($)</label>
                                    <input type="number" value={form.price} onChange={e => setForm(prev => ({ ...prev, price: Number(e.target.value) }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" min={0} step={0.01} />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Billing Cycle</label>
                                    <select value={form.billingCycle} onChange={e => handleBillingCycleChange(e.target.value as HostingService['billingCycle'])} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option value="monthly">Monthly</option>
                                        <option value="quarterly">Quarterly</option>
                                        <option value="semi-annually">Semi-Annually</option>
                                        <option value="annually">Annually</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Start Date</label>
                                    <input type="date" value={form.startDate} onChange={e => setForm(prev => ({ ...prev, startDate: e.target.value }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Expiry Date</label>
                                    <input type="date" value={form.expiryDate} onChange={e => setForm(prev => ({ ...prev, expiryDate: e.target.value }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Status</label>
                                    <select value={form.status} onChange={e => setForm(prev => ({ ...prev, status: e.target.value as HostingService['status'] }))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none bg-gray-50 cursor-pointer">
                                        <option value="active">Active</option>
                                        <option value="pending">Pending</option>
                                        <option value="suspended">Suspended</option>
                                        <option value="cancelled">Cancelled</option>
                                    </select>
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 tracking-wider">Notes</label>
                                    <textarea value={form.notes} onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))} rows={2} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all resize-none"></textarea>
                                </div>
                                <div className="col-span-2">
                                    <label className={`flex items-center gap-3 px-4 py-3 rounded-xl border cursor-pointer transition-all ${form.isReseller ? 'bg-purple-50 border-purple-300' : 'bg-gray-50 border-gray-200 hover:border-gray-300'}`}>
                                        <input type="checkbox" checked={!!form.isReseller} onChange={e => setForm(prev => ({ ...prev, isReseller: e.target.checked }))} className="w-4 h-4 accent-purple-600" />
                                        <div>
                                            <p className="text-sm font-bold text-gray-700">Reseller Hosting Account</p>
                                            <p className="text-xs text-gray-500">Client sees "Login to WHM" — SSL, WordPress, and Webmail buttons are hidden</p>
                                        </div>
                                        {form.isReseller && <span className="ml-auto text-xs font-bold text-purple-600 bg-purple-100 px-2 py-0.5 rounded-full">WHM</span>}
                                    </label>
                                </div>
                            </div>
                        </div>
                        <div className="flex gap-3 p-6 border-t border-gray-100">
                            <button onClick={() => setModalOpen(false)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-50 transition-colors">Cancel</button>
                            <button onClick={handleSave} disabled={saving} className="flex-1 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-all disabled:opacity-60">
                                {saving ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : editingService ? 'Update Service' : 'Add Service'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {changePwModal && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !changingPw && setChangePwModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-3 mb-5">
                            <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                <i className="fas fa-key text-indigo-600"></i>
                            </div>
                            <div>
                                <h2 className="text-lg font-bold text-gray-800">Change cPanel Password</h2>
                                <p className="text-sm text-gray-500">{changePwModal.domain} — <span className="font-mono text-xs">{changePwModal.cpanelUsername}</span></p>
                            </div>
                            <button onClick={() => setChangePwModal(null)} disabled={changingPw} className="ml-auto w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>

                        {changePwSuccess ? (
                            <div className="flex flex-col items-center py-6 gap-3">
                                <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center">
                                    <i className="fas fa-check text-green-500 text-2xl"></i>
                                </div>
                                <p className="font-bold text-gray-800">Password Changed!</p>
                                <p className="text-sm text-gray-500 text-center">The cPanel password has been updated via WHM.</p>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-3 text-xs text-yellow-800 flex items-start gap-2">
                                    <i className="fas fa-exclamation-triangle text-yellow-500 mt-0.5 flex-shrink-0"></i>
                                    <p>This will immediately change the cPanel login password for <strong>{changePwModal.cpanelUsername}</strong> via WHM. Inform the client of their new password.</p>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">New Password</label>
                                    <input type="password" value={newPw} onChange={e => setNewPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleChangePw()}
                                        placeholder="Minimum 8 characters"
                                        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-400/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Confirm New Password</label>
                                    <input type="password" value={confirmPw} onChange={e => setConfirmPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleChangePw()}
                                        placeholder="Re-enter new password"
                                        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-400/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                {changePwError && (
                                    <p className="text-red-500 text-sm flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                                        <i className="fas fa-exclamation-circle flex-shrink-0"></i>{changePwError}
                                    </p>
                                )}
                                <div className="flex gap-3 pt-1">
                                    <button onClick={() => setChangePwModal(null)} disabled={changingPw}
                                        className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                        Cancel
                                    </button>
                                    <button onClick={handleChangePw} disabled={changingPw || !newPw || !confirmPw}
                                        className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                        {changingPw ? <><i className="fas fa-spinner fa-spin"></i>Changing…</> : <><i className="fas fa-key"></i>Change Password</>}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {wpCredModal && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => !savingWpCred && setWpCredModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-3 mb-5">
                            <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                <i className="fab fa-wordpress text-blue-600"></i>
                            </div>
                            <div>
                                <h2 className="text-lg font-bold text-gray-800">WordPress Admin Credentials</h2>
                                <p className="text-sm text-gray-500">{wpCredModal.domain}</p>
                            </div>
                            <button onClick={() => setWpCredModal(null)} disabled={savingWpCred} className="ml-auto w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>

                        {wpCredSuccess ? (
                            <div className="flex flex-col items-center py-6 gap-3">
                                <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center">
                                    <i className="fas fa-check text-green-500 text-2xl"></i>
                                </div>
                                <p className="font-bold text-gray-800">Credentials Saved!</p>
                                <p className="text-sm text-gray-500 text-center">WordPress auto-login will now work instantly.</p>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-800 flex items-start gap-2">
                                    <i className="fas fa-info-circle text-blue-500 mt-0.5 flex-shrink-0"></i>
                                    <p>Save the WordPress admin username and password for this site. This enables instant one-click login without server-side file access.</p>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">WordPress Admin Username</label>
                                    <input type="text" value={wpCredUser} onChange={e => setWpCredUser(e.target.value)}
                                        placeholder="e.g. admin"
                                        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-400/20 focus:border-blue-400 bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">WordPress Admin Password</label>
                                    <input type="password" value={wpCredPass} onChange={e => setWpCredPass(e.target.value)}
                                        placeholder="WordPress admin password"
                                        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-400/20 focus:border-blue-400 bg-gray-50 focus:bg-white transition-all" />
                                </div>
                                {wpCredError && (
                                    <p className="text-red-500 text-sm flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                                        <i className="fas fa-exclamation-circle flex-shrink-0"></i>{wpCredError}
                                    </p>
                                )}
                                <div className="flex gap-3 pt-1">
                                    <button onClick={() => setWpCredModal(null)} disabled={savingWpCred}
                                        className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                        Cancel
                                    </button>
                                    <button onClick={handleSaveWpCred} disabled={savingWpCred || !wpCredUser || !wpCredPass}
                                        className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                        {savingWpCred ? <><i className="fas fa-spinner fa-spin"></i>Saving…</> : <><i className="fas fa-save"></i>Save Credentials</>}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {assignOpen && (
                <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                            <div>
                                <h2 className="text-lg font-bold text-gray-800">Assign Existing cPanel Service</h2>
                                <p className="text-xs text-gray-500 mt-0.5">Link an existing WHM/cPanel account to a client</p>
                            </div>
                            <button onClick={() => setAssignOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-400 transition-colors">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <div className="px-6 py-5 space-y-5">
                            <div>
                                <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Client</label>
                                <select value={assignClientId} onChange={e => setAssignClientId(e.target.value)}
                                    className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all">
                                    {clients.length === 0 && <option value="">No clients found</option>}
                                    {clients.map(c => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">
                                    Select WHM Account
                                    {assignLoadingList && <span className="ml-2 text-indigo-400 font-normal normal-case"><i className="fas fa-spinner fa-spin mr-1"></i>Loading accounts…</span>}
                                </label>
                                {assignWhmAccounts.length > 0 ? (
                                    <select value={assignUsername} onChange={e => handleSelectWhmAccount(e.target.value)}
                                        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all font-mono">
                                        <option value="">— Pick a cPanel account —</option>
                                        {assignWhmAccounts.map(a => (
                                            <option key={a.user} value={a.user}>{a.user} ({a.domain})</option>
                                        ))}
                                    </select>
                                ) : !assignLoadingList ? (
                                    <div className="text-xs text-gray-400 bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 flex items-center gap-2">
                                        <i className="fas fa-exclamation-triangle text-yellow-400"></i>
                                        Could not load account list — enter a username manually below.
                                        <button onClick={loadWhmAccountList} className="ml-auto text-indigo-500 hover:text-indigo-700 font-bold underline">Retry</button>
                                    </div>
                                ) : null}
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Or Enter Username Manually</label>
                                <div className="flex gap-2">
                                    <input type="text" value={assignUsername} onChange={e => { setAssignUsername(e.target.value); setAssignAccount(null); setAssignLookupError(''); }}
                                        placeholder="e.g. johndoe" onKeyDown={e => e.key === 'Enter' && handleLookupAccount()}
                                        className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all font-mono" />
                                    <button onClick={handleLookupAccount} disabled={assignLooking || !assignUsername.trim()}
                                        className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center gap-2 whitespace-nowrap">
                                        {assignLooking ? <><i className="fas fa-spinner fa-spin"></i>Looking up…</> : <><i className="fas fa-search"></i>Lookup</>}
                                    </button>
                                </div>
                                {assignLookupError && (
                                    <p className="mt-2 text-red-500 text-xs flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                                        <i className="fas fa-exclamation-circle flex-shrink-0"></i>{assignLookupError}
                                    </p>
                                )}
                                {assignAccount && (
                                    <div className="mt-2 bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-xs space-y-1">
                                        <div className="flex items-center gap-2 text-green-700 font-bold mb-1">
                                            <i className="fas fa-check-circle"></i>Account selected
                                        </div>
                                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-gray-700">
                                            <span className="font-semibold text-gray-500">Username:</span><span className="font-mono">{assignAccount.user}</span>
                                            <span className="font-semibold text-gray-500">Domain:</span><span>{assignAccount.domain}</span>
                                            <span className="font-semibold text-gray-500">Package:</span><span>{assignAccount.plan || '—'}</span>
                                            {assignAccount.diskused && <><span className="font-semibold text-gray-500">Disk:</span><span>{assignAccount.diskused} / {assignAccount.disklimit}</span></>}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="border-t border-gray-100 pt-5 space-y-4">
                                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">Service Details</p>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Domain / Hostname</label>
                                        <input type="text" value={assignDomain} onChange={e => setAssignDomain(e.target.value)}
                                            placeholder="example.com"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Plan Name</label>
                                        <input type="text" value={assignPlanName} onChange={e => setAssignPlanName(e.target.value)}
                                            placeholder="e.g. Starter Hosting"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Price</label>
                                        <input type="number" min="0" step="0.01" value={assignPrice} onChange={e => setAssignPrice(e.target.value)}
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Billing Cycle</label>
                                        <select value={assignCycle} onChange={e => setAssignCycle(e.target.value as HostingService['billingCycle'])}
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all">
                                            <option value="monthly">Monthly</option>
                                            <option value="quarterly">Quarterly</option>
                                            <option value="semi-annually">Semi-Annually</option>
                                            <option value="annually">Annually</option>
                                            <option value="biennially">Biennially</option>
                                            <option value="triennially">Triennially</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Activation Date</label>
                                        <input type="date" value={assignStartDate} onChange={e => setAssignStartDate(e.target.value)}
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Expiry Date</label>
                                        <input type="date" value={assignExpiryDate} onChange={e => setAssignExpiryDate(e.target.value)}
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1.5">Notes (optional)</label>
                                    <textarea value={assignNotes} onChange={e => setAssignNotes(e.target.value)} rows={2} placeholder="Internal notes…"
                                        className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 bg-gray-50 focus:bg-white transition-all resize-none" />
                                </div>
                                <label className={`flex items-center gap-3 px-4 py-3 rounded-xl border cursor-pointer transition-all ${assignIsReseller ? 'bg-purple-50 border-purple-300' : 'bg-gray-50 border-gray-200 hover:border-gray-300'}`}>
                                    <input type="checkbox" checked={assignIsReseller} onChange={e => setAssignIsReseller(e.target.checked)} className="w-4 h-4 accent-purple-600" />
                                    <div>
                                        <p className="text-sm font-bold text-gray-700">Reseller Hosting Account</p>
                                        <p className="text-xs text-gray-500">Client will see a "Login to WHM" button instead of "Login to cPanel"</p>
                                    </div>
                                    {assignIsReseller && <span className="ml-auto text-xs font-bold text-purple-600 bg-purple-100 px-2 py-0.5 rounded-full">WHM</span>}
                                </label>
                            </div>
                        </div>
                        <div className="px-6 pb-5 flex gap-3">
                            <button onClick={() => setAssignOpen(false)} disabled={assignSaving}
                                className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                Cancel
                            </button>
                            <button onClick={handleAssignSave} disabled={assignSaving || !assignClientId || !assignUsername.trim() || !assignDomain.trim() || !assignPlanName.trim()}
                                className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                {assignSaving ? <><i className="fas fa-spinner fa-spin"></i>Assigning…</> : <><i className="fas fa-link"></i>Assign Service</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ServiceManager;

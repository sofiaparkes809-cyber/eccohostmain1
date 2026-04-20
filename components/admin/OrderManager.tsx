import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove, get, query, orderByChild, limitToLast } from 'firebase/database';
import { Order, Invoice, WhmConfig, Client } from '../../types';
import { adminHeaders } from '../../utils/adminApi';

const STATUS_STYLES: Record<Order['status'], string> = {
    pending: 'bg-yellow-100 text-yellow-700',
    approved: 'bg-blue-100 text-blue-700',
    provisioned: 'bg-green-100 text-green-700',
    cancelled: 'bg-red-100 text-red-700',
};

const STATUS_ICONS: Record<Order['status'], string> = {
    pending: 'fa-clock',
    approved: 'fa-check',
    provisioned: 'fa-server',
    cancelled: 'fa-times',
};

const DOMAIN_ACTION_LABELS: Record<Order['domainAction'], string> = {
    register: 'Register',
    transfer: 'Transfer',
    'use-existing': 'Existing',
};

const OrderManager: React.FC = () => {
    const [orders, setOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);
    const [whmConfig, setWhmConfig] = useState<WhmConfig | null>(null);
    const [products, setProducts] = useState<any[]>([]);
    const [clients, setClients] = useState<Client[]>([]);
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<'all' | Order['status']>('all');
    const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
    const [processingId, setProcessingId] = useState<string | null>(null);
    const [provisioningId, setProvisioningId] = useState<string | null>(null);

    const [servers, setServers] = useState<any[]>([]);

    const [actionModal, setActionModal] = useState<{ order: Order; mode: 'approve' | 'provision' } | null>(null);
    const [actionServerId, setActionServerId] = useState('');
    const [actionDoProvision, setActionDoProvision] = useState(true);
    const [actionSaving, setActionSaving] = useState(false);
    const [allOrders, setAllOrders] = useState<Order[]>([]);
    const [searchFetching, setSearchFetching] = useState(false);

    const [createOpen, setCreateOpen] = useState(false);
    const [createSaving, setCreateSaving] = useState(false);
    const [createClientId, setCreateClientId] = useState('');
    const [createFirstName, setCreateFirstName] = useState('');
    const [createLastName, setCreateLastName] = useState('');
    const [createEmail, setCreateEmail] = useState('');
    const [createPhone, setCreatePhone] = useState('');
    const [createCompany, setCreateCompany] = useState('');
    const [createAddress, setCreateAddress] = useState('');
    const [createCity, setCreateCity] = useState('');
    const [createCountry, setCreateCountry] = useState('');
    const [createPostal, setCreatePostal] = useState('');
    const [createPlanName, setCreatePlanName] = useState('');
    const [createPlanType, setCreatePlanType] = useState('shared');
    const [createProductId, setCreateProductId] = useState('');
    const [createDomain, setCreateDomain] = useState('');
    const [createDomainAction, setCreateDomainAction] = useState<Order['domainAction']>('use-existing');
    const [createPrice, setCreatePrice] = useState('0');
    const [createCycle, setCreateCycle] = useState<Order['billingCycle']>('monthly');
    const [createStatus, setCreateStatus] = useState<Order['status']>('pending');
    const [createNotes, setCreateNotes] = useState('');
    const [createAdminNotes, setCreateAdminNotes] = useState('');

    useEffect(() => {
        if (!search.trim()) { setAllOrders([]); return; }
        const t = setTimeout(async () => {
            setSearchFetching(true);
            try {
                const snap = await get(ref(db, 'adminData/orders'));
                if (snap.exists()) {
                    const data: Order[] = Object.values(snap.val());
                    data.sort((a, b) => b.createdAt - a.createdAt);
                    setAllOrders(data);
                }
            } catch {} finally { setSearchFetching(false); }
        }, 400);
        return () => clearTimeout(t);
    }, [search]);

    useEffect(() => {
        const unsub1 = onValue(query(ref(db, 'adminData/orders'), orderByChild('createdAt'), limitToLast(200)), snap => {
            const data: Order[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => b.createdAt - a.createdAt);
            setOrders(data);
            setLoading(false);
        }, () => setLoading(false));
        const unsub2 = onValue(ref(db, 'adminData/whmConfig'), snap => {
            setWhmConfig(snap.exists() ? snap.val() : null);
        }, () => {});
        const unsub3 = onValue(ref(db, 'adminData/products'), snap => {
            setProducts(snap.exists() ? Object.values(snap.val()) : []);
        }, () => {});
        const unsub4 = onValue(query(ref(db, 'adminData/clients'), orderByChild('createdAt'), limitToLast(500)), snap => {
            const data: Client[] = snap.exists() ? Object.values(snap.val()) : [];
            data.sort((a, b) => a.name.localeCompare(b.name));
            setClients(data);
        }, () => {});
        fetch('/api/servers', { headers: adminHeaders() })
            .then(r => r.json())
            .then(d => { if (d.success) setServers(d.servers || []); })
            .catch(() => {});
        return () => { unsub1(); unsub2(); unsub3(); unsub4(); };
    }, []);

    const openCreateOrder = () => {
        setCreateClientId(clients[0]?.id || '');
        setCreateFirstName('');
        setCreateLastName('');
        setCreateEmail('');
        setCreatePhone('');
        setCreateCompany('');
        setCreateAddress('');
        setCreateCity('');
        setCreateCountry('');
        setCreatePostal('');
        setCreatePlanName('');
        setCreatePlanType('shared');
        setCreateProductId('');
        setCreateDomain('');
        setCreateDomainAction('use-existing');
        setCreatePrice('0');
        setCreateCycle('monthly');
        setCreateStatus('pending');
        setCreateNotes('');
        setCreateAdminNotes('');
        setCreateOpen(true);
    };

    const handleClientSelect = (clientId: string) => {
        setCreateClientId(clientId);
        const c = clients.find(cl => cl.id === clientId);
        if (!c) return;
        const [first, ...rest] = c.name.split(' ');
        setCreateFirstName(first || '');
        setCreateLastName(rest.join(' ') || '');
        setCreateEmail(c.email || '');
        setCreatePhone(c.phone || '');
        setCreateCompany(c.company || '');
        setCreateAddress(c.address || '');
        setCreateCity(c.city || '');
        setCreateCountry(c.country || '');
        setCreatePostal(c.postalCode || '');
    };

    const handleProductSelect = (productId: string) => {
        setCreateProductId(productId);
        const p = products.find(pr => pr.id === productId);
        if (!p) return;
        setCreatePlanName(p.name || '');
        setCreatePlanType(p.type || 'shared');
        if (p.prices?.monthly !== undefined) setCreatePrice(String(p.prices.monthly));
    };

    const handleCreateOrder = async () => {
        if (!createFirstName.trim() || !createLastName.trim()) return alert('First and last name are required.');
        if (!createEmail.trim()) return alert('Email is required.');
        if (!createDomain.trim()) return alert('Domain is required.');
        if (!createPlanName.trim()) return alert('Plan name is required.');
        setCreateSaving(true);
        try {
            const now = Date.now();
            const invoiceSnap = await get(ref(db, 'adminData/invoices'));
            const invoiceCount = invoiceSnap.exists() ? Object.keys(invoiceSnap.val()).length : 0;
            const invoiceNumber = `INV-${String(invoiceCount + 1).padStart(4, '0')}`;

            const orderId    = `ord_${now}`;
            const invoiceId  = `inv_${now + 1}`;
            const serviceId  = `svc_${now + 2}`;
            const pad = (n: number) => String(n).padStart(4, '0');
            const orderNumber = `ORD-${pad(orders.length + 1)}-${now.toString(36).slice(-4).toUpperCase()}`;

            const clientName = `${createFirstName.trim()} ${createLastName.trim()}`.trim();
            const price = parseFloat(createPrice) || 0;
            const billingMonths: Record<string, number> = {
                monthly: 1, quarterly: 3, 'semi-annually': 6,
                annually: 12, biennially: 24, triennially: 36,
            };
            const billingLabels: Record<string, string> = {
                monthly: 'Monthly', quarterly: 'Quarterly', 'semi-annually': 'Semi-Annually',
                annually: 'Annually', biennially: 'Biennially', triennially: 'Triennially',
            };
            const fmt = (d: Date) => d.toISOString().split('T')[0];
            const dueDate = new Date(); dueDate.setDate(dueDate.getDate() + 7);
            const svcStart = new Date();
            const svcExpiry = new Date(svcStart);
            svcExpiry.setMonth(svcExpiry.getMonth() + (billingMonths[createCycle] ?? 1));

            const invoiceItems = [{ description: `${createPlanName.trim()} — ${billingLabels[createCycle] || createCycle}`, amount: price }];
            const invoiceObj: Invoice = {
                id: invoiceId,
                invoiceNumber,
                clientId: createClientId || '',
                clientName,
                clientAddress: createAddress.trim(),
                clientCity: createCity.trim(),
                clientCountry: createCountry.trim(),
                clientPostalCode: createPostal.trim(),
                items: invoiceItems,
                total: price,
                status: 'unpaid',
                dueDate: fmt(dueDate),
                paidDate: '',
                notes: `Order ${orderNumber} — ${createPlanName.trim()} (${billingLabels[createCycle] || createCycle})`,
                createdAt: now,
            };
            await set(ref(db, `adminData/invoices/${invoiceId}`), invoiceObj);

            const createProduct = products.find(p => p.id === createProductId);
            const createFreeDomainEligible = !!(createProduct?.specs?.freeDomainAnnual) && createCycle === 'annually';
            await set(ref(db, `adminData/services/${serviceId}`), {
                id: serviceId,
                clientId: createClientId || '',
                clientName,
                planName: createPlanName.trim(),
                planType: createPlanType,
                domain: createDomain.trim().toLowerCase(),
                price,
                billingCycle: createCycle,
                status: 'pending',
                startDate: fmt(svcStart),
                expiryDate: fmt(svcExpiry),
                productId: createProductId || '',
                ...(createFreeDomainEligible ? { freeDomainEligible: true } : {}),
                notes: `Order ${orderNumber}`,
                createdAt: now + 2,
            });

            const order: Order = {
                id: orderId,
                orderNumber,
                planName: createPlanName.trim(),
                planType: createPlanType,
                productId: createProductId || '',
                price,
                billingCycle: createCycle,
                domain: createDomain.trim(),
                domainAction: createDomainAction,
                clientId: createClientId || '',
                firstName: createFirstName.trim(),
                lastName: createLastName.trim(),
                email: createEmail.trim(),
                phone: createPhone.trim(),
                company: createCompany.trim(),
                address: createAddress.trim(),
                city: createCity.trim(),
                country: createCountry.trim(),
                postalCode: createPostal.trim(),
                notes: createNotes.trim(),
                adminNotes: createAdminNotes.trim(),
                status: createStatus,
                invoiceId,
                serviceId,
                createdAt: now,
            };
            await set(ref(db, `adminData/orders/${orderId}`), order);

            const emailPayload = {
                name: clientName,
                email: createEmail.trim(),
                orderNumber,
                planName: createPlanName.trim(),
                planType: createPlanType,
                domain: createDomain.trim().toLowerCase(),
                total: price,
                invoiceNumber,
                dueDate: fmt(dueDate),
                items: invoiceItems,
                clientPhone: createPhone.trim(),
                clientCompany: createCompany.trim(),
                clientAddress: createAddress.trim(),
                clientCity: createCity.trim(),
                clientCountry: createCountry.trim(),
                paymentMethods: [],
            };
            Promise.all([
                fetch('/api/email/order-confirmation', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(emailPayload),
                }).catch(() => {}),
                fetch('/api/email/invoice', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(emailPayload),
                }).catch(() => {}),
            ]);

            setCreateOpen(false);
        } catch (err: any) {
            alert('Failed to create order: ' + (err?.message || 'Unknown error'));
        } finally {
            setCreateSaving(false);
        }
    };

    const openApproveModal = (order: Order) => {
        const defaultServer = servers.find(s => s.type === 'whm') || servers[0];
        setActionServerId(defaultServer?.id || '');
        setActionDoProvision(true);
        setActionModal({ order, mode: 'approve' });
    };

    const openProvisionModal = (order: Order) => {
        if (!order.serviceId) { alert('Approve this order first before provisioning.'); return; }
        const defaultServer = servers.find(s => s.type === 'whm') || servers[0];
        setActionServerId(defaultServer?.id || '');
        setActionModal({ order, mode: 'provision' });
    };

    const handleConfirmAction = async () => {
        if (!actionModal) return;
        const { order, mode } = actionModal;
        const selectedServer = servers.find(s => s.id === actionServerId);
        const canAutoProvision = selectedServer?.type === 'whm' && selectedServer?.tokenSet;

        setActionModal(null);
        setActionSaving(true);

        if (mode === 'approve') {
            setProcessingId(order.id);
            try {
                const expiry = new Date();
                if (order.billingCycle === 'monthly') expiry.setMonth(expiry.getMonth() + 1);
                else if (order.billingCycle === 'quarterly') expiry.setMonth(expiry.getMonth() + 3);
                else if (order.billingCycle === 'semi-annually') expiry.setMonth(expiry.getMonth() + 6);
                else expiry.setFullYear(expiry.getFullYear() + 1);

                const matchedProduct = products.find(p =>
                    (order.productId && p.id === order.productId) ||
                    (p.name === order.planName && p.type === order.planType)
                );
                const resolvedWhmPackage = matchedProduct?.whmPackage || order.whmPackage || '';
                const isWpHosting = order.planType === 'wordpress';

                // Resolve the WP package ID for WordPress orders.
                // Priority: order.wpPackageId → order.productId (WP packages use their own ID as productId)
                //           → matched product's wpPackageId → verify against Firebase
                let resolvedWpPackageId = '';
                if (isWpHosting) {
                    const candidateIds = [
                        order.wpPackageId,
                        order.productId,
                        (matchedProduct as any)?.wpPackageId,
                    ].filter(Boolean);
                    for (const candidate of candidateIds) {
                        const pkgSnap = await get(ref(db, `adminData/wpHostingPackages/${candidate}`));
                        if (pkgSnap.exists()) { resolvedWpPackageId = candidate!; break; }
                    }
                }

                let targetSvcId = order.serviceId || '';
                if (!targetSvcId) {
                    targetSvcId = `svc_${Date.now()}`;
                    const svcRecord: Record<string, any> = {
                        id: targetSvcId,
                        clientId: order.clientId || '',
                        clientName: `${order.firstName} ${order.lastName}`,
                        planName: order.planName,
                        domain: order.domain,
                        price: order.price,
                        billingCycle: order.billingCycle,
                        status: (isWpHosting || order.planType === 'vps') ? 'active' : 'pending',
                        startDate: new Date().toISOString().split('T')[0],
                        expiryDate: expiry.toISOString().split('T')[0],
                        notes: order.notes || '',
                        productId: matchedProduct?.id || order.productId || '',
                        whmPackage: resolvedWhmPackage,
                        serverId: isWpHosting ? '' : (actionServerId || ''),
                        createdAt: Date.now(),
                    };
                    if (isWpHosting) {
                        svcRecord.planType = 'wordpress';
                        svcRecord.type = 'wp-hosting';
                        svcRecord.wpPackageId = resolvedWpPackageId;
                    } else if (order.planType === 'reseller') {
                        svcRecord.planType = 'reseller';
                        svcRecord.isReseller = true;
                        svcRecord.serviceType = 'reseller';
                    } else if (order.planType) {
                        svcRecord.planType = order.planType;
                    }
                    await set(ref(db, `adminData/services/${targetSvcId}`), svcRecord);
                } else {
                    const existingSvc = await get(ref(db, `adminData/services/${targetSvcId}`));
                    if (existingSvc.exists()) {
                        const updates: Record<string, any> = { serverId: isWpHosting ? '' : (actionServerId || '') };
                        if (isWpHosting) {
                            updates.planType = 'wordpress';
                            updates.type = 'wp-hosting';
                            updates.status = 'active';
                            // Only write wpPackageId if we resolved one — never overwrite a manually
                            // linked value with an empty string.
                            if (resolvedWpPackageId) {
                                updates.wpPackageId = resolvedWpPackageId;
                            } else if (!existingSvc.val()?.wpPackageId) {
                                // No existing value either — leave blank so backend fallback can try later
                                updates.wpPackageId = '';
                            }
                        } else if (order.planType === 'vps') {
                            updates.status = 'active';
                            updates.planType = 'vps';
                        }
                        await set(ref(db, `adminData/services/${targetSvcId}`), { ...existingSvc.val(), ...updates });
                    }
                }

                if (order.planType === 'domain' || order.planType === 'domain-transfer') {
                    const domainId = `dom_${Date.now()}`;
                    const existingDomSnap = await get(ref(db, 'adminData/domains'));
                    let alreadyExists = false;
                    if (existingDomSnap.exists()) {
                        const allDoms = Object.values(existingDomSnap.val() as Record<string, any>);
                        alreadyExists = allDoms.some((d: any) => d.domain?.toLowerCase() === order.domain?.toLowerCase() && d.clientId === order.clientId);
                    }
                    if (!alreadyExists) {
                        const today = new Date().toISOString().split('T')[0];
                        const domExpiry = expiry.toISOString().split('T')[0];
                        await set(ref(db, `adminData/domains/${domainId}`), {
                            id: domainId,
                            domain: order.domain,
                            clientId: order.clientId || '',
                            clientName: `${order.firstName} ${order.lastName}`.trim(),
                            registrar: 'Eccohost',
                            registrationDate: today,
                            expiryDate: domExpiry,
                            nameservers: 'ns1.eccohost.com, ns2.eccohost.com',
                            ns1: 'ns1.eccohost.com',
                            ns2: 'ns2.eccohost.com',
                            status: 'pending' as const,
                            autoRenew: true,
                            locked: true,
                            whoisPrivacy: false,
                            eppCode: '',
                            notes: order.notes || '',
                            orderId: order.id,
                            createdAt: Date.now(),
                        });
                    }
                }

                if (order.invoiceId) {
                    const invSnap = await get(ref(db, `adminData/invoices/${order.invoiceId}`));
                    if (invSnap.exists()) {
                        await set(ref(db, `adminData/invoices/${order.invoiceId}`), { ...invSnap.val(), status: 'unpaid' });
                    }
                }

                const updatedOrder = { ...order, status: isWpHosting ? 'provisioned' as const : 'approved' as const, serviceId: targetSvcId, whmPackage: resolvedWhmPackage, serverId: isWpHosting ? '' : (actionServerId || '') };
                await set(ref(db, `adminData/orders/${order.id}`), updatedOrder);

                if (isWpHosting) {
                    // WordPress hosting is activated immediately — the client adds their site
                    // through the WP Hosting dashboard. No WHM/cPanel provisioning needed.
                    fetch('/api/email/service-activated', {
                        method: 'POST',
                        headers: adminHeaders(),
                        body: JSON.stringify({
                            name: `${order.firstName} ${order.lastName}`.trim(),
                            email: order.email,
                            domain: order.domain,
                            planName: order.planName,
                        }),
                    }).catch(() => {});
                } else if (actionDoProvision && canAutoProvision) {
                    setProcessingId(null);
                    setProvisioningId(order.id);
                    try {
                        const username = order.domain.split('.')[0].toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
                        const password = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6).toUpperCase() + '!';
                        const res = await fetch('/api/whm/provision', {
                            method: 'POST',
                            headers: adminHeaders(),
                            body: JSON.stringify({ domain: order.domain, username, password, email: order.email, packageName: resolvedWhmPackage, serverId: actionServerId, isReseller: order.planType === 'reseller' }),
                        });
                        const data = await res.json();
                        if (!data.success) throw new Error(data.error || 'Auto-provisioning failed.');
                        const svcSnap = await get(ref(db, `adminData/services/${targetSvcId}`));
                        if (svcSnap.exists()) {
                            const resellerFields = order.planType === 'reseller'
                                ? { isReseller: true, serviceType: 'reseller', planType: 'reseller' }
                                : {};
                            await set(ref(db, `adminData/services/${targetSvcId}`), {
                                ...svcSnap.val(),
                                status: 'active',
                                cpanelUsername: data.username,
                                cpanelPassword: data.password,
                                cpanelServer: selectedServer?.host || data.server || '',
                                cpanelProvisioned: true,
                                serverId: actionServerId || '',
                                ...resellerFields,
                            });
                        }
                        await set(ref(db, `adminData/orders/${order.id}`), { ...updatedOrder, status: 'provisioned' });
                        fetch('/api/email/account-info', {
                            method: 'POST',
                            headers: adminHeaders(),
                            body: JSON.stringify({
                                name: `${order.firstName} ${order.lastName}`.trim(),
                                email: order.email, domain: order.domain, planName: order.planName,
                                cpanelUsername: data.username, cpanelPassword: data.password,
                                serverHostname: selectedServer?.host || data.server || '',
                                nameservers: data.nameservers || '',
                                isReseller: order.planType === 'reseller',
                            }),
                        }).catch(() => {});
                    } catch (provErr: any) {
                        alert('Order approved but auto-provisioning failed: ' + (provErr?.message || 'Unknown error') + '\n\nUse the Provision button to try again.');
                    }
                }
            } catch (err: any) {
                alert('Failed to approve: ' + (err?.message || 'Unknown error'));
            } finally {
                setProcessingId(null);
                setProvisioningId(null);
            }
        } else {
            // mode === 'provision'
            if (!canAutoProvision) { alert('Selected server does not support automatic provisioning.'); setActionSaving(false); return; }
            setProvisioningId(order.id);
            try {
                const svcSnap = await get(ref(db, `adminData/services/${order.serviceId}`));
                if (!svcSnap.exists()) throw new Error('Service record not found.');
                const svc = svcSnap.val();
                const username = order.domain.split('.')[0].toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
                const password = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6).toUpperCase() + '!';
                const res = await fetch('/api/whm/provision', {
                    method: 'POST',
                    headers: adminHeaders(),
                    body: JSON.stringify({ domain: order.domain, username, password, email: order.email, packageName: order.whmPackage || whmConfig?.defaultPackage || '', serverId: actionServerId, isReseller: order.planType === 'reseller' }),
                });
                const data = await res.json();
                if (!data.success) throw new Error(data.error || 'Provisioning failed.');
                const resellerFieldsProvision = order.planType === 'reseller'
                    ? { isReseller: true, serviceType: 'reseller', planType: 'reseller' }
                    : {};
                await set(ref(db, `adminData/services/${order.serviceId}`), {
                    ...svc, status: 'active',
                    cpanelUsername: data.username, cpanelPassword: data.password,
                    cpanelServer: selectedServer?.host || data.server || '',
                    cpanelProvisioned: true, serverId: actionServerId || '',
                    ...resellerFieldsProvision,
                });
                await set(ref(db, `adminData/orders/${order.id}`), { ...order, status: 'provisioned', serverId: actionServerId || '' });
                fetch('/api/email/account-info', {
                    method: 'POST',
                    headers: adminHeaders(),
                    body: JSON.stringify({
                        name: `${order.firstName} ${order.lastName}`.trim(),
                        email: order.email, domain: order.domain, planName: order.planName,
                        cpanelUsername: data.username, cpanelPassword: data.password,
                        serverHostname: selectedServer?.host || data.server || '',
                        nameservers: data.nameservers || '',
                        isReseller: order.planType === 'reseller',
                    }),
                }).catch(() => {});
                alert(`cPanel account created!\nUsername: ${data.username}\nPassword: ${data.password}`);
            } catch (err: any) {
                alert('Provisioning failed: ' + (err?.message || 'Unknown error'));
            } finally {
                setProvisioningId(null);
            }
        }

        setActionSaving(false);
    };

    const handleCancel = async (order: Order) => {
        if (!window.confirm(`Cancel order ${order.orderNumber}?`)) return;
        await set(ref(db, `adminData/orders/${order.id}`), { ...order, status: 'cancelled' });
    };

    const orderSource = search && allOrders.length > 0 ? allOrders : orders;
    const filtered = orderSource.filter(o => {
        const q = search.toLowerCase();
        const matchSearch = !search ||
            o.orderNumber.toLowerCase().includes(q) ||
            o.domain.toLowerCase().includes(q) ||
            `${o.firstName} ${o.lastName}`.toLowerCase().includes(q) ||
            o.email.toLowerCase().includes(q) ||
            o.planName.toLowerCase().includes(q);
        const matchStatus = filterStatus === 'all' || o.status === filterStatus;
        return matchSearch && matchStatus;
    });

    const pendingCount = orders.filter(o => o.status === 'pending').length;

    return (
        <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                        Orders
                        {pendingCount > 0 && (
                            <span className="bg-yellow-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">{pendingCount} pending</span>
                        )}
                    </h2>
                    <p className="text-sm text-gray-500 mt-0.5">Manage client orders — approve and provision services</p>
                </div>
                <button onClick={openCreateOrder}
                    className="flex items-center gap-2 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm whitespace-nowrap">
                    <i className="fas fa-plus"></i>Create Order
                </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <i className={`fas ${searchFetching ? 'fa-spinner fa-spin text-indigo-400' : 'fa-search text-gray-400'} absolute left-3 top-1/2 -translate-y-1/2 text-sm`}></i>
                    <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search orders by name, domain, email..."
                        className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-primary" />
                </div>
                <select value={filterStatus} onChange={e => setFilterStatus(e.target.value as any)}
                    className="px-4 py-2.5 border border-gray-200 rounded-xl text-sm bg-white cursor-pointer focus:outline-none">
                    <option value="all">All Statuses</option>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="provisioned">Provisioned</option>
                    <option value="cancelled">Cancelled</option>
                </select>
            </div>

            {provisioningId && (
                <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 flex items-center gap-3 text-sm text-orange-800">
                    <i className="fas fa-spinner fa-spin text-orange-500"></i>
                    <span><strong>Creating cPanel account...</strong> This can take 30–60 seconds. Please wait.</span>
                </div>
            )}

            {loading ? (
                <div className="flex items-center justify-center h-48"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                    <i className="fas fa-shopping-cart text-4xl mb-3 block opacity-30"></i>
                    <p className="font-medium">{orders.length === 0 ? 'No orders yet. Orders will appear here when clients place them.' : 'No orders match your search.'}</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-gray-100 bg-gray-50">
                                <th className="text-left px-5 py-3.5 text-xs font-bold text-gray-500 uppercase tracking-wider">Order</th>
                                <th className="text-left px-4 py-3.5 text-xs font-bold text-gray-500 uppercase tracking-wider hidden md:table-cell">Client</th>
                                <th className="text-left px-4 py-3.5 text-xs font-bold text-gray-500 uppercase tracking-wider hidden lg:table-cell">Plan / Domain</th>
                                <th className="text-left px-4 py-3.5 text-xs font-bold text-gray-500 uppercase tracking-wider">Status</th>
                                <th className="px-4 py-3.5 text-right text-xs font-bold text-gray-500 uppercase tracking-wider">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map((o, i) => (
                                <tr key={o.id} className={`border-b border-gray-50 hover:bg-gray-50/60 transition-colors ${i === filtered.length - 1 ? 'border-0' : ''}`}>
                                    <td className="px-5 py-4">
                                        <div className="font-bold text-gray-800 font-mono">{o.orderNumber}</div>
                                        <div className="text-xs text-gray-400 mt-0.5">{new Date(o.createdAt).toLocaleDateString()}</div>
                                        <div className="text-xs font-bold text-primary mt-0.5">${o.price.toFixed(2)}/{o.billingCycle.slice(0, 2)}</div>
                                    </td>
                                    <td className="px-4 py-4 hidden md:table-cell">
                                        <div className="font-semibold text-gray-800">{o.firstName} {o.lastName}</div>
                                        <div className="text-xs text-gray-400 truncate max-w-[180px]">{o.email}</div>
                                    </td>
                                    <td className="px-4 py-4 hidden lg:table-cell">
                                        <div className="font-semibold text-gray-700">{o.planName}</div>
                                        <div className="flex items-center gap-1.5 mt-0.5">
                                            <span className="text-xs font-mono text-gray-600">{o.domain}</span>
                                            <span className="text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">{DOMAIN_ACTION_LABELS[o.domainAction]}</span>
                                        </div>
                                    </td>
                                    <td className="px-4 py-4">
                                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${STATUS_STYLES[o.status]}`}>
                                            <i className={`fas ${STATUS_ICONS[o.status]} text-[10px]`}></i>
                                            {o.status.charAt(0).toUpperCase() + o.status.slice(1)}
                                        </span>
                                    </td>
                                    <td className="px-4 py-4">
                                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                            <button onClick={() => setSelectedOrder(o)} title="View Details"
                                                className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg transition-colors">
                                                <i className="fas fa-eye text-xs"></i>
                                            </button>
                                            {o.status === 'pending' && (
                                                <button onClick={() => openApproveModal(o)} disabled={processingId === o.id || actionSaving}
                                                    title="Approve order"
                                                    className="h-8 px-3 flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:bg-blue-50 border border-blue-200 rounded-lg transition-colors disabled:opacity-50">
                                                    {processingId === o.id ? <i className="fas fa-spinner fa-spin text-xs"></i> : <i className="fas fa-check text-xs"></i>}
                                                    Approve
                                                </button>
                                            )}
                                            {o.status === 'approved' && o.planType !== 'domain' && (
                                                <button onClick={() => openProvisionModal(o)} disabled={provisioningId === o.id || actionSaving}
                                                    title="Provision on a server"
                                                    className="h-8 px-3 flex items-center gap-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50 border border-orange-200 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-wait">
                                                    {provisioningId === o.id ? <i className="fas fa-spinner fa-spin text-xs"></i> : <i className="fas fa-rocket text-xs"></i>}
                                                    Provision
                                                </button>
                                            )}
                                            {(o.status === 'pending' || o.status === 'approved') && (
                                                <button onClick={() => handleCancel(o)} title="Cancel order"
                                                    className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-lg transition-colors">
                                                    <i className="fas fa-times text-xs"></i>
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                        Showing {filtered.length} of {orders.length} orders (most recent 200)
                    </div>
                </div>
            )}

            {selectedOrder && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setSelectedOrder(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-gray-100">
                            <div>
                                <h3 className="font-bold text-gray-800 text-lg">Order {selectedOrder.orderNumber}</h3>
                                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold mt-1 ${STATUS_STYLES[selectedOrder.status]}`}>
                                    <i className={`fas ${STATUS_ICONS[selectedOrder.status]} text-[10px]`}></i>
                                    {selectedOrder.status.charAt(0).toUpperCase() + selectedOrder.status.slice(1)}
                                </span>
                            </div>
                            <button onClick={() => setSelectedOrder(null)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <div className="p-6 space-y-5">
                            {[
                                { section: 'Order Details', rows: [
                                    { label: 'Plan', value: selectedOrder.planName },
                                    { label: 'Type', value: selectedOrder.planType },
                                    { label: 'Price', value: `$${selectedOrder.price.toFixed(2)} / ${selectedOrder.billingCycle}` },
                                    { label: 'Domain', value: selectedOrder.domain },
                                    { label: 'Domain Action', value: DOMAIN_ACTION_LABELS[selectedOrder.domainAction] },
                                    { label: 'WHM Package', value: selectedOrder.whmPackage || 'Default' },
                                    { label: 'Invoice', value: selectedOrder.invoiceNumber || '—' },
                                    { label: 'Placed', value: new Date(selectedOrder.createdAt).toLocaleString() },
                                ]},
                                { section: 'Client Information', rows: [
                                    { label: 'Name', value: `${selectedOrder.firstName} ${selectedOrder.lastName}` },
                                    { label: 'Email', value: selectedOrder.email },
                                    { label: 'Phone', value: selectedOrder.phone || '—' },
                                    { label: 'Company', value: selectedOrder.company || '—' },
                                    { label: 'Address', value: selectedOrder.address },
                                    { label: 'City', value: selectedOrder.city },
                                    { label: 'Country', value: selectedOrder.country },
                                    { label: 'Postal Code', value: selectedOrder.postalCode },
                                ]},
                            ].map(({ section, rows }) => (
                                <div key={section}>
                                    <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">{section}</h4>
                                    <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                                        {rows.map(row => (
                                            <div key={row.label} className="flex items-start justify-between gap-3 text-sm">
                                                <span className="text-gray-500 flex-shrink-0">{row.label}</span>
                                                <span className="font-semibold text-gray-800 text-right">{row.value}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}

                            {selectedOrder.cartItems && selectedOrder.cartItems.length > 1 && (
                                <div>
                                    <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Cart Items ({selectedOrder.cartItems.length})</h4>
                                    <div className="space-y-2">
                                        {selectedOrder.cartItems.map((item, idx) => (
                                            <div key={item.id || idx} className="flex items-center justify-between gap-3 bg-gray-50 rounded-xl px-4 py-3 text-sm">
                                                <div className="min-w-0">
                                                    <p className="font-semibold text-gray-800 truncate">{item.name}</p>
                                                    <p className="text-xs text-gray-400">{item.domain || ''} {item.billingCycle ? `· ${item.billingCycle}` : ''}</p>
                                                </div>
                                                <span className="font-bold text-gray-700 flex-shrink-0">${(item.priceUsd || 0).toFixed(2)}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {(() => {
                                const svcIds: string[] = selectedOrder.serviceIds || (selectedOrder.serviceId ? [selectedOrder.serviceId] : []);
                                if (!svcIds.length) return null;
                                return (
                                    <div>
                                        <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Linked Services ({svcIds.length})</h4>
                                        <div className="space-y-2">
                                            {svcIds.map(sid => (
                                                <div key={sid} className="flex items-center gap-2 bg-gray-50 rounded-xl px-4 py-3 text-sm">
                                                    <i className="fas fa-server text-primary text-xs flex-shrink-0"></i>
                                                    <span className="font-mono text-gray-700 truncate">{sid}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })()}

                            {selectedOrder.notes && (
                                <div>
                                    <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Notes</h4>
                                    <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-sm text-gray-700">{selectedOrder.notes}</div>
                                </div>
                            )}
                        </div>
                        <div className="flex gap-3 p-6 border-t border-gray-100">
                            {selectedOrder.status === 'pending' && (
                                <button onClick={() => { openApproveModal(selectedOrder); setSelectedOrder(null); }}
                                    className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 rounded-xl transition-colors text-sm">
                                    <i className="fas fa-check mr-2"></i>Approve Order
                                </button>
                            )}
                            {selectedOrder.status === 'approved' && selectedOrder.planType !== 'domain' && (
                                <button onClick={() => { openProvisionModal(selectedOrder); setSelectedOrder(null); }}
                                    className="flex-1 bg-orange-500 hover:bg-orange-600 text-white font-bold py-2.5 rounded-xl transition-colors text-sm">
                                    <i className="fas fa-rocket mr-2"></i>Provision
                                </button>
                            )}
                            <button onClick={() => setSelectedOrder(null)} className="flex-1 border border-gray-200 text-gray-600 font-semibold py-2.5 rounded-xl hover:bg-gray-50 transition-colors text-sm">
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {actionModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setActionModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
                            <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${actionModal.mode === 'approve' ? 'bg-blue-100' : 'bg-orange-100'}`}>
                                    <i className={`fas ${actionModal.mode === 'approve' ? 'fa-check text-blue-600' : 'fa-rocket text-orange-500'}`}></i>
                                </div>
                                <div>
                                    <h3 className="font-bold text-gray-800 text-base">
                                        {actionModal.mode === 'approve' ? 'Approve Order' : 'Provision Service'}
                                    </h3>
                                    <p className="text-xs text-gray-500">{actionModal.order.orderNumber}</p>
                                </div>
                            </div>
                            <button onClick={() => setActionModal(null)} className="w-8 h-8 flex items-center justify-center text-gray-400 hover:bg-gray-100 rounded-lg">
                                <i className="fas fa-times text-sm"></i>
                            </button>
                        </div>

                        <div className="p-6 space-y-5">
                            <div className="bg-gray-50 rounded-xl p-4 space-y-2 text-sm">
                                {[
                                    { label: 'Client', value: `${actionModal.order.firstName} ${actionModal.order.lastName}` },
                                    { label: 'Email', value: actionModal.order.email },
                                    { label: 'Plan', value: `${actionModal.order.planName} (${actionModal.order.planType})` },
                                    { label: 'Domain', value: actionModal.order.domain },
                                    { label: 'Billing', value: `$${actionModal.order.price.toFixed(2)} / ${actionModal.order.billingCycle}` },
                                ].map(r => (
                                    <div key={r.label} className="flex items-center justify-between gap-3">
                                        <span className="text-gray-500 flex-shrink-0">{r.label}</span>
                                        <span className="font-semibold text-gray-800 text-right truncate">{r.value}</span>
                                    </div>
                                ))}
                            </div>

                            {actionModal.order.planType === 'wordpress' ? (
                                <div className="flex items-start gap-3 bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3 text-sm text-indigo-800">
                                    <i className="fab fa-wordpress text-indigo-500 mt-0.5 text-base"></i>
                                    <div>
                                        <p className="font-semibold">WordPress Hosting — no server selection needed</p>
                                        <p className="text-xs text-indigo-500 mt-0.5">Approving will activate the service immediately. The client can then log in and add their WordPress site from their dashboard. Provisioning on the VPS happens automatically when they add a site.</p>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    <div>
                                        <label className="block text-sm font-bold text-gray-700 mb-2">
                                            <i className="fas fa-server mr-1.5 text-gray-400"></i>Provisioning Server
                                        </label>
                                        {servers.length === 0 ? (
                                            <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-700">
                                                <i className="fas fa-exclamation-triangle text-amber-500"></i>
                                                No servers configured. Add servers in the Servers tab first.
                                            </div>
                                        ) : (
                                            <select
                                                value={actionServerId}
                                                onChange={e => setActionServerId(e.target.value)}
                                                className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm bg-white focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                                            >
                                                <option value="">— No server / manual provisioning —</option>
                                                {servers.map(s => (
                                                    <option key={s.id} value={s.id}>
                                                        [{s.type.toUpperCase()}] {s.name}{s.tokenSet ? '' : ' (token not set)'}
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                        {actionServerId && (() => {
                                            const sel = servers.find(s => s.id === actionServerId);
                                            if (!sel) return null;
                                            if (sel.type === '20i') return (
                                                <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                                                    <i className="fas fa-info-circle mr-1"></i>
                                                    20i servers do not support automatic provisioning. The order will be approved and the server recorded — you'll need to create the hosting package manually in 20i.
                                                </p>
                                            );
                                            if (sel.type === 'whm' && sel.tokenSet) return (
                                                <p className="mt-2 text-xs text-green-700 bg-green-50 border border-green-100 rounded-lg px-3 py-2">
                                                    <i className="fas fa-check-circle mr-1"></i>
                                                    WHM server ready — cPanel account can be auto-provisioned.
                                                </p>
                                            );
                                            return (
                                                <p className="mt-2 text-xs text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                                                    <i className="fas fa-exclamation-circle mr-1"></i>
                                                    Server token not configured. Auto-provisioning unavailable.
                                                </p>
                                            );
                                        })()}
                                    </div>

                                    {actionModal.mode === 'approve' && (() => {
                                        const sel = servers.find(s => s.id === actionServerId);
                                        const canProvision = sel?.type === 'whm' && sel?.tokenSet;
                                        if (!canProvision) return null;
                                        return (
                                            <label className="flex items-start gap-3 cursor-pointer">
                                                <input type="checkbox" checked={actionDoProvision} onChange={e => setActionDoProvision(e.target.checked)}
                                                    className="mt-0.5 w-4 h-4 rounded border-gray-300 accent-primary" />
                                                <span className="text-sm text-gray-700">
                                                    <span className="font-semibold">Provision cPanel account automatically</span>
                                                    <span className="block text-xs text-gray-500 mt-0.5">Creates the account on the selected WHM server right now and emails the client their credentials.</span>
                                                </span>
                                            </label>
                                        );
                                    })()}
                                </>
                            )}
                        </div>

                        <div className="flex gap-3 px-6 pb-6">
                            <button onClick={() => setActionModal(null)}
                                className="flex-1 border border-gray-200 text-gray-600 font-semibold py-2.5 rounded-xl hover:bg-gray-50 transition-colors text-sm">
                                Cancel
                            </button>
                            {actionModal.mode === 'approve' && (() => {
                                const isWp = actionModal.order.planType === 'wordpress';
                                const sel = servers.find(s => s.id === actionServerId);
                                const canProvision = !isWp && sel?.type === 'whm' && sel?.tokenSet && actionDoProvision;
                                return (
                                    <button onClick={handleConfirmAction}
                                        className={`flex-1 text-white font-bold py-2.5 rounded-xl transition-colors text-sm ${isWp ? 'bg-indigo-600 hover:bg-indigo-700' : canProvision ? 'bg-blue-600 hover:bg-blue-700' : 'bg-blue-500 hover:bg-blue-600'}`}>
                                        <i className={`fas ${isWp ? 'fa-check-circle' : canProvision ? 'fa-bolt' : 'fa-check'} mr-2`}></i>
                                        {isWp ? 'Activate Service' : canProvision ? 'Approve & Provision' : 'Approve Only'}
                                    </button>
                                );
                            })()}
                            {actionModal.mode === 'provision' && (
                                <button onClick={handleConfirmAction}
                                    disabled={!servers.find(s => s.id === actionServerId && s.type === 'whm' && s.tokenSet)}
                                    className="flex-1 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-bold py-2.5 rounded-xl transition-colors text-sm">
                                    <i className="fas fa-rocket mr-2"></i>Provision Now
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {createOpen && (
                <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                            <div>
                                <h2 className="text-lg font-bold text-gray-800">Create Manual Order</h2>
                                <p className="text-xs text-gray-500 mt-0.5">Manually create an order on behalf of a client</p>
                            </div>
                            <button onClick={() => setCreateOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-400 transition-colors">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <div className="px-6 py-5 space-y-6">
                            <div>
                                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">Client</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div className="sm:col-span-2">
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Link to Existing Client (auto-fills details)</label>
                                        <select value={createClientId} onChange={e => handleClientSelect(e.target.value)}
                                            className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all">
                                            <option value="">— No linked client / new client —</option>
                                            {clients.map(c => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">First Name *</label>
                                        <input type="text" value={createFirstName} onChange={e => setCreateFirstName(e.target.value)} placeholder="John"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Last Name *</label>
                                        <input type="text" value={createLastName} onChange={e => setCreateLastName(e.target.value)} placeholder="Smith"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Email *</label>
                                        <input type="email" value={createEmail} onChange={e => setCreateEmail(e.target.value)} placeholder="john@example.com"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Phone</label>
                                        <input type="text" value={createPhone} onChange={e => setCreatePhone(e.target.value)} placeholder="+1 555 0000"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Company</label>
                                        <input type="text" value={createCompany} onChange={e => setCreateCompany(e.target.value)} placeholder="Acme Ltd"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Address</label>
                                        <input type="text" value={createAddress} onChange={e => setCreateAddress(e.target.value)} placeholder="123 Main St"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">City</label>
                                        <input type="text" value={createCity} onChange={e => setCreateCity(e.target.value)} placeholder="New York"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Country</label>
                                        <input type="text" value={createCountry} onChange={e => setCreateCountry(e.target.value)} placeholder="US"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Postal Code</label>
                                        <input type="text" value={createPostal} onChange={e => setCreatePostal(e.target.value)} placeholder="10001"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                </div>
                            </div>

                            <div className="border-t border-gray-100 pt-5">
                                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">Order Details</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div className="sm:col-span-2">
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Product (optional, auto-fills plan)</label>
                                        <select value={createProductId} onChange={e => handleProductSelect(e.target.value)}
                                            className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all">
                                            <option value="">— Select a product or enter plan manually —</option>
                                            {products.map(p => <option key={p.id} value={p.id}>{p.name} ({p.type})</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Plan Name *</label>
                                        <input type="text" value={createPlanName} onChange={e => setCreatePlanName(e.target.value)} placeholder="e.g. Starter Hosting"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Plan Type</label>
                                        <select value={createPlanType} onChange={e => setCreatePlanType(e.target.value)}
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all">
                                            {['shared', 'reseller', 'wordpress', 'vps', 'cloud', 'dedicated', 'other'].map(t => (
                                                <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Domain *</label>
                                        <input type="text" value={createDomain} onChange={e => setCreateDomain(e.target.value)} placeholder="example.com"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Domain Action</label>
                                        <select value={createDomainAction} onChange={e => setCreateDomainAction(e.target.value as Order['domainAction'])}
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all">
                                            <option value="use-existing">Use Existing</option>
                                            <option value="register">Register New</option>
                                            <option value="transfer">Transfer</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Price (£)</label>
                                        <input type="number" min="0" step="0.01" value={createPrice} onChange={e => setCreatePrice(e.target.value)}
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Billing Cycle</label>
                                        <select value={createCycle} onChange={e => setCreateCycle(e.target.value as Order['billingCycle'])}
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all">
                                            <option value="monthly">Monthly</option>
                                            <option value="quarterly">Quarterly</option>
                                            <option value="semi-annually">Semi-Annually</option>
                                            <option value="annually">Annually</option>
                                            <option value="biennially">Biennially</option>
                                            <option value="triennially">Triennially</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Initial Status</label>
                                        <select value={createStatus} onChange={e => setCreateStatus(e.target.value as Order['status'])}
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all">
                                            <option value="pending">Pending</option>
                                            <option value="approved">Approved</option>
                                            <option value="provisioned">Provisioned</option>
                                            <option value="cancelled">Cancelled</option>
                                        </select>
                                    </div>
                                    <div className="sm:col-span-2">
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Client Notes</label>
                                        <textarea value={createNotes} onChange={e => setCreateNotes(e.target.value)} rows={2} placeholder="Notes visible to the client…"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all resize-none" />
                                    </div>
                                    <div className="sm:col-span-2">
                                        <label className="block text-xs font-bold text-gray-600 mb-1.5">Admin Notes (internal)</label>
                                        <textarea value={createAdminNotes} onChange={e => setCreateAdminNotes(e.target.value)} rows={2} placeholder="Internal admin notes…"
                                            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-gray-50 focus:bg-white transition-all resize-none" />
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="px-6 pb-5 flex gap-3 border-t border-gray-100 pt-5">
                            <button onClick={() => setCreateOpen(false)} disabled={createSaving}
                                className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50">
                                Cancel
                            </button>
                            <button onClick={handleCreateOrder} disabled={createSaving || !createFirstName.trim() || !createLastName.trim() || !createEmail.trim() || !createDomain.trim() || !createPlanName.trim()}
                                className="flex-1 bg-primary hover:bg-primaryDark text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                                {createSaving ? <><i className="fas fa-spinner fa-spin"></i>Creating…</> : <><i className="fas fa-plus"></i>Create Order</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default OrderManager;

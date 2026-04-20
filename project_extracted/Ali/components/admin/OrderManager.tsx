import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove, get } from 'firebase/database';
import { Order, WhmConfig } from '../../types';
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
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<'all' | Order['status']>('all');
    const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
    const [processingId, setProcessingId] = useState<string | null>(null);
    const [provisioningId, setProvisioningId] = useState<string | null>(null);

    useEffect(() => {
        const unsub1 = onValue(ref(db, 'adminData/orders'), snap => {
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
        return () => { unsub1(); unsub2(); unsub3(); };
    }, []);

    const handleApprove = async (order: Order) => {
        if (!window.confirm(`Approve order ${order.orderNumber} for ${order.firstName} ${order.lastName}?`)) return;
        setProcessingId(order.id);
        try {
            const svcId = `svc_${Date.now()}`;
            const today = new Date().toISOString().split('T')[0];
            const expiry = new Date();
            if (order.billingCycle === 'monthly') expiry.setMonth(expiry.getMonth() + 1);
            else if (order.billingCycle === 'quarterly') expiry.setMonth(expiry.getMonth() + 3);
            else if (order.billingCycle === 'semi-annually') expiry.setMonth(expiry.getMonth() + 6);
            else expiry.setFullYear(expiry.getFullYear() + 1);
            const expiryStr = expiry.toISOString().split('T')[0];

            const matchedProduct = products.find(p =>
                (order.productId && p.id === order.productId) ||
                (p.name === order.planName && p.type === order.planType)
            );
            const resolvedWhmPackage = matchedProduct?.whmPackage || order.whmPackage || '';

            await set(ref(db, `adminData/services/${svcId}`), {
                id: svcId,
                clientId: order.clientId || '',
                clientName: `${order.firstName} ${order.lastName}`,
                planName: order.planName,
                domain: order.domain,
                price: order.price,
                billingCycle: order.billingCycle,
                status: 'pending',
                startDate: today,
                expiryDate: expiryStr,
                notes: order.notes || '',
                productId: matchedProduct?.id || order.productId || '',
                whmPackage: resolvedWhmPackage,
                createdAt: Date.now(),
            });

            if (order.invoiceId) {
                const invSnap = await get(ref(db, `adminData/invoices/${order.invoiceId}`));
                if (invSnap.exists()) {
                    await set(ref(db, `adminData/invoices/${order.invoiceId}`), { ...invSnap.val(), status: 'unpaid' });
                }
            }

            const shouldAutoProvision = !!(
                matchedProduct?.autoProvision &&
                resolvedWhmPackage &&
                whmConfig?.host &&
                whmConfig?.token
            );

            const updatedOrder = { ...order, status: 'approved' as const, serviceId: svcId, whmPackage: resolvedWhmPackage };
            await set(ref(db, `adminData/orders/${order.id}`), updatedOrder);

            if (shouldAutoProvision) {
                setProcessingId(null);
                setProvisioningId(order.id);
                try {
                    const username = order.domain.split('.')[0].toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
                    const password = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6).toUpperCase() + '!';

                    const res = await fetch('/api/whm/provision', {
                        method: 'POST',
                        headers: adminHeaders(),
                        body: JSON.stringify({
                            domain: order.domain,
                            username,
                            password,
                            email: order.email,
                            packageName: resolvedWhmPackage,
                        }),
                    });
                    const data = await res.json();
                    if (!data.success) throw new Error(data.error || 'Auto-provisioning failed.');

                    const svcSnap = await get(ref(db, `adminData/services/${svcId}`));
                    if (svcSnap.exists()) {
                        await set(ref(db, `adminData/services/${svcId}`), {
                            ...svcSnap.val(),
                            status: 'active',
                            cpanelUsername: data.username,
                            cpanelPassword: data.password,
                            cpanelServer: whmConfig!.host,
                            cpanelProvisioned: true,
                        });
                    }
                    await set(ref(db, `adminData/orders/${order.id}`), { ...updatedOrder, status: 'provisioned' });

                    fetch('/api/email/account-info', {
                        method: 'POST',
                        headers: adminHeaders(),
                        body: JSON.stringify({
                            name: `${order.firstName} ${order.lastName}`.trim(),
                            email: order.email,
                            domain: order.domain,
                            planName: order.planName,
                            cpanelUsername: data.username,
                            cpanelPassword: data.password,
                            serverHostname: whmConfig!.host,
                            nameservers: whmConfig!.defaultNameservers || '',
                        }),
                    }).catch(() => {});
                } catch (provErr: any) {
                    alert('Order approved but auto-provisioning failed: ' + (provErr?.message || 'Unknown error') + '\n\nYou can manually provision from the Orders list.');
                }
            }
        } catch (err: any) {
            alert('Failed to approve: ' + (err?.message || 'Unknown error'));
        } finally {
            setProcessingId(null);
            setProvisioningId(null);
        }
    };

    const handleProvision = async (order: Order) => {
        if (!order.serviceId) { alert('Approve this order first before provisioning.'); return; }
        if (!whmConfig?.host || !whmConfig?.token) { alert('WHM is not configured. Go to WHM / cPanel tab first.'); return; }
        if (!window.confirm(`Provision cPanel account for ${order.domain}?`)) return;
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
                body: JSON.stringify({
                    domain: order.domain,
                    username,
                    password,
                    email: order.email,
                    packageName: order.whmPackage || whmConfig.defaultPackage || '',
                }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'Provisioning failed.');

            await set(ref(db, `adminData/services/${order.serviceId}`), {
                ...svc,
                status: 'active',
                cpanelUsername: data.username,
                cpanelPassword: data.password,
                cpanelServer: whmConfig.host,
                cpanelProvisioned: true,
            });

            await set(ref(db, `adminData/orders/${order.id}`), {
                ...order,
                status: 'provisioned',
            });

            fetch('/api/email/account-info', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({
                    name: `${order.firstName} ${order.lastName}`.trim(),
                    email: order.email,
                    domain: order.domain,
                    planName: order.planName,
                    cpanelUsername: data.username,
                    cpanelPassword: data.password,
                    serverHostname: whmConfig.host,
                    nameservers: whmConfig.defaultNameservers || '',
                }),
            }).catch(() => {});

            alert(`cPanel account created!\nUsername: ${data.username}\nPassword: ${data.password}`);
        } catch (err: any) {
            alert('Provisioning failed: ' + (err?.message || 'Unknown error'));
        } finally {
            setProvisioningId(null);
        }
    };

    const handleCancel = async (order: Order) => {
        if (!window.confirm(`Cancel order ${order.orderNumber}?`)) return;
        await set(ref(db, `adminData/orders/${order.id}`), { ...order, status: 'cancelled' });
    };

    const filtered = orders.filter(o => {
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
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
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
                                                <button onClick={() => handleApprove(o)} disabled={processingId === o.id}
                                                    title="Approve order"
                                                    className="h-8 px-3 flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:bg-blue-50 border border-blue-200 rounded-lg transition-colors disabled:opacity-50">
                                                    {processingId === o.id ? <i className="fas fa-spinner fa-spin text-xs"></i> : <i className="fas fa-check text-xs"></i>}
                                                    Approve
                                                </button>
                                            )}
                                            {o.status === 'approved' && (
                                                <button onClick={() => handleProvision(o)} disabled={provisioningId === o.id}
                                                    title="Provision cPanel account"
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
                        Showing {filtered.length} of {orders.length} orders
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
                            {selectedOrder.notes && (
                                <div>
                                    <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Notes</h4>
                                    <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-sm text-gray-700">{selectedOrder.notes}</div>
                                </div>
                            )}
                        </div>
                        <div className="flex gap-3 p-6 border-t border-gray-100">
                            {selectedOrder.status === 'pending' && (
                                <button onClick={() => { handleApprove(selectedOrder); setSelectedOrder(null); }}
                                    className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 rounded-xl transition-colors text-sm">
                                    <i className="fas fa-check mr-2"></i>Approve Order
                                </button>
                            )}
                            {selectedOrder.status === 'approved' && (
                                <button onClick={() => { handleProvision(selectedOrder); setSelectedOrder(null); }}
                                    className="flex-1 bg-orange-500 hover:bg-orange-600 text-white font-bold py-2.5 rounded-xl transition-colors text-sm">
                                    <i className="fas fa-rocket mr-2"></i>Provision cPanel
                                </button>
                            )}
                            <button onClick={() => setSelectedOrder(null)} className="flex-1 border border-gray-200 text-gray-600 font-semibold py-2.5 rounded-xl hover:bg-gray-50 transition-colors text-sm">
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default OrderManager;

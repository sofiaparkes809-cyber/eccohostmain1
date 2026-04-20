import React, { useEffect, useState } from 'react';
import { db } from '../../firebaseConfig';
import { ref, onValue, set, remove } from 'firebase/database';
import { PromoCode } from '../../types';
import { adminHeaders } from '../../utils/adminApi';

const empty = (): Omit<PromoCode, 'usedCount'> => ({
    code: '',
    type: 'percent',
    value: 10,
    active: true,
    maxUses: undefined,
    expiresAt: undefined,
    description: '',
});

const PromoCodeManager: React.FC = () => {
    const [codes, setCodes] = useState<PromoCode[]>([]);
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState(empty());
    const [saving, setSaving] = useState(false);
    const [editCode, setEditCode] = useState<string | null>(null);

    useEffect(() => {
        const unsub = onValue(ref(db, 'adminData/promoCodes'), snap => {
            setLoading(false);
            if (!snap.exists()) {
                setCodes([]);
                fetch('/api/promo/sync', { method: 'POST', headers: adminHeaders(), body: JSON.stringify({}) }).catch(() => {});
                return;
            }
            const codesObj = snap.val();
            fetch('/api/promo/sync', { method: 'POST', headers: adminHeaders(), body: JSON.stringify(codesObj) }).catch(() => {});
            const arr: PromoCode[] = Object.values(codesObj);
            arr.sort((a, b) => a.code.localeCompare(b.code));
            setCodes(arr);
        }, () => setLoading(false));
        return () => unsub();
    }, []);

    const openNew = () => {
        setForm(empty());
        setEditCode(null);
        setShowForm(true);
    };

    const openEdit = (c: PromoCode) => {
        setForm({ code: c.code, type: c.type, value: c.value, active: c.active, maxUses: c.maxUses, expiresAt: c.expiresAt, description: c.description || '' });
        setEditCode(c.code);
        setShowForm(true);
    };

    const handleSave = async () => {
        if (!form.code.trim()) return alert('Code is required.');
        if (form.value <= 0) return alert('Discount value must be greater than 0.');
        if (form.type === 'percent' && form.value > 100) return alert('Percentage discount cannot exceed 100%.');
        const codeKey = form.code.toUpperCase().replace(/\s+/g, '');
        if (!editCode && codes.find(c => c.code === codeKey)) return alert('A promo code with this name already exists.');
        setSaving(true);
        try {
            const existing = codes.find(c => c.code === (editCode || codeKey));
            const record: any = {
                code: codeKey,
                type: form.type,
                value: form.value,
                active: form.active,
                usedCount: existing?.usedCount || 0,
                ...(form.maxUses ? { maxUses: form.maxUses } : {}),
                ...(form.expiresAt ? { expiresAt: form.expiresAt } : {}),
                ...(form.description ? { description: form.description } : {}),
            };
            if (editCode && editCode !== codeKey) {
                await remove(ref(db, `adminData/promoCodes/${editCode}`));
            }
            await set(ref(db, `adminData/promoCodes/${codeKey}`), record);
            setShowForm(false);
        } catch (err: any) {
            alert('Failed to save: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const toggleActive = async (code: PromoCode) => {
        await set(ref(db, `adminData/promoCodes/${code.code}/active`), !code.active);
    };

    const handleDelete = async (code: string) => {
        if (!confirm(`Delete promo code "${code}"? This cannot be undone.`)) return;
        await remove(ref(db, `adminData/promoCodes/${code}`));
    };

    const InputClass = "w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-gray-50 focus:bg-white transition-all";
    const LabelClass = "block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wider";

    return (
        <div className="space-y-5">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-lg font-bold text-gray-800">Promo Codes</h2>
                    <p className="text-sm text-gray-500 mt-0.5">Create discount codes for customers to use at checkout</p>
                </div>
                <button onClick={openNew} className="flex items-center gap-2 bg-primary hover:bg-primaryDark text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm">
                    <i className="fas fa-plus"></i> New Code
                </button>
            </div>

            {showForm && (
                <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-5">
                    <div className="flex items-center justify-between">
                        <h3 className="font-bold text-gray-800">{editCode ? 'Edit Promo Code' : 'New Promo Code'}</h3>
                        <button onClick={() => setShowForm(false)} className="text-gray-400 hover:text-gray-600"><i className="fas fa-times"></i></button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className={LabelClass}>Code <span className="text-red-500">*</span></label>
                            <input value={form.code} onChange={e => setForm(p => ({ ...p, code: e.target.value.toUpperCase().replace(/\s+/g, '') }))}
                                placeholder="e.g. SAVE20" className={InputClass} disabled={!!editCode} />
                            <p className="text-xs text-gray-400 mt-1">Auto-uppercased; no spaces</p>
                        </div>
                        <div>
                            <label className={LabelClass}>Description (Optional)</label>
                            <input value={form.description || ''} onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
                                placeholder="e.g. 20% off first order" className={InputClass} />
                        </div>
                        <div>
                            <label className={LabelClass}>Discount Type <span className="text-red-500">*</span></label>
                            <select value={form.type} onChange={e => setForm(p => ({ ...p, type: e.target.value as 'percent' | 'fixed' }))} className={InputClass}>
                                <option value="percent">Percentage (%)</option>
                                <option value="fixed">Fixed Amount ($)</option>
                            </select>
                        </div>
                        <div>
                            <label className={LabelClass}>Discount Value <span className="text-red-500">*</span></label>
                            <input type="number" min="0" max={form.type === 'percent' ? 100 : undefined} step="0.01"
                                value={form.value} onChange={e => setForm(p => ({ ...p, value: parseFloat(e.target.value) || 0 }))}
                                className={InputClass} />
                            <p className="text-xs text-gray-400 mt-1">{form.type === 'percent' ? '0–100' : 'Fixed dollar/currency amount'}</p>
                        </div>
                        <div>
                            <label className={LabelClass}>Max Uses (Optional)</label>
                            <input type="number" min="1" value={form.maxUses || ''} onChange={e => setForm(p => ({ ...p, maxUses: parseInt(e.target.value) || undefined }))}
                                placeholder="Unlimited" className={InputClass} />
                        </div>
                        <div>
                            <label className={LabelClass}>Expires On (Optional)</label>
                            <input type="date" value={form.expiresAt || ''} onChange={e => setForm(p => ({ ...p, expiresAt: e.target.value || undefined }))}
                                className={InputClass} />
                        </div>
                        <div className="md:col-span-2 flex items-center gap-3">
                            <button onClick={() => setForm(p => ({ ...p, active: !p.active }))}
                                className={`w-11 h-6 rounded-full transition-all relative ${form.active ? 'bg-primary' : 'bg-gray-300'}`}>
                                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${form.active ? 'left-5' : 'left-0.5'}`}></span>
                            </button>
                            <span className="text-sm font-semibold text-gray-700">{form.active ? 'Active — customers can use this code' : 'Inactive — code is disabled'}</span>
                        </div>
                    </div>
                    <div className="flex gap-3">
                        <button onClick={() => setShowForm(false)} className="px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors">Cancel</button>
                        <button onClick={handleSave} disabled={saving} className="px-6 py-2.5 bg-primary hover:bg-primaryDark text-white rounded-xl text-sm font-bold shadow-sm disabled:opacity-50 transition-all">
                            {saving ? <><i className="fas fa-spinner fa-spin mr-2"></i>Saving...</> : <><i className="fas fa-save mr-2"></i>Save Code</>}
                        </button>
                    </div>
                </div>
            )}

            {loading ? (
                <div className="flex items-center justify-center h-40"><div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div></div>
            ) : codes.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-400">
                    <i className="fas fa-tag text-4xl mb-3 block opacity-30"></i>
                    <p className="font-medium">No promo codes yet. Create one to offer discounts to your customers.</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                    <table className="w-full text-sm">
                        <thead className="bg-gray-50 border-b border-gray-100">
                            <tr>
                                <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Code</th>
                                <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Discount</th>
                                <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden md:table-cell">Usage</th>
                                <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider hidden lg:table-cell">Expires</th>
                                <th className="text-left px-5 py-3 font-bold text-gray-500 uppercase text-xs tracking-wider">Status</th>
                                <th className="px-5 py-3"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {codes.map(c => (
                                <tr key={c.code} className="hover:bg-gray-50/70 transition-colors">
                                    <td className="px-5 py-3.5">
                                        <span className="font-mono font-bold text-gray-800 bg-gray-100 px-2 py-0.5 rounded">{c.code}</span>
                                        {c.description && <p className="text-xs text-gray-400 mt-0.5">{c.description}</p>}
                                    </td>
                                    <td className="px-5 py-3.5 font-bold text-gray-700">
                                        {c.type === 'percent' ? `${c.value}% off` : `$${c.value.toFixed(2)} off`}
                                    </td>
                                    <td className="px-5 py-3.5 text-gray-500 hidden md:table-cell">
                                        {c.usedCount} {c.maxUses ? `/ ${c.maxUses}` : 'uses'}
                                    </td>
                                    <td className="px-5 py-3.5 text-gray-500 hidden lg:table-cell">
                                        {c.expiresAt ? new Date(c.expiresAt).toLocaleDateString() : '—'}
                                    </td>
                                    <td className="px-5 py-3.5">
                                        <button onClick={() => toggleActive(c)} className={`px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer transition-all ${c.active ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
                                            {c.active ? 'Active' : 'Inactive'}
                                        </button>
                                    </td>
                                    <td className="px-5 py-3.5">
                                        <div className="flex items-center gap-2 justify-end">
                                            <button onClick={() => openEdit(c)} className="text-gray-400 hover:text-primary transition-colors text-sm"><i className="fas fa-edit"></i></button>
                                            <button onClick={() => handleDelete(c.code)} className="text-gray-400 hover:text-red-500 transition-colors text-sm"><i className="fas fa-trash"></i></button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
};

export default PromoCodeManager;

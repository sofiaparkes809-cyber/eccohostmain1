import React, { useState, useEffect } from 'react';
import { Client } from '../../types';
import { db, auth } from '../../firebaseConfig';
import { ref, update } from 'firebase/database';
import { updatePassword, EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';

interface Props {
    client: Client | null;
    onUpdate: (updated: Client) => void;
}

const ClientProfile: React.FC<Props> = ({ client, onUpdate }) => {
    const [form, setForm] = useState({ name: '', phone: '', company: '', address: '', city: '', country: '' });
    const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
    const [saving, setSaving] = useState(false);
    const [changingPw, setChangingPw] = useState(false);
    const [profileMsg, setProfileMsg] = useState('');
    const [pwMsg, setPwMsg] = useState('');
    const [pwError, setPwError] = useState('');

    useEffect(() => {
        if (client) setForm({
            name: client.name || '',
            phone: client.phone || '',
            company: client.company || '',
            address: client.address || '',
            city: client.city || '',
            country: client.country || '',
        });
    }, [client]);

    const handleSave = async () => {
        if (!form.name.trim()) return alert('Name is required.');
        if (!client) return;
        setSaving(true);
        try {
            const updates = { name: form.name, phone: form.phone, company: form.company, address: form.address, city: form.city, country: form.country };
            await update(ref(db, `adminData/clients/${client.id}`), updates);
            onUpdate({ ...client, ...updates });
            setProfileMsg('Profile updated successfully!');
            setTimeout(() => setProfileMsg(''), 4000);
        } catch (err: any) {
            alert('Failed to save: ' + (err?.message || 'Please try again.'));
        } finally {
            setSaving(false);
        }
    };

    const handleChangePw = async () => {
        setPwError('');
        if (!pw.current || !pw.next) return setPwError('All fields are required.');
        if (pw.next !== pw.confirm) return setPwError('New passwords do not match.');
        if (pw.next.length < 6) return setPwError('Password must be at least 6 characters.');
        const user = auth.currentUser;
        if (!user?.email) return;
        setChangingPw(true);
        try {
            const credential = EmailAuthProvider.credential(user.email, pw.current);
            await reauthenticateWithCredential(user, credential);
            await updatePassword(user, pw.next);
            setPw({ current: '', next: '', confirm: '' });
            setPwMsg('Password changed successfully!');
            setTimeout(() => setPwMsg(''), 4000);
        } catch (err: any) {
            if (err?.code === 'auth/wrong-password' || err?.code === 'auth/invalid-credential') {
                setPwError('Current password is incorrect.');
            } else {
                setPwError(err?.message || 'Failed to update password.');
            }
        } finally {
            setChangingPw(false);
        }
    };

    const initials = (form.name || 'C').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();

    return (
        <div>
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-secondary">My Profile</h1>
                <p className="text-gray-500 mt-1">Manage your personal information and security</p>
            </div>

            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 mb-6">
                <div className="flex items-center gap-5 pb-6 mb-6 border-b border-gray-100">
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary to-primaryDark flex items-center justify-center text-2xl font-extrabold text-white flex-shrink-0 shadow-md">
                        {initials}
                    </div>
                    <div>
                        <p className="text-xl font-bold text-secondary">{form.name || 'Client'}</p>
                        <p className="text-gray-500 text-sm mt-0.5">{auth.currentUser?.email}</p>
                        <div className="flex items-center gap-2 mt-1.5">
                            <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${client?.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                                {client?.status || 'Active'}
                            </span>
                            {client?.company && <span className="text-xs text-gray-500">{client.company}</span>}
                        </div>
                    </div>
                </div>

                <h2 className="font-bold text-secondary mb-4">Contact Information</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                    {[
                        { label: 'Full Name *', key: 'name', type: 'text', placeholder: 'Your full name' },
                        { label: 'Phone Number', key: 'phone', type: 'tel', placeholder: '+1 234 567 8900' },
                        { label: 'Company', key: 'company', type: 'text', placeholder: 'Your company (optional)' },
                        { label: 'Country', key: 'country', type: 'text', placeholder: 'Your country' },
                        { label: 'City', key: 'city', type: 'text', placeholder: 'Your city' },
                        { label: 'Address', key: 'address', type: 'text', placeholder: 'Street address' },
                    ].map(field => (
                        <div key={field.key}>
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1.5">{field.label}</label>
                            <input
                                type={field.type}
                                value={(form as any)[field.key]}
                                onChange={e => setForm(f => ({ ...f, [field.key]: e.target.value }))}
                                placeholder={field.placeholder}
                                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-primary transition-colors"
                            />
                        </div>
                    ))}
                </div>

                <div className="flex items-center gap-3">
                    <button onClick={handleSave} disabled={saving}
                        className="bg-primary hover:bg-primaryDark text-white px-6 py-2.5 rounded-xl text-sm font-bold transition-all disabled:opacity-60 flex items-center gap-2">
                        {saving ? <><i className="fas fa-spinner fa-spin"></i> Saving...</> : <><i className="fas fa-save"></i> Save Changes</>}
                    </button>
                    {profileMsg && <p className="text-sm font-semibold text-green-600 flex items-center gap-1"><i className="fas fa-check-circle"></i> {profileMsg}</p>}
                </div>
            </div>

            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
                <h2 className="font-bold text-secondary mb-1">Security</h2>
                <p className="text-sm text-gray-500 mb-5">Update your account password</p>

                <div className="space-y-4 max-w-md">
                    {[
                        { label: 'Current Password', key: 'current' },
                        { label: 'New Password', key: 'next' },
                        { label: 'Confirm New Password', key: 'confirm' },
                    ].map(field => (
                        <div key={field.key}>
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1.5">{field.label}</label>
                            <input
                                type="password"
                                value={(pw as any)[field.key]}
                                onChange={e => setPw(p => ({ ...p, [field.key]: e.target.value }))}
                                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-primary transition-colors"
                            />
                        </div>
                    ))}

                    {pwError && <p className="text-sm text-red-600 flex items-center gap-1"><i className="fas fa-exclamation-circle"></i> {pwError}</p>}

                    <div className="flex items-center gap-3">
                        <button onClick={handleChangePw} disabled={changingPw}
                            className="bg-secondary hover:bg-secondary/90 text-white px-6 py-2.5 rounded-xl text-sm font-bold transition-all disabled:opacity-60 flex items-center gap-2">
                            {changingPw ? <><i className="fas fa-spinner fa-spin"></i> Updating...</> : <><i className="fas fa-lock"></i> Update Password</>}
                        </button>
                        {pwMsg && <p className="text-sm font-semibold text-green-600 flex items-center gap-1"><i className="fas fa-check-circle"></i> {pwMsg}</p>}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ClientProfile;

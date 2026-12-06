import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { showToast } from '../lib/toast';
import PasswordInput from './PasswordInput';

/**
 * Customer profile editor. Email is read-only (the backend rejects changes);
 * name, phone, delivery address and password can be updated.
 */
export default function ProfileForm() {
  const { user, updateProfile } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [address, setAddress] = useState(user?.address || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setName(user?.name || '');
    setPhone(user?.phone || '');
    setAddress(user?.address || '');
  }, [user?.id, user?.name, user?.phone, user?.address]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setSaved(false);
    if (phone.trim().length < 7) { setErr('Enter a valid phone number.'); return; }
    if (address.trim().length < 5) { setErr('Enter your delivery address.'); return; }
    if (newPassword) {
      if (newPassword.length < 8) { setErr('New password must be at least 8 characters.'); return; }
      if (newPassword !== confirmPassword) { setErr('New password and confirmation do not match.'); return; }
      if (!currentPassword) { setErr('Enter your current password to set a new one.'); return; }
    }
    setSaving(true);
    try {
      await updateProfile({
        name,
        phone,
        address,
        ...(newPassword ? { current_password: currentPassword, new_password: newPassword } : {}),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSaved(true);
      showToast('Profile updated');
    } catch (e: any) {
      setErr(e?.message || 'Could not save your profile');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid lg:grid-cols-3 gap-6">
      <form onSubmit={submit} className="card p-6 lg:col-span-2 space-y-4">
        <div>
          <h2 className="font-bold text-slate-900">Your details</h2>
          <p className="text-xs text-slate-500 mt-0.5">Used to deliver your orders. Your email cannot be changed.</p>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Full name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className="input" required />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Email</label>
          <input value={user?.email || ''} className="input bg-slate-50 text-slate-500 cursor-not-allowed" readOnly disabled />
          <div className="text-xs text-slate-400 mt-1">Email is locked to your account and cannot be edited.</div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Phone number</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input" placeholder="+91 98765 43210" required />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Delivery address</label>
          <textarea value={address} onChange={(e) => setAddress(e.target.value)} className="input min-h-[90px]" placeholder="Flat / house, street, city, state, PIN code" required />
        </div>

        <div className="pt-4 border-t border-slate-100">
          <h3 className="font-semibold text-slate-900">Change password</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-3">Leave these blank to keep your current password.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Current password</label>
              <PasswordInput value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="input" autoComplete="current-password" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">New password</label>
              <PasswordInput value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="input" autoComplete="new-password" placeholder="At least 8 characters" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Confirm new password</label>
              <PasswordInput value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="input" autoComplete="new-password" />
            </div>
          </div>
        </div>

        {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{err}</div>}
        {saved && <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2">Profile saved.</div>}

        <button disabled={saving} className="btn btn-primary btn-lg">{saving ? 'Saving…' : 'Save changes'}</button>
      </form>

      <aside className="card p-6 h-fit">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-brand-500 to-accent-600 text-white grid place-items-center font-extrabold text-xl">
          {user?.name?.[0]?.toUpperCase() || 'U'}
        </div>
        <div className="mt-3 font-bold text-slate-900">{user?.name}</div>
        <div className="text-sm text-slate-500 break-all">{user?.email}</div>
        <div className="mt-4 space-y-2 text-sm">
          <div>
            <div className="text-xs uppercase tracking-wide text-slate-400">Phone</div>
            <div className="text-slate-700">{user?.phone || 'Not added yet'}</div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wide text-slate-400">Delivery address</div>
            <div className="text-slate-700">{user?.address || 'Not added yet'}</div>
          </div>
        </div>
      </aside>
    </div>
  );
}

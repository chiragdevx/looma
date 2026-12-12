import React, { useState } from 'react';
import { KeyRound, RefreshCw, AlertCircle, LogOut } from 'lucide-react';
import { api } from '../utils/api';

/**
 * Blocks the app for accounts created by an admin until the user replaces the temporary password.
 */
export default function ForcePasswordChange({ currentUser, onChanged, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMsg('');
    if (newPassword.length < 8) return setErrorMsg('New password must be at least 8 characters long.');
    if (newPassword !== confirmPassword) return setErrorMsg('New passwords do not match.');
    if (newPassword === currentPassword) return setErrorMsg('Choose a password different from the temporary one.');
    setIsSaving(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      onChanged();
    } catch (err) {
      setErrorMsg(err.message || 'Could not change the password.');
    } finally {
      setIsSaving(false);
    }
  };

  const inputClass = 'w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]';

  return (
    <div className="min-h-screen bg-[var(--app-bg)] flex items-center justify-center p-4 antialiased text-[var(--text-primary)]">
      <div className="w-full max-w-md bg-[var(--surface)] rounded-3xl border border-[var(--border)] shadow-2xl p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center h-12 w-12 rounded-2xl bg-[var(--brand-primary)] text-white shadow-md">
            <KeyRound className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-display font-extrabold tracking-tight">Set your own password</h1>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Your account <span className="font-mono font-bold text-[var(--text-primary)]">{currentUser?.email}</span> was created with a temporary password. Choose a new one to continue.
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2" role="alert">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="font-medium">{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <input type="email" value={currentUser?.email || ''} autoComplete="username" readOnly hidden />
          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-[var(--text-secondary)]">Temporary password</span>
            <input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} autoComplete="current-password" required className={inputClass} />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-[var(--text-secondary)]">New password (min. 8 characters)</span>
            <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} autoComplete="new-password" required className={inputClass} />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-[var(--text-secondary)]">Confirm new password</span>
            <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" required className={inputClass} />
          </label>
          <button
            type="submit"
            disabled={isSaving}
            className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-xs hover:brightness-105 active:scale-[0.98] transition-all duration-100 shadow-md disabled:opacity-50"
          >
            {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            <span>{isSaving ? 'Saving…' : 'Save password & continue'}</span>
          </button>
        </form>

        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] active:scale-[0.98] transition-transform duration-100"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );
}

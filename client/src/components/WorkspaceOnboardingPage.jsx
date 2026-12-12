import React, { useState } from 'react';
import {
  Store,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  LogOut,
  ShieldCheck,
  Layers,
  Palette
} from 'lucide-react';
import { api } from '../utils/api';

const ACCENT_PRESETS = [
  { id: 'emerald', label: 'Emerald', primary: '#059669', hover: '#047857', subtle: 'rgba(5, 150, 105, 0.12)' },
  { id: 'blue', label: 'Ocean', primary: '#2563EB', hover: '#1D4ED8', subtle: 'rgba(37, 99, 235, 0.12)' },
  { id: 'indigo', label: 'Indigo', primary: '#4F46E5', hover: '#4338CA', subtle: 'rgba(79, 70, 229, 0.12)' },
  { id: 'amber', label: 'Amber', primary: '#D97706', hover: '#B45309', subtle: 'rgba(217, 119, 6, 0.12)' },
  { id: 'rose', label: 'Rose', primary: '#E11D48', hover: '#BE123C', subtle: 'rgba(225, 29, 72, 0.12)' }
];

function previewSlug(name) {
  const clean = String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || 'your-brand';
}

export default function WorkspaceOnboardingPage({ currentUser, onWorkspaceCreated, onLogout }) {
  const [brandName, setBrandName] = useState('');
  const [selectedAccent, setSelectedAccent] = useState(() => localStorage.getItem('looma_accent_color') || 'emerald');
  const [isCreating, setIsCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSelectAccent = (preset) => {
    setSelectedAccent(preset.id);
    localStorage.setItem('looma_accent_color', preset.id);
    document.documentElement.style.setProperty('--brand-primary', preset.primary);
    document.documentElement.style.setProperty('--brand-primary-hover', preset.hover);
    document.documentElement.style.setProperty('--brand-primary-subtle', preset.subtle);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    const cleanName = brandName.trim();
    if (cleanName.length < 2) {
      setErrorMsg('Please enter your brand or store name (at least 2 characters).');
      return;
    }

    setErrorMsg('');
    setIsCreating(true);
    try {
      const res = await api.createWorkspace({ name: cleanName });
      if (onWorkspaceCreated) {
        onWorkspaceCreated(res.user, res.workspace);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Could not create workspace. Please try again.');
    } finally {
      setIsCreating(false);
    }
  };

  const slug = previewSlug(brandName);

  return (
    <div className="min-h-screen bg-[var(--app-bg)] flex items-center justify-center p-4 antialiased text-[var(--text-primary)] relative overflow-hidden transition-colors duration-200">
      {/* Ambient Background Glow */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute -top-40 -right-40 w-[30rem] h-[30rem] bg-emerald-500/10 rounded-full filter blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-[30rem] h-[30rem] bg-teal-500/10 rounded-full filter blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-lg bg-[var(--surface)]/95 backdrop-blur-xl rounded-3xl border border-[var(--border)] shadow-2xl p-7 sm:p-10 space-y-7">
        {/* Top User Strip */}
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-display font-black text-sm shrink-0">
              {(currentUser?.name || currentUser?.email || 'U')[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                {currentUser?.name || 'Welcome'}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate">
                {currentUser?.email}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 border border-[var(--border)] transition cursor-pointer active:scale-[0.98]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>

        {/* Step Header */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 text-[11px] font-bold border border-[var(--border)]">
            <Sparkles className="w-3 h-3" />
            <span>Step 1 of 2 · Workspace Setup</span>
          </div>
          <h1 className="text-2xl font-display font-extrabold text-[var(--text-primary)] tracking-tight">
            Name your brand workspace
          </h1>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            Your workspace keeps your Shopify orders, Shiprocket freight, Meta Ads, and P&L ledger completely isolated and private.
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
            <span className="font-medium">{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleCreate} className="space-y-5">
          <div>
            <label className="block text-xs font-bold text-[var(--text-primary)] mb-2">
              Brand / Store Name
            </label>
            <div className="relative">
              <Store className="w-4 h-4 text-[var(--brand-primary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoFocus
                maxLength={60}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="e.g. Aura Botanicals"
                className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] text-sm font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition"
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-muted)] px-1">
              <span>Workspace ID preview:</span>
              <span className="font-mono font-bold text-[var(--text-secondary)] bg-[var(--surface-subtle)] px-2 py-0.5 rounded-lg border border-[var(--border)]">
                {slug}
              </span>
            </div>
          </div>

          {/* Brand Accent Picker */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)] mb-2">
              <Palette className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
              <span>Workspace Accent</span>
            </label>
            <div className="grid grid-cols-5 gap-2">
              {ACCENT_PRESETS.map((preset) => {
                const isSelected = selectedAccent === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectAccent(preset)}
                    className={`flex flex-col items-center gap-1.5 p-2 rounded-xl border text-center transition-all active:scale-[0.97] cursor-pointer ${
                      isSelected
                        ? 'border-[var(--text-primary)] bg-[var(--surface-subtle)] shadow-xs'
                        : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full shadow-xs"
                      style={{ backgroundColor: preset.primary }}
                    />
                    <span className="text-[10px] font-bold text-[var(--text-secondary)] truncate w-full">
                      {preset.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={isCreating || brandName.trim().length < 2}
            className="w-full flex items-center justify-center gap-2 py-3.5 px-5 bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white font-bold rounded-2xl text-xs transition-all shadow-lg shadow-emerald-500/20 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            <span>{isCreating ? 'Creating Workspace...' : 'Create Workspace & Connect Channels'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        {/* Next Step Preview */}
        <div className="pt-4 border-t border-[var(--border)] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] text-[var(--text-secondary)]">
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-subtle)]/60 border border-[var(--border)]">
            <Layers className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Next: Connect Shopify, Shiprocket & Meta</span>
          </div>
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-subtle)]/60 border border-[var(--border)]">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>You are Workspace Admin</span>
          </div>
        </div>
      </div>
    </div>
  );
}

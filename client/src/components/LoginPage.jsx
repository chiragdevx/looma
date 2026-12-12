import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Lock,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Mail,
  User,
  Eye,
  EyeOff,
  Store
} from 'lucide-react';
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google';
import { api } from '../utils/api';

export default function LoginPage({ onLoginSuccess }) {
  const envGoogleId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
  const [googleClientId, setGoogleClientId] = useState(envGoogleId);
  const [isGoogleConfigured, setIsGoogleConfigured] = useState(Boolean(envGoogleId));
  const [allowDevBypass, setAllowDevBypass] = useState(false);

  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    loadAuthConfig();
  }, []);

  const loadAuthConfig = async () => {
    try {
      const config = await api.getAuthConfig();
      if (config.googleClientId) {
        setGoogleClientId(config.googleClientId);
        setIsGoogleConfigured(true);
      }
      setAllowDevBypass(!!config.allowDevBypass);
    } catch (e) {
      console.warn('Failed to load auth config:', e);
    }
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setIsLoading(true);
    try {
      if (mode === 'signup') {
        const res = await api.registerWithEmail({
          name,
          email,
          password,
          workspaceName: workspaceName.trim() || undefined
        });
        onLoginSuccess(res.user);
      } else {
        const res = await api.loginWithEmail({ email, password });
        onLoginSuccess(res.user);
      }
    } catch (err) {
      setErrorMsg(err.message || (mode === 'signup' ? 'Could not create account.' : 'Invalid email or password.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await api.loginWithGoogle(credentialResponse.credential);
      onLoginSuccess(res.user);
    } catch (err) {
      setErrorMsg(err.message || 'Google authentication failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDevLogin = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await api.loginWithDev({ email: 'admin@buddhaji.com', name: 'Buddhaji Local Admin' });
      onLoginSuccess(res.user);
    } catch (err) {
      setErrorMsg(err.message || 'Admin login failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const passwordValid = password.length >= 8;

  return (
    <div className="min-h-screen bg-[var(--app-bg)] flex items-center justify-center p-4 antialiased text-[var(--text-primary)] relative overflow-hidden transition-colors duration-200">
      {/* Background Graphic Accents */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute -top-40 -right-40 w-[28rem] h-[28rem] bg-emerald-500/10 rounded-full filter blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-[28rem] h-[28rem] bg-teal-500/10 rounded-full filter blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-md bg-[var(--surface)]/95 backdrop-blur-xl rounded-3xl border border-[var(--border)] shadow-2xl p-7 sm:p-9 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center justify-center h-13 w-13 rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-500/25 font-display font-black text-2xl">
            L
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 text-[11px] font-bold border border-[var(--border)] mb-1.5">
              <Sparkles className="h-3 w-3" />
              <span>LOOMA · Green Pixxel</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-display font-extrabold text-[var(--text-primary)] tracking-tight">
              {mode === 'signup' ? 'Create Your LOOMA Account' : 'Welcome back to LOOMA'}
            </h1>
            <p className="text-xs text-[var(--text-muted)] font-medium mt-1">
              {mode === 'signup'
                ? 'Launch your D2C financial intelligence workspace in seconds'
                : 'Real-time P&L, freight reconciliation & unit economics'}
            </p>
          </div>
        </div>

        {/* Segmented Mode Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)]">
          <button
            type="button"
            onClick={() => { setMode('signin'); setErrorMsg(''); }}
            className={`py-2 rounded-xl text-xs font-bold transition-all active:scale-[0.98] cursor-pointer ${
              mode === 'signin'
                ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setMode('signup'); setErrorMsg(''); }}
            className={`py-2 rounded-xl text-xs font-bold transition-all active:scale-[0.98] cursor-pointer ${
              mode === 'signup'
                ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
            <span className="font-medium">{errorMsg}</span>
          </div>
        )}

        {/* Email + Password Form */}
        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          {mode === 'signup' && (
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Pratham Patel"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1.5">
              Work Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="founder@yourbrand.com"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[11px] font-bold text-[var(--text-secondary)]">
                Password
              </label>
              {mode === 'signup' && password.length > 0 && (
                <span className={`text-[10px] font-mono font-bold ${passwordValid ? 'text-emerald-500' : 'text-amber-500'}`}>
                  {passwordValid ? '8+ chars ✓' : 'Min 8 chars'}
                </span>
              )}
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={mode === 'signup' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'Minimum 8 characters' : 'Enter your password'}
                className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mode === 'signup' && (
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1.5">
                Brand / Store Name <span className="text-[var(--text-muted)] font-normal">(optional — or set up next)</span>
              </label>
              <div className="relative">
                <Store className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  placeholder="e.g. Acme D2C"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white font-bold rounded-2xl text-xs transition-all shadow-md shadow-emerald-500/20 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            <span>
              {isLoading
                ? (mode === 'signup' ? 'Creating Account...' : 'Signing In...')
                : (mode === 'signup' ? 'Create Account & Continue' : 'Sign In to LOOMA')}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {/* Google OAuth & Dev Bypass */}
        {(isGoogleConfigured && googleClientId) || allowDevBypass ? (
          <div className="space-y-3">
            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-[var(--border)]" />
              <span className="flex-shrink mx-3 text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-bold">
                or continue with
              </span>
              <div className="flex-grow border-t border-[var(--border)]" />
            </div>

            {isGoogleConfigured && googleClientId && (
              <div className="flex flex-col items-center justify-center">
                <GoogleOAuthProvider clientId={googleClientId}>
                  <GoogleLogin
                    onSuccess={handleGoogleSuccess}
                    onError={() => setErrorMsg('Google login was cancelled or encountered an error.')}
                    theme="outline"
                    size="large"
                    shape="pill"
                    text={mode === 'signup' ? 'signup_with' : 'signin_with'}
                    width="320"
                  />
                </GoogleOAuthProvider>
              </div>
            )}

            {allowDevBypass && (
              <button
                type="button"
                onClick={handleDevLogin}
                disabled={isLoading}
                className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border)] font-semibold rounded-2xl text-xs transition-all shadow-2xs active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5 text-emerald-500" />
                <span>Local Admin Session (Dev Only)</span>
                <ArrowRight className="h-3.5 w-3.5 ml-auto text-[var(--text-muted)]" />
              </button>
            )}
          </div>
        ) : null}

        {/* Feature Highlights */}
        <div className="pt-4 border-t border-[var(--border)] space-y-2 text-[11px] text-[var(--text-secondary)]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span>Isolated multi-tenant workspace per D2C brand</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span>Live Shopify, Shiprocket & Meta Ads reconciliation</span>
          </div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span>HttpOnly encrypted session protection</span>
          </div>
        </div>
      </div>
    </div>
  );
}

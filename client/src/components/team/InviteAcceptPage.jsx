import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Briefcase, 
  Eye, 
  CheckCircle2, 
  AlertCircle, 
  ArrowRight, 
  Sparkles, 
  RefreshCw,
  Lock,
  UserCheck
} from 'lucide-react';
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google';
import { api } from '../../utils/api';

const ROLE_INFO = {
  admin: {
    label: 'Admin',
    icon: ShieldCheck,
    badgeClass: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20',
    description: 'Full workspace authority including team management, integration credentials, and financial economics.'
  },
  manager: {
    label: 'Manager',
    icon: Briefcase,
    badgeClass: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20',
    description: 'Operational authority to edit product economics, delivery rates, manual costs, trigger syncs, and review P&L.'
  },
  basic_access: {
    label: 'Basic Access',
    icon: Eye,
    badgeClass: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20',
    description: 'Read-only access to view executive analytics, delivery rates, channels, and financial ledgers.'
  }
};

export default function InviteAcceptPage({ currentUser, onLoginSuccess }) {
  const [token, setToken] = useState('');
  const [invitation, setInvitation] = useState(null);
  const [isValidating, setIsValidating] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [isAccepting, setIsAccepting] = useState(false);
  const [acceptSuccess, setAcceptSuccess] = useState(false);

  // Auth config for unauthenticated users
  const [googleClientId, setGoogleClientId] = useState('');
  const [isGoogleConfigured, setIsGoogleConfigured] = useState(false);
  const [allowDevBypass, setAllowDevBypass] = useState(false);

  // Email + password join for invitees without Google
  const [joinMode, setJoinMode] = useState('register');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get('token');
    if (!inviteToken) {
      setErrorMsg('No invitation token provided in the URL.');
      setIsValidating(false);
      return;
    }
    setToken(inviteToken);

    // Verify token with backend
    const verify = async () => {
      try {
        const res = await api.verifyInviteToken(inviteToken);
        const data = res?.data || res;
        setInvitation(data);
      } catch (err) {
        setErrorMsg(err.message || 'Invalid or expired invitation link.');
      } finally {
        setIsValidating(false);
      }
    };

    const loadConfig = async () => {
      try {
        const config = await api.getAuthConfig();
        if (config?.googleClientId) {
          setGoogleClientId(config.googleClientId);
          setIsGoogleConfigured(true);
        }
        setAllowDevBypass(!!config?.allowDevBypass);
      } catch (e) {
        console.warn('Failed to load auth config:', e);
      }
    };

    verify();
    loadConfig();
  }, []);

  const handleAcceptInvite = async () => {
    if (!token) return;
    setIsAccepting(true);
    setErrorMsg('');
    try {
      await api.acceptTeamInvitation(token);
      setAcceptSuccess(true);
      setTimeout(() => {
        window.location.href = '/overview';
      }, 1500);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to accept invitation.');
    } finally {
      setIsAccepting(false);
    }
  };

  const handlePasswordJoin = async (event) => {
    event.preventDefault();
    if (!token) return;
    setErrorMsg('');
    if (joinMode === 'register') {
      if (fullName.trim().length < 2) return setErrorMsg('Please enter your full name.');
      if (password.length < 8) return setErrorMsg('Password must be at least 8 characters long.');
      if (password !== confirmPassword) return setErrorMsg('Passwords do not match.');
    } else if (!password) {
      return setErrorMsg('Please enter your password.');
    }
    setIsAccepting(true);
    try {
      const res = await api.joinInvitation({ token, mode: joinMode, name: fullName.trim(), password });
      if (onLoginSuccess) onLoginSuccess(res.user);
      setAcceptSuccess(true);
      setTimeout(() => {
        window.location.href = '/overview';
      }, 1500);
    } catch (err) {
      if (err.status === 409 && joinMode === 'register') {
        setJoinMode('login');
        setPassword('');
        setConfirmPassword('');
      } else if (err.status === 404 && joinMode === 'login') {
        setJoinMode('register');
        setPassword('');
      }
      setErrorMsg(err.message || 'Could not join the workspace.');
    } finally {
      setIsAccepting(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    setIsAccepting(true);
    setErrorMsg('');
    try {
      const res = await api.loginWithGoogle(credentialResponse.credential);
      // Upon login, backend autoAcceptPendingInvitationsForUser automatically accepts this invite
      if (onLoginSuccess) {
        onLoginSuccess(res.user);
      }
      setAcceptSuccess(true);
      setTimeout(() => {
        window.location.href = '/overview';
      }, 1500);
    } catch (err) {
      setErrorMsg(err.message || 'Google authentication failed.');
    } finally {
      setIsAccepting(false);
    }
  };

  const handleDevLoginAccept = async () => {
    if (!invitation?.email) return;
    setIsAccepting(true);
    setErrorMsg('');
    try {
      const res = await api.loginWithDev({
        email: invitation.email,
        name: invitation.email.split('@')[0],
        role: invitation.role
      });
      if (onLoginSuccess) {
        onLoginSuccess(res.user);
      }
      setAcceptSuccess(true);
      setTimeout(() => {
        window.location.href = '/overview';
      }, 1500);
    } catch (err) {
      setErrorMsg(err.message || 'Dev login failed.');
    } finally {
      setIsAccepting(false);
    }
  };

  const roleConfig = ROLE_INFO[invitation?.role] || ROLE_INFO.basic_access;
  const RoleIcon = roleConfig.icon;

  return (
    <div className="min-h-screen bg-[var(--app-bg)] flex items-center justify-center p-4 antialiased text-[var(--text-primary)] relative overflow-hidden transition-colors duration-200">
      
      {/* Background Graphic Accents */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-emerald-500/10 rounded-full filter blur-3xl"></div>
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-teal-500/10 rounded-full filter blur-3xl"></div>
      </div>

      <div className="relative z-10 w-full max-w-lg bg-[var(--surface)] rounded-3xl border border-[var(--border)] shadow-2xl p-8 sm:p-10 space-y-7">
        
        {/* Brand Header */}
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center justify-center h-12 w-12 rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-500/20 mb-1 font-display font-black text-xl">
            L
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 text-xs font-bold border border-[var(--border)] mb-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              <span>LOOMA · Green Pixxel</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-display font-extrabold text-[var(--text-primary)] tracking-tight">
              Workspace Team Invitation
            </h1>
          </div>
        </div>

        {/* Loading State */}
        {isValidating ? (
          <div className="p-8 text-center space-y-3">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[var(--brand-primary)]" />
            <div className="text-xs font-mono text-[var(--text-muted)]">Verifying invitation token...</div>
          </div>
        ) : errorMsg && !invitation ? (
          /* Error State */
          <div className="p-6 rounded-2xl border border-rose-500/20 bg-rose-500/5 space-y-4 text-center">
            <AlertCircle className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
            <div>
              <div className="font-bold text-sm text-[var(--text-primary)]">Invalid or Expired Invitation</div>
              <p className="text-xs text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                {errorMsg}
              </p>
            </div>
            <div className="pt-2">
              <a
                href="/"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:brightness-105 transition"
              >
                <span>Return to Dashboard</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        ) : acceptSuccess ? (
          /* Success State */
          <div className="p-6 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto animate-bounce" />
            <div className="font-display font-bold text-base text-emerald-900 dark:text-emerald-200">
              Welcome to the Workspace!
            </div>
            <p className="text-xs text-emerald-800 dark:text-emerald-300">
              You have successfully joined as <span className="font-bold uppercase">{invitation?.role}</span>. Redirecting you to LOOMA...
            </p>
          </div>
        ) : (
          /* Valid Invitation Details */
          <div className="space-y-6">
            <div className="p-5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] space-y-3">
              <div className="text-xs text-[var(--text-muted)] font-medium">
                You've been invited by <span className="font-bold text-[var(--text-primary)]">{invitation.invitedBy || 'Admin'}</span> to join:
              </div>
              
              <div className="flex items-center justify-between pt-1">
                <div>
                  <div className="font-display font-black text-lg text-[var(--text-primary)]">
                    {invitation.tenantId.toUpperCase()}
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)]">
                    Recipient: {invitation.email}
                  </div>
                </div>

                <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${roleConfig.badgeClass}`}>
                  <RoleIcon className="w-4 h-4" />
                  <span>{roleConfig.label}</span>
                </span>
              </div>

              <p className="text-xs text-[var(--text-secondary)] leading-relaxed pt-2 border-t border-[var(--border)]">
                {roleConfig.description}
              </p>
            </div>

            {errorMsg && (
              <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span className="font-medium">{errorMsg}</span>
              </div>
            )}

            {/* If Current User is already authenticated */}
            {currentUser ? (
              <div className="space-y-3">
                <div className="text-xs text-center text-[var(--text-muted)]">
                  Signed in as <span className="font-bold text-[var(--text-primary)]">{currentUser.email}</span>
                </div>
                <button
                  onClick={handleAcceptInvite}
                  disabled={isAccepting}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-xs hover:brightness-105 active:scale-[0.98] transition-all shadow-md disabled:opacity-50"
                >
                  {isAccepting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                  <span>{isAccepting ? 'Joining Workspace...' : `Accept & Join as ${roleConfig.label}`}</span>
                </button>
              </div>
            ) : (
              /* If User is NOT authenticated, provide sign-in options */
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]" role="tablist">
                  {[['register', 'Set a password'], ['login', 'I have an account']].map(([value, text]) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={joinMode === value}
                      onClick={() => { setJoinMode(value); setErrorMsg(''); setPassword(''); setConfirmPassword(''); }}
                      className={`px-3 py-2 rounded-lg text-xs font-bold active:scale-[0.98] transition-all duration-100 ${joinMode === value ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
                    >
                      {text}
                    </button>
                  ))}
                </div>

                <form onSubmit={handlePasswordJoin} className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-[var(--text-secondary)]">Email</span>
                    <input
                      type="email"
                      value={invitation.email}
                      readOnly
                      autoComplete="username"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-secondary)]"
                    />
                  </label>
                  {joinMode === 'register' && (
                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-[var(--text-secondary)]">Full name</span>
                      <input
                        type="text"
                        value={fullName}
                        onChange={e => setFullName(e.target.value)}
                        autoComplete="name"
                        required
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                      />
                    </label>
                  )}
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-[var(--text-secondary)]">{joinMode === 'register' ? 'Create password (min. 8 characters)' : 'Password'}</span>
                    <input
                      type="password"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      autoComplete={joinMode === 'register' ? 'new-password' : 'current-password'}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                    />
                  </label>
                  {joinMode === 'register' && (
                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-[var(--text-secondary)]">Confirm password</span>
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={e => setConfirmPassword(e.target.value)}
                        autoComplete="new-password"
                        required
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                      />
                    </label>
                  )}
                  <button
                    type="submit"
                    disabled={isAccepting}
                    className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-xs hover:brightness-105 active:scale-[0.98] transition-all duration-100 shadow-md disabled:opacity-50"
                  >
                    {isAccepting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                    <span>{isAccepting ? 'Joining Workspace...' : joinMode === 'register' ? `Create account & join as ${roleConfig.label}` : `Sign in & join as ${roleConfig.label}`}</span>
                  </button>
                </form>

                {isGoogleConfigured && googleClientId && (
                  <div className="text-xs text-center text-[var(--text-muted)] pt-2 border-t border-[var(--border)]">
                    Or sign in with Google using <span className="font-mono font-bold text-[var(--text-primary)]">{invitation.email}</span>:
                  </div>
                )}

                {isGoogleConfigured && googleClientId ? (
                  <div className="flex justify-center pt-1">
                    <GoogleOAuthProvider clientId={googleClientId}>
                      <GoogleLogin
                        onSuccess={handleGoogleSuccess}
                        onError={() => setErrorMsg('Google login was cancelled or encountered an error.')}
                        theme="outline"
                        size="large"
                        shape="pill"
                        text="signin_with"
                        width="300"
                      />
                    </GoogleOAuthProvider>
                  </div>
                ) : null}

                {allowDevBypass && (
                  <div className="pt-2 border-t border-[var(--border)]">
                    <button
                      onClick={handleDevLoginAccept}
                      disabled={isAccepting}
                      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] text-xs font-bold hover:bg-[var(--hover)] active:scale-[0.98] transition"
                    >
                      <Lock className="w-3.5 h-3.5 text-amber-500" />
                      <span>Accept Invitation via Dev Bypass ({invitation.email})</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  );
}

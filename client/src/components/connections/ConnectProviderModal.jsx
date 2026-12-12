import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, 
  Check, 
  AlertCircle, 
  RefreshCw, 
  Key, 
  ExternalLink, 
  Eye, 
  EyeOff, 
  ShieldCheck, 
  ShieldAlert,
  Sparkles,
  Store,
  Layers,
  Search,
  CheckSquare,
  Square,
  Building2,
  User,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ArrowRight,
  Loader2
} from 'lucide-react';
import { api } from '../../utils/api';
import ProviderLogo from '../ui/ProviderLogo';

export default function ConnectProviderModal({
  isOpen,
  onClose,
  provider,
  providerMeta,
  onConnectionSuccess,
  initialMetaToken = null,
  initialShopifyDomain = ''
}) {
  // Shopify Form States (1-Click OAuth is primary)
  const [activeShopifyTab, setActiveShopifyTab] = useState('oauth'); // 'oauth' | 'token'
  const [shopifyDomain, setShopifyDomain] = useState(initialShopifyDomain);
  const [shopifyAccessToken, setShopifyAccessToken] = useState('');
  const [shopifyClientId, setShopifyClientId] = useState('');
  const [shopifyClientSecret, setShopifyClientSecret] = useState('');
  const shopifyAppCredentials = shopifyClientId.trim() && shopifyClientSecret.trim()
    ? { clientId: shopifyClientId.trim(), clientSecret: shopifyClientSecret.trim(), authType: 'client_credentials' }
    : null;

  // Shiprocket Form States
  const [shiprocketEmail, setShiprocketEmail] = useState('');
  const [shiprocketPassword, setShiprocketPassword] = useState('');
  const [lorrigoApiKey, setLorrigoApiKey] = useState('');
  const [lorrigoEmail, setLorrigoEmail] = useState('');
  const [lorrigoPassword, setLorrigoPassword] = useState('');
  const lorrigoAutoLogin = lorrigoEmail.trim() && lorrigoPassword ? { email: lorrigoEmail.trim(), password: lorrigoPassword } : null;
  const lorrigoReady = Boolean(lorrigoApiKey.trim() || lorrigoAutoLogin);

  // Meta Ads Form & Discovery States (1-Click Facebook OAuth + BM/Account Picker)
  const [metaStep, setMetaStep] = useState('auth'); // 'auth' | 'select'
  const [activeMetaTab, setActiveMetaTab] = useState('oauth'); // 'oauth' | 'token'
  const [metaAccessToken, setMetaAccessToken] = useState('');
  const [metaAdAccountId, setMetaAdAccountId] = useState('');
  const [metaCustomAppId, setMetaCustomAppId] = useState('');
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [isDiscoveringMeta, setIsDiscoveringMeta] = useState(false);
  const [metaDiscoveredBms, setMetaDiscoveredBms] = useState([]);
  const [metaDiscoveredUser, setMetaDiscoveredUser] = useState(null);
  const [metaSelectedAccountIds, setMetaSelectedAccountIds] = useState(new Set());
  const [metaSearchQuery, setMetaSearchQuery] = useState('');
  const [metaCollapsedBms, setMetaCollapsedBms] = useState(new Set());

  // UI state toggles
  const [showPassword, setShowPassword] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState(null); // { success: boolean, message: string }
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  useEffect(() => {
    if (isOpen) {
      setTestResult(null);
      setSaveError(null);
      setLorrigoApiKey('');
      setShopifyClientId('');
      setShopifyClientSecret('');
      setLorrigoEmail('');
      setLorrigoPassword('');
      setShowPassword(false);
      setIsTesting(false);
      setIsSaving(false);
      setMetaStep('auth');
      setIsDiscoveringMeta(false);
      setMetaDiscoveredBms([]);
      setMetaDiscoveredUser(null);
      setMetaSelectedAccountIds(new Set());
      setMetaSearchQuery('');
    }
  }, [isOpen, provider]);

  // Flatten all discovered Meta accounts
  const allMetaAccounts = useMemo(() => {
    const list = [];
    for (const bm of metaDiscoveredBms) {
      for (const acc of (bm.accounts || [])) {
        list.push({ ...acc, bmName: bm.businessName, bmId: bm.businessId });
      }
    }
    return list;
  }, [metaDiscoveredBms]);

  // Filter Meta accounts based on search query
  const filteredMetaBms = useMemo(() => {
    const q = metaSearchQuery.trim().toLowerCase();
    if (!q) return metaDiscoveredBms;

    return metaDiscoveredBms.map(bm => {
      const bmMatches = (bm.businessName || '').toLowerCase().includes(q);
      const matchingAccounts = (bm.accounts || []).filter(acc => 
        (acc.name || '').toLowerCase().includes(q) ||
        (acc.id || '').toLowerCase().includes(q) ||
        (acc.accountId || '').toLowerCase().includes(q) ||
        bmMatches
      );

      if (matchingAccounts.length === 0) return null;
      return {
        ...bm,
        accounts: matchingAccounts
      };
    }).filter(Boolean);
  }, [metaDiscoveredBms, metaSearchQuery]);

  if (!isOpen || !provider) return null;

  // Toggle single Meta account checkbox
  const toggleMetaAccount = (accId) => {
    setMetaSelectedAccountIds(prev => {
      const next = new Set(prev);
      if (next.has(accId)) {
        next.delete(accId);
      } else {
        next.add(accId);
      }
      return next;
    });
  };

  // Toggle all accounts in a Meta Business Manager
  const toggleMetaBmAccounts = (bm) => {
    const bmAccIds = (bm.accounts || []).map(a => a.id);
    const allSelected = bmAccIds.every(id => metaSelectedAccountIds.has(id));

    setMetaSelectedAccountIds(prev => {
      const next = new Set(prev);
      if (allSelected) {
        bmAccIds.forEach(id => next.delete(id));
      } else {
        bmAccIds.forEach(id => next.add(id));
      }
      return next;
    });
  };

  // Toggle Select All / Deselect All across entire discovered Meta list
  const toggleMetaSelectAll = () => {
    const allIds = allMetaAccounts.map(a => a.id);
    const allSelected = allIds.every(id => metaSelectedAccountIds.has(id));

    if (allSelected) {
      setMetaSelectedAccountIds(new Set());
    } else {
      setMetaSelectedAccountIds(new Set(allIds));
    }
  };

  // Toggle BM card collapse
  const toggleMetaCollapse = (bmId) => {
    setMetaCollapsedBms(prev => {
      const next = new Set(prev);
      if (next.has(bmId)) {
        next.delete(bmId);
      } else {
        next.add(bmId);
      }
      return next;
    });
  };

  // Discover Accessible Meta Accounts (Step 1 -> Step 2)
  const handleDiscoverMetaAccounts = async (overrideToken = null) => {
    const token = (overrideToken || metaAccessToken || '').trim();
    if (!token) {
      setSaveError('Please enter a Facebook User or System Access Token.');
      return;
    }

    setIsDiscoveringMeta(true);
    setTestResult(null);
    setSaveError(null);

    try {
      const res = await api.discoverMetaAccounts({ accessToken: token });
      if (res && res.success) {
        setMetaDiscoveredBms(res.businessManagers || []);
        setMetaDiscoveredUser(res.user || null);

        // Pre-select all ACTIVE accounts by default
        const defaultSelected = new Set();
        const allAccs = [];
        for (const bm of (res.businessManagers || [])) {
          for (const acc of (bm.accounts || [])) {
            allAccs.push(acc);
            if (acc.status === 'ACTIVE') {
              defaultSelected.add(acc.id);
            }
          }
        }

        // If no ACTIVE accounts found, select all
        if (defaultSelected.size === 0 && allAccs.length > 0) {
          allAccs.forEach(a => defaultSelected.add(a.id));
        }

        setMetaSelectedAccountIds(defaultSelected);
        setMetaStep('select');
      } else {
        setSaveError(res?.error || 'Failed to discover Meta ad accounts. Please check your token.');
      }
    } catch (err) {
      setSaveError(err.message || 'Error communicating with Meta Marketing API.');
    } finally {
      setIsDiscoveringMeta(false);
    }
  };

  // Auto-discover if initialMetaToken was provided via OAuth redirect
  useEffect(() => {
    if (initialMetaToken && provider === 'meta') {
      setMetaAccessToken(initialMetaToken);
      handleDiscoverMetaAccounts(initialMetaToken);
    }
  }, [initialMetaToken, provider]);

  // Listen for OAuth token posted from Facebook login popup window
  useEffect(() => {
    const handleOAuthMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'META_OAUTH_TOKEN' && event.data?.token) {
        const token = event.data.token;
        setMetaAccessToken(token);
        setIsRedirecting(false);
        handleDiscoverMetaAccounts(token);
      }
    };
    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, []);

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    setSaveError(null);

    try {
      let payload = {};
      if (provider === 'shopify') {
        payload = shopifyAppCredentials
          ? { storeDomain: shopifyDomain.trim(), ...shopifyAppCredentials }
          : { storeDomain: shopifyDomain.trim(), accessToken: shopifyAccessToken.trim() };
      } else if (provider === 'shiprocket') {
        payload = { email: shiprocketEmail.trim(), password: shiprocketPassword.trim() };
      } else if (provider === 'lorrigo') {
        payload = { apiKey: lorrigoApiKey.trim() };
      } else if (provider === 'meta') {
        const testActId = metaAdAccountId.trim() || 'act_test';
        payload = { adAccountId: testActId, accessToken: metaAccessToken.trim() };
      }

      const res = await api.verifyProviderCredentials(provider, payload);
      const data = res?.data || res;

      if (data && data.connected) {
        let msg = 'Connection verified successfully!';
        if (data.shopName) msg = `Verified: Connected to ${data.shopName} (${data.currency || 'INR'})`;
        else if (data.accountName) msg = `Verified: Connected to ${data.accountName}`;
        setTestResult({ success: true, message: msg });
      } else {
        setTestResult({ 
          success: false, 
          message: data?.error || 'Authentication check failed. Please review your credentials.' 
        });
      }
    } catch (err) {
      setTestResult({ success: false, message: err.message || 'Connection test failed' });
    } finally {
      setIsTesting(false);
    }
  };

  const handleConnectAndSave = async (e, force = false) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    setSaveError(null);

    try {
      let payload = {};
      if (provider === 'shopify') {
        const domain = shopifyDomain.trim();
        if (!domain || (!shopifyAccessToken.trim() && !shopifyAppCredentials)) {
          throw new Error('Please provide the Store Domain and either an Admin API Access Token or the app Client ID and Client Secret.');
        }
        payload = shopifyAppCredentials
          ? { storeDomain: domain, ...shopifyAppCredentials }
          : { storeDomain: domain, accessToken: shopifyAccessToken.trim(), authType: 'direct_api' };
      } else if (provider === 'shiprocket') {
        if (!shiprocketEmail.trim() || !shiprocketPassword.trim()) {
          throw new Error('Please provide both Shiprocket Email and Password.');
        }
        payload = { email: shiprocketEmail.trim(), password: shiprocketPassword.trim(), forceConnect: Boolean(force) };
      } else if (provider === 'lorrigo') {
        payload = { apiKey: lorrigoApiKey.trim(), ...(lorrigoAutoLogin && { autoLogin: lorrigoAutoLogin }) };
      } else if (provider === 'meta') {
        const token = metaAccessToken.trim();
        if (!token) {
          throw new Error('Please enter a Facebook User or System Access Token.');
        }

        if (metaStep === 'select') {
          const selectedObjects = allMetaAccounts.filter(a => metaSelectedAccountIds.has(a.id));
          if (selectedObjects.length === 0 && !force) {
            throw new Error('Please select at least one ad account to connect.');
          }
          payload = {
            accessToken: token,
            selectedAdAccounts: selectedObjects,
            fbUser: metaDiscoveredUser,
            forceConnect: Boolean(force)
          };
        } else {
          // Direct Single Account Fallback
          const actId = metaAdAccountId.trim();
          if (!actId && !force) {
            throw new Error('Please click "Discover Ad Accounts" or enter an Ad Account ID.');
          }
          payload = { adAccountId: actId, accessToken: token, forceConnect: Boolean(force) };
        }
      }

      const result = await api.connectProvider(provider, payload);
      if (onConnectionSuccess) {
        onConnectionSuccess(result);
      }
      onClose();
    } catch (err) {
      setSaveError(err.message || 'Failed to save connection credentials');
    } finally {
      setIsSaving(false);
    }
  };

  const handleShopifyOAuthRedirect = () => {
    const domain = shopifyDomain.trim();
    if (!domain) {
      setSaveError('Please enter your Shopify store domain to begin.');
      return;
    }
    window.location.href = api.getShopifyOAuthUrl(domain);
  };

  const handleMetaOAuthRedirect = async () => {
    setIsRedirecting(true);
    setSaveError(null);
    try {
      const res = await api.getMetaOAuthUrlConfig(metaCustomAppId.trim() || null);
      const authUrl = res?.authUrl;

      if (!authUrl) {
        window.location.href = api.getMetaOAuthUrl(metaCustomAppId.trim() || null);
        return;
      }

      // Use direct same-tab OAuth redirect (100% reliable across mobile, webviews, and desktop browsers)
      window.location.href = authUrl;
    } catch (err) {
      console.warn('Direct OAuth URL fallback:', err);
      window.location.href = api.getMetaOAuthUrl(metaCustomAppId.trim() || null);
    }
  };

  const totalMetaSelected = metaSelectedAccountIds.size;
  const isAllMetaSelected = allMetaAccounts.length > 0 && allMetaAccounts.every(a => metaSelectedAccountIds.has(a.id));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-md animate-in fade-in duration-150">
      <div 
        className={`modal-spring bg-[var(--surface)] border border-[var(--border)] rounded-3xl w-full ${
          provider === 'meta' && metaStep === 'select' ? 'max-w-2xl' : 'max-w-lg'
        } overflow-hidden shadow-2xl flex flex-col max-h-[90vh]`}
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="px-6 py-4.5 border-b border-[var(--border)] flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <ProviderLogo provider={provider} size="lg" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold font-sans text-[var(--text-primary)]">
                  Connect {providerMeta?.name || provider.toUpperCase()}
                </h3>
                <span className="flex items-center gap-1 text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">
                  <ShieldCheck className="w-3 h-3 text-emerald-600" />
                  AES-256
                </span>
              </div>
              <p className="text-xs font-sans text-[var(--text-muted)] font-medium mt-0.5">
                {providerMeta?.tagline || 'Connect your business account'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="btn-tactile p-2 rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body / Scrollable Form */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs font-sans">
          
          {/* Provider 1: SHOPIFY */}
          {provider === 'shopify' && (
            <div className="space-y-4">
              <div className="flex rounded-xl p-1 bg-[var(--surface-subtle)] border border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setActiveShopifyTab('oauth')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeShopifyTab === 'oauth'
                      ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-500" />
                  <span>1-Click Shopify Connect</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveShopifyTab('token')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeShopifyTab === 'token'
                      ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Key className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>Advanced (Token)</span>
                </button>
              </div>

              {activeShopifyTab === 'token' ? (
                <div className="space-y-3.5">
                  <div>
                    <label className="block font-bold text-[var(--text-primary)] mb-1">
                      Shopify Store Domain
                    </label>
                    <input
                      type="text"
                      placeholder="your-store.myshopify.com"
                      value={shopifyDomain}
                      onChange={(e) => setShopifyDomain(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden focus:border-[var(--brand-primary)]"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-[var(--text-primary)] mb-1">
                      Admin API Access Token
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        placeholder="shpat_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                        value={shopifyAccessToken}
                        onChange={(e) => setShopifyAccessToken(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden focus:border-[var(--brand-primary)] pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Or, for a Dev Dashboard app, enter its Client ID and Client Secret instead. LOOMA renews the 24-hour token automatically.
                    </p>
                    <input
                      type="text"
                      aria-label="Shopify app Client ID"
                      placeholder="Client ID"
                      autoComplete="off"
                      spellCheck={false}
                      value={shopifyClientId}
                      onChange={(e) => setShopifyClientId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden focus:border-[var(--brand-primary)]"
                    />
                    <input
                      type="password"
                      aria-label="Shopify app Client Secret"
                      placeholder="Client Secret"
                      autoComplete="new-password"
                      value={shopifyClientSecret}
                      onChange={(e) => setShopifyClientSecret(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden focus:border-[var(--brand-primary)]"
                    />
                  </div>

                  <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl text-[11px] text-[var(--text-muted)] space-y-1">
                    <p>Use the Admin API access token from the app installed on this store.</p>
                    <a href="https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens"
                      target="_blank" rel="noreferrer" className="inline-block underline underline-offset-2">
                      Shopify access token guide
                    </a>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className="block font-bold text-[var(--text-primary)] mb-1">
                      Shopify Store Domain
                    </label>
                    <input
                      type="text"
                      placeholder="your-store.myshopify.com"
                      value={shopifyDomain}
                      onChange={(e) => setShopifyDomain(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden focus:border-[var(--brand-primary)]"
                    />
                  </div>
                  <div className="p-3.5 bg-blue-500/10 border border-blue-500/20 rounded-2xl text-xs text-blue-700 dark:text-blue-300 space-y-1">
                    <div className="font-bold">OAuth App Installation</div>
                    <p className="text-[11px] leading-relaxed">
                      Clicking continue will redirect you to Shopify to authorize LOOMA's read access to your orders and catalog.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Provider 2: SHIPROCKET */}
          {provider === 'shiprocket' && (
            <div className="space-y-3.5">
              <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[11px] text-[var(--text-primary)]">
                    Quick 20-Second API Setup
                  </span>
                  <a
                    href="https://app.shiprocket.in/seller/settings/api"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-white font-bold text-[10px] hover:opacity-90 transition active:scale-[0.98]"
                  >
                    <span>Open Shiprocket API Page</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  Shiprocket uses a dedicated <strong>API User</strong> (Settings → API → Add New API User). Paste those credentials once below — LOOMA auto-detects your channels/warehouses and refreshes the 10-day token automatically.
                </p>
              </div>

              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1">
                  Shiprocket API User Email
                </label>
                <input
                  type="email"
                  placeholder="logistics@yourbrand.com"
                  value={shiprocketEmail}
                  onChange={(e) => setShiprocketEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden focus:border-[var(--brand-primary)]"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1">
                  Shiprocket Account Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••••••"
                    value={shiprocketPassword}
                    onChange={(e) => setShiprocketPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden focus:border-[var(--brand-primary)] pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl text-[11px] text-[var(--text-muted)] leading-relaxed">
                LOOMA authenticates with Shiprocket REST API to ingest courier tracking AWBs, NDR events, delivery statuses, and actual billed freight deductions.
              </div>
            </div>
          )}

          {provider === 'lorrigo' && (
            <div className="space-y-3.5">
              <p className="text-[var(--text-muted)]">
                Create an API key in Lorrigo under Settings → API. LOOMA checks the key using the pickup address list.
              </p>
              <div>
                <label htmlFor="lorrigo-api-key" className="block font-bold text-[var(--text-primary)] mb-1">
                  Lorrigo API key
                </label>
                <input
                  id="lorrigo-api-key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={lorrigoApiKey}
                  onChange={(e) => {
                    setLorrigoApiKey(e.target.value);
                    setTestResult(null);
                    setSaveError(null);
                  }}
                  disabled={isTesting || isSaving}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:border-[var(--brand-primary)]"
                />
              </div>
              <div className="space-y-2 pt-1">
                <p className="text-[var(--text-muted)]">
                  Optional: add your Lorrigo login so LOOMA can issue a new API key automatically if this one is revoked or stops working. The login is stored encrypted. Leave the API key empty to have LOOMA create one.
                </p>
                <input
                  type="email"
                  aria-label="Lorrigo login email"
                  placeholder="Lorrigo login email"
                  autoComplete="off"
                  value={lorrigoEmail}
                  onChange={(e) => { setLorrigoEmail(e.target.value); setSaveError(null); }}
                  disabled={isTesting || isSaving}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] text-xs focus:border-[var(--brand-primary)]"
                />
                <input
                  type="password"
                  aria-label="Lorrigo login password"
                  placeholder="Lorrigo login password"
                  autoComplete="new-password"
                  value={lorrigoPassword}
                  onChange={(e) => { setLorrigoPassword(e.target.value); setSaveError(null); }}
                  disabled={isTesting || isSaving}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] text-xs focus:border-[var(--brand-primary)]"
                />
              </div>
            </div>
          )}

          {/* Provider 3: META ADS (Madgicx Multi-Account Flow) */}
          {provider === 'meta' && (
            <div className="space-y-4">
              {metaStep === 'auth' ? (
                /* STEP 1: Facebook Authentication & Account Discovery */
                <div className="space-y-4">
                  {/* Mode Selector */}
                  <div className="flex rounded-xl p-1 bg-[var(--surface-subtle)] border border-[var(--border)]">
                    <button
                      type="button"
                      onClick={() => setActiveMetaTab('oauth')}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        activeMetaTab === 'oauth'
                          ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                      <span>1-Click Facebook OAuth</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveMetaTab('token')}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        activeMetaTab === 'token'
                          ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Key className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                      <span>Advanced (Token)</span>
                    </button>
                  </div>

                  {activeMetaTab === 'token' ? (
                    <div className="space-y-3.5">
                      <div>
                        <label className="block font-bold text-[var(--text-primary)] mb-1">
                          Facebook Graph API / System User Access Token
                        </label>
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            placeholder="EAABxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                            value={metaAccessToken}
                            onChange={(e) => setMetaAccessToken(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden focus:border-[var(--brand-primary)] pr-10"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      {/* Primary CTA: Discover Accounts */}
                      <button
                        type="button"
                        onClick={() => handleDiscoverMetaAccounts()}
                        disabled={isDiscoveringMeta || !metaAccessToken.trim()}
                        className="w-full py-2.5 px-4 rounded-xl font-bold font-sans text-xs bg-indigo-600 hover:bg-indigo-700 text-white transition flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                      >
                        {isDiscoveringMeta ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Discovering Business Managers & Accounts…</span>
                          </>
                        ) : (
                          <>
                            <Layers className="w-3.5 h-3.5" />
                            <span>Discover Business Managers &amp; Ad Accounts</span>
                            <ArrowRight className="w-3.5 h-3.5 ml-1" />
                          </>
                        )}
                      </button>

                      <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl text-[11px] text-[var(--text-muted)] space-y-1">
                        <div className="font-bold text-[var(--text-secondary)]">Token Permissions:</div>
                        <p className="leading-relaxed">
                          Requires <code className="text-[10px]">ads_read, business_management</code> permissions to discover all accessible Ad Accounts across your Business Managers.
                        </p>
                      </div>

                      {/* Expandable Manual Single ID fallback */}
                      <details className="text-[11px] text-[var(--text-muted)] border-t border-[var(--border)] pt-2.5">
                        <summary className="cursor-pointer font-bold text-[var(--text-secondary)] hover:underline">
                          Or connect a single Ad Account ID directly
                        </summary>
                        <div className="mt-2 space-y-1">
                          <label className="block font-bold text-[var(--text-primary)]">Meta Ad Account ID</label>
                          <input
                            type="text"
                            placeholder="act_123456789012345"
                            value={metaAdAccountId}
                            onChange={(e) => setMetaAdAccountId(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden"
                          />
                        </div>
                      </details>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="p-4 bg-[var(--brand-primary-subtle)] border border-[var(--brand-primary)]/20 rounded-2xl text-xs text-[var(--text-primary)] space-y-2">
                        <div className="font-bold flex items-center gap-2 text-[var(--brand-primary)] dark:text-emerald-400">
                          <Store className="w-4 h-4" />
                          <span>1-Click Facebook Authentication</span>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                          Authorize LOOMA with your Facebook profile to automatically discover all Business Managers and select which Ad Accounts to track.
                        </p>
                      </div>

                      <details className="text-[11px] text-[var(--text-muted)]">
                        <summary className="cursor-pointer font-semibold hover:text-[var(--text-primary)] select-none">
                          Advanced: Custom Meta App ID
                        </summary>
                        <div className="mt-2.5 space-y-2.5 pl-1">
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                              Custom Facebook App ID
                            </label>
                            <input
                              type="text"
                              value={metaCustomAppId}
                              onChange={(e) => setMetaCustomAppId(e.target.value)}
                              placeholder="Enter Meta App ID (optional)"
                              className="w-full px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-xs focus:outline-hidden focus:border-[var(--brand-primary)]"
                            />
                          </div>
                          <p className="leading-relaxed text-[10px] text-[var(--text-muted)]">
                            Redirect URI: <code className="px-1 py-0.5 rounded bg-[var(--surface-subtle)] text-[var(--text-primary)] font-mono text-[9px]">{typeof window !== 'undefined' ? `${window.location.origin}/connections` : '/connections'}</code>
                          </p>
                        </div>
                      </details>
                    </div>
                  )}
                </div>
              ) : (
                /* STEP 2: Madgicx-style Account & Business Manager Selector */
                <div className="space-y-3.5">
                  {/* User Profile Bar & Back Button */}
                  <div className="flex items-center justify-between gap-3 p-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                        {metaDiscoveredUser?.name ? metaDiscoveredUser.name.charAt(0).toUpperCase() : 'F'}
                      </div>
                      <div className="min-w-0">
                        <span className="font-bold text-xs font-sans text-[var(--text-primary)] truncate block">
                          {metaDiscoveredUser?.name || 'Facebook User'}
                        </span>
                        {metaDiscoveredUser?.email && (
                          <span className="text-[10px] font-mono text-[var(--text-muted)] truncate block">
                            {metaDiscoveredUser.email}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setMetaStep('auth')}
                      className="text-xs font-bold font-sans text-[var(--brand-primary)] hover:underline flex items-center gap-1 py-1 px-2 rounded-lg cursor-pointer shrink-0"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Change Token</span>
                    </button>
                  </div>

                  {/* Search Bar & Select All */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
                      <input
                        type="text"
                        placeholder="Search ad accounts or BM..."
                        value={metaSearchQuery}
                        onChange={(e) => setMetaSearchQuery(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] text-xs font-sans focus:outline-hidden focus:border-[var(--brand-primary)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={toggleMetaSelectAll}
                      className="text-xs font-bold font-sans text-[var(--brand-primary)] hover:underline py-1.5 px-2 cursor-pointer shrink-0"
                    >
                      {isAllMetaSelected ? 'Deselect All' : 'Select All'}
                    </button>
                  </div>

                  {/* Grouped Business Managers & Accounts */}
                  <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
                    {filteredMetaBms.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border)] rounded-2xl">
                        No ad accounts match your search.
                      </div>
                    ) : (
                      filteredMetaBms.map(bm => {
                        const bmAccIds = (bm.accounts || []).map(a => a.id);
                        const selectedInBm = bmAccIds.filter(id => metaSelectedAccountIds.has(id)).length;
                        const isAllBmSelected = bmAccIds.length > 0 && selectedInBm === bmAccIds.length;
                        const isCollapsed = metaCollapsedBms.has(bm.businessId);

                        return (
                          <div 
                            key={bm.businessId}
                            className="border border-[var(--border)] rounded-2xl overflow-hidden bg-[var(--surface)] shadow-2xs"
                          >
                            {/* BM Header */}
                            <div className="px-3.5 py-2.5 bg-[var(--surface-subtle)] border-b border-[var(--border)] flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => toggleMetaCollapse(bm.businessId)}
                                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer"
                                >
                                  {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                                </button>
                                <div className="p-1 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                                  {bm.businessId === 'personal' ? (
                                    <User className="w-3 h-3" />
                                  ) : (
                                    <Building2 className="w-3 h-3" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <span className="font-bold text-xs font-sans text-[var(--text-primary)] truncate block">
                                    {bm.businessName || 'Business Manager'}
                                  </span>
                                  <span className="text-[10px] font-mono text-[var(--text-muted)]">
                                    {selectedInBm} of {bm.accounts.length} selected
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => toggleMetaBmAccounts(bm)}
                                className="text-[11px] font-bold font-sans text-[var(--brand-primary)] hover:underline px-2 py-0.5 rounded-lg transition cursor-pointer shrink-0"
                              >
                                {isAllBmSelected ? 'Deselect BM' : 'Select All BM'}
                              </button>
                            </div>

                            {/* Account Rows */}
                            {!isCollapsed && (
                              <div className="divide-y divide-[var(--border)]">
                                {bm.accounts.map(acc => {
                                  const isSelected = metaSelectedAccountIds.has(acc.id);
                                  const isActive = acc.status === 'ACTIVE';

                                  return (
                                    <div 
                                      key={acc.id}
                                      onClick={() => toggleMetaAccount(acc.id)}
                                      className={`px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/70 transition cursor-pointer ${
                                        isSelected ? 'bg-indigo-500/5' : ''
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="text-[var(--brand-primary)] shrink-0">
                                          {isSelected ? (
                                            <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                          ) : (
                                            <Square className="w-4 h-4 text-[var(--text-muted)]" />
                                          )}
                                        </div>
                                        <div className="min-w-0">
                                          <div className="flex items-center gap-2">
                                            <span className="font-bold text-xs font-sans text-[var(--text-primary)] truncate">
                                              {acc.name}
                                            </span>
                                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-md bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]">
                                              {acc.currency}
                                            </span>
                                          </div>
                                          <span className="text-[10px] font-mono text-[var(--text-muted)] block mt-0.5">
                                            {acc.id}
                                          </span>
                                        </div>
                                      </div>

                                      <div className="shrink-0">
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                          isActive
                                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/20'
                                            : 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20'
                                        }`}>
                                          {acc.status}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Test Status Banner */}
          {testResult && (
            <div className={`p-3 rounded-2xl border flex items-start gap-2.5 text-xs animate-in fade-in duration-100 ${
              testResult.success
                ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/20'
                : 'bg-rose-500/10 text-rose-800 dark:text-rose-300 border-rose-500/20'
            }`}>
              {testResult.success ? (
                <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed font-medium">{testResult.message}</span>
            </div>
          )}

          {/* Save Error Banner */}
          {saveError && (
            <div className="p-3 bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20 rounded-2xl flex flex-col gap-2.5 text-xs animate-in fade-in duration-100">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed font-medium">{saveError}</span>
              </div>
              {provider !== 'lorrigo' && provider !== 'shopify' && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={(e) => handleConnectAndSave(e, true)}
                  disabled={isSaving}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 border border-amber-500/30 transition-all cursor-pointer flex items-center gap-1.5 shadow-xs"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Connect Anyway (Save Offline)</span>
                </button>
              </div>
              )}
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-[var(--border)] flex items-center justify-between font-sans">
          {provider === 'shopify' && activeShopifyTab === 'oauth' ? (
            <div className="flex items-center justify-between w-full">
              <button
                type="button"
                onClick={onClose}
                className="btn-tactile gp-button-secondary text-xs px-4 py-2 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleShopifyOAuthRedirect}
                className="btn-tactile gp-button-primary text-xs px-4 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <span>Redirect to Shopify</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : provider === 'meta' && activeMetaTab === 'oauth' && metaStep === 'auth' ? (
            <div className="flex items-center justify-between w-full">
              <button
                type="button"
                onClick={onClose}
                className="btn-tactile gp-button-secondary text-xs px-4 py-2 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleMetaOAuthRedirect}
                disabled={isRedirecting}
                className="btn-tactile gp-button-primary text-xs px-4 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-60"
              >
                {isRedirecting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Connecting…</span>
                  </>
                ) : (
                  <>
                    <span>Continue with Facebook</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          ) : provider === 'meta' && metaStep === 'select' ? (
            /* Madgicx Step 2 Footer */
            <div className="flex items-center justify-between w-full gap-3">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                <span className="font-extrabold font-mono tabular-nums text-[var(--text-primary)]">{totalMetaSelected}</span> ad account{totalMetaSelected === 1 ? '' : 's'} selected
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSaving}
                  className="btn-tactile gp-button-secondary text-xs px-4 py-2 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConnectAndSave}
                  disabled={isSaving || totalMetaSelected === 0}
                  className="btn-tactile gp-button-primary text-xs px-4 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>{isSaving ? 'Connecting…' : `Connect ${totalMetaSelected} Account${totalMetaSelected === 1 ? '' : 's'}`}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Standard Direct API Footer */
            <div className="flex items-center justify-between w-full gap-3">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isTesting || isSaving || (provider === 'lorrigo' && !lorrigoApiKey.trim())}
                className="btn-tactile gp-button-secondary text-xs px-3.5 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${isTesting ? 'animate-spin' : ''}`} />
                <span>{isTesting ? 'Verifying…' : 'Test Connection'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSaving}
                  className="btn-tactile gp-button-secondary text-xs px-4 py-2 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConnectAndSave}
                  disabled={isSaving || isTesting || (provider === 'lorrigo' && !lorrigoReady)}
                  className="btn-tactile gp-button-primary text-xs px-4 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  <span>{isSaving ? 'Connecting…' : 'Connect & Save'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

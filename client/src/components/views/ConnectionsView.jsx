import React, { useState, useEffect, useRef } from 'react';
import { 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle, 
  Clock, 
  History, 
  Lock, 
  X, 
  ChevronRight,
  Info,
  Sliders,
  Filter,
  Unlink,
  Link2,
  Plus,
  MoreHorizontal,
  Target
} from 'lucide-react';
import { api } from '../../utils/api';
import { useSyncContext } from '../../context/SyncContext';
import DataTable from '../ui/DataTable';
import ProviderLogo from '../ui/ProviderLogo';
import LogisticsScopeModal from '../LogisticsScopeModal';
import MetaAccountScopeModal from '../connections/MetaAccountScopeModal';
import MetaAttributionModal from '../connections/MetaAttributionModal';
import ConnectProviderModal from '../connections/ConnectProviderModal';
import DisconnectConfirmModal from '../connections/DisconnectConfirmModal';


// Clean, user-friendly provider metadata
const PROVIDER_METADATA = {
  shopify: {
    name: 'Shopify',
    tagline: 'Orders, products and sales data',
    category: 'Commerce'
  },
  shiprocket: {
    name: 'Shiprocket',
    tagline: 'Shipping, delivery and freight data',
    category: 'Logistics'
  },
  lorrigo: {
    name: 'Lorrigo',
    tagline: 'Connect a Lorrigo logistics account',
    category: 'Logistics'
  },
  meta: {
    name: 'Meta Ads',
    tagline: 'Ad spend, campaigns and results',
    category: 'Advertising'
  },
  woocommerce: {
    name: 'WooCommerce',
    tagline: 'Sync your store and order data',
    category: 'Commerce'
  },
  google_ads: {
    name: 'Google Ads',
    tagline: 'Search, Shopping, and YouTube ad spend',
    category: 'Advertising'
  },
  amazon_in: {
    name: 'Amazon India',
    tagline: 'Marketplace orders, fees and settlements',
    category: 'Marketplace'
  },
  razorpay: {
    name: 'Razorpay',
    tagline: 'Payment gateway fees and settlements',
    category: 'Payments'
  }
};

/**
 * Robust, human-readable freshness timestamp formatter.
 * Guarantees zero "undefinedm ago", "NaN", or "Invalid Date" output.
 */
export function formatLastSync(timestamp) {
  if (!timestamp) return 'Never synced';
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return 'Never synced';

  const elapsedMs = Date.now() - date.getTime();
  if (elapsedMs < 0) return 'Just now';

  const elapsedMinutes = Math.floor(elapsedMs / (1000 * 60));
  if (elapsedMinutes < 2) return 'Just now';
  if (elapsedMinutes < 60) return `${elapsedMinutes} mins ago`;

  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours === 1) return '1 hour ago';
  if (elapsedHours < 24) return `${elapsedHours} hours ago`;

  const elapsedDays = Math.floor(elapsedHours / 24);
  if (elapsedDays === 1) return 'Yesterday';
  if (elapsedDays < 30) return `${elapsedDays} days ago`;

  return date.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
}

function ConnectionStatusPill({ status }) {
  const norm = String(status || '').toUpperCase().trim();

  switch (norm) {
    case 'CONNECTED':
    case 'SUCCESS':
    case 'HEALTHY':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold font-sans bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 shadow-2xs">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
          <span>Connected</span>
        </span>
      );

    case 'SYNCING':
    case 'IN_PROGRESS':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold font-sans bg-teal-500/10 text-teal-700 dark:text-teal-300 border border-teal-500/20 shadow-2xs">
          <RefreshCw className="w-3 h-3 animate-spin text-teal-600 dark:text-teal-400" />
          <span>Syncing</span>
        </span>
      );

    case 'NEEDS_CONFIGURATION':
    case 'SCOPE_REQUIRED':
    case 'STALE':
    case 'AGING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold font-sans bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20 shadow-2xs">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
          <span>{norm === 'STALE' ? 'Stale' : norm === 'SCOPE_REQUIRED' ? 'Scope required' : 'Needs Attention'}</span>
        </span>
      );

    case 'ERROR':
    case 'FAILED':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold font-sans bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20 shadow-2xs">
          <AlertCircle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
          <span>Failed</span>
        </span>
      );

    case 'COMING_SOON':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold font-sans bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]">
          <span>Coming Soon</span>
        </span>
      );

    case 'DISCONNECTED':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold font-sans bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20">
          <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
          <span>Disconnected</span>
        </span>
      );

    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold font-sans bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]">
          <span>Not Connected</span>
        </span>
      );
  }
}

export default function ConnectionsView({ embedded = false } = {}) {
  const { refreshCounter } = useSyncContext();
  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncingProvider, setSyncingProvider] = useState(null);
  const [selectedConnectionForDetails, setSelectedConnectionForDetails] = useState(null);
  const [syncRuns, setSyncRuns] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const [isScopeModalOpen, setScopeModalOpen] = useState(false);
  const [scopeProvider, setScopeProvider] = useState('shiprocket');
  const [isMetaScopeModalOpen, setMetaScopeModalOpen] = useState(false);
  const [isMetaAttributionModalOpen, setMetaAttributionModalOpen] = useState(false);
  const [connectModalProvider, setConnectModalProvider] = useState(null);
  const [disconnectModalConn, setDisconnectModalConn] = useState(null);
  const [pendingMetaToken, setPendingMetaToken] = useState(null);
  const [openMenuProvider, setOpenMenuProvider] = useState(null);
  const [activeFilterTab, setActiveFilterTab] = useState('all'); // 'all' | 'active' | 'upcoming'
  const menuRef = useRef(null);

  // Close contextual action menu on click outside or Escape
  useEffect(() => {
    if (!openMenuProvider) return;
    const handleOutsideClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpenMenuProvider(null);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpenMenuProvider(null);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuProvider]);

  const showNotification = (msg, type = 'info') => {
    setToastMessage({ msg, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const loadConnections = async () => {
    setLoading(true);
    try {
      const data = await api.getConnections();
      setConnections(data || []);
    } catch (err) {
      console.error('Failed to load connections:', err);
      showNotification(err.message || 'Failed to load connections', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConnections();
  }, [refreshCounter]);

  // Handle OAuth callback status from redirect or hash
  useEffect(() => {
    // 1. Check URL fragment hash for Facebook OAuth token (response_type=token)
    const hash = window.location.hash.replace(/^#/, '');
    const hashParams = new URLSearchParams(hash);
    const accessTokenFromHash = hashParams.get('access_token');

    // 2. Check query params for token / error / connected
    const params = new URLSearchParams(window.location.search);
    const tokenFromQuery = params.get('token');
    const metaToken = accessTokenFromHash || tokenFromQuery;

    if (metaToken) {
      // If running inside a popup window opened by LOOMA
      if (window.opener && !window.opener.closed) {
        try {
          window.opener.postMessage({ type: 'META_OAUTH_TOKEN', token: metaToken }, window.location.origin);
          window.close();
          return;
        } catch (e) {
          console.warn('Could not postMessage to opener:', e);
        }
      }

      // If running in main window, clean URL and open Meta modal directly in discovery mode
      window.history.replaceState({}, document.title, window.location.pathname);
      showNotification('✓ Facebook authorization successful! Discovering accessible ad accounts…', 'success');
      setPendingMetaToken(metaToken);
      setConnectModalProvider('meta');
      return;
    }

    if (params.get('connected')) {
      const prov = params.get('connected');
      showNotification(`✓ Successfully connected ${prov.toUpperCase()}!`, 'success');
      window.history.replaceState({}, document.title, window.location.pathname);
      loadConnections();
    } else if (params.get('error')) {
      showNotification(`Connection issue: ${params.get('error')}`, 'error');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const handleConnectClick = (conn) => {
    setConnectModalProvider(conn.provider);
  };

  const handleDisconnectClick = (conn) => {
    setDisconnectModalConn(conn);
  };

  const handleConfirmDisconnect = async (provider) => {
    const meta = PROVIDER_METADATA[provider] || { name: provider.toUpperCase() };
    try {
      await api.disconnectProvider(provider);
      showNotification(`✓ ${meta.name} disconnected successfully. Data synchronization paused.`, 'info');
      await loadConnections();
    } catch (err) {
      showNotification(err.message || `Failed to disconnect ${meta.name}`, 'error');
      throw err;
    }
  };

  const handleConnectSuccess = async (result) => {
    const prov = result?.provider || connectModalProvider;
    const meta = PROVIDER_METADATA[prov] || { name: (prov || '').toUpperCase() };
    showNotification(`✓ Successfully connected ${meta.name}!`, 'success');
    await loadConnections();
  };

  const handleSyncNow = async (provider, { deepHistory = true } = {}) => {
    setSyncingProvider(provider);
    const meta = PROVIDER_METADATA[provider] || { name: provider.toUpperCase() };
    try {
      // For Shopify (90-day chunks), Shiprocket & Meta Ads (28-day chunks), run parallel batches of 3 with zero arbitrary year cap
      // (stops automatically after 3 consecutive empty batches or reaching 2005-01-01) so 5, 10, or 15+ years sync fast without 60s timeouts.
      if (deepHistory && ['shopify', 'shiprocket', 'meta'].includes(provider)) {
        const DAY_MS = 24 * 60 * 60 * 1000;
        const CHUNK_DAYS = provider === 'shopify' ? 90 : provider === 'shiprocket' ? 7 : 28;
        const MIN_EPOCH_MS = Date.UTC(2005, 0, 1);
        const nowMs = Date.now();
        let totalWritten = 0;
        let emptyBatches = 0;
        const PARALLEL_BATCH = provider === 'shiprocket' ? 1 : 3;

        for (let idx = 0; ;) {
          // Populate the catalog before the historical Shopify order windows run in parallel.
          const batchSize = provider === 'shopify' && idx === 0 ? 1 : PARALLEL_BATCH;
          const batchPromises = [];
          let batchStartStr = '';
          let batchEndStr = '';
          for (let offset = 0; offset < batchSize; offset++) {
            const cIdx = idx + offset;
            const endMs = nowMs - cIdx * CHUNK_DAYS * DAY_MS;
            const startMs = endMs - (CHUNK_DAYS - 1) * DAY_MS;
            if (endMs < MIN_EPOCH_MS) break;
            const dateFrom = new Date(Math.max(startMs, MIN_EPOCH_MS)).toISOString().split('T')[0];
            const dateTo = new Date(endMs).toISOString().split('T')[0];
            if (offset === 0) batchEndStr = dateTo;
            batchStartStr = dateFrom;
            const options = { dateFrom, dateTo };
            if (provider === 'shopify' && cIdx > 0) options.ordersOnly = true;
            batchPromises.push(api.syncConnector(provider, options));
          }
          if (batchPromises.length === 0) break;
          showNotification(`Syncing ${meta.name} (${batchStartStr} → ${batchEndStr})…`, 'info');
          const results = await Promise.all(batchPromises);
          const batchWritten = results.reduce((sum, r) => sum + Number(r?.recordsWritten || r?.recordsFetched || 0), 0);
          totalWritten += batchWritten;
          idx += batchSize;

          if (batchWritten === 0) {
            emptyBatches++;
            if (emptyBatches >= 3) break;
          } else {
            emptyBatches = 0;
          }
        }
        showNotification(`✓ Synced ${meta.name} (${totalWritten.toLocaleString()} records across history)!`, 'success');
      } else {
        showNotification(`Syncing ${meta.name} data…`, 'info');
        const result = await api.syncConnector(provider);
        if (result.success) {
          const message = provider === 'lorrigo'
            ? `Lorrigo refreshed. ${result.recordsFetched.toLocaleString('en-IN')} scoped orders read.`
            : `✓ Successfully synced ${meta.name}!`;
          showNotification(message, 'success');
        } else {
          showNotification(`Sync issue: ${result.error || 'Check connector status'}`, 'error');
        }
      }
      await loadConnections();
    } catch (err) {
      showNotification(err.message || `Failed to sync ${meta.name}`, 'error');
    } finally {
      setSyncingProvider(null);
    }
  };

  const openDetailsModal = async (conn) => {
    setSelectedConnectionForDetails(conn);
    if (conn.supportsSync === false) return;
    setHistoryLoading(true);
    try {
      const runs = await api.getConnectorSyncRuns(conn.provider);
      setSyncRuns(runs || []);
    } catch (err) {
      console.error('Failed to load sync runs:', err);
      setSyncRuns([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const connectedApps = connections.filter(c => c.isImplemented);
  const upcomingApps = [
    { provider: 'woocommerce', category: 'Commerce' },
    { provider: 'google_ads', category: 'Advertising' },
    { provider: 'amazon_in', category: 'Marketplace' },
    { provider: 'razorpay', category: 'Payments' }
  ];

  const syncRunColumns = [
    {
      header: 'Date & Time',
      accessor: 'startedAt',
      render: (row) => (
        <span className="text-xs font-sans text-[var(--text-secondary)] font-medium">
          {row.startedAt ? new Date(row.startedAt).toLocaleString('en-IN', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          }) : '—'}
        </span>
      )
    },
    {
      header: 'Status',
      accessor: 'status',
      render: (row) => <ConnectionStatusPill status={row.status} />
    },
    {
      header: 'Records',
      accessor: 'recordsWritten',
      align: 'right',
      render: (row) => (
        <span className="font-extrabold text-xs font-mono tabular-nums text-[var(--text-primary)]">
          {Number(row.recordsWritten || row.recordsFetched || 0).toLocaleString('en-IN')}
        </span>
      )
    },
    {
      header: 'Summary',
      accessor: 'sanitizedErrorSummary',
      render: (row) => (
        <span className="text-xs font-sans text-[var(--text-muted)] truncate max-w-xs block">
          {row.sanitizedErrorSummary || (row.status === 'SUCCESS' ? 'Completed successfully' : '—')}
        </span>
      )
    }
  ];

  return (
    <div className={embedded ? "space-y-8" : "p-4 sm:p-6 lg:p-8 max-w-[1400px] mx-auto space-y-8"}>
      
      {/* Toast Notification */}
      {toastMessage && (
        <div className={`fixed bottom-6 right-6 px-4 py-3 rounded-2xl shadow-xl z-50 flex items-center gap-3 border text-xs font-bold font-sans animate-in fade-in slide-in-from-bottom-2 ${
          toastMessage.type === 'error' 
            ? 'bg-rose-600 text-white border-rose-700' 
            : toastMessage.type === 'success'
            ? 'bg-emerald-600 text-white border-emerald-700'
            : 'bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border)] shadow-xl'
        }`}>
          <span>{toastMessage.msg}</span>
        </div>
      )}



      {/* 1. LOOMA-Themed Header & Filter Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
        <div>
          <h2 className="text-sm font-display font-extrabold text-[var(--text-primary)] tracking-tight">
            Integrations &amp; Data Channels
          </h2>
          <p className="text-xs font-sans text-[var(--text-muted)] mt-0.5">
            Manage 1-click store, logistics, and ad account connections
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] self-start sm:self-auto">
          {[
            { id: 'all', label: `All (${connectedApps.length + upcomingApps.length})` },
            { id: 'active', label: `Core Channels (${connectedApps.length})` },
            { id: 'upcoming', label: `Upcoming (${upcomingApps.length})` }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveFilterTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer active:scale-[0.98] whitespace-nowrap ${
                activeFilterTab === tab.id
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Core Channels Section */}
      {activeFilterTab !== 'upcoming' && (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {connectedApps.map(conn => {
            const meta = PROVIDER_METADATA[conn.provider] || {
              name: conn.displayName || conn.provider,
              tagline: conn.description || 'Data integration'
            };
            const isSyncing = syncingProvider === conn.provider;
            const supportsSync = conn.supportsSync !== false;
            const canSync = supportsSync && (conn.provider !== 'lorrigo' || conn.scopeConfigured === true);
            const lastSyncText = formatLastSync(conn.lastSuccessAt || (conn.provider !== 'lorrigo' ? conn.lastAttemptAt : null));
            const isConnected = conn.status === 'CONNECTED' || conn.status === 'SYNCING' || conn.status === 'STALE' || conn.status === 'ERROR';
            const needsScope = conn.scopeConfigured === false && isConnected && conn.status !== 'ERROR';
            const needsShopifyReconnect = conn.provider === 'shopify' && conn.status === 'ERROR'
              && conn.lastErrorSummary?.includes('Shopify rejected the access token');

            return (
              <div 
                key={conn.provider}
                className="card-tactile bg-[var(--surface)] border border-[var(--border)] rounded-3xl p-6 sm:p-7 flex flex-col justify-between space-y-5 shadow-xs hover:shadow-md transition-all duration-300 group relative"
              >
                <div className="space-y-4">
                  {/* Top: Official Brand Logo + Provider Name + Status Badge */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <ProviderLogo provider={conn.provider} size="lg" />
                      <div>
                        <h3 className="text-base sm:text-lg font-bold font-sans text-[var(--text-primary)] leading-tight">
                          {meta.name}
                        </h3>
                        <p className="text-xs font-sans text-[var(--text-muted)] font-normal mt-0.5 min-h-[28px] flex items-center leading-relaxed">
                          {meta.tagline}
                        </p>
                      </div>
                    </div>
                    <ConnectionStatusPill status={needsScope ? 'SCOPE_REQUIRED' : conn.status} />
                  </div>

                  {/* Middle: LOOMA-Themed Inset Surface for Account & Sync Status */}
                  <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl p-4">
                    <div className="grid grid-cols-2 gap-4 items-start">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-sans">
                          {conn.provider === 'shopify' ? 'Store Domain' : conn.provider === 'meta' ? 'Ad Account' : 'Account'}
                        </div>
                        <div
                          className="text-xs sm:text-sm font-semibold font-mono text-[var(--text-primary)] mt-1.5 truncate"
                          title={conn.accountIdentifier || conn.accountName || 'Not linked'}
                        >
                          {isConnected ? (conn.accountIdentifier || conn.accountName || 'Active') : 'Not linked'}
                        </div>
                      </div>

                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-sans">
                          {supportsSync ? 'Last Sync' : 'Last Connected'}
                        </div>
                        <div className="text-xs sm:text-sm font-semibold font-sans text-[var(--text-secondary)] mt-1.5 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                          <span className="truncate">{lastSyncText}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  {needsScope && (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Account linked. Select this store’s channels to load fulfillment data.
                    </p>
                  )}
                  {needsShopifyReconnect && (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Shopify rejected the saved access token. Reconnect the store to load orders and products.
                    </p>
                  )}
                </div>

                {/* Bottom Action Row (Clean Wrapping for Desktop & Mobile) */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2 relative">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => openDetailsModal(conn)}
                      className="btn-tactile text-xs font-semibold font-sans text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition flex items-center gap-1.5 py-1.5 px-3 rounded-xl border border-[var(--border)] cursor-pointer"
                    >
                      <span>Details</span>
                      <ChevronRight className="w-3 h-3 text-[var(--text-muted)]" />
                    </button>

                    {conn.fulfillmentReporting && isConnected && (
                      <button
                        onClick={() => {
                          setScopeProvider(conn.provider);
                          setScopeModalOpen(true);
                        }}
                        className="btn-tactile text-xs font-semibold font-sans text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/15 transition flex items-center gap-1.5 py-1.5 px-3 rounded-xl cursor-pointer border border-blue-500/20"
                        title="Configure Store & Pickup Scope"
                      >
                        <Filter className="w-3.5 h-3.5" />
                        <span>{needsScope ? 'Choose channels' : 'Scope'}</span>
                      </button>
                    )}

                    {conn.provider === 'meta' && (
                      <>
                        {isConnected && (
                          <button
                            onClick={() => setMetaScopeModalOpen(true)}
                            className="btn-tactile text-xs font-semibold font-sans text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 hover:bg-indigo-500/15 transition flex items-center gap-1.5 py-1.5 px-3 rounded-xl cursor-pointer border border-indigo-500/20"
                            title="Configure Selected Ad Accounts"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            <span>Accounts</span>
                          </button>
                        )}
                        <button
                          id="meta-attribution-button"
                          onClick={() => setMetaAttributionModalOpen(true)}
                          className="btn-tactile text-xs font-semibold font-sans text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/15 transition flex items-center gap-1.5 py-1.5 px-3 rounded-xl cursor-pointer border border-emerald-500/20"
                          title="Configure Attribution Rules & Unallocated Spend Policy"
                        >
                          <Target className="w-3.5 h-3.5" />
                          <span>Attribution</span>
                        </button>
                      </>
                    )}
                  </div>

                  {/* Actions Right: Primary Sync + Contextual Overflow Menu */}
                  {isConnected ? (
                    <div className="flex items-center gap-1.5">
                      {needsShopifyReconnect ? (
                        <button
                          type="button"
                          className="btn-tactile gp-button-primary text-xs py-1.5 px-3.5 flex items-center gap-1.5 rounded-xl"
                          onClick={() => handleConnectClick(conn)}
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Reconnect Shopify</span>
                        </button>
                      ) : canSync && (
                      <button
                        aria-label={`${isSyncing ? 'Syncing' : 'Sync'} ${meta.name}`}
                        onClick={() => handleSyncNow(conn.provider)}
                        disabled={isSyncing || conn.status === 'COMING_SOON'}
                        className="btn-tactile gp-button-primary text-xs font-sans py-1.5 px-3.5 flex items-center gap-1.5 rounded-xl shadow-2xs disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                        <span>{isSyncing ? 'Syncing…' : 'Sync'}</span>
                      </button>
                      )}

                      <div className="relative">
                        <button
                          onClick={() => setOpenMenuProvider(openMenuProvider === conn.provider ? null : conn.provider)}
                          className="btn-tactile p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] border border-[var(--border)] transition cursor-pointer"
                          title={`More actions for ${meta.name}`}
                          aria-label={`More actions for ${meta.name}`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {/* Apple Spring Popover Menu */}
                        {openMenuProvider === conn.provider && (
                          <div 
                            ref={menuRef}
                            className="popover-spring absolute right-0 bottom-full mb-2 w-52 rounded-2xl bg-[var(--surface)]/95 backdrop-blur-xl border border-[var(--border)] shadow-2xl p-1.5 z-40 space-y-0.5 text-xs font-sans animate-in fade-in duration-150"
                          >
                            {canSync && !needsShopifyReconnect && (
                            <button
                              onClick={() => {
                                setOpenMenuProvider(null);
                                handleSyncNow(conn.provider);
                              }}
                              disabled={isSyncing}
                              className="btn-tactile w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-[var(--hover)] font-semibold transition cursor-pointer text-left"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 text-[var(--brand-primary)] ${isSyncing ? 'animate-spin' : ''}`} />
                              <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
                            </button>
                            )}

                            {conn.provider === 'shopify' && !needsShopifyReconnect && (
                              <button
                                onClick={() => {
                                  setOpenMenuProvider(null);
                                  handleConnectClick(conn);
                                }}
                                className="btn-tactile w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-[var(--hover)] font-semibold transition cursor-pointer text-left"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                <span>Reconnect Shopify</span>
                              </button>
                            )}

                            {conn.fulfillmentReporting && (
                              <button
                                onClick={() => {
                                  setOpenMenuProvider(null);
                                  setScopeProvider(conn.provider);
                                  setScopeModalOpen(true);
                                }}
                                className="btn-tactile w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 font-semibold transition cursor-pointer text-left"
                              >
                                <Filter className="w-3.5 h-3.5" />
                                <span>Configure Scope</span>
                              </button>
                            )}

                            {conn.provider === 'meta' && (
                              <>
                                <button
                                  onClick={() => {
                                    setOpenMenuProvider(null);
                                    setMetaScopeModalOpen(true);
                                  }}
                                  className="btn-tactile w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 font-semibold transition cursor-pointer text-left"
                                >
                                  <Sliders className="w-3.5 h-3.5" />
                                  <span>Manage Ad Accounts</span>
                                </button>
                                <button
                                  onClick={() => {
                                    setOpenMenuProvider(null);
                                    setMetaAttributionModalOpen(true);
                                  }}
                                  className="btn-tactile w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 font-semibold transition cursor-pointer text-left"
                                >
                                  <Target className="w-3.5 h-3.5" />
                                  <span>Attribution Rules</span>
                                </button>
                              </>
                            )}

                            <button
                              onClick={() => {
                                setOpenMenuProvider(null);
                                openDetailsModal(conn);
                              }}
                              className="btn-tactile w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] font-medium transition cursor-pointer text-left"
                            >
                              <History className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                              <span>View Sync Activity</span>
                            </button>

                            <div className="h-px bg-[var(--border)] my-1"></div>

                            <button
                              onClick={() => {
                                setOpenMenuProvider(null);
                                handleDisconnectClick(conn);
                              }}
                              className="btn-tactile w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 font-semibold transition cursor-pointer text-left"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                              <span>Disconnect {meta.name}...</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => handleConnectClick(conn)}
                      className="btn-tactile gp-button-primary text-xs font-sans py-2 px-4 rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Connect {meta.name}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* 3. More Apps Section */}
      {activeFilterTab !== 'active' && (
      <div className="space-y-4 pt-2">
        <div className="px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] font-sans">
            More Apps
          </h2>
          <p className="text-xs font-sans text-[var(--text-muted)] font-medium mt-0.5">
            Upcoming integrations for your store
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {upcomingApps.map(item => {
            const meta = PROVIDER_METADATA[item.provider] || {
              name: item.provider,
              tagline: 'Connect external business data',
              category: 'Integration'
            };

            return (
              <div 
                key={item.provider}
                className="card-tactile bg-[var(--surface)]/80 border border-[var(--border)] rounded-2xl p-5 flex flex-col justify-between space-y-4 hover:border-[var(--border-strong)] transition-all group shadow-2xs"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <ProviderLogo provider={item.provider} size="sm" />
                    <ConnectionStatusPill status="COMING_SOON" />
                  </div>

                  <h3 className="text-sm font-bold font-sans text-[var(--text-primary)] mt-3">
                    {meta.name}
                  </h3>
                  <p className="text-xs font-sans text-[var(--text-muted)] mt-1 line-clamp-2 min-h-[32px] leading-relaxed">
                    {meta.tagline}
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] font-sans text-[var(--text-muted)] font-medium">
                  <span className="px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] text-[10px] font-semibold">{meta.category}</span>
                  <div className="flex items-center gap-1 font-semibold text-[var(--text-muted)]">
                    <Lock className="w-3 h-3 text-[var(--text-muted)]" />
                    <span>On Roadmap</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}
      {selectedConnectionForDetails && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="modal-spring bg-[var(--surface)] border border-[var(--border)] rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl space-y-5 p-6 sm:p-7">
            
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-[var(--border)] pb-4">
              <div className="flex items-center gap-3.5">
                <ProviderLogo provider={selectedConnectionForDetails.provider} size="lg" />
                <div>
                  <h3 className="text-lg font-bold font-sans text-[var(--text-primary)]">
                    {selectedConnectionForDetails.displayName || selectedConnectionForDetails.provider}
                  </h3>
                  <p className="text-xs font-sans text-[var(--text-muted)] font-medium mt-0.5">
                    {selectedConnectionForDetails.description || 'Connected business data stream'}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setSelectedConnectionForDetails(null)}
                className="btn-tactile p-2 rounded-xl text-[var(--text-muted)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={`grid gap-3 ${selectedConnectionForDetails.supportsSync === false || selectedConnectionForDetails.provider === 'lorrigo' ? 'grid-cols-2' : 'grid-cols-3'}`}>
              <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl p-3.5">
                <div className="text-[10px] uppercase font-bold text-[var(--text-muted)] tracking-wider font-sans">Status</div>
                <div className="mt-1">
                  <ConnectionStatusPill status={selectedConnectionForDetails.status} />
                </div>
              </div>

              {selectedConnectionForDetails.supportsSync !== false && selectedConnectionForDetails.provider !== 'lorrigo' && (
              <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl p-3.5">
                <div className="text-[10px] uppercase font-bold text-[var(--text-muted)] tracking-wider font-sans">Total Records</div>
                <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-[var(--text-primary)] mt-1">
                  {Number(selectedConnectionForDetails.recordsProcessed || 0).toLocaleString('en-IN')}
                </div>
              </div>
              )}

              <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl p-3.5">
                <div className="text-[10px] uppercase font-bold text-[var(--text-muted)] tracking-wider font-sans">{selectedConnectionForDetails.supportsSync === false ? 'Last Connected' : 'Last Sync'}</div>
                <div className="text-xs font-semibold font-sans text-[var(--text-secondary)] mt-1 truncate">
                  {formatLastSync(selectedConnectionForDetails.lastSuccessAt || (selectedConnectionForDetails.provider !== 'lorrigo' ? selectedConnectionForDetails.lastAttemptAt : null))}
                </div>
              </div>
            </div>

            {/* Last Error Notice if any */}
            {selectedConnectionForDetails.lastErrorSummary && (
              <div className="bg-rose-500/10 border border-rose-500/25 rounded-2xl p-4 flex items-start gap-3 text-xs text-rose-800 dark:text-rose-300 font-sans">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Last Sync Note</div>
                  <div className="mt-0.5 font-mono text-[11px]">{selectedConnectionForDetails.lastErrorSummary}</div>
                </div>
              </div>
            )}

            {selectedConnectionForDetails.supportsSync !== false && (
            <div className="space-y-2">
              <div className="text-xs font-bold font-sans text-[var(--text-secondary)]">Recent Sync Activity</div>
              <div className="max-h-60 overflow-y-auto border border-[var(--border)] rounded-2xl">
                <DataTable 
                  columns={syncRunColumns}
                  data={syncRuns}
                  keyField="id"
                  pageSize={5}
                  emptyMessage="No sync activity recorded yet for this app."
                />
              </div>
            </div>
            )}

            {/* Modal Footer */}
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] font-sans">
              <div className="flex items-center gap-2">
                {selectedConnectionForDetails.supportsSync !== false && (
                <span className="text-[11px] text-[var(--text-muted)]">
                  {selectedConnectionForDetails.lastSuccessAt 
                    ? `Last verified: ${new Date(selectedConnectionForDetails.lastSuccessAt).toLocaleString('en-IN')}` 
                    : 'Sync to update records'}
                </span>
                )}
                {(selectedConnectionForDetails.status === 'CONNECTED' || selectedConnectionForDetails.status === 'STALE' || selectedConnectionForDetails.status === 'ERROR') && (
                  <>
                    <span className="text-[var(--text-muted)] text-[10px]">•</span>
                    <button
                      type="button"
                      onClick={() => {
                        const connToDisconnect = selectedConnectionForDetails;
                        setSelectedConnectionForDetails(null);
                        handleDisconnectClick(connToDisconnect);
                      }}
                      className="btn-tactile text-xs font-medium text-rose-500 hover:text-rose-600 hover:underline cursor-pointer"
                    >
                      Disconnect Integration...
                    </button>
                  </>
                )}
              </div>

              <button
                onClick={() => setSelectedConnectionForDetails(null)}
                className="btn-tactile gp-button-secondary text-xs font-sans px-4 py-2 rounded-xl cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logistics Scope Configuration Modal */}
      <LogisticsScopeModal
        isOpen={isScopeModalOpen}
        onClose={() => setScopeModalOpen(false)}
        provider={scopeProvider}
        onScopeSaved={() => {
          showNotification('Logistics scope saved and updated across all analytics', 'success');
          loadConnections();
        }}
      />

      {/* Meta Ads Multi-Account Scope Modal */}
      <MetaAccountScopeModal
        isOpen={isMetaScopeModalOpen}
        onClose={() => setMetaScopeModalOpen(false)}
        onScopeSaved={() => {
          showNotification('Meta ad accounts scope updated successfully', 'success');
          loadConnections();
        }}
      />

      {/* Meta Ads Channel Attribution Modal */}
      <MetaAttributionModal
        isOpen={isMetaAttributionModalOpen}
        onClose={() => setMetaAttributionModalOpen(false)}
        onAttributionChanged={() => {
          showNotification('Meta ad attribution rules updated and spend reconciled', 'success');
          loadConnections();
        }}
      />

      {/* Connect Provider Modal */}
      {connectModalProvider && (
        <ConnectProviderModal
          isOpen={Boolean(connectModalProvider)}
          onClose={() => {
            setConnectModalProvider(null);
            setPendingMetaToken(null);
          }}
          provider={connectModalProvider}
          providerMeta={PROVIDER_METADATA[connectModalProvider]}
          onConnectionSuccess={handleConnectSuccess}
          initialMetaToken={pendingMetaToken}
          initialShopifyDomain={connections.find(connection => connection.provider === 'shopify')?.accountIdentifier || ''}
        />
      )}

      {/* Disconnect Confirmation Modal */}
      {disconnectModalConn && (
        <DisconnectConfirmModal
          isOpen={Boolean(disconnectModalConn)}
          onClose={() => setDisconnectModalConn(null)}
          provider={disconnectModalConn.provider}
          providerName={PROVIDER_METADATA[disconnectModalConn.provider]?.name || disconnectModalConn.displayName}
          onConfirmDisconnect={handleConfirmDisconnect}
        />
      )}

    </div>
  );
}

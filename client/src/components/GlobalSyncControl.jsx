import React from 'react';
import { 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle,
  XCircle, 
  Clock 
} from 'lucide-react';
import { useSyncContext } from '../context/SyncContext';

export default function GlobalSyncControl() {
  const {
    isSyncing,
    syncState,
    lastSyncResult,
    lastFreshnessText,
    exactFreshnessText,
    syncCurrentContext
  } = useSyncContext();

  const handleSyncClick = async () => {
    if (isSyncing) return;
    await syncCurrentContext({ manual: true, scope: 'range', isQuick: false });
  };
  const providers = lastSyncResult?.providers;
  const scopeRequired = providers?.lorrigo?.scopeRequired;
  const failedChannels = (lastSyncResult?.failed || []).filter(channel => channel !== 'Lorrigo' || !scopeRequired);
  const verificationLines = [
    ['Shopify', providers?.shopify],
    ['Meta Ads', providers?.meta],
    ['Shiprocket', providers?.shiprocket],
    ['Lorrigo', providers?.lorrigo]
  ].filter(([, outcome]) => outcome?.verification || outcome?.error)
    .map(([name, outcome]) => `${name}: ${outcome.verification?.matched ? outcome.verification.message : outcome.error}`);
  const details = [
    failedChannels.length && `Refresh failed for ${failedChannels.join(', ')}.`,
    scopeRequired && 'Choose this store’s Lorrigo channels in Connections.',
    failedChannels.length && 'Open Connections for details.',
    providers?.range && `Checked ${providers.range.startDate} – ${providers.range.endDate}:`,
    ...(providers?.range ? verificationLines : [])
  ].filter(Boolean).join('\n');
  const syncTitle = details || 'Re-read the selected date range from every linked channel and verify the counts';

  return (
    <div className="inline-flex items-center gap-2">
      {/* Freshness Timestamp (Desktop) */}
      <div 
        className="hidden md:flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)] select-none"
        title={exactFreshnessText ? `Last successful channel sync at ${exactFreshnessText}` : 'No successful channel sync recorded'}
      >
        <Clock className="w-3 h-3 text-[var(--text-muted)] opacity-70" />
        <span>{lastFreshnessText || 'Never refreshed'}</span>
      </div>

      {/* 1-Click Fast Multi-Channel Sync Button */}
      <button
        onClick={handleSyncClick}
        disabled={isSyncing}
        aria-label={`Refresh workspace channels. Current state: ${syncState}`}
        className={`btn-tactile inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all select-none border border-[var(--border)] shadow-xs focus:outline-hidden focus:ring-2 focus:ring-[var(--brand-primary)]/30 active:scale-[0.96] ${
          syncState === 'RUNNING'
            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 cursor-not-allowed'
            : syncState === 'SUCCESS'
            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
            : syncState === 'PARTIAL_SUCCESS'
            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
            : syncState === 'ERROR'
            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
            : 'bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--hover)]'
        }`}
        title={syncTitle}
      >
        {syncState === 'RUNNING' ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400" />
        ) : syncState === 'SUCCESS' ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
        ) : syncState === 'PARTIAL_SUCCESS' ? (
          <AlertCircle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300" />
        ) : syncState === 'ERROR' ? (
          <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
        ) : (
          <RefreshCw className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
        )}

        <span className="hidden sm:inline">
          {syncState === 'RUNNING' ? 'Syncing...' :
           syncState === 'SUCCESS' ? 'Synced' :
           syncState === 'PARTIAL_SUCCESS' ? 'Partly synced' :
           syncState === 'ERROR' ? 'Retry Sync' :
           'Sync'}
        </span>
      </button>
    </div>
  );
}

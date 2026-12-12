import React, { useState } from 'react';
import { 
  X, 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle, 
  Terminal, 
  Layers, 
  ShieldCheck, 
  Activity,
  ShoppingBag,
  Server,
  Calendar,
  Check
} from 'lucide-react';
import { api } from '../utils/api';
import StatusBadge from './ui/StatusBadge';

export default function GlobalSyncModal({
  isOpen,
  onClose,
  onSyncComplete,
  defaultEndpoint
}) {
  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return d.toISOString().split('T')[0];
  });
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().split('T')[0]);
  const [channelName, setChannelName] = useState('CUSTOM');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  const [syncError, setSyncError] = useState(null);

  if (!isOpen) return null;

  const setPresetRange = (days) => {
    const d = new Date();
    const to = d.toISOString().split('T')[0];
    d.setDate(d.getDate() - days);
    const from = d.toISOString().split('T')[0];
    setDateFrom(from);
    setDateTo(to);
  };

  const handleTriggerSync = async () => {
    setIsSyncing(true);
    setSyncResult(null);
    setSyncError(null);

    try {
      const res = await api.triggerGlobalSync({
        dateFrom,
        dateTo,
        channelName
      });
      setSyncResult(res);
      if (onSyncComplete) {
        onSyncComplete(res);
      }
    } catch (err) {
      setSyncError(err.message || 'Multi-channel pipeline sync failed');
    } finally {
      setIsSyncing(false);
    }
  };

  const isAllSuccessful = syncResult && 
    syncResult.shopify?.status === 'SUCCESS' && 
    syncResult.meta?.status === 'SUCCESS' && 
    syncResult.shiprocket?.status === 'SUCCESS';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="p-6 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface)]">
          <div className="flex items-center space-x-3.5">
            <div className="h-10 w-10 rounded-xl bg-forest text-ecru flex items-center justify-center shadow-xs shrink-0">
              <RefreshCw className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-display font-extrabold text-[var(--text-primary)]">
                Multi-Channel Data Pipeline Sync
              </h2>
              <p className="text-xs text-[var(--text-muted)] font-medium">
                Concurrently synchronize Shopify orders, Meta Ads, and Shiprocket tracking
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1 text-xs font-sans">
          
          {/* Connected Pipeline Channels */}
          <div className="p-4 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-2.5">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Active Pipeline Connectors:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-2.5 bg-[var(--surface)] rounded-xl border border-[var(--border)] text-[var(--text-primary)] flex items-center gap-2 shadow-2xs">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="font-semibold text-xs truncate">Shopify Admin API</span>
              </div>
              <div className="p-2.5 bg-[var(--surface)] rounded-xl border border-[var(--border)] text-[var(--text-primary)] flex items-center gap-2 shadow-2xs">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="font-semibold text-xs truncate">Meta Marketing API</span>
              </div>
              <div className="p-2.5 bg-[var(--surface)] rounded-xl border border-[var(--border)] text-[var(--text-primary)] flex items-center gap-2 shadow-2xs">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="font-semibold text-xs truncate">Shiprocket Direct API</span>
              </div>
            </div>
          </div>

          {/* Sync Date Range & Quick Presets */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[var(--text-primary)]">Sync Lookback Window</label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPresetRange(1)}
                  className="px-2 py-1 rounded-lg text-[10px] font-mono font-semibold bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-secondary)] border border-[var(--border)] transition"
                >
                  Yesterday
                </button>
                <button
                  type="button"
                  onClick={() => setPresetRange(7)}
                  className="px-2 py-1 rounded-lg text-[10px] font-mono font-semibold bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-secondary)] border border-[var(--border)] transition"
                >
                  7 Days
                </button>
                <button
                  type="button"
                  onClick={() => setPresetRange(14)}
                  className="px-2 py-1 rounded-lg text-[10px] font-mono font-semibold bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-secondary)] border border-[var(--border)] transition"
                >
                  14 Days
                </button>
                <button
                  type="button"
                  onClick={() => setPresetRange(30)}
                  className="px-2 py-1 rounded-lg text-[10px] font-mono font-semibold bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-secondary)] border border-[var(--border)] transition"
                >
                  30 Days
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1 font-medium">Start Date</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="gp-input w-full font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1 font-medium">End Date</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="gp-input w-full font-mono text-xs"
                />
              </div>
            </div>
          </div>

          {/* Action Button */}
          <button
            onClick={handleTriggerSync}
            disabled={isSyncing}
            className="gp-button-primary w-full py-3 text-xs justify-center font-bold"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Synchronizing Pipeline Channels…' : 'Execute Multi-Channel Sync'}</span>
          </button>

          {/* Execution Output Card */}
          {(syncResult || syncError || isSyncing) && (
            <div className="rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] p-4 text-xs space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                <span className="font-bold text-[var(--text-primary)] flex items-center gap-1.5 font-mono text-[11px]">
                  <Activity className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                  Pipeline Sync Status
                </span>
                {isSyncing && <span className="text-emerald-600 dark:text-emerald-400 font-mono animate-pulse text-[11px]">Syncing…</span>}
                {syncResult && (
                  <StatusBadge 
                    status={isAllSuccessful ? 'CONNECTED' : 'PARTIAL'} 
                    label={isAllSuccessful ? 'All Channels Synchronized' : 'Partial / Warnings'} 
                    size="xs" 
                  />
                )}
                {syncError && <StatusBadge status="ERROR" label="Sync Error" size="xs" />}
              </div>

              {isSyncing && (
                <div className="text-[var(--text-muted)] space-y-1 font-mono text-[11px]">
                  <p className="flex items-center gap-1.5"><span className="animate-spin">⟳</span> Ingesting Shopify orders & product catalog…</p>
                  <p className="flex items-center gap-1.5"><span className="animate-spin">⟳</span> Fetching Meta Marketing insights & attributing spend…</p>
                  <p className="flex items-center gap-1.5"><span className="animate-spin">⟳</span> Synchronizing Shiprocket shipments & freight ledger…</p>
                </div>
              )}

              {syncResult && (
                <div className="space-y-2 text-xs">
                  {/* Shopify Status */}
                  <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {syncResult.shopify?.status === 'SUCCESS' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <span className="font-bold text-[var(--text-primary)]">Shopify Commerce</span>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {syncResult.shopify?.status === 'SUCCESS' 
                        ? `${syncResult.shopify?.syncedCount || 0} items updated` 
                        : syncResult.shopify?.error || 'Sync failed'}
                    </span>
                  </div>

                  {/* Meta Marketing Status */}
                  <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {syncResult.meta?.status === 'SUCCESS' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <span className="font-bold text-[var(--text-primary)]">Meta Marketing</span>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {syncResult.meta?.status === 'SUCCESS'
                        ? `${syncResult.meta?.rawAdSetsCount || 0} ad sets evaluated`
                        : syncResult.meta?.error || 'Sync failed'}
                    </span>
                  </div>

                  {/* Shiprocket Direct Status */}
                  <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {syncResult.shiprocket?.status === 'SUCCESS' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <span className="font-bold text-[var(--text-primary)]">Shiprocket Logistics</span>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {syncResult.shiprocket?.status === 'SUCCESS'
                        ? `${syncResult.shiprocket?.ledgerUpserted || 0} shipments reconciled`
                        : syncResult.shiprocket?.error || 'Sync failed'}
                    </span>
                  </div>
                </div>
              )}

              {syncError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 font-mono text-[11px]">
                  {syncError}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[var(--border)] bg-[var(--surface-subtle)] flex justify-end">
          <button
            onClick={onClose}
            className="gp-button-secondary text-xs"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
}

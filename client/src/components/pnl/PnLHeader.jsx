import React from 'react';
import { 
  TrendingUp, 
  Activity, 
  Download, 
  RotateCw, 
  Layers, 
  CheckCircle2, 
  ShieldCheck, 
  SlidersHorizontal,
  Info
} from 'lucide-react';
import StatusBadge from '../ui/StatusBadge';

/**
 * PnLHeader - CFO Command Center Executive Top-Bar
 * 
 * Features:
 * - Liquid-pill segmented switch: Projected Financial Model vs Live Operating Actuals
 * - Real-time cohort metadata chips (Orders, Units, Blended Delivery Rate)
 * - Tactile Apple-grade physics (instant pointer-down, spring response)
 */
export default function PnLHeader({
  financialView = 'PROJECTED',
  setFinancialView,
  onRefresh,
  onExport,
  isRefreshing = false,
  ordersCount = 0,
  unitsCount = 0,
  deliveryRate = null,
  dateRangeStr = ''
}) {
  return (
    <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-2 border-b border-[var(--border)]">
      {/* Title & Strategic System Identity */}
      <div className="space-y-1">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-xl sm:text-2xl font-display font-extrabold text-[var(--text-primary)] tracking-tight">
            Commercial P&L Intelligence
          </h1>
          <div className="flex items-center gap-1.5">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-forest/10 text-forest dark:text-ecru border border-forest/20 shadow-2xs">
              Dual-Ledger Core
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
              Tax-Decoupled
            </span>
          </div>
        </div>
        <p className="text-xs text-[var(--text-muted)] font-medium max-w-2xl">
          CFO-grade dual-ledger financial engine: separating forward-looking cohort projections from recognized event cash accounting.
        </p>
      </div>

      {/* Action Center: Segmented Toggle & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
        {/* Dual-Ledger Liquid Segmented Pill */}
        <div className="p-1 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] flex items-center shadow-inner">
          <button
            type="button"
            onClick={() => setFinancialView('PROJECTED')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-mono font-bold transition-all duration-200 flex items-center gap-1.5 active:scale-[0.98] ${
              financialView === 'PROJECTED'
                ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 text-blue-500" />
            <span>Projected P&L</span>
            <span className="text-[9px] px-1 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 font-normal">
              Forward
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFinancialView('LIVE_ACTUALS')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-mono font-bold transition-all duration-200 flex items-center gap-1.5 active:scale-[0.98] ${
              financialView === 'LIVE_ACTUALS'
                ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-emerald-500" />
            <span>Live Actuals</span>
            <span className="text-[9px] px-1 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-normal">
              Settled
            </span>
          </button>
        </div>

        {/* Global Toolbar Buttons */}
        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition active:scale-[0.98] disabled:opacity-50"
              title="Refresh Real-Time Financials"
            >
              <RotateCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-forest dark:text-ecru' : ''}`} />
            </button>
          )}

          {onExport && (
            <button
              type="button"
              onClick={onExport}
              className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] text-xs font-mono font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center gap-1.5 active:scale-[0.98]"
              title="Export Full Financial Ledger to Excel"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Ledger</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

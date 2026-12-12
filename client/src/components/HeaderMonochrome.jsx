import React from 'react';
import { 
  RefreshCw, 
  Layers, 
  SlidersHorizontal, 
  BarChart2, 
  Table as TableIcon, 
  Download, 
  FileSpreadsheet, 
  Settings,
  Calendar,
  CheckCircle2,
  TrendingUp,
  Cpu,
  ChevronDown
} from 'lucide-react';

export default function HeaderMonochrome({
  timeframe,
  setTimeframe,
  customStartDate,
  setCustomStartDate,
  customEndDate,
  setCustomEndDate,
  ledgerMode,
  setLedgerMode,
  activeTab,
  setActiveTab,
  onOpenSyncModal,
  onOpenSettingsModal,
  onExportCsv,
  onExportExcel,
  isSyncing
}) {
  return (
    <header className="sticky top-0 z-40 mono-header bg-mono-950 border-b border-mono-800">
      <div className="max-w-[1800px] mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Top Tier: Logo, Status, Navigation & Actions */}
        <div className="flex items-center justify-between h-16 gap-4 border-b border-mono-850">
          
          {/* Brand & System Status */}
          <div className="flex items-center space-x-3.5">
            <div className="h-9 w-9 rounded-lg bg-white text-mono-950 flex items-center justify-center font-black font-mono text-sm tracking-tighter shadow-md">
              P&L
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="text-sm sm:text-base font-bold text-white tracking-tight font-sans">
                  D2C Profit & Loss Intelligence
                </h1>
                <span className="px-2 py-0.5 text-[10px] font-mono uppercase bg-mono-900 text-mono-300 border border-mono-750 rounded">
                  v2.0 Monolith
                </span>
              </div>
              <div className="flex items-center space-x-3 text-[11px] text-mono-400 font-mono">
                <span className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse"></span>
                  Shopify Admin
                </span>
                <span className="text-mono-600">/</span>
                <span className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-white"></span>
                  Meta Ads
                </span>
                <span className="text-mono-600">/</span>
                <span className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-white"></span>
                  Shiprocket API
                </span>
              </div>
            </div>
          </div>

          {/* Primary View Mode Switcher */}
          <nav className="hidden md:flex items-center p-1 bg-mono-900 rounded-lg border border-mono-800">
            <button
              onClick={() => setActiveTab('master_sheet')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                activeTab === 'master_sheet'
                  ? 'bg-mono-800 text-white shadow-sm border border-mono-700'
                  : 'text-mono-400 hover:text-mono-200'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
              Master Sheet
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                activeTab === 'analytics'
                  ? 'bg-mono-800 text-white shadow-sm border border-mono-700'
                  : 'text-mono-400 hover:text-mono-200'
              }`}
            >
              <BarChart2 className="h-3.5 w-3.5" />
              Intelligence Charts
            </button>
            <button
              onClick={() => setActiveTab('catalog_attribution')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                activeTab === 'catalog_attribution'
                  ? 'bg-mono-800 text-white shadow-sm border border-mono-700'
                  : 'text-mono-400 hover:text-mono-200'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              Catalog & Attribution Rules
            </button>
          </nav>

          {/* Top Actions */}
          <div className="flex items-center space-x-2">
            
            {/* Global Multi-Channel Sync */}
            <button
              onClick={onOpenSyncModal}
              disabled={isSyncing}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-mono-200 text-mono-950 shadow-sm transition-all active:scale-95 disabled:opacity-50 ${
                isSyncing ? 'animate-pulse' : ''
              }`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync All Channels</span>
              <span className="sm:hidden">Sync</span>
            </button>

            {/* Export Buttons */}
            <div className="hidden lg:flex items-center space-x-1 border-l border-mono-800 pl-2">
              <button
                onClick={onExportCsv}
                className="p-1.5 rounded-lg text-mono-400 hover:text-white hover:bg-mono-900 transition-colors border border-transparent hover:border-mono-800"
                title="Export Master Sheet to CSV"
              >
                <Download className="h-4 w-4" />
              </button>
              <button
                onClick={onExportExcel}
                className="p-1.5 rounded-lg text-mono-400 hover:text-white hover:bg-mono-900 transition-colors border border-transparent hover:border-mono-800"
                title="Download Formatted Excel (.xlsx)"
              >
                <FileSpreadsheet className="h-4 w-4" />
              </button>
            </div>

            {/* Settings */}
            <button
              onClick={onOpenSettingsModal}
              className="p-1.5 rounded-lg text-mono-400 hover:text-white hover:bg-mono-900 transition-colors border border-mono-800"
              title="Integration Settings & Credentials"
            >
              <Settings className="h-4 w-4" />
            </button>

          </div>

        </div>

        {/* Lower Control Bar: Timeframe & Dual-Ledger Mode Selector */}
        <div className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          
          {/* Timeframe Presets */}
          <div className="flex items-center flex-wrap gap-1">
            <span className="text-mono-400 text-[11px] font-mono mr-1.5 uppercase font-medium">Timeframe:</span>
            {[
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7d', label: 'Last 7D' },
              { id: '14d', label: 'Last 14D' },
              { id: '30d', label: 'Last 30D' },
              { id: 'all', label: 'All Time' },
              { id: 'custom', label: 'Custom' }
            ].map(t => (
              <button
                key={t.id}
                onClick={() => setTimeframe(t.id)}
                className={`px-2.5 py-1 rounded text-xs font-mono transition-all ${
                  timeframe === t.id
                    ? 'bg-mono-100 text-mono-950 font-bold shadow-sm'
                    : 'text-mono-400 hover:text-mono-200 hover:bg-mono-900'
                }`}
              >
                {t.label}
              </button>
            ))}

            {timeframe === 'custom' && (
              <div className="flex items-center space-x-1.5 ml-2">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="bg-mono-900 border border-mono-750 text-white rounded px-2 py-0.5 text-xs font-mono"
                />
                <span className="text-mono-500">→</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="bg-mono-900 border border-mono-750 text-white rounded px-2 py-0.5 text-xs font-mono"
                />
              </div>
            )}
          </div>

          {/* Dual Financial Ledger Toggle: Settled vs Projected vs Split */}
          <div className="flex items-center space-x-2">
            <span className="text-mono-400 text-[11px] font-mono uppercase font-medium">Ledger Mode:</span>
            <div className="flex items-center p-0.5 bg-mono-900 rounded-lg border border-mono-800">
              <button
                onClick={() => setLedgerMode('settled')}
                className={`px-3 py-1 rounded text-xs font-mono font-semibold transition-all ${
                  ledgerMode === 'settled'
                    ? 'bg-white text-mono-950 shadow-sm'
                    : 'text-mono-400 hover:text-white'
                }`}
                title="Settled Realized P&L: Based strictly on courier-confirmed Delivered orders and billed invoices"
              >
                Settled (Realized)
              </button>
              <button
                onClick={() => setLedgerMode('projected')}
                className={`px-3 py-1 rounded text-xs font-mono font-semibold transition-all ${
                  ledgerMode === 'projected'
                    ? 'bg-white text-mono-950 shadow-sm'
                    : 'text-mono-400 hover:text-white'
                }`}
                title="Projected Accrual P&L: Dynamic 30D baseline + NDR recovery prediction for open batches"
              >
                Projected (Predictive)
              </button>
              <button
                onClick={() => setLedgerMode('split')}
                className={`px-3 py-1 rounded text-xs font-mono font-semibold transition-all ${
                  ledgerMode === 'split'
                    ? 'bg-white text-mono-950 shadow-sm'
                    : 'text-mono-400 hover:text-white'
                }`}
                title="Split Comparison: Side-by-side Settled vs Projected with Variance Delta"
              >
                Split Comparison
              </button>
            </div>
          </div>

        </div>

      </div>
    </header>
  );
}

import React from 'react';
import { 
  RefreshCw, 
  BarChart2, 
  Table as TableIcon, 
  Download, 
  FileSpreadsheet, 
  Settings,
  ShoppingBag,
  Sliders,
  Cpu,
  Layers,
  Trash2,
  Sparkles,
  LogOut,
  User as UserIcon
} from 'lucide-react';

export default function HeaderWorkspace({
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
  onSyncShopifyCatalog,
  onPurgeData,
  onExportCsv,
  onExportExcel,
  isSyncing,
  shopifyStore,
  currentUser,
  onLogout
}) {
  return (
    <header className="sticky top-0 z-50 bg-white border-b border-slate-200 shadow-sm">
      <div className="max-w-[1800px] mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Top Tier: Brand, Nav Switcher, Main Actions */}
        <div className="flex items-center justify-between h-16 gap-4 border-b border-slate-100">
          
          {/* Brand & Store Connection Badge */}
          <div className="flex items-center space-x-3.5">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center font-extrabold text-base shadow-sm shadow-blue-500/20">
              PL
            </div>
            <div>
              <div className="flex items-center space-x-2.5">
                <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
                  D2C Profit & Loss Intelligence
                </h1>
                <span className="px-2.5 py-0.5 text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 rounded-full">
                  v3.0 Production
                </span>
              </div>
              <div className="flex items-center space-x-2.5 text-xs text-slate-500 mt-0.5">
                <span className="flex items-center gap-1 font-mono text-[11px] text-slate-700 font-medium whitespace-nowrap">
                  <ShoppingBag className="h-3.5 w-3.5 text-blue-600" />
                  Store: <strong className="text-slate-900 font-semibold">{shopifyStore || 'Connected Store'}</strong>
                </span>
                <span className="text-slate-300">•</span>
                <span className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-semibold whitespace-nowrap">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  Shiprocket API Live
                </span>
              </div>
            </div>
          </div>

          {/* Segmented View Switcher */}
          <nav className="hidden md:flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/90 shadow-sm">
            <button
              onClick={() => setActiveTab('master_sheet')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                activeTab === 'master_sheet'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <TableIcon className="h-4 w-4" />
              Master Sheet
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                activeTab === 'analytics'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <BarChart2 className="h-4 w-4" />
              Visual Intelligence
            </button>
            <button
              onClick={() => setActiveTab('catalog_attribution')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                activeTab === 'catalog_attribution'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <Cpu className="h-4 w-4" />
              Shopify Catalog & Rules
            </button>
          </nav>

          {/* Action CTAs */}
          <div className="flex items-center space-x-2">
            
            {/* Quick Ingest Live Shopify Catalog */}
            <button
              onClick={onSyncShopifyCatalog}
              className="hidden xl:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100/80 border border-blue-200 shadow-sm transition-all active:scale-95"
              title="Sync Products, SKUs, and active selling prices from Shopify"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              Sync Shopify Catalog
            </button>

            {/* Global Multi-Channel Sync */}
            <button
              onClick={onOpenSyncModal}
              disabled={isSyncing}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-500/20 transition-all active:scale-95 disabled:opacity-50 ${
                isSyncing ? 'animate-pulse' : ''
              }`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Sync All Channels</span>
            </button>

            {/* Export Menu */}
            <div className="hidden lg:flex items-center space-x-1 border-l border-slate-200 pl-2">
              <button
                onClick={onExportCsv}
                className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors border border-slate-200"
                title="Export to CSV"
              >
                <Download className="h-4 w-4" />
              </button>
              <button
                onClick={onExportExcel}
                className="p-2 rounded-lg text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors border border-slate-200"
                title="Download Formatted Excel (.xlsx)"
              >
                <FileSpreadsheet className="h-4 w-4" />
              </button>
            </div>

            {/* Reset / Purge Tool */}
            <button
              onClick={onPurgeData}
              className="p-2 rounded-lg text-slate-600 hover:text-rose-700 hover:bg-rose-50 transition-colors border border-slate-200"
              title="Purge all data to clean initial zero-seed state"
            >
              <Trash2 className="h-4 w-4" />
            </button>

            {/* Settings */}
            <button
              onClick={onOpenSettingsModal}
              className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors border border-slate-200"
              title="Integration Settings"
            >
              <Settings className="h-4 w-4" />
            </button>

            {/* User Profile & Sign Out Button */}
            {currentUser && (
              <div className="flex items-center space-x-2 border-l border-slate-200 pl-2">
                <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-slate-100 border border-slate-200 text-xs">
                  {currentUser.picture ? (
                    <img
                      src={currentUser.picture}
                      alt={currentUser.name || 'User'}
                      className="h-6 w-6 rounded-full object-cover border border-slate-300"
                    />
                  ) : (
                    <div className="h-6 w-6 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-[10px]">
                      {(currentUser.name || currentUser.email || 'A').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="hidden sm:block text-left">
                    <div className="font-bold text-slate-900 text-[11px] leading-tight truncate max-w-[110px]">
                      {currentUser.name || 'Admin'}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate max-w-[110px]">
                      {currentUser.email}
                    </div>
                  </div>
                </div>

                <button
                  onClick={onLogout}
                  className="p-2 rounded-xl text-slate-600 hover:text-rose-700 hover:bg-rose-50 transition-colors border border-slate-200"
                  title="Sign Out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            )}

          </div>

        </div>

        {/* Lower Control Bar: Timeframe & High-Impact Segmented Ledger Toggle */}
        <div className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs bg-white">
          
          {/* Timeframe Presets */}
          <div className="flex items-center flex-wrap gap-1.5">
            <span className="text-slate-500 font-bold text-[11px] mr-1 uppercase tracking-wider">Timeframe:</span>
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
                className={`px-3 py-1.5 rounded-lg text-xs transition-all ${
                  timeframe === t.id
                    ? 'bg-blue-600 text-white font-bold shadow-sm shadow-blue-500/20'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-semibold'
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
                  className="bg-white border border-slate-300 text-slate-900 font-mono rounded-lg px-2.5 py-1 text-xs shadow-sm focus:ring-1 focus:ring-blue-500"
                />
                <span className="text-slate-400 font-bold">→</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="bg-white border border-slate-300 text-slate-900 font-mono rounded-lg px-2.5 py-1 text-xs shadow-sm focus:ring-1 focus:ring-blue-500"
                />
              </div>
            )}
          </div>

          {/* Segmented Ledger Mode Switcher */}
          <div className="flex items-center space-x-2">
            <span className="text-slate-500 font-bold text-[11px] uppercase tracking-wider">Ledger:</span>
            <div className="flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/90 shadow-sm">
              <button
                onClick={() => setLedgerMode('settled')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  ledgerMode === 'settled'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Settled Realized P&L: Confirmed delivered orders and billed invoices"
              >
                Settled (Realized)
              </button>
              <button
                onClick={() => setLedgerMode('projected')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  ledgerMode === 'projected'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Projected Accrual P&L: Dynamic 30D baseline + NDR recovery prediction"
              >
                Projected (Predictive)
              </button>
              <button
                onClick={() => setLedgerMode('split')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  ledgerMode === 'split'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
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

import React from 'react';
import { 
  RefreshCw, 
  Package, 
  Settings, 
  FileSpreadsheet, 
  Download, 
  Plus, 
  TrendingUp, 
  Radio, 
  BarChart3,
  Table as TableIcon
} from 'lucide-react';

export default function Navbar({
  activeTab,
  setActiveTab,
  onOpenSyncModal,
  onOpenCatalogModal,
  onOpenSettingsModal,
  onOpenNewRowModal,
  onExportCsv,
  onExportExcel,
  isSyncing,
  mcpStatus
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-800 glass-header">
      <div className="max-w-[1700px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">
          
          {/* Brand & Status */}
          <div className="flex items-center space-x-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-amber-500 via-emerald-500 to-teal-400 p-[2px] shadow-lg shadow-amber-500/10">
              <div className="h-full w-full bg-slate-950 rounded-[10px] flex items-center justify-center">
                <TrendingUp className="h-5 w-5 text-amber-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="text-base sm:text-lg font-bold text-white tracking-tight flex items-center gap-1.5">
                  D2C Profit & Loss Tracker
                </h1>
                <span className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-full">
                  Dynamic Model
                </span>
              </div>
              <div className="flex items-center space-x-2 text-xs text-slate-400">
                <span className="flex items-center gap-1">
                  <span className={`h-2 w-2 rounded-full ${mcpStatus === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-emerald-500'}`}></span>
                  ViaSocket MCP: <span className="text-slate-200 font-mono text-[11px]">Shiprocket Live</span>
                </span>
              </div>
            </div>
          </div>

          {/* View Mode Switcher */}
          <div className="hidden md:flex items-center p-1 bg-slate-900/90 rounded-lg border border-slate-800">
            <button
              onClick={() => setActiveTab('tracker')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                activeTab === 'tracker'
                  ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
              Sheet Tracker
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                activeTab === 'analytics'
                  ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Visual Analytics
            </button>
          </div>

          {/* Actions Bar */}
          <div className="flex items-center space-x-2">
            
            {/* Sync via MCP Button */}
            <button
              onClick={onOpenSyncModal}
              disabled={isSyncing}
              className={`relative inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-gradient-to-r from-amber-400 to-amber-300 hover:from-amber-300 hover:to-amber-200 shadow-md shadow-amber-500/20 transition-all active:scale-95 disabled:opacity-50 ${
                isSyncing ? 'animate-pulse' : ''
              }`}
              title="Sync real-time orders and delivery rates from Shiprocket MCP"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync via MCP Server</span>
              <span className="sm:hidden">Sync MCP</span>
            </button>

            {/* Quick Add Row */}
            <button
              onClick={onOpenNewRowModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-all active:scale-95"
            >
              <Plus className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden lg:inline">Add Row</span>
            </button>

            {/* Export Dropdown / Buttons */}
            <div className="hidden lg:flex items-center space-x-1 border-l border-slate-800 pl-2">
              <button
                onClick={onExportCsv}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
                title="Export to CSV"
              >
                <Download className="h-4 w-4" />
              </button>
              <button
                onClick={onExportExcel}
                className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-slate-800 transition-colors"
                title="Download formatted Excel (.xlsx)"
              >
                <FileSpreadsheet className="h-4 w-4" />
              </button>
            </div>

            {/* Product Catalog */}
            <button
              onClick={onOpenCatalogModal}
              className="p-1.5 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-slate-800 transition-colors border border-slate-800"
              title="Product SKU Catalog & Economics"
            >
              <Package className="h-4 w-4" />
            </button>

            {/* Settings */}
            <button
              onClick={onOpenSettingsModal}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors border border-slate-800"
              title="MCP Endpoint & Economics Settings"
            >
              <Settings className="h-4 w-4" />
            </button>

          </div>

        </div>
      </div>
    </header>
  );
}

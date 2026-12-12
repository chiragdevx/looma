import React, { useState, useEffect } from 'react';
import { 
  X, 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle, 
  Terminal, 
  History, 
  Activity, 
  Layers, 
  ShieldCheck, 
  ArrowRight,
  Server
} from 'lucide-react';
import { api } from '../utils/api';

export default function McpSyncModal({
  isOpen,
  onClose,
  onSyncComplete,
  defaultEndpoint
}) {
  const [activeTab, setActiveTab] = useState('sync'); // 'sync' | 'test' | 'logs'
  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split('T')[0];
  });
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().split('T')[0]);
  const [channelName, setChannelName] = useState('CUSTOM');
  
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  const [syncError, setSyncError] = useState(null);
  
  // Test connection state
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  
  // Logs state
  const [logs, setLogs] = useState([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  useEffect(() => {
    if (isOpen && activeTab === 'logs') {
      loadLogs();
    }
  }, [isOpen, activeTab]);

  const loadLogs = async () => {
    setIsLoadingLogs(true);
    try {
      const data = await api.getMcpLogs();
      setLogs(data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const data = await api.testMcpConnection(defaultEndpoint);
      setTestResult(data);
    } catch (err) {
      setTestResult({ success: false, error: err.message });
    } finally {
      setIsTesting(false);
    }
  };

  const handleTriggerSync = async () => {
    setIsSyncing(true);
    setSyncResult(null);
    setSyncError(null);

    try {
      const res = await api.triggerMcpSync({
        dateFrom,
        dateTo,
        channelName,
        endpoint: defaultEndpoint
      });
      setSyncResult(res);
      if (onSyncComplete) {
        onSyncComplete(res);
      }
    } catch (err) {
      setSyncError(err.message || 'Sync failed');
    } finally {
      setIsSyncing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-white">
          <div className="flex items-center space-x-3">
            <div className="h-9 w-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200 shadow-sm">
              <RefreshCw className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                Shiprocket API Sync Engine
              </h2>
              <p className="text-xs text-slate-500 font-medium">
                Direct Shiprocket REST API & Logistics Intelligence
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-5 pt-2">
          <button
            onClick={() => setActiveTab('sync')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'sync'
                ? 'border-blue-600 text-blue-600 bg-white rounded-t-lg shadow-sm'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Live Sync Pipeline
          </button>
          <button
            onClick={() => setActiveTab('test')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'test'
                ? 'border-blue-600 text-blue-600 bg-white rounded-t-lg shadow-sm'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            Connection & Tools
          </button>
          <button
            onClick={() => setActiveTab('logs')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'logs'
                ? 'border-blue-600 text-blue-600 bg-white rounded-t-lg shadow-sm'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Sync Logs History
          </button>
        </div>

        {/* Tab Content */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1 text-xs font-sans">
          
          {/* TAB 1: SYNC PIPELINE */}
          {activeTab === 'sync' && (
            <div className="space-y-4">
              
              {/* Endpoint Banner */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                <div className="flex items-center space-x-2 truncate">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                  <span className="text-slate-600 font-medium">Target MCP URL:</span>
                  <span className="text-slate-900 font-mono font-bold truncate">{defaultEndpoint}</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-mono font-bold">
                  SSE / JSON-RPC 2.0
                </span>
              </div>

              {/* Sync Parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-700 font-bold mb-1.5">
                    Date Range From
                  </label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="saas-input-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1.5">
                    Date Range To
                  </label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="saas-input-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1.5">
                  Shiprocket Channel
                </label>
                <select
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                  className="saas-input font-medium"
                >
                  <option value="CUSTOM">CUSTOM (Manual / Store Orders)</option>
                  <option value="Shopify">Shopify</option>
                  <option value="All">All Integrated Channels</option>
                </select>
              </div>

              {/* Action Button */}
              <button
                onClick={handleTriggerSync}
                disabled={isSyncing}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm shadow-blue-500/20 transition-all disabled:opacity-50 active:scale-95"
              >
                <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? 'Executing Shiprocket MCP Tool Call...' : 'Execute Live Sync via ViaSocket MCP'}
              </button>

              {/* Live Execution Output Console */}
              {(syncResult || syncError || isSyncing) && (
                <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 font-mono text-xs space-y-2 text-slate-100 shadow-inner">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="text-slate-400 flex items-center gap-1.5 font-sans font-bold">
                      <Terminal className="h-3.5 w-3.5 text-blue-400" />
                      MCP Execution Log
                    </span>
                    {isSyncing && <span className="text-blue-400 animate-pulse text-[11px]">Streaming SSE Response...</span>}
                    {syncResult && <span className="text-emerald-400 text-[11px] font-bold">✓ Sync Complete</span>}
                    {syncError && <span className="text-rose-400 text-[11px] font-bold">✕ Sync Error</span>}
                  </div>

                  {isSyncing && (
                    <div className="text-slate-400 space-y-1 text-[11px]">
                      <p>→ Handshake protocol version 2024-11-05 initialized</p>
                      <p>→ Calling tool: `Shiprocket` with action `rowndat42w7s` (Search Orders)...</p>
                      <p>→ Channel: `{channelName}` | Date filter: {dateFrom} to {dateTo}</p>
                    </div>
                  )}

                  {syncResult && (
                    <div className="text-slate-200 space-y-1.5 text-[11px]">
                      <p className="text-emerald-400 font-semibold">
                        ✓ Successfully processed {syncResult.ordersCount} live orders across {syncResult.upsertedCount} SKU tracking buckets.
                      </p>
                      <p className="text-slate-400 font-sans">
                        Delivery rates automatically computed & remitted revenue recalculated.
                      </p>
                    </div>
                  )}

                  {syncError && (
                    <div className="text-rose-400 text-[11px] font-bold">
                      Error: {syncError}
                    </div>
                  )}
                </div>
              )}

            </div>
          )}

          {/* TAB 2: TEST HANDSHAKE */}
          {activeTab === 'test' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 font-medium">
                Test JSON-RPC 2.0 handshake and retrieve available tools exposed by the ViaSocket Shiprocket MCP Server.
              </p>

              <button
                onClick={handleTestConnection}
                disabled={isTesting}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm transition-all"
              >
                <Server className={`h-3.5 w-3.5 ${isTesting ? 'animate-spin' : ''}`} />
                {isTesting ? 'Testing Handshake...' : 'Ping MCP Server & List Tools'}
              </button>

              {testResult && (
                <div className="space-y-3 font-mono text-xs">
                  <div className={`p-3 rounded-xl border ${
                    testResult.success ? 'badge-emerald w-full' : 'badge-rose w-full'
                  }`}>
                    {testResult.success ? '✓ MCP Server Online & Protocol Validated' : `✕ Connection Failed: ${testResult.error}`}
                  </div>

                  {testResult.tools && testResult.tools.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-900 font-sans">Exposed Tools & Actions:</h4>
                      {testResult.tools.map((t, idx) => (
                        <div key={idx} className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                          <div className="text-blue-700 font-bold">{t.name}</div>
                          <div className="text-slate-600 text-[11px] font-sans whitespace-pre-line line-clamp-4">
                            {t.description}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: LOGS */}
          {activeTab === 'logs' && (
            <div className="space-y-3">
              {isLoadingLogs ? (
                <div className="text-center py-8 text-slate-400 text-xs">Loading sync logs...</div>
              ) : logs.length === 0 ? (
                <div className="text-center py-8 text-slate-500 text-xs font-sans">No sync logs recorded yet.</div>
              ) : (
                <div className="space-y-2">
                  {logs.map((log) => (
                    <div key={log.id} className="p-3 bg-slate-50 rounded-xl border border-slate-200 font-mono text-xs flex items-center justify-between">
                      <div>
                        <div className="flex items-center space-x-2">
                          <span className={`h-2 w-2 rounded-full ${log.status === 'SUCCESS' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                          <span className="font-bold text-slate-900">{log.timestamp.replace('T', ' ').slice(0, 19)}</span>
                          <span className="text-slate-600">({log.orders_count} orders)</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">
                          Channel: {log.channel} | Date Range: {log.date_from} → {log.date_to}
                        </div>
                      </div>
                      <span className={log.status === 'SUCCESS' ? 'badge-emerald' : 'badge-rose'}>
                        {log.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 rounded-xl text-xs font-bold transition-colors shadow-sm"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
}

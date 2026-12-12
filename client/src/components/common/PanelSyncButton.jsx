import React, { useState } from 'react';
import { RefreshCw, Check, AlertCircle } from 'lucide-react';

export default function PanelSyncButton({
  label = 'Refresh',
  type = 'refresh', // 'refresh' or 'sync'
  onAction,
  lastUpdated = null,
  disabled = false
}) {
  const [status, setStatus] = useState('idle'); // 'idle' | 'loading' | 'success' | 'error'
  const [errorMessage, setErrorMessage] = useState('');

  const handleClick = async () => {
    if (status === 'loading' || disabled) return;
    setStatus('loading');
    setErrorMessage('');
    try {
      if (onAction) {
        await onAction();
      }
      setStatus('success');
      setTimeout(() => setStatus('idle'), 2500);
    } catch (err) {
      console.error(`Action failed for ${label}:`, err);
      setErrorMessage(err.message || 'Action failed');
      setStatus('error');
      setTimeout(() => setStatus('idle'), 3500);
    }
  };

  const formatKolkataTime = (dateObj) => {
    if (!dateObj) return '';
    try {
      const d = typeof dateObj === 'string' || typeof dateObj === 'number' ? new Date(dateObj) : dateObj;
      return d.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch (e) {
      return '';
    }
  };

  const timeStr = lastUpdated ? formatKolkataTime(lastUpdated) : '';

  return (
    <div className="flex items-center gap-2">
      {timeStr && (
        <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
          {type === 'sync' ? 'Last synced' : 'Last refreshed'}: {timeStr}
        </span>
      )}

      <button
        onClick={handleClick}
        disabled={status === 'loading' || disabled}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-xs shrink-0 select-none ${
          status === 'loading'
            ? 'bg-blue-50 text-blue-700 border border-blue-200 cursor-not-allowed'
            : status === 'success'
            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            : status === 'error'
            ? 'bg-rose-50 text-rose-700 border border-rose-200'
            : 'bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 border border-slate-200 hover:border-slate-300'
        }`}
        title={status === 'error' ? `${label} failed — existing data retained` : (type === 'sync' ? 'Ingest latest external data' : 'Recalculate and refresh view')}
      >
        {status === 'loading' && <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-600" />}
        {status === 'success' && <Check className="h-3.5 w-3.5 text-emerald-600" />}
        {status === 'error' && <AlertCircle className="h-3.5 w-3.5 text-rose-600" />}
        {status === 'idle' && <RefreshCw className="h-3.5 w-3.5 text-slate-500" />}

        <span>
          {status === 'loading' ? (type === 'sync' ? 'Syncing...' : 'Refreshing...') :
           status === 'success' ? (type === 'sync' ? 'Synced' : 'Refreshed') :
           status === 'error' ? 'Failed' :
           label}
        </span>
      </button>
    </div>
  );
}

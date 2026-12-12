import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export default function Toast({ message, type = 'success', onClose }) {
  if (!message) return null;

  const isSuccess = type === 'success';
  const isError = type === 'error';

  return (
    <div className="fixed bottom-5 right-5 z-50 animate-slideUp">
      <div className={`flex items-center space-x-3 px-4 py-3 rounded-xl shadow-2xl border text-xs font-medium backdrop-blur-md ${
        isSuccess 
          ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200' 
          : isError
          ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
          : 'bg-slate-900/90 border-slate-700 text-slate-200'
      }`}>
        {isSuccess && <CheckCircle2 className="h-4 w-4 text-emerald-400 flex-shrink-0" />}
        {isError && <AlertCircle className="h-4 w-4 text-rose-400 flex-shrink-0" />}
        {!isSuccess && !isError && <Info className="h-4 w-4 text-amber-400 flex-shrink-0" />}
        <span>{message}</span>
        {onClose && (
          <button onClick={onClose} className="p-0.5 hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

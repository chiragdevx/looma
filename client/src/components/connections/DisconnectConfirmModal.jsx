import React, { useState } from 'react';
import { AlertTriangle, X, ShieldAlert, CheckCircle2 } from 'lucide-react';
import ProviderLogo from '../ui/ProviderLogo';

export default function DisconnectConfirmModal({
  isOpen,
  onClose,
  provider,
  providerName,
  onConfirmDisconnect
}) {
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  if (!isOpen) return null;

  const handleDisconnect = async () => {
    setIsDisconnecting(true);
    try {
      await onConfirmDisconnect(provider);
      onClose();
    } catch (err) {
      // Handled by parent toast
    } finally {
      setIsDisconnecting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-md animate-in fade-in duration-150">
      <div 
        className="modal-spring bg-[var(--surface)] border border-[var(--border)] rounded-3xl w-full max-w-md overflow-hidden shadow-2xl space-y-5 p-6"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold font-sans text-[var(--text-primary)]">
                Disconnect {providerName || provider}?
              </h3>
              <p className="text-xs font-sans text-[var(--text-muted)]">
                Pause data synchronization
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isDisconnecting}
            className="btn-tactile p-1.5 rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Informational Message */}
        <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl p-4 space-y-2.5 text-xs font-sans">
          <div className="flex items-start gap-2.5 text-[var(--text-secondary)] leading-relaxed">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0 mt-1.5"></span>
            <span>
              Automated and manual data synchronization for <strong>{providerName || provider}</strong> will be paused immediately.
            </span>
          </div>
          <div className="flex items-start gap-2.5 text-emerald-700 dark:text-emerald-300 leading-relaxed font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              All historical orders, shipments, freight ledger entries, and contribution-margin analytics will remain <strong>safely preserved</strong>.
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-2 font-sans">
          <button
            type="button"
            onClick={onClose}
            disabled={isDisconnecting}
            className="btn-tactile gp-button-secondary text-xs px-4 py-2.5 rounded-xl cursor-pointer"
          >
            Keep Connected
          </button>
          <button
            type="button"
            onClick={handleDisconnect}
            disabled={isDisconnecting}
            className="btn-tactile text-xs font-bold font-sans py-2.5 px-4 rounded-xl text-white bg-rose-600 hover:bg-rose-700 transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <span>{isDisconnecting ? 'Disconnecting…' : 'Disconnect Integration'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

import React, { useState, useEffect, useRef } from 'react';
import { Bell, X, CheckCircle2, ArrowRight, Info, AlertTriangle, ShieldAlert } from 'lucide-react';
import { useNotifications } from '../../context/NotificationContext';

export default function NotificationCenter() {
  const { notifications, dismissNotification, clearAll } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);
  const triggerRef = useRef(null);

  const count = notifications.length;

  // Handle outside click & escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e) => {
      if (
        dropdownRef.current && 
        !dropdownRef.current.contains(e.target) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const getIconForType = (type) => {
    switch (type) {
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />;
      case 'critical':
      case 'error':
        return <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />;
      case 'info':
      default:
        return <Info className="w-4 h-4 text-blue-500 shrink-0" />;
    }
  };

  return (
    <div className="relative shrink-0">
      {/* Trigger Button */}
      <button
        ref={triggerRef}
        onClick={() => setIsOpen(!isOpen)}
        className="btn-tactile relative flex items-center justify-center h-9 w-9 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] hover:border-[var(--border-strong)] transition-all shadow-2xs cursor-pointer active:scale-[0.98]"
        aria-label="Notification Center"
        title={count > 0 ? `${count} active notification${count > 1 ? 's' : ''}` : 'Notifications'}
      >
        <Bell className={`w-4 h-4 transition-colors ${count > 0 ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`} />
        
        {count > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4.5 min-w-4.5 px-1 items-center justify-center rounded-full bg-amber-500 text-[10px] font-mono font-extrabold text-white shadow-xs animate-in zoom-in-50 duration-150">
            {count}
          </span>
        )}
      </button>

      {/* Popover Menu */}
      {isOpen && (
        <div 
          ref={dropdownRef}
          className="popover-spring absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-[var(--surface)]/95 backdrop-blur-xl border border-[var(--border)] shadow-2xl z-50 animate-in fade-in duration-150 overflow-hidden flex flex-col max-h-[480px]"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] bg-[var(--surface-subtle)]/60">
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold text-[var(--text-primary)] tracking-tight">
                Notifications
              </span>
              {count > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                  {count}
                </span>
              )}
            </div>

            {count > 0 && (
              <button
                onClick={clearAll}
                className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                Clear all
              </button>
            )}
          </div>

          {/* Notifications List */}
          <div className="overflow-y-auto divide-y divide-[var(--border)] p-2 space-y-1">
            {count === 0 ? (
              <div className="py-8 px-4 text-center space-y-2">
                <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  All caught up
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  No active system alerts or pending channel notices.
                </p>
              </div>
            ) : (
              notifications.map((notif) => (
                <div
                  key={notif.id}
                  className="p-3 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-subtle)] transition-colors border border-transparent hover:border-[var(--border)] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      {getIconForType(notif.type)}
                      <div>
                        {notif.category && (
                          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                            {notif.category}
                          </span>
                        )}
                        <h4 className="text-xs font-bold text-[var(--text-primary)] leading-snug">
                          {notif.title}
                        </h4>
                      </div>
                    </div>
                    <button
                      onClick={() => dismissNotification(notif.id)}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-md transition cursor-pointer shrink-0"
                      title="Dismiss"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p className="text-[11px] text-[var(--text-secondary)] pl-6 leading-relaxed">
                    {notif.message}
                  </p>

                  {notif.onAction && notif.actionLabel && (
                    <div className="pl-6 pt-1">
                      <button
                        onClick={() => {
                          setIsOpen(false);
                          notif.onAction();
                        }}
                        className="btn-tactile inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-[var(--brand-primary)] text-white hover:opacity-95 transition shadow-2xs cursor-pointer active:scale-[0.98]"
                      >
                        <span>{notif.actionLabel}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

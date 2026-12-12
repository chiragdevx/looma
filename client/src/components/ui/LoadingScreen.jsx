import React, { useState, useEffect } from 'react';

const LOADING_MESSAGES = [
  'Preparing your financial workspace...',
  'Connecting commerce, ad spend & fulfillment truth...',
  'Resolving delivery rates & cohort snapshots...',
  'Reconciling unit economics & contribution margins...'
];

const SYNC_MESSAGES = [
  'Synchronizing all connected channels (Shopify, Shiprocket, Meta Ads)...',
  'Ingesting real-time orders, catalog updates & ad spend...',
  'Reconciling logistics tracking, NDR & delivery statuses...',
  'Refreshing financial intelligence across all workspaces...'
];

export default function LoadingScreen({ message, isSyncing = false }) {
  const [msgIndex, setMsgIndex] = useState(0);

  useEffect(() => {
    if (message) return;
    const activeList = isSyncing ? SYNC_MESSAGES : LOADING_MESSAGES;
    const interval = setInterval(() => {
      setMsgIndex(prev => (prev + 1) % activeList.length);
    }, 1800);
    return () => clearInterval(interval);
  }, [message, isSyncing]);

  return (
    <div className="flex h-screen w-screen flex-col items-center justify-center bg-[var(--app-bg)] text-[var(--text-primary)] transition-colors duration-300 select-none">
      <div className="relative flex flex-col items-center">
        
        {/* Glowing brand halo */}
        <div className="absolute -inset-8 rounded-full bg-forest-500/10 blur-2xl animate-pulse" />

        {/* LOOMA Logo Mark */}
        <div className="relative flex items-center justify-center h-16 w-16 rounded-2xl bg-forest text-ecru shadow-xl border border-forest-600/30">
          <span className="font-display text-2xl font-extrabold tracking-tighter">L</span>
          <div className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full bg-emerald-500 border-2 border-[var(--app-bg)] animate-ping" />
          <div className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full bg-emerald-500 border-2 border-[var(--app-bg)]" />
        </div>

        {/* Brand Name Typography */}
        <div className="mt-5 text-center">
          <div className="flex items-center justify-center gap-1.5">
            <span className="font-display text-lg font-black tracking-widest text-[var(--text-primary)] uppercase">
              LOOMA
            </span>
            <span className="text-[10px] font-mono font-bold text-[var(--text-muted)] tracking-wider">
              by Green Pixxel
            </span>
          </div>

          {/* Animated Wave Indicator */}
          <div className="mt-3 flex items-center justify-center gap-1">
            <div className="h-1.5 w-1.5 rounded-full bg-forest dark:bg-emerald-400 animate-bounce [animation-delay:-0.3s]" />
            <div className="h-1.5 w-1.5 rounded-full bg-forest dark:bg-emerald-400 animate-bounce [animation-delay:-0.15s]" />
            <div className="h-1.5 w-1.5 rounded-full bg-forest dark:bg-emerald-400 animate-bounce" />
          </div>

          {/* Dynamic Copy */}
          <p className="mt-3 text-xs font-medium text-[var(--text-secondary)] tracking-tight h-5 transition-opacity duration-300 font-sans">
            {message || (isSyncing ? SYNC_MESSAGES[msgIndex] : LOADING_MESSAGES[msgIndex])}
          </p>
        </div>
      </div>
    </div>
  );
}

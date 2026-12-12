import React from 'react';

/**
 * Modern slim top progress bar for background refetches / date changes.
 * Animates smoothly along the top edge of a page or card without freezing the viewport.
 */
export function LoadingBar({ isLoading, className = '' }) {
  if (!isLoading) return null;

  return (
    <div className={`fixed top-0 left-0 right-0 z-50 h-1 bg-transparent overflow-hidden ${className}`}>
      <div className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-600 animate-[loading-bar_1.5s_ease-in-out_infinite]" />
    </div>
  );
}

export default LoadingBar;

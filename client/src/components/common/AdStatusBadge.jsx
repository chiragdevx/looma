import React from 'react';

/**
 * Universal Meta / Ad Delivery Status Normalizer
 * Resolves Meta Ads Manager statuses (ACTIVE, PAUSED, DELETED, ARCHIVED, CAMPAIGN_PAUSED, etc.)
 * into standardized operational states with high-contrast, dual-theme badges.
 */
export function normalizeAdStatus(rawStatus) {
  if (!rawStatus) return 'ACTIVE';
  const s = String(rawStatus).toUpperCase().trim();

  if (s === 'ACTIVE' || s === 'DELIVERING') {
    return 'ACTIVE';
  }
  if (s === 'PAUSED' || s === 'CAMPAIGN_PAUSED' || s === 'ADSET_PAUSED' || s === 'IN_PROCESS' || s === 'PENDING_REVIEW') {
    return 'PAUSED';
  }
  if (s === 'DELETED' || s === 'ARCHIVED' || s === 'DISAPPROVED' || s === 'WITH_ISSUES') {
    return 'DELETED';
  }
  return 'PAUSED';
}

export function getAdStatusMeta(rawStatus) {
  const normalized = normalizeAdStatus(rawStatus);

  if (normalized === 'ACTIVE') {
    return {
      status: 'ACTIVE',
      label: 'Active',
      pillClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20',
      dotClass: 'bg-emerald-500 animate-pulse'
    };
  }

  if (normalized === 'DELETED') {
    return {
      status: 'DELETED',
      label: 'Deleted',
      pillClass: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border border-zinc-500/20',
      dotClass: 'bg-zinc-400 dark:bg-zinc-500'
    };
  }

  // Default fallback: PAUSED
  return {
    status: 'PAUSED',
    label: 'Paused',
    pillClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20',
    dotClass: 'bg-amber-500'
  };
}

export default function AdStatusBadge({ status, className = '', size = 'sm' }) {
  const meta = getAdStatusMeta(status);

  const sizeClasses = size === 'xs'
    ? 'text-[7.5px] px-1 py-0.1 gap-1'
    : (size === 'md' ? 'text-[9.5px] px-2 py-0.5 gap-1.5' : 'text-[8.5px] px-1.5 py-0.2 gap-1');

  return (
    <span 
      className={`inline-flex items-center rounded-md font-mono font-bold tracking-tight shrink-0 select-none ${sizeClasses} ${meta.pillClass} ${className}`}
      title={`Delivery Status: ${meta.label}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} />
      <span>{meta.label}</span>
    </span>
  );
}

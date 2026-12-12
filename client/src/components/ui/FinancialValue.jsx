import React from 'react';

/**
 * Formats numbers into Indian numbering system (e.g. 1,23,456.78)
 */
export function formatIndianCurrency(amount, { showDecimals = true, fallback = '—' } = {}) {
  if (amount === null || amount === undefined || isNaN(Number(amount))) {
    return fallback;
  }
  const num = Number(amount);
  const isNegative = num < 0;
  const absNum = Math.abs(num);

  const parts = absNum.toFixed(showDecimals ? 2 : 0).split('.');
  let intPart = parts[0];
  const decPart = parts[1];

  // Indian comma grouping: last 3 digits, then every 2 digits
  let lastThree = intPart.substring(intPart.length - 3);
  const otherNumbers = intPart.substring(0, intPart.length - 3);
  if (otherNumbers !== '') {
    lastThree = ',' + lastThree;
  }
  const formattedInt = otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + lastThree;

  const result = `₹${formattedInt}${decPart !== undefined ? '.' + decPart : ''}`;
  return isNegative ? `-${result}` : result;
}

/**
 * Formats percentages (e.g. 18.5%)
 */
export function formatPercentage(rate, { showDecimals = 1, fallback = '—' } = {}) {
  if (rate === null || rate === undefined || isNaN(Number(rate))) {
    return fallback;
  }
  const num = Number(rate);
  return `${num.toFixed(showDecimals)}%`;
}

/**
 * Component for rendering financial values with strict state handling (no silent ₹0 for missing data)
 */
export default function FinancialValue({
  value,
  type = 'currency', // 'currency' | 'percentage' | 'number'
  showDecimals = true,
  state = 'VALID', // 'VALID' | 'CONFIGURATION_REQUIRED' | 'INCOMPLETE' | 'NOT_YET_AVAILABLE' | 'INSUFFICIENT_HISTORY' | 'LOADING'
  colorTone = 'neutral', // 'neutral' | 'positive' | 'negative' | 'brand'
  className = '',
  size = 'md', // 'sm' | 'md' | 'lg' | 'xl' | '2xl'
  isLoading = false
}) {
  if (isLoading || state === 'LOADING') {
    let skeletonWidth = 'w-20';
    let skeletonHeight = 'h-5';
    if (size === 'sm') { skeletonWidth = 'w-14'; skeletonHeight = 'h-3.5'; }
    if (size === 'lg') { skeletonWidth = 'w-24'; skeletonHeight = 'h-6'; }
    if (size === 'xl') { skeletonWidth = 'w-28'; skeletonHeight = 'h-7'; }
    if (size === '2xl') { skeletonWidth = 'w-32'; skeletonHeight = 'h-8'; }

    return (
      <span className={`inline-flex items-center ${className}`}>
        <span className={`inline-block ${skeletonWidth} ${skeletonHeight} bg-[var(--surface-subtle)] dark:bg-white/[0.08] rounded animate-pulse`} />
      </span>
    );
  }

  if (state === 'CONFIGURATION_REQUIRED') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-sans">
        Config Required
      </span>
    );
  }

  if (state === 'NOT_YET_AVAILABLE') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] font-sans">
        Not Yet Available
      </span>
    );
  }

  if (state === 'INSUFFICIENT_HISTORY') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] font-sans">
        Insufficient History
      </span>
    );
  }

  if (state === 'INCOMPLETE') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 font-sans">
        Incomplete
      </span>
    );
  }

  let formatted = '—';
  if (type === 'currency') {
    formatted = formatIndianCurrency(value, { showDecimals });
  } else if (type === 'percentage') {
    formatted = formatPercentage(value, { showDecimals: showDecimals ? 1 : 0 });
  } else {
    formatted = (value !== null && value !== undefined && !isNaN(Number(value)))
      ? Number(value).toLocaleString('en-IN')
      : '—';
  }

  let colorClass = 'text-[var(--text-primary)]';
  if (colorTone === 'positive') colorClass = 'text-[var(--positive)] font-bold';
  else if (colorTone === 'negative') colorClass = 'text-[var(--negative)] font-bold';
  else if (colorTone === 'brand') colorClass = 'text-[var(--brand-primary)] font-black';

  let sizeClass = 'text-sm font-semibold';
  if (size === 'sm') sizeClass = 'text-xs font-medium';
  if (size === 'lg') sizeClass = 'text-base font-bold';
  if (size === '2xl') {
    const strLen = String(formatted).length;
    // Optical font-size scaling for large currency numbers to prevent boundary clipping
    if (strLen > 14) {
      sizeClass = 'text-xl sm:text-2xl font-extrabold tracking-tight';
    } else if (strLen > 11) {
      sizeClass = 'text-2xl sm:text-[1.75rem] font-extrabold tracking-tight';
    } else {
      sizeClass = 'text-2xl sm:text-3xl font-extrabold tracking-tight';
    }
  }

  return (
    <span className={`tabular-nums font-mono whitespace-nowrap ${colorClass} ${sizeClass} ${className}`}>
      {formatted}
    </span>
  );
}

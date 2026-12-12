import React from 'react';
import { ArrowUp, ArrowDown, ArrowRight, Minus } from 'lucide-react';

/**
 * Reusable Semantic Performance Indicator
 * 
 * Accurately conveys performance based on business direction:
 * - Revenue, Delivery Rate, Delivered: higher is GOOD (green ↑), lower is BAD (red ↓)
 * - RTO, NDR, Cancellations, Costs: higher is BAD (red ↑), lower is GOOD (green ↓)
 * - Flat / zero delta: neutral grey →
 */
export function TrendIndicator({
  value,
  unit = '%',
  isGoodWhen = 'up',
  showArrow = true,
  className = ''
}) {
  if (value === null || value === undefined || isNaN(Number(value))) {
    return (
      <span className={`inline-flex items-center gap-1 text-xs text-[var(--text-muted)] font-medium ${className}`}>
        <Minus className="h-3.5 w-3.5 opacity-50" />
        <span>—</span>
      </span>
    );
  }

  const num = Number(value);
  const isZero = Math.abs(num) < 0.05;

  if (isZero) {
    return (
      <span className={`inline-flex items-center gap-1 text-xs text-[var(--text-muted)] font-semibold ${className}`}>
        {showArrow && <ArrowRight className="h-3.5 w-3.5 opacity-60" />}
        <span>0.0{unit}</span>
      </span>
    );
  }

  const isPositive = num > 0;
  const isGood = isGoodWhen === 'neutral' 
    ? false 
    : (isGoodWhen === 'up' ? isPositive : !isPositive);

  const colorClass = isGoodWhen === 'neutral'
    ? 'text-[var(--text-secondary)]'
    : (isGood 
        ? 'text-emerald-600 dark:text-emerald-400 font-bold' 
        : 'text-rose-600 dark:text-rose-400 font-bold');

  const formattedValue = `${Math.abs(num).toFixed(1)}${unit}`;

  return (
    <span className={`inline-flex items-center gap-1 text-xs ${colorClass} ${className}`}>
      {showArrow && (
        isPositive ? (
          <ArrowUp className="h-4 w-4 shrink-0 stroke-[2.5]" />
        ) : (
          <ArrowDown className="h-4 w-4 shrink-0 stroke-[2.5]" />
        )
      )}
      <span>{formattedValue}</span>
    </span>
  );
}

export default TrendIndicator;


import React from 'react';
import { ArrowUpRight, ArrowDownRight, Minus } from 'lucide-react';
import InfoTooltip from '../InfoTooltip';

export default function AnalyticsCard({ 
  title, 
  value, 
  delta = null, 
  prefix = '', 
  suffix = '', 
  subtitle = '', 
  source = '', 
  formula = '', 
  metricKey = null,
  tooltip = null,
  variant = 'default', // 'default', 'emerald', 'rose', 'amber', 'blue'
  icon: Icon = null,
  onClick = null,
  isLoading = false,
  compactValue = false
}) {
  const isPositiveDelta = delta !== null && delta > 0;
  const isNegativeDelta = delta !== null && delta < 0;

  return (
    <div 
      onClick={onClick}
      className={`card-tactile p-5 rounded-2xl border border-[var(--border)] shadow-xs flex flex-col justify-between h-full space-y-3 ${
        onClick ? 'btn-tactile cursor-pointer hover:border-[var(--brand-primary)]/50 active:scale-[0.985]' : ''
      }`}
    >
      <div className="space-y-2">
        {/* Header row: Uppercase label + InfoTooltip + Optional Icon/Badge */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider truncate">
              {title}
            </span>
            {tooltip ? (
              <InfoTooltip
                title={tooltip.title || title}
                description={tooltip.description || tooltip.text}
                source={tooltip.source}
                sourceType={tooltip.sourceType || 'shiprocket'}
                formula={tooltip.formula}
              />
            ) : (
              <InfoTooltip metricKey={metricKey || title} />
            )}
          </div>
          {Icon && (
            <div className="p-1.5 rounded-xl bg-[var(--surface-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 border border-[var(--border)] shrink-0">
              <Icon className="h-4 w-4" />
            </div>
          )}
        </div>

        {/* Big High-Contrast Monospace Metric */}
        <div className="flex items-baseline justify-between gap-2">
          {isLoading ? (
            <div className="h-8 w-28 rounded-lg bg-[var(--surface-subtle)] animate-pulse my-0.5" />
          ) : (
            <div className={`min-w-0 font-extrabold text-[var(--text-primary)] font-mono tabular-nums tracking-tight ${
              compactValue ? 'break-words text-base 2xl:text-xl' : 'whitespace-nowrap text-2xl sm:text-3xl'
            }`}>
              {prefix}{value}{suffix}
            </div>
          )}

          {!isLoading && delta !== null && (
            <div className={`flex items-center gap-0.5 text-xs font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
              isPositiveDelta 
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20' 
                : isNegativeDelta 
                ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20' 
                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]'
            }`}>
              {isPositiveDelta && <ArrowUpRight className="h-3.5 w-3.5" />}
              {isNegativeDelta && <ArrowDownRight className="h-3.5 w-3.5" />}
              {delta === 0 && <Minus className="h-3 w-3" />}
              <span>{Math.abs(delta)}%</span>
            </div>
          )}
        </div>

        {/* Secondary Subtitle Context */}
        {subtitle && !isLoading && (
          <p className="text-xs text-[var(--text-muted)] font-medium leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>

      {/* Structured Footer Divider */}
      <div className="pt-2 border-t border-[var(--border)]/50 flex items-center justify-between text-xs text-[var(--text-muted)] font-medium">
        <span className="truncate">
          {source ? `Source: ${source}` : (formula ? `fx: ${formula}` : 'Source: Verified Ledger')}
        </span>
        {formula && source && (
          <span className="font-mono text-[10px] text-[var(--text-muted)] shrink-0 ml-1" title={formula}>
            fx
          </span>
        )}
      </div>
    </div>
  );
}

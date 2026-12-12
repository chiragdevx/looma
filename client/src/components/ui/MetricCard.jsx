import React from 'react';
import FinancialValue from './FinancialValue';
import ProvenanceIndicator from './ProvenanceIndicator';
import InfoTooltip from '../InfoTooltip';

export default function MetricCard({
  title,
  secondaryTitle,
  stepNumber,
  value,
  type = 'currency',
  state = 'VALID',
  colorTone = 'neutral',
  subtitle,
  provenance,
  delta,
  deltaType = 'neutral', // 'positive' | 'negative' | 'neutral'
  icon: Icon,
  helpKey,
  helpText,
  className = '',
  action,
  isLoading = false
}) {
  return (
    <div className={`card-tactile p-5 flex flex-col justify-between min-w-0 transition-all duration-150 ${className}`}>
      <div className="min-w-0">
        {/* Header row: Label + Secondary Title + InfoTooltip + Step/Icon */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              {stepNumber !== undefined && (
                <span className="h-5 w-5 rounded-full bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 text-[11px] font-mono font-extrabold flex items-center justify-center shrink-0 border border-[var(--border)] shadow-2xs">
                  {stepNumber}
                </span>
              )}
              <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider leading-snug">
                {title}
              </span>
              {(helpKey || helpText) && (
                <InfoTooltip metricKey={helpKey} text={helpText} />
              )}
            </div>
            {secondaryTitle && (
              <span className="text-[11px] font-mono text-[var(--text-muted)] block mt-1 font-medium leading-tight">
                {secondaryTitle}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
            {provenance && (
              <ProvenanceIndicator provenance={provenance} showLabel={false} />
            )}
            {Icon && (
              <div className="p-2 rounded-xl bg-[var(--surface-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 border border-[var(--border)]">
                <Icon className="w-4 h-4" />
              </div>
            )}
          </div>
        </div>

        {/* Big KPI Metric Value */}
        <div className="mt-3.5 flex items-baseline gap-2 min-w-0 max-w-full">
          <FinancialValue
            value={value}
            type={type}
            state={isLoading ? 'LOADING' : state}
            colorTone={colorTone}
            size="2xl"
            isLoading={isLoading}
          />
        </div>
      </div>

      {/* Subtitle / Delta / Action footer (Zero-Truncation Policy: wrap naturally without ellipses) */}
      {(subtitle || delta !== undefined || action) && (
        <div className="mt-4 pt-2.5 border-t border-[var(--border)]/60 flex items-center justify-between text-xs text-[var(--text-muted)] font-medium gap-2">
          {isLoading ? (
            <div className="h-3.5 w-28 rounded-md bg-[var(--surface-subtle)] animate-pulse" />
          ) : (
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              {delta !== undefined && (
                <span className={`font-bold tabular-nums font-mono px-1.5 py-0.5 rounded text-[11px] shrink-0 ${
                  deltaType === 'positive' 
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' 
                    : deltaType === 'negative' 
                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20' 
                    : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]'
                }`}>
                  {delta > 0 ? `+${delta}` : delta}%
                </span>
              )}
              {subtitle && (
                <span className="font-medium text-[var(--text-secondary)] text-[11px] leading-relaxed">
                  {subtitle}
                </span>
              )}
            </div>
          )}
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
    </div>
  );
}

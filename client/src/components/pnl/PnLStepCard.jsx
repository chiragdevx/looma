import React from 'react';
import { 
  ChevronDown, 
  AlertCircle, 
  CheckCircle2, 
  Layers, 
  HelpCircle,
  TrendingUp,
  TrendingDown
} from 'lucide-react';
import { formatIndianCurrency, formatPercentage } from '../ui/FinancialValue';

/**
 * PnLStepCard - Interactive 7-Step Waterfall Accordion Card
 * 
 * Adheres to LOOMA Apple Design & Fluid Motion Standards (Emil Kowalski HIG):
 * - Instant Pointer-Down Response
 * - Critically Damped Spring transitions
 * - Zero-Truncation Policy (balanced matrices, high-contrast monospace metrics)
 * - Provider-Agnostic Source Truth Tagging
 */
export default function PnLStepCard({
  stepNumber,
  title,
  subtitle,
  badge,
  badgeTone = 'default', // 'emerald' | 'rose' | 'amber' | 'blue' | 'default'
  icon: Icon,
  mainValue,
  mainValueType = 'currency',
  secondaryValue,
  secondaryLabel,
  formula,
  provenance,
  isConfigRequired = false,
  isOpen = false,
  onToggle,
  items = [],
  children
}) {
  const isPositive = typeof mainValue === 'number' ? mainValue >= 0 : true;

  const getBadgeStyle = () => {
    switch (badgeTone) {
      case 'emerald':
        return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
      case 'rose':
        return 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25';
      case 'amber':
        return 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25';
      case 'blue':
        return 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25';
      default:
        return 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)]';
    }
  };

  return (
    <div 
      className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
        isOpen 
          ? 'bg-[var(--surface)] border-[var(--brand-primary)]/40 shadow-sm ring-1 ring-[var(--brand-primary)]/20' 
          : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)] hover:shadow-xs'
      }`}
    >
      {/* Header Bar (Clickable Trigger) */}
      <div 
        onClick={onToggle}
        className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer select-none active:scale-[0.995] transition-transform duration-100 ease-out"
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle?.(); } }}
      >
        {/* Left: Step Index, Icon, Title & Provenance */}
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="relative shrink-0">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-mono font-extrabold text-sm transition-colors ${
              isOpen 
                ? 'bg-forest text-ecru dark:bg-ecru dark:text-forest shadow-xs' 
                : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]'
            }`}>
              {stepNumber}
            </div>
            {Icon && (
              <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-md bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] shadow-2xs">
                <Icon className="w-3 h-3" />
              </div>
            )}
          </div>

          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)] tracking-tight">
                {title}
              </h3>
              {badge && (
                <span className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full border ${getBadgeStyle()}`}>
                  {badge}
                </span>
              )}
              {isConfigRequired && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  <AlertCircle className="w-3 h-3" />
                  Config Required
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap text-xs text-[var(--text-muted)]">
              {subtitle && <span>{subtitle}</span>}
              {provenance && (
                <>
                  <span>•</span>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {provenance}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Main Metric Value & Accordion Chevron */}
        <div className="flex items-center justify-between md:justify-end gap-5 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-[var(--border)]/60">
          <div className="text-left md:text-right space-y-0.5">
            <div className="flex items-baseline md:justify-end gap-1.5">
              <span className={`text-lg sm:text-xl lg:text-2xl font-mono font-extrabold tracking-tight tabular-nums ${
                isConfigRequired 
                  ? 'text-amber-600 dark:text-amber-400 italic text-base'
                  : (typeof mainValue === 'number' && mainValue < 0 
                      ? 'text-rose-600 dark:text-rose-400' 
                      : 'text-[var(--text-primary)]')
              }`}>
                {isConfigRequired ? 'Action Required' : (
                  mainValueType === 'currency' 
                    ? formatIndianCurrency(mainValue) 
                    : (mainValueType === 'percentage' ? formatPercentage(mainValue) : mainValue)
                )}
              </span>
            </div>

            {secondaryValue != null && (
              <div className="text-[11px] font-mono text-[var(--text-muted)] font-medium">
                {secondaryLabel && <span className="mr-1">{secondaryLabel}:</span>}
                <span className="font-bold text-[var(--text-secondary)]">
                  {typeof secondaryValue === 'number' ? formatIndianCurrency(secondaryValue) : secondaryValue}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] border border-[var(--border)] transition-transform duration-200 ${
              isOpen ? 'rotate-180 bg-[var(--hover)] text-[var(--text-primary)]' : ''
            }`}
            aria-label={isOpen ? "Collapse Step Details" : "Expand Step Details"}
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Expandable Breakdown Drawer (Animated) */}
      {isOpen && (
        <div className="border-t border-[var(--border)] bg-[var(--surface-subtle)]/40 p-4 sm:p-5 space-y-4 animate-in fade-in slide-in-from-top-2 duration-200">
          {/* Plain-English Mathematical Formula Strip */}
          {formula && (
            <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-start sm:items-center gap-2.5 text-xs text-[var(--text-secondary)]">
              <Layers className="w-4 h-4 text-forest dark:text-ecru shrink-0 mt-0.5 sm:mt-0" />
              <div className="flex-1 min-w-0">
                <span className="font-bold text-[var(--text-primary)] mr-2">Formula:</span>
                <span className="font-mono text-[11px] font-medium text-[var(--text-secondary)] break-words">
                  {formula}
                </span>
              </div>
            </div>
          )}

          {/* Key Line Items Breakdown Grid */}
          {items && items.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {items.map((item, idx) => {
                const isItemNegative = typeof item.value === 'number' && item.value < 0;
                return (
                  <div 
                    key={idx}
                    className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1 hover:border-[var(--border-strong)] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)] font-medium">
                      <span className="truncate" title={item.label}>{item.label}</span>
                      {item.tag && (
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)] shrink-0">
                          {item.tag}
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-mono font-bold text-[var(--text-primary)] tabular-nums flex items-baseline justify-between">
                      <span className={isItemNegative ? 'text-rose-600 dark:text-rose-400' : ''}>
                        {item.type === 'currency' 
                          ? formatIndianCurrency(item.value)
                          : (item.type === 'percentage' 
                              ? formatPercentage(item.value) 
                              : (item.type === 'number' ? item.value.toLocaleString('en-IN') : item.value))}
                      </span>
                      {item.subtext && (
                        <span className="text-[10px] font-mono text-[var(--text-muted)] font-normal ml-1">
                          {item.subtext}
                        </span>
                      )}
                    </div>
                    {item.note && (
                      <p className="text-[10px] text-[var(--text-muted)] font-sans leading-tight">
                        {item.note}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Custom Injected Content (if any) */}
          {children}
        </div>
      )}
    </div>
  );
}

import React from 'react';
import { 
  TrendingUp, 
  Package, 
  Truck, 
  Megaphone, 
  CheckCircle2, 
  Receipt, 
  ShieldCheck, 
  AlertCircle,
  ArrowUpRight,
  ArrowDownRight
} from 'lucide-react';
import { formatIndianCurrency, formatPercentage } from '../ui/FinancialValue';
import InfoTooltip from '../InfoTooltip';

/**
 * CfoExecutiveScorecard - 6 Master CFO Hero Metric Cards
 * 
 * Complies with Apple Fluid Motion & Executive UI Design:
 * - High-contrast monospace financial typography
 * - Glassmorphic depth with subtle ambient tone glows
 * - Dual-theme OLED Black & Executive Slate compliance
 * - Built-in micro retention progress indicators
 * - Zero-truncation policy
 */
export default function CfoExecutiveScorecard({
  isProjected = true,
  portfolio = {},
  overheads = 0,
  reconData = {},
  isLoading = false
}) {
  // Top Line Revenue
  const baseRevenue = isProjected
    ? (portfolio.projectedBaseNetRevenue ?? portfolio.projectedDeliveredRevenue ?? 0)
    : (portfolio.netSalesActivity ?? portfolio.actualNetRevenue ?? 0);

  const grossPlacedGmv = isProjected
    ? (portfolio.grossPlacedGmv ?? 0)
    : (portfolio.grossSalesActivity ?? 0);

  // CM1 Gross Profit
  const cogs = isProjected ? (portfolio.projectedCogs ?? 0) : (portfolio.netCogsActivity ?? 0);
  const packaging = isProjected ? (portfolio.portfolioProjectedPackaging ?? 0) : (portfolio.grossPackagingActivity ?? 0);
  const cm1 = isProjected 
    ? (portfolio.projectedCm1 ?? (baseRevenue - cogs - packaging)) 
    : (portfolio.cm1Activity ?? (baseRevenue - cogs - packaging));
  const cm1Margin = baseRevenue > 0 ? Number(((cm1 / baseRevenue) * 100).toFixed(1)) : null;

  // CM2 Direct Profit
  const shipping = isProjected ? (portfolio.projectedShippingFreight ?? 0) : (portfolio.actualLogistics ?? 0);
  const fees = isProjected 
    ? ((portfolio.projectedPgFees ?? 0) + (portfolio.projectedCheckoutFees ?? 0))
    : ((portfolio.actualPgFees ?? 0) + (portfolio.actualCheckoutFees ?? 0));
  const cm2 = isProjected
    ? (portfolio.projectedCm2 ?? (cm1 - shipping - fees))
    : (portfolio.cm2Activity ?? (cm1 - shipping - fees));
  const cm2Margin = baseRevenue > 0 ? Number(((cm2 / baseRevenue) * 100).toFixed(1)) : null;

  // CM3 Contribution Profit
  const adSpend = isProjected ? (portfolio.metaBaseSpend ?? 0) : (portfolio.actualMetaSpend ?? 0);
  const cm3 = isProjected
    ? (portfolio.projectedCm3 ?? (cm2 - adSpend))
    : (portfolio.cm3Activity ?? (cm2 - adSpend));
  const cm3Margin = baseRevenue > 0 ? Number(((cm3 / baseRevenue) * 100).toFixed(1)) : null;
  const deliveredRoas = isProjected ? portfolio.projectedDeliveredRoas : portfolio.actualRoas;

  // Operating EBITDA
  const ebitda = isProjected
    ? (portfolio.projectedEbitda ?? (cm3 - overheads))
    : (portfolio.liveOperatingEbitda ?? (portfolio.ebitda != null ? portfolio.ebitda - overheads : (cm3 - overheads)));
  const ebitdaMargin = baseRevenue > 0 ? Number(((ebitda / baseRevenue) * 100).toFixed(1)) : null;

  // Decoupled GST Position
  const outputGst = reconData?.sales?.outputGst ?? 0;
  const courierGst = isProjected ? (portfolio.courierGst ?? 0) : (portfolio.courierGst ?? 0);
  const metaGst = reconData?.marketing?.marketingInputGstCredit ?? (adSpend * 0.18);
  const totalItc = courierGst + metaGst;
  const netGstPayable = Math.max(0, outputGst - totalItc);

  const cards = [
    {
      id: 'revenue',
      step: 'Step 1',
      title: 'Delivered Base Net Revenue',
      subtitle: isProjected ? 'Expected Delivered Top Line' : 'Recognized Sales Activity',
      amount: baseRevenue,
      type: 'currency',
      tone: 'blue',
      icon: TrendingUp,
      tooltipKey: isProjected ? 'expectedRevenue' : 'netSalesActivity',
      retentionPct: grossPlacedGmv > 0 ? Number(((baseRevenue / grossPlacedGmv) * 100).toFixed(0)) : 100,
      retentionLabel: isProjected ? 'Realization vs Placed' : 'Recognized vs Placed',
      accentNote: isProjected ? `${portfolio.placedUnits || 0} units placed` : 'RTO reversed'
    },
    {
      id: 'cm1',
      step: 'Step 2',
      title: 'Gross Profit (CM1)',
      subtitle: 'After Landed COGS + Packaging',
      amount: cm1,
      type: 'currency',
      tone: cm1 >= 0 ? 'emerald' : 'rose',
      icon: Package,
      tooltipKey: isProjected ? 'profitAfterProductCost' : 'cm1Activity',
      marginPct: cm1Margin,
      retentionPct: baseRevenue > 0 ? Math.max(0, Math.min(100, cm1Margin || 0)) : 0,
      retentionLabel: 'Gross Margin Retention',
      accentNote: `COGS: ${formatIndianCurrency(cogs)} • Pkg: ${formatIndianCurrency(packaging)}`
    },
    {
      id: 'cm2',
      step: 'Step 3',
      title: 'Direct Profit (CM2)',
      subtitle: 'After Freight & Payment Fees',
      amount: cm2,
      type: 'currency',
      tone: cm2 >= 0 ? 'emerald' : 'rose',
      icon: Truck,
      tooltipKey: isProjected ? 'profitAfterShippingAndFees' : 'cm2Activity',
      marginPct: cm2Margin,
      retentionPct: baseRevenue > 0 ? Math.max(0, Math.min(100, cm2Margin || 0)) : 0,
      retentionLabel: 'Direct Margin Retention',
      accentNote: `Freight: ${formatIndianCurrency(shipping)} • Fees: ${formatIndianCurrency(fees)}`
    },
    {
      id: 'cm3',
      step: 'Step 4',
      title: 'Contribution Profit (CM3)',
      subtitle: 'After Performance Marketing',
      amount: cm3,
      type: 'currency',
      tone: cm3 >= 0 ? 'emerald' : 'rose',
      icon: Megaphone,
      tooltipKey: isProjected ? 'profitAfterMarketing' : 'cm3Activity',
      marginPct: cm3Margin,
      retentionPct: baseRevenue > 0 ? Math.max(0, Math.min(100, cm3Margin || 0)) : 0,
      retentionLabel: 'Marketing Contribution',
      accentNote: deliveredRoas != null ? `Delivered ROAS: ${deliveredRoas}x` : `Ad Spend: ${formatIndianCurrency(adSpend)}`
    },
    {
      id: 'ebitda',
      step: 'Step 5',
      title: 'Operating EBITDA',
      subtitle: 'After Prorated Fixed Overheads',
      amount: ebitda,
      type: 'currency',
      tone: ebitda >= 0 ? 'emerald' : 'rose',
      icon: CheckCircle2,
      tooltipKey: isProjected ? 'finalOperatingProfit' : 'liveOperatingEbitda',
      marginPct: ebitdaMargin,
      retentionPct: baseRevenue > 0 ? Math.max(0, Math.min(100, ebitdaMargin || 0)) : 0,
      retentionLabel: 'Operating Margin',
      accentNote: `Overheads: ${formatIndianCurrency(overheads)}`
    },
    {
      id: 'gst',
      step: 'Statutory',
      title: 'Net Statutory GST Position',
      subtitle: 'Decoupled Tax Position (Output − ITC)',
      amount: netGstPayable,
      type: 'currency',
      tone: 'amber',
      icon: ShieldCheck,
      tooltipKey: 'netStatutoryGst',
      retentionPct: outputGst > 0 ? Number(((totalItc / outputGst) * 100).toFixed(0)) : 0,
      retentionLabel: 'Tax Credit Offset',
      accentNote: `Output: ${formatIndianCurrency(outputGst)} • ITC: ${formatIndianCurrency(totalItc)}`
    }
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
      {cards.map((card) => {
        const isNegative = card.amount < 0;
        const Icon = card.icon;

        return (
          <div
            key={card.id}
            className={`p-4 rounded-2xl border transition-all duration-200 bg-[var(--surface)] relative overflow-hidden flex flex-col justify-between group hover:shadow-md hover:border-[var(--brand-primary)]/40 ${
              card.tone === 'emerald' 
                ? 'border-emerald-500/20 shadow-emerald-500/5' 
                : card.tone === 'rose' 
                  ? 'border-rose-500/25 shadow-rose-500/5' 
                  : 'border-[var(--border)]'
            }`}
          >
            {/* Top Accent Line */}
            <div 
              className={`absolute top-0 left-0 right-0 h-1 transition-opacity ${
                card.tone === 'emerald' 
                  ? 'bg-emerald-500' 
                  : card.tone === 'rose' 
                    ? 'bg-rose-500' 
                    : card.tone === 'blue' 
                      ? 'bg-blue-500' 
                      : 'bg-amber-500'
              }`} 
            />

            {/* Header: Step & Tooltip */}
            <div className="flex items-center justify-between gap-1 text-[11px] mb-2">
              <span className="font-mono font-bold uppercase tracking-wider text-[var(--text-muted)] text-[10px]">
                {card.step}
              </span>
              <div className="flex items-center gap-1">
                {card.marginPct != null && (
                  <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                    card.marginPct >= 0 
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' 
                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  }`}>
                    {card.marginPct > 0 ? '+' : ''}{card.marginPct}%
                  </span>
                )}
                {card.tooltipKey && <InfoTooltip metricKey={card.tooltipKey} />}
              </div>
            </div>

            {/* Title & Icon */}
            <div className="space-y-0.5 mb-3">
              <div className="flex items-center gap-1.5">
                <Icon className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                <h4 className="text-xs font-bold text-[var(--text-primary)] tracking-tight leading-snug line-clamp-1" title={card.title}>
                  {card.title}
                </h4>
              </div>
              <p className="text-[10px] text-[var(--text-muted)] font-medium line-clamp-1" title={card.subtitle}>
                {card.subtitle}
              </p>
            </div>

            {/* Main Value */}
            <div className="space-y-2 pt-1 border-t border-[var(--border)]/60">
              <div className="flex items-baseline justify-between gap-1">
                <span className={`text-xl font-mono font-black tracking-tight tabular-nums ${
                  isNegative 
                    ? 'text-rose-600 dark:text-rose-400' 
                    : card.tone === 'emerald'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[var(--text-primary)]'
                }`}>
                  {formatIndianCurrency(card.amount)}
                </span>

                {isNegative ? (
                  <ArrowDownRight className="w-3.5 h-3.5 text-rose-500 shrink-0 self-center" />
                ) : (
                  <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500 shrink-0 self-center" />
                )}
              </div>

              {/* Retention Progress Micro Bar */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[9px] font-mono text-[var(--text-muted)]">
                  <span>{card.retentionLabel}</span>
                  <span className="font-bold text-[var(--text-secondary)]">{card.retentionPct}%</span>
                </div>
                <div className="h-1 w-full bg-[var(--surface-subtle)] rounded-full overflow-hidden">
                  <div 
                    className={`h-full rounded-full transition-all duration-300 ${
                      card.tone === 'rose' 
                        ? 'bg-rose-500' 
                        : card.tone === 'emerald'
                          ? 'bg-emerald-500'
                          : card.tone === 'blue'
                            ? 'bg-blue-500'
                            : 'bg-amber-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, card.retentionPct))}%` }}
                  />
                </div>
              </div>

              {/* Accent Note Footer */}
              <div className="text-[10px] font-mono text-[var(--text-muted)] pt-0.5 truncate" title={card.accentNote}>
                {card.accentNote}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

import React, { useState } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Sector
} from 'recharts';
import { formatIndianCurrency } from '../ui/FinancialValue';
import CalculationPopover from './CalculationPopover';
import { Sparkles, Percent, IndianRupee } from 'lucide-react';

/**
 * Custom Active Shape for Apple-inspired Donut slice hover
 */
const renderActiveShape = (props) => {
  const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill } = props;
  return (
    <g>
      <Sector
        cx={cx}
        cy={cy}
        innerRadius={innerRadius - 3}
        outerRadius={outerRadius + 8}
        startAngle={startAngle}
        endAngle={endAngle}
        fill={fill}
        style={{
          filter: 'drop-shadow(0 6px 14px rgba(0, 0, 0, 0.35))',
          transition: 'all 200ms cubic-bezier(0.16, 1, 0.3, 1)'
        }}
      />
    </g>
  );
};

/**
 * Visual styling and metadata for operational overhead categories
 */
const OVERHEAD_CATEGORY_META = {
  RENT: {
    label: 'Rent & Facilities',
    shortLabel: 'Rent',
    color: '#64748B', // Slate
    bgClass: 'bg-slate-500',
    textColor: 'text-slate-600 dark:text-slate-400',
    borderClass: 'border-slate-500/30',
    desc: 'Shop & office rent and facilities'
  },
  SALARIES: {
    label: 'Salaries & Payroll',
    shortLabel: 'Salaries',
    color: '#0284C7', // Sky
    bgClass: 'bg-sky-500',
    textColor: 'text-sky-600 dark:text-sky-400',
    borderClass: 'border-sky-500/30',
    desc: 'Staff compensation and wages'
  },
  SOFTWARE: {
    label: 'Software & Tools',
    shortLabel: 'Software',
    color: '#8B5CF6', // Violet
    bgClass: 'bg-violet-500',
    textColor: 'text-violet-600 dark:text-violet-400',
    borderClass: 'border-violet-500/30',
    desc: 'Apps, SaaS subscriptions and tools'
  },
  WAREHOUSE: {
    label: 'Warehousing & Storage',
    shortLabel: 'Warehouse',
    color: '#D97706', // Amber dark
    bgClass: 'bg-amber-600',
    textColor: 'text-amber-700 dark:text-amber-400',
    borderClass: 'border-amber-600/30',
    desc: 'Fulfillment storage and warehousing'
  },
  AGENCY_RETAINERS: {
    label: 'Marketing Agency',
    shortLabel: 'Agency',
    color: '#EC4899', // Pink
    bgClass: 'bg-pink-500',
    textColor: 'text-pink-600 dark:text-pink-400',
    borderClass: 'border-pink-500/30',
    desc: 'Agency retainers and marketing help'
  },
  PACKAGING_OVERHEAD: {
    label: 'Packaging Supplies',
    shortLabel: 'Packaging',
    color: '#14B8A6', // Teal
    bgClass: 'bg-teal-500',
    textColor: 'text-teal-600 dark:text-teal-400',
    borderClass: 'border-teal-500/30',
    desc: 'Bulk packaging materials and branding'
  },
  PROFESSIONAL_FEES: {
    label: 'Legal & Accounting',
    shortLabel: 'Legal / CA',
    color: '#4F46E5', // Indigo
    bgClass: 'bg-indigo-600',
    textColor: 'text-indigo-600 dark:text-indigo-400',
    borderClass: 'border-indigo-600/30',
    desc: 'CA, legal counsel and compliance'
  },
  UTILITIES: {
    label: 'Utilities & Internet',
    shortLabel: 'Utilities',
    color: '#F97316', // Orange
    bgClass: 'bg-orange-500',
    textColor: 'text-orange-600 dark:text-orange-400',
    borderClass: 'border-orange-500/30',
    desc: 'Electricity, water and connectivity'
  },
  OTHER_RECURRING: {
    label: 'Other Overheads',
    shortLabel: 'Other Overheads',
    color: '#64748B', // Slate
    bgClass: 'bg-slate-500',
    textColor: 'text-slate-600 dark:text-slate-400',
    borderClass: 'border-slate-500/30',
    desc: 'Fixed recurring operating overheads'
  },
  ONE_TIME_ADJUSTMENT: {
    label: 'One-Time Adjustments',
    shortLabel: 'Adjustments',
    color: '#71717A', // Zinc
    bgClass: 'bg-zinc-500',
    textColor: 'text-zinc-600 dark:text-zinc-400',
    borderClass: 'border-zinc-500/30',
    desc: 'One-off operational adjustments'
  }
};

/**
 * SimpleProfitBar - Actual Cost & Profit Breakdown
 * 
 * Replaces synthetic ₹100 breakdown with authentic cost amounts,
 * interactive Recharts Donut Pie Chart, and dual Percentage (%) / Value (₹) toggle.
 */
const SLICE_CALC_KEYS = { cogs: 'goods', packaging: 'goods', shipping: 'shipping', adSpend: 'ads', fees: 'fees', salesGst: 'salesGst', profit: 'profit' };
const sliceCalcKey = slice => (slice.isOverhead ? 'overheads' : slice.isMarketing ? 'marketing' : SLICE_CALC_KEYS[slice.id]);

// Lightens a hex color so several costs in one category stay distinguishable.
const shadeColor = (hex, step) => {
  const value = parseInt(hex.slice(1), 16);
  const mix = channel => Math.round(channel + (255 - channel) * Math.min(0.6, step * 0.2));
  const [r, g, b] = [value >> 16, (value >> 8) & 255, value & 255].map(mix);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
};

export default function SimpleProfitBar({
  revenue = 0,
  cogs = 0,
  packaging = 0,
  shipping = 0,
  shippingEstimate = null,
  recordedShipping = [],
  adSpend = 0,
  fees = 0,
  salesGst = 0,
  marketingBreakdown = [],
  overheads = 0,
  rawOverheads = 0,
  overheadsByCategory = {},
  overheadsBreakdown = [],
  includeFixedExpenses = true,
  profit = 0,
  isProjected = false,
  calculations = null
}) {
  // 'value' = Actual Rupee amounts prominent, 'percentage' = % share prominent
  const [displayMode, setDisplayMode] = useState('value');
  const [activeIndex, setActiveIndex] = useState(null);

  const safeRev = revenue > 0 ? revenue : 1;
  const isLoss = profit < 0;
  const incomplete = profit == null;
  const marketingTotal = (marketingBreakdown || []).reduce((total, item) => total + (Number(item.amount) || 0), 0);
  const totalExpenses = cogs + packaging + shipping + adSpend + marketingTotal + fees + (salesGst ?? 0) + overheads;
  const marketingSlices = (marketingBreakdown || []).filter(item => item.amount > 0).map((item, index) => ({
    id: `marketing_${item.id ?? index}`,
    isMarketing: true,
    label: item.name || 'Marketing cost',
    amount: item.amount,
    percent: Number(((item.amount / safeRev) * 100).toFixed(1)),
    color: index ? shadeColor('#D946EF', index) : '#D946EF', // Fuchsia
    bgClass: 'bg-fuchsia-500',
    textColor: 'text-fuchsia-600 dark:text-fuchsia-400',
    borderClass: 'border-fuchsia-500/30',
    desc: `${item.ratePercent}% of delivered order value`
  }));

  // Percentage calculations against total sales revenue
  const cogsPct = Number(((cogs / safeRev) * 100).toFixed(1));
  const pkgPct = Number(((packaging / safeRev) * 100).toFixed(1));
  const shippingPct = Number(((shipping / safeRev) * 100).toFixed(1));
  const adPct = Number(((adSpend / safeRev) * 100).toFixed(1));
  const feesPct = Number(((fees / safeRev) * 100).toFixed(1));
  const salesGstPct = salesGst == null ? null : Number(((salesGst / safeRev) * 100).toFixed(1));
  const profitPct = Number(((profit / safeRev) * 100).toFixed(1));

  // Dynamic overhead slices based on authentic categories in manual_costs
  const activeCategoryEntries = Object.entries(overheadsByCategory || {}).filter(([_, amt]) => Number(amt) > 0);
  
  let overheadSlices = [];
  const fallbackMeta = catKey => OVERHEAD_CATEGORY_META[catKey] || {
    label: catKey.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, l => l.toUpperCase()),
    shortLabel: catKey,
    color: '#64748B',
    bgClass: 'bg-slate-500',
    textColor: 'text-slate-600 dark:text-slate-400',
    borderClass: 'border-slate-500/30',
    desc: 'Fixed operating overheads'
  };
  const itemizedOverheads = (overheadsBreakdown || []).filter(item => Number(item.profitCost ?? item.proratedBase) > 0);

  if (itemizedOverheads.length > 0) {
    const seenPerCategory = {};
    overheadSlices = itemizedOverheads.map((item, index) => {
      const catKey = item.category || 'OTHER_RECURRING';
      const meta = fallbackMeta(catKey);
      const repeat = seenPerCategory[catKey] = (seenPerCategory[catKey] ?? -1) + 1;
      const rawAmount = Number(item.profitCost ?? item.proratedBase);
      const amount = includeFixedExpenses ? rawAmount : 0;
      const gstNote = item.nonCreditableTax > 0
        ? ` · includes ${formatIndianCurrency(item.nonCreditableTax)} GST not claimable`
        : '';
      return {
        id: `overhead_item_${item.id ?? index}`,
        isOverhead: true,
        categoryKey: catKey,
        label: item.name || meta.label,
        amount,
        rawAmount,
        percent: Number(((amount / safeRev) * 100).toFixed(1)),
        rawPercent: Number(((rawAmount / safeRev) * 100).toFixed(1)),
        color: repeat ? shadeColor(meta.color, repeat) : meta.color,
        bgClass: meta.bgClass,
        textColor: meta.textColor,
        borderClass: meta.borderClass,
        desc: `${meta.label}${gstNote}`
      };
    });
  } else if (activeCategoryEntries.length > 0) {
    overheadSlices = activeCategoryEntries.map(([catKey, rawCatAmt]) => {
      const numRawCatAmt = Number(rawCatAmt);
      const catAmt = includeFixedExpenses ? numRawCatAmt : 0;
      const catPct = Number(((catAmt / safeRev) * 100).toFixed(1));
      const rawCatPct = Number(((numRawCatAmt / safeRev) * 100).toFixed(1));

      const meta = OVERHEAD_CATEGORY_META[catKey] || {
        label: catKey.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, l => l.toUpperCase()),
        shortLabel: catKey,
        color: '#64748B',
        bgClass: 'bg-slate-500',
        textColor: 'text-slate-600 dark:text-slate-400',
        borderClass: 'border-slate-500/30',
        desc: 'Fixed operating overheads'
      };

      const matchingItems = (overheadsBreakdown || []).filter(item => item.category === catKey);
      const itemNames = matchingItems.map(i => i.name).filter(Boolean);
      let sliceDesc = meta.desc;
      if (itemNames.length === 1) {
        sliceDesc = `${itemNames[0]} (${meta.desc})`;
      } else if (itemNames.length > 1) {
        sliceDesc = `${itemNames.join(', ')}`;
      }

      return {
        id: `overhead_${catKey.toLowerCase()}`,
        isOverhead: true,
        categoryKey: catKey,
        label: meta.label,
        amount: catAmt,
        rawAmount: numRawCatAmt,
        percent: catPct,
        rawPercent: rawCatPct,
        color: meta.color,
        bgClass: meta.bgClass,
        textColor: meta.textColor,
        borderClass: meta.borderClass,
        desc: sliceDesc
      };
    });
  } else if (rawOverheads > 0 || overheads > 0) {
    // Fallback if no specific categories were provided but overheads exist
    const effAmt = includeFixedExpenses ? overheads : 0;
    const effPct = Number(((effAmt / safeRev) * 100).toFixed(1));
    const rawEffPct = Number((((rawOverheads || overheads) / safeRev) * 100).toFixed(1));
    overheadSlices = [
      {
        id: 'overheads',
        isOverhead: true,
        categoryKey: 'GENERAL',
        label: 'Operating Overheads',
        amount: effAmt,
        rawAmount: rawOverheads || overheads,
        percent: effPct,
        rawPercent: rawEffPct,
        color: '#64748B',
        bgClass: 'bg-slate-500',
        textColor: 'text-slate-600 dark:text-slate-400',
        borderClass: 'border-slate-500/30',
        desc: 'Fixed operating overheads'
      }
    ];
  }

  // Slices definitions with distinct semantic colors
  const rawSlices = [
    {
      id: 'cogs',
      label: 'Making Product',
      amount: cogs,
      percent: cogsPct,
      color: '#6366F1', // Indigo
      bgClass: 'bg-indigo-500',
      textColor: 'text-indigo-600 dark:text-indigo-400',
      borderClass: 'border-indigo-500/30',
      desc: 'Sourcing & landed manufacturing cost'
    },
    {
      id: 'packaging',
      label: 'Packaging Boxes',
      amount: packaging,
      percent: pkgPct,
      color: '#EC4899', // Pink
      bgClass: 'bg-pink-500',
      textColor: 'text-pink-600 dark:text-pink-400',
      borderClass: 'border-pink-500/30',
      desc: 'Boxes, bubble wrap, tape & flyers'
    },
    {
      id: 'shipping',
      label: 'Courier & Shipping',
      amount: shipping,
      percent: shippingPct,
      color: '#F59E0B', // Amber
      bgClass: 'bg-amber-500',
      textColor: 'text-amber-600 dark:text-amber-400',
      borderClass: 'border-amber-500/30',
      desc: 'Forward delivery freight & RTO charges'
    },
    {
      id: 'adSpend',
      label: 'Ads (Meta / Insta)',
      amount: adSpend,
      percent: adPct,
      color: '#A855F7', // Purple
      bgClass: 'bg-purple-500',
      textColor: 'text-purple-600 dark:text-purple-400',
      borderClass: 'border-purple-500/30',
      desc: 'Facebook & Instagram marketing'
    },
    ...marketingSlices,
    {
      id: 'fees',
      label: 'Payment Gateways',
      amount: fees,
      percent: feesPct,
      color: '#06B6D4', // Cyan
      bgClass: 'bg-cyan-500',
      textColor: 'text-cyan-600 dark:text-cyan-400',
      borderClass: 'border-cyan-500/30',
      desc: 'Card processing & COD fees'
    },
    {
      id: 'salesGst',
      label: 'GST on Sales',
      amount: salesGst,
      percent: salesGstPct,
      color: '#94A3B8', // Slate
      bgClass: 'bg-slate-400',
      textColor: 'text-slate-600 dark:text-slate-300',
      borderClass: 'border-slate-400/30',
      desc: 'Output GST collected from customers and remitted to the government'
    },
    ...overheadSlices,
    {
      id: 'profit',
      label: 'Your Profit Left',
      amount: Math.max(0, profit),
      percent: Math.max(0, profitPct),
      color: '#10B981', // Emerald
      bgClass: 'bg-emerald-500',
      textColor: 'text-emerald-600 dark:text-emerald-400',
      borderClass: 'border-emerald-500/30',
      isProfit: true,
      desc: 'Net cash kept in your bank account'
    }
  ];

  const slices = rawSlices.map(slice => {
    if (slice.isProfit && incomplete) return { ...slice, amount: null, percent: null };
    return slice.amount == null || revenue == null ? { ...slice, percent: null } : slice;
  });
  const chartSlices = incomplete ? [] : slices.filter(s => s.amount > 0 && (!s.isProfit || profit > 0));

  // Cards rendered in the detailed breakdown grid
  const cardSlices = slices
    .filter(s => incomplete || s.amount > 0 || (s.isProfit && profit !== 0) || (s.isOverhead && !includeFixedExpenses && (s.rawAmount > 0 || rawOverheads > 0)))
    .map(s => {
      if (s.isProfit && isLoss) {
        return {
          ...s,
          label: 'Net Cash Deficit',
          amount: Math.abs(profit),
          percent: Math.abs(profitPct),
          color: '#F43F5E',
          bgClass: 'bg-rose-500',
          textColor: 'text-rose-600 dark:text-rose-400',
          borderClass: 'border-rose-500/30',
          desc: 'Expenses exceeded total sales revenue'
        };
      }
      if (s.isOverhead && !includeFixedExpenses && (s.rawAmount > 0 || rawOverheads > 0)) {
        return {
          ...s,
          amount: 0,
          percent: 0,
          excluded: true,
          desc: `${s.label} (${formatIndianCurrency(s.rawAmount || rawOverheads)}) excluded by toggle`
        };
      }
      return s;
    });

  // Current active slice for center display on hover
  const activeSlice = activeIndex !== null && chartSlices[activeIndex] ? chartSlices[activeIndex] : null;

  return (
    <div className="p-6 sm:p-7 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs space-y-6">
      {/* 1. Header with Controls & Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="text-base sm:text-lg font-display font-extrabold text-[var(--text-primary)] tracking-tight">
              Cost & Profit Breakdown
            </h3>
            <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
              isLoss 
                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' 
                : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
            }`}>
              {incomplete ? 'Not Available' : isLoss ? 'Over Budget (Loss)' : 'Profitable Flow'}
            </span>
            {!includeFixedExpenses && (
              <span className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                Fixed Expenses Excluded
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] font-medium mt-1">
            {isProjected ? 'Projected cost breakdown of expected sales across products, courier, and marketing.' : 'Actual cost breakdown of realized sales across products, courier, and marketing.'}
          </p>
        </div>

        {/* Right Header Area: Value / Percentage Switch & Net Summary */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
          {/* Segmented Mode Switcher */}
          <div className="p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] flex items-center shadow-inner">
            <button
              type="button"
              onClick={() => setDisplayMode('value')}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all duration-150 flex items-center gap-1.5 active:scale-[0.97] ${
                displayMode === 'value'
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <IndianRupee className="w-3.5 h-3.5 text-emerald-500" />
              <span>Value (₹)</span>
            </button>

            <button
              type="button"
              onClick={() => setDisplayMode('percentage')}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all duration-150 flex items-center gap-1.5 active:scale-[0.97] ${
                displayMode === 'percentage'
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Percent className="w-3.5 h-3.5 text-blue-500" />
              <span>Percentage (%)</span>
            </button>
          </div>

          {/* Net Cash Stat Badge */}
          <div className="text-right pl-2 border-l border-[var(--border)] hidden md:block shrink-0">
            <span className="text-[10px] font-mono text-[var(--text-muted)] block uppercase tracking-wider">
              {isLoss ? 'Net Deficit' : 'Net Profit Kept'}
            </span>
            <span className={`text-lg sm:text-xl font-mono font-black ${
              isLoss ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
            }`}>
              {incomplete ? 'Not Available' : `${isLoss ? '-' : '+'}${displayMode === 'value' ? formatIndianCurrency(Math.abs(profit)) : `${Math.abs(profitPct)}%`}`}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Visual Section: Donut Pie Chart + Detailed Breakdown Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left: Recharts Donut Pie Chart with Centered Metric */}
        <div className="lg:col-span-5 min-w-0 flex flex-col items-center justify-center relative">
          <div className="w-full min-w-0 h-[280px] sm:h-[300px] relative flex items-center justify-center">
            {chartSlices.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height="100%" minWidth={260} minHeight={260}>
                  <PieChart>
                    <Pie
                      data={chartSlices}
                      cx="50%"
                      cy="50%"
                      innerRadius={78}
                      outerRadius={108}
                      paddingAngle={3}
                      dataKey="amount"
                      activeIndex={activeIndex}
                      activeShape={renderActiveShape}
                      onMouseEnter={(_, index) => setActiveIndex(index)}
                      onMouseLeave={() => setActiveIndex(null)}
                      className="cursor-pointer outline-none"
                    >
                      {chartSlices.map((slice, index) => (
                        <Cell 
                          key={`slice-${index}`} 
                          fill={slice.color} 
                          stroke="transparent"
                          className="transition-opacity duration-200"
                          opacity={activeIndex === null || activeIndex === index ? 1 : 0.45}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const item = payload[0].payload;
                          return (
                            <div className="bg-[var(--surface)]/95 backdrop-blur-xl p-3.5 rounded-xl border border-[var(--border)] shadow-xl text-xs space-y-1.5 min-w-[190px] z-50">
                              <div className="flex items-center gap-2 border-b border-[var(--border)] pb-1.5">
                                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                                <span className="font-bold text-[var(--text-primary)]">{item.label}</span>
                              </div>
                              <div className="flex items-baseline justify-between gap-3 pt-1">
                                <span className="text-[11px] font-mono text-[var(--text-muted)]">Actual Cost:</span>
                                <span className="font-mono font-black text-sm text-[var(--text-primary)]">
                                  {formatIndianCurrency(item.amount)}
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="text-[11px] font-mono text-[var(--text-muted)]">Share of Sales:</span>
                                <span className="font-mono font-bold text-xs text-[var(--text-secondary)]">
                                  {item.percent}%
                                </span>
                              </div>
                              <p className="text-[10px] text-[var(--text-muted)] pt-1 border-t border-[var(--border)]">
                                {item.desc}
                              </p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                {/* Donut Center Readout (Dynamic on Hover) */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
                  {activeSlice ? (
                    <div className="animate-in fade-in zoom-in-95 duration-150 space-y-0.5">
                      <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--text-muted)] block truncate max-w-[130px]">
                        {activeSlice.label}
                      </span>
                      <span className="text-lg sm:text-xl font-mono font-black text-[var(--text-primary)] block">
                        {displayMode === 'value' ? formatIndianCurrency(activeSlice.amount) : `${activeSlice.percent}%`}
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-secondary)] block">
                        {displayMode === 'value' ? `${activeSlice.percent}% of sales` : formatIndianCurrency(activeSlice.amount)}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
                        {isLoss ? 'TOTAL EXPENSES' : 'DELIVERED SALES'}
                      </span>
                      <span className="text-lg sm:text-xl font-mono font-black text-[var(--text-primary)] block">
                        {displayMode === 'value' 
                          ? formatIndianCurrency(isLoss ? totalExpenses : revenue) 
                          : '100%'}
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-secondary)] block">
                        {isLoss 
                          ? `Deficit: -${formatIndianCurrency(Math.abs(profit))}` 
                          : `Profit: +${formatIndianCurrency(profit)}`}
                      </span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="text-center p-4">
                <span className="text-xs font-mono text-[var(--text-muted)]">Not Available</span>
              </div>
            )}
          </div>

          <span className="text-[11px] font-mono text-[var(--text-muted)] text-center mt-1">
            Hover over any slice or card to inspect details
          </span>
        </div>

        {/* Right: Actual Cost Category Cards */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {cardSlices.map((slice) => {
            const chartIdx = chartSlices.findIndex(s => s.id === slice.id);
            const isHovered = activeIndex !== null && chartIdx !== -1 && activeIndex === chartIdx;
            const estimate = slice.id === 'shipping' ? shippingEstimate : null;

            return (
              <div
                key={slice.id}
                onMouseEnter={() => {
                  if (chartIdx !== -1) setActiveIndex(chartIdx);
                }}
                onMouseLeave={() => setActiveIndex(null)}
                className={`p-3.5 rounded-xl border transition-all duration-200 cursor-pointer ${
                  slice.isProfit
                    ? isLoss
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300 ring-1 ring-rose-500/20'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/20'
                    : 'bg-[var(--surface-subtle)] border-[var(--border)] hover:border-[var(--border-strong)]'
                } ${isHovered ? 'ring-2 ring-[var(--brand-primary)] scale-[1.01] shadow-sm' : ''}`}
              >
                {/* Header Row: Dot & Title */}
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span 
                      className="w-2.5 h-2.5 rounded-full shrink-0 transition-transform duration-200" 
                      style={{ backgroundColor: slice.color, transform: isHovered ? 'scale(1.3)' : 'scale(1)' }} 
                    />
                    <span className="text-xs font-bold truncate text-[var(--text-primary)]">
                      {slice.label}
                    </span>
                    <CalculationPopover calc={calculations?.[sliceCalcKey(slice)]} />
                  </div>

                  {/* Secondary Tag (the alternate mode) */}
                  {!estimate && (slice.amount != null || slice.excluded) && (
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] shrink-0">
                      {slice.excluded ? 'Excluded' : displayMode === 'value' ? (slice.percent == null ? 'Not Available' : `${slice.percent}%`) : formatIndianCurrency(slice.amount, { fallback: 'Not Available' })}
                    </span>
                  )}
                </div>

                {estimate ? (
                  <div className="space-y-1" aria-live="polite">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <span className={`text-base font-mono font-black ${slice.textColor}`}>
                        {estimate.loading ? 'Checking rates…' : formatIndianCurrency(estimate.subtotal, { fallback: 'Not Available' })}
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">{estimate.label}</span>
                    </div>
                    {estimate.eligible != null && (
                      <div className="text-xs text-[var(--text-secondary)]">{estimate.priced} of {estimate.eligible} eligible parcels priced</div>
                    )}
                  </div>
                ) : <>
                {/* Primary Metric Row */}
                <div className="flex items-baseline justify-between gap-2 mt-1">
                  <span className={`text-base font-mono font-black ${slice.excluded ? 'text-[var(--text-muted)]' : slice.textColor}`}>
                    {slice.amount == null || (displayMode !== 'value' && slice.percent == null) ? 'Not Available' : slice.excluded
                      ? '₹0'
                      : (displayMode === 'value' 
                        ? (slice.isProfit && isLoss ? `-${formatIndianCurrency(slice.amount)}` : formatIndianCurrency(slice.amount))
                        : `${slice.isProfit && isLoss ? '-' : ''}${slice.percent}%`)}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">
                    {slice.excluded
                      ? 'toggle OFF'
                      : (slice.isProfit 
                        ? (isLoss ? 'loss burn' : 'net profit') 
                        : (isProjected ? 'projected cost' : 'actual cost'))}
                  </span>
                </div>

                {/* Progress bar showing share of revenue */}
                <div className="w-full h-1.5 bg-[var(--surface)] rounded-full overflow-hidden mt-2 border border-[var(--border)]">
                  <div 
                    className="h-full rounded-full transition-all duration-300"
                    style={{ 
                      width: `${slice.excluded || slice.percent == null ? 0 : Math.min(100, Math.max(3, slice.percent))}%`,
                      backgroundColor: slice.color
                    }}
                  />
                </div>

                {/* Plain-English Category Description */}
                <p className={`text-[10px] text-[var(--text-muted)] mt-1.5 ${slice.isOverhead ? 'break-words' : 'line-clamp-1'}`} title={slice.desc}>
                  {slice.desc}
                </p>
                </>}
                {slice.id === 'shipping' && recordedShipping.length > 0 && (
                  <dl className="mt-2 space-y-1.5 border-t border-[var(--border)] pt-2 text-xs">
                    {recordedShipping.map(entry => (
                      <div key={entry.label}>
                        <div className="flex flex-wrap justify-between gap-x-2 text-[var(--text-secondary)]">
                          <dt>{entry.label}</dt>
                          <dd className="font-mono">{formatIndianCurrency(entry.amount)}</dd>
                        </div>
                        {entry.debit != null && (
                          <dd className="text-[11px] text-[var(--text-muted)]">
                            Deducted {formatIndianCurrency(entry.debit)} · Added {formatIndianCurrency(entry.credit)}
                          </dd>
                        )}
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Plain-English CFO Insight Box */}
      <div className={`p-4 rounded-xl border flex items-start gap-3 ${
        isLoss 
          ? 'bg-rose-500/5 border-rose-500/20 text-rose-900 dark:text-rose-200' 
          : 'bg-emerald-500/5 border-emerald-500/20 text-emerald-900 dark:text-emerald-200'
      }`}>
        <Sparkles className={`w-4 h-4 shrink-0 mt-0.5 ${isLoss ? 'text-rose-500' : 'text-emerald-500'}`} />
        <div className="text-xs leading-relaxed space-y-1">
          <p className="font-bold">
            {incomplete ? 'Profit insight' : isLoss ? '💡 Plain-English CFO Diagnosis' : '🎉 Healthy Profit Flow'}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {incomplete ? 'Not Available' : isLoss ? (
              <>
                Out of <strong>{formatIndianCurrency(revenue)}</strong> in sales revenue, total costs reached <strong>{formatIndianCurrency(totalExpenses)}</strong>, resulting in a net cash deficit of <strong>-{formatIndianCurrency(Math.abs(profit))} ({Math.abs(profitPct)}%)</strong>. The largest expense was <strong>Meta Ads at {formatIndianCurrency(adSpend)} ({adPct}% of sales)</strong>. Consider dialing back ad spend on low-margin SKUs or lifting average order values.
              </>
            ) : (
              <>
                Your business is generating healthy cash flow! You kept <strong>{formatIndianCurrency(profit)} ({profitPct}%)</strong> out of <strong>{formatIndianCurrency(revenue)}</strong> collected after paying for all products ({formatIndianCurrency(cogs)}), courier logistics ({formatIndianCurrency(shipping)}), and advertising ({formatIndianCurrency(adSpend)}).
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

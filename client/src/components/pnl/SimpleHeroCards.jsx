import React from 'react';
import { TrendingUp, CreditCard, CheckCircle2, ArrowUpRight, ArrowDownRight, Package, Truck, Building2 } from 'lucide-react';
import { formatIndianCurrency, formatPercentage } from '../ui/FinancialValue';
import CalculationPopover from './CalculationPopover';

const OVERHEAD_ITEM_SHADES = ['bg-slate-500', 'bg-stone-500', 'bg-zinc-400', 'bg-neutral-500', 'bg-gray-400'];
const MARKETING_ITEM_SHADES = ['bg-fuchsia-500', 'bg-pink-500', 'bg-rose-400'];

/**
 * SimpleHeroCards - The 3 Golden Numbers of Your Business
 * 
 * Crystal clear to any 15-year-old or CEO:
 * 1. Money In (Sales)
 * 2. Money Out (All Costs)
 * 3. Money Left (Your Profit)
 */
export default function SimpleHeroCards({
  deliveredRevenue = 0,
  netSales = null,
  netBaseRevenue = 0,
  placedGmv = 0,
  inTransitGmv = 0,
  inTransitOrders = 0,
  ordersCount = 0,
  deliveryRate = 0,
  observedFulfillment = null,
  historicalDeliveryWindow = null,
  totalCosts = 0,
  salesUnavailable = false,
  deliveredRevenueUnavailable = salesUnavailable,
  goodsCostUnavailable = salesUnavailable,
  shippingUnavailable = false,
  shippingEstimate = null,
  verifiedCourierCharges = null,
  adsUnavailable = false,
  netProfit = 0,
  margin = 0,
  cogs = 0,
  packaging = 0,
  shipping = 0,
  adSpend = 0,
  fees = 0,
  salesGst = 0,
  marketingCosts = 0,
  marketingBreakdown = [],
  overheads = 0,
  rawOverheads = 0,
  overheadsByCategory = {},
  overheadsBreakdown = [],
  includeFixedExpenses = true,
  isProjected = true,
  isLoading = false,
  calculations = null
}) {
  const profitUnavailable = netProfit == null;
  const isProfitable = netProfit >= 0;
  const money = value => formatIndianCurrency(value, { fallback: 'Not Available' });
  const currentSales = isProjected ? deliveredRevenue : placedGmv;
  const effectiveRealizationPct = deliveredRevenueUnavailable ? null : isProjected && placedGmv > 0 && deliveredRevenue != null
    ? Number(((deliveredRevenue / placedGmv) * 100).toFixed(1))
    : deliveryRate;
  const costRatio = totalCosts == null || !(netSales > 0) ? null : Number(((totalCosts / netSales) * 100).toFixed(1));
  const goodsCost = cogs + packaging;
  const showVerifiedCourierCharges = !isProjected && shippingUnavailable && Number.isFinite(verifiedCourierCharges);
  const courierExpense = showVerifiedCourierCharges
    ? ['Courier charges (verified invoices)', verifiedCourierCharges]
    : ['Courier charges', shippingUnavailable ? null : shipping];
  const safeTotalCosts = totalCosts > 0 ? totalCosts : 1;
  const goodsShare = Math.max(0, Number(((goodsCost / safeTotalCosts) * 100).toFixed(1)));
  const shippingShare = Math.max(0, Number(((shipping / safeTotalCosts) * 100).toFixed(1)));
  const adShare = Math.max(0, Number(((adSpend / safeTotalCosts) * 100).toFixed(1)));
  const feesShare = Math.max(0, Number(((fees / safeTotalCosts) * 100).toFixed(1)));
  const salesGstShare = Math.max(0, Number((((salesGst ?? 0) / safeTotalCosts) * 100).toFixed(1)));
  const overheadsShare = Math.max(0, Number(((overheads / safeTotalCosts) * 100).toFixed(1)));

  const activeCatKeys = Object.keys(overheadsByCategory || {}).filter(k => (overheadsByCategory[k] || 0) > 0);
  const singleCatName = activeCatKeys.length === 1 
    ? (activeCatKeys[0] === 'SOFTWARE' ? 'Software' : (activeCatKeys[0] === 'RENT' ? 'Rent' : (activeCatKeys[0] === 'SALARIES' ? 'Salaries' : 'Overheads')))
    : 'Overheads';
  const overheadItems = includeFixedExpenses && overheadsBreakdown?.length
    ? overheadsBreakdown.map((item, index) => {
        const amount = item.profitCost ?? item.proratedBase;
        return {
          key: item.id ?? `${item.name}-${index}`,
          label: item.name || 'Operating cost',
          amount,
          share: Math.max(0, Number(((amount / safeTotalCosts) * 100).toFixed(1))),
          shade: OVERHEAD_ITEM_SHADES[index % OVERHEAD_ITEM_SHADES.length]
        };
      })
    : null;
  const marketingItems = (marketingBreakdown || []).filter(item => item.amount > 0).map((item, index) => ({
    key: item.id ?? `${item.name}-${index}`,
    label: item.name || 'Marketing cost',
    amount: item.amount,
    share: Math.max(0, Number(((item.amount / safeTotalCosts) * 100).toFixed(1))),
    shade: MARKETING_ITEM_SHADES[index % MARKETING_ITEM_SHADES.length]
  }));
  const itemizedCosts = [...marketingItems, ...(overheadItems ?? [])];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5 xl:gap-6">
      {/* 1. Money In (Sales) */}
      <div className="card-tactile min-w-0 p-5 sm:p-6 xl:p-7 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs flex flex-col justify-between space-y-5 hover:border-blue-500/40 transition-all">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <span className="text-xs font-mono font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
              {isProjected ? '1. Projected Sales (Delivered)' : '1. Total Sales (Shopify)'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 whitespace-nowrap">
                {isProjected
                  ? (effectiveRealizationPct ? `${effectiveRealizationPct}% Realization` : 'Projected')
                  : (placedGmv > 0 ? `${money(netBaseRevenue)} after GST` : 'Shopify Orders')}
              </span>
              <CalculationPopover calc={calculations?.sales} />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-2xl sm:text-3xl xl:text-4xl font-mono font-black text-[var(--text-primary)] tracking-tight tabular-nums break-words">
              {money((isProjected ? deliveredRevenueUnavailable : salesUnavailable) ? null : currentSales)}
            </div>
            {isProjected ? (
              <div className="text-[11px] font-mono text-[var(--text-muted)] flex items-center gap-1">
                <span>Expected Realization:</span>
                <span className="font-bold text-[var(--text-secondary)]">{salesUnavailable || effectiveRealizationPct == null ? 'Not Available' : `${effectiveRealizationPct}% of Placed GMV`}</span>
              </div>
            ) : (
              (netBaseRevenue == null || netBaseRevenue > 0) && (
                <div className="text-[11px] font-mono text-[var(--text-muted)] flex items-center gap-1">
                  <span>Net sales after returns and GST:</span>
                  <span className="font-bold text-[var(--text-secondary)]">{money(netBaseRevenue)}</span>
                </div>
              )
            )}
            <p className="text-xs text-[var(--text-muted)] font-medium leading-relaxed">
              {isProjected
                ? historicalDeliveryWindow?.completedOrders > 0
                  ? `Estimated using ${historicalDeliveryWindow.completedOrders.toLocaleString('en-IN')} delivered and RTO orders over 90 days, including returns in progress.`
                  : 'Estimated future cash realized upon complete delivery at canonical rate.'
                : 'Total sales recorded by Shopify for all orders received in this timeframe.'}
            </p>
            {observedFulfillment && (
              <p className="text-xs text-[var(--text-secondary)]">
                <span className="font-semibold">Fulfillment Truth</span> · {observedFulfillment.shipments.toLocaleString('en-IN')} parcels · {observedFulfillment.deliveredOrders.toLocaleString('en-IN')} delivered orders
              </p>
            )}

            {/* In-Transit Pipeline / WIP Badge for Live Actuals */}
            {!isProjected && inTransitGmv > 0 && (
              <div className="flex items-center justify-between text-[11px] font-mono p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 mt-2">
                <span className="flex items-center gap-1.5 font-bold">
                  <Truck className="w-3.5 h-3.5 animate-pulse" />
                  <span>In-Transit Pipeline (WIP):</span>
                </span>
                <span className="font-extrabold">{formatIndianCurrency(inTransitGmv)} ({inTransitOrders} orders)</span>
              </div>
            )}
          </div>

          {/* Micro Realization Bar */}
          <div className="space-y-1.5 pt-1">
            <div className="h-2 w-full bg-[var(--surface-subtle)] rounded-full overflow-hidden border border-[var(--border)] flex">
              {isProjected ? (
                <div 
                  className="bg-blue-500 h-full rounded-full transition-all duration-500" 
                  style={{ width: `${!salesUnavailable && effectiveRealizationPct != null ? Math.min(100, Math.max(0, effectiveRealizationPct)) : 0}%` }}
                />
              ) : (
                <>
                  <div 
                    className="bg-emerald-500 h-full transition-all duration-500" 
                    style={{ width: `${placedGmv > 0 ? Math.min(100, (deliveredRevenue / placedGmv) * 100) : 0}%` }}
                    title={`Delivered Cash (${placedGmv > 0 ? ((deliveredRevenue / placedGmv) * 100).toFixed(0) : 0}%)`}
                  />
                  <div 
                    className="bg-amber-500 h-full transition-all duration-500" 
                    style={{ width: `${placedGmv > 0 ? Math.min(100, (inTransitGmv / placedGmv) * 100) : 0}%` }}
                    title={`In Transit WIP (${placedGmv > 0 ? ((inTransitGmv / placedGmv) * 100).toFixed(0) : 0}%)`}
                  />
                  <div 
                    className="bg-rose-500/50 h-full transition-all duration-500" 
                    style={{ width: `${placedGmv > 0 ? Math.max(0, 100 - ((deliveredRevenue + inTransitGmv) / placedGmv) * 100) : 0}%` }}
                    title="RTO / Other"
                  />
                </>
              )}
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
              {isProjected ? (
                <>
                  <span>Realization: {salesUnavailable || effectiveRealizationPct == null ? 'Not Available' : `${effectiveRealizationPct}%`}</span>
                  <span>Placed: {money(salesUnavailable ? null : placedGmv)}</span>
                </>
              ) : (
                <>
                  <span className="text-emerald-500 font-bold">Delivered: {placedGmv > 0 ? ((deliveredRevenue / placedGmv) * 100).toFixed(0) : 0}%</span>
                  {inTransitGmv > 0 && <span className="text-amber-500 font-bold">In-Transit: {placedGmv > 0 ? ((inTransitGmv / placedGmv) * 100).toFixed(0) : 0}%</span>}
                  <span>Total Placed: {money(salesUnavailable ? null : placedGmv)}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between text-xs font-mono text-[var(--text-secondary)]">
          <span>{isProjected ? 'Gross Orders Placed:' : 'Confirmed Delivered Cash:'}</span>
          <span className="font-extrabold text-[var(--text-primary)]">
            {money(salesUnavailable ? null : isProjected ? placedGmv : deliveredRevenue)}
          </span>
        </div>
      </div>

      {/* 2. Money Out (All Expenses) */}
      <div className="card-tactile p-6 sm:p-7 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs flex flex-col justify-between space-y-5 hover:border-amber-500/40 transition-all">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
              {includeFixedExpenses ? '2. Money Spent (All Expenses)' : '2. Money Spent (Direct / Variable)'}
            </span>
            <div className="flex items-center gap-1.5">
              {!includeFixedExpenses && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  Excl. Fixed
                </span>
              )}
              <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                costRatio > 100 
                  ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' 
                  : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
              }`}>
                {costRatio == null ? 'Not Available' : `${costRatio}% of Sales`}
              </span>
              <CalculationPopover calc={calculations?.totalCosts} />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className={`text-2xl sm:text-3xl xl:text-4xl font-mono font-black tracking-tight tabular-nums break-words ${
              costRatio > 100 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
            }`}>
              {money(totalCosts)}
            </div>
            <p className="text-xs text-[var(--text-muted)] font-medium leading-relaxed">
              {includeFixedExpenses
                ? 'Total cash spent on making goods, boxes, courier shipping, performance ads, and GST remitted on sales.'
                : 'Direct variable expenses: product manufacturing, packaging, shipping, payment fees, ads, and GST on sales.'}
            </p>
          </div>

          {/* Micro Expense Composition Bar */}
          {totalCosts == null ? (
            <dl className="space-y-1.5 pt-1 text-xs text-[var(--text-secondary)]">
              {[
                ['Goods and packaging', goodsCostUnavailable ? null : goodsCost, 'goods'],
                shippingEstimate?.subtotal != null
                  ? ['Courier estimate', shippingEstimate.subtotal, null]
                  : [...courierExpense, 'shipping'],
                ['Advertising', adsUnavailable ? null : adSpend, 'ads'],
                ...(marketingCosts == null
                  ? [['Marketing costs', null, 'marketing']]
                  : marketingItems.map((item, index) => [item.label, item.amount, index === 0 ? 'marketing' : null, item.key])),
                ['Payment fees', salesUnavailable ? null : fees, 'fees'],
                ['GST on sales', salesGst, 'salesGst'],
                ...(!includeFixedExpenses ? [] : overheadItems
                  ? overheadItems.map((item, index) => [item.label, item.amount, index === 0 ? 'overheads' : null, item.key])
                  : [['Overheads', overheads, 'overheads']])
              ].map(([label, value, calcKey, rowKey]) => (
                <div key={rowKey ?? label} className="flex justify-between items-center gap-2">
                  <dt className="flex items-center gap-1">{label}{calcKey && <CalculationPopover calc={calculations?.[calcKey]} />}</dt>
                  <dd className="font-mono">{money(value)}</dd>
                </div>
              ))}
            </dl>
          ) : <div className="space-y-1.5 pt-1">
            <div className="h-2 w-full bg-[var(--surface-subtle)] rounded-full overflow-hidden border border-[var(--border)] flex">
              <div className="bg-indigo-500 h-full transition-all" style={{ width: `${goodsShare}%` }} title={`Goods & Packaging (${goodsShare}%)`} />
              <div className="bg-cyan-500 h-full transition-all" style={{ width: `${shippingShare}%` }} title={`Courier Shipping (${shippingShare}%)`} />
              <div className="bg-purple-500 h-full transition-all" style={{ width: `${adShare}%` }} title={`Meta Ads (${adShare}%)`} />
              {marketingItems.map(item => item.share > 0 && (
                <div key={item.key} className={`${item.shade} h-full transition-all`} style={{ width: `${item.share}%` }} title={`${item.label} (${item.share}%)`} />
              ))}
              <div className="bg-amber-500 h-full transition-all" style={{ width: `${feesShare}%` }} title={`Gateways & Fees (${feesShare}%)`} />
              <div className="bg-slate-400 h-full transition-all" style={{ width: `${salesGstShare}%` }} title={`GST on Sales (${salesGstShare}%)`} />
              {overheadItems ? overheadItems.map(item => item.share > 0 && (
                <div key={item.key} className={`${item.shade} h-full transition-all`} style={{ width: `${item.share}%` }} title={`${item.label} (${item.share}%)`} />
              )) : overheadsShare > 0 && (
                <div className="bg-slate-500 h-full transition-all" style={{ width: `${overheadsShare}%` }} title={`${singleCatName} (${overheadsShare}%)`} />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] font-mono text-[var(--text-muted)]">
              <span className="whitespace-nowrap">Ads: {adShare}%</span>
              <span className="whitespace-nowrap">Goods: {goodsShare}%</span>
              {!overheadItems && overheadsShare > 0 && <span className="whitespace-nowrap">{singleCatName}: {overheadsShare}%</span>}
            </div>
            {itemizedCosts.length > 0 && (
              <dl className="space-y-1 pt-1.5 text-xs text-[var(--text-secondary)]">
                {itemizedCosts.map(item => (
                  <div key={item.key} className="flex justify-between items-center gap-2">
                    <dt className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${item.shade}`} />
                      <span className="break-words">{item.label}</span>
                      {item.key === (marketingItems[0]?.key) && <CalculationPopover calc={calculations?.marketing} />}
                      {item.key === (overheadItems?.[0]?.key) && <CalculationPopover calc={calculations?.overheads} />}
                    </dt>
                    <dd className="font-mono whitespace-nowrap">{money(item.amount)} <span className="text-[var(--text-muted)]">· {item.share}%</span></dd>
                  </div>
                ))}
              </dl>
            )}
          </div>}
        </div>

        <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between text-xs font-mono text-[var(--text-secondary)]">
          <span>Cost Per ₹100 Sales:</span>
          <span className={`font-extrabold ${costRatio > 100 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
            {costRatio == null ? 'Not Available' : `₹${costRatio} spent`}
          </span>
        </div>
      </div>

      {/* 3. Money Left (Your Profit / Loss) */}
      <div className={`card-tactile p-6 sm:p-7 rounded-2xl border shadow-xs flex flex-col justify-between space-y-5 transition-all ${
        profitUnavailable ? 'bg-[var(--surface)] border-[var(--border)]' : isProfitable
          ? 'bg-emerald-500/5 border-emerald-500/30 hover:border-emerald-500/60 ring-1 ring-emerald-500/20' 
          : 'bg-rose-500/5 border-rose-500/30 hover:border-rose-500/60 ring-1 ring-rose-500/20'
      }`}>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
              {includeFixedExpenses ? '3. Money Kept (Your Profit)' : '3. Money Kept (CM3 Profit)'}
            </span>
            <div className="flex items-center gap-1.5">
              <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                isProfitable 
                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' 
                  : 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/30'
              }`}>
                {margin != null ? `${margin}% ${includeFixedExpenses ? 'Margin' : 'CM3 Margin'}` : 'Net Bottom Line'}
              </span>
              <CalculationPopover calc={calculations?.profit} />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className={`text-2xl sm:text-3xl xl:text-4xl font-mono font-black tracking-tight tabular-nums flex items-baseline gap-2 flex-wrap ${
              isProfitable ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}>
              <span>{profitUnavailable ? 'Not Available' : `${isProfitable ? '+' : ''}${money(netProfit)}`}</span>
              {!profitUnavailable && (isProfitable ? (
                <ArrowUpRight className="w-5 h-5 text-emerald-500 shrink-0 self-center" />
              ) : (
                <ArrowDownRight className="w-5 h-5 text-rose-500 shrink-0 self-center" />
              ))}
            </div>
            <p className="text-xs text-[var(--text-muted)] font-medium leading-relaxed">
              {profitUnavailable ? 'Profit requires the complete sales and cost figures.' : isProfitable
                ? (includeFixedExpenses 
                    ? 'What actually stays in your bank account as true operating profit after all bills!'
                    : 'Direct operating profit (Contribution Margin 3) generated by your store before shop overheads.') 
                : margin == null ? 'Total expenses exceeded sales.' : `Total expenses exceeded sales. You are losing ₹${Math.abs(margin)} on every ₹100 of sales.`}
            </p>

            {/* Subtle fixed overheads excluded strip */}
            {!includeFixedExpenses && rawOverheads > 0 && (
              <div className="flex items-center justify-between text-[11px] font-mono p-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text-muted)] mt-2">
                <span className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-amber-500" />
                  <span>Fixed Overheads Excluded:</span>
                </span>
                <span className="font-extrabold text-[var(--text-secondary)]">+{formatIndianCurrency(rawOverheads)}</span>
              </div>
            )}
          </div>

          {/* Diagnosis Pill */}
          <div className={`p-2.5 rounded-xl border text-[11px] font-mono ${
            isProfitable 
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20' 
              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20'
          }`}>
            <span className="font-bold">
              {profitUnavailable ? 'Not Available' : isProfitable
                ? '✓ Store is Net Cash Positive' 
                : (adSpend > (deliveredRevenue - goodsCost - shipping - fees) ? '⚠️ Primary Driver: Meta Ad Burn' : '⚠️ Primary Driver: High Shipping or COGS')}
            </span>
          </div>

          {!isProjected && inTransitGmv > 0 && (
            <div className="text-[10px] font-mono text-amber-600 dark:text-amber-400 leading-tight">
              ⏳ <span className="font-bold">{inTransitOrders} orders ({formatIndianCurrency(inTransitGmv)})</span> are currently floating in transit. Profit will settle as courier deliveries complete.
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between text-xs font-mono">
          <span className="text-[var(--text-secondary)]">Operating Health:</span>
          <span className={`font-extrabold ${isProfitable ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {profitUnavailable ? 'Not Available' : isProfitable ? 'Healthy & Profitable' : 'Deficit / Needs Ad Tuning'}
          </span>
        </div>
      </div>
    </div>
  );
}

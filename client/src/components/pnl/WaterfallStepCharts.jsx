import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ComposedChart
} from 'recharts';
import { formatIndianCurrency, formatPercentage } from '../ui/FinancialValue';

// Common Apple-inspired frosted tooltip style
const CustomTooltip = ({ active, payload, label, prefix = '₹', suffix = '', formatter }) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-[var(--surface)]/95 backdrop-blur-xl p-3 rounded-xl border border-[var(--border)] shadow-xl text-xs space-y-1.5 min-w-[160px]">
        {label && <div className="font-bold text-[var(--text-primary)] border-b border-[var(--border)] pb-1 mb-1">{label}</div>}
        {payload.map((entry, index) => {
          const val = entry.value;
          const displayVal = formatter 
            ? formatter(val) 
            : (typeof val === 'number' ? (prefix === '₹' ? formatIndianCurrency(val) : `${prefix}${val}${suffix}`) : val);
          return (
            <div key={`item-${index}`} className="flex items-center justify-between gap-3 text-[11px] font-mono">
              <span className="flex items-center gap-1.5" style={{ color: entry.color || entry.fill || 'var(--text-secondary)' }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color || entry.fill || 'var(--text-secondary)' }} />
                <span>{entry.name}:</span>
              </span>
              <span className="font-bold text-[var(--text-primary)]">{displayVal}</span>
            </div>
          );
        })}
      </div>
    );
  }
  return null;
};

/**
 * STEP 1: Revenue Realization & Delivery Conversion Chart
 */
export function Step1RevenueChart({ isProjected, data = {} }) {
  const placed = isProjected ? (data.grossPlacedGmv || 0) : (data.grossSales || 0);
  const delivered = isProjected ? (data.deliveredBaseRevenue || 0) : (data.netSales || 0);
  const inTransit = isProjected ? 0 : (data.inTransitGmv || 0);
  const rtoLeakage = isProjected ? Math.max(0, placed - delivered) : (data.rtoReturns || Math.max(0, placed - delivered - inTransit));
  const deliveryPct = placed > 0 ? ((delivered / placed) * 100).toFixed(1) : 0;
  const inTransitPct = placed > 0 ? ((inTransit / placed) * 100).toFixed(1) : 0;
  const rtoPct = placed > 0 ? ((rtoLeakage / placed) * 100).toFixed(1) : 0;

  const chartData = isProjected ? [
    { name: 'Total Placed Orders', value: placed, pct: '100%', fill: '#3B82F6', desc: 'Gross order value placed by customers' },
    { name: 'Expected Delivered', value: delivered, pct: `${deliveryPct}%`, fill: '#10B981', desc: 'Expected delivered & collected' },
    { name: 'Lost to RTO & Non-Delivery', value: rtoLeakage, pct: `${rtoPct}%`, fill: '#F43F5E', desc: 'Expected lost to returns' }
  ] : [
    { name: 'Total Placed Orders', value: placed, pct: '100%', fill: '#3B82F6', desc: 'Gross order value placed by customers' },
    { name: 'Delivered (Live Actuals)', value: delivered, pct: `${deliveryPct}%`, fill: '#10B981', desc: 'Successfully delivered & collected' },
    ...(inTransit > 0 ? [{ name: 'In-Transit Pipeline (WIP)', value: inTransit, pct: `${inTransitPct}%`, fill: '#F59E0B', desc: 'Parcels on the road awaiting delivery' }] : []),
    { name: 'Lost to Terminal RTO', value: rtoLeakage, pct: `${rtoPct}%`, fill: '#F43F5E', desc: 'Parcels returned to warehouse' }
  ];

  return (
    <div className="p-5 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span className="text-xs font-bold text-[var(--text-primary)] tracking-tight block">
            {isProjected ? 'Order Value Realization (Placed vs. Delivered)' : 'Live Actuals Realization (Settled Cash vs. Pipeline)'}
          </span>
          <p className="text-[11px] text-[var(--text-muted)] font-medium mt-0.5">
            {isProjected
              ? <>Out of every ₹100 ordered, <strong className="text-emerald-500 font-bold">₹{deliveryPct}</strong> is expected to be delivered and <strong className="text-rose-500 font-bold">₹{rtoPct}</strong> lost to returns.</>
              : <>Out of every ₹100 ordered, <strong className="text-emerald-500 font-bold">₹{deliveryPct}</strong> has delivered, <strong className="text-amber-500 font-bold">₹{inTransitPct}</strong> is in transit, and <strong className="text-rose-500 font-bold">₹{rtoPct}</strong> returned.</>}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-mono font-extrabold px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            {deliveryPct}% Delivered
          </span>
        </div>
      </div>

      <div className="h-[210px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} layout="vertical" margin={{ top: 5, right: 40, left: 10, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" opacity={0.5} />
            <XAxis 
              type="number" 
              tick={{ fontSize: 10, fill: 'var(--text-muted)' }} 
              axisLine={false} 
              tickLine={false} 
              tickFormatter={(v) => `₹${v >= 100000 ? `${(v/100000).toFixed(1)}L` : (v >= 1000 ? `${(v/1000).toFixed(0)}k` : v)}`} 
            />
            <YAxis 
              type="category" 
              dataKey="name" 
              width={160} 
              tick={{ fontSize: 11, fill: 'var(--text-primary)', fontWeight: 600 }} 
              axisLine={false} 
              tickLine={false} 
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar dataKey="value" radius={[0, 8, 8, 0]} barSize={26}>
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/**
 * STEP 2: COGS & Packaging Cost Allocation Chart
 */
export function Step2CostChart({ isProjected, data = {} }) {
  const cogs = data.cogs || 0;
  const packaging = data.packaging || 0;
  const total = cogs + packaging;

  const pieData = [
    { name: 'Delivered Landed COGS', value: cogs, fill: '#6366F1' },
    { name: 'Packaging Materials', value: Math.max(0, packaging), fill: '#EC4899' }
  ].filter(d => d.value > 0);

  return (
    <div className="p-5 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
      <div className="space-y-3">
        <div>
          <span className="text-xs font-bold text-[var(--text-primary)] tracking-tight block">
            Product Manufacturing & Packaging Breakdown
          </span>
          <p className="text-[11px] text-[var(--text-muted)] font-medium mt-1 leading-relaxed">
            {isProjected 
              ? 'Landed COGS is only consumed on items actually delivered (RTO goods return to your shelf). Packaging boxes & materials are 100% consumed on all shipped orders.'
              : 'Recognized landed sourcing costs and packaging supplies consumed during the period.'}
          </p>
        </div>

        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between text-xs font-mono p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
            <span className="flex items-center gap-2 text-[#6366F1] font-semibold">
              <span className="w-2.5 h-2.5 rounded-full bg-[#6366F1]" />
              Sourcing & Manufacturing:
            </span>
            <span className="font-extrabold text-[var(--text-primary)]">{formatIndianCurrency(cogs)}</span>
          </div>

          <div className="flex items-center justify-between text-xs font-mono p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
            <span className="flex items-center gap-2 text-[#EC4899] font-semibold">
              <span className="w-2.5 h-2.5 rounded-full bg-[#EC4899]" />
              Boxes, Flyers & Tape:
            </span>
            <span className="font-extrabold text-[var(--text-primary)]">{packaging > 0 ? formatIndianCurrency(packaging) : '₹0.00 (Included)'}</span>
          </div>

          <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between text-xs font-mono font-extrabold">
            <span className="text-[var(--text-secondary)]">Total Product Cost:</span>
            <span className="text-[var(--text-primary)] text-sm">{formatIndianCurrency(total)}</span>
          </div>
        </div>
      </div>

      <div className="h-[190px] w-full flex items-center justify-center">
        {total > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                cx="50%"
                cy="50%"
                innerRadius={50}
                outerRadius={75}
                paddingAngle={4}
                dataKey="value"
              >
                {pieData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.fill} stroke="transparent" />
                ))}
              </Pie>
              <Tooltip content={<CustomTooltip />} />
            </PieChart>
          </ResponsiveContainer>
        ) : (
          <div className="text-center p-4">
            <span className="text-xs font-mono text-[var(--text-muted)]">No product costs recorded</span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * STEP 3: Gross Margin (CM1) Retention Analysis Chart
 */
export function Step3GrossMarginChart({ isProjected, data = {} }) {
  const baseRevenue = data.baseRevenue || 1;
  const cogs = data.cogs || 0;
  const packaging = data.packaging || 0;
  const cm1 = data.cm1 || 0;

  const cogsPct = Number(((cogs / baseRevenue) * 100).toFixed(1));
  const pkgPct = Number(((packaging / baseRevenue) * 100).toFixed(1));
  const cm1Pct = Number(((cm1 / baseRevenue) * 100).toFixed(1));

  const chartData = [
    { name: 'Delivered Sales', value: 100, fill: '#3B82F6' },
    { name: 'Product COGS', value: cogsPct, fill: '#6366F1' },
    { name: 'Packaging Box', value: pkgPct, fill: '#EC4899' },
    { name: 'Gross Profit Kept', value: cm1Pct, fill: cm1 >= 0 ? '#10B981' : '#EF4444' }
  ];

  return (
    <div className="p-5 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <span className="text-xs font-bold text-[var(--text-primary)] tracking-tight block">
            Gross Margin Retention (% of Delivered Sales)
          </span>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            After paying for products, you kept <strong className="text-emerald-500">{cm1Pct}%</strong> of sales.
          </p>
        </div>
        <span className={`text-xs font-mono font-extrabold px-3 py-1 rounded-lg border ${
          cm1Pct >= 50 ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
        }`}>
          Gross Margin: {cm1Pct}%
        </span>
      </div>

      <div className="h-[180px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" opacity={0.5} />
            <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 10, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: 'var(--text-primary)', fontWeight: 600 }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip prefix="" suffix="%" />} />
            <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={22}>
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/**
 * STEP 4: Courier Logistics & Payment Gateway Charges Chart
 */
export function Step4LogisticsFeesChart({ isProjected, data = {} }) {
  const charges = [
    { name: 'Forward Delivery Shipping', amount: data.forwardFreight, fill: '#3B82F6' },
    { name: 'RTO Return Freight', amount: data.rtoFreight, fill: '#EF4444' },
    { name: 'Courier GST', amount: data.courierGst, fill: '#F59E0B' },
    { name: 'COD Fees', amount: data.codCharges, fill: '#8B5CF6' },
    { name: 'Weight Adjustments', amount: data.weightAdjustment, fill: '#6366F1' }
  ].filter(entry => entry.amount != null);
  const chargesInPaise = charges.reduce((sum, entry) => sum + Math.round(entry.amount * 100), 0);
  const courierTotal = {
    name: isProjected ? 'Projected Courier Charges' : 'Billed Courier Charges',
    amount: data.shipping,
    fill: '#3B82F6'
  };
  const courierRows = data.shipping != null && charges.length > 0
    && chargesInPaise === Math.round(data.shipping * 100) ? charges : [courierTotal];
  const feeRows = [
    { name: 'Payment Gateway (Prepaid)', amount: data.pgFees, fill: '#06B6D4' },
    { name: 'Checkout Platform Fees', amount: data.checkoutFees, fill: '#14B8A6' }
  ];
  const chartData = [...courierRows, ...feeRows].filter(entry => entry.amount != null && entry.amount !== 0);
  const total = data.shipping != null && data.pgFees != null && data.checkoutFees != null
    ? data.shipping + data.pgFees + data.checkoutFees : null;

  return (
    <div className="p-5 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span className="text-xs font-bold text-[var(--text-primary)] tracking-tight block">
            Courier Shipping & Payment Gateway Charges
          </span>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Total cost to move packages across India and collect payments from customers.
          </p>
        </div>
        <span className="text-xs font-mono font-extrabold px-3 py-1 rounded-lg bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)] shadow-xs">
          Total: {total == null ? 'Not Available' : formatIndianCurrency(total)}
        </span>
      </div>

      {total == null && (
        <dl className="space-y-1 text-xs text-[var(--text-secondary)]">
          {[courierTotal, ...feeRows, ...(data.recordedShipping ?? []).map(entry => ({
            name: entry.label, amount: entry.amount
          }))].map(entry => (
            <div key={entry.name} className="flex flex-wrap justify-between gap-x-2">
              <dt>{entry.name}</dt>
              <dd className="font-mono">{entry.amount == null ? 'Not Available' : formatIndianCurrency(entry.amount)}</dd>
            </div>
          ))}
        </dl>
      )}

      {chartData.length > 0 && <div className="h-[210px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" opacity={0.5} />
            <XAxis 
              type="number" 
              tick={{ fontSize: 10, fill: 'var(--text-muted)' }} 
              axisLine={false} 
              tickLine={false} 
              tickFormatter={(v) => `₹${v >= 1000 ? `${(v/1000).toFixed(0)}k` : v}`} 
            />
            <YAxis 
              type="category" 
              dataKey="name" 
              width={160} 
              tick={{ fontSize: 11, fill: 'var(--text-primary)', fontWeight: 600 }} 
              axisLine={false} 
              tickLine={false} 
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar dataKey="amount" radius={[0, 6, 6, 0]} barSize={22}>
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>}
    </div>
  );
}

/**
 * STEP 5: Direct Margin (CM2) Retention Chart
 */
export function Step5DirectMarginChart({ isProjected, data = {} }) {
  const cm1 = data.cm1 || 0;
  const logistics = data.logistics || 0;
  const fees = data.fees || 0;
  const cm2 = data.cm2 || 0;

  const bridgeData = [
    { name: 'Gross Profit (CM1)', amount: cm1, fill: '#10B981' },
    { name: 'Courier Freight', amount: logistics, fill: '#EF4444' },
    { name: 'Gateway Fees', amount: fees, fill: '#F59E0B' },
    { name: 'Direct Profit Kept (CM2)', amount: cm2, fill: cm2 >= 0 ? '#10B981' : '#EF4444' }
  ];

  return (
    <div className="p-5 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <span className="text-xs font-bold text-[var(--text-primary)] tracking-tight block">
            Direct Order Margin Retention (After Shipping & Gateways)
          </span>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Every delivered order produces direct cash to fund your Facebook and Instagram ads.
          </p>
        </div>
        <span className="text-xs font-mono font-extrabold px-3 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
          Direct Margin: {cm1 > 0 ? ((cm2 / cm1) * 100).toFixed(1) : 0}%
        </span>
      </div>

      <div className="h-[200px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bridgeData} margin={{ top: 10, right: 10, left: -10, bottom: 15 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.5} />
            <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
            <YAxis 
              tick={{ fontSize: 10, fill: 'var(--text-muted)' }} 
              axisLine={false} 
              tickLine={false} 
              tickFormatter={(v) => `₹${v >= 100000 ? `${(v/100000).toFixed(1)}L` : (v >= 1000 ? `${(v/1000).toFixed(0)}k` : v)}`} 
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar dataKey="amount" radius={[6, 6, 0, 0]} barSize={34}>
              {bridgeData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/**
 * STEP 6: Facebook & Instagram Marketing Ad Spend vs Profit Chart
 */
export function Step6MarketingChart({ isProjected, data = {} }) {
  const { directProfit, adSpend, metaBaseSpend, metaGst, roas, sales, marketingCosts } = data;
  const profitAfterAds = data.cm3;
  if ([directProfit, adSpend, profitAfterAds].some(amount => amount == null)) {
    return <p className="text-sm text-[var(--text-muted)]">Not Available</p>;
  }
  // Commissions grow with sales, so they come off before working out how much is left for ads.
  const leftForAds = marketingCosts == null ? null : directProfit - marketingCosts;
  const breakevenRoas = leftForAds > 0 && sales > 0 ? Number((sales / leftForAds).toFixed(2)) : null;

  const compareData = [
    { name: 'Direct Profit (Before Ads)', value: directProfit, fill: directProfit >= 0 ? '#10B981' : '#EF4444' },
    { 
      name: 'Meta Ads (incl. 18% GST)', 
      value: adSpend, 
      fill: '#8B5CF6'
    },
    ...(marketingCosts > 0 ? [{ name: 'Other Marketing Costs', value: marketingCosts, fill: '#D946EF' }] : []),
    { name: 'Profit / Loss Left', value: profitAfterAds, fill: profitAfterAds >= 0 ? '#10B981' : '#EF4444' }
  ];

  return (
    <div className="p-5 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="text-xs font-bold text-[var(--text-primary)] tracking-tight block">
            Ad Spend (incl. 18% GST) vs. Direct Profit Generated
          </span>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Profit after ads: {formatIndianCurrency(profitAfterAds)}
            {metaBaseSpend != null && metaGst != null && (
              <> · Base ad spend {formatIndianCurrency(metaBaseSpend)} · GST {formatIndianCurrency(metaGst)}</>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="px-3 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-right">
            <span className="text-[10px] text-[var(--text-muted)] block">{isProjected ? 'Projected ROAS' : 'Net Sales ROAS'}</span>
            <span className="text-xs font-mono font-extrabold text-[var(--text-primary)]">{roas == null ? 'Not Available' : `${roas}x`}</span>
          </div>
          {breakevenRoas != null && (
            <div className="px-3 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-right">
              <span className="text-[10px] text-[var(--text-muted)] block">Breakeven ROAS</span>
              <span className="text-xs font-mono font-extrabold text-amber-500">{breakevenRoas}x</span>
            </div>
          )}
        </div>
      </div>

      <div className="h-[210px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={compareData} margin={{ top: 10, right: 10, left: -10, bottom: 15 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.5} />
            <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
            <YAxis 
              tick={{ fontSize: 10, fill: 'var(--text-muted)' }} 
              axisLine={false} 
              tickLine={false} 
              tickFormatter={(v) => `₹${v >= 100000 ? `${(v/100000).toFixed(1)}L` : (v >= 1000 ? `${(v/1000).toFixed(0)}k` : v)}`} 
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar dataKey="value" radius={[6, 6, 0, 0]} barSize={34}>
              {compareData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/**
 * STEP 7: Fixed Overheads Leverage & Operating EBITDA Chart
 */
export function Step7OperatingEbitdaChart({ isProjected, data = {} }) {
  const { deliveredRevenue: delivered, cogs, shipping, adSpend: ads, fees, overheads, ebitda } = data;
  if ([delivered, cogs, shipping, ads, fees, overheads, ebitda].some(amount => amount == null)) {
    return <p className="text-sm text-[var(--text-muted)]">Not Available</p>;
  }
  const isFixedExcluded = data.includeFixedExpenses === false;
  const rawOverheads = data.rawOverheads || 0;

  const overheadsByCategory = data.overheadsByCategory || {};
  const activeCategoryKeys = Object.keys(overheadsByCategory).filter(k => (overheadsByCategory[k] || 0) > 0);
  const activeCategoryNames = activeCategoryKeys.map(k => {
    switch (k) {
      case 'SOFTWARE': return 'Software';
      case 'RENT': return 'Rent';
      case 'SALARIES': return 'Salaries';
      case 'WAREHOUSE': return 'Warehouse';
      case 'AGENCY_RETAINERS': return 'Agency';
      case 'PACKAGING_OVERHEAD': return 'Packaging';
      case 'PROFESSIONAL_FEES': return 'Legal / CA';
      case 'UTILITIES': return 'Utilities';
      default: return 'Overheads';
    }
  });
  const overheadsLabel = activeCategoryNames.length > 0 
    ? `Fixed business overheads (${activeCategoryNames.join(', ')})`
    : 'Fixed business overheads';

  const flowData = [
    { name: 'Delivered Sales', amount: delivered, fill: '#3B82F6' },
    { name: 'Total Product Cost', amount: cogs, fill: '#6366F1' },
    { name: 'Courier & Gateways', amount: shipping + fees, fill: '#06B6D4' },
    { name: 'Meta Ad Spend', amount: ads, fill: '#8B5CF6' },
    { name: isFixedExcluded ? 'Operating CM3' : 'Operating EBITDA', amount: ebitda, fill: ebitda >= 0 ? '#10B981' : '#EF4444' }
  ];

  return (
    <div className="p-5 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <span className="text-xs font-bold text-[var(--text-primary)] tracking-tight block">
            The Complete Financial Flow: Sales to Operating Cash
          </span>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            {isFixedExcluded ? (
              <>Fixed business overheads: <span className="font-mono font-bold text-amber-500">Excluded via toggle</span> ({formatIndianCurrency(rawOverheads)} saved in margin)</>
            ) : (
              <>{overheadsLabel}: <span className="font-mono font-bold text-[var(--text-primary)]">{formatIndianCurrency(overheads)}</span></>
            )}
          </p>
        </div>
        <span className={`text-xs font-mono font-extrabold px-3 py-1 rounded-lg border ${
          ebitda >= 0 ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
        }`}>
          {ebitda === 0 ? 'Break Even' : ebitda > 0 ? (isFixedExcluded ? '✓ CM3 Profitable' : '✓ Net Profitable') : '✗ Operating Deficit'}
        </span>
      </div>

      <div className="h-[210px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={flowData} margin={{ top: 10, right: 10, left: -10, bottom: 15 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.5} />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
            <YAxis 
              tick={{ fontSize: 10, fill: 'var(--text-muted)' }} 
              axisLine={false} 
              tickLine={false} 
              tickFormatter={(v) => `₹${v >= 100000 ? `${(v/100000).toFixed(1)}L` : (v >= 1000 ? `${(v/1000).toFixed(0)}k` : v)}`} 
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar dataKey="amount" radius={[6, 6, 0, 0]} barSize={30}>
              {flowData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

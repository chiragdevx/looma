import React, { useState, useMemo } from 'react';
import { 
  Search, 
  Download, 
  TrendingUp, 
  TrendingDown, 
  AlertCircle, 
  CheckCircle2, 
  ChevronDown, 
  ChevronUp,
  ChevronsUpDown,
  ChevronRight,
  Package,
  Layers,
  Sparkles,
  ArrowRight
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  Tooltip, 
  CartesianGrid, 
  Cell 
} from 'recharts';
import { formatIndianCurrency, formatPercentage } from '../ui/FinancialValue';
import CalculationPopover from './CalculationPopover';
import { buildProductCalculation } from './pnlCalculations';
import { exportToExcel } from '../../utils/exportUtils';

/**
 * Product Unit Economics Chart inside Dropdown Row
 */
function ProductDropdownChart({ product, isProjected = false }) {
  const {
    sales, productCost, shipping, forwardFreight, rtoFreight, weightDiscrepancy,
    adSpend, baseAdSpend, adGst, profit, orders, deliveredOrders, rtoOrders, inTransitOrders, deliveryRate
  } = product;
  const isProfitable = profit != null && profit >= 0;
  const money = value => formatIndianCurrency(value, { fallback: 'Not Available' });
  const count = value => value == null ? 'Not Available' : value.toLocaleString('en-IN');

  const chartData = [
    { name: isProjected ? 'Delivered Sales' : 'Shopify Sales', amount: sales, fill: '#3B82F6' },
    { name: 'Product COGS', amount: productCost, fill: '#6366F1' },
    { name: 'Shipping Charges', amount: shipping, fill: '#06B6D4' },
    { name: 'Ads (incl. 18% GST)', amount: adSpend, fill: '#8B5CF6' },
    { name: profit == null ? 'Net Profit' : isProfitable ? 'Net Cash Kept' : 'Net Cash Lost', amount: profit == null ? null : Math.abs(profit), fill: isProfitable ? '#10B981' : '#F43F5E' }
  ];

  const roas = product.roas ?? (adSpend > 0 && sales > 0 ? Number((sales / adSpend).toFixed(2)) : null);
  const profitPerOrder = profit != null && orders > 0 ? Number((profit / orders).toFixed(2)) : null;

  return (
    <div className="p-4 sm:p-5 bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center shadow-2xs">
            {(product.imageUrl || product.productImageUrl || product.image_url || product.featured_image_url) ? (
              <img 
                src={product.imageUrl || product.productImageUrl || product.image_url || product.featured_image_url} 
                alt={product.productName} 
                className="w-full h-full object-cover" 
                onError={(e) => { e.target.style.display = 'none'; }} 
              />
            ) : (
              <Package className="w-5 h-5 text-[var(--text-muted)]" />
            )}
          </div>
          <div>
            <span className="text-xs font-mono font-extrabold text-[var(--text-primary)] block">
              Unit Economics Flow: {product.productName}
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] inline-block mt-0.5">
              SKU: {product.sku}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap text-xs font-mono">
          {roas !== null && (
            <span className="px-2 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 font-bold">
              ROAS: {roas}x
            </span>
          )}
          {deliveryRate !== null && (
            <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 font-bold">
              {isProjected ? 'Proj. Delivery Rate: ' : 'Delivery Rate: '}{deliveryRate}%
            </span>
          )}
          {orders > 0 && (
            <>
              {/* Delivered Orders Badge */}
              <span 
                className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-bold"
                title={isProjected ? 'Projected delivered orders based on delivery rate model' : 'Confirmed delivered orders from courier events'}
              >
                {isProjected ? 'Proj. Delivered: ' : 'Delivered: '}{count(deliveredOrders)}
              </span>

              {/* RTO Orders Badge */}
              <span 
                className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 font-bold"
                title={isProjected ? 'Projected RTO returned orders' : 'Confirmed RTO returned orders'}
              >
                {isProjected ? 'Proj. RTO: ' : 'RTO: '}{count(rtoOrders)}
              </span>

              {/* In-Transit (Live Actuals Only) */}
              {!isProjected && inTransitOrders > 0 && (
                <span 
                  className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-bold"
                  title="Orders currently in-transit pipeline (WIP)"
                >
                  In-Transit: {inTransitOrders.toLocaleString('en-IN')}
                </span>
              )}

              {/* Profit per Order */}
              <span className={`px-2 py-0.5 rounded font-bold border ${
                isProfitable ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
              }`}>
                {isProfitable ? '+' : ''}{money(profitPerOrder)} / order
              </span>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Visual Chart */}
        <div className="lg:col-span-7 h-[170px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} layout="vertical" margin={{ top: 5, right: 30, left: 15, bottom: 5 }}>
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
                width={120} 
                tick={{ fontSize: 10, fill: 'var(--text-primary)', fontWeight: 600 }} 
                axisLine={false} 
                tickLine={false} 
              />
              <Tooltip 
                formatter={(val) => [formatIndianCurrency(val), 'Amount']}
                contentStyle={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  borderRadius: '0.75rem',
                  fontSize: '0.75rem',
                  fontFamily: 'monospace'
                }}
              />
              <Bar dataKey="amount" radius={[0, 6, 6, 0]} barSize={18}>
                {chartData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Breakdown Summary & CFO Diagnosis */}
        <div className="lg:col-span-5 space-y-3">
          <div className="grid grid-cols-2 gap-2 text-xs font-mono">
            <div className="p-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
              <span className="text-[10px] text-[var(--text-muted)] block uppercase">Making Cost</span>
              <span className="font-bold text-[var(--text-primary)]">{money(productCost)}</span>
            </div>
            <div className="p-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
              <span className="text-[10px] text-[var(--text-muted)] block uppercase">Shipping Charges</span>
              <span className="font-bold text-[var(--text-primary)]">{money(shipping)}</span>
              {(forwardFreight > 0 || rtoFreight > 0 || weightDiscrepancy > 0) && (
                <span className="text-[9px] text-[var(--text-muted)] block font-mono">
                  Fwd: {money(forwardFreight)}{rtoFreight > 0 ? ` • RTO: ${formatIndianCurrency(rtoFreight)}` : ''}{weightDiscrepancy > 0 ? ` • Wt: ${formatIndianCurrency(weightDiscrepancy)}` : ''}
                </span>
              )}
            </div>
            <div className="p-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
              <span className="text-[10px] text-[var(--text-muted)] block uppercase">Ads Spent (incl. 18% GST)</span>
              <span className="font-bold text-[var(--text-primary)]">{money(adSpend)}</span>
              {adGst > 0 && (
                <span className="text-[9px] text-[var(--text-muted)] block font-mono">
                  Base: {formatIndianCurrency(baseAdSpend)} · GST: {formatIndianCurrency(adGst)}
                </span>
              )}
            </div>
            <div className="p-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
              <span className="text-[10px] text-[var(--text-muted)] block uppercase">Net Profit</span>
              <span className={`font-extrabold ${isProfitable ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                {isProfitable ? '+' : ''}{money(profit)}
              </span>
            </div>
          </div>

          {/* Order Realization & Delivery Split */}
          {orders > 0 && (
            <div className="p-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-xs font-mono">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border)]/60">
                <span className="text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                  {isProjected ? 'Projected Order Realization' : 'Actual Order Realization'}
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">
                  Total: <strong className="text-[var(--text-primary)]">{orders.toLocaleString('en-IN')}</strong> orders
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {isProjected ? 'Proj. Delivered:' : 'Delivered:'}
                  </span>
                  <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                    {count(deliveredOrders)}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {deliveredOrders != null && `(${((deliveredOrders / orders) * 100).toFixed(1)}%)`}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {isProjected ? 'Proj. RTO:' : 'RTO:'}
                  </span>
                  <span className="text-xs font-extrabold text-rose-600 dark:text-rose-400">
                    {count(rtoOrders)}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {rtoOrders != null && `(${((rtoOrders / orders) * 100).toFixed(1)}%)`}
                  </span>
                </div>

                {!isProjected && inTransitOrders > 0 && (
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                    <span className="text-[11px] text-[var(--text-muted)]">In-Transit:</span>
                    <span className="text-xs font-extrabold text-amber-600 dark:text-amber-400">
                      {inTransitOrders.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">
                      ({orders > 0 ? ((inTransitOrders / orders) * 100).toFixed(1) : 0}%)
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Plain English CFO Diagnosis */}
          <div className={`p-3 rounded-xl border text-[11px] font-sans leading-relaxed ${
            isProfitable 
              ? 'bg-emerald-500/5 text-emerald-800 dark:text-emerald-300 border-emerald-500/20' 
              : 'bg-rose-500/5 text-rose-800 dark:text-rose-300 border-rose-500/20'
          }`}>
            {orders == null || profit == null ? (
              <span>Net profit is Not Available for the selected period.</span>
            ) : orders === 0 ? (
              <span>ℹ️ No order activity in the selected period.</span>
            ) : isProfitable ? (
              <span>
                💡 <strong>CFO Insight</strong>: Healthy unit economics! Generates <strong>{formatIndianCurrency(profitPerOrder)}</strong> cash profit on every order ({product.margin}% net margin). Safe to increase Meta ad spend.
              </span>
            ) : (
              <span>
                ⚠️ <strong>CFO Warning</strong>: Losing money! Meta ads cost <strong>{formatIndianCurrency(adSpend)}</strong>, which ate up all direct profit. Lower ad spend or raise your selling price.
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * SimpleProductScoreboard - Which Products Make You Money vs Lose You Money?
 */
export default function SimpleProductScoreboard({
  products = [],
  isProjected = true,
  searchQuery = '',
  setSearchQuery,
  includeFixedExpenses = true,
  shippingUnavailable = false,
  adsUnavailable = false,
  salesUnavailable = false,
  profitUnavailable = false
}) {
  const [filterTab, setFilterTab] = useState('ACTIVE'); // 'ACTIVE' | 'PROFITABLE' | 'LOSS' | 'CONFIG' | 'ALL'
  const [expandedSku, setExpandedSku] = useState(null);
  const [sortField, setSortField] = useState(null);
  const [sortDirection, setSortDirection] = useState(null); // 'desc' | 'asc' | null

  // 3-State Sorting: Descending -> Ascending -> Default
  const handleSort = (field) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDirection('desc'); // 1st click: Descending (highest first)
    } else if (sortDirection === 'desc') {
      setSortDirection('asc');  // 2nd click: Ascending (lowest first)
    } else {
      setSortField(null);       // 3rd click: Reset to default order
      setSortDirection(null);
    }
  };

  const enriched = useMemo(() => {
    return products.map(p => {
      const sales = salesUnavailable ? null : (isProjected ? p.projectedDeliveredRevenue : p.actualNetRevenue) ?? null;
      const cogs = (isProjected ? p.projectedCogs : p.actualCogs) ?? null;
      const packaging = (isProjected ? p.projectedPackagingCost : p.grossPackagingActivity) ?? null;
      const isConfigRequired = Boolean(p.isConfigurationRequired || p.hasMissingCogs || p.hasMissingPackaging);
      const productCost = salesUnavailable || isConfigRequired || cogs == null || packaging == null ? null : cogs + packaging;
      const shipping = shippingUnavailable ? null : (isProjected ? p.projectedShippingNetOfGst ?? p.projectedShippingFreight : p.actualLogisticsNetOfGst ?? p.actualLogistics ?? p.shipping) ?? null;
      const forwardFreight = p.forwardFreight ?? p.projectedForwardFreight ?? null;
      const rtoFreight = p.rtoFreight ?? p.projectedRtoFreight ?? null;
      const weightDiscrepancy = p.weightDiscrepancy ?? p.projectedWeightDiscrepancy ?? null;
      const adSpend = adsUnavailable ? null : p.adSpend ?? p.metaSpend ?? null;
      const baseAdSpend = adSpend == null ? null : p.baseAdSpend ?? Number((adSpend / 1.18).toFixed(2));
      const adGst = adSpend == null ? null : p.adGst ?? Number((adSpend - baseAdSpend).toFixed(2));
      const pgFees = (isProjected ? p.projectedPgFees : p.actualPgFees) ?? p.pgFees;
      const checkoutFees = (isProjected ? p.projectedCheckoutFees : p.actualCheckoutFees) ?? p.checkoutFees;
      const otherCostInputs = [shipping, adSpend, pgFees, checkoutFees];
      const otherCosts = otherCostInputs.every(Number.isFinite) ? otherCostInputs.reduce((sum, value) => sum + value, 0) : null;
      const operatingProfit = includeFixedExpenses
        ? (isProjected ? p.projectedEbitda : p.liveOperatingEbitda) ?? p.ebitda
        : (isProjected ? p.projectedCm3 : p.cm3Activity) ?? p.cm3;
      const profit = profitUnavailable || isConfigRequired ? null : operatingProfit ?? null;
      const margin = profit != null && sales > 0 ? Number(((profit / sales) * 100).toFixed(1)) : null;
      const imageUrl = p.imageUrl || p.productImageUrl || p.image_url || p.featured_image_url || null;
      const productImageUrl = p.productImageUrl || p.imageUrl || p.image_url || p.featured_image_url || null;
      const orders = salesUnavailable ? null : p.orders ?? p.ordersReceived ?? null;
      const deliveryRate = p.deliveryRate ?? p.projectedDeliveryRate ?? null;
      const confirmedCount = value => p.hasUnverifiedFulfillmentOutcome && value === 0 ? null : value ?? null;
      const deliveredOrders = isProjected
        ? (p.expectedDeliveredOrders ?? p.projectedDeliveredOrders ?? null)
        : confirmedCount(p.actualDeliveredOrders ?? p.deliveredOrders);
      const rtoOrders = isProjected
        ? (p.expectedRtoOrders ?? p.projectedRtoOrders ?? null)
        : confirmedCount(p.actualRtoOrders ?? p.rtoOrders);
      const inTransitOrders = isProjected ? 0 : confirmedCount(p.inTransitOrders);

      return {
        ...p,
        // Blank merchant SKUs are valid, so rows are identified by the catalog variant
        rowKey: p.productId || p.sku || 'UNKNOWN',
        sku: p.sku || 'UNKNOWN',
        productName: p.productName || p.name || 'Product',
        imageUrl,
        productImageUrl,
        orders,
        deliveryRate,
        deliveredOrders,
        rtoOrders,
        inTransitOrders,
        sales,
        cogs,
        packaging,
        productCost,
        shipping,
        forwardFreight,
        rtoFreight,
        weightDiscrepancy,
        adSpend,
        baseAdSpend,
        adGst,
        verifiedAdvertisingBase: p.verifiedAdvertisingBase ?? null,
        otherCosts,
        profit,
        margin,
        isConfigRequired,
        isActive: orders > 0 || sales > 0 || adSpend > 0 || shipping > 0
      };
    }).sort((a, b) => (b.sales || 0) - (a.sales || 0));
  }, [products, isProjected, includeFixedExpenses, shippingUnavailable, profitUnavailable, adsUnavailable, salesUnavailable]);

  const filtered = useMemo(() => {
    const list = enriched.filter(p => {
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const matchName = (p.productName || '').toLowerCase().includes(q);
        const matchSku = (p.sku || '').toLowerCase().includes(q);
        if (!matchName && !matchSku) return false;
      }
      if (filterTab === 'ACTIVE') return p.isActive;
      if (filterTab === 'PROFITABLE') return p.profit > 0 && p.orders > 0 && !p.isConfigRequired;
      if (filterTab === 'LOSS') return p.profit < 0 && p.orders > 0 && !p.isConfigRequired;
      if (filterTab === 'CONFIG') return p.isConfigRequired;
      return true; // 'ALL'
    });

    if (!sortField || !sortDirection) {
      return [...list].sort((a, b) => (b.sales || 0) - (a.sales || 0));
    }

    return [...list].sort((a, b) => {
      let aVal = a[sortField];
      let bVal = b[sortField];

      if (sortField === 'productName') {
        aVal = a.productName || a.sku || '';
        bVal = b.productName || b.sku || '';
      }

      if (typeof aVal === 'string' || typeof bVal === 'string') {
        aVal = (aVal || '').toLowerCase();
        bVal = (bVal || '').toLowerCase();
        if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
        if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
        return 0;
      }

      aVal = aVal === null || aVal === undefined ? (sortDirection === 'asc' ? Infinity : -Infinity) : Number(aVal);
      bVal = bVal === null || bVal === undefined ? (sortDirection === 'asc' ? Infinity : -Infinity) : Number(bVal);
      return sortDirection === 'asc' ? aVal - bVal : bVal - aVal;
    });
  }, [enriched, searchQuery, filterTab, sortField, sortDirection]);

  // Portfolio Totals across all currently filtered products
  const totals = useMemo(() => {
    const sum = field => filtered.every(product => product[field] != null)
      ? filtered.reduce((total, product) => total + product[field], 0)
      : null;
    const sales = salesUnavailable ? null : sum('sales');
    const profit = profitUnavailable ? null : sum('profit');
    return {
      orders: salesUnavailable ? null : sum('orders'),
      sales,
      productCost: salesUnavailable ? null : sum('productCost'),
      shipping: shippingUnavailable ? null : sum('shipping'),
      adSpend: adsUnavailable ? null : sum('adSpend'),
      otherCosts: shippingUnavailable || adsUnavailable ? null : sum('otherCosts'),
      profit,
      margin: profit != null && sales > 0 ? Number(((profit / sales) * 100).toFixed(1)) : null
    };
  }, [filtered, salesUnavailable, profitUnavailable, shippingUnavailable, adsUnavailable]);

  const handleExport = () => {
    const data = filtered.map(p => ({
      'SKU': p.sku,
      'Product Name': p.productName,
      'Orders': p.orders ?? 'Not Available',
      [isProjected ? 'Projected Delivered Orders' : 'Actual Delivered Orders']: p.deliveredOrders ?? 'Not Available',
      [isProjected ? 'Projected RTO Orders' : 'Actual RTO Orders']: p.rtoOrders ?? 'Not Available',
      'Delivery Rate (%)': p.deliveryRate != null ? `${p.deliveryRate}%` : 'Not Available',
      'Delivered Sales (₹)': p.sales ?? 'Not Available',
      'Product Cost (₹)': p.productCost ?? 'Not Available',
      'Shipping Charges (₹)': p.shipping ?? 'Not Available',
      'Ads Spent (₹)': p.adSpend ?? 'Not Available',
      'Net Profit (₹)': p.profit ?? 'Not Available',
      'Margin (%)': p.margin != null ? `${p.margin}%` : 'Not Available',
      'Status': p.isConfigRequired ? 'Cost Setup Required' : p.profit == null ? 'Not Available' : p.orders === 0 ? 'No Orders' : p.profit >= 0 ? 'Profitable' : 'Losing Money'
    }));

    // Append Summary Row
    data.push({
      'SKU': 'TOTAL',
      'Product Name': `Total (${filtered.length} Products)`,
      'Orders': totals.orders ?? 'Not Available',
      'Delivered Sales (₹)': totals.sales ?? 'Not Available',
      'Product Cost (₹)': totals.productCost ?? 'Not Available',
      'Shipping Charges (₹)': totals.shipping ?? 'Not Available',
      'Ads Spent (₹)': totals.adSpend ?? 'Not Available',
      'Net Profit (₹)': totals.profit ?? 'Not Available',
      'Margin (%)': totals.margin != null ? `${totals.margin}%` : 'Not Available',
      'Status': totals.profit == null ? 'Not Available' : totals.profit >= 0 ? 'Profitable' : 'Losing Money'
    });

    exportToExcel(data, `LOOMA_Product_Profits_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const countActive = enriched.filter(p => p.isActive).length;
  const countProfitable = enriched.filter(p => p.profit > 0 && p.orders > 0 && !p.isConfigRequired).length;
  const countLoss = enriched.filter(p => p.profit < 0 && p.orders > 0 && !p.isConfigRequired).length;
  const countConfig = enriched.filter(p => p.isConfigRequired).length;

  return (
    <div className="p-6 sm:p-7 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base sm:text-lg font-display font-extrabold text-[var(--text-primary)] tracking-tight">
              Product Profit Scoreboard
            </h3>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
              Interactive Dropdowns
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] font-medium mt-1">
            Click any product row to open the dropdown card with its visual unit-economics chart.
          </p>
        </div>

        {/* Right Tools: Search & Export */}
        <div className="flex items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-[var(--text-muted)]" />
            <input
              type="text"
              placeholder="Search product or SKU..."
              value={searchQuery}
              onChange={(e) => setSearchQuery?.(e.target.value)}
              className="gp-input pl-8 py-2 text-xs font-sans w-full"
            />
          </div>

          <button
            type="button"
            onClick={handleExport}
            className="px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-xs font-mono font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center gap-1.5 shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </div>

      {/* Filter Tabs with Generous Spacing */}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { id: 'ACTIVE', label: `Active Sellers (${countActive})`, activeClass: 'bg-[var(--brand-primary)] text-white shadow-xs' },
          { id: 'PROFITABLE', label: `🏆 Making Profit (${countProfitable})`, activeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
          { id: 'LOSS', label: `⚠️ Losing Money (${countLoss})`, activeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30' },
          { id: 'CONFIG', label: `⚙️ Needs Cost Setup (${countConfig})`, activeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
          { id: 'ALL', label: `All Catalog (${enriched.length})`, activeClass: 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border)]' }
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterTab(tab.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-mono font-bold transition-all border ${
              filterTab === tab.id
                ? tab.activeClass || 'bg-[var(--brand-primary)] text-white'
                : 'border-transparent bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Spacious Product Table with Frozen Header & Footer */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden shadow-xs">
        <div className="overflow-x-auto overflow-y-auto max-h-[560px] relative">
          <table className="w-full text-left border-separate border-spacing-0">
            <thead className="sticky top-0 z-20 bg-[var(--surface-subtle)] shadow-xs">
              <tr className="border-b border-[var(--border)] text-[11px] font-mono font-bold text-[var(--text-muted)] uppercase tracking-wider">
                <th 
                  onClick={() => handleSort('productName')}
                  className="py-3.5 px-4 bg-[var(--surface-subtle)] whitespace-nowrap cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                >
                  <div className="flex items-center gap-1.5">
                    <span className={sortField === 'productName' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                      Product Name & SKU
                    </span>
                    {sortField === 'productName' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>

                <th 
                  onClick={() => handleSort('orders')}
                  className="py-3.5 px-4 text-right bg-[var(--surface-subtle)] whitespace-nowrap cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'orders' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                      Orders
                    </span>
                    {sortField === 'orders' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>

                <th 
                  onClick={() => handleSort('sales')}
                  className="py-3.5 px-4 text-right bg-[var(--surface-subtle)] whitespace-nowrap cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'sales' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                      Sales Made
                    </span>
                    {sortField === 'sales' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>

                <th 
                  onClick={() => handleSort('productCost')}
                  className="py-3.5 px-4 text-right bg-[var(--surface-subtle)] whitespace-nowrap cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'productCost' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                      Product Cost
                    </span>
                    {sortField === 'productCost' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>

                <th 
                  onClick={() => handleSort('shipping')}
                  className="py-3.5 px-4 text-right bg-[var(--surface-subtle)] whitespace-nowrap cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'shipping' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                      Shipping Charges
                    </span>
                    {sortField === 'shipping' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>

                <th 
                  onClick={() => handleSort('adSpend')}
                  className="py-3.5 px-4 text-right bg-[var(--surface-subtle)] whitespace-nowrap cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'adSpend' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                      Ads Spent (incl. 18% GST)
                    </span>
                    {sortField === 'adSpend' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>

                <th 
                  onClick={() => handleSort('profit')}
                  className="py-3.5 px-4 text-right bg-[var(--surface-subtle)] whitespace-nowrap cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'profit' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                      Your Profit
                    </span>
                    {sortField === 'profit' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>

                <th 
                  onClick={() => handleSort('margin')}
                  className="py-3.5 px-4 text-right bg-[var(--surface-subtle)] whitespace-nowrap cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'margin' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                      Margin
                    </span>
                    {sortField === 'margin' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>

                <th className="py-3.5 px-4 text-center bg-[var(--surface-subtle)] whitespace-nowrap">Health</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-xs font-mono">
              {filtered.length > 0 ? (
                filtered.map((p) => {
                  const isExpanded = expandedSku === p.rowKey;
                  const isProfitable = p.profit >= 0;
                  const hasOrders = p.orders > 0;

                  return (
                    <React.Fragment key={p.rowKey}>
                      <tr 
                        onClick={() => setExpandedSku(isExpanded ? null : p.rowKey)}
                        className={`hover:bg-[var(--hover)]/60 cursor-pointer transition-colors ${
                          isExpanded ? 'bg-[var(--surface-subtle)]/50' : ''
                        }`}
                      >
                        {/* Product Name & SKU */}
                        <td className="py-4 px-4">
                          <div className="flex items-center gap-3">
                            <ChevronRight className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform shrink-0 ${isExpanded ? 'rotate-90 text-[var(--brand-primary)]' : ''}`} />
                            
                            {/* Shopify First Product Image Thumbnail */}
                            <div className="w-10 h-10 rounded-xl overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center shadow-2xs">
                              {(p.imageUrl || p.productImageUrl || p.image_url || p.featured_image_url) ? (
                                <img 
                                  src={p.imageUrl || p.productImageUrl || p.image_url || p.featured_image_url} 
                                  alt={p.productName} 
                                  className="w-full h-full object-cover" 
                                  onError={(e) => { e.target.style.display = 'none'; }} 
                                />
                              ) : (
                                <Package className="w-5 h-5 text-[var(--text-muted)]" />
                              )}
                            </div>

                            <div className="min-w-0 max-w-[280px]">
                              <span className="font-bold text-[var(--text-primary)] block truncate" title={p.productName}>
                                {p.productName}
                              </span>
                              <span className="text-[10px] text-[var(--text-muted)] block truncate font-mono mt-0.5" title={p.sku}>
                                SKU: {p.sku}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Orders */}
                        <td className="py-4 px-4 text-right font-bold text-[var(--text-primary)] tabular-nums">
                          <div>{p.orders?.toLocaleString('en-IN') ?? 'Not Available'}</div>
                          {!isProjected && p.deliveredOrders > 0 && (
                            <div className="text-[10px] font-mono text-[var(--text-muted)] font-normal">
                              {p.deliveredOrders} del{p.inTransitOrders > 0 ? ` · ${p.inTransitOrders} transit` : ''}
                            </div>
                          )}
                        </td>

                        {/* Sales */}
                        <td className="py-4 px-4 text-right font-bold text-[var(--text-primary)] tabular-nums">
                          <div>{formatIndianCurrency(p.sales, { fallback: 'Not Available' })}</div>
                          {!isProjected && (p.rtoReturnsReversal || 0) > 0 && (
                            <div className="text-[10px] font-mono text-rose-500/80 font-normal">
                              -{formatIndianCurrency(p.rtoReturnsReversal)} RTO
                            </div>
                          )}
                        </td>

                        {/* Product Cost */}
                        <td className="py-4 px-4 text-right text-[var(--text-secondary)] tabular-nums">
                          {p.isConfigRequired ? (
                            <span className="text-amber-600 dark:text-amber-400 italic">Needs Setup</span>
                          ) : (
                            formatIndianCurrency(p.productCost, { fallback: 'Not Available' })
                          )}
                        </td>

                        {/* Shipping Charges */}
                        <td className="py-4 px-4 text-right text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                          {formatIndianCurrency(p.shipping, { fallback: 'Not Available' })}
                        </td>

                        {/* Ads Spent */}
                        <td className="py-4 px-4 text-right text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                          <div>{formatIndianCurrency(p.adSpend ?? p.verifiedAdvertisingBase, { fallback: 'Not Available' })}</div>
                          {p.adSpend == null && p.verifiedAdvertisingBase != null && (
                            <div className="text-[10px] text-[var(--text-muted)]">Matched before GST</div>
                          )}
                          {p.adGst > 0 && (
                            <div className="text-[10px] font-mono text-[var(--text-muted)] font-normal">
                              incl. ₹{Math.round(p.adGst).toLocaleString('en-IN')} GST
                            </div>
                          )}
                        </td>

                        {/* Your Profit */}
                        <td className="py-4 px-4 text-right tabular-nums">
                          <div className="inline-flex items-center justify-end gap-1.5">
                          {p.isConfigRequired ? (
                            <span className="text-amber-600 dark:text-amber-400 font-bold">—</span>
                          ) : p.profit == null ? (
                            <span className="text-[var(--text-muted)]">Not Available</span>
                          ) : (
                            <span className={`font-black text-sm ${isProfitable ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {isProfitable ? '+' : ''}{formatIndianCurrency(p.profit)}
                            </span>
                          )}
                          <CalculationPopover
                            calc={buildProductCalculation(p, { isProjected, includeFixedExpenses })}
                            label={`Full profit breakdown for ${p.productName}`}
                          />
                          </div>
                        </td>

                        {/* Margin */}
                        <td className="py-4 px-4 text-right tabular-nums">
                          {p.margin != null && hasOrders ? (
                            <span className={`font-bold ${p.margin >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {p.margin}%
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">Not Available</span>
                          )}
                        </td>

                        {/* Health Badge */}
                        <td className="py-4 px-4 text-center">
                          {p.isConfigRequired ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                              Setup Required
                            </span>
                          ) : p.profit == null ? (
                            <span className="text-[var(--text-muted)]">Not Available</span>
                          ) : !hasOrders ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]">
                              No Sales
                            </span>
                          ) : isProfitable ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                              ✓ Profitable
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20">
                              ✗ Losing Money
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Expandable Dropdown Card with Dedicated Unit Economics Chart */}
                      {isExpanded && (
                        <tr className="bg-[var(--surface-subtle)]/40">
                          <td colSpan={9} className="p-4 sm:p-6">
                            <ProductDropdownChart product={p} isProjected={isProjected} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-xs text-[var(--text-muted)]">
                    {products.length ? 'No products matched your search or filter.' : 'Not Available'}
                  </td>
                </tr>
              )}
            </tbody>
            {/* Frozen Sticky Footer with Grand Totals */}
            <tfoot className="sticky bottom-0 z-20 font-mono text-xs font-bold text-[var(--text-primary)]">
              <tr>
                <td className="sticky bottom-0 z-20 py-4 px-4 bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold uppercase tracking-wide text-xs text-[var(--text-primary)]">
                      Total ({filtered.length} Products)
                    </span>
                  </div>
                </td>
                <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-primary)] font-extrabold shadow-xs">
                  {totals.orders?.toLocaleString('en-IN') ?? 'Not Available'}
                </td>
                <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-primary)] font-extrabold shadow-xs">
                  {formatIndianCurrency(totals.sales, { fallback: 'Not Available' })}
                </td>
                <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-secondary)] font-bold shadow-xs">
                  {formatIndianCurrency(totals.productCost, { fallback: 'Not Available' })}
                </td>
                <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-secondary)] font-bold shadow-xs whitespace-nowrap">
                  {formatIndianCurrency(totals.shipping, { fallback: 'Not Available' })}
                </td>
                <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-secondary)] font-bold shadow-xs whitespace-nowrap">
                  {formatIndianCurrency(totals.adSpend, { fallback: 'Not Available' })}
                </td>
                <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] font-black text-sm shadow-xs">
                  <span className={totals.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {totals.profit == null ? 'Not Available' : `${totals.profit >= 0 ? '+' : ''}${formatIndianCurrency(totals.profit)}`}
                  </span>
                </td>
                <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] font-extrabold shadow-xs">
                  <span className={totals.margin >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {totals.margin != null ? `${totals.margin}%` : 'Not Available'}
                  </span>
                </td>
                <td className="sticky bottom-0 z-20 py-4 px-4 text-center bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                  <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                    profitUnavailable ? 'bg-[var(--surface)] text-[var(--text-muted)]' : totals.profit >= 0
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20' 
                      : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20'
                  }`}>
                    {profitUnavailable ? 'Not Available' : totals.profit >= 0 ? '✓ Profitable' : '✗ Losing Money'}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}

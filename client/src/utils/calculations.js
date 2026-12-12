/**
 * Formats a number to Indian Rupee representation (e.g., ₹1,24,500.00 or -₹3,400.00)
 */
export function formatCurrency(amount, includeDecimals = true) {
  if (amount === undefined || amount === null || isNaN(amount)) return '₹0.00';
  const num = Number(amount);
  const isNegative = num < 0;
  const absNum = Math.abs(num);
  
  const formatted = absNum.toLocaleString('en-IN', {
    minimumFractionDigits: includeDecimals ? 2 : 0,
    maximumFractionDigits: includeDecimals ? 2 : 0
  });

  return isNegative ? `-₹${formatted}` : `₹${formatted}`;
}

/**
 * Formats a percentage (e.g., 73.2% or -100.0%)
 */
export function formatPercent(value, decimals = 1) {
  if (value === undefined || value === null || isNaN(value)) return '0.0%';
  const num = Number(value);
  return `${num.toFixed(decimals)}%`;
}

/**
 * Formats an integer count
 */
export function formatCount(value) {
  if (value === undefined || value === null || isNaN(value)) return '0';
  return Number(value).toLocaleString('en-IN');
}

/**
 * Calculates all unit-economics metrics for a single row
 * 
 * Formulas:
 * 1. Delivered Orders = Math.round(Orders * (Delivery Rate % / 100))
 * 2. Total Spent (Ads) = Base Spent * 1.18 (18% GST applied)
 * 3. CPP (Cost Per Purchase) = Orders > 0 ? (Base Spent / Orders) : 0
 * 4. Total Product Cost (COGS) = Delivered Orders * Sourcing Cost (RTO units returned to inventory)
 * 5. Total Shipping Cost = Orders * Flat Shipping (Default: ₹63 flat)
 * 6. Remitted Revenue = Delivered Orders * Selling Price
 * 7. Razorpay / PG Fees:
 *    - Prepaid: (Orders * Selling Price) * 0.02 * 1.18 (2% + 18% GST)
 *    - COD: ₹0.00
 * 8. Net P&L = Remitted Revenue - (Total Spent Ads + Total Product Cost + Total Shipping + Razorpay Fees)
 * 9. ROI % = (Net P&L / Total Expenses) * 100 (Displays -100% if 0 orders with ad spend)
 */
export function computeRowMetrics(row, settings = {}) {
  const parseRateOrDefault = (val, fallback) => {
    if (val === undefined || val === null || val === '') return fallback;
    const num = Number(val);
    return Number.isFinite(num) ? num : fallback;
  };
  const adTaxRate = parseRateOrDefault(settings.default_ad_tax_rate, 0.18);
  const pgFeeRate = parseRateOrDefault(settings.default_pg_fee_rate, 0.02);
  const pgTaxRate = parseRateOrDefault(settings.default_pg_tax_rate, 0.18);
  const defaultShipping = parseRateOrDefault(settings.default_shipping_cost, 63);

  const orders = Number(row.orders) || 0;
  const delRate = Number(row.del_rate) || 0;
  const spentBase = Number(row.spent_base) || 0;
  const sourcingCost = Number(row.sourcing_cost) || 0;
  const sellingPrice = Number(row.selling_price) || 0;
  const shippingCost = row.shipping_cost !== undefined && row.shipping_cost !== null ? Number(row.shipping_cost) : defaultShipping;
  const isPrepaid = (row.payment_mode || '').toUpperCase() === 'PREPAID';

  // 1. Delivered Orders
  const deliveredOrders = Math.round(orders * (delRate / 100));

  // 2. Total Spent (Ads) = Base Spent * 1.18
  const totalSpentAds = Number((spentBase * (1 + adTaxRate)).toFixed(2));

  // 3. CPP = Orders > 0 ? (Base Spent / Orders) : 0
  const cpp = orders > 0 ? Number((spentBase / orders).toFixed(2)) : 0;

  // 4. Total Product Cost (COGS) = Delivered Orders * Sourcing Cost (RTO units returned to inventory)
  const productCostCogs = Number((deliveredOrders * sourcingCost).toFixed(2));

  // 5. Total Shipping Cost = Orders * Flat Shipping
  const totalShipping = Number((orders * shippingCost).toFixed(2));

  // 6. Remitted Revenue = Delivered Orders * Selling Price
  const remittedRevenue = Number((deliveredOrders * sellingPrice).toFixed(2));

  // 7. Razorpay / PG Fees
  const razorpayFees = isPrepaid ? Number(((orders * sellingPrice) * pgFeeRate * (1 + pgTaxRate)).toFixed(2)) : 0.00;

  // Total Expenses
  const totalExpenses = Number((totalSpentAds + productCostCogs + totalShipping + razorpayFees).toFixed(2));

  // 8. Net P&L
  const netPnL = Number((remittedRevenue - totalExpenses).toFixed(2));

  // 9. ROI %
  let roiPct = 0;
  if (totalExpenses > 0) {
    roiPct = Number(((netPnL / totalExpenses) * 100).toFixed(2));
  } else if (spentBase > 0 && orders === 0) {
    roiPct = -100.00;
  } else {
    roiPct = 0.00;
  }

  return {
    ...row,
    orders,
    del_rate: delRate,
    spent_base: spentBase,
    sourcing_cost: sourcingCost,
    selling_price: sellingPrice,
    shipping_cost: shippingCost,
    delivered_orders: deliveredOrders,
    total_spent_ads: totalSpentAds,
    cpp,
    product_cost_cogs: productCostCogs,
    total_shipping: totalShipping,
    remitted_revenue: remittedRevenue,
    razorpay_fees: razorpayFees,
    total_expenses: totalExpenses,
    net_pnl: netPnL,
    roi_pct: roiPct
  };
}

/**
 * Recomputes all rows and recalculates the running cumulative profit chronologically
 */
export function recalculateAllRows(rows, settings = {}) {
  if (!rows || !rows.length) return [];

  // Sort chronologically ascending to calculate cumulative sum accurately
  const sorted = [...rows].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.product_name !== b.product_name) return (a.product_name || '').localeCompare(b.product_name || '');
    return (a.payment_mode || '').localeCompare(b.payment_mode || '');
  });

  let runningCumulative = 0;
  return sorted.map(row => {
    const computed = computeRowMetrics(row, settings);
    runningCumulative += computed.net_pnl;
    computed.cumulative_profit = Number(runningCumulative.toFixed(2));
    return computed;
  });
}

/**
 * Computes high-level aggregated summary statistics across a set of computed rows
 */
export function computeSummaryMetrics(rows) {
  if (!rows || !rows.length) {
    return {
      grossRemittedRevenue: 0,
      totalSpentAds: 0,
      totalSpentBase: 0,
      totalOrders: 0,
      totalDeliveredOrders: 0,
      blendedDeliveryRate: 0,
      totalExpenses: 0,
      totalNetPnL: 0,
      overallRoi: 0,
      profitMargin: 0,
      totalProductCost: 0,
      totalShippingCost: 0,
      totalPgFees: 0,
      averageCpp: 0
    };
  }

  let grossRemittedRevenue = 0;
  let totalSpentAds = 0;
  let totalSpentBase = 0;
  let totalOrders = 0;
  let totalDeliveredOrders = 0;
  let totalExpenses = 0;
  let totalNetPnL = 0;
  let totalProductCost = 0;
  let totalShippingCost = 0;
  let totalPgFees = 0;

  for (const r of rows) {
    grossRemittedRevenue += Number(r.remitted_revenue) || 0;
    totalSpentAds += Number(r.total_spent_ads) || 0;
    totalSpentBase += Number(r.spent_base) || 0;
    totalOrders += Number(r.orders) || 0;
    totalDeliveredOrders += Number(r.delivered_orders) || 0;
    totalExpenses += Number(r.total_expenses) || 0;
    totalNetPnL += Number(r.net_pnl) || 0;
    totalProductCost += Number(r.product_cost_cogs) || 0;
    totalShippingCost += Number(r.total_shipping) || 0;
    totalPgFees += Number(r.razorpay_fees) || 0;
  }

  const blendedDeliveryRate = totalOrders > 0 ? (totalDeliveredOrders / totalOrders) * 100 : 0;
  const overallRoi = totalExpenses > 0 ? (totalNetPnL / totalExpenses) * 100 : (totalSpentAds > 0 ? -100 : 0);
  const profitMargin = grossRemittedRevenue > 0 ? (totalNetPnL / grossRemittedRevenue) * 100 : 0;
  const averageCpp = totalOrders > 0 ? totalSpentBase / totalOrders : 0;

  return {
    grossRemittedRevenue: Number(grossRemittedRevenue.toFixed(2)),
    totalSpentAds: Number(totalSpentAds.toFixed(2)),
    totalSpentBase: Number(totalSpentBase.toFixed(2)),
    totalOrders,
    totalDeliveredOrders,
    blendedDeliveryRate: Number(blendedDeliveryRate.toFixed(1)),
    totalExpenses: Number(totalExpenses.toFixed(2)),
    totalNetPnL: Number(totalNetPnL.toFixed(2)),
    overallRoi: Number(overallRoi.toFixed(2)),
    profitMargin: Number(profitMargin.toFixed(2)),
    totalProductCost: Number(totalProductCost.toFixed(2)),
    totalShippingCost: Number(totalShippingCost.toFixed(2)),
    totalPgFees: Number(totalPgFees.toFixed(2)),
    averageCpp: Number(averageCpp.toFixed(2))
  };
}

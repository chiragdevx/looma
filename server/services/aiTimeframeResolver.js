/**
 * LOOMA AI Timeframe & Semantic Query Resolver
 * 
 * Extracts temporal scope, channels, and product filters from natural language queries,
 * enabling dynamic on-the-fly execution against PostgreSQL so merchants never have to
 * manually select date pickers.
 */

import { resolveCanonicalDateRange, getKolkataTodayString } from '../utils/dateResolver.js';
import { getCanonicalIntelligenceData } from './intelligenceReadService.js';
import { getFulfillmentDashboard } from './fulfillmentReadService.js';

const fulfillmentChannels = new Map([
  ['fulfillment', 'Fulfillment (Overview)'],
  ['shiprocket', 'Shiprocket (Logistics)'],
  ['lorrigo', 'Lorrigo (Logistics)']
]);
const unavailable = 'Not Available';
const percent = value => value == null ? unavailable : `${value}%`;
const billingAmount = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2
});
const formatBillingAmount = value => Number.isFinite(value) ? billingAmount.format(value) : unavailable;

const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december'
];

const MONTH_SHORT = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec'
];

export function formatIndianCurrency(num) {
  if (num === null || num === undefined || isNaN(num)) return '₹0';
  const val = Math.round(Number(num));
  const isNeg = val < 0;
  const absStr = Math.abs(val).toString();
  if (absStr.length <= 3) {
    return `${isNeg ? '-' : ''}₹${absStr}`;
  }
  const last3 = absStr.slice(-3);
  const remaining = absStr.slice(0, -3);
  const formatted = remaining.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
  return `${isNeg ? '-' : ''}₹${formatted}`;
}

/**
 * Extracts channel scope intent from natural language query.
 */
export function extractChannelFromQuery(query = '') {
  if (!query || typeof query !== 'string') return null;
  const text = query.toLowerCase();
  const shiprocket = /\bshiprocket\b/.test(text) || text.includes('શિપરોકેટ');
  const lorrigo = /\blorr?igo\b/.test(text) || /લોરિગો|લોરિગૉ|લૉરિગો/.test(text);
  if (shiprocket && lorrigo) return 'fulfillment';
  if (shiprocket) return 'shiprocket';
  if (lorrigo) return 'lorrigo';
  if (/\b(shopify|store\s*sales|store\s*orders|commerce|placed\s*orders?|gmv|placed)\b/i.test(text)) return 'shopify';
  if (/\b(courier|shipping|delivery|logistics|freight|rto|ndr|fulfill?ment|awb|dispatch)\b/i.test(text) || /ડિલિવરી|કુરિયર/.test(text)) return 'fulfillment';
  if (/\b(meta|facebook|fb|instagram|insta|ads?|roas|cpc|ctr|marketing|ad\s*spend)\b/i.test(text)) return 'marketing';
  return null;
}

/**
 * Parses natural language query to extract timeframe intent.
 * Returns null if no specific timeframe is detected.
 */
export function extractTimeframeFromQuery(query = '') {
  if (!query || typeof query !== 'string') return null;
  const text = query.toLowerCase().trim();

  // 1. Comparison detection ("vs", "versus", "compared to", "compare ... and")
  const vsMatch = text.match(/(?:compare\s+)?(.+?)\s+(?:vs\.?|versus|compared\s+to)\s+(.+)/i);
  if (vsMatch) {
    const partA = extractSingleTimeframe(vsMatch[1].trim());
    const partB = extractSingleTimeframe(vsMatch[2].trim());
    if (partA && partB) {
      return {
        isComparison: true,
        periodA: partA,
        periodB: partB,
        label: `${partA.label} vs ${partB.label}`
      };
    }
  }

  // 2. Single timeframe detection
  return extractSingleTimeframe(text);
}

function extractSingleTimeframe(text) {
  const todayStr = getKolkataTodayString();
  const [currentYear, currentMonthNum] = todayStr.split('-').map(Number);

  // Today
  if (/\b(today|aaj)\b/i.test(text) && !/\b(yesterday|last)\b/i.test(text)) {
    return { preset: 'today', label: 'Today', startDate: todayStr, endDate: todayStr };
  }

  // Yesterday
  if (/\b(yesterday|kal|yday)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'yesterday' });
    return { preset: 'yesterday', label: 'Yesterday', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // Today & Yesterday
  if (/\b(today\s+(?:and|&)\s+yesterday|yesterday\s+(?:and|&)\s+today)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'todayyesterday' });
    return { preset: 'todayyesterday', label: 'Today & Yesterday', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // Last 7 Days / Past Week / 7 Days / 7d / Last Week
  if (/\b(last\s*7\s*d(?:ays?)?|past\s*7\s*d(?:ays?)?|7\s*days?|7\s*d|past\s*week|last\s*week|previous\s*week)\b/i.test(text)) {
    const isExactLastWeek = /\b(last\s*week|previous\s*week)\b/i.test(text);
    const preset = isExactLastWeek ? 'lastweek' : 'last_7_days';
    const canonical = resolveCanonicalDateRange({ preset });
    return {
      preset,
      label: isExactLastWeek ? 'Last Week (Mon-Sun)' : 'Last 7 Days',
      startDate: canonical.cleanStart,
      endDate: canonical.cleanEnd
    };
  }

  // This Week
  if (/\b(this\s*week|current\s*week)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'thisweek' });
    return { preset: 'thisweek', label: 'This Week', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // Last 14 Days / 2 Weeks / 14d
  if (/\b(last\s*14\s*d(?:ays?)?|past\s*14\s*d(?:ays?)?|14\s*days?|14\s*d|last\s*2\s*weeks?|past\s*2\s*weeks?)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'last_14_days' });
    return { preset: 'last_14_days', label: 'Last 14 Days', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // Last 28 Days / 4 Weeks
  if (/\b(last\s*28\s*d(?:ays?)?|past\s*28\s*d(?:ays?)?|28\s*days?|28\s*d|last\s*4\s*weeks?)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'last_28_days' });
    return { preset: 'last_28_days', label: 'Last 28 Days', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // Last 30 Days / 30d
  if (/\b(last\s*30\s*d(?:ays?)?|past\s*30\s*d(?:ays?)?|30\s*days?|30\s*d)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'last_30_days' });
    return { preset: 'last_30_days', label: 'Last 30 Days', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // This Month
  if (/\b(this\s*month|current\s*month|mtd)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'thismonth' });
    return { preset: 'thismonth', label: 'This Month', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // Last Month
  if (/\b(last\s*month|previous\s*month|past\s*month)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'lastmonth' });
    return { preset: 'lastmonth', label: 'Last Month', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // Last 60 Days / 60d
  if (/\b(last\s*60\s*d(?:ays?)?|past\s*60\s*d(?:ays?)?|60\s*days?|60\s*d)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'custom', startDate: getDateDaysAgo(60), endDate: todayStr });
    return { preset: 'custom', label: 'Last 60 Days', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // Last 90 Days / Past Quarter / 90d
  if (/\b(last\s*90\s*d(?:ays?)?|past\s*90\s*d(?:ays?)?|90\s*days?|90\s*d|last\s*quarter|past\s*quarter)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'last_90_days' });
    return { preset: 'last_90_days', label: 'Last 90 Days', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // All time / Lifetime / Overall
  if (/\b(all\s*time|lifetime|overall|since\s*(?:the\s*)?beginning|full\s*period)\b/i.test(text)) {
    const canonical = resolveCanonicalDateRange({ preset: 'all' });
    return { preset: 'all', label: 'All Time (Lifetime)', startDate: canonical.cleanStart, endDate: canonical.cleanEnd };
  }

  // Dynamic "last N days" (e.g. "last 10 days", "past 45 days", "last 20 days")
  const customDaysMatch = text.match(/\b(?:last|past)\s+(\d{1,3})\s*d(?:ays?)?\b/i);
  if (customDaysMatch) {
    const days = parseInt(customDaysMatch[1], 10);
    if (days > 0 && days <= 365) {
      const s = getDateDaysAgo(days);
      return { preset: 'custom', label: `Last ${days} Days`, startDate: s, endDate: todayStr };
    }
  }

  // Specific Named Months (e.g., "in August", "for July", "August 2026", "July performance")
  for (let i = 0; i < 12; i++) {
    const full = MONTH_NAMES[i];
    const short = MONTH_SHORT[i];
    const monthRegex = new RegExp(`\\b(${full}|${short})(?:\\s+(\\d{4}))?\\b`, 'i');
    const mMatch = text.match(monthRegex);
    if (mMatch) {
      const year = mMatch[2] ? parseInt(mMatch[2], 10) : (i + 1 > currentMonthNum ? currentYear - 1 : currentYear);
      const mStr = String(i + 1).padStart(2, '0');
      const startOfMonth = `${year}-${mStr}-01`;
      const lastDay = new Date(Date.UTC(year, i + 1, 0)).getUTCDate();
      const endOfMonth = `${year}-${mStr}-${String(lastDay).padStart(2, '0')}`;
      const capitalized = full.charAt(0).toUpperCase() + full.slice(1);
      return {
        preset: 'custom',
        label: `${capitalized} ${year}`,
        startDate: startOfMonth,
        endDate: endOfMonth
      };
    }
  }

  return null;
}

function getDateDaysAgo(n) {
  const todayStr = getKolkataTodayString();
  const [y, m, d] = todayStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() - n);
  return date.toISOString().split('T')[0];
}

/**
 * Builds an enriched, mathematically grounded context snapshot directly from PostgreSQL
 * scoped by channel and requested timeframe.
 */
export async function buildDynamicContextSnapshot({
  tenantId,
  timeframe,
  channel = 'all',
  productId = 'ALL',
  paymentMode
}) {
  const { preset, startDate, endDate, includeToday, label } = timeframe;

  const cleanProd = String(productId || '').trim().toLowerCase();
  const normalizedProductId = (!productId || ['all', 'all products', 'prod_all', 'undefined', 'null'].includes(cleanProd)) ? 'ALL' : String(productId).trim();

  const selection = { tenantId, preset, startDate, endDate, includeToday, productId: normalizedProductId, paymentMode };
  const normChan = extractChannelFromQuery(channel) ?? String(channel || 'all').toLowerCase();
  const fulfillmentChannel = fulfillmentChannels.get(normChan);
  if (fulfillmentChannel) {
    const provider = normChan === 'fulfillment' ? 'all' : normChan;
    const report = await getFulfillmentDashboard({ ...selection, provider });
    if (!report.legacy) {
      const range = resolveCanonicalDateRange(selection);
      return formatFulfillmentContext(report, fulfillmentChannel, normalizedProductId, label, range);
    }
  }

  const canonical = await getCanonicalIntelligenceData({
    ...selection, fulfillmentProvider: fulfillmentChannel ? 'shiprocket' : 'all'
  });

  const comm = canonical.commerce || {};
  const ov = canonical.overview || {};
  const livePortfolio = canonical.pnl?.liveActuals?.portfolio || {};
  const leaderboard = canonical.pnl?.liveActuals?.products || [];

  // --- 1. SHOPIFY COMMERCE CHANNEL ---
  if (normChan === 'shopify' || normChan.includes('shopify')) {
    const prods = (comm.productRanking || []).slice(0, 10).map(p => ({
      sku: p.sku || 'N/A',
      name: p.productName || p.name || p.sku,
      orders: p.orders || 0,
      units: p.units || 0,
      revenue: formatIndianCurrency(p.gmv || p.grossSales || p.revenue || 0),
      aov: formatIndianCurrency(p.aov || (p.orders ? (p.gmv / p.orders) : 0)),
      deliveryRate: 'Shopify Placed Orders',
      margin: 'N/A'
    }));

    return {
      dateRange: `${label} (${startDate || canonical.timeframe?.startDate} to ${endDate || canonical.timeframe?.endDate})`,
      mode: 'Shopify Commerce (Sales Truth - Live Dynamic Calculation)',
      selectedChannel: 'Shopify (Commerce)',
      selectedProduct: productId === 'ALL' ? 'All Products' : productId,
      isDynamicallyResolved: true,
      kpis: {
        'Total Orders Placed': comm.totalOrders ?? 0,
        'Gross Placed GMV': formatIndianCurrency(comm.grossSales ?? 0),
        'Total Units Placed': comm.totalUnits ?? 0,
        'Average Order Value (AOV)': formatIndianCurrency(comm.aov ?? 0),
        'COD Orders': `${comm.codOrders ?? 0} (${comm.codRatio ?? 0}%)`,
        'Prepaid Orders': `${comm.prepOrders ?? 0} (${comm.prepRatio ?? 0}%)`,
        'COD Placed GMV': formatIndianCurrency(comm.codGmv ?? 0),
        'Prepaid Placed GMV': formatIndianCurrency(comm.prepGmv ?? 0)
      },
      topProducts: prods,
      logisticsHealth: { 'Channel Focus': 'Direct Shopify Orders & Gross Sales' },
      alerts: comm.alerts || []
    };
  }

  // Use the original Shiprocket report for Shiprocket-only coverage.
  if (fulfillmentChannel) {
    const log = canonical.logistics?.selectedCohort || {};
    return {
      dateRange: `${label} (${startDate || canonical.timeframe?.startDate} to ${endDate || canonical.timeframe?.endDate})`,
      mode: 'Shiprocket Logistics (Fulfillment Truth - Live Dynamic Calculation)',
      selectedChannel: fulfillmentChannel,
      selectedProduct: productId === 'ALL' ? 'All Products' : productId,
      isDynamicallyResolved: true,
      kpis: {
        'Total Shipments Dispatched': log.cohortShipments ?? 0,
        'Delivered Shipments': log.deliveredShipments ?? 0,
        'Observed Delivery Rate': `${log.observedDeliveryRate ?? 0}%`,
        'RTO Shipments': `${log.rtoShipments ?? 0} (${log.rtoRate ?? 0}%)`,
        'NDR Exception Shipments': log.ndrShipments ?? 0,
        'Total Logistics Freight': formatIndianCurrency(log.totalFreight ?? 0)
      },
      topProducts: [],
      logisticsHealth: {
        'Delivery Rate': `${log.observedDeliveryRate ?? 0}%`,
        'RTO Rate': `${log.rtoRate ?? 0}%`,
        'NDR Shipments': log.ndrShipments ?? 0
      },
      alerts: []
    };
  }

  // --- 3. META ADS MARKETING CHANNEL ---
  if (normChan === 'marketing' || normChan.includes('meta')) {
    const mktSpend = livePortfolio.actualMetaSpend ?? ov.metaBaseSpend ?? 0;
    const roasVal = livePortfolio.actualRoas ?? null;
    return {
      dateRange: `${label} (${startDate || canonical.timeframe?.startDate} to ${endDate || canonical.timeframe?.endDate})`,
      mode: 'Meta Ads (Marketing Truth - Live Dynamic Calculation)',
      selectedChannel: 'Meta Ads (Marketing)',
      selectedProduct: productId === 'ALL' ? 'All Products' : productId,
      isDynamicallyResolved: true,
      kpis: {
        'Marketing Ad Spend': formatIndianCurrency(mktSpend),
        'Blended ROAS': roasVal !== null ? `${roasVal}x` : 'N/A'
      },
      topProducts: [],
      logisticsHealth: { 'Channel Focus': 'Advertising Attribution' },
      alerts: []
    };
  }

  // --- 4. UNIFIED ALL CHANNELS OVERVIEW ---
  const placedOrders = comm.totalOrders ?? livePortfolio.orderEventCounts?.placedOrders ?? ov.placedOrders ?? 0;
  const grossSales = comm.grossSales ?? ov.grossPlacedGmv ?? 0;
  const netRevenue = livePortfolio.actualNetRevenue ?? ov.deliveredRevenue ?? 0;
  const cogs = livePortfolio.netCogsActivity ?? ov.realizedCogs ?? 0;
  const freight = livePortfolio.actualLogistics ?? ov.shippingFreight ?? null;
  const adSpend = livePortfolio.actualMetaSpend ?? ov.metaBaseSpend ?? 0;
  const ebitda = livePortfolio.liveOperatingEbitda ?? ov.netPat ?? null;
  const marginPct = livePortfolio.liveOperatingMargin ?? ov.patMargin ?? null;
  const roasVal = livePortfolio.actualRoas ?? null;

  const delEvents = leaderboard.reduce((acc, p) => acc + Number(p.deliveredEvents || p.deliveredOrders || 0), 0);
  const rtoEvents = leaderboard.reduce((acc, p) => acc + Number(p.finalRtoEvents || p.rtoOrders || 0), 0);
  const termEvents = delEvents + rtoEvents;
  const observedDelRate = termEvents > 0 ? `${(delEvents / termEvents * 100).toFixed(1)}%` : 'N/A';
  const observedRtoRate = termEvents > 0 ? `${(rtoEvents / termEvents * 100).toFixed(1)}%` : 'N/A';

  // For top products in unified overview, use commerce product ranking if available
  let topProducts = [];
  if (comm.productRanking && comm.productRanking.length > 0) {
    topProducts = comm.productRanking.slice(0, 10).map(p => {
      const match = leaderboard.find(l => l.sku === p.sku);
      const del = match ? Number(match.deliveredEvents || match.deliveredOrders || 0) : 0;
      const rto = match ? Number(match.finalRtoEvents || match.rtoOrders || 0) : 0;
      const term = del + rto;
      const delRate = term > 0 ? `${((del / term) * 100).toFixed(1)}%` : 'Active Orders';
      return {
        sku: p.sku || 'N/A',
        name: p.productName || p.name || p.sku,
        orders: p.orders || 0,
        revenue: formatIndianCurrency(p.gmv || p.grossSales || 0),
        deliveryRate: delRate,
        margin: match?.liveOperatingMargin ? `${match.liveOperatingMargin}%` : 'N/A'
      };
    });
  } else {
    topProducts = leaderboard.slice(0, 10).map(p => ({
      sku: p.sku || 'N/A',
      name: p.productName || p.name || p.sku,
      orders: p.ordersReceived ?? p.orders ?? 0,
      revenue: formatIndianCurrency(p.actualNetRevenue ?? p.deliveredNetRevenue ?? 0),
      deliveryRate: 'N/A',
      margin: 'N/A'
    }));
  }

  return {
    dateRange: `${label} (${startDate || canonical.timeframe?.startDate} to ${endDate || canonical.timeframe?.endDate})`,
    mode: 'Live Actuals & Commerce (Unified Dynamic Calculation)',
    selectedChannel: 'All Channels (Unified)',
    selectedProduct: productId === 'ALL' ? 'All Products' : productId,
    isDynamicallyResolved: true,
    kpis: {
      'Orders Placed': placedOrders,
      'Gross Placed Sales': formatIndianCurrency(grossSales),
      'Net Delivered Revenue': formatIndianCurrency(netRevenue),
      'Landed Net COGS': formatIndianCurrency(cogs),
      'Logistics & Freight': freight == null ? unavailable : formatIndianCurrency(freight),
      'Marketing Ad Spend': formatIndianCurrency(adSpend),
      'Operating Net EBITDA': ebitda == null ? unavailable : formatIndianCurrency(ebitda),
      'Operating Margin %': marginPct !== null ? `${marginPct}%` : 'N/A',
      'Blended ROAS': roasVal !== null ? `${roasVal}x` : 'N/A'
    },
    topProducts,
    logisticsHealth: {
      'Delivery Rate': observedDelRate,
      'RTO Rate': observedRtoRate,
      'NDR Recovery Rate': canonical.overview?.ndrAssumption ? `${(canonical.overview.ndrAssumption * 100).toFixed(1)}%` : 'Data-driven'
    },
    alerts: canonical.overview?.alerts || []
  };
}

function formatFulfillmentContext(report, channel, productId, label, range) {
  const population = report.data?.sourcePopulation;
  const coverage = report.data?.coverage ?? report.coverage ?? [];
  const names = coverage.filter(source => source.available).map(source => source.name);
  const completeActivity = coverage.length > 0 && coverage.every(source => source.available);
  const eligible = (population?.deliveredOrders ?? 0) + (population?.returnedOrders ?? 0);
  const observedRate = completeActivity && eligible > 0
    ? Number((100 * population.deliveredOrders / eligible).toFixed(1))
    : null;
  const returnRate = completeActivity && eligible > 0
    ? Number((100 * population.returnedOrders / eligible).toFixed(1))
    : null;
  const freight = report.data?.freightCoverage === 'complete' ? population?.totalFreight : null;
  return {
    dateRange: `${label} (${range.cleanStart} to ${range.cleanEnd})`,
    mode: 'Fulfillment Truth',
    selectedChannel: channel,
    selectedProduct: productId === 'ALL' ? 'All Products' : productId,
    isDynamicallyResolved: true,
    kpis: {
      'Scoped Orders': population?.scopedOrders ?? unavailable,
      'Parcels With Tracking': population?.shipments ?? unavailable,
      'Delivered Orders': population?.deliveredOrders ?? unavailable,
      'Observed Delivery Rate': percent(observedRate),
      'Completed Return Orders': population?.returnedOrders ?? unavailable,
      'Return Orders In Progress': population?.activeRtoOrders ?? unavailable,
      'Delivery Exception Orders': population?.ndrOrders ?? unavailable,
      'Total Logistics Freight': formatBillingAmount(freight)
    },
    topProducts: [],
    logisticsHealth: {
      'Fulfillment Sources Read': names.length ? names.join(', ') : unavailable,
      'Fulfillment Activity Coverage': completeActivity ? 'Complete' : names.length ? 'Partial' : unavailable,
      'Courier Charge Coverage': freight == null ? unavailable : 'Verified',
      'Delivery Rate': percent(observedRate),
      'RTO Rate': percent(returnRate),
      'NDR Orders': population?.ndrOrders ?? unavailable
    },
    alerts: coverage.map(source => source.message).filter(Boolean)
  };
}

/**
 * Resolves the query context dynamically:
 * Checks current query message AND conversation history for timeframe & channel intent.
 */
export async function resolveQueryContext({
  tenantId,
  message,
  history = [],
  activeContext = {},
  channel = 'all',
  productId = 'ALL'
}) {
  // 1. Timeframe resolution: check current message, then check prior user turns in history
  let timeframe = extractTimeframeFromQuery(message);
  if (!timeframe && Array.isArray(history)) {
    for (let i = history.length - 1; i >= 0; i--) {
      const turn = history[i];
      if (turn?.role === 'user' && turn?.content) {
        const prevTf = extractTimeframeFromQuery(turn.content);
        if (prevTf) {
          timeframe = prevTf;
          break;
        }
      }
    }
  }

  // 2. Channel resolution: check current message, then history, then activeContext
  let resolvedChannel = extractChannelFromQuery(message);
  if (!resolvedChannel && Array.isArray(history)) {
    for (let i = history.length - 1; i >= 0; i--) {
      const turn = history[i];
      if (turn?.role === 'user' && turn?.content) {
        const prevCh = extractChannelFromQuery(turn.content);
        if (prevCh) {
          resolvedChannel = prevCh;
          break;
        }
      }
    }
  }
  if (!resolvedChannel) {
    resolvedChannel = extractChannelFromQuery(activeContext.selectedChannel || channel) ?? 'all';
  }

  // 3. Product resolution: normalize 'All Products' / 'ALL' / blank to 'ALL'
  const cleanProd = String(productId || activeContext.selectedProduct || '').trim().toLowerCase();
  const resolvedProductId = (!cleanProd || ['all', 'all products', 'prod_all', 'undefined', 'null'].includes(cleanProd)) ? 'ALL' : String(productId || activeContext.selectedProduct).trim();

  const reportFilters = activeContext.reportFilters ?? {};
  if (!timeframe && fulfillmentChannels.has(resolvedChannel)) {
    const { preset = 'last30d', startDate, endDate, includeToday } = reportFilters;
    timeframe = { preset, startDate, endDate, includeToday, label: reportFilters.preset ? 'Selected dates' : 'Last 30 Days' };
  }
  if (!timeframe) {
    return {
      context: activeContext,
      resolvedTimeframe: null,
      isDynamicallyResolved: false
    };
  }

  try {
    if (timeframe.isComparison) {
      const [snapA, snapB] = await Promise.all([
        buildDynamicContextSnapshot({ tenantId, timeframe: timeframe.periodA, channel: resolvedChannel, productId: resolvedProductId, paymentMode: reportFilters.paymentMode }),
        buildDynamicContextSnapshot({ tenantId, timeframe: timeframe.periodB, channel: resolvedChannel, productId: resolvedProductId, paymentMode: reportFilters.paymentMode })
      ]);

      return {
        context: {
          ...activeContext,
          isComparison: true,
          periodA: snapA,
          periodB: snapB,
          dateRange: `${timeframe.periodA.label} vs ${timeframe.periodB.label}`,
          mode: 'Live Actuals (Comparative Period Ledger)',
          isDynamicallyResolved: true,
          selectedChannel: snapA.selectedChannel,
          kpis: fulfillmentChannels.has(resolvedChannel) ? Object.fromEntries(
            [snapA, snapB].flatMap(snapshot => Object.entries(snapshot.kpis).map(([metric, value]) => [`${snapshot.dateRange} ${metric}`, value]))
          ) : {
            [`${timeframe.periodA.label} Revenue`]: snapA.kpis['Net Delivered Revenue'] || snapA.kpis['Gross Placed GMV'],
            [`${timeframe.periodB.label} Revenue`]: snapB.kpis['Net Delivered Revenue'] || snapB.kpis['Gross Placed GMV'],
            [`${timeframe.periodA.label} Orders`]: snapA.kpis['Total Orders Placed'] || snapA.kpis['Orders Placed'],
            [`${timeframe.periodB.label} Orders`]: snapB.kpis['Total Orders Placed'] || snapB.kpis['Orders Placed']
          },
          topProducts: snapA.topProducts,
          logisticsHealth: snapA.logisticsHealth,
          alerts: snapA.alerts
        },
        resolvedTimeframe: timeframe,
        isDynamicallyResolved: true
      };
    }

    const snapshot = await buildDynamicContextSnapshot({
      tenantId,
      timeframe,
      channel: resolvedChannel,
      productId: resolvedProductId,
      paymentMode: reportFilters.paymentMode
    });

    return {
      context: {
        ...activeContext,
        ...snapshot,
        isDynamicallyResolved: true
      },
      resolvedTimeframe: timeframe,
      isDynamicallyResolved: true
    };
  } catch (err) {
    console.warn('[aiTimeframeResolver] Failed to resolve dynamic timeframe context:', err.message);
    return {
      context: activeContext,
      resolvedTimeframe: timeframe,
      isDynamicallyResolved: false
    };
  }
}

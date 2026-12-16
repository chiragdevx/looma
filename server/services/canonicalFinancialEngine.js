import { queryAllAsync, queryOneAsync } from '../db/database.js';
import { resolveCostVersion, normalizeSku, getAllCostHistoryGrouped } from './costHistoryService.js';
import { resolveInsightAttribution, deduplicateMetaInsights } from './metaAdsService.js';
import { getShiprocketStoreScope, isShipmentInStoreScope } from './shiprocketDirectService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { FINANCIAL_PROVENANCE, GST_PROVENANCE, DATE_BASIS, createFinancialValue } from '../domain/financialClassification.js';
import { calculateProratedManualCost, manualCostProfitAmount } from '../domain/manualCostsContract.js';
import { classifyPaymentMode } from './paymentClassifierService.js';
import { reconcileFulfillmentActivity, verifyCommerceLineOutcomes } from './fulfillmentReadService.js';
import { readWorkspaceSettings } from './workspaceSettingsService.js';

const FINANCIAL_SETTING_KEYS = [
  'pg_fee_rate', 'default_pg_fee_rate', 'magic_checkout_fee_rate', 'default_magic_checkout_rate',
  'ndr_recovery_rate', 'ndr_recovery_mode', 'ndr_recovery_manual_rate',
  'default_gst_slab', 'default_shipping_cost', 'default_ad_tax_rate', 'default_pg_tax_rate'
];

/**
 * Whitelist of known payment gateways for canonical classification
 */
const KNOWN_COD_GATEWAYS = new Set([
  'cod',
  'cash on delivery',
  'cash_on_delivery',
  'manual_cod',
  'cash'
]);

const KNOWN_PREPAID_GATEWAYS = new Set([
  'razorpay',
  'phonepe',
  'paytm',
  'stripe',
  'online',
  'prepaid',
  'credit_card',
  'debit_card',
  'upi',
  'netbanking',
  'cashfree',
  'ccavenue',
  'billdesk',
  'payu',
  'instamojo',
  'gpay',
  'pay_via_upi',
  'simpl'
]);

/**
 * Retrieves dynamic tenant financial configuration from database settings.
 * Fails closed: returns null for unconfigured values (never assumes universal defaults).
 */
export async function getTenantFinancialConfig(tenantId, { settingsOnly = false } = {}) {
  const cleanTenant = (tenantId && typeof tenantId === 'string') ? tenantId.trim() : null;
  const config = {
    pgFeeRate: null,
    magicCheckoutFeeRate: null,
    ndrRecoveryRate: null,
    defaultGstSlab: null,
    defaultShippingCost: null,
    defaultAdTaxRate: null,
    defaultPgTaxRate: null
  };
  try {
    const [stored, costRules] = await Promise.all([
      cleanTenant
        ? readWorkspaceSettings(cleanTenant, FINANCIAL_SETTING_KEYS)
        : queryAllAsync(`SELECT key, value FROM settings WHERE key IN (${FINANCIAL_SETTING_KEYS.map(() => '?').join(', ')})`, FINANCIAL_SETTING_KEYS)
          .then(rows => Object.fromEntries(rows.map(row => [row.key, row.value]))),
      cleanTenant && !settingsOnly
        ? queryAllAsync(`SELECT name, rule_type, rate_percent, is_active FROM financial_cost_rules
                           WHERE tenant_id = ? AND (is_active IS NOT FALSE) AND source_provider NOT IN ('LORRIGO', 'FULFILLMENT')`,
          [cleanTenant]).catch(() => [])
        : []
    ]);

    // 1. Check dynamic financial_cost_rules first
    for (const cr of costRules) {
      if (cr.rate_percent == null) continue;
      const nameLower = (cr.name || '').toLowerCase();
      if (nameLower.includes('payment gateway') || nameLower.includes('pg fee') || nameLower.includes('prepaid gateway')) {
        config.pgFeeRate = Number(cr.rate_percent) / 100;
      } else if (nameLower.includes('magic') || nameLower.includes('fast checkout')) {
        config.magicCheckoutFeeRate = Number(cr.rate_percent) / 100;
      }
    }

    // 2. Fallback to settings table if not resolved from financial_cost_rules
    if (config.pgFeeRate === null) {
      const pgVal = stored.pg_fee_rate ?? stored.default_pg_fee_rate;
      if (pgVal !== undefined && pgVal !== null && !isNaN(Number(pgVal))) config.pgFeeRate = Number(pgVal);
    }

    if (config.magicCheckoutFeeRate === null) {
      const magicVal = stored.magic_checkout_fee_rate ?? stored.default_magic_checkout_rate;
      if (magicVal !== undefined && magicVal !== null && !isNaN(Number(magicVal))) config.magicCheckoutFeeRate = Number(magicVal);
    }

    const ndrVal = stored.ndr_recovery_mode === 'AUTO' ? null : stored.ndr_recovery_manual_rate ?? stored.ndr_recovery_rate;
    if (ndrVal !== undefined && ndrVal !== null && !isNaN(Number(ndrVal))) config.ndrRecoveryRate = Number(ndrVal);

    const gstVal = stored.default_gst_slab;
    if (gstVal !== undefined && gstVal !== null && !isNaN(Number(gstVal))) config.defaultGstSlab = Number(gstVal);

    const shipVal = stored.default_shipping_cost;
    if (shipVal !== undefined && shipVal !== null && !isNaN(Number(shipVal))) config.defaultShippingCost = Number(shipVal);

    const adTaxVal = stored.default_ad_tax_rate;
    if (adTaxVal !== undefined && adTaxVal !== null && !isNaN(Number(adTaxVal))) config.defaultAdTaxRate = Number(adTaxVal);

    const pgTaxVal = stored.default_pg_tax_rate;
    if (pgTaxVal !== undefined && pgTaxVal !== null && !isNaN(Number(pgTaxVal))) config.defaultPgTaxRate = Number(pgTaxVal);

    return config;
  } catch (err) {
    return {
      pgFeeRate: null,
      magicCheckoutFeeRate: null,
      ndrRecoveryRate: null,
      defaultGstSlab: null,
      defaultShippingCost: null,
      defaultAdTaxRate: null,
      defaultPgTaxRate: null
    };
  }
}

/**
 * Resolves payment mode into strict canonical enum: 'COD' | 'Prepaid' | 'UNKNOWN'
 * Priority 1: Tag-based classification on order tags (via canonical classifyPaymentMode)
 * Priority 2: Scoped matched Shiprocket immutable payment_mode
 * Priority 3: Explicit gateway string whitelist
 * Never uses financial_status.
 */
export function resolveCanonicalPaymentMode(shiprocketPaymentMode, shopifyGateway, orderTagsOrOrder = null, tenantPaymentRule = null) {
  // 1. Order tags if provided
  if (orderTagsOrOrder) {
    const orderObj = typeof orderTagsOrOrder === 'object' 
      ? orderTagsOrOrder 
      : { tags: orderTagsOrOrder, payment_gateway: shopifyGateway };
    const mode = classifyPaymentMode(orderObj, tenantPaymentRule);
    if (mode === 'COD') return 'COD';
    if (mode === 'PREPAID') return 'Prepaid';
  }

  // 2. Shopify Payment Gateway is the primary Source of Truth (never financial_status)
  const sh = String(shopifyGateway || '').trim().toLowerCase();
  if (sh) {
    if (KNOWN_COD_GATEWAYS.has(sh) || sh.includes('cash on delivery') || sh.includes('cod')) {
      return 'COD';
    }
    for (const known of KNOWN_PREPAID_GATEWAYS) {
      if (sh.includes(known)) return 'Prepaid';
    }
  }

  // 3. Shiprocket native payment_mode fallback when Shopify gateway is unavailable
  const srMode = String(shiprocketPaymentMode || '').trim().toUpperCase();
  if (srMode === 'COD' || srMode === 'CASH ON DELIVERY') return 'COD';
  if (srMode === 'PREPAID' || srMode === 'PAID' || srMode === 'ONLINE') return 'Prepaid';

  return 'UNKNOWN';
}

/**
 * Resolves Payment Gateway Fee Eligibility
 * Returns 'ELIGIBLE' | 'NOT_ELIGIBLE' | 'UNKNOWN'
 */
export function resolvePgEligibility(shopifyGateway, canonicalPaymentMode) {
  if (canonicalPaymentMode === 'COD') return 'NOT_ELIGIBLE';

  const sh = String(shopifyGateway || '').trim().toLowerCase();
  if (!sh) return 'UNKNOWN';

  for (const known of KNOWN_PREPAID_GATEWAYS) {
    if (sh.includes(known)) return 'ELIGIBLE';
  }

  if (KNOWN_COD_GATEWAYS.has(sh)) return 'NOT_ELIGIBLE';

  return 'UNKNOWN';
}

/**
 * Resolves Line-Level / SKU-Level Fulfillment Status from Shiprocket shipments.
 * Matches shipment items to SKU when available.
 * If mapping is ambiguous or unsupported, returns 'PARTIAL_OR_AMBIGUOUS_FULFILLMENT' (never realizes unproven revenue).
 */
export function resolveLineShipmentStatus(orderShipments = [], lineSku = null, isSingleLineOrder = false) {
  if (!orderShipments || orderShipments.length === 0) {
    return {
      status: 'AWAITING_DISPATCH',
      isDelivered: false,
      isRto: false,
      isTransit: false,
      isNdr: false,
      isAwaiting: true,
      isAmbiguous: false
    };
  }

  const normSku = lineSku ? normalizeSku(lineSku) : null;
  const skuShipments = normSku 
    ? orderShipments.filter(s => normalizeSku(s.sku) === normSku) 
    : [];

  // 1. Direct SKU-matched shipments
  if (skuShipments.length > 0) {
    let deliveredCount = 0;
    let rtoCount = 0;
    let ndrCount = 0;
    let transitCount = 0;

    for (const s of skuShipments) {
      const st = String(s.status || '').toUpperCase().trim();
      if (st.includes('DELIVERED') && !st.includes('RTO')) deliveredCount++;
      else if (st.includes('RTO') || st.includes('RETURN')) rtoCount++;
      else if (st.includes('NDR') || st.includes('UNDELIVERED')) ndrCount++;
      else if (st.includes('TRANSIT') || st.includes('SHIPPED') || st.includes('PICK') || st.includes('MANIFEST') || st.includes('OUT FOR DELIVERY')) transitCount++;
    }

    if (deliveredCount === skuShipments.length) {
      return { status: 'DELIVERED', isDelivered: true, isRto: false, isTransit: false, isNdr: false, isAwaiting: false, isAmbiguous: false };
    }
    if (rtoCount === skuShipments.length) {
      return { status: 'RTO', isDelivered: false, isRto: true, isTransit: false, isNdr: false, isAwaiting: false, isAmbiguous: false };
    }
    if (ndrCount > 0) {
      return { status: 'NDR', isDelivered: false, isRto: false, isTransit: false, isNdr: true, isAwaiting: false, isAmbiguous: false };
    }
    if (transitCount > 0) {
      return { status: 'IN_TRANSIT', isDelivered: false, isRto: false, isTransit: true, isNdr: false, isAwaiting: false, isAmbiguous: false };
    }
    return { status: 'PARTIAL_OR_AMBIGUOUS_FULFILLMENT', isDelivered: false, isRto: false, isTransit: false, isNdr: false, isAwaiting: false, isAmbiguous: true };
  }

  // 2. Order has exactly 1 shipment covering all items in the order ONLY IF proven single-line or SKU match
  if (orderShipments.length === 1) {
    const singleShipment = orderShipments[0];
    const sSku = singleShipment.sku ? normalizeSku(singleShipment.sku) : null;
    
    // If order has multiple lines and the shipment SKU doesn't match this line's SKU, do not assume coverage
    if (!isSingleLineOrder && normSku && sSku && sSku !== normSku) {
      return { status: 'PARTIAL_OR_AMBIGUOUS_FULFILLMENT', isDelivered: false, isRto: false, isTransit: false, isNdr: false, isAwaiting: false, isAmbiguous: true };
    }

    const st = String(singleShipment.status || '').toUpperCase().trim();
    if (st.includes('DELIVERED') && !st.includes('RTO')) {
      return { status: 'DELIVERED', isDelivered: true, isRto: false, isTransit: false, isNdr: false, isAwaiting: false, isAmbiguous: false };
    }
    if (st.includes('RTO') || st.includes('RETURN')) {
      return { status: 'RTO', isDelivered: false, isRto: true, isTransit: false, isNdr: false, isAwaiting: false, isAmbiguous: false };
    }
    if (st.includes('NDR') || st.includes('UNDELIVERED')) {
      return { status: 'NDR', isDelivered: false, isRto: false, isTransit: false, isNdr: true, isAwaiting: false, isAmbiguous: false };
    }
    if (st.includes('TRANSIT') || st.includes('SHIPPED') || st.includes('PICK') || st.includes('MANIFEST') || st.includes('OUT FOR DELIVERY')) {
      return { status: 'IN_TRANSIT', isDelivered: false, isRto: false, isTransit: true, isNdr: false, isAwaiting: false, isAmbiguous: false };
    }
    return { status: 'AWAITING_DISPATCH', isDelivered: false, isRto: false, isTransit: false, isNdr: false, isAwaiting: true, isAmbiguous: false };
  }

  // 3. Multiple shipments in order without explicit SKU match -> Ambiguous partial fulfillment
  return { status: 'PARTIAL_OR_AMBIGUOUS_FULFILLMENT', isDelivered: false, isRto: false, isTransit: false, isNdr: false, isAwaiting: false, isAmbiguous: true };
}

/**
 * Resolves Order-Level Fulfillment Status for portfolio/order-level operational reporting
 */
export function resolveOrderShipmentStatus(orderShipments = []) {
  if (!orderShipments || orderShipments.length === 0) {
    return { status: 'UNFULFILLED', isDelivered: false, isRto: false, isNdr: false, isTransit: false, isPartial: false };
  }

  let deliveredCount = 0;
  let rtoCount = 0;
  let ndrCount = 0;
  let transitCount = 0;

  for (const s of orderShipments) {
    const st = String(s.status || '').toUpperCase().trim();
    if (st.includes('DELIVERED') && !st.includes('RTO')) deliveredCount++;
    else if (st.includes('RTO') || st.includes('RETURN')) rtoCount++;
    else if (st.includes('NDR') || st.includes('UNDELIVERED')) ndrCount++;
    else if (st.includes('TRANSIT') || st.includes('SHIPPED') || st.includes('PICK') || st.includes('MANIFEST') || st.includes('OUT FOR DELIVERY')) transitCount++;
  }

  if (deliveredCount === orderShipments.length) {
    return { status: 'DELIVERED_FULL', isDelivered: true, isRto: false, isNdr: false, isTransit: false, isPartial: false };
  }
  if (rtoCount === orderShipments.length) {
    return { status: 'RTO_FULL', isDelivered: false, isRto: true, isNdr: false, isTransit: false, isPartial: false };
  }
  if (deliveredCount > 0) {
    return { status: 'PARTIAL', isDelivered: false, isRto: false, isNdr: false, isTransit: false, isPartial: true };
  }
  if (ndrCount > 0) {
    return { status: 'ACTIVE', isDelivered: false, isRto: false, isNdr: true, isTransit: false, isPartial: false };
  }
  if (transitCount > 0) {
    return { status: 'ACTIVE', isDelivered: false, isRto: false, isNdr: false, isTransit: true, isPartial: false };
  }

  return { status: 'UNFULFILLED', isDelivered: false, isRto: false, isNdr: false, isTransit: false, isPartial: false };
}

/**
 * Computes rolling 30-day baseline historical delivery rates per SKU and payment mode.
 * Sample Grain: Distinct Shopify Order × SKU × Payment Mode terminal outcomes.
 * Strictly enforces >= 50 completed terminal outcomes threshold.
 * Excludes ambiguous fulfillment from terminal denominator.
 * ZERO invented fallbacks. If < 50, returns null (INSUFFICIENT_HISTORY).
 */
export async function computeHistoricalDeliveryBaselines(asOfDate = null) {
  const endDate = (asOfDate && asOfDate !== 'All' && asOfDate !== 'all' && asOfDate !== 'undefined') 
    ? asOfDate 
    : new Date().toISOString().split('T')[0];
  const d = new Date(endDate);
  d.setDate(d.getDate() - 30);
  const startDate = d.toISOString().split('T')[0];

  const storeScope = await getShiprocketStoreScope();
  const rawLedgers = await queryAllAsync(
    `SELECT * FROM shiprocket_ledger WHERE order_date >= ? AND order_date <= ?`,
    [startDate, endDate]
  );
  const scopedLedgers = rawLedgers.filter(l => isShipmentInStoreScope(l, storeScope));

  const allShopifyOrders = await queryAllAsync(
    `SELECT shopify_order_id, id, sku, payment_gateway, date, created_at FROM shopify_orders`
  );

  // Group Shopify lines by distinct order ID
  const shopifyOrderMap = new Map(); // orderId -> { skus: Set<sku>, gateway }
  for (const o of allShopifyOrders) {
    const rawOrd = String(o.shopify_order_id || o.id || '').trim();
    if (!rawOrd) continue;
    if (!shopifyOrderMap.has(rawOrd)) {
      shopifyOrderMap.set(rawOrd, {
        orderId: rawOrd,
        skus: new Set(),
        gateway: o.payment_gateway
      });
    }
    shopifyOrderMap.get(rawOrd).skus.add(String(o.sku || 'UNKNOWN').trim().toUpperCase());
  }

  // Group Shiprocket shipments by order ID
  const srOrderShipmentMap = new Map(); // orderId -> shipments[]
  for (const l of scopedLedgers) {
    const rawOrd = String(l.order_id || l.channel_order_id || '').trim();
    if (!rawOrd) continue;
    if (!srOrderShipmentMap.has(rawOrd)) srOrderShipmentMap.set(rawOrd, []);
    srOrderShipmentMap.get(rawOrd).push(l);

    const norm = rawOrd.replace(/^#/, '');
    if (!srOrderShipmentMap.has(norm)) srOrderShipmentMap.set(norm, []);
    srOrderShipmentMap.get(norm).push(l);
  }

  // Sample Grain: Distinct (Shopify Order × SKU × Payment Mode) for SKU baseline
  // Sample Grain: Distinct (Shopify Order × Payment Mode) for Portfolio fallback baseline
  const skuStats = new Map();
  const portfolioStats = {
    COD: { delivered: 0, rto: 0, total: 0 },
    Prepaid: { delivered: 0, rto: 0, total: 0 },
    UNKNOWN: { delivered: 0, rto: 0, total: 0 }
  };

  const processedOrderSkuPairs = new Set();
  const processedPortfolioOrders = new Set();

  for (const [orderId, ordInfo] of shopifyOrderMap.entries()) {
    const shipments = srOrderShipmentMap.get(orderId) || srOrderShipmentMap.get(orderId.replace(/^#/, '')) || [];
    if (shipments.length === 0) continue;

    const paymentMode = resolveCanonicalPaymentMode(shipments[0]?.payment_mode, ordInfo.gateway);
    const isSingleLine = ordInfo.skus.size === 1;

    // 1. Portfolio baseline grain: Distinct Shopify Order x Payment Mode (Never multiplied by SKU count)
    if (!processedPortfolioOrders.has(orderId)) {
      processedPortfolioOrders.add(orderId);
      const orderFulfillment = resolveOrderShipmentStatus(shipments);
      if (portfolioStats[paymentMode] && (orderFulfillment.isDelivered || orderFulfillment.isRto)) {
        portfolioStats[paymentMode].total += 1;
        if (orderFulfillment.isDelivered) portfolioStats[paymentMode].delivered += 1;
        else if (orderFulfillment.isRto) portfolioStats[paymentMode].rto += 1;
      }
    }

    // 2. Product baseline grain: Distinct Shopify Order x SKU x Payment Mode
    for (const sku of ordInfo.skus) {
      const pairKey = `${orderId}__${sku}`;
      if (processedOrderSkuPairs.has(pairKey)) continue;
      processedOrderSkuPairs.add(pairKey);

      // Line-specific fulfillment outcome
      const lineFulfillment = resolveLineShipmentStatus(shipments, sku, isSingleLine);

      // Ambiguous and unresolved outcomes DO NOT enter terminal denominator
      if (lineFulfillment.isAmbiguous || (!lineFulfillment.isDelivered && !lineFulfillment.isRto)) {
        continue;
      }

      const groupKey = `${sku}__${paymentMode}`;
      if (!skuStats.has(groupKey)) {
        skuStats.set(groupKey, { delivered: 0, rto: 0, total: 0 });
      }
      const st = skuStats.get(groupKey);
      st.total += 1;
      if (lineFulfillment.isDelivered) st.delivered += 1;
      else if (lineFulfillment.isRto) st.rto += 1;
    }
  }

  // Portfolio baseline rates (strictly requires >= 50 completed samples, otherwise null)
  const portfolioRates = {
    COD: (portfolioStats.COD.total >= 50 && portfolioStats.COD.total > 0)
      ? Number((portfolioStats.COD.delivered / portfolioStats.COD.total).toFixed(4))
      : null,
    Prepaid: (portfolioStats.Prepaid.total >= 50 && portfolioStats.Prepaid.total > 0)
      ? Number((portfolioStats.Prepaid.delivered / portfolioStats.Prepaid.total).toFixed(4))
      : null,
    UNKNOWN: (portfolioStats.UNKNOWN.total >= 50 && portfolioStats.UNKNOWN.total > 0)
      ? Number((portfolioStats.UNKNOWN.delivered / portfolioStats.UNKNOWN.total).toFixed(4))
      : null
  };

  const rates = {};
  const metadata = {};

  for (const [key, stats] of skuStats.entries()) {
    const [sku, mode] = key.split('__');
    const isProductReliable = stats.total >= 50;

    if (isProductReliable) {
      const rate = Number((stats.delivered / stats.total).toFixed(4));
      rates[key] = rate;
      metadata[key] = {
        rate,
        sampleSize: stats.total,
        deliveredCount: stats.delivered,
        rtoCount: stats.rto,
        source: 'PRODUCT_HISTORICAL_30D',
        status: 'SUFFICIENT_HISTORY',
        isFallback: false
      };
    } else {
      const portRate = portfolioRates[mode];
      if (portRate !== null && portRate !== undefined) {
        rates[key] = portRate;
        metadata[key] = {
          rate: portRate,
          sampleSize: stats.total,
          portfolioSampleSize: portfolioStats[mode].total,
          deliveredCount: stats.delivered,
          rtoCount: stats.rto,
          source: 'PORTFOLIO_FALLBACK',
          status: 'PORTFOLIO_FALLBACK',
          isFallback: true
        };
      } else {
        rates[key] = null; // ZERO INVENTED FALLBACK
        metadata[key] = {
          rate: null,
          sampleSize: stats.total,
          portfolioSampleSize: portfolioStats[mode]?.total || 0,
          deliveredCount: stats.delivered,
          rtoCount: stats.rto,
          source: 'INSUFFICIENT_HISTORY',
          status: 'INSUFFICIENT_HISTORY',
          isFallback: false
        };
      }
    }
  }

  return { rates, portfolioRates, metadata, portfolioStats };
}

/**
 * Builds the canonical commercial cohort from Shopify commercial orders.
 * RECONSTRUCTS FULL SHOPIFY ORDERS WITH ALL LINES BEFORE APPLYING PRODUCT VIEW FILTER.
 */
export async function buildCommercialCohort({
  preset,
  startDate,
  endDate,
  productId = null,
  paymentMode = null,
  financialConfig = null,
  tenantId = 'buddhaji',
  dateBasis = 'COHORT',
  fulfillmentActivity = null
} = {}) {
  const { cleanStart, cleanEnd, timezone } = resolveCanonicalDateRange({ preset, startDate, endDate });
  const products = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? ORDER BY name ASC', [tenantId]);
  const costHistoryMap = await getAllCostHistoryGrouped(tenantId);
  const storeScope = fulfillmentActivity ? null : await getShiprocketStoreScope(tenantId);
  const config = financialConfig || await getTenantFinancialConfig(tenantId);

  const targetSku = (productId && productId !== 'ALL' && productId !== 'all' && productId !== 'undefined' && productId !== 'null' && productId !== 'prod_all') 
    ? String(productId).trim().toUpperCase() 
    : null;
  const targetMode = (paymentMode && paymentMode !== 'ALL' && paymentMode !== 'all' && paymentMode !== 'undefined' && paymentMode !== 'null') 
    ? String(paymentMode).trim() 
    : null;

  // 1. Fetch the workspace's full commercial orders before applying product filters.
  let shopifySql = 'WHERE tenant_id = ? AND cancelled_at IS NULL';
  const shopifyParams = [tenantId];
  if (cleanStart) { shopifySql += ' AND date >= ?'; shopifyParams.push(cleanStart); }
  if (cleanEnd) { shopifySql += ' AND date <= ?'; shopifyParams.push(cleanEnd); }

  const rawShopifyLines = await queryAllAsync(
    `SELECT * FROM shopify_orders ${shopifySql} ORDER BY date DESC`, 
    shopifyParams
  );

  // 2. Preserve full order allocations even when the visible ledger is filtered.
  const matchedParcels = new Map();
  if (fulfillmentActivity) {
    const { cleanStart, cleanEnd } = fulfillmentActivity.filters;
    const cohort = reconcileFulfillmentActivity(fulfillmentActivity.records, rawShopifyLines, { cleanStart, cleanEnd });
    for (const parcel of cohort.packages) {
      if (!parcel.commerceOrder) continue;
      if (!matchedParcels.has(parcel.commerceOrder)) matchedParcels.set(parcel.commerceOrder, []);
      matchedParcels.get(parcel.commerceOrder).push(parcel);
    }
  }
  const hasFullFulfillmentCoverage = fulfillmentActivity?.coverage.every(source => source.available);
  const rawShiprocketLedgers = fulfillmentActivity ? [] : await queryAllAsync(
    'SELECT * FROM shiprocket_ledger WHERE tenant_id = ? ORDER BY order_date DESC', [tenantId]
  );
  const allScopedLedgers = rawShiprocketLedgers.filter(l => isShipmentInStoreScope(l, storeScope));

  // Map shipments by order ID
  const orderLedgerMap = new Map(); // orderId -> shipments[]
  for (const l of allScopedLedgers) {
    const rawOrd = String(l.order_id || l.channel_order_id || '').trim();
    if (!rawOrd) continue;
    if (!orderLedgerMap.has(rawOrd)) orderLedgerMap.set(rawOrd, []);
    orderLedgerMap.get(rawOrd).push(l);

    const norm = rawOrd.replace(/^#/, '');
    if (!orderLedgerMap.has(norm)) orderLedgerMap.set(norm, []);
    orderLedgerMap.get(norm).push(l);
  }

  const findShipments = orderId => fulfillmentActivity
    ? matchedParcels.get(orderId.replace(/^#/, '').toUpperCase()) ?? []
    : orderLedgerMap.get(orderId) || orderLedgerMap.get(orderId.replace(/^#/, '')) || [];

  // 3. Fetch Meta Insights
  let metaSql = "WHERE tenant_id = ? AND (campaign_name != 'Campaign' AND (adset_name IS NOT NULL OR adset_id IS NOT NULL))";
  const metaParams = [tenantId];
  if (cleanStart) { metaSql += ' AND date >= ?'; metaParams.push(cleanStart); }
  if (cleanEnd) { metaSql += ' AND date <= ?'; metaParams.push(cleanEnd); }

  const currentMetaInsights = await queryAllAsync(
    `SELECT * FROM meta_insights ${metaSql} ORDER BY date DESC`, 
    metaParams
  );

  let rawMetaBaseSpend = 0;
  let attributedMetaBaseSpend = 0;
  let unallocatedMetaBaseSpend = 0;
  let conflictMetaBaseSpend = 0;
  const productMetaSpendMap = new Map();
  const adTaxRate = config.defaultAdTaxRate ?? 0.18;
  // Blank merchant SKUs keep an internal key per catalog record.
  const productKey = product => normalizeSku(product.sku) || `variant:${product.id}`;
  const productById = new Map(products.map(product => [product.id, product]));

  const validMetaInsights = deduplicateMetaInsights(currentMetaInsights);
  for (const ins of validMetaInsights) {
    const spend = Number(ins.spend_base) || 0;
    rawMetaBaseSpend += spend;

    const attr = resolveInsightAttribution(ins, products);
    const attributedProduct = productById.get(attr.productId);
    const attributedKey = attributedProduct ? productKey(attributedProduct) : normalizeSku(attr.sku);
    if ((attr.matched || attr.status === 'ATTRIBUTED') && attributedKey) {
      attributedMetaBaseSpend += spend;
      if (!productMetaSpendMap.has(attributedKey)) {
        productMetaSpendMap.set(attributedKey, { baseSpend: 0, totalSpend: 0 });
      }
      const entry = productMetaSpendMap.get(attributedKey);
      entry.baseSpend += spend;
      entry.totalSpend += Number((spend * (1 + adTaxRate)).toFixed(2));
    } else if (attr.isConflict || attr.status === 'CONFLICT') {
      conflictMetaBaseSpend += spend;
    } else {
      unallocatedMetaBaseSpend += spend;
    }
  }

  // 4. Reconstruct FULL Shopify Orders (Grouping lines by order ID)
  const distinctShopifyOrders = new Map(); // orderId -> { orderId, lines: [], orderTotalGmv, createdAt, date, gateway }
  for (const line of rawShopifyLines) {
    const ordId = String(line.shopify_order_id || line.id || '').trim();
    if (!ordId) continue;
    if (!distinctShopifyOrders.has(ordId)) {
      distinctShopifyOrders.set(ordId, {
        orderId: ordId,
        lines: [],
        orderTotalGmv: 0,
        createdAt: line.created_at || line.date,
        date: line.date,
        gateway: line.payment_gateway
      });
    }
    const ord = distinctShopifyOrders.get(ordId);
    ord.lines.push(line);
    ord.orderTotalGmv += (Number(line.total_gmv) || 0);
  }

  // Map order-level logistics costs once per distinct Shopify order
  const distinctOrderShippingMap = new Map(); // orderId -> { totalFreight, baseFreight, courierGst }
  for (const [ordId] of distinctShopifyOrders.entries()) {
    const shipments = findShipments(ordId);
    if (fulfillmentActivity) {
      const available = hasFullFulfillmentCoverage && shipments.length > 0 && shipments.every(parcel =>
        parcel.awb && !parcel.needsProviderFreight && Number.isFinite(parcel.ledgerFreight) && Number.isFinite(parcel.ledgerGst)
      );
      const totalFreight = available ? shipments.reduce((sum, parcel) => sum + parcel.ledgerFreight, 0) : 0;
      const courierGst = available ? shipments.reduce((sum, parcel) => sum + parcel.ledgerGst, 0) : 0;
      distinctOrderShippingMap.set(ordId, { totalFreight, courierGst, baseFreight: totalFreight - courierGst, unverified: !available });
      continue;
    }
    let ordTotalFreight = 0;
    let ordCourierGst = 0;
    const seenAwbs = new Set();

    for (const s of shipments) {
      const awb = String(s.awb_code || s.id || '').trim();
      if (seenAwbs.has(awb)) continue;
      seenAwbs.add(awb);

      const tot = parseFloat(s.total_deductions) || 0.0;
      const gst = parseFloat(s.gst_deducted) || 0.0;
      ordTotalFreight += tot;
      ordCourierGst += gst;
    }

    distinctOrderShippingMap.set(ordId, {
      totalFreight: ordTotalFreight,
      courierGst: ordCourierGst,
      baseFreight: Math.max(0, ordTotalFreight - ordCourierGst)
    });
  }

  // 5. Initialize Product & Payment Mode Groups
  const groupedProducts = new Map();
  const allProductList = [...products];

  const productBySku = new Map(products.filter(p => normalizeSku(p.sku)).map(p => [normalizeSku(p.sku), p]));
  const resolveLineProduct = line => productById.get(line.product_id)
    || productBySku.get(normalizeSku(line.sku))
    || placeholderBySku.get(normalizeSku(line.sku) || 'UNKNOWN');

  // Include order lines that match no catalog variant or SKU as configuration-required placeholders
  const placeholderBySku = new Map();
  for (const line of rawShopifyLines) {
    if (productById.has(line.product_id) || productBySku.has(normalizeSku(line.sku))) continue;
    const lSku = normalizeSku(line.sku) || 'UNKNOWN';
    if (!placeholderBySku.has(lSku)) {
      placeholderBySku.set(lSku, allProductList[allProductList.push({
        id: `prod_${lSku.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
        sku: lSku,
        name: line.product_name || lSku,
        landed_cogs: null,
        product_gst_slab: null
      }) - 1]);
    }
  }

  for (const prod of allProductList) {
    const pSku = normalizeSku(prod.sku);
    for (const mode of ['COD', 'Prepaid', 'UNKNOWN']) {
      const groupKey = `${prod.id}__${mode}`;
      groupedProducts.set(groupKey, {
        product: prod,
        productId: prod.id,
        sku: pSku,
        productName: prod.name,
        paymentMode: mode,
        distinctPlacedOrderIds: new Set(),
        distinctDeliveredOrderIds: new Set(),
        distinctRtoOrderIds: new Set(),
        distinctNdrOrderIds: new Set(),
        distinctTransitOrderIds: new Set(),
        distinctAwaitingOrderIds: new Set(),
        placedOrders: 0,
        placedUnits: 0,
        placedGmv: 0,
        eligiblePrepaidPlacedGmv: 0,
        deliveredOrders: 0,
        deliveredUnits: 0,
        deliveredGmv: 0,
        refundedGmv: 0,
        prepaidRefundedGmv: 0,
        unresolvedLines: [], // [{ orderId, qty, lineGmv, unitCogs, status, orderCreatedAt }]
        ambiguousLines: [],  // [{ orderId, qty, lineGmv, unitCogs, status }]
        rtoOrders: 0,
        rtoUnits: 0,
        realizedCogs: 0,
        hasMissingHistoricalCogs: false,
        missingCogsUnits: 0,
        allocatedTotalShipping: 0,
        allocatedBaseShipping: 0,
        allocatedCourierGst: 0,
        allocatedCheckoutFee: 0,
        allocatedPgFee: 0,
        hasUnknownFeeRate: false,
        baseAdSpend: 0,
        totalAdSpend: 0
      });
    }
  }

  // 6. Iterate Orders & Allocate Economics Strictly from Full Order Normalization
  let portfolioPlacedGmv = 0;
  let portfolioEligiblePrepaidPlacedGmv = 0;
  let portfolioTotalBaseShipping = 0;
  let portfolioTotalCourierGst = 0;
  let portfolioTotalPgFee = 0;
  let portfolioTotalCheckoutFee = 0;
  const portfolioPlacedOrderIds = new Set();
  const portfolioDeliveredOrderIds = new Set();
  const portfolioRtoOrderIds = new Set();

  for (const [ordId, ord] of distinctShopifyOrders.entries()) {
    const shipments = findShipments(ordId);
    const providerOutcomes = fulfillmentActivity ? verifyCommerceLineOutcomes(ord.lines, shipments) : null;
    const canonicalMode = resolveCanonicalPaymentMode(shipments[0]?.payment ?? shipments[0]?.payment_mode, ord.gateway);
    const pgEligibility = resolvePgEligibility(ord.gateway, canonicalMode);
    const isPgEligible = pgEligibility === 'ELIGIBLE';

    portfolioPlacedOrderIds.add(ordId);
    portfolioPlacedGmv += ord.orderTotalGmv;
    if (isPgEligible) {
      portfolioEligiblePrepaidPlacedGmv += ord.orderTotalGmv;
    }

    const ordShipping = distinctOrderShippingMap.get(ordId) || { totalFreight: 0, baseFreight: 0, courierGst: 0 };
    portfolioTotalBaseShipping += ordShipping.baseFreight;
    portfolioTotalCourierGst += ordShipping.courierGst;


    if (providerOutcomes) {
      if (providerOutcomes.includes('DELIVERED')) portfolioDeliveredOrderIds.add(ordId);
      else if (providerOutcomes.every(status => status === 'FINAL_RTO')) portfolioRtoOrderIds.add(ordId);
    } else {
      const orderFulfillment = resolveOrderShipmentStatus(shipments);
      if (orderFulfillment.isDelivered) portfolioDeliveredOrderIds.add(ordId);
      else if (orderFulfillment.isRto) portfolioRtoOrderIds.add(ordId);
    }

    for (const [lineIndex, line] of ord.lines.entries()) {
      const lineSku = normalizeSku(line.sku) || 'UNKNOWN';
      const prod = resolveLineProduct(line);
      if (!prod) continue;

      const groupKey = `${prod.id}__${canonicalMode}`;
      const g = groupedProducts.get(groupKey);
      if (!g) continue;

      const lineGmv = Number(line.total_gmv) || 0;
      const lineRefund = Math.min(lineGmv, Math.max(0, Number(line.refunded_amount) || 0));
      const qty = (line.quantity != null) ? Math.max(1, parseInt(line.quantity, 10)) : 1;
      const ordCreated = ord.createdAt || ord.date;

      g.distinctPlacedOrderIds.add(ordId);
      g.placedUnits += qty;
      g.placedGmv += lineGmv;
      if (canonicalMode === 'Prepaid') g.prepaidRefundedGmv += lineRefund;
      if (isPgEligible) {
        g.eligiblePrepaidPlacedGmv += lineGmv;
      }

      // Proportional allocation of order-level costs (reconciles 100% back to full order)
      const lineWeight = ord.orderTotalGmv > 0 ? (lineGmv / ord.orderTotalGmv) : (1 / ord.lines.length);
      if (ordShipping.unverified) g.unverifiedFreight = true;
      g.allocatedTotalShipping += (ordShipping.totalFreight * lineWeight);
      g.allocatedBaseShipping += (ordShipping.baseFreight * lineWeight);
      g.allocatedCourierGst += (ordShipping.courierGst * lineWeight);
      // Fees use the product rate, else the workspace rate; an unknown rate stays unknown
      const checkoutRate = prod.magic_checkout_fee_rate ?? config.magicCheckoutFeeRate;
      const pgRate = prod.pg_fee_rate ?? config.pgFeeRate;
      const lineCheckoutFee = lineGmv === 0 ? 0 : checkoutRate == null ? null : lineGmv * Number(checkoutRate);
      const linePgFee = !isPgEligible || lineGmv === 0 ? 0 : pgRate == null ? null : lineGmv * Number(pgRate);
      if (lineCheckoutFee === null || linePgFee === null) g.hasUnknownFeeRate = true;
      g.allocatedCheckoutFee += lineCheckoutFee ?? 0;
      g.allocatedPgFee += linePgFee ?? 0;
      if (portfolioTotalCheckoutFee !== null) portfolioTotalCheckoutFee = lineCheckoutFee === null ? null : portfolioTotalCheckoutFee + lineCheckoutFee;
      if (portfolioTotalPgFee !== null) portfolioTotalPgFee = linePgFee === null ? null : portfolioTotalPgFee + linePgFee;

      // Effective Landed COGS lookup strictly anchored on order_created_at
      const skuVersions = costHistoryMap.get(normalizeSku(prod.sku) || prod.id) || [];
      const costVer = resolveCostVersion(ordCreated, skuVersions);

      let unitCogs = null;
      if (costVer && costVer.landed_cogs != null && !isNaN(parseFloat(costVer.landed_cogs))) {
        unitCogs = parseFloat(costVer.landed_cogs);
      } else if (g.product && g.product.landed_cogs != null && !isNaN(parseFloat(g.product.landed_cogs))) {
        unitCogs = parseFloat(g.product.landed_cogs);
      } else if (g.product && g.product.sourcing_cost != null && !isNaN(parseFloat(g.product.sourcing_cost))) {
        unitCogs = parseFloat(g.product.sourcing_cost);
      } else {
        g.hasMissingHistoricalCogs = true;
      }

      // LINE-LEVEL / SKU-LEVEL FULFILLMENT RESOLUTION
      const providerOutcome = providerOutcomes?.[lineIndex];
      const lineFulfillment = providerOutcome ? {
        status: providerOutcome,
        isDelivered: providerOutcome === 'DELIVERED',
        isRto: providerOutcome === 'FINAL_RTO',
        isNdr: providerOutcome === 'ACTIVE_NDR',
        isTransit: providerOutcome === 'IN_TRANSIT',
        isAmbiguous: providerOutcome === 'UNKNOWN'
      } : resolveLineShipmentStatus(shipments, lineSku);
      if (lineFulfillment.isAmbiguous && providerOutcomes) g.unverifiedOutcome = true;

      if (lineFulfillment.isDelivered) {
        g.distinctDeliveredOrderIds.add(ordId);
        g.deliveredUnits += qty;
        // Customer refunds on delivered lines reverse realized sales
        g.deliveredGmv += lineGmv - lineRefund;
        g.refundedGmv += lineRefund;

        if (unitCogs !== null) {
          g.realizedCogs += (qty * unitCogs);
        } else {
          g.missingCogsUnits += qty;
        }
      } else if (lineFulfillment.isRto) {
        g.distinctRtoOrderIds.add(ordId);
        g.rtoUnits += qty;
      } else if (lineFulfillment.isAmbiguous) {
        // Ambiguous partial fulfillment -> DO NOT REALIZE DELIVERED REVENUE OR COGS
        g.ambiguousLines.push({
          orderId: ordId,
          qty,
          lineGmv,
          unitCogs,
          status: 'PARTIAL_OR_AMBIGUOUS_FULFILLMENT'
        });
      } else {
        // Unresolved order line (In-Transit, NDR, Awaiting Dispatch)
        if (lineFulfillment.isNdr) g.distinctNdrOrderIds.add(ordId);
        else if (lineFulfillment.isTransit) g.distinctTransitOrderIds.add(ordId);
        else g.distinctAwaitingOrderIds.add(ordId);

        g.unresolvedLines.push({
          orderId: ordId,
          qty,
          lineGmv,
          unitCogs,
          status: lineFulfillment.status,
          orderCreatedAt: ordCreated
        });
      }
    }
  }

  // Finalize distinct counts from Set sizes
  for (const g of groupedProducts.values()) {
    g.placedOrders = g.distinctPlacedOrderIds.size;
    g.deliveredOrders = g.distinctDeliveredOrderIds.size;
    g.rtoOrders = g.distinctRtoOrderIds.size;
    g.activeNdr = g.distinctNdrOrderIds.size;
    g.activeInTransit = g.distinctTransitOrderIds.size;
    g.awaitingDispatch = g.distinctAwaitingOrderIds.size;
  }

  // Equal Division of Unallocated Meta Spend Across Actively Sold Products for the Time Period
  // User Directive: Whenever advertising spend is not allocated (not filtered for a specific product),
  // divide it equally across actively sold products for that time period.
  const activeProds = allProductList.filter(p => !p.status || String(p.status).toLowerCase().trim() === 'active');
  const activelySoldProds = activeProds.filter(prod => {
    const prodPlacedOrders = ['COD', 'Prepaid', 'UNKNOWN'].reduce(
      (sum, m) => sum + (groupedProducts.get(`${prod.id}__${m}`)?.placedOrders || 0),
      0
    );
    return prodPlacedOrders > 0;
  });
  const targetProds = activelySoldProds.length > 0 ? activelySoldProds : (activeProds.length > 0 ? activeProds : allProductList);
  if (unallocatedMetaBaseSpend > 0 && targetProds.length > 0) {
    let unallocAllocatedSoFar = 0;
    targetProds.forEach((prod, idx) => {
      let share = Number((unallocatedMetaBaseSpend / targetProds.length).toFixed(2));
      if (idx === targetProds.length - 1) {
        share = Number((unallocatedMetaBaseSpend - unallocAllocatedSoFar).toFixed(2));
      } else {
        unallocAllocatedSoFar += share;
      }
      const pKey = productKey(prod);
      if (!productMetaSpendMap.has(pKey)) {
        productMetaSpendMap.set(pKey, { baseSpend: 0, totalSpend: 0, directSpend: 0, unallocatedShare: 0 });
      }
      const entry = productMetaSpendMap.get(pKey);
      entry.directSpend = entry.baseSpend;
      entry.unallocatedShare = share;
      entry.baseSpend = Number((entry.baseSpend + share).toFixed(2));
      entry.totalSpend = Number((entry.baseSpend * (1 + adTaxRate)).toFixed(2));
    });
  }

  // 7. Proportional Meta Spend Allocation (Strictly ZERO 50/50 fallback)
  for (const prod of allProductList) {
    const prodSpendEntry = productMetaSpendMap.get(productKey(prod));
    const totalProdSpend = prodSpendEntry ? prodSpendEntry.baseSpend : 0;
    if (totalProdSpend <= 0) continue;

    const codGroup = groupedProducts.get(`${prod.id}__COD`);
    const prepGroup = groupedProducts.get(`${prod.id}__Prepaid`);
    const unkGroup = groupedProducts.get(`${prod.id}__UNKNOWN`);

    const codOrders = codGroup ? codGroup.placedOrders : 0;
    const prepOrders = prepGroup ? prepGroup.placedOrders : 0;
    const unkOrders = unkGroup ? unkGroup.placedOrders : 0;
    const totalOrders = codOrders + prepOrders + unkOrders;

    if (totalOrders > 0) {
      const codSpend = Number((totalProdSpend * (codOrders / totalOrders)).toFixed(2));
      const prepSpend = Number((totalProdSpend * (prepOrders / totalOrders)).toFixed(2));
      const unkSpend = Number((totalProdSpend - codSpend - prepSpend).toFixed(2));

      if (codGroup) { codGroup.baseAdSpend = codSpend; codGroup.totalAdSpend = Number((codSpend * (1 + adTaxRate)).toFixed(2)); }
      if (prepGroup) { prepGroup.baseAdSpend = prepSpend; prepGroup.totalAdSpend = Number((prepSpend * (1 + adTaxRate)).toFixed(2)); }
      if (unkGroup) { unkGroup.baseAdSpend = unkSpend; unkGroup.totalAdSpend = Number((unkSpend * (1 + adTaxRate)).toFixed(2)); }
    } else {
      // SPEND WITHOUT ORDERS: Keep at product level only
      if (codGroup) { codGroup.baseAdSpend = 0; codGroup.totalAdSpend = 0; }
      if (prepGroup) { prepGroup.baseAdSpend = 0; prepGroup.totalAdSpend = 0; }
      if (unkGroup) { unkGroup.baseAdSpend = 0; unkGroup.totalAdSpend = 0; }
    }
  }

  // 8. Load & Prorate Manual Operating Overheads for the Date Window
  const rawManualCosts = await queryAllAsync(
    'SELECT * FROM manual_costs WHERE tenant_id = ? AND (is_active IS NOT FALSE)',
    [tenantId]
  );
  let portfolioManualOverheads = 0;
  let portfolioManualItc = 0;
  const skuManualOverheadsMap = new Map();

  for (const mc of rawManualCosts) {
    const entry = {
      id: mc.id,
      name: mc.name,
      category: mc.category,
      amount: Number(mc.amount),
      baseAmount: Number(mc.base_amount),
      taxAmount: Number(mc.tax_amount || 0),
      itcEligible: Boolean(mc.itc_eligible),
      isRecurring: Boolean(mc.is_recurring),
      recurrenceFrequency: mc.recurrence_frequency || 'ONE_TIME',
      effectiveFrom: mc.effective_from,
      effectiveTo: mc.effective_to,
      allocationType: mc.allocation_type || 'PORTFOLIO_OVERHEAD',
      allocatedSku: mc.allocated_sku,
      evidenceUrl: mc.evidence_url
    };

    const prorated = calculateProratedManualCost(entry, cleanStart, cleanEnd);
    if (prorated.baseAmount > 0 || prorated.taxAmount > 0) {
      if (entry.allocationType === 'PRODUCT_ALLOCATION' && entry.allocatedSku) {
        const nSku = normalizeSku(entry.allocatedSku);
        if (!skuManualOverheadsMap.has(nSku)) {
          skuManualOverheadsMap.set(nSku, { base: 0, itc: 0 });
        }
        const skObj = skuManualOverheadsMap.get(nSku);
        skObj.base += manualCostProfitAmount(prorated);
        skObj.itc += prorated.eligibleItc;
      } else {
        portfolioManualOverheads += manualCostProfitAmount(prorated);
        portfolioManualItc += prorated.eligibleItc;
      }
    }
  }

  // Allocate SKU-specific manual costs to product groups
  for (const [key, group] of groupedProducts.entries()) {
    const nSku = normalizeSku(group.sku);
    const skuDirectCost = skuManualOverheadsMap.get(nSku) || { base: 0, itc: 0 };
    group.allocatedManualOverheads = Number(skuDirectCost.base.toFixed(2));
    group.allocatedManualOverheadsItc = Number(skuDirectCost.itc.toFixed(2));
  }

  // 9. Apply Product / SKU Scope View Filter (Scope filter only, never alters underlying order allocations)
  let filteredGroups = groupedProducts;
  if (targetSku || targetMode) {
    filteredGroups = new Map();
    for (const [key, group] of groupedProducts.entries()) {
      if (targetSku && String(group.sku).toUpperCase() !== targetSku && group.productId !== targetSku) continue;
      if (targetMode && group.paymentMode.toUpperCase() !== targetMode.toUpperCase()) continue;
      filteredGroups.set(key, group);
    }
  }

  return {
    cleanStart,
    cleanEnd,
    products: allProductList,
    groupedProducts: filteredGroups,
    dataAvailability: { commerce: rawShopifyLines.length > 0, advertising: currentMetaInsights.length > 0 },
    financialConfig: config,
    portfolioManualOverheads: Number(portfolioManualOverheads.toFixed(2)),
    portfolioManualItc: Number(portfolioManualItc.toFixed(2)),
    portfolioOrders: {
      placedOrders: portfolioPlacedOrderIds.size,
      placedGmv: Number(portfolioPlacedGmv.toFixed(2)),
      eligiblePrepaidPlacedGmv: Number(portfolioEligiblePrepaidPlacedGmv.toFixed(2)),
      deliveredOrders: portfolioDeliveredOrderIds.size,
      rtoOrders: portfolioRtoOrderIds.size,
      totalBaseShipping: Number(portfolioTotalBaseShipping.toFixed(2)),
      totalCourierGst: Number(portfolioTotalCourierGst.toFixed(2)),
      totalPgFee: portfolioTotalPgFee === null ? null : Number(portfolioTotalPgFee.toFixed(2)),
      totalCheckoutFee: portfolioTotalCheckoutFee === null ? null : Number(portfolioTotalCheckoutFee.toFixed(2)),
      portfolioManualOverheads: Number(portfolioManualOverheads.toFixed(2)),
      portfolioManualItc: Number(portfolioManualItc.toFixed(2)),
      rawMetaBaseSpend,
      attributedMetaBaseSpend,
      unallocatedMetaBaseSpend,
      conflictMetaBaseSpend
    }
  };
}

/**
 * Computes canonical Realized & Projected Financials for a product/payment group.
 * NO INVENTED PROBABILITIES, NO INVENTED PRICES, NO INVENTED GST SLABS, NO INVENTED COGS.
 * Config-driven PG and checkout fees. Status-specific historical projection models.
 */
export function calculateUnifiedFinancials(group, baselineRate = null, historicalMeta = null, financialConfig = null) {
  const prod = group.product;
  const mode = group.paymentMode;

  // 1. Strict Configuration Checks
  const isGstConfigured = prod.product_gst_slab !== null && prod.product_gst_slab !== undefined && !isNaN(Number(prod.product_gst_slab));
  const productGstSlab = isGstConfigured ? Number(prod.product_gst_slab) : null;
  const gstStatus = isGstConfigured ? `${(productGstSlab * 100).toFixed(0)}%` : 'GST Configuration Required';

  const isCogsConfigured = !group.hasMissingHistoricalCogs && (group.missingCogsUnits === 0);
  const settledCogs = isCogsConfigured ? Number(group.realizedCogs.toFixed(2)) : null;
  const cogsStatus = isCogsConfigured 
    ? (group.deliveredUnits > 0 ? `₹${(settledCogs / group.deliveredUnits).toFixed(2)}` : 'COGS Configured')
    : 'Historical Cost Missing';

  const isFinancialConfigured = isGstConfigured && isCogsConfigured;

  // 2. Realized Economics (from actual Shopify lines only, NO catalog price fallback)
  const settledDeliveredOrders = group.deliveredOrders;
  const settledDeliveredUnits = group.deliveredUnits;
  const terminalRto = group.rtoOrders;
  const terminalDenominator = settledDeliveredOrders + terminalRto;
  const settledDelRate = terminalDenominator > 0 ? Number(((settledDeliveredOrders / terminalDenominator) * 100).toFixed(1)) : null;

  const settledGrossRev = Number(group.deliveredGmv.toFixed(2));
  const settledBaseNetRev = isGstConfigured ? Number((settledGrossRev / (1 + productGstSlab)).toFixed(2)) : null;
  const settledOutputGst = isGstConfigured ? Number((settledGrossRev - settledBaseNetRev).toFixed(2)) : null;

  // 3. Operating Fees (Allocated proportionally from order-level calculated fee; unknown rates stay unknown)
  const feeTaxRate = financialConfig?.defaultPgTaxRate ?? 0.18;
  const feesKnown = !group.hasUnknownFeeRate;
  const basePgFee = feesKnown ? Number((group.allocatedPgFee || 0).toFixed(2)) : null;
  const settledPgFee = feesKnown ? Number((basePgFee * (1 + feeTaxRate)).toFixed(2)) : null;
  const itcPgGst = feesKnown ? Number((settledPgFee - basePgFee).toFixed(2)) : 0; // Provisional estimate

  const baseCheckoutFee = feesKnown ? Number((group.allocatedCheckoutFee || 0).toFixed(2)) : null;
  const settledCheckoutFee = feesKnown ? Number((baseCheckoutFee * (1 + feeTaxRate)).toFixed(2)) : null;
  const itcCheckoutGst = feesKnown ? Number((settledCheckoutFee - baseCheckoutFee).toFixed(2)) : 0; // Provisional estimate

  // 4. Shipping actuals
  const actualShipping = Number((group.allocatedTotalShipping || 0).toFixed(2));
  const baseShipping = Number((group.allocatedBaseShipping || 0).toFixed(2));
  const itcShippingGst = Number((group.allocatedCourierGst || 0).toFixed(2)); // Verified from courier deduction records

  // 5. Ad spend: Meta GST is a billed cost without verified statutory credit, so margins deduct the full bill
  const adTaxRate = financialConfig?.defaultAdTaxRate ?? 0.18;
  const baseAdSpend = Number(group.baseAdSpend.toFixed(2));
  const totalAdSpend = Number((baseAdSpend * (1 + adTaxRate)).toFixed(2));

  // 6. GST & Input Tax Credit (ITC) Separation & Provenance Classification
  const itcManualOverheads = Number((group.allocatedManualOverheadsItc || 0).toFixed(2)); // Verified from manual invoice
  const verifiedClaimableItc = Number((itcShippingGst + itcManualOverheads).toFixed(2));
  const provisionalEstimatedItc = Number((itcPgGst + itcCheckoutGst).toFixed(2));

  const totalItc = Number((verifiedClaimableItc + provisionalEstimatedItc).toFixed(2));
  const netGstPayable = isGstConfigured ? Number(((settledOutputGst || 0) - totalItc).toFixed(2)) : null;

  // 7. Tiered Financial Margins & EBITDA (Accounting-Ready Decoupled from Net GST)
  // CM1 = Base Net Revenue - Landed COGS
  const settledCm1 = isFinancialConfigured
    ? Number((settledBaseNetRev - settledCogs).toFixed(2))
    : null;

  // CM2 = CM1 - (Base Shipping + Base PG Fee + Base Checkout Fee)
  const settledCm2 = (settledCm1 !== null && feesKnown)
    ? Number((settledCm1 - baseShipping - basePgFee - baseCheckoutFee).toFixed(2))
    : null;

  // CM3 / Contribution Profit = CM2 - Billed Ad Spend incl. GST
  const settledCm3 = (settledCm2 !== null)
    ? Number((settledCm2 - totalAdSpend).toFixed(2))
    : null;

  // Manual Operating Overheads (Rent, Salaries, Software, Packaging, etc.)
  const manualOperatingOverheads = Number((group.allocatedManualOverheads || 0).toFixed(2));

  // Operating Profit / EBITDA = CM3 - Operating Overheads
  const settledEbitda = (settledCm3 !== null)
    ? Number((settledCm3 - manualOperatingOverheads).toFixed(2))
    : null;

  const settledEbitdaMargin = (settledEbitda !== null && settledBaseNetRev > 0)
    ? Number(((settledEbitda / settledBaseNetRev) * 100).toFixed(1))
    : null;

  // Cash profit after GST: EBITDA already excludes output GST and claimable input GST, so settling
  // net GST with the government leaves it unchanged. Not accounting PAT.
  const settledCashProfitAfterGst = (settledEbitda !== null && netGstPayable !== null) ? settledEbitda : null;

  const settledBaseExpenses = (isCogsConfigured && feesKnown)
    ? Number((totalAdSpend + settledCogs + baseShipping + basePgFee + baseCheckoutFee + manualOperatingOverheads).toFixed(2))
    : null;

  // Deprecated netPat field maintained for backward compatibility pointing to cash profit after GST
  const settledNetPat = settledCashProfitAfterGst;
  const settledRoi = (isFinancialConfigured && settledBaseExpenses > 0 && settledNetPat !== null)
    ? Number(((settledNetPat / settledBaseExpenses) * 100).toFixed(1))
    : null;

  // 8. Projected Economics (Forward-looking expected delivery model from canonical baseline rate)
  const hasValidBaseline = baselineRate !== null && baselineRate !== undefined;

  let projectedDeliveredOrders = hasValidBaseline ? settledDeliveredOrders : null;
  let projectedDeliveredUnits = hasValidBaseline ? settledDeliveredUnits : null;
  let projectedGrossRev = hasValidBaseline ? settledGrossRev : null;
  let projectedCogs = hasValidBaseline ? settledCogs : null;
  let projectedBaseNetRev = hasValidBaseline ? settledBaseNetRev : null;
  let projectedOutputGst = hasValidBaseline ? settledOutputGst : null;
  let projectedCm1 = hasValidBaseline ? settledCm1 : null;
  let projectedCm2 = hasValidBaseline ? settledCm2 : null;
  let projectedCm3 = hasValidBaseline ? settledCm3 : null;
  let projectedEbitda = hasValidBaseline ? settledEbitda : null;
  let projectedCashProfitAfterGst = hasValidBaseline ? settledCashProfitAfterGst : null;
  let projectedNetPat = hasValidBaseline ? settledNetPat : null;
  let projectedRoi = hasValidBaseline ? settledRoi : null;
  let projectedDelRate = hasValidBaseline ? Number((baselineRate * 100).toFixed(1)) : null;
  let projectionStatus = hasValidBaseline ? 'PROJECTED' : 'INSUFFICIENT_HISTORY';

  const effectiveUnitCogs = (prod.landed_cogs != null && !isNaN(Number(prod.landed_cogs))) 
    ? Number(prod.landed_cogs) 
    : (prod.sourcing_cost != null && !isNaN(Number(prod.sourcing_cost))) 
    ? Number(prod.sourcing_cost) 
    : (group.deliveredUnits > 0 && settledCogs ? (settledCogs / group.deliveredUnits) : null);

  if (hasValidBaseline && group.placedOrders > 0) {
    projectedDeliveredOrders = Math.round(group.placedOrders * baselineRate);
    projectedDeliveredUnits = Math.round(group.placedUnits * baselineRate);
    projectedGrossRev = Number(((group.placedGmv - group.prepaidRefundedGmv) * baselineRate).toFixed(2));
    projectedBaseNetRev = isGstConfigured ? Number((projectedGrossRev / (1 + productGstSlab)).toFixed(2)) : null;
    projectedOutputGst = isGstConfigured ? Number((projectedGrossRev - projectedBaseNetRev).toFixed(2)) : null;
    projectedCogs = effectiveUnitCogs != null 
      ? Number((projectedDeliveredUnits * effectiveUnitCogs).toFixed(2)) 
      : null;
    projectedDelRate = Number((baselineRate * 100).toFixed(1));
  }

  const fallbackShippingRate = financialConfig?.defaultShippingCost ?? null;
  const avgForwardFreight = group.placedOrders > 0 && actualShipping > 0 ? (actualShipping / Math.max(1, group.placedOrders)) : fallbackShippingRate;
  const expRtoCount = group.placedOrders > 0 ? Math.max(0, group.placedOrders - (projectedDeliveredOrders ?? 0)) : 0;
  const hasProjectedFreightInputs = avgForwardFreight !== null && (expRtoCount === 0 || fallbackShippingRate !== null);
  const projectedForwardFreight = hasProjectedFreightInputs ? Number((group.placedOrders * avgForwardFreight).toFixed(2)) : null;
  const projectedRtoFreight = hasProjectedFreightInputs ? Number((expRtoCount * (fallbackShippingRate ?? 0)).toFixed(2)) : null;
  const projectedTotalShipping = hasProjectedFreightInputs ? Number((projectedForwardFreight + projectedRtoFreight).toFixed(2)) : null;
  const projectedBaseShipping = hasProjectedFreightInputs ? Number((projectedTotalShipping / 1.18).toFixed(2)) : null;
  const activePgRate = prod.pg_fee_rate ?? financialConfig?.pgFeeRate ?? null;
  const activeCheckoutRate = prod.magic_checkout_fee_rate ?? financialConfig?.magicCheckoutFeeRate ?? null;
  // Same bases as the settled fees: PG on eligible prepaid GMV, checkout on all placed GMV
  const projectedPgFee = group.eligiblePrepaidPlacedGmv <= 0 ? 0 : (activePgRate === null ? null : Number((group.eligiblePrepaidPlacedGmv * activePgRate).toFixed(2)));
  const projectedCheckoutFee = group.placedGmv <= 0 ? 0 : (activeCheckoutRate === null ? null : Number((group.placedGmv * activeCheckoutRate).toFixed(2)));
  const projectedDirectCosts = (projectedBaseShipping === null || projectedPgFee === null || projectedCheckoutFee === null)
    ? null
    : Number((projectedBaseShipping + projectedPgFee + projectedCheckoutFee).toFixed(2));

  const projectedNetGstPayable = isGstConfigured ? Number(((projectedOutputGst || 0) - totalItc).toFixed(2)) : null;

  if (hasValidBaseline && (isFinancialConfigured || effectiveUnitCogs > 0) && projectedCogs !== null) {
    projectedCm1 = projectedBaseNetRev !== null ? Number((projectedBaseNetRev - projectedCogs).toFixed(2)) : null;
    projectedCm2 = (projectedCm1 !== null && projectedDirectCosts !== null) ? Number((projectedCm1 - projectedDirectCosts).toFixed(2)) : null;
    projectedCm3 = projectedCm2 !== null ? Number((projectedCm2 - totalAdSpend).toFixed(2)) : null;
    projectedEbitda = projectedCm3 !== null ? Number((projectedCm3 - manualOperatingOverheads).toFixed(2)) : null;
    projectedCashProfitAfterGst = (projectedEbitda !== null && projectedNetGstPayable !== null) ? projectedEbitda : null;
    projectedNetPat = projectedCashProfitAfterGst;

    const projectedBaseExpenses = projectedDirectCosts === null ? null : Number((totalAdSpend + projectedCogs + projectedDirectCosts + manualOperatingOverheads).toFixed(2));
    projectedRoi = (projectedBaseExpenses > 0 && projectedNetPat !== null) 
      ? Number(((projectedNetPat / projectedBaseExpenses) * 100).toFixed(1)) 
      : null;
  } else if (group.placedOrders === 0 && baseAdSpend > 0) {
    projectedGrossRev = 0;
    projectedCogs = 0;
    projectedCm1 = 0;
    projectedCm2 = 0;
    projectedCm3 = Number((-totalAdSpend).toFixed(2));
    projectedEbitda = Number((-totalAdSpend - manualOperatingOverheads).toFixed(2));
    projectedCashProfitAfterGst = projectedEbitda;
    projectedNetPat = projectedEbitda;
    projectedRoi = -100.0;
  }

  return {
    productId: prod.id,
    productName: prod.name,
    sku: prod.sku,
    productImageUrl: prod.featured_image_url || prod.image_url || null,
    paymentMode: mode,
    isCogsConfigured,
    cogsStatus,
    productGstSlab,
    isGstConfigured,
    gstStatus,
    isFinancialConfigured,
    ordersDispatched: group.placedOrders,
    unitsDispatched: group.placedUnits,
    activeNdr: group.activeNdr,
    activeInTransit: group.activeInTransit,
    awaitingDispatch: group.awaitingDispatch,
    rtoCount: group.rtoOrders,
    ambiguousCount: group.ambiguousLines?.length || 0,
    baseAdSpend,
    totalAdSpend,
    cpp: group.placedOrders > 0 ? Number((baseAdSpend / group.placedOrders).toFixed(2)) : 0,

    // Settled block
    settled: {
      deliveredOrders: settledDeliveredOrders,
      deliveredUnits: settledDeliveredUnits,
      delRate: settledDelRate,
      grossRevenue: settledGrossRev,
      refunds: Number((group.refundedGmv || 0).toFixed(2)),
      baseNetRevenue: settledBaseNetRev,
      cogs: settledCogs,
      cm1: settledCm1,
      cm2: settledCm2,
      cm3: settledCm3,
      operatingOverheads: manualOperatingOverheads,
      ebitda: settledEbitda,
      ebitdaMargin: settledEbitdaMargin,
      shipping: actualShipping,
      baseShipping,
      courierGst: itcShippingGst,
      pgFees: settledPgFee,
      basePgFees: basePgFee,
      checkoutFees: settledCheckoutFee,
      baseCheckoutFees: baseCheckoutFee,
      outputGst: settledOutputGst,
      provisionalManagementItc: totalItc,
      statutoryClaimableItc: null,
      provisionalNetGstPayable: netGstPayable,
      statutoryNetGstPayable: null,
      provisionalEstimatedItc,
      totalItc,
      netGstPayable,
      cashProfitAfterGst: settledCashProfitAfterGst,
      netPat: settledNetPat,
      roi: settledRoi,
      accountingPat: null // Strictly null: requires income tax, depreciation & interest inputs
    },

    // Projected block
    projected: {
      status: projectionStatus,
      baselineRate,
      deliveredOrders: hasValidBaseline ? projectedDeliveredOrders : null,
      deliveredUnits: hasValidBaseline ? projectedDeliveredUnits : null,
      delRate: projectedDelRate,
      grossRevenue: hasValidBaseline ? projectedGrossRev : null,
      baseNetRevenue: hasValidBaseline ? projectedBaseNetRev : null,
      cogs: projectedCogs,
      cm1: hasValidBaseline ? projectedCm1 : null,
      cm2: hasValidBaseline ? projectedCm2 : null,
      cm3: hasValidBaseline ? projectedCm3 : null,
      operatingOverheads: manualOperatingOverheads,
      ebitda: hasValidBaseline ? projectedEbitda : null,
      shipping: projectedTotalShipping,
      baseShipping: projectedBaseShipping,
      pgFees: projectedPgFee === null ? null : Number((projectedPgFee * (1 + feeTaxRate)).toFixed(2)),
      basePgFees: projectedPgFee,
      checkoutFees: projectedCheckoutFee === null ? null : Number((projectedCheckoutFee * (1 + feeTaxRate)).toFixed(2)),
      baseCheckoutFees: projectedCheckoutFee,
      outputGst: projectedOutputGst,
      provisionalManagementItc: totalItc,
      statutoryClaimableItc: null,
      provisionalNetGstPayable: projectedNetGstPayable,
      statutoryNetGstPayable: null,
      provisionalEstimatedItc,
      totalItc,
      netGstPayable: projectedNetGstPayable,
      cashProfitAfterGst: projectedCashProfitAfterGst,
      netPat: projectedNetPat,
      roi: projectedRoi,
      accountingPat: null
    },

    // Provenance Metadata
    provenance: {
      grossRevenue: FINANCIAL_PROVENANCE.SOURCE_VERIFIED,
      baseShipping: FINANCIAL_PROVENANCE.SOURCE_VERIFIED,
      courierGst: FINANCIAL_PROVENANCE.SOURCE_VERIFIED,
      adSpend: FINANCIAL_PROVENANCE.SOURCE_VERIFIED,
      cogs: isCogsConfigured ? FINANCIAL_PROVENANCE.SOURCE_VERIFIED : FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED,
      baseNetRevenue: isGstConfigured ? FINANCIAL_PROVENANCE.SOURCE_VERIFIED : FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED,
      pgFees: FINANCIAL_PROVENANCE.ESTIMATED,
      checkoutFees: FINANCIAL_PROVENANCE.ESTIMATED,
      operatingOverheads: manualOperatingOverheads > 0 ? FINANCIAL_PROVENANCE.MANUAL_VERIFIED : FINANCIAL_PROVENANCE.SOURCE_VERIFIED,
      ebitda: isFinancialConfigured ? FINANCIAL_PROVENANCE.RECONCILED : FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED
    },

    // GST & ITC Specific Provenance
    gstProvenance: {
      courierGst: GST_PROVENANCE.SOURCE_SUPPORTED_GST,
      adGst: GST_PROVENANCE.GST_ESTIMATED,
      pgGst: GST_PROVENANCE.GST_ESTIMATED,
      checkoutGst: GST_PROVENANCE.GST_ESTIMATED,
      manualOverheadsItc: manualOperatingOverheads > 0 ? GST_PROVENANCE.SOURCE_DOCUMENT_PRESENT : null
    },

    dateBasis: group.dateBasis || DATE_BASIS.COHORT,
    periodCloseCapabilityState: 'CONTRACT_DEFINED_MUTATION_LOCK_FUTURE',
    recognitionCapabilityState: group.dateBasis === DATE_BASIS.ACCOUNTING_RECOGNITION ? 'NOT_YET_AVAILABLE' : 'ACTIVE',
    statutoryItcCapabilityState: 'NOT_YET_AVAILABLE',

    // Variance
    variance: {
      deliveredOrders: hasValidBaseline ? (projectedDeliveredOrders - settledDeliveredOrders) : null,
      deliveredUnits: hasValidBaseline ? (projectedDeliveredUnits - settledDeliveredUnits) : null,
      delRate: (hasValidBaseline && projectedDelRate !== null) ? Number((projectedDelRate - settledDelRate).toFixed(1)) : null,
      grossRevenue: hasValidBaseline ? Number((projectedGrossRev - settledGrossRev).toFixed(2)) : null,
      cogs: (settledCogs !== null && projectedCogs !== null) ? Number((projectedCogs - settledCogs).toFixed(2)) : null,
      netPat: (settledNetPat !== null && projectedNetPat !== null) ? Number((projectedNetPat - settledNetPat).toFixed(2)) : null,
      roi: (settledRoi !== null && projectedRoi !== null) ? Number((projectedRoi - settledRoi).toFixed(1)) : null
    },

    projectionMetadata: historicalMeta || {}
  };
}

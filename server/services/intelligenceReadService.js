import { queryAllAsync } from '../db/database.js';
import { resolveCostVersion, normalizeSku, getAllCostHistoryGrouped, withCurrentCosts } from './costHistoryService.js';
import { resolveInsightAttribution, deduplicateMetaInsights, getHourlyMetaSpend } from './metaAdsService.js';
import { resolveCanonicalDateRange, getPreviousPeriodBounds } from '../utils/dateResolver.js';
import { getShiprocketStoreScope, isShipmentInStoreScope } from './shiprocketDirectService.js';
import { buildFulfillmentIntelligence, hasIncompleteFreightCoverage, readFulfillmentActivity, reconcileFulfillmentActivity, shiprocketRecord, usesCombinedFinancialFulfillment, verifyCommerceLineOutcomes } from './fulfillmentReadService.js';
import { buildProviderDeliveryRates, projectScopedDelivery } from './providerDeliveryRateService.js';
import { historicalProviderRates, projectFreightByOrder, readProviderFinancialHistory } from './providerFinancialHistory.js';
import { resolveCanonicalPaymentMode, resolvePgEligibility, getTenantFinancialConfig } from './canonicalFinancialEngine.js';
import { getConnectorFreshnessContract } from './incrementalSyncService.js';
import { withFulfillmentReportReads } from './logisticsScopeService.js';
import { readWorkspaceSettings } from './workspaceSettingsService.js';
import { 
  calculateDeliveryRateMetrics, 
  calculateSingleModeDeliveryRateMetrics,
  getAutoNdrRecoveryStats,
  getLifetimeTerminalStats, 
  getManualDeliveryRates, 
  getWeeklyDeliveryRateTrends,
  getTenantDeliveryFallbacks,
  getResolvedDeliveryRatesForMonthGrain,
  getAllProductDeliveryRates,
  getCurrentPortfolioDeliveryRate,
  summarizePortfolioDeliveryRate
} from './productDeliveryRateService.js';
import {
  calculateProjectedLogisticsForSku,
  buildLogisticsHierarchyIndex,
  calculatePortfolioProjectedLogistics,
  COURIER_BILLING_PROFILE,
  LOGISTICS_HIERARCHY_LEVEL,
  LOGISTICS_CONFIDENCE
} from './projectedLogisticsService.js';
import { calculateUniversalShiprocketCost } from './universalShiprocketBillingEngine.js';
import { filterAndPostLiveActualsFreight, classifyShipmentOwnership, SHIPMENT_OWNERSHIP_STATUS } from './shiprocketOwnershipService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from './shiprocketClassifier.js';
import { calculateProratedManualCost, manualCostProfitAmount, manualCostFromRow } from '../domain/manualCostsContract.js';
import { MARKETING_CATEGORY, applyMarketingRules, resolveMarketingRules } from '../domain/marketingCostRules.js';
import { resolveAdThresholds, resolveAdTier } from '../domain/adEconomics.js';
import { applyPostedShipmentEntries, indexPostedShipmentEntries } from './shiprocketFreight.js';
import { buildDailyPnl, createDailyBuckets } from '../domain/dailyPnl.js';

/**
 * Normalizes an ad set or campaign name to extract its base Creative Concept.
 * Strips brand tags, media buyer tokens, dates, and version identifiers (e.g. V1, V2, Copy).
 */
export function normalizeCreativeConcept(name) {
  if (!name) return 'GENERAL CAMPAIGN';
  let cleaned = String(name)
    .replace(/^BJ\s*\|\|\s*/i, '')
    .replace(/^GP\s*\|\s*PS\s*\|\s*/i, '')
    .replace(/^GP\s*\|\|\s*PS\s*\|\|\s*/i, '')
    .replace(/^BJ\s*\|\s*PS\s*\|\s*/i, '')
    .replace(/^PS\s*\|\s*/i, '')
    .replace(/^PS\s*\|\|\s*/i, '')
    .replace(/^GHM\s*\|\|\s*/i, '')
    .replace(/^RB\s*\|\s*/i, '')
    .replace(/^PN\s*\|\|\s*/i, '')
    .replace(/\|\|\s*FITNESS.*$/i, '')
    .replace(/\|\|\s*H&F.*$/i, '')
    .replace(/\|\|\s*CC.*$/i, '')
    .replace(/\|\s*CC.*$/i, '')
    .replace(/\|\s*TC.*$/i, '')
    .replace(/\|\s*ABO.*$/i, '')
    .replace(/\|\s*CBO.*$/i, '')
    .replace(/\|\s*WINNERS?.*$/i, '')
    .replace(/\|\|\s*WIN\s+ADS.*$/i, '')
    .replace(/\b\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?\b/g, '')
    .replace(/\b(?:V|VER|VERSION|BATCH|IV)\s*\d+\b/gi, '')
    .replace(/\bMIGRAIN\b/gi, 'MIGRAINE')
    .replace(/[-|_|/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.toUpperCase() || 'GENERAL CAMPAIGN';
}

/**
 * Extracts specific creative variant tag (e.g. V1, V2, Punjabi, Malayalam, Batch 2).
 */
export function extractVariantTag(name) {
  if (!name) return 'Original';
  const vMatch = name.match(/\b(?:V|VER|VERSION|IV)\s*(\d+)\b/i);
  if (vMatch) return 'V' + vMatch[1];
  const bMatch = name.match(/\bBATCH\s*(\d+)\b/i);
  if (bMatch) return 'Batch ' + bMatch[1];
  if (/PUNJABI/i.test(name)) return 'Punjabi';
  if (/MALYALAM|MALAYALAM/i.test(name)) return 'Malayalam';
  if (/TELUGU/i.test(name)) return 'Telugu';
  if (/KANNADA/i.test(name)) return 'Kannada';
  if (/ANDHRA|TELANGANA/i.test(name)) return 'Andhra / Telangana';
  if (/TAMILNADU|TAMIL/i.test(name)) return 'Tamil Nadu';
  if (/MAHARASHTRA|MARATHI/i.test(name)) return 'Maharashtra';
  if (/KERELA|KERALA/i.test(name)) return 'Kerala';
  if (/PAN\s*INDIA/i.test(name)) return 'Pan India';
  if (/NEW VID/i.test(name)) return 'New Video';
  if (/IMAGES|IMG/i.test(name)) return 'Images';
  if (/ASMR/i.test(name)) return 'ASMR';
  const hMatch = name.match(/HOOK\s*(\d+)/i);
  if (hMatch) return 'Hook ' + hMatch[1];
  return 'Original';
}

/**
 * Unified Canonical Read Model for Buddhaji Commerce Intelligence
 * Produces unified, reconciled datasets for Overview, Commerce, Logistics, Marketing, P&L, and Product 360.
 */
export async function getCanonicalIntelligenceData(options) {
  return withFulfillmentReportReads(() => buildCanonicalIntelligenceData(options));
}

async function readReportCoverage(tenantId) {
  const records = await queryAllAsync(`
    SELECT 'shopify' AS provider, MIN(date) AS min_date, MAX(date) AS max_date, COUNT(*) AS count
    FROM shopify_orders WHERE tenant_id = ?
    UNION ALL
    SELECT 'meta' AS provider, MIN(date) AS min_date, MAX(date) AS max_date, COUNT(*) AS count
    FROM meta_insights WHERE tenant_id = ? AND campaign_name != 'Campaign' AND (adset_name IS NOT NULL OR adset_id IS NOT NULL)
    UNION ALL
    SELECT 'shiprocket' AS provider, MIN(order_date) AS min_date, MAX(order_date) AS max_date, COUNT(*) AS count
    FROM shiprocket_ledger WHERE tenant_id = ?
  `, [tenantId, tenantId, tenantId]);
  return Object.fromEntries(records.map(record => [record.provider, record]));
}

function dailyProduct(driver, key) {
  if (!driver.products.has(key)) {
    driver.products.set(key, {
      units: 0, codSales: 0, codUnits: 0, codRefunds: 0, prepaidSales: 0, prepaidUnits: 0, prepaidRefunds: 0, returnedSales: 0, packaging: 0
    });
  }
  return driver.products.get(key);
}

// Mirrors the period totals: a returned COD order loses its sale, and a refunded prepaid return gives its units back.
function recordDailyReturn(driver, line, isPrepaid) {
  const day = dailyProduct(driver, line.sSku);
  if (!isPrepaid) {
    day.returnedSales += line.ordGmv;
    day.codRefunds -= line.lineRefund;
  } else if (!keepsProductCost(isPrepaid, line)) day.prepaidUnits -= line.qty;
}

// A returned prepaid order is sent again, so its product cost stays unless the customer was fully refunded.
function keepsProductCost(isPrepaid, { ordGmv, lineRefund }) {
  return isPrepaid && !(ordGmv > 0 && lineRefund >= ordGmv - 0.01);
}

// Shopify's own test orders never reach this table, so only the exact tag "test" marks one here.
function isCommercialOrder(order) {
  const cancelled = Boolean(order.cancelled_at) || String(order.financial_status || '').toLowerCase() === 'voided'
    || String(order.fulfillment_status || '').toLowerCase() === 'cancelled';
  return !cancelled && !String(order.tags || '').toLowerCase().split(',').some(tag => tag.trim() === 'test');
}

// Catalog-wide ads are split equally across the active products sold in the whole period, so the share
// must be measured before the product filter is applied.
async function readGenericAdShare({ tenantId, cleanStart, cleanEnd, targetMode, products, targetKeys, financialKey, productLookupById }) {
  const conditions = ['tenant_id = ?'];
  const params = [tenantId];
  if (cleanStart) { conditions.push('date >= ?'); params.push(cleanStart); }
  if (cleanEnd) { conditions.push('date <= ?'); params.push(cleanEnd); }
  if (targetMode) { conditions.push('UPPER(payment_gateway) = ?'); params.push(targetMode.toUpperCase()); }
  const lines = await queryAllAsync(`SELECT sku, product_id, financial_status, fulfillment_status, cancelled_at, tags
    FROM shopify_orders WHERE ${conditions.join(' AND ')}`, params);
  const active = new Set(products.filter(product => !product.status || product.status === 'active').map(financialKey));
  const sold = new Set(lines.filter(isCommercialOrder).map(line => {
    const product = productLookupById.get(line.product_id);
    return product && !normalizeSku(product.sku) ? financialKey(product) : normalizeSku(line.sku);
  }).filter(key => active.has(key)));
  const population = sold.size ? sold : active;
  return [...targetKeys].some(key => population.has(key)) ? 1 / population.size : 0;
}

async function buildCanonicalIntelligenceData({
  tenantId, preset, startDate, endDate, includeToday, productId, paymentMode,
  fulfillmentProvider = 'all', includeHourlyMeta = true, includeFreshness = true, includeDailyPnl = false
} = {}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID is required for getCanonicalIntelligenceData (fail closed)');
  }
  const cleanTenantId = tenantId.trim();
  const tenantFinConfig = await getTenantFinancialConfig(cleanTenantId);
  const activePgFeeRate = tenantFinConfig.pgFeeRate ?? null;
  const activeCheckoutFeeRate = tenantFinConfig.magicCheckoutFeeRate ?? null;
  const { cleanStart, cleanEnd, timezone } = resolveCanonicalDateRange({ preset, startDate, endDate, includeToday });
  const dailyPnlDates = includeDailyPnl ? createDailyBuckets(cleanStart, cleanEnd) : null;
  const { prevStart, prevEnd } = getPreviousPeriodBounds(cleanStart, cleanEnd);
  const dailyPnlDrivers = includeDailyPnl ? new Map(dailyPnlDates.map(date => [date, {
    date, placedGmv: 0, placedUnits: 0, placedOrders: new Set(), prepaidGmv: 0,
    deliveredRevenue: 0, rtoReversal: 0, refundReversal: 0, placedCogs: 0,
    rtoCogs: 0, metaSpend: 0, freight: 0, freightBeforeGst: 0, overheads: 0,
    orders: new Map(), products: new Map()
  }])) : null;
  const getDailyPnlDriver = date => dailyPnlDrivers?.get(String(date || '').slice(0, 10)) || null;

  // Normalize filter inputs
  const cleanProd = String(productId || '').trim().toLowerCase();
  const isAllProduct = !productId || ['all', 'all products', 'prod_all', 'undefined', 'null'].includes(cleanProd);
  const targetSku = !isAllProduct ? String(productId).trim().toUpperCase() : null;
  const targetMode = (paymentMode && paymentMode !== 'ALL' && paymentMode !== 'all' && paymentMode !== 'undefined' && paymentMode !== 'null') ? String(paymentMode).trim() : null;

  let shopifySql = 'WHERE tenant_id = ?';
  const shopifyParams = [cleanTenantId];
  if (cleanStart) { shopifySql += ' AND date >= ?'; shopifyParams.push(cleanStart); }
  if (cleanEnd) { shopifySql += ' AND date <= ?'; shopifyParams.push(cleanEnd); }
  if (targetSku) { shopifySql += ' AND (UPPER(sku) = ? OR UPPER(product_id) = ?)'; shopifyParams.push(targetSku, targetSku); }
  if (targetMode) { shopifySql += ' AND UPPER(payment_gateway) = ?'; shopifyParams.push(targetMode.toUpperCase()); }

  let metaSql = 'WHERE tenant_id = ?';
  const metaParams = [cleanTenantId];
  if (cleanStart) { metaSql += ' AND date >= ?'; metaParams.push(cleanStart); }
  if (cleanEnd) { metaSql += ' AND date <= ?'; metaParams.push(cleanEnd); }

  // Execute all independent database reads in parallel
  const [
    storedProducts,
    costHistoryMap,
    legacyNdrStats,
    tenantFallbacks,
    lifetimeDeliveryStats,
    manualDeliveryRates,
    shiprocketStoreScope,
    rawShiprocketLedgers,
    rawShiprocketPassbook,
    currentShopifyOrders,
    currentMetaInsights,
    legacyDeliveryRates,
    rawManualCosts,
    rawMarketingRules,
    rawSettings,
    currentLegacyDeliveryRates,
    rawAdCustomGroups,
    rawHourlyMetaSpend,
    fulfillmentActivity,
    reportCoverage
  ] = await Promise.all([
    queryAllAsync('SELECT * FROM products WHERE tenant_id = ? ORDER BY name ASC', [cleanTenantId]),
    getAllCostHistoryGrouped(cleanTenantId),
    getAutoNdrRecoveryStats(cleanTenantId),
    getTenantDeliveryFallbacks(cleanTenantId),
    getLifetimeTerminalStats(cleanTenantId),
    getManualDeliveryRates(cleanTenantId),
    getShiprocketStoreScope(cleanTenantId),
    queryAllAsync(`SELECT l.*, g.destination_state, g.order_value
      FROM shiprocket_ledger l
      LEFT JOIN shiprocket_order_geography g ON g.tenant_id = l.tenant_id AND g.shiprocket_order_id = l.shiprocket_order_id
      WHERE l.tenant_id = ? ORDER BY l.order_date DESC`, [cleanTenantId]),
    queryAllAsync('SELECT * FROM shiprocket_passbook WHERE tenant_id = ? ORDER BY transaction_date DESC', [cleanTenantId]).catch(() => []),
    queryAllAsync(`SELECT * FROM shopify_orders ${shopifySql} ORDER BY date DESC`, shopifyParams),
    queryAllAsync(`SELECT * FROM meta_insights ${metaSql} ORDER BY date DESC`, metaParams),
    getAllProductDeliveryRates({ tenantId: cleanTenantId, startDate: cleanStart, endDate: cleanEnd }),
    queryAllAsync('SELECT * FROM manual_costs WHERE tenant_id = ? AND (is_active IS NOT FALSE)', [cleanTenantId]),
    queryAllAsync('SELECT * FROM financial_cost_rules WHERE tenant_id = ? AND UPPER(category) = ? AND (is_active IS NOT FALSE)', [cleanTenantId, MARKETING_CATEGORY]),
    readWorkspaceSettings(cleanTenantId, ['target_net_roi'], { includeReferenceDefaults: true }).catch(() => ({})),
    getAllProductDeliveryRates({ tenantId: cleanTenantId }).catch(() => null),
    queryAllAsync('SELECT * FROM ad_custom_groups WHERE tenant_id = ?', [cleanTenantId]).catch(() => []),
    includeHourlyMeta
      ? getHourlyMetaSpend({ tenantId: cleanTenantId, preset, startDate: cleanStart, endDate: cleanEnd }).catch(() => [])
      : [],
    fulfillmentProvider === 'shiprocket' ? null : readFulfillmentActivity({
      tenantId: cleanTenantId, startDate: cleanStart, endDate: cleanEnd, productId, paymentMode, preserveLegacy: true
    }),
    readReportCoverage(cleanTenantId)
  ]);
  const products = storedProducts.map(product => withCurrentCosts(product, costHistoryMap));
  const mixedSources = usesCombinedFinancialFulfillment(fulfillmentActivity);
  const completeSourceActivity = mixedSources && fulfillmentActivity.coverage.every(source => source.available);
  const [providerHistory, savedFeeRates] = await Promise.all([
    completeSourceActivity ? readProviderFinancialHistory(cleanTenantId, fulfillmentActivity, cleanEnd).catch(() => null) : null,
    mixedSources ? getTenantFinancialConfig(cleanTenantId, { settingsOnly: true }) : null
  ]);
  const scopedFulfillment = mixedSources
    ? reconcileFulfillmentActivity(fulfillmentActivity.records, fulfillmentActivity.commerceRows, fulfillmentActivity.filters)
    : null;
  const blendedDelivery = completeSourceActivity
    ? buildProviderDeliveryRates(scopedFulfillment, products.filter(product => product.status === 'active'))
    : null;
  const connectedFulfillment = mixedSources
    ? buildFulfillmentIntelligence(fulfillmentActivity.records, fulfillmentActivity.commerceRows, fulfillmentActivity.filters)
    : null;
  if (connectedFulfillment) {
    connectedFulfillment.sources = fulfillmentActivity.coverage;
    connectedFulfillment.unverifiedFreightParcels = connectedFulfillment.sourcePopulation.unverifiedFreightParcels;
    connectedFulfillment.hasUnverifiedCosts = hasIncompleteFreightCoverage(fulfillmentActivity.coverage, connectedFulfillment.sourcePopulation);
  }
  const fulfillmentOrders = new Map((scopedFulfillment?.scopedOrders || [])
    .filter(order => order.commerceOrder)
    .map(order => [order.commerceOrder, order]));
  const fulfillmentParcels = new Map();
  let extraCommerceParcels = 0;
  for (const parcel of scopedFulfillment?.packages || []) {
    if (!parcel.awb || !parcel.commerceOrder) continue;
    if (!fulfillmentParcels.has(parcel.commerceOrder)) fulfillmentParcels.set(parcel.commerceOrder, []);
    fulfillmentParcels.get(parcel.commerceOrder).push(parcel);
    if (!parcel.providers.includes('shiprocket')) extraCommerceParcels++;
  }
  const ndrStats = mixedSources ? blendedDelivery?.ndrStats : legacyNdrStats;
  const currentDeliveryRatesMap = (mixedSources ? blendedDelivery : legacyDeliveryRates)?.productMap || new Map();
  const missingProviderDeliveryRate = {
    mode: 'AUTO', state: 'INSUFFICIENT_DATA', provenance: 'DYNAMIC_LOGISTICS', canonicalDeliveryRate: null
  };
  const matureDeliveryMap = currentLegacyDeliveryRates?.productMap || new Map();
  const savedTargetRoi = Number(rawSettings.target_net_roi);
  const targetNetRoi = Number.isFinite(savedTargetRoi) ? savedTargetRoi : 0.15;

  const skuAdGroupsMap = new Map();
  for (const grp of (rawAdCustomGroups || [])) {
    const s = String(grp.sku || 'ALL').trim().toUpperCase();
    if (!skuAdGroupsMap.has(s)) skuAdGroupsMap.set(s, []);
    let parsedKeys = [];
    try {
      parsedKeys = typeof grp.ad_keys === 'string' ? JSON.parse(grp.ad_keys) : (grp.ad_keys || []);
    } catch (_) {}
    skuAdGroupsMap.get(s).push({
      id: grp.id,
      tenantId: grp.tenant_id,
      sku: s,
      groupName: grp.group_name,
      description: grp.description || '',
      adKeys: parsedKeys,
      createdAt: grp.created_at,
      updatedAt: grp.updated_at
    });
  }

  // Prorate Manual Operating Overheads for the Selected Date Window
  let portfolioOperatingOverheads = 0;
  let portfolioOperatingItc = 0;
  const portfolioOverheadsByCategory = {};
  const portfolioOverheadsBreakdown = [];
  const skuManualOverheadsMap = new Map();
  const skuManualOverheadsBreakdown = new Map();
  const selectedProducts = products.filter(product => targetSku && [
    product.id, product.sku, product.shopify_product_id, product.variant_id
  ].some(value => String(value ?? '').trim().toUpperCase() === targetSku));
  const selectedSkus = new Set(selectedProducts.map(product => normalizeSku(product.sku)));
  if (targetSku) selectedSkus.add(normalizeSku(targetSku));

  for (const mc of (rawManualCosts || [])) {
    const entry = manualCostFromRow(mc);
    if (dailyPnlDrivers) {
      const productAllocated = ['PRODUCT_ALLOCATION', 'PRODUCT_DIRECT'].includes(entry.allocationType) && entry.allocatedSku;
      const costSku = productAllocated ? normalizeSku(entry.allocatedSku) : null;
      const includedInDailyPortfolio = isAllProduct || (costSku && selectedSkus.has(costSku));
      if (includedInDailyPortfolio) {
        for (const date of dailyPnlDates) {
          const driver = getDailyPnlDriver(date);
          const proratedDay = calculateProratedManualCost(entry, date, date);
          driver.overheads += manualCostProfitAmount(proratedDay);
        }
      }
    }

    const prorated = calculateProratedManualCost(entry, cleanStart, cleanEnd);
    if (prorated.baseAmount > 0 || prorated.taxAmount > 0) {
      const productAllocated = ['PRODUCT_ALLOCATION', 'PRODUCT_DIRECT'].includes(entry.allocationType) && entry.allocatedSku;
      const costSku = productAllocated ? normalizeSku(entry.allocatedSku) : null;
      const profitCost = manualCostProfitAmount(prorated);
      const breakdown = {
        id: entry.id,
        name: entry.name,
        category: entry.category || 'OTHER_RECURRING',
        proratedBase: Number(prorated.baseAmount.toFixed(2)),
        proratedTax: Number(prorated.taxAmount.toFixed(2)),
        proratedTotal: Number((prorated.baseAmount + prorated.taxAmount).toFixed(2)),
        nonCreditableTax: Number((prorated.taxAmount - prorated.eligibleItc).toFixed(2)),
        profitCost,
        frequency: entry.recurrenceFrequency
      };
      if (productAllocated) {
        skuManualOverheadsMap.set(costSku, (skuManualOverheadsMap.get(costSku) || 0) + profitCost);
        if (!skuManualOverheadsBreakdown.has(costSku)) skuManualOverheadsBreakdown.set(costSku, []);
        skuManualOverheadsBreakdown.get(costSku).push(breakdown);
      }
      if (isAllProduct || (costSku && selectedSkus.has(costSku))) {
        portfolioOperatingOverheads += profitCost;
        portfolioOperatingItc += prorated.eligibleItc;
        const cat = breakdown.category;
        portfolioOverheadsByCategory[cat] = Number(((portfolioOverheadsByCategory[cat] || 0) + profitCost).toFixed(2));
        portfolioOverheadsBreakdown.push(breakdown);
      }
    }
  }
  portfolioOperatingOverheads = Number(portfolioOperatingOverheads.toFixed(2));
  const marketingRules = resolveMarketingRules(rawMarketingRules, cleanStart, cleanEnd);
  portfolioOperatingItc = Number(portfolioOperatingItc.toFixed(2));

  // Filter out cancelled, voided, and test orders (commercial truth)
  const validShopifyOrders = currentShopifyOrders.filter(isCommercialOrder);

  // ndrStats.activeRate is the canonical NDR recovery rate from historical Shiprocket data.
  // null means INSUFFICIENT_HISTORICAL_EVIDENCE. Never use static 20% default — use 0.0 conservative assumption.
  const ndrAssumption = ndrStats?.activeRate ?? null;
  const { codFallback, prepaidFallback } = tenantFallbacks || { codFallback: 0.50, prepaidFallback: 1.00 };
  const weeklyDeliveryTrends = await getWeeklyDeliveryRateTrends(cleanTenantId, ndrAssumption ?? 0.0);

  // 1. Unconfigured SKU Count (Distinct active products in catalog lacking COGS, GST, or Packaging Cost)
  const activeCatalogProducts = products.filter(p => !p.status || p.status === 'active');
  const unconfiguredProducts = activeCatalogProducts.filter(p => 
    p.landed_cogs === null || p.landed_cogs === undefined || 
    p.product_gst_slab === null || p.product_gst_slab === undefined ||
    p.packaging_cost === null || p.packaging_cost === undefined
  );
  const unconfiguredSkuCount = unconfiguredProducts.length;
  const configuredSkuCount = activeCatalogProducts.length - unconfiguredSkuCount;

  const allShiprocketLedgers = rawShiprocketLedgers.filter(l => isShipmentInStoreScope(l, shiprocketStoreScope));
  const shiprocketCharts = fulfillmentProvider === 'shiprocket'
    ? buildFulfillmentIntelligence(allShiprocketLedgers.map(row => shiprocketRecord(row)), currentShopifyOrders, {
      cleanStart, cleanEnd, productId, paymentMode
    })
    : null;

  // Compute Universal Multi-Tenant Shiprocket Shipping Cost (Passbook Tier 1 > Ledger Tier 2 > Hierarchy Tier 3 > Rate Card Tier 4)
  const universalShippingCost = calculateUniversalShiprocketCost({
    transactions: rawShiprocketPassbook || [],
    ledgerRecords: allShiprocketLedgers || [],
    storeConfig: shiprocketStoreScope,
    pickupConfig: {
      scopeMode: shiprocketStoreScope?.pickupScopeMode || 'ALL',
      primaryPickupLocation: shiprocketStoreScope?.primaryPickupLocation || '',
      pickupLocations: shiprocketStoreScope?.pickupLocations || []
    },
    dateRange: { start: cleanStart, end: cleanEnd }
  });

  // Strict Universal Freight Ownership Verification for Live Actuals (PRIMARY_ONLY pickup enforcement)
  const liveActualsFreightData = filterAndPostLiveActualsFreight({
    shipments: allShiprocketLedgers,
    storeConfig: shiprocketStoreScope,
    pickupConfig: {
      scopeMode: shiprocketStoreScope?.pickupScopeMode || 'PRIMARY_ONLY',
      primaryPickupLocation: shiprocketStoreScope?.primaryPickupLocation || 'warehouse',
      primaryPickupLocationId: shiprocketStoreScope?.primaryPickupLocationId || '',
      pickupLocations: shiprocketStoreScope?.pickupLocations || ['warehouse']
    },
    shopifyOrders: validShopifyOrders,
    tenantId: cleanTenantId
  });

  const verifiedShipmentsList = liveActualsFreightData.verifiedShipments;

  // Build Cohort Mapping: Match Shiprocket ledger by order_id, channel_order_id, and SKU (immune to leading hash)
  const cohortOrderIdSet = new Set();
  for (const o of validShopifyOrders) {
    const raw = String(o.shopify_order_id || o.id || '').trim();
    if (raw) {
      cohortOrderIdSet.add(raw);
      cohortOrderIdSet.add(raw.replace(/^#/, ''));
      cohortOrderIdSet.add('#' + raw.replace(/^#/, ''));
    }
  }
  const cohortShipments = verifiedShipmentsList.filter(l => {
    const lOrd = String(l.order_id || '').trim();
    const lChanOrd = String(l.channel_order_id || '').trim();
    return (
      (lOrd && (cohortOrderIdSet.has(lOrd) || cohortOrderIdSet.has(lOrd.replace(/^#/, '')) || cohortOrderIdSet.has('#' + lOrd.replace(/^#/, '')))) ||
      (lChanOrd && (cohortOrderIdSet.has(lChanOrd) || cohortOrderIdSet.has(lChanOrd.replace(/^#/, '')) || cohortOrderIdSet.has('#' + lChanOrd.replace(/^#/, ''))))
    );
  });

  const orderLedgerMap = new Map();
  for (const l of cohortShipments) {
    const rawOrderId = String(l.order_id || '').trim();
    const rawChannelOrderId = String(l.channel_order_id || '').trim();
    const rawSku = String(l.sku || '').trim().toUpperCase();

    const addKey = (k) => {
      if (!k) return;
      if (!orderLedgerMap.has(k)) orderLedgerMap.set(k, []);
      const existing = orderLedgerMap.get(k);
      const isAlreadyAdded = existing.some(item => 
        (item.id && l.id && item.id === l.id) || 
        (item.awb_code && l.awb_code && item.awb_code === l.awb_code) ||
        (item.order_id && l.order_id && item.order_id === l.order_id && item.sku === l.sku)
      );
      if (!isAlreadyAdded) {
        existing.push(l);
      }
    };

    if (rawOrderId) {
      const cleanO = rawOrderId.replace(/^#/, '');
      addKey(`${rawOrderId}__${rawSku}`);
      addKey(`${cleanO}__${rawSku}`);
      addKey(`#${cleanO}__${rawSku}`);
      addKey(rawOrderId);
      addKey(cleanO);
      addKey(`#${cleanO}`);
    }
    if (rawChannelOrderId) {
      const cleanC = rawChannelOrderId.replace(/^#/, '');
      addKey(`${rawChannelOrderId}__${rawSku}`);
      addKey(`${cleanC}__${rawSku}`);
      addKey(`#${cleanC}__${rawSku}`);
      addKey(rawChannelOrderId);
      addKey(cleanC);
      addKey(`#${cleanC}`);
    }
  }

  const passbookByAwb = indexPostedShipmentEntries(rawShiprocketPassbook, cleanEnd);
  const entriesForShipment = shipment => passbookByAwb.get(String(shipment.awb_code ?? '').trim().toUpperCase());
  const getDynamicShipmentCosts = (shipment, from) => applyPostedShipmentEntries(shipment, entriesForShipment(shipment), from);

  // 5. Meta Reconciliation & Partitioning
  let rawMetaBaseSpend = 0;
  let attributedMetaBaseSpend = 0;
  let unallocatedMetaBaseSpend = 0;
  let conflictMetaBaseSpend = 0;
  let totalImpressions = 0;
  let totalClicks = 0;
  let totalPurchases = 0;
  let totalVideoViews = 0;

  // Blank merchant SKUs keep an internal key per catalog record.
  const financialKey = product => normalizeSku(product.sku) || `variant:${product.id}`;
  const productLookupById = new Map(products.map(product => [product.id, product]));
  const skuMetaSpendMap = new Map(); // Sku -> { baseSpend, totalSpend, impressions, clicks, purchases }
  const campaignGroupMap = new Map();
  const dailyMetaMap = new Map();
  const validMetaInsights = deduplicateMetaInsights(currentMetaInsights);

  // A product report carries only that product's matched ads, plus its equal share of catalog-wide ads.
  const targetKeys = new Set(selectedProducts.map(financialKey));
  if (targetSku) targetKeys.add(targetSku);
  const genericAdShare = isAllProduct ? 1 : mixedSources ? 0
    : await readGenericAdShare({ tenantId: cleanTenantId, cleanStart, cleanEnd, targetMode, products, targetKeys, financialKey, productLookupById });
  let unmatchedProductAdSpend = 0;

  for (const ins of validMetaInsights) {
    const attr = resolveInsightAttribution(ins, products);
    const verifiedProduct = mixedSources ? productLookupById.get(ins.verified_product_id) : null;
    const attributedKey = mixedSources ? (verifiedProduct ? financialKey(verifiedProduct) : null)
      : (attr.matched && attr.sku ? attr.sku.toUpperCase() : null);
    const isConflict = !mixedSources && attr.isConflict;
    if (!isAllProduct && !targetKeys.has(attributedKey)) {
      const base = Number(ins.spend_base) || 0;
      if (attributedKey || isConflict) continue;
      if (mixedSources) unmatchedProductAdSpend += base;
      else if (genericAdShare > 0 && base > 0) {
        const share = base * genericAdShare;
        rawMetaBaseSpend += share;
        unallocatedMetaBaseSpend += share;
        const day = ins.date && (dailyMetaMap.get(ins.date) ?? { date: ins.date, baseSpend: 0, spend: 0, impressions: 0, clicks: 0, purchases: 0 });
        if (day) {
          day.baseSpend += share;
          day.spend += Number((share * 1.18).toFixed(2));
          dailyMetaMap.set(ins.date, day);
        }
      }
      continue;
    }
    const spend = Number(ins.spend_base) || 0;
    const impressions = Number(ins.impressions) || 0;
    const clicks = Number(ins.clicks) || 0;
    const purchases = Number(ins.purchases) || 0;
    const videoViews = Number(ins.video_views) || 0;

    rawMetaBaseSpend += spend;
    totalImpressions += impressions;
    totalClicks += clicks;
    totalPurchases += purchases;
    totalVideoViews += videoViews;

    // Daily time-series bucketing
    const dateKey = ins.date;
    if (dateKey) {
      if (!dailyMetaMap.has(dateKey)) {
        dailyMetaMap.set(dateKey, {
          date: dateKey,
          baseSpend: 0,
          spend: 0, // Total spend incl 18% GST for UI
          impressions: 0,
          clicks: 0,
          purchases: 0
        });
      }
      const dm = dailyMetaMap.get(dateKey);
      dm.baseSpend += spend;
      dm.spend += Number((spend * 1.18).toFixed(2));
      dm.impressions += impressions;
      dm.clicks += clicks;
      dm.purchases += purchases;
    }

    if (attributedKey) {
      attributedMetaBaseSpend += spend;
      const sSku = attributedKey;
      if (!skuMetaSpendMap.has(sSku)) {
        skuMetaSpendMap.set(sSku, { baseSpend: 0, totalSpend: 0, impressions: 0, clicks: 0, purchases: 0 });
      }
      const sEntry = skuMetaSpendMap.get(sSku);
      sEntry.baseSpend += spend;
      sEntry.totalSpend += Number((spend * 1.18).toFixed(2));
      sEntry.impressions += impressions;
      sEntry.clicks += clicks;
      sEntry.purchases += purchases;
    } else if (isConflict) {
      conflictMetaBaseSpend += spend;
    } else {
      unallocatedMetaBaseSpend += spend;
    }

    const cName = ins.campaign_name || 'Campaign';
    const aName = ins.adset_name || 'AdSet';
    const isTrueAd = Boolean(ins.ad_id || (ins.ad_name && ins.ad_name !== aName));
    const adName = ins.ad_name || (ins.ad_id ? `Ad ${ins.ad_id}` : aName);
    const adId = ins.ad_id || null;
    const tableKey = ins.ad_id ? `ad_${ins.ad_id}` : `${cName}__${aName}__${adName}`;
    if (!campaignGroupMap.has(tableKey)) {
      campaignGroupMap.set(tableKey, {
        campaignId: ins.campaign_id,
        campaignName: cName,
        adsetId: ins.adset_id,
        adsetName: aName,
        adId,
        adName,
        isTrueAd,
        lastActiveDate: ins.date || '',
        rawStatus: ins.status || ins.effective_status || null,
        driverSku: attributedKey || (isConflict ? 'CONFLICT' : 'UNALLOCATED'),
        driverProduct: (mixedSources ? verifiedProduct?.name : attr.productName) || (isConflict ? 'Multi-Product Conflict' : 'Catalogue / General Ads'),
        attributionStatus: attributedKey ? 'MATCHED' : (isConflict ? 'CONFLICT' : 'UNALLOCATED'),
        baseSpend: 0,
        impressions: 0,
        clicks: 0,
        purchases: 0,
        videoViews: 0
      });
    }
    const cg = campaignGroupMap.get(tableKey);
    if (ins.date && (!cg.lastActiveDate || ins.date > cg.lastActiveDate)) {
      cg.lastActiveDate = ins.date;
    }
    if (ins.status || ins.effective_status) {
      cg.rawStatus = ins.status || ins.effective_status;
    }
    cg.baseSpend += spend;
    cg.impressions += impressions;
    cg.clicks += clicks;
    cg.purchases += purchases;
    cg.videoViews = (cg.videoViews || 0) + (parseInt(ins.video_views, 10) || 0);
  }
  if (dailyPnlDrivers) {
    for (const [date, driver] of dailyPnlDrivers) {
      driver.metaSpend = dailyMetaMap.get(date)?.spend ?? 0;
    }
  }

  // 6. Shopify Commerce Aggregations
  // shopify_orders has ONE ROW PER ORDER-LINE (SKU), not per order.
  // Count DISTINCT shopify_order_id to get the true order count.
  const distinctShopifyOrderIds = new Set();
  const distinctCodOrderIds = new Set();
  const distinctPrepOrderIds = new Set();

  // Order-level index for basket dynamics and risk breakdown
  const orderLevelMap = new Map();

  for (const o of validShopifyOrders) {
    const raw = String(o.shopify_order_id || o.id || '').trim();
    if (!raw) continue;
    distinctShopifyOrderIds.add(raw);
    const isCodPayment = (o.payment_gateway || '').toUpperCase() === 'COD';
    if (isCodPayment) distinctCodOrderIds.add(raw);
    else distinctPrepOrderIds.add(raw);

    if (!orderLevelMap.has(raw)) {
      orderLevelMap.set(raw, {
        id: raw,
        date: o.date,
        createdAt: o.created_at,
        gmv: 0,
        units: 0,
        lineItems: 0,
        isCod: isCodPayment,
        gateway: o.payment_gateway || 'Other',
        state: (o.customer_state || 'Unspecified').trim(),
        city: (o.customer_city || '').trim()
      });
    }
    const ordObj = orderLevelMap.get(raw);
    const lineGmv = Number(o.total_gmv) || 0;
    const lineQty = (o.quantity != null) ? Math.max(1, parseInt(o.quantity, 10)) : 1;
    ordObj.gmv += lineGmv;
    ordObj.units += lineQty;
    ordObj.lineItems += 1;
  }
  let placedOrders = distinctShopifyOrderIds.size;
  let placedUnits = 0;
  let grossPlacedGmv = 0;
  let merchandiseSubtotal = 0;
  let codOrders = distinctCodOrderIds.size;
  let prepOrders = distinctPrepOrderIds.size;
  let codGmv = 0;
  let prepGmv = 0;
  let prepaidRefunds = 0;

  const productCommerceMap = new Map();
  const dailyCommerceMap = new Map();
  const stateCommerceMap = new Map();

  const productLookupBySku = new Map();
  const orderFinancialKey = line => {
    const product = productLookupById.get(line.product_id);
    return product && !normalizeSku(product.sku) ? financialKey(product) : normalizeSku(line.sku) || 'UNKNOWN';
  };
  for (const p of products) {
    if (p.sku) productLookupBySku.set(String(p.sku).trim().toUpperCase(), p);
  }

  for (const o of validShopifyOrders) {
    const rawOrderId = String(o.shopify_order_id || o.id || '').trim();
    const gmv = Number(o.total_gmv) || 0;
    const subtotal = Number(o.subtotal_price) || gmv;
    const qty = (o.quantity != null) ? Math.max(1, parseInt(o.quantity, 10)) : 1;
    const isCod = (o.payment_gateway || '').toUpperCase() === 'COD';

    placedUnits += qty;
    grossPlacedGmv += gmv;
    merchandiseSubtotal += subtotal;

    if (isCod) {
      codGmv += gmv;
    } else {
      prepGmv += gmv;
      prepaidRefunds += Math.min(gmv, Math.max(0, Number(o.refunded_amount) || 0));
    }

    const skuKey = orderFinancialKey(o);
    if (!productCommerceMap.has(skuKey)) {
      const prodObj = productLookupById.get(o.product_id) || productLookupBySku.get(skuKey);
      const img = prodObj?.featured_image_url || prodObj?.image_url || o.image_url || null;
      productCommerceMap.set(skuKey, {
        sku: skuKey.startsWith('variant:') ? prodObj.sku : skuKey,
        productId: prodObj?.id ?? o.product_id,
        productName: o.product_name || prodObj?.name || skuKey,
        imageUrl: img,
        productImageUrl: img,
        orderIds: new Set(),
        codOrderIds: new Set(),
        units: 0,
        gmv: 0
      });
    }
    const pc = productCommerceMap.get(skuKey);
    pc.orderIds.add(rawOrderId);
    pc.units += qty;
    pc.gmv += gmv;
    if (isCod) pc.codOrderIds.add(rawOrderId);

    const dateKey = o.date;
    if (!dailyCommerceMap.has(dateKey)) {
      dailyCommerceMap.set(dateKey, { 
        date: dateKey, 
        gmv: 0, 
        revenue: 0,
        ordersSet: new Set(), 
        codOrdersSet: new Set(),
        prepOrdersSet: new Set(),
        units: 0, 
        codGmv: 0,
        prepGmv: 0,
        deliveredRev: 0, 
        adSpend: 0, 
        netPat: 0 
      });
    }
    const dc = dailyCommerceMap.get(dateKey);
    dc.gmv += gmv;
    dc.revenue += gmv;
    dc.units += qty;
    if (rawOrderId) {
      dc.ordersSet.add(rawOrderId);
      if (isCod) {
        dc.codOrdersSet.add(rawOrderId);
        dc.codGmv += gmv;
      } else {
        dc.prepOrdersSet.add(rawOrderId);
        dc.prepGmv += gmv;
      }
    }

    // State aggregation
    const rawState = (o.customer_state || '').trim();
    const stateName = rawState || 'Unspecified';
    if (!stateCommerceMap.has(stateName)) {
      stateCommerceMap.set(stateName, {
        state: stateName,
        ordersSet: new Set(),
        codOrdersSet: new Set(),
        prepOrdersSet: new Set(),
        citiesSet: new Set(),
        units: 0,
        gmv: 0,
        codGmv: 0,
        prepGmv: 0
      });
    }
    const sc = stateCommerceMap.get(stateName);
    sc.units += qty;
    sc.gmv += gmv;
    if (rawOrderId) {
      sc.ordersSet.add(rawOrderId);
      if (isCod) {
        sc.codOrdersSet.add(rawOrderId);
        sc.codGmv += gmv;
      } else {
        sc.prepOrdersSet.add(rawOrderId);
        sc.prepGmv += gmv;
      }
    }
    if (o.customer_city && o.customer_city.trim()) {
      sc.citiesSet.add(o.customer_city.trim());
    }
  }

  // Pre-dispatch Leakage / Cancelled Orders Analytics
  const cancelledOrderMap = new Map();
  for (const o of currentShopifyOrders) {
    const fin = String(o.financial_status || '').toLowerCase();
    const ful = String(o.fulfillment_status || '').toLowerCase();
    const isCancelled = Boolean(o.cancelled_at) || fin === 'voided' || ful === 'cancelled';
    if (!isCancelled) continue;
    const rawId = String(o.shopify_order_id || o.id || '').trim();
    if (!rawId) continue;
    if (!cancelledOrderMap.has(rawId)) {
      cancelledOrderMap.set(rawId, {
        id: rawId,
        gmv: 0,
        reason: o.cancel_reason || 'Customer Request',
        cancelledAt: o.cancelled_at
      });
    }
    cancelledOrderMap.get(rawId).gmv += (Number(o.total_gmv) || 0);
  }
  let totalCancelledGmv = 0;
  const cancelReasonCounts = {};
  for (const co of cancelledOrderMap.values()) {
    totalCancelledGmv += co.gmv;
    const r = co.reason || 'Customer Request';
    cancelReasonCounts[r] = (cancelReasonCounts[r] || 0) + 1;
  }
  const cancelledOrdersCount = cancelledOrderMap.size;
  const preDispatchLeakage = {
    cancelledOrders: cancelledOrdersCount,
    cancelledGmv: Number(totalCancelledGmv.toFixed(2)),
    cancellationRate: (placedOrders + cancelledOrdersCount) > 0 
      ? Number(((cancelledOrdersCount / (placedOrders + cancelledOrdersCount)) * 100).toFixed(1)) 
      : 0,
    savedCourierFreight: null,
    reasonBreakdown: cancelReasonCounts
  };

  // Liquidity & Basket Dynamics from Order-Level Map
  let highTicketCodOrders = 0;
  let highTicketCodGmv = 0;
  let singleItemOrders = 0;
  let multiItemOrders = 0;
  const dayOfWeekCounts = {
    Sunday: { day: 'Sunday', orders: 0, gmv: 0, codOrders: 0, prepOrders: 0 },
    Monday: { day: 'Monday', orders: 0, gmv: 0, codOrders: 0, prepOrders: 0 },
    Tuesday: { day: 'Tuesday', orders: 0, gmv: 0, codOrders: 0, prepOrders: 0 },
    Wednesday: { day: 'Wednesday', orders: 0, gmv: 0, codOrders: 0, prepOrders: 0 },
    Thursday: { day: 'Thursday', orders: 0, gmv: 0, codOrders: 0, prepOrders: 0 },
    Friday: { day: 'Friday', orders: 0, gmv: 0, codOrders: 0, prepOrders: 0 },
    Saturday: { day: 'Saturday', orders: 0, gmv: 0, codOrders: 0, prepOrders: 0 }
  };
  const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  for (const ord of orderLevelMap.values()) {
    if (ord.isCod && ord.gmv >= 1500) {
      highTicketCodOrders++;
      highTicketCodGmv += ord.gmv;
    }
    if (ord.units > 1 || ord.lineItems > 1) {
      multiItemOrders++;
    } else {
      singleItemOrders++;
    }

    if (ord.date) {
      try {
        const dObj = new Date(`${ord.date}T00:00:00Z`);
        if (!isNaN(dObj.getTime())) {
          const dayName = daysOfWeek[dObj.getUTCDay()];
          if (dayOfWeekCounts[dayName]) {
            dayOfWeekCounts[dayName].orders++;
            dayOfWeekCounts[dayName].gmv += ord.gmv;
            if (ord.isCod) dayOfWeekCounts[dayName].codOrders++;
            else dayOfWeekCounts[dayName].prepOrders++;
          }
        }
      } catch (_) {}
    }
  }

  const liquidityRisk = {
    prepaidCollected: Number((prepGmv - prepaidRefunds).toFixed(2)),
    codAtRisk: Number(codGmv.toFixed(2)),
    codOrders,
    prepOrders,
    codRatio: placedOrders > 0 ? Number(((codOrders / placedOrders) * 100).toFixed(1)) : 0,
    prepRatio: placedOrders > 0 ? Number(((prepOrders / placedOrders) * 100).toFixed(1)) : 0,
    highTicketCodOrders,
    highTicketCodGmv: Number(highTicketCodGmv.toFixed(2))
  };

  const basketMetrics = {
    singleItemOrders,
    multiItemOrders,
    avgUpt: placedOrders > 0 ? Number((placedUnits / placedOrders).toFixed(2)) : 0,
    cartExpansionRate: placedOrders > 0 ? Number(((multiItemOrders / placedOrders) * 100).toFixed(1)) : 0
  };

  const stateBreakdown = Array.from(stateCommerceMap.values()).map(s => {
    const sOrders = s.ordersSet.size;
    const sCodOrders = s.codOrdersSet.size;
    const sPrepOrders = s.prepOrdersSet.size;
    return {
      state: s.state,
      orders: sOrders,
      units: s.units,
      gmv: Number(s.gmv.toFixed(2)),
      codOrders: sCodOrders,
      codGmv: Number(s.codGmv.toFixed(2)),
      prepOrders: sPrepOrders,
      prepGmv: Number(s.prepGmv.toFixed(2)),
      codRatio: sOrders > 0 ? Number(((sCodOrders / sOrders) * 100).toFixed(1)) : 0,
      prepRatio: sOrders > 0 ? Number(((sPrepOrders / sOrders) * 100).toFixed(1)) : 0,
      aov: sOrders > 0 ? Number((s.gmv / sOrders).toFixed(2)) : 0,
      citiesCount: s.citiesSet.size
    };
  }).sort((a, b) => b.orders - a.orders);

  const dayOfWeekDistribution = Object.values(dayOfWeekCounts).map(d => ({
    ...d,
    gmv: Number(d.gmv.toFixed(2)),
    codRatio: d.orders > 0 ? Number(((d.codOrders / d.orders) * 100).toFixed(1)) : 0,
    aov: d.orders > 0 ? Number((d.gmv / d.orders).toFixed(2)) : 0
  }));

  // 7. Order-Level Cohort Fulfillment & Financial Roll-Up
  const distinctMatchedOrderIds = new Set();
  const distinctDeliveredOrderIds = new Set();
  const distinctInTransitOrderIds = new Set();
  const distinctNdrOrderIds = new Set();
  const distinctRtoOrderIds = new Set();

  const unverifiedCommerceOutcomes = { lines: 0, grossValue: 0 };
  let deliveredShipmentsCount = 0;
  let inTransitShipmentsCount = 0;
  let ndrShipmentsCount = 0;
  let rtoShipmentsCount = 0;

  let deliveredOrdersCount = 0;
  let deliveredUnitsCount = 0;
  let inTransitOrdersCount = 0;
  let ndrOrdersCount = 0;
  let rtoOrdersCount = 0;
  let grossDeliveredRevenue = 0;
  let realizedCogs = 0;
  let totalCohortFreight = 0;
  let baseCohortFreight = 0;
  let courierGstCohort = 0;
  let forwardFreightCohort = 0;
  let rtoFreightCohort = 0;
  let weightDiscrepancyCohort = 0;
  let codChargesCohort = 0;
  
  let prepaidCashCollected = 0;
  let prepaidDeliveredOrdersCount = 0;
  let prepaidDeliveredGmv = 0;

  let deliveredCodOrdersCount = 0;
  let deliveredCodGross = 0;
  let deliveredCodDeductions = 0;
  let estimatedNetCodReceivable = 0;

  let codInTransitGmv = 0;
  let codInTransitOrdersCount = 0;
  let codNdrGmv = 0;
  let codNdrOrdersCount = 0;
  let codAwaitingGmv = 0;
  let codAwaitingOrdersCount = 0;
  let codRtoGmv = 0;
  let codRtoOrdersCount = 0;

  let inTransitTotalGmv = 0;
  let ndrTotalGmv = 0;
  let awaitingTotalGmv = 0;
  let prepaidInTransitGmv = 0;
  let prepaidNdrGmv = 0;
  let prepaidAwaitingGmv = 0;

  // Per-Product Financial Map
  const productFinancialMap = new Map();
  for (const p of products) {
    const s = financialKey(p);
    const attrMeta = skuMetaSpendMap.get(s) || { baseSpend: 0, totalSpend: 0 };
    productFinancialMap.set(s, {
      product: p,
      productId: p.id,
      sku: p.sku,
      productName: p.name,
      imageUrl: p.featured_image_url || p.image_url || null,
      productImageUrl: p.featured_image_url || p.image_url || null,
      shopifyOrders: 0,
      placedUnits: 0,
      placedGmv: 0,
      codOrders: 0,
      prepOrders: 0,
      codPlacedUnits: 0,
      prepPlacedUnits: 0,
      codPlacedGmv: 0,
      prepPlacedGmv: 0,
      cohortShipments: 0,
      deliveredOrders: 0,
      deliveredUnits: 0,
      codDeliveredOrders: 0,
      prepDeliveredOrders: 0,
      codDeliveredUnits: 0,
      prepDeliveredUnits: 0,
      inTransitOrders: 0,
      codTransitOrders: 0,
      prepTransitOrders: 0,
      ndrOrders: 0,
      codNdrOrders: 0,
      prepNdrOrders: 0,
      rtoOrders: 0,
      codRtoOrders: 0,
      prepRtoOrders: 0,
      inTransitGmv: 0,
      ndrGmv: 0,
      awaitingGmv: 0,
      awaitingOrders: 0,
      deliveredRevenue: 0,
      codDeliveredRevenue: 0,
      prepDeliveredRevenue: 0,
      baseNetRevenue: 0,
      outputGst: 0,
      realizedCogs: 0,
      shippingFreight: 0,
      baseShippingFreight: 0,
      courierGst: 0,
      forwardFreightCohort: 0,
      rtoFreightCohort: 0,
      weightDiscrepancyCohort: 0,
      codChargesCohort: 0,
      pgFees: 0,
      checkoutFees: 0,
      refundReversal: 0,
      prepRefunds: 0,
      attributedMetaBaseSpend: attrMeta.baseSpend,
      attributedMetaTotalSpend: attrMeta.totalSpend,
      landedCogsUnit: p.landed_cogs != null ? Number(p.landed_cogs) : null,
      packagingCostUnit: p.packaging_cost != null ? Number(p.packaging_cost) : null,
      productGstSlab: p.product_gst_slab != null ? Number(p.product_gst_slab) : null,
      isConfigured: p.landed_cogs != null && p.packaging_cost != null && p.product_gst_slab != null
    });
  }

  // Build per-SKU distinct Shopify order-ID sets BEFORE the main loop
  // (shopify_orders has one row per order-line / SKU, NOT one row per order)
  const skuDistinctOrderIds = new Map(); // sku -> Set<shopify_order_id>
  const skuDistinctCodOrderIds = new Map(); // sku -> Set<shopify_order_id> for COD orders
  const skuDistinctPrepaidOrderIds = new Map(); // sku -> Set<shopify_order_id> for prepaid orders
  for (const ord of validShopifyOrders) {
    const sSku = orderFinancialKey(ord);
    const ordId = String(ord.shopify_order_id || ord.id || '').trim();
    if (!ordId) continue;
    if (!skuDistinctOrderIds.has(sSku)) {
      skuDistinctOrderIds.set(sSku, new Set());
      skuDistinctCodOrderIds.set(sSku, new Set());
      skuDistinctPrepaidOrderIds.set(sSku, new Set());
    }
    skuDistinctOrderIds.get(sSku).add(ordId);
    const isCodRow = (ord.payment_gateway || '').toUpperCase() === 'COD';
    if (isCodRow) {
      skuDistinctCodOrderIds.get(sSku).add(ordId);
    } else {
      skuDistinctPrepaidOrderIds.get(sSku).add(ordId);
    }
  }

  // Populate product financial map with DISTINCT order counts per SKU
  for (const [sSku, pf] of productFinancialMap.entries()) {
    const ordSet = skuDistinctOrderIds.get(sSku);
    if (ordSet) {
      pf.shopifyOrders = ordSet.size;
    }
  }

  // Equal Division of Unallocated Meta Spend Across Actively Sold Products for the Time Period
  // User Directive: When advertising spend is not allocated (not filtered for a specific product),
  // divide it equally across actively sold products for that time period.
  const activeFinancialEntries = Array.from(productFinancialMap.values()).filter(pf => {
    const st = String(pf.product?.status || '').toLowerCase().trim();
    return !st || st === 'active';
  });

  const activelySoldEntries = activeFinancialEntries.filter(pf => (pf.shopifyOrders || 0) > 0);

  const targetAllocEntries = !isAllProduct ? [...productFinancialMap].filter(([key]) => targetKeys.has(key)).map(([, pf]) => pf)
    : activelySoldEntries.length > 0
    ? activelySoldEntries
    : (activeFinancialEntries.length > 0 ? activeFinancialEntries : Array.from(productFinancialMap.values()));

  if (!mixedSources && unallocatedMetaBaseSpend > 0 && targetAllocEntries.length > 0) {
    let unallocAllocatedSoFar = 0;
    targetAllocEntries.forEach((pf, idx) => {
      let share = Number((unallocatedMetaBaseSpend / targetAllocEntries.length).toFixed(2));
      if (idx === targetAllocEntries.length - 1) {
        share = Number((unallocatedMetaBaseSpend - unallocAllocatedSoFar).toFixed(2));
      } else {
        unallocAllocatedSoFar += share;
      }
      pf.unallocatedMetaShare = share;
      pf.directMetaBaseSpend = pf.attributedMetaBaseSpend;
      pf.attributedMetaBaseSpend = Number((pf.attributedMetaBaseSpend + share).toFixed(2));
      pf.attributedMetaTotalSpend = Number((pf.attributedMetaBaseSpend * 1.18).toFixed(2));
    });

    const allocatedProducts = new Set(targetAllocEntries);
    for (const pf of productFinancialMap.values()) {
      if (!allocatedProducts.has(pf)) {
        pf.unallocatedMetaShare = 0;
        pf.directMetaBaseSpend = pf.attributedMetaBaseSpend;
        pf.attributedMetaTotalSpend = Number((pf.attributedMetaBaseSpend * 1.18).toFixed(2));
      }
    }
  } else {
    for (const pf of productFinancialMap.values()) {
      pf.unallocatedMetaShare = 0;
      pf.directMetaBaseSpend = pf.attributedMetaBaseSpend;
      pf.attributedMetaTotalSpend = Number((pf.attributedMetaBaseSpend * 1.18).toFixed(2));
    }
  }

  // Group valid Shopify order lines by distinct order ID (commercial order grain)
  const ordersById = new Map();
  for (const ord of validShopifyOrders) {
    const ordIdent = String(ord.shopify_order_id || ord.id || '').trim();
    if (!ordIdent) continue;
    if (!ordersById.has(ordIdent)) {
      ordersById.set(ordIdent, []);
    }
    ordersById.get(ordIdent).push(ord);
  }

  // Evaluate each Shopify order against its Shiprocket ledger shipment status & AWBs
  // Dynamic AWB shipping charges are apportioned proportionally among the order's items
  for (const [ordIdent, orderLines] of ordersById.entries()) {
    const cleanOrd = ordIdent.replace(/^#/, '');
    const hashOrd = '#' + cleanOrd;
    const fulfillment = fulfillmentOrders.get(cleanOrd.toUpperCase());
    const matchedParcels = fulfillmentParcels.get(fulfillment?.commerceOrder) ?? [];
    const parcelKey = (carrier, awb) => JSON.stringify([String(carrier ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''), String(awb ?? '').trim().toUpperCase()]);
    const verifiedShiprocketParcels = mixedSources ? new Set(matchedParcels
      .filter(parcel => parcel.awb && parcel.providers.includes('shiprocket'))
      .map(parcel => parcelKey(parcel.courier, parcel.awb))) : null;

    // Fetch distinct shipments for this order (deduplicated by AWB)
    const rawShipments = [
      ...(orderLedgerMap.get(ordIdent) || []),
      ...(orderLedgerMap.get(cleanOrd) || []),
      ...(orderLedgerMap.get(hashOrd) || [])
    ];
    const distinctShipmentMap = new Map();
    for (const s of rawShipments) {
      if (verifiedShiprocketParcels && !verifiedShiprocketParcels.has(parcelKey(s.courier_name, s.awb_code))) continue;
      const awbKey = String(s.awb_code || s.id || '').trim();
      if (awbKey && !distinctShipmentMap.has(awbKey)) {
        distinctShipmentMap.set(awbKey, s);
      }
    }
    const orderShipments = Array.from(distinctShipmentMap.values());

    // Aggregate shipments costs for this order
    let orderTotalDeductions = 0;
    let orderBaseFreight = 0;
    let orderCourierGst = 0;
    let orderForwardFreight = 0;
    let orderRtoFreight = 0;
    let orderWeightDiscrepancy = 0;
    let orderCodCharges = 0;

    let isOrderDelivered = false;
    let isOrderRto = false;
    let isOrderNdr = false;
    let isOrderTransit = false;

    for (const s of orderShipments) {
      const cost = getDynamicShipmentCosts(s);
      orderTotalDeductions += cost.totalDeductions;
      orderBaseFreight += cost.baseFreight;
      orderCourierGst += cost.gstDeducted;
      orderForwardFreight += cost.forwardFreight;
      orderRtoFreight += cost.rtoFreight;
      orderWeightDiscrepancy += cost.weightDiscrepancy;
      orderCodCharges += cost.codCharges;

      const canonical = classifyShiprocketShipmentStatus(s.status, s.raw_status);
      if (canonical === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
        isOrderDelivered = true;
      } else if (canonical === CANONICAL_SHIPMENT_STATUS.FINAL_RTO) {
        isOrderRto = true;
      } else if (canonical === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) {
        // The parcel is still coming back, so neither the sale nor the stock is reversed yet.
        isOrderTransit = true;
      } else if (canonical === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR || (s.status || '').toUpperCase().includes('NDR') || (s.raw_status || '').toUpperCase().includes('UNDELIVERED')) {
        isOrderNdr = true;
      } else if (canonical === CANONICAL_SHIPMENT_STATUS.IN_TRANSIT || (s.status || '').toUpperCase().includes('TRANSIT') || (s.raw_status || '').toUpperCase().includes('TRANSIT') || (s.raw_status || '').toUpperCase().includes('SHIPPED') || (s.raw_status || '').toUpperCase().includes('OFD')) {
        isOrderTransit = true;
      }
    }

    if (mixedSources) {
      isOrderDelivered = fulfillment?.status === 'DELIVERED';
      isOrderRto = fulfillment?.status === 'FINAL_RTO';
      isOrderNdr = fulfillment?.status === 'ACTIVE_NDR';
      isOrderTransit = fulfillment?.status === 'IN_TRANSIT' || fulfillment?.status === 'ACTIVE_RTO';
    }

    // Commerce is authoritative for the payment mode when the carrier has no verified value.
    const canonicalMode = resolveCanonicalPaymentMode(fulfillment?.payment || orderShipments[0]?.payment_mode, orderLines[0]?.payment_gateway);
    const isPrepaid = canonicalMode === 'Prepaid';

    // Calculate order totals across all lines
    let orderTotalGmv = 0;
    let orderTotalRefund = 0;
    let orderTotalQty = 0;
    let orderTotalRecognizedCogs = 0;
    let orderTotalRecognizedPkg = 0;

    // Pre-calculate line economics
    const lineDetails = [];
    for (const ord of orderLines) {
      const sSku = orderFinancialKey(ord);
      const pf = productFinancialMap.get(sSku);
      const ordGmv = Number(ord.total_gmv) || 0;
      const lineRefund = Math.min(ordGmv, Math.max(0, Number(ord.refunded_amount) || 0));
      const qty = (ord.quantity != null) ? Math.max(1, parseInt(ord.quantity, 10)) : 1;

      orderTotalGmv += ordGmv;
      orderTotalRefund += lineRefund;
      orderTotalQty += qty;

      const skuVersions = costHistoryMap.get(sSku.startsWith('variant:') ? ord.product_id : normalizeSku(ord.sku)) || [];
      const costVer = resolveCostVersion(ord.date || ord.created_at, skuVersions);
      let effectiveLineUnitCogs = pf?.landedCogsUnit;
      if (costVer && costVer.landed_cogs != null && !isNaN(costVer.landed_cogs)) {
        effectiveLineUnitCogs = parseFloat(costVer.landed_cogs);
      }
      const isLineCogsConfigured = effectiveLineUnitCogs !== null && effectiveLineUnitCogs !== undefined && !isNaN(effectiveLineUnitCogs);
      const lineRecognizedCogs = isLineCogsConfigured ? (qty * effectiveLineUnitCogs) : 0;

      let effectiveLinePackagingCost = pf?.packagingCostUnit;
      if (costVer && costVer.packaging_cost != null && !isNaN(costVer.packaging_cost)) {
        effectiveLinePackagingCost = parseFloat(costVer.packaging_cost);
      } else if (mixedSources && pf?.product?.source_provider === 'SHOPIFY' && effectiveLinePackagingCost === 0) {
        effectiveLinePackagingCost = null;
      }
      const isLinePkgConfigured = effectiveLinePackagingCost !== null && effectiveLinePackagingCost !== undefined && !isNaN(effectiveLinePackagingCost);
      const lineRecognizedPackaging = isLinePkgConfigured ? (qty * effectiveLinePackagingCost) : 0;

      orderTotalRecognizedCogs += lineRecognizedCogs;
      orderTotalRecognizedPkg += lineRecognizedPackaging;

      lineDetails.push({
        ord,
        sSku,
        pf,
        ordGmv,
        lineRefund,
        qty,
        isLineCogsConfigured,
        lineRecognizedCogs,
        isLinePkgConfigured,
        lineRecognizedPackaging
      });
    }
    const dailyDriver = getDailyPnlDriver(orderLines[0]?.date);
    if (dailyDriver) {
      dailyDriver.placedGmv += orderTotalGmv;
      dailyDriver.placedUnits += orderTotalQty;
      dailyDriver.placedOrders.add(ordIdent);
      if (isPrepaid) dailyDriver.prepaidGmv += orderTotalGmv;
      dailyDriver.refundReversal += orderTotalRefund;
      dailyDriver.placedCogs += orderTotalRecognizedCogs;
      dailyDriver.orders.set(ordIdent, orderLines);
      for (const line of lineDetails) {
        const day = dailyProduct(dailyDriver, line.sSku);
        day.units += line.qty;
        day.packaging += line.lineRecognizedPackaging;
        if (isPrepaid) {
          day.prepaidSales += line.ordGmv;
          day.prepaidUnits += line.qty;
          day.prepaidRefunds += line.lineRefund;
        } else {
          day.codSales += line.ordGmv;
          day.codUnits += line.qty;
          day.codRefunds += line.lineRefund;
        }
      }
    }

    // Accumulate placed units, GMV, and payment mode totals per line/SKU
    if (isPrepaid) {
      prepaidCashCollected += orderTotalGmv;
    }

    for (const ld of lineDetails) {
      const pf = ld.pf;
      if (pf) {
        pf.placedUnits += ld.qty;
        pf.placedGmv += ld.ordGmv;
        pf.refundReversal += ld.lineRefund;
        if (isPrepaid) pf.prepRefunds += ld.lineRefund;
        if (!ld.isLineCogsConfigured) {
          pf.hasMissingHistoricalCogs = true;
          pf.missingCogsOrders = (pf.missingCogsOrders || 0) + 1;
          pf.missingCogsAmount = (pf.missingCogsAmount || 0) + ld.ordGmv;
        } else {
          pf.grossCogsActivity = (pf.grossCogsActivity || 0) + ld.lineRecognizedCogs;
        }
        if (!ld.isLinePkgConfigured) {
          pf.hasMissingHistoricalPackaging = true;
          pf.missingPackagingOrders = (pf.missingPackagingOrders || 0) + 1;
        } else {
          pf.grossPackagingActivity = (pf.grossPackagingActivity || 0) + ld.lineRecognizedPackaging;
        }

        if (isPrepaid) {
          pf.prepOrders++;
          pf.prepPlacedGmv = (pf.prepPlacedGmv || 0) + ld.ordGmv;
          pf.prepPlacedUnits += ld.qty;
        } else {
          pf.codOrders++;
          pf.codPlacedGmv = (pf.codPlacedGmv || 0) + ld.ordGmv;
          pf.codPlacedUnits += ld.qty;
        }
      }
    }

    if (mixedSources) {
      if (fulfillment) distinctMatchedOrderIds.add(ordIdent);
      for (const parcel of matchedParcels) {
        if (parcel.status === 'DELIVERED') deliveredShipmentsCount++;
        else if (parcel.status === 'FINAL_RTO') rtoShipmentsCount++;
        else if (parcel.status === 'ACTIVE_NDR') ndrShipmentsCount++;
        else if (parcel.status === 'IN_TRANSIT' || parcel.status === 'ACTIVE_RTO') inTransitShipmentsCount++;
      }

      if (isOrderDelivered) {
        distinctDeliveredOrderIds.add(ordIdent);
        deliveredOrdersCount++;
        if (isPrepaid) prepaidDeliveredOrdersCount++;
        else deliveredCodOrdersCount++;
      } else if (isOrderRto) {
        distinctRtoOrderIds.add(ordIdent);
        rtoOrdersCount++;
        if (!isPrepaid) codRtoOrdersCount++;
      } else if (isOrderNdr) {
        distinctNdrOrderIds.add(ordIdent);
        ndrOrdersCount++;
        if (!isPrepaid) codNdrOrdersCount++;
      } else if (isOrderTransit) {
        distinctInTransitOrderIds.add(ordIdent);
        inTransitOrdersCount++;
        if (!isPrepaid) codInTransitOrdersCount++;
      } else if (['NEW', 'PICKUP_PENDING'].includes(fulfillment?.status) && !isPrepaid) {
        codAwaitingOrdersCount++;
      }

      const outcomes = verifyCommerceLineOutcomes(orderLines, matchedParcels);
      let verifiedDeliveredGmv = 0;
      for (const [index, line] of lineDetails.entries()) {
        const { pf, qty, ordGmv, lineRefund, isLineCogsConfigured, lineRecognizedCogs } = line;
        const realizedGmv = ordGmv - lineRefund;
        switch (outcomes[index]) {
          case 'DELIVERED':
            deliveredUnitsCount += qty;
            grossDeliveredRevenue += realizedGmv;
            realizedCogs += lineRecognizedCogs;
            if (dailyDriver) dailyDriver.deliveredRevenue += realizedGmv;
            verifiedDeliveredGmv += realizedGmv;
            if (isPrepaid) prepaidDeliveredGmv += realizedGmv;
            else deliveredCodGross += realizedGmv;
            if (pf) {
              pf.deliveredOrders++;
              pf.deliveredUnits += qty;
              pf.deliveredRevenue += realizedGmv;
              pf.realizedCogs += lineRecognizedCogs;
              if (isPrepaid) {
                pf.prepDeliveredOrders++;
                pf.prepDeliveredUnits += qty;
                pf.prepDeliveredRevenue += realizedGmv;
                pf.prepGmv = (pf.prepGmv || 0) + realizedGmv;
              } else {
                pf.codDeliveredOrders++;
                pf.codDeliveredUnits += qty;
                pf.codDeliveredRevenue += realizedGmv;
              }
            }
            break;
          case 'FINAL_RTO':
            if (!isPrepaid) codRtoGmv += ordGmv;
            if (dailyDriver) {
              recordDailyReturn(dailyDriver, line, isPrepaid);
              if (!isPrepaid) {
                dailyDriver.rtoReversal += ordGmv;
                dailyDriver.refundReversal -= lineRefund;
              }
              if (isLineCogsConfigured && !keepsProductCost(isPrepaid, line)) dailyDriver.rtoCogs += lineRecognizedCogs;
            }
            if (pf) {
              pf.rtoOrders++;
              if (isPrepaid) pf.prepRtoOrders++;
              else {
                pf.codRtoOrders++;
                pf.rtoReturnsReversal = (pf.rtoReturnsReversal || 0) + ordGmv;
                // The COD RTO reversal already removes the full line value
                pf.refundReversal -= lineRefund;
              }
              if (isPrepaid && !keepsProductCost(isPrepaid, line)) pf.prepRefundedReturnUnits = (pf.prepRefundedReturnUnits || 0) + qty;
              if (isLineCogsConfigured && !keepsProductCost(isPrepaid, line)) pf.rtoCogsReversal = (pf.rtoCogsReversal || 0) + lineRecognizedCogs;
            }
            break;
          case 'ACTIVE_NDR':
            ndrTotalGmv += ordGmv;
            if (isPrepaid) prepaidNdrGmv += ordGmv;
            else codNdrGmv += ordGmv;
            if (pf) {
              pf.ndrOrders++;
              if (isPrepaid) pf.prepNdrOrders++;
              else pf.codNdrOrders++;
              pf.ndrGmv = (pf.ndrGmv || 0) + ordGmv;
            }
            break;
          case 'IN_TRANSIT':
            inTransitTotalGmv += ordGmv;
            if (isPrepaid) prepaidInTransitGmv += ordGmv;
            else codInTransitGmv += ordGmv;
            if (pf) {
              pf.inTransitOrders++;
              if (isPrepaid) pf.prepTransitOrders++;
              else pf.codTransitOrders++;
              pf.inTransitGmv = (pf.inTransitGmv || 0) + ordGmv;
            }
            break;
          case 'NEW':
            awaitingTotalGmv += ordGmv;
            if (isPrepaid) prepaidAwaitingGmv += ordGmv;
            else codAwaitingGmv += ordGmv;
            if (pf) {
              pf.awaitingOrders = (pf.awaitingOrders || 0) + 1;
              pf.awaitingGmv = (pf.awaitingGmv || 0) + ordGmv;
            }
            break;
          default:
            unverifiedCommerceOutcomes.lines++;
            unverifiedCommerceOutcomes.grossValue += ordGmv;
            if (pf) pf.hasUnverifiedFulfillmentOutcome = true;
        }
      }
      if (!isPrepaid && verifiedDeliveredGmv > 0) {
        deliveredCodDeductions += orderTotalDeductions;
        estimatedNetCodReceivable += Math.max(0, verifiedDeliveredGmv - orderTotalDeductions);
      }
      continue;
    }

    if (orderShipments.length > 0) {
      distinctMatchedOrderIds.add(ordIdent);

      if (isOrderDelivered) {
        deliveredShipmentsCount += orderShipments.length;
      } else if (isOrderNdr) {
        ndrShipmentsCount += orderShipments.length;
      } else if (isOrderRto) {
        rtoShipmentsCount += orderShipments.length;
      } else if (isOrderTransit) {
        inTransitShipmentsCount += orderShipments.length;
      }

      // Order outcome tracking
      if (isOrderDelivered) {
        const orderRealizedGmv = orderTotalGmv - orderTotalRefund;
        distinctDeliveredOrderIds.add(ordIdent);
        deliveredOrdersCount++;
        deliveredUnitsCount += orderTotalQty;
        grossDeliveredRevenue += orderRealizedGmv;
        realizedCogs += orderTotalRecognizedCogs;
        if (dailyDriver) dailyDriver.deliveredRevenue += orderRealizedGmv;

        if (isPrepaid) {
          prepaidDeliveredOrdersCount++;
          prepaidDeliveredGmv += orderRealizedGmv;
        } else {
          deliveredCodOrdersCount++;
          deliveredCodGross += orderRealizedGmv;
          deliveredCodDeductions += orderTotalDeductions;
          const netCod = orderTotalDeductions > 0 ? Math.max(0, orderRealizedGmv - orderTotalDeductions) : orderRealizedGmv;
          estimatedNetCodReceivable += netCod;
        }

        for (const ld of lineDetails) {
          const pf = ld.pf;
          if (pf) {
            const lineRealizedGmv = ld.ordGmv - ld.lineRefund;
            pf.deliveredOrders++;
            pf.deliveredUnits += ld.qty;
            pf.deliveredRevenue += lineRealizedGmv;
            if (ld.isLineCogsConfigured) pf.realizedCogs += ld.lineRecognizedCogs;
            if (isPrepaid) {
              pf.prepDeliveredOrders++;
              pf.prepDeliveredUnits += ld.qty;
              pf.prepDeliveredRevenue += lineRealizedGmv;
              pf.prepGmv = (pf.prepGmv || 0) + lineRealizedGmv;
            } else {
              pf.codDeliveredOrders++;
              pf.codDeliveredUnits += ld.qty;
              pf.codDeliveredRevenue += lineRealizedGmv;
            }
          }
        }
      } else if (isOrderRto) {
        distinctRtoOrderIds.add(ordIdent);
        rtoOrdersCount++;
        if (!isPrepaid) {
          codRtoOrdersCount++;
          codRtoGmv += orderTotalGmv;
        }
        if (dailyDriver) {
          if (!isPrepaid) {
            dailyDriver.rtoReversal += orderTotalGmv;
            dailyDriver.refundReversal -= orderTotalRefund;
          }
          for (const line of lineDetails) {
            recordDailyReturn(dailyDriver, line, isPrepaid);
            if (!keepsProductCost(isPrepaid, line)) dailyDriver.rtoCogs += line.lineRecognizedCogs;
          }
        }
        for (const ld of lineDetails) {
          const pf = ld.pf;
          if (pf) {
            pf.rtoOrders++;
            if (isPrepaid) pf.prepRtoOrders++;
            else pf.codRtoOrders++;
            // Only COD RTO reverses placed GMV revenue (customer never paid).
            // Prepaid orders are collected upfront and reshipped upon RTO; genuine cancellations are tracked via Shopify refunds.
            if (!isPrepaid) {
              pf.rtoReturnsReversal = (pf.rtoReturnsReversal || 0) + ld.ordGmv;
              pf.refundReversal -= ld.lineRefund;
            }
            if (isPrepaid && !keepsProductCost(isPrepaid, ld)) pf.prepRefundedReturnUnits = (pf.prepRefundedReturnUnits || 0) + ld.qty;
            if (ld.isLineCogsConfigured && !keepsProductCost(isPrepaid, ld)) {
              pf.rtoCogsReversal = (pf.rtoCogsReversal || 0) + ld.lineRecognizedCogs;
            }
          }
        }
      } else if (isOrderNdr) {
        distinctNdrOrderIds.add(ordIdent);
        ndrOrdersCount++;
        ndrTotalGmv += orderTotalGmv;
        if (!isPrepaid) {
          codNdrOrdersCount++;
          codNdrGmv += orderTotalGmv;
        } else {
          prepaidNdrGmv += orderTotalGmv;
        }
        for (const ld of lineDetails) {
          const pf = ld.pf;
          if (pf) {
            pf.ndrOrders++;
            if (isPrepaid) pf.prepNdrOrders++;
            else pf.codNdrOrders++;
            pf.ndrGmv = (pf.ndrGmv || 0) + ld.ordGmv;
          }
        }
      } else if (isOrderTransit) {
        distinctInTransitOrderIds.add(ordIdent);
        inTransitOrdersCount++;
        inTransitTotalGmv += orderTotalGmv;
        if (!isPrepaid) {
          codInTransitOrdersCount++;
          codInTransitGmv += orderTotalGmv;
        } else {
          prepaidInTransitGmv += orderTotalGmv;
        }
        for (const ld of lineDetails) {
          const pf = ld.pf;
          if (pf) {
            pf.inTransitOrders++;
            if (isPrepaid) pf.prepTransitOrders++;
            else pf.codTransitOrders++;
            pf.inTransitGmv = (pf.inTransitGmv || 0) + ld.ordGmv;
          }
        }
      }
    } else {
      // No ledger entry yet (Awaiting Dispatch / Pending Manifest)
      awaitingTotalGmv += orderTotalGmv;
      if (!isPrepaid) {
        codAwaitingOrdersCount++;
        codAwaitingGmv += orderTotalGmv;
      } else {
        prepaidAwaitingGmv += orderTotalGmv;
      }
      for (const ld of lineDetails) {
        const pf = ld.pf;
        if (pf) {
          pf.awaitingOrders = (pf.awaitingOrders || 0) + 1;
          pf.awaitingGmv = (pf.awaitingGmv || 0) + ld.ordGmv;
        }
      }
    }
  }

  if (connectedFulfillment) {
    connectedFulfillment.unverifiedCommerceOutcomes = {
      lines: unverifiedCommerceOutcomes.lines,
      grossValue: Number(unverifiedCommerceOutcomes.grossValue.toFixed(2))
    };
  }

  // Active undelivered COD value = In-Transit + NDR + Awaiting Dispatch
  const codPending = codInTransitGmv + codNdrGmv + codAwaitingGmv;
  // Total in-transit floating pipeline across all payment modes (WIP)
  const portfolioInTransitPipelineGmv = Number((inTransitTotalGmv + ndrTotalGmv + awaitingTotalGmv).toFixed(2));

  // 7b. Solution A: Actual Dispatched Shipments Freight & Product AWB Apportionment for Live Actuals
  // In Live Actuals, shipping charges reflect actual shipments dispatched/manifested during the selected date window [cleanStart, cleanEnd].
  // Order-level AWB shipping charges are proportionally apportioned among product line items by quantity.
  const dispatchedShipments = [];
  const seenDispatchedAwbs = new Set();
  let shiprocketFreightIncomplete = false;
  let shiprocketTaxIncomplete = false;

  for (const l of allShiprocketLedgers) {
    const rawAwb = String(l.awb_code || '').trim();
    if (!rawAwb || rawAwb.startsWith('PENDING_') || rawAwb.startsWith('SR_')) continue;
    const cancelled = l.status === 'CANCELLED' || l.raw_status === 'CANCELLED';

    if (targetMode && l.payment_mode && l.payment_mode.toUpperCase() !== targetMode.toUpperCase()) {
      continue;
    }

    const dispatchDate = (l.awb_assign_date || l.order_date || '').substring(0, 10);
    if (!dispatchDate) continue;
    if (cleanEnd && dispatchDate > cleanEnd) continue;

    const priorDispatch = cleanStart && dispatchDate < cleanStart;
    const adjustmentFrom = priorDispatch || cancelled ? cleanStart || dispatchDate : null;
    if (adjustmentFrom && !entriesForShipment(l)?.some(entry => entry.date >= adjustmentFrom)) continue;
    if (seenDispatchedAwbs.has(rawAwb)) continue;
    seenDispatchedAwbs.add(rawAwb);
    dispatchedShipments.push({ ...l, adjustmentFrom });
  }

  const parcelsPerOrder = new Map();
  for (const shipment of allShiprocketLedgers) {
    const orderId = String(shipment.order_id || shipment.channel_order_id || '').replace(/^#/, '');
    if (!orderId || !shipment.awb_code) continue;
    if (!parcelsPerOrder.has(orderId)) parcelsPerOrder.set(orderId, new Set());
    parcelsPerOrder.get(orderId).add(String(shipment.awb_code));
  }

  // Couriers record one SKU per parcel, so the full Shopify basket decides how a parcel's cost is shared.
  const orderIdsNeedingLookup = [];
  for (const s of dispatchedShipments) {
    const cleanOid = String(s.order_id || s.channel_order_id || '').replace(/^#/, '');
    if (cleanOid && (!isAllProduct || (!ordersById.has(cleanOid) && !ordersById.has('#' + cleanOid)))) orderIdsNeedingLookup.push(cleanOid);
  }
  // A product filter hides the other items in a basket, so read those orders in full.
  if (!isAllProduct) orderIdsNeedingLookup.push(...[...ordersById.keys()].map(id => id.replace(/^#/, '')));

  const fullBaskets = new Map();
  const uniqueLookupIds = [...new Set(orderIdsNeedingLookup)];
  for (let index = 0; index < uniqueLookupIds.length; index += 1000) {
    const batch = uniqueLookupIds.slice(index, index + 1000);
    const placeholders = batch.map(() => '?').join(',');
    const lines = await queryAllAsync(`
      SELECT shopify_order_id, sku, product_id, quantity
      FROM shopify_orders
      WHERE tenant_id = ? AND (shopify_order_id IN (${placeholders}) OR shopify_order_id IN (${placeholders}))
    `, [cleanTenantId, ...batch, ...batch.map(id => '#' + id)]);
    for (const line of lines) {
      const orderId = String(line.shopify_order_id).replace(/^#/, '');
      if (!fullBaskets.has(orderId)) fullBaskets.set(orderId, []);
      fullBaskets.get(orderId).push(line);
    }
  }

  for (const s of dispatchedShipments) {
    const cost = getDynamicShipmentCosts(s, s.adjustmentFrom);
    const freightDate = s.adjustmentFrom || String(s.awb_assign_date || s.order_date || '').slice(0, 10);
    const freightDriver = getDailyPnlDriver(freightDate);

    const cleanOid = String(s.order_id || s.channel_order_id || '').replace(/^#/, '');
    const sSku = String(s.sku || '').trim().toUpperCase();

    const basket = fullBaskets.get(cleanOid) || ordersById.get(cleanOid) || ordersById.get('#' + cleanOid);
    const hasParcelSku = sSku && sSku !== 'MULTI' && sSku !== 'UNKNOWN';
    // When an order was split into parcels, the courier's SKU is the only evidence of what each one held.
    const assignedLines = basket?.length && !(hasParcelSku && parcelsPerOrder.get(cleanOid)?.size > 1)
      ? basket.map(line => ({ key: orderFinancialKey(line), qty: Math.max(1, parseInt(line.quantity, 10) || 1) }))
      : [{ key: sSku || 'UNMAPPED', qty: 1 }];

    const orderTotalQty = assignedLines.reduce((sum, item) => sum + item.qty, 0);

    assignedLines.forEach(item => {
      const normSku = item.key;
      if (targetSku && !targetKeys.has(normSku)) {
        return; // Skip if filtered for a different SKU
      }
      const fraction = orderTotalQty > 0 ? (item.qty / orderTotalQty) : (1 / assignedLines.length);
      if (freightDriver) {
        freightDriver.freight += fraction * (cost.totalDeductions ?? 0);
        freightDriver.freightBeforeGst += fraction * (cost.baseFreight ?? 0);
      }

      shiprocketFreightIncomplete ||= cost.totalDeductions === null;
      shiprocketTaxIncomplete ||= cost.gstDeducted === null;
      totalCohortFreight += fraction * cost.totalDeductions;
      baseCohortFreight += fraction * cost.baseFreight;
      courierGstCohort += fraction * cost.gstDeducted;
      forwardFreightCohort += fraction * cost.forwardFreight;
      rtoFreightCohort += fraction * cost.rtoFreight;
      weightDiscrepancyCohort += fraction * cost.weightDiscrepancy;
      codChargesCohort += fraction * cost.codCharges;

      let pf = productFinancialMap.get(normSku);
      if (!pf) {
        const prodObj = productLookupBySku.get(normSku);
        const attrMeta = skuMetaSpendMap.get(normSku) || { baseSpend: 0, totalSpend: 0 };
        pf = {
          product: prodObj || { id: normSku, sku: normSku, name: prodObj?.name || normSku, landed_cogs: null, packaging_cost: null, product_gst_slab: null },
          productId: prodObj?.id || normSku,
          sku: normSku,
          productName: prodObj?.name || normSku,
          imageUrl: prodObj?.featured_image_url || prodObj?.image_url || null,
          productImageUrl: prodObj?.featured_image_url || prodObj?.image_url || null,
          shopifyOrders: 0,
          placedUnits: 0,
          placedGmv: 0,
          codOrders: 0,
          prepOrders: 0,
          codPlacedUnits: 0,
          prepPlacedUnits: 0,
          codPlacedGmv: 0,
          prepPlacedGmv: 0,
          deliveredOrders: 0,
          deliveredUnits: 0,
          deliveredRevenue: 0,
          rtoOrders: 0,
          rtoReturnsReversal: 0,
          rtoCogsReversal: 0,
          ndrOrders: 0,
          ndrGmv: 0,
          inTransitOrders: 0,
          inTransitGmv: 0,
          awaitingOrders: 0,
          awaitingGmv: 0,
          realizedCogs: 0,
          grossCogsActivity: 0,
          grossPackagingActivity: 0,
          cohortShipments: 0,
          shippingFreight: 0,
          baseShippingFreight: 0,
          courierGst: 0,
          forwardFreightCohort: 0,
          rtoFreightCohort: 0,
          weightDiscrepancyCohort: 0,
          codChargesCohort: 0,
          pgFees: 0,
          checkoutFees: 0,
          attributedMetaBaseSpend: attrMeta.baseSpend,
          attributedMetaTotalSpend: attrMeta.totalSpend,
          landedCogsUnit: prodObj?.landed_cogs != null ? Number(prodObj.landed_cogs) : null,
          packagingCostUnit: prodObj?.packaging_cost != null ? Number(prodObj.packaging_cost) : null,
          productGstSlab: prodObj?.product_gst_slab != null ? Number(prodObj.product_gst_slab) : null,
          isConfigured: prodObj?.landed_cogs != null && prodObj?.packaging_cost != null && prodObj?.product_gst_slab != null
        };
        productFinancialMap.set(normSku, pf);
      }

      if (!s.adjustmentFrom) pf.cohortShipments = (pf.cohortShipments || 0) + fraction;
      pf.shiprocketTaxIncomplete ||= cost.gstDeducted === null;
      pf.shippingFreight += fraction * cost.totalDeductions;
      pf.baseShippingFreight += fraction * cost.baseFreight;
      pf.courierGst += fraction * cost.gstDeducted;
      pf.forwardFreightCohort += fraction * cost.forwardFreight;
      pf.rtoFreightCohort += fraction * cost.rtoFreight;
      pf.weightDiscrepancyCohort = (pf.weightDiscrepancyCohort || 0) + (fraction * cost.weightDiscrepancy);
      pf.codChargesCohort = (pf.codChargesCohort || 0) + (fraction * cost.codCharges);
    });
  }

  totalCohortFreight = Number(totalCohortFreight.toFixed(2));
  baseCohortFreight = Number(baseCohortFreight.toFixed(2));
  courierGstCohort = Number(courierGstCohort.toFixed(2));
  forwardFreightCohort = Number(forwardFreightCohort.toFixed(2));
  rtoFreightCohort = Number(rtoFreightCohort.toFixed(2));
  weightDiscrepancyCohort = Number(weightDiscrepancyCohort.toFixed(2));
  codChargesCohort = Number(codChargesCohort.toFixed(2));

  for (const pf of productFinancialMap.values()) {
    pf.shippingFreight = Number(pf.shippingFreight.toFixed(2));
    pf.baseShippingFreight = Number(pf.baseShippingFreight.toFixed(2));
    pf.courierGst = Number(pf.courierGst.toFixed(2));
    pf.forwardFreightCohort = Number(pf.forwardFreightCohort.toFixed(2));
    pf.rtoFreightCohort = Number(pf.rtoFreightCohort.toFixed(2));
    pf.weightDiscrepancyCohort = Number(pf.weightDiscrepancyCohort.toFixed(2));
    pf.codChargesCohort = Number(pf.codChargesCohort.toFixed(2));
  }

  // 8. Compute Product-Level Financials, Dual P&L Architecture (Projected + Live Actuals), and Accounting Foundation
  const productLeaderboard = [];
  const projectedProductLeaderboard = [];
  const liveActualsProductLeaderboard = [];

  let portfolioExpCodDelRev = 0;
  let portfolioExpPrepDelRev = 0;
  let portfolioProjectedDeliveredRev = 0;
  let portfolioProjectedBaseNetRev = 0;
  let portfolioProjectedCogs = 0;
  let portfolioProjectedPackaging = 0;
  let portfolioProjectedShipping = 0;
  let portfolioProjectedShippingNet = 0;
  let portfolioProjectedForward = 0;
  let portfolioProjectedRto = 0;
  let portfolioProjectedCourierGst = 0;
  let portfolioProjectedWeightDiscrepancy = 0;
  let portfolioProjectedCod = 0;
  let portfolioProjectedPgFees = 0;
  let portfolioProjectedCheckoutFees = 0;
  let hasMaterialConfigRequired = false;

  const historicalFreightRows = providerHistory?.historicalSamples
    ? [...(providerHistory.shiprocketAvailable ? allShiprocketLedgers.filter(shipment => {
        const date = String(shipment.order_date ?? '').slice(0, 10);
        return date >= providerHistory.startDate && date <= providerHistory.endDate
          && shipment.awb_code && shipment.total_deductions != null;
      }) : []), ...providerHistory.freightRows]
    : allShiprocketLedgers.map(shipment => {
        const cost = getDynamicShipmentCosts(shipment);
        return {
          ...shipment, total_deductions: cost.totalDeductions, forward_freight: cost.forwardFreight, rto_freight: cost.rtoFreight,
          cod_charges: cost.codCharges, weight_discrepancy: cost.weightDiscrepancy, gst_deducted: cost.gstDeducted
        };
      });
  const logisticsHierarchyIndex = buildLogisticsHierarchyIndex(historicalFreightRows);
  const tenantOverallLogistics = logisticsHierarchyIndex.get('__TENANT_OVERALL__');
  // One charge per order, shared across its products by quantity.
  const orderFreightProjection = projectFreightByOrder({
    selectedOrders: ordersById,
    fullBasketRows: isAllProduct ? null : mixedSources ? fulfillmentActivity.commerceRows : [...fullBaskets.values()].flat(),
    productKey: orderFinancialKey,
    historicalRates: !mixedSources || providerHistory?.historicalSamples ? logisticsHierarchyIndex : new Map()
  });
  const hasTenantLogistics = Boolean(tenantOverallLogistics && tenantOverallLogistics.sampleSize > 0);
  const tenantOverallAvgCost = hasTenantLogistics ? tenantOverallLogistics.effectiveRate ?? null : null;
  const tenantOverallAvgForward = hasTenantLogistics ? tenantOverallLogistics.avgForwardFreight ?? null : null;
  const tenantOverallAvgRto = hasTenantLogistics ? tenantOverallLogistics.avgRtoFreight ?? null : null;
  const tenantOverallAvgGst = hasTenantLogistics ? tenantOverallLogistics.avgGstDeducted ?? null : null;
  if (tenantOverallAvgCost != null) {
    preDispatchLeakage.savedCourierFreight = Number((preDispatchLeakage.cancelledOrders * tenantOverallAvgCost).toFixed(2));
  }
  const tenantOverallAvgWeight = (tenantOverallLogistics?.totalWeightDiscrepancies && tenantOverallLogistics.sampleSize > 0)
    ? Number((tenantOverallLogistics.totalWeightDiscrepancies / tenantOverallLogistics.sampleSize).toFixed(2))
    : 0;
  const tenantOverallAvgCod = (tenantOverallLogistics?.totalCodCharges && tenantOverallLogistics.sampleSize > 0)
    ? Number((tenantOverallLogistics.totalCodCharges / tenantOverallLogistics.sampleSize).toFixed(2))
    : 0;
  const dailyRates = new Map();

  for (const [productKey, pf] of productFinancialMap) {
    // Magic Checkout fee = Total Placed GMV × configured checkout fee rate
    const skuCheckoutRate = pf.product?.magic_checkout_fee_rate ?? activeCheckoutFeeRate;
    const skuPgRate = pf.product?.pg_fee_rate ?? activePgFeeRate;
    // Magic Checkout fee = Total Placed GMV × configured rate; unknown rates stay unknown
    pf.checkoutFees = pf.placedGmv <= 0 ? 0 : skuCheckoutRate == null ? null : Number((pf.placedGmv * skuCheckoutRate).toFixed(2));
    // Payment Gateway fee = Eligible Prepaid Placed GMV × configured PG fee rate
    pf.pgFees = (pf.prepPlacedGmv || 0) <= 0 ? 0 : skuPgRate == null ? null : Number((pf.prepPlacedGmv * skuPgRate).toFixed(2));
    const feesKnown = pf.pgFees != null && pf.checkoutFees != null;
    const feeTaxRate = tenantFinConfig.defaultPgTaxRate ?? 0.18;

    const isGstConfigured = pf.productGstSlab !== null && pf.productGstSlab !== undefined && !isNaN(Number(pf.productGstSlab));
    const gstSlab = isGstConfigured ? Number(pf.productGstSlab) : null;
    const baseNetRev = (isGstConfigured && pf.deliveredRevenue > 0) ? Number((pf.deliveredRevenue / (1 + gstSlab)).toFixed(2)) : (isGstConfigured ? 0 : null);
    const outputGst = (isGstConfigured && pf.deliveredRevenue > 0) ? Number((pf.deliveredRevenue - (baseNetRev || 0)).toFixed(2)) : (isGstConfigured ? 0 : null);
    // Meta GST stays in the billed ad cost; it is not a verified statutory credit
    const itcShipping = pf.courierGst;
    const itcPg = feesKnown ? Number((pf.pgFees * feeTaxRate).toFixed(2)) : 0;
    const itcCheckout = feesKnown ? Number((pf.checkoutFees * feeTaxRate).toFixed(2)) : 0;
    const totalItc = Number((itcShipping + itcPg + itcCheckout).toFixed(2));
    const netGst = isGstConfigured ? Number(Math.max(0, (outputGst || 0) - totalItc).toFixed(2)) : null;

    const settledPackaging = pf.hasMissingHistoricalPackaging ? null : Number((pf.grossPackagingActivity || 0).toFixed(2));
    const isFullyConfigured = pf.isConfigured && isGstConfigured;
    // Ex-GST profit on delivered sales: output GST and claimable input GST are pass-through,
    // so net GST payable is not deducted again.
    const settledCostsKnown = isFullyConfigured && feesKnown && !pf.hasMissingHistoricalCogs && settledPackaging != null;
    const settledMarketing = applyMarketingRules(marketingRules, pf.deliveredRevenue || 0).total;
    const assignedOverheads = skuManualOverheadsMap.get(normalizeSku(pf.sku)) || 0;
    const totalExp = settledCostsKnown && settledMarketing != null
      ? pf.realizedCogs + settledPackaging + (pf.shiprocketTaxIncomplete ? pf.shippingFreight : pf.baseShippingFreight)
        + pf.pgFees + pf.checkoutFees + pf.attributedMetaTotalSpend + settledMarketing + assignedOverheads
      : null;
    const netPat = totalExp == null ? null : Number(((baseNetRev || 0) - totalExp).toFixed(2));
    const patMargin = (isFullyConfigured && pf.deliveredRevenue > 0 && netPat !== null) ? Number(((netPat / pf.deliveredRevenue) * 100).toFixed(1)) : null;
    const roi = (isFullyConfigured && totalExp > 0 && netPat !== null) ? Number(((netPat / totalExp) * 100).toFixed(1)) : null;

    // Delivery Rate Models per payment mode: Sourced directly from canonical Delivery Rate Engine
    const nSku = normalizeSku(pf.sku);
    const skuLifetime = lifetimeDeliveryStats.get(nSku) || { cod: {}, prepaid: {}, blended: {} };
    const skuManual = manualDeliveryRates.get(nSku) || { cod: {}, prepaid: {} };
    const skuTrends = weeklyDeliveryTrends.get(nSku) || { cod: null, prepaid: null, blended: null };

    const canonicalSkuRate = currentDeliveryRatesMap.get(nSku);

    const codMetrics = canonicalSkuRate?.cod ?? (mixedSources ? missingProviderDeliveryRate : calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: skuLifetime.cod?.lifetimeTerminalOrders || 0,
      periodDeliveredOrders: pf.codDeliveredOrders || 0,
      periodFinalRtoOrders: pf.codRtoOrders || 0,
      periodActiveNdrOrders: pf.codNdrOrders || 0,
      manualDeliveryRate: skuManual.cod?.manualDeliveryRate,
      tenantFallbackRate: codFallback,
      ndrExpectedDeliveryRate: ndrAssumption,
      weeklyDeltaPoints: skuTrends.cod,
      lifetimeDelivered: skuLifetime.cod?.lifetimeDelivered,
      lifetimeFinalRto: skuLifetime.cod?.lifetimeFinalRto,
      overrideEnabled: skuManual.cod?.overrideEnabled,
      autoCalculatedRate: skuManual.cod?.autoCalculatedRate
    }));

    const prepaidMetrics = canonicalSkuRate?.prepaid ?? (mixedSources ? missingProviderDeliveryRate : calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'Prepaid',
      lifetimeTerminalOrders: skuLifetime.prepaid?.lifetimeTerminalOrders || 0,
      periodDeliveredOrders: pf.prepDeliveredOrders || 0,
      periodFinalRtoOrders: pf.prepRtoOrders || 0,
      periodActiveNdrOrders: pf.prepNdrOrders || 0,
      manualDeliveryRate: skuManual.prepaid?.manualDeliveryRate,
      tenantFallbackRate: prepaidFallback,
      ndrExpectedDeliveryRate: ndrAssumption,
      weeklyDeltaPoints: skuTrends.prepaid,
      lifetimeDelivered: skuLifetime.prepaid?.lifetimeDelivered,
      lifetimeFinalRto: skuLifetime.prepaid?.lifetimeFinalRto,
      overrideEnabled: skuManual.prepaid?.overrideEnabled,
      autoCalculatedRate: skuManual.prepaid?.autoCalculatedRate
    }));

    const blendedMetrics = canonicalSkuRate?.blended ?? (mixedSources ? missingProviderDeliveryRate : calculateDeliveryRateMetrics({
      cod: codMetrics,
      prepaid: prepaidMetrics,
      ndrAssumption
    }));

    const canonicalBlendedRate = canonicalSkuRate?.blended?.canonicalDeliveryRate ?? canonicalSkuRate?.canonicalDeliveryRate ?? blendedMetrics.canonicalDeliveryRate;
    const weeklyDelta = mixedSources ? null : skuTrends.blended ?? null;
    const delRate = canonicalBlendedRate;
    const cpp = pf.shopifyOrders > 0 && pf.attributedMetaBaseSpend > 0 ? Number((pf.attributedMetaBaseSpend / pf.shopifyOrders).toFixed(2)) : null;

    let status = 'Configuration Required';
    if (!isFullyConfigured) {
      status = 'Configuration Required';
    } else if (pf.attributedMetaBaseSpend > 0 && pf.shopifyOrders === 0) {
      status = 'Spend Without Orders';
    } else if (netPat !== null && netPat > 0) {
      status = 'Profitable';
    } else if (netPat !== null && netPat < 0) {
      status = 'Loss Making';
    } else {
      status = 'Break Even';
    }

    productLeaderboard.push({
      productId: pf.productId,
      sku: pf.sku,
      productName: pf.productName,
      imageUrl: pf.imageUrl || null,
      productImageUrl: pf.productImageUrl || null,
      orders: pf.shopifyOrders,
      placedUnits: pf.placedUnits,
      codPlacedOrders: skuDistinctCodOrderIds.get(financialKey(pf.product))?.size ?? 0,
      prepaidPlacedOrders: skuDistinctPrepaidOrderIds.get(financialKey(pf.product))?.size ?? 0,
      deliveredOrders: pf.deliveredOrders,
      deliveredUnits: pf.deliveredUnits,
      deliveredRevenue: pf.deliveredRevenue,
      codDeliveredRevenue: pf.codDeliveredRevenue ?? 0,
      prepaidDeliveredRevenue: pf.prepDeliveredRevenue ?? 0,
      deliveryRate: delRate,
      canonicalDeliveryRate: canonicalBlendedRate,
      observedDeliveryRate: mixedSources ? canonicalBlendedRate : blendedMetrics.observedDeliveryRate,
      projectedDeliveryRate: canonicalBlendedRate,
      deliveryMode: canonicalSkuRate?.mode || blendedMetrics.mode,
      lifetimeTerminalOrders: blendedMetrics.lifetimeTerminalOrders,
      progressToThreshold: blendedMetrics.progressToThreshold,
      remainingToThreshold: blendedMetrics.remainingToThreshold,
      deliveryState: canonicalSkuRate?.state || blendedMetrics.state,
      deliveryProvenance: mixedSources ? 'DYNAMIC_LOGISTICS' : canonicalSkuRate?.provenance || 'DELIVERY_RATE_ENGINE',
      weeklyDeltaPoints: weeklyDelta,
      cod: codMetrics,
      prepaid: prepaidMetrics,
      blended: {
        ...blendedMetrics,
        canonicalDeliveryRate: canonicalBlendedRate
      },
      activeNdrOrders: pf.ndrOrders || 0,
      finalRtoOrders: pf.rtoOrders || 0,
      adSpend: pf.attributedMetaBaseSpend,
      directAdSpend: pf.directMetaBaseSpend || 0,
      unallocatedAdSpendShare: pf.unallocatedMetaShare || 0,
      adSpendWithGst: pf.attributedMetaTotalSpend,
      cogs: pf.realizedCogs,
      shipping: pf.shippingFreight,
      shippingFreight: pf.shippingFreight,
      forwardFreight: pf.forwardFreightCohort || 0,
      baseShippingFreight: pf.baseShippingFreight || 0,
      rtoFreight: pf.rtoFreightCohort || 0,
      weightDiscrepancy: pf.weightDiscrepancyCohort || 0,
      courierGst: pf.courierGst || 0,
      pgFees: pf.pgFees,
      prepaidGatewayFeesKnown: pf.prepPlacedGmv === 0 || pf.product?.pg_fee_rate != null || tenantFinConfig.pgFeeRate != null,
      checkoutFees: pf.checkoutFees,
      outputGst,
      netGst,
      cpp,
      netPat,
      patMargin,
      roi,
      status,
      isFinancialConfigured: isFullyConfigured,
      hasUnverifiedFulfillmentOutcome: Boolean(pf.hasUnverifiedFulfillmentOutcome)
    });

    // PROJECTED P&L PRODUCT ROW (Option 1: Cohort Maturity Threshold Model)
    // 1. COD Delivery Rate Resolution:
    // The product's own COD rate needs at least 10 completed COD orders, first in this period, then all time.
    // Only then does it fall back to the blended or workspace benchmark.
    const codFallbackRate = tenantFallbacks?.codFallback != null ? Number((tenantFallbacks.codFallback * 100).toFixed(1)) : null;
    const matureCodBenchmark = (canonicalBlendedRate !== null && canonicalBlendedRate > 20)
      ? canonicalBlendedRate
      : codFallbackRate;

    const matureRate = metrics => (metrics?.lifetimeTerminalOrders ?? metrics?.terminalClosedOrders ?? 0) >= 10
      ? metrics.canonicalDeliveryRate : null;
    const codRateToUse = matureRate(codMetrics) ?? matureRate(matureDeliveryMap.get(nSku)?.cod) ?? matureCodBenchmark;

    // 2. Prepaid Revenue Realization:
    // Prepaid orders have cash collected 100% upfront at checkout. Reshipped on RTO; genuine cancellations reflect in Shopify refunds.
    // Therefore, Prepaid placed GMV realizes at 100% (minus actual refunds recorded in window):
    const expPrepDeliveredRev = pf.prepPlacedGmv > 0
      ? Number((pf.prepPlacedGmv - pf.prepRefunds).toFixed(2))
      : 0;

    // 3. COD Revenue Realization:
    // Depends on delivery conversion; customer only pays upon delivery.
    const historicalRates = mixedSources ? historicalProviderRates(providerHistory, nSku) : null;
    const scopedProjection = mixedSources ? projectScopedDelivery({
      rates: historicalRates, codGmv: pf.codPlacedGmv, codUnits: pf.codPlacedUnits, orders: pf.shopifyOrders
    }) : null;
    // Refunds recorded on COD orders that were not returned come off the amount expected to be collected.
    const codRefunds = Math.max(0, pf.refundReversal - pf.prepRefunds);
    const codCollections = mixedSources ? scopedProjection.codRevenue : pf.codPlacedGmv > 0
      ? (codRateToUse == null ? null : pf.codPlacedGmv * (codRateToUse / 100))
      : 0;
    const expCodDeliveredRev = codCollections == null ? null : Number(Math.max(0, codCollections - codRefunds).toFixed(2));

    const projDeliveredRevenue = expCodDeliveredRev == null ? null : (pf.placedGmv > 0)
      ? Number((expCodDeliveredRev + expPrepDeliveredRev).toFixed(2))
      : 0;

    // Ex-GST revenue: output GST collected from customers is remitted, not earned
    const productGstAmount = projDeliveredRevenue == null ? null
      : projDeliveredRevenue === 0 ? 0
      : isGstConfigured ? Number((projDeliveredRevenue - (projDeliveredRevenue / (1 + Number(pf.productGstSlab)))).toFixed(2))
      : null;
    const projBaseNetRevenue = productGstAmount == null ? null : Number((projDeliveredRevenue - productGstAmount).toFixed(2));

    const expCodUnits = mixedSources ? scopedProjection.codDeliveredUnits
      : pf.codPlacedUnits === 0 ? 0 : codRateToUse == null ? null : pf.codPlacedUnits * (codRateToUse / 100);
    // Prepaid sales are kept in full because returned orders are sent again, so every prepaid unit is paid for.
    const prepaidUnits = pf.prepPlacedUnits - (pf.prepRefundedReturnUnits || 0);
    const chargedUnits = expCodUnits == null ? null : expCodUnits + prepaidUnits;
    const expDelUnits = chargedUnits == null ? null : Number(chargedUnits.toFixed(1));

    const isCogsConfigured = pf.landedCogsUnit !== null && pf.landedCogsUnit !== undefined && !isNaN(Number(pf.landedCogsUnit));
    const projCogs = pf.placedUnits === 0 ? 0
      : isCogsConfigured && chargedUnits != null ? Number((chargedUnits * Number(pf.landedCogsUnit)).toFixed(2))
      : null;

    const isPkgConfigured = pf.packagingCostUnit !== null && pf.packagingCostUnit !== undefined && !isNaN(Number(pf.packagingCostUnit));
    // Packaging Cost = ALL Placed Units × Packaging Cost/Unit (100% burned, even on RTO — no reversal)
    const projPackaging = pf.placedUnits === 0 ? 0 : mixedSources
      ? pf.hasMissingHistoricalPackaging ? null : Number((pf.grossPackagingActivity ?? 0).toFixed(2))
      : isPkgConfigured
      ? Number((pf.placedUnits * Number(pf.packagingCostUnit)).toFixed(2))
      : null;

    const projCm1 = isFullyConfigured && projBaseNetRevenue != null && projCogs != null && projPackaging != null
      ? Number((projBaseNetRevenue - (projCogs + projPackaging)).toFixed(2))
      : null;

    // Canonical Projected Freight: Historical Average Shipping Cost per SKU (All-in: Forward + RTO + Weight + COD + GST)
    const normSkuKey = normalizeSku(pf.sku);
    const skuLogistics = logisticsHierarchyIndex.get(normSkuKey);
    const hasSkuLogistics = Boolean(skuLogistics && skuLogistics.sampleSize > 0);

    const skuAvgShippingCost = hasSkuLogistics ? skuLogistics.effectiveRate : tenantOverallAvgCost;
    const skuAvgForward = hasSkuLogistics ? skuLogistics.avgForwardFreight : tenantOverallAvgForward;
    const skuAvgRto = hasSkuLogistics ? skuLogistics.avgRtoFreight : tenantOverallAvgRto;
    const skuAvgGst = hasSkuLogistics ? skuLogistics.avgGstDeducted : tenantOverallAvgGst;
    const skuAvgWeight = hasSkuLogistics
      ? (skuLogistics.totalWeightDiscrepancies > 0 && skuLogistics.sampleSize > 0 ? Number((skuLogistics.totalWeightDiscrepancies / skuLogistics.sampleSize).toFixed(2)) : 0)
      : tenantOverallAvgWeight;
    const skuAvgCod = hasSkuLogistics
      ? (skuLogistics.totalCodCharges > 0 && skuLogistics.sampleSize > 0 ? Number((skuLogistics.totalCodCharges / skuLogistics.sampleSize).toFixed(2)) : 0)
      : tenantOverallAvgCod;

    const skuOrders = pf.shopifyOrders || 0;
    const projShippingFreight = skuOrders === 0 ? 0 : orderFreightProjection.products.get(productKey) ?? null;
    const projectComponent = amount => skuOrders === 0 ? 0
      : mixedSources || amount == null || projShippingFreight == null || !(skuAvgShippingCost > 0) ? null
      : Number((projShippingFreight * amount / skuAvgShippingCost).toFixed(2));
    const projForwardFreight = projectComponent(skuAvgForward);
    const projRtoFreight = projectComponent(skuAvgRto);
    const projCourierGst = projectComponent(skuAvgGst);
    const projWeightDiscrepancy = projectComponent(skuAvgWeight);
    const projCodCharges = projectComponent(skuAvgCod);

    const finalDelProb = (canonicalBlendedRate !== null && canonicalBlendedRate !== undefined)
      ? Math.max(0, Math.min(1, Number(canonicalBlendedRate) / 100))
      : null;
    const expDeliveredOrders = mixedSources ? scopedProjection.deliveredOrders : pf.shopifyOrders === 0 ? 0
      : finalDelProb == null ? null : Math.round(pf.shopifyOrders * finalDelProb);
    const expRtoOrders = mixedSources ? scopedProjection.rtoOrders : pf.shopifyOrders === 0 ? 0
      : expDeliveredOrders == null ? null : Math.max(0, pf.shopifyOrders - expDeliveredOrders);

    const forecastPgRate = mixedSources ? pf.product?.pg_fee_rate ?? savedFeeRates.pgFeeRate : skuPgRate;
    const forecastCheckoutRate = mixedSources ? pf.product?.magic_checkout_fee_rate ?? savedFeeRates.magicCheckoutFeeRate : skuCheckoutRate;
    const projPgFees = pf.prepPlacedGmv <= 0 ? 0 : forecastPgRate == null ? null : Number((pf.prepPlacedGmv * forecastPgRate).toFixed(2));
    // Same basis as the settled fee: checkout fee on all placed GMV
    const projCheckoutFees = pf.placedGmv <= 0 ? 0 : forecastCheckoutRate == null ? null : Number((pf.placedGmv * forecastCheckoutRate).toFixed(2));
    // Courier GST is claimable input credit when the historical split is known; otherwise the billed amount is the cost
    const projShippingNetOfGst = projShippingFreight == null ? null
      : projCourierGst != null ? Number((projShippingFreight - projCourierGst).toFixed(2)) : projShippingFreight;
    const projLogisticsAndFees = [projShippingNetOfGst, projPgFees, projCheckoutFees].every(Number.isFinite)
      ? Number((projShippingNetOfGst + projPgFees + projCheckoutFees).toFixed(2)) : null;

    if (dailyPnlDrivers) {
      const codDeliveryPercent = mixedSources ? historicalRates?.cod?.canonicalDeliveryRate : codRateToUse;
      dailyRates.set(productKey, {
        codDelivery: codDeliveryPercent == null ? null : codDeliveryPercent / 100,
        gst: isGstConfigured ? Number(pf.productGstSlab) : null, unitCogs: isCogsConfigured ? Number(pf.landedCogsUnit) : null,
        unitPackaging: mixedSources || !isPkgConfigured ? null : Number(pf.packagingCostUnit),
        gateway: forecastPgRate, checkout: forecastCheckoutRate, actualGateway: skuPgRate, actualCheckout: skuCheckoutRate
      });
    }

    const projCm2 = projCm1 !== null && projLogisticsAndFees !== null
      ? Number((projCm1 - projLogisticsAndFees).toFixed(2))
      : null;

    const projMetaSpend = pf.attributedMetaTotalSpend ?? Number((pf.attributedMetaBaseSpend * 1.18).toFixed(2));
    const projMarketing = applyMarketingRules(marketingRules, projDeliveredRevenue ?? NaN);
    const projCm3 = projCm2 !== null && projMarketing.total !== null
      ? Number((projCm2 - projMetaSpend - projMarketing.total).toFixed(2))
      : null;

    const skuDirectOverheads = skuManualOverheadsMap.get(normalizeSku(pf.sku)) || 0;
    const projEbitda = projCm3 !== null ? Number((projCm3 - skuDirectOverheads).toFixed(2)) : null;
    const projMargin = (projDeliveredRevenue > 0 && projEbitda !== null)
      ? Number(((projEbitda / projDeliveredRevenue) * 100).toFixed(1))
      : null;

    const totalProjExp = projEbitda === null ? null : projCogs + projPackaging + projLogisticsAndFees + projMetaSpend + projMarketing.total + skuDirectOverheads;
    const projRoi = (totalProjExp > 0 && projEbitda !== null)
      ? Number(((projEbitda / totalProjExp) * 100).toFixed(1))
      : null;

    if (expCodDeliveredRev !== null) portfolioExpCodDelRev += expCodDeliveredRev;
    if (expPrepDeliveredRev !== null) portfolioExpPrepDelRev += expPrepDeliveredRev;
    if (projDeliveredRevenue !== null) portfolioProjectedDeliveredRev += projDeliveredRevenue;
    if (projBaseNetRevenue !== null) portfolioProjectedBaseNetRev += projBaseNetRevenue;
    if (projCogs !== null) portfolioProjectedCogs += projCogs;
    if (projPackaging !== null) portfolioProjectedPackaging += projPackaging;
    portfolioProjectedShipping += projShippingFreight ?? 0;
    portfolioProjectedShippingNet += projShippingNetOfGst ?? 0;
    portfolioProjectedForward += projForwardFreight ?? 0;
    portfolioProjectedRto += projRtoFreight ?? 0;
    portfolioProjectedCourierGst += projCourierGst ?? 0;
    portfolioProjectedWeightDiscrepancy += projWeightDiscrepancy ?? 0;
    portfolioProjectedCod += projCodCharges ?? 0;
    portfolioProjectedPgFees += projPgFees ?? 0;
    portfolioProjectedCheckoutFees += projCheckoutFees ?? 0;

    projectedProductLeaderboard.push({
      productId: pf.productId,
      sku: pf.sku,
      productName: pf.productName,
      imageUrl: pf.imageUrl || null,
      productImageUrl: pf.productImageUrl || null,
      orders: pf.shopifyOrders,
      placedUnits: pf.placedUnits,
      placedGmv: Number(pf.placedGmv.toFixed(2)),
      codPlacedGmv: Number(pf.codPlacedGmv.toFixed(2)),
      prepPlacedGmv: Number(pf.prepPlacedGmv.toFixed(2)),
      codPlacedUnits: pf.codPlacedUnits,
      prepPlacedUnits: pf.prepPlacedUnits,
      cod: codMetrics,
      prepaid: prepaidMetrics,
      blended: {
        ...blendedMetrics,
        canonicalDeliveryRate: canonicalBlendedRate
      },
      blendedDeliveryRate: canonicalBlendedRate,
      canonicalDeliveryRate: canonicalBlendedRate,
      projectedDeliveryRate: canonicalBlendedRate,
      deliveryMode: canonicalSkuRate?.mode || (codMetrics.mode === 'AUTO' || prepaidMetrics.mode === 'AUTO' ? 'AUTO' : 'MANUAL'),
      deliveryState: canonicalSkuRate?.state || codMetrics.state || 'AUTO',
      deliveryProvenance: mixedSources ? 'DYNAMIC_LOGISTICS' : canonicalSkuRate?.provenance || 'DELIVERY_RATE_ENGINE',
      expectedCodDeliveredRev: expCodDeliveredRev,
      expectedPrepaidDeliveredRev: expPrepDeliveredRev,
      projectedDeliveredRevenue: projDeliveredRevenue,
      projectedRevenue: projDeliveredRevenue,
      projectedBaseNetRevenue: projBaseNetRevenue,
      productGstAmount: productGstAmount,
      expectedDeliveredUnits: expDelUnits,
      projectedCogs: projCogs,
      cogs: projCogs,
      projectedPackagingCost: projPackaging,
      packagingCost: projPackaging,
      projectedCm1: projCm1,
      cm1: projCm1,
      projectedShippingFreight: projShippingFreight,
      projectedShippingNetOfGst: projShippingNetOfGst,
      shipping: projShippingFreight,
      projectedForwardFreight: projForwardFreight,
      projectedRtoFreight: projRtoFreight,
      projectedWeightDiscrepancy: projWeightDiscrepancy,
      weightDiscrepancy: projWeightDiscrepancy,
      forwardFreight: projForwardFreight,
      rtoFreight: projRtoFreight,
      projectedPgFees: projPgFees,
      pgFees: projPgFees,
      projectedCheckoutFees: projCheckoutFees,
      checkoutFees: projCheckoutFees,
      projectedLogisticsAndFees: projLogisticsAndFees,
      logisticsAndFees: projLogisticsAndFees,
      projectedCm2: projCm2,
      cm2: projCm2,
      adSpend: projMetaSpend,
      metaSpend: projMetaSpend,
      baseAdSpend: pf.attributedMetaBaseSpend,
      adGst: Number((pf.attributedMetaBaseSpend * 0.18).toFixed(2)),
      directMetaSpend: pf.directMetaBaseSpend || 0,
      unallocatedMetaShare: pf.unallocatedMetaShare || 0,
      adSpendWithGst: projMetaSpend,
      costPerPlacedOrder: pf.shopifyOrders > 0 ? Number((projMetaSpend / pf.shopifyOrders).toFixed(2)) : 0,
      projectedRoas: (projMetaSpend > 0 && projDeliveredRevenue !== null) ? Number((projDeliveredRevenue / projMetaSpend).toFixed(2)) : null,
      projectedBaseRoas: (pf.attributedMetaBaseSpend > 0 && projDeliveredRevenue !== null) ? Number((projDeliveredRevenue / pf.attributedMetaBaseSpend).toFixed(2)) : null,
      marketingCosts: projMarketing.total,
      marketingCostsBreakdown: projMarketing.items,
      projectedCm3: projCm3,
      cm3: projCm3,
      operatingOverheads: skuDirectOverheads,
      overheadsBreakdown: skuManualOverheadsBreakdown.get(normalizeSku(pf.sku)) || [],
      projectedEbitda: projEbitda,
      ebitda: projEbitda,
      projectedMargin: projMargin,
      margin: projMargin,
      projectedRoi: projRoi,
      roi: projRoi,
      expectedDeliveredOrders: expDeliveredOrders,
      projectedDeliveredOrders: expDeliveredOrders,
      expectedRtoOrders: expRtoOrders,
      projectedRtoOrders: expRtoOrders,
      expectedFreightMetadata: {
        source: 'Shiprocket Historical Ledger',
        hierarchyLevel: hasSkuLogistics ? 'SKU Historical Average' : 'Tenant Historical Average',
        historicalWindow: 'All-Time Store History',
        sampleSize: hasSkuLogistics ? skuLogistics.sampleSize : (tenantOverallLogistics?.sampleSize || 0),
        confidence: hasSkuLogistics && skuLogistics.sampleSize >= 10 ? 'HIGH' : (hasSkuLogistics ? 'MEDIUM' : 'LOW'),
        effectiveCostPerShipment: mixedSources
          ? (projShippingFreight == null || skuOrders === 0 ? null : Number((projShippingFreight / skuOrders).toFixed(2)))
          : skuAvgShippingCost,
        effectiveBaseRate: skuAvgForward,
        tenantBenchmarkRate: tenantOverallAvgCost,
        projectedShipments: pf.shopifyOrders,
        projectedOrders: pf.shopifyOrders,
        billingProfile: 'HISTORICAL_ALL_IN_AVERAGE',
        billingProvenance: 'SHIPROCKET_LEDGER',
        isFlatRate: false,
        expectedForwardFreight: projForwardFreight,
        expectedRtoFreight: projRtoFreight,
        expectedWeightDiscrepancy: projWeightDiscrepancy,
        expectedCodCharges: projCodCharges,
        expectedCourierGst: projCourierGst,
        totalExpectedFreight: projShippingFreight
      },
      blendedRateSource: (codMetrics.mode === 'AUTO' && prepaidMetrics.mode === 'AUTO') ? 'Auto' : ((codMetrics.mode === 'MANUAL' && prepaidMetrics.mode === 'MANUAL') ? 'Manual' : 'Mixed'),
      codRate: mixedSources ? historicalRates.cod.canonicalDeliveryRate : codMetrics.canonicalDeliveryRate,
      codRateSource: codMetrics.mode,
      prepaidRate: mixedSources ? historicalRates.prepaid.canonicalDeliveryRate : prepaidMetrics.canonicalDeliveryRate,
      prepaidRateSource: prepaidMetrics.mode,
      isConfigurationRequired: !isFullyConfigured || projPackaging == null,
      deliveryState: mixedSources ? blendedMetrics.state : (codMetrics.state === 'AUTO_VERIFIED' || prepaidMetrics.state === 'AUTO_VERIFIED' ? 'AUTO_VERIFIED' : 'MANUAL_VERIFIED'),
      status: !isFullyConfigured
        ? 'Configuration Required'
        : (projEbitda == null && mixedSources ? 'Not Available' : projEbitda > 0 ? 'Profitable' : projEbitda < 0 ? 'Loss Making' : 'Break Even')
    });

    // LIVE ACTUALS PRODUCT ROW (Actual event ledger with zero projections)
    const grossSalesActivity = Number(pf.placedGmv.toFixed(2));
    const rtoReturnsReversal = Number((pf.rtoReturnsReversal || 0).toFixed(2));
    const deliveredRevenue = Number((pf.deliveredRevenue || 0).toFixed(2));
    const inTransitGmv = Number(((pf.inTransitGmv || 0) + (pf.ndrGmv || 0) + (pf.awaitingGmv || 0)).toFixed(2));
    // Sales occurs when order is received (Shopify Sales). Net Sales = Sales − RTO returns − customer refunds:
    const refundReversal = Number((pf.refundReversal || 0).toFixed(2));
    const netSalesActivity = Number((grossSalesActivity - rtoReturnsReversal - refundReversal).toFixed(2));
    const actualNetRevenue = netSalesActivity;
    // Ex-GST net sales: output GST collected from customers is remitted, not earned
    const outputGstActivity = netSalesActivity === 0 ? 0
      : isGstConfigured ? Number((netSalesActivity - (netSalesActivity / (1 + gstSlab))).toFixed(2)) : null;
    const netSalesExGst = outputGstActivity == null ? null : Number((netSalesActivity - outputGstActivity).toFixed(2));
    const grossCogsActivity = pf.hasMissingHistoricalCogs ? null : Number((pf.grossCogsActivity || 0).toFixed(2));
    const rtoCogsReversal = Number((pf.rtoCogsReversal || 0).toFixed(2));
    // Net COGS reflects units placed minus units restocked from RTO returns:
    const netCogsActivity = grossCogsActivity == null ? null : Number((grossCogsActivity - rtoCogsReversal).toFixed(2));
    const actualCogs = netCogsActivity;
    // Packaging is 100% burned on ALL shipped orders (even RTO) — no reversal
    const grossPackagingActual = pf.hasMissingHistoricalPackaging ? null : Number((pf.grossPackagingActivity || 0).toFixed(2));
    const cm1Activity = netSalesExGst == null || netCogsActivity == null || grossPackagingActual == null ? null
      : Number((netSalesExGst - netCogsActivity - grossPackagingActual).toFixed(2));
    const laLogistics = Number(pf.shippingFreight.toFixed(2));
    // Verified courier GST is claimable input credit; without a verified split the billed amount is the cost
    const laLogisticsNetOfGst = pf.shiprocketTaxIncomplete ? laLogistics : Number((pf.baseShippingFreight || 0).toFixed(2));
    const laPgFees = pf.pgFees == null ? null : Number(pf.pgFees.toFixed(2));
    const laCheckoutFees = pf.checkoutFees == null ? null : Number(pf.checkoutFees.toFixed(2));
    const cm2Activity = cm1Activity == null || laPgFees == null || laCheckoutFees == null ? null
      : Number((cm1Activity - laLogisticsNetOfGst - laPgFees - laCheckoutFees).toFixed(2));
    const laAdSpend = Number((pf.attributedMetaTotalSpend ?? (pf.attributedMetaBaseSpend * 1.18)).toFixed(2));
    const laMarketing = applyMarketingRules(marketingRules, deliveredRevenue);
    const cm3Activity = cm2Activity == null || laMarketing.total == null ? null : Number((cm2Activity - laAdSpend - laMarketing.total).toFixed(2));
    const liveOperatingEbitda = cm3Activity == null ? null : Number((cm3Activity - skuDirectOverheads).toFixed(2));
    const liveOperatingMargin = liveOperatingEbitda != null && netSalesActivity > 0 ? Number(((liveOperatingEbitda / netSalesActivity) * 100).toFixed(1)) : null;
    const totalLaExp = liveOperatingEbitda == null ? null
      : Number((netCogsActivity + grossPackagingActual + laLogisticsNetOfGst + laPgFees + laCheckoutFees + laAdSpend + laMarketing.total + skuDirectOverheads).toFixed(2));
    const liveOperatingRoi = totalLaExp > 0 ? Number(((liveOperatingEbitda / totalLaExp) * 100).toFixed(1)) : null;

    liveActualsProductLeaderboard.push({
      productId: pf.productId,
      sku: pf.sku,
      productName: pf.productName,
      imageUrl: pf.imageUrl || null,
      productImageUrl: pf.productImageUrl || null,
      orders: pf.shopifyOrders,
      ordersReceived: pf.shopifyOrders,
      placedUnits: pf.placedUnits,
      unitsOrdered: pf.placedUnits,
      deliveredEvents: pf.deliveredOrders,
      finalRtoEvents: pf.rtoOrders,
      cancelledEvents: 0,
      returnEvents: 0,
      refundEvents: 0,
      grossSalesActivity,
      rtoReturnsReversal,
      refundReversal,
      deliveredRevenue,
      inTransitGmv,
      awaitingOrders: pf.awaitingOrders || 0,
      netSalesActivity,
      actualNetRevenue,
      outputGstActivity,
      netSalesExGst,
      grossCogsActivity,
      rtoCogsReversal,
      netCogsActivity,
      actualCogs,
      grossPackagingActivity: grossPackagingActual,
      packagingCost: grossPackagingActual,
      cm1Activity,
      cm1: cm1Activity,
      logistics: laLogistics,
      actualLogistics: laLogistics,
      actualLogisticsNetOfGst: laLogisticsNetOfGst,
      shipping: laLogistics,
      shippingFreight: laLogistics,
      forwardFreight: pf.forwardFreightCohort || 0,
      rtoFreight: pf.rtoFreightCohort || 0,
      weightDiscrepancy: pf.weightDiscrepancyCohort || 0,
      courierGst: pf.courierGst || 0,
      pgFees: laPgFees,
      actualPgFees: laPgFees,
      checkoutFees: laCheckoutFees,
      actualCheckoutFees: laCheckoutFees,
      cm2Activity,
      cm2: cm2Activity,
      adSpend: laAdSpend,
      metaSpend: laAdSpend,
      baseAdSpend: pf.attributedMetaBaseSpend,
      adGst: Number((pf.attributedMetaBaseSpend * 0.18).toFixed(2)),
      directMetaSpend: pf.directMetaBaseSpend || 0,
      unallocatedMetaShare: pf.unallocatedMetaShare || 0,
      adSpendWithGst: laAdSpend,
      costPerPlacedOrder: pf.shopifyOrders > 0 ? Number((laAdSpend / pf.shopifyOrders).toFixed(2)) : 0,
      actualRoas: laAdSpend > 0 ? Number((netSalesActivity / laAdSpend).toFixed(2)) : null,
      actualBaseRoas: pf.attributedMetaBaseSpend > 0 ? Number((netSalesActivity / pf.attributedMetaBaseSpend).toFixed(2)) : null,
      marketingCosts: laMarketing.total,
      marketingCostsBreakdown: laMarketing.items,
      actualRoi: liveOperatingRoi,
      roi: liveOperatingRoi,
      cm3Activity,
      cm3: cm3Activity,
      operatingOverheads: skuDirectOverheads,
      overheadsBreakdown: skuManualOverheadsBreakdown.get(normalizeSku(pf.sku)) || [],
      liveOperatingEbitda,
      ebitda: liveOperatingEbitda,
      liveOperatingMargin,
      margin: liveOperatingMargin,
      liveOperatingRoi,
      deliveredOrders: pf.deliveredOrders,
      actualDeliveredOrders: pf.deliveredOrders,
      rtoOrders: pf.rtoOrders,
      actualRtoOrders: pf.rtoOrders,
      ndrOrders: pf.ndrOrders,
      inTransitOrders: pf.inTransitOrders,
      hasUnverifiedFulfillmentOutcome: Boolean(pf.hasUnverifiedFulfillmentOutcome),
      hasMissingCogs: pf.hasMissingHistoricalCogs || false,
      missingCogsOrders: pf.missingCogsOrders || 0,
      missingCogsAmount: pf.missingCogsAmount || 0,
      hasMissingPackaging: pf.hasMissingHistoricalPackaging || false,
      missingPackagingOrders: pf.missingPackagingOrders || 0,
      status: liveOperatingEbitda == null ? 'Configuration Required' : (liveOperatingEbitda > 0 ? 'Profitable' : (liveOperatingEbitda < 0 ? 'Loss Making' : 'Break Even'))
    });
  }


  // 9. Portfolio Roll-Up with 100% Meta Reconciliation (No spend disappears)
  const portfolioDeliveredRevenue = Number(grossDeliveredRevenue.toFixed(2));
  let portfolioBaseNetRevenue = 0;
  let portfolioOutputGst = 0;
  let portfolioGstComplete = true;
  let portfolioCogsComplete = true;
  for (const pf of productFinancialMap.values()) {
    if (pf.deliveredUnits > 0 && pf.hasMissingHistoricalCogs) portfolioCogsComplete = false;
    if (!(pf.deliveredRevenue > 0)) continue;
    if (pf.productGstSlab !== null && pf.productGstSlab !== undefined && !isNaN(Number(pf.productGstSlab))) {
      const slab = Number(pf.productGstSlab);
      const bNet = Number((pf.deliveredRevenue / (1 + slab)).toFixed(2));
      portfolioBaseNetRevenue += bNet;
      portfolioOutputGst += Number((pf.deliveredRevenue - bNet).toFixed(2));
    } else {
      portfolioGstComplete = false;
    }
  }
  // Delivered revenue outside the catalog has no GST slab either
  const catalogDeliveredRevenue = [...productFinancialMap.values()].reduce((sum, pf) => sum + (pf.deliveredRevenue || 0), 0);
  if (Math.abs(catalogDeliveredRevenue - grossDeliveredRevenue) > 0.5) portfolioGstComplete = false;
  portfolioBaseNetRevenue = portfolioGstComplete ? Number(portfolioBaseNetRevenue.toFixed(2)) : null;
  portfolioOutputGst = portfolioGstComplete ? Number(portfolioOutputGst.toFixed(2)) : null;

  // Portfolio total ad spend incorporates ALL raw base spend (attributed + unallocated + conflict)
  const portfolioMetaBaseSpend = Number(rawMetaBaseSpend.toFixed(2));
  const portfolioMetaTotalSpend = Number((portfolioMetaBaseSpend * 1.18).toFixed(2));
  const portfolioMetaGst = Number((portfolioMetaBaseSpend * 0.18).toFixed(2));
  const portfolioRealizedCogs = portfolioCogsComplete ? Number(realizedCogs.toFixed(2)) : null;
  // Portfolio fees reconcile to product rows (product rate, else workspace rate) when the catalog covers all placed GMV
  const financialRows = [...productFinancialMap.values()];
  const catalogCoversPlacedGmv = Math.abs(financialRows.reduce((sum, pf) => sum + (pf.placedGmv || 0), 0) - grossPlacedGmv) <= 0.5;
  const sumProductFees = field => financialRows.some(pf => pf[field] == null) ? null
    : Number(financialRows.reduce((sum, pf) => sum + pf[field], 0).toFixed(2));
  const portfolioPgFees = prepaidCashCollected <= 0 ? 0
    : catalogCoversPlacedGmv ? sumProductFees('pgFees')
    : activePgFeeRate == null ? null : Number((prepaidCashCollected * activePgFeeRate).toFixed(2));
  const portfolioCheckoutFees = grossPlacedGmv <= 0 ? 0
    : catalogCoversPlacedGmv ? sumProductFees('checkoutFees')
    : activeCheckoutFeeRate == null ? null : Number((grossPlacedGmv * activeCheckoutFeeRate).toFixed(2));
  const portfolioFeeTaxRate = tenantFinConfig.defaultPgTaxRate ?? 0.18;

  // Meta GST stays in the billed ad cost; it is not a verified statutory credit
  const portfolioItcShipping = courierGstCohort;
  const portfolioItcPg = Number(((portfolioPgFees ?? 0) * portfolioFeeTaxRate).toFixed(2));
  const portfolioItcCheckout = Number(((portfolioCheckoutFees ?? 0) * portfolioFeeTaxRate).toFixed(2));
  const portfolioTotalItc = Number((portfolioItcShipping + portfolioItcPg + portfolioItcCheckout + portfolioOperatingItc).toFixed(2));
  const portfolioNetGstPayable = portfolioOutputGst == null || portfolioPgFees == null || portfolioCheckoutFees == null ? null
    : Number(Math.max(0, portfolioOutputGst - portfolioTotalItc).toFixed(2));
  const portfolioPackaging = [...productFinancialMap.values()].some(pf => pf.placedUnits > 0 && pf.hasMissingHistoricalPackaging) ? null
    : Number([...productFinancialMap.values()].reduce((sum, pf) => sum + (pf.grossPackagingActivity || 0), 0).toFixed(2));

  const isLogisticsMateriallyIncomplete = placedOrders >= 30 && cohortShipments.length + extraCommerceParcels <= 1 && dispatchedShipments.length <= 1;

  const portfolioShippingFreight = isLogisticsMateriallyIncomplete ? null : Number(totalCohortFreight.toFixed(2));
  const portfolioBaseShipping = isLogisticsMateriallyIncomplete ? null : Number(baseCohortFreight.toFixed(2));
  const portfolioCourierGst = isLogisticsMateriallyIncomplete ? null : Number((totalCohortFreight - baseCohortFreight).toFixed(2));

  // Ex-GST settled profit: output GST and claimable input GST are pass-through, so net GST payable
  // is not deducted again. Courier cost uses the verified ex-GST base when the split is known.
  const portfolioShippingCost = shiprocketTaxIncomplete ? portfolioShippingFreight : portfolioBaseShipping;
  const portfolioSettledMarketing = applyMarketingRules(marketingRules, portfolioDeliveredRevenue).total;
  const portfolioCostInputs = [portfolioRealizedCogs, portfolioPackaging, portfolioShippingCost, portfolioPgFees, portfolioCheckoutFees, portfolioSettledMarketing];
  const portfolioTotalExpenses = portfolioCostInputs.every(value => value != null)
    ? portfolioCostInputs.reduce((sum, value) => sum + value, 0) + portfolioMetaTotalSpend + portfolioOperatingOverheads
    : null;
  const portfolioNetPat = isLogisticsMateriallyIncomplete || portfolioTotalExpenses == null || portfolioBaseNetRevenue == null
    ? null
    : Number((portfolioBaseNetRevenue - portfolioTotalExpenses).toFixed(2));
  const portfolioPatMargin = portfolioNetPat == null || !portfolioDeliveredRevenue 
    ? null 
    : Number(((portfolioNetPat / portfolioDeliveredRevenue) * 100).toFixed(1));
  const portfolioRoi = portfolioNetPat == null || !portfolioTotalExpenses 
    ? null 
    : Number(((portfolioNetPat / portfolioTotalExpenses) * 100).toFixed(1));
  // Terminal delivery rate: Delivered / (Delivered + RTO) — excludes in-transit / unresolved
  const portfolioTerminalDenominator = deliveredOrdersCount + rtoOrdersCount;
  const portfolioDeliveryRate = isLogisticsMateriallyIncomplete 
    ? null 
    : (portfolioTerminalDenominator > 0 ? Number(((deliveredOrdersCount / portfolioTerminalDenominator) * 100).toFixed(1)) : null);

  // 10. Canonical Period-Scoped Shiprocket Source Population
  const activeOrderMap = new Map();
  for (const l of allShiprocketLedgers) {
    const ordDate = (l.order_date || '').substring(0, 10);
    if (cleanStart && ordDate < cleanStart) continue;
    if (cleanEnd && ordDate > cleanEnd) continue;

    const ordKey = String(l.order_id || l.channel_order_id || l.shiprocket_order_id || l.id).trim();
    if (!ordKey) continue;

    if (!activeOrderMap.has(ordKey)) {
      activeOrderMap.set(ordKey, [l]);
    } else {
      activeOrderMap.get(ordKey).push(l);
    }
  }

  let periodDelivered = 0;
  let periodInTransit = 0;
  let periodActiveNdr = 0;
  let periodAwaitingDispatch = 0;
  let periodActiveRto = 0;
  let periodReturned = 0;
  let periodCancelled = 0;
  let periodException = 0;
  let periodUnknown = 0;

  let totalScopedShipments = 0;
  const distinctScopedAwbs = new Set();
  let forwardFreightScoped = null;
  let rtoFreightScoped = null;
  let courierGstScoped = null;
  let codChargesScoped = null;
  let totalFreightScoped = 0;
  let pricedFreightParcels = 0;
  const missingFreightComponents = { forward: 0, return: 0, tax: 0, cod: 0, weight: 0 };
  let scopedFreightIncomplete = false;
  let scopedTaxIncomplete = false;

  for (const [orderId, shipments] of activeOrderMap.entries()) {
    const primary = shipments[0];
    const rawSt = String(primary.raw_status || primary.status || '').toUpperCase().trim();
    const st = String(primary.status || '').toUpperCase().trim();
    const code = !isNaN(Number(primary.raw_status)) ? Number(primary.raw_status) : null;

    totalScopedShipments += shipments.length;
    for (const s of shipments) {
      const awb = String(s.awb_code || '').trim();
      if (!awb || awb.startsWith('PENDING_') || awb.startsWith('SR_') || distinctScopedAwbs.has(awb)) continue;
      distinctScopedAwbs.add(awb);
      const cost = getDynamicShipmentCosts(s);
      scopedFreightIncomplete ||= cost.totalDeductions === null;
      scopedTaxIncomplete ||= cost.gstDeducted === null;
      if (cost.forwardFreight == null) missingFreightComponents.forward++;
      if (cost.rtoFreight == null) missingFreightComponents.return++;
      if (cost.gstDeducted == null) missingFreightComponents.tax++;
      if (cost.codCharges == null) missingFreightComponents.cod++;
      if (cost.weightDiscrepancy == null) missingFreightComponents.weight++;
      if (cost.forwardFreight != null) forwardFreightScoped = (forwardFreightScoped ?? 0) + cost.forwardFreight;
      if (cost.rtoFreight != null) rtoFreightScoped = (rtoFreightScoped ?? 0) + cost.rtoFreight;
      if (cost.gstDeducted != null) courierGstScoped = (courierGstScoped ?? 0) + cost.gstDeducted;
      if (cost.codCharges != null) codChargesScoped = (codChargesScoped ?? 0) + cost.codCharges;
      if (cost.totalDeductions != null) {
        totalFreightScoped += cost.totalDeductions;
        pricedFreightParcels++;
      }
    }

    // Status Assignment: EXACTLY ONE CANONICAL OPERATIONAL BUCKET PER ORDER
    if (st === 'DELIVERED' || code === 7 || (st.includes('DELIVERED') && !st.includes('RTO') && !rawSt.includes('RTO'))) {
      periodDelivered++;
    } else if (code === 10 || st === 'RTO_DELIVERED' || rawSt.includes('RTO DELIVERED') || rawSt.includes('RTO_DELIVERED')) {
      periodReturned++;
    } else if ([8, 9, 17, 18, 19, 20, 46].includes(code) || st.includes('RTO') || rawSt.includes('RTO') || rawSt.includes('RETURN')) {
      periodActiveRto++;
    } else if ([12, 21].includes(code) || st === 'NDR' || rawSt.includes('NDR') || rawSt.includes('UNDELIVERED')) {
      periodActiveNdr++;
    } else if ([1, 2, 3, 4, 5, 23, 24, 25].includes(code) || st === 'AWAITING_DISPATCH' || st === 'NEW' || rawSt.includes('PICKUP') || rawSt.includes('MANIFEST') || rawSt.includes('BOOKED')) {
      periodAwaitingDispatch++;
    } else if ([16, 22].includes(code) || st.includes('CANCEL') || rawSt.includes('CANCEL')) {
      periodCancelled++;
    } else if (code === 13 || st.includes('LOST') || rawSt.includes('LOST') || st.includes('DAMAGE') || rawSt.includes('DAMAGE') || st.includes('HOLD') || rawSt.includes('HOLD')) {
      periodException++;
    } else if ([6, 14, 15, 36].includes(code) || st.includes('TRANSIT') || rawSt.includes('TRANSIT') || rawSt.includes('SHIPPED') || rawSt.includes('OFD')) {
      periodInTransit++;
    } else {
      periodUnknown++;
    }
  }

  const periodRto = periodActiveRto + periodReturned;
  const periodNdr = periodActiveNdr;
  const scopedShiprocketOrdersCount = activeOrderMap.size;
  const statusSumAssert = periodDelivered + periodInTransit + periodActiveNdr + periodAwaitingDispatch + periodActiveRto + periodReturned + periodCancelled + periodException + periodUnknown;

  const settledPeriodOrders = periodDelivered + periodRto;
  const periodDeliveryRate = settledPeriodOrders > 0 ? Number(((periodDelivered / settledPeriodOrders) * 100).toFixed(1)) : null;
  const periodRtoRate = settledPeriodOrders > 0 ? Number(((periodRto / settledPeriodOrders) * 100).toFixed(1)) : null;
  const periodAvgFreightPerDelivered = scopedFreightIncomplete ? null : periodDelivered > 0
    ? Number((totalFreightScoped / periodDelivered).toFixed(2)) 
    : 0;
  const scopedCourierGst = scopedTaxIncomplete || courierGstScoped == null ? null : Number(courierGstScoped.toFixed(2));

  // Shopify ↔ Shiprocket Reconciliation Breakdown
  const scopedSrOrderIdSet = new Set();
  for (const [orderId, shipments] of activeOrderMap.entries()) {
    const raw = String(orderId || '').trim();
    if (raw) {
      scopedSrOrderIdSet.add(raw);
      scopedSrOrderIdSet.add(raw.replace(/^#/, ''));
      scopedSrOrderIdSet.add('#' + raw.replace(/^#/, ''));
    }
  }

  let matchedShopifyOrdersCount = 0;
  for (const o of currentShopifyOrders) {
    const raw = String(o.shopify_order_id || o.id || '').trim();
    if (scopedSrOrderIdSet.has(raw) || scopedSrOrderIdSet.has(raw.replace(/^#/, '')) || scopedSrOrderIdSet.has('#' + raw.replace(/^#/, ''))) {
      matchedShopifyOrdersCount++;
    }
  }

  let customOrdersCount = 0;
  let whatsappOrdersCount = 0;
  let otherUnmatchedOrdersCount = 0;

  const currentShopifyIdSet = new Set();
  for (const o of currentShopifyOrders) {
    const raw = String(o.shopify_order_id || o.id || '').trim();
    if (raw) {
      currentShopifyIdSet.add(raw);
      currentShopifyIdSet.add(raw.replace(/^#/, ''));
      currentShopifyIdSet.add('#' + raw.replace(/^#/, ''));
    }
  }

  for (const [orderId, shipments] of activeOrderMap.entries()) {
    const isMatched = currentShopifyIdSet.has(orderId) || currentShopifyIdSet.has(orderId.replace(/^#/, '')) || currentShopifyIdSet.has('#' + orderId.replace(/^#/, ''));
    if (!isMatched) {
      const chName = String(shipments[0]?.channel_name || '').toLowerCase();
      const chId = String(shipments[0]?.channel_id || '');
      if (chName.includes('custom') || chId === '6566908') {
        customOrdersCount++;
      } else if (chName.includes('whatsapp') || chId === '11788947') {
        whatsappOrdersCount++;
      } else {
        otherUnmatchedOrdersCount++;
      }
    }
  }

  const unmatchedShopifyOrdersCount = Math.max(0, placedOrders - matchedShopifyOrdersCount);
  const scopedSrOrdersWithoutShopifyMatch = Math.max(0, scopedShiprocketOrdersCount - matchedShopifyOrdersCount);

  // 10b. All-Time Logistics Snapshot
  let allTimeDelivered = 0;
  let allTimeInTransit = 0;
  let allTimeNdr = 0;
  let allTimeRto = 0;
  for (const l of allShiprocketLedgers) {
    const st = (l.status || '').toUpperCase();
    if (st.includes('DELIVERED') && !st.includes('RTO')) allTimeDelivered++;
    else if (st.includes('NDR') || st.includes('UNDELIVERED')) allTimeNdr++;
    else if (st.includes('RTO') || st.includes('RETURN')) allTimeRto++;
    else if (st.includes('TRANSIT') || st.includes('SHIPPED') || st.includes('PICK') || st.includes('MANIFEST')) allTimeInTransit++;
  }

  // Courier Performance Scorecard aggregation
  const courierMap = new Map();
  const standaloneParcels = new Map();
  if (!cohortShipments.length) {
    for (const shipments of activeOrderMap.values()) {
      for (const shipment of shipments) {
        const awb = String(shipment.awb_code ?? '').trim();
        if (distinctScopedAwbs.has(awb) && !standaloneParcels.has(awb)) standaloneParcels.set(awb, shipment);
      }
    }
  }
  const courierParcels = cohortShipments.length ? cohortShipments : standaloneParcels.values();
  for (const l of courierParcels) {
    const rawCourier = String(l.courier_name || l.courier || 'Direct Carrier').trim();
    const courierName = rawCourier || 'Direct Carrier';
    if (!courierMap.has(courierName)) {
      courierMap.set(courierName, {
        courier: courierName,
        shipments: 0,
        delivered: 0,
        activeRto: 0,
        finalRto: 0,
        activeNdr: 0,
        inTransit: 0,
        codShipments: 0,
        prepShipments: 0,
        totalFreight: 0,
        deliveredFreight: 0,
        forwardFreight: 0,
        rtoFreight: 0,
        transitDaysList: []
      });
    }
    const cStat = courierMap.get(courierName);
    cStat.shipments++;
    const isCod = (l.payment_mode || '').toUpperCase().includes('COD');
    if (isCod) cStat.codShipments++;
    else cStat.prepShipments++;

    const cost = getDynamicShipmentCosts(l);
    const fr = cost.totalDeductions;
    const fwd = cost.forwardFreight;
    const rto = cost.rtoFreight;
    cStat.freightIncomplete ||= fr === null;

    cStat.totalFreight += fr;
    cStat.forwardFreight += fwd;
    cStat.rtoFreight += rto;

    const stage = classifyShiprocketShipmentStatus(l.status, l.raw_status, null, l.awb_code);
    if (stage === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
      cStat.delivered++;
      cStat.deliveredFreight += fr;
      if (l.order_date && l.delivered_date) {
        const d1 = new Date(l.order_date).getTime();
        const d2 = new Date(l.delivered_date).getTime();
        if (!isNaN(d1) && !isNaN(d2) && d2 >= d1) {
          const days = Math.max(0, (d2 - d1) / (1000 * 60 * 60 * 24));
          cStat.transitDaysList.push(days);
        }
      }
    } else if (stage === CANONICAL_SHIPMENT_STATUS.FINAL_RTO) {
      cStat.finalRto++;
    } else if (stage === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) {
      cStat.activeRto++;
    } else if (stage === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) {
      cStat.activeNdr++;
    } else if (stage === CANONICAL_SHIPMENT_STATUS.IN_TRANSIT) {
      cStat.inTransit++;
    }
  }

  const courierScorecard = Array.from(courierMap.values()).map(c => {
    const closed = c.delivered + c.finalRto;
    const settled = closed + c.activeRto;
    const deliveryRate = settled > 0 ? Number(((c.delivered / settled) * 100).toFixed(1)) : null;
    const rtoRate = settled > 0 ? Number((((c.activeRto + c.finalRto) / settled) * 100).toFixed(1)) : null;
    const avgFreight = !c.freightIncomplete && c.shipments > 0 ? Number((c.totalFreight / c.shipments).toFixed(2)) : null;
    const avgFreightPerDelivered = !c.freightIncomplete && c.delivered > 0
      ? Number((c.deliveredFreight / c.delivered).toFixed(2)) : null;

    let medianDays = null;
    let avgDays = null;
    let p90Days = null;
    if (c.transitDaysList.length > 0) {
      const sorted = [...c.transitDaysList].sort((a, b) => a - b);
      avgDays = Number((sorted.reduce((a, b) => a + b, 0) / sorted.length).toFixed(1));
      const mid = Math.floor(sorted.length / 2);
      medianDays = Number((sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2).toFixed(1));
      const p90Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9));
      p90Days = Number(sorted[p90Idx].toFixed(1));
    }

    const sampleQualified = closed >= 30;

    return {
      courier: c.courier,
      shipments: c.shipments,
      delivered: c.delivered,
      activeRto: c.activeRto,
      finalRto: c.finalRto,
      activeNdr: c.activeNdr,
      inTransit: c.inTransit,
      terminalClosed: closed,
      deliveryRate,
      rtoRate,
      totalFreight: c.freightIncomplete ? null : Number(c.totalFreight.toFixed(2)),
      deliveredFreight: c.freightIncomplete ? null : Number(c.deliveredFreight.toFixed(2)),
      avgFreight,
      avgFreightPerDelivered,
      medianDeliveryDays: medianDays,
      avgDeliveryDays: avgDays,
      p90DeliveryDays: p90Days,
      codShare: c.shipments > 0 ? Number(((c.codShipments / c.shipments) * 100).toFixed(1)) : 0,
      prepaidShare: c.shipments > 0 ? Number(((c.prepShipments / c.shipments) * 100).toFixed(1)) : 0,
      sampleQualified,
      sampleTier: sampleQualified ? 'VERIFIED_SAMPLE (≥30)' : 'EMERGING_SAMPLE (<30)'
    };
  }).sort((a, b) => b.shipments - a.shipments);

  const { shopify: shopifyCoverageRow, meta: metaCoverageRow, shiprocket: srCoverageRow } = reportCoverage;
  const shopifyCoverageStart = shopifyCoverageRow?.min_date || null;
  const shopifyCoverageEnd = shopifyCoverageRow?.max_date || null;
  const hasPeriodCoverage = ({ coverageStart, coverageEnd }) => Boolean(coverageStart && coverageEnd
    && (!cleanStart || cleanStart >= String(coverageStart).slice(0, 10))
    && (!cleanEnd || cleanEnd <= String(coverageEnd).slice(0, 10)));
  const commerceAvailable = currentShopifyOrders.length > 0 || hasPeriodCoverage({ coverageStart: shopifyCoverageStart, coverageEnd: shopifyCoverageEnd });

  // Portfolio projections are known only when every product contributes a value (no partial sums)
  const everyProjected = field => (!mixedSources || commerceAvailable) && projectedProductLeaderboard.every(row => row[field] != null);
  const projectedRevenueKnown = everyProjected('projectedDeliveredRevenue');
  const projectedOutputGst = projectedRevenueKnown && everyProjected('productGstAmount')
    ? projectedProductLeaderboard.reduce((sum, row) => sum + Math.round(row.productGstAmount * 100), 0) / 100
    : null;
  const projectedCogsKnown = everyProjected('projectedCogs');
  const projectedPackagingKnown = everyProjected('projectedPackagingCost');
  const projectedPgFeesKnown = everyProjected('projectedPgFees');
  const projectedCheckoutFeesKnown = everyProjected('projectedCheckoutFees');
  const projectedFeesKnown = projectedPgFeesKnown && projectedCheckoutFeesKnown;
  if (mixedSources) {
    portfolioProjectedShipping = orderFreightProjection.total ?? 0;
    // Combined fulfillment has no itemized courier tax split, so the billed freight is the cost
    portfolioProjectedShippingNet = portfolioProjectedShipping;
  }
  const projectedFreightKnown = mixedSources
    ? commerceAvailable && completeSourceActivity && orderFreightProjection.total != null
    : everyProjected('projectedShippingFreight');
  const projectedNetRevenueKnown = projectedRevenueKnown && projectedOutputGst != null;
  const projectedContributionKnown = projectedNetRevenueKnown && projectedCogsKnown && projectedPackagingKnown;
  const projectedProfitKnown = projectedContributionKnown && projectedFreightKnown && projectedFeesKnown;
  const round2 = value => value == null ? null : Number(value.toFixed(2));
  const projectedLogisticsAndFeesTotal = projectedFreightKnown && projectedFeesKnown
    ? portfolioProjectedShippingNet + portfolioProjectedPgFees + portfolioProjectedCheckoutFees : null;
  const portfolioProjectedNetRev = projectedNetRevenueKnown ? portfolioProjectedDeliveredRev - projectedOutputGst : null;
  const portfolioProjectedCm1 = projectedContributionKnown ? portfolioProjectedNetRev - portfolioProjectedCogs - portfolioProjectedPackaging : null;
  const portfolioProjectedCm2 = projectedProfitKnown ? portfolioProjectedCm1 - projectedLogisticsAndFeesTotal : null;
  const portfolioProjectedMarketing = applyMarketingRules(marketingRules, projectedRevenueKnown ? portfolioProjectedDeliveredRev : NaN);
  const portfolioProjectedCm3 = portfolioProjectedCm2 == null || portfolioProjectedMarketing.total == null ? null
    : portfolioProjectedCm2 - portfolioMetaTotalSpend - portfolioProjectedMarketing.total;
  const portfolioProjectedEbitda = portfolioProjectedCm3 == null ? null : portfolioProjectedCm3 - portfolioOperatingOverheads;
  const portfolioProjectedExpenses = portfolioProjectedEbitda == null ? null
    : portfolioProjectedCogs + portfolioProjectedPackaging + projectedLogisticsAndFeesTotal + portfolioMetaTotalSpend + portfolioProjectedMarketing.total + portfolioOperatingOverheads;

  // ROAS Metrics (Placed, Projected, Actual)
  const roasMetrics = {
    placedRoas: grossPlacedGmv > 0 && portfolioMetaTotalSpend > 0 ? Number((grossPlacedGmv / portfolioMetaTotalSpend).toFixed(2)) : null,
    projectedRoas: projectedRevenueKnown && portfolioProjectedDeliveredRev > 0 && portfolioMetaTotalSpend > 0 ? Number((portfolioProjectedDeliveredRev / portfolioMetaTotalSpend).toFixed(2)) : null,
    actualRoas: portfolioDeliveredRevenue > 0 && portfolioMetaTotalSpend > 0 ? Number((portfolioDeliveredRevenue / portfolioMetaTotalSpend).toFixed(2)) : null,
    placedBaseRoas: grossPlacedGmv > 0 && rawMetaBaseSpend > 0 ? Number((grossPlacedGmv / rawMetaBaseSpend).toFixed(2)) : null,
    projectedBaseRoas: projectedRevenueKnown && portfolioProjectedDeliveredRev > 0 && rawMetaBaseSpend > 0 ? Number((portfolioProjectedDeliveredRev / rawMetaBaseSpend).toFixed(2)) : null,
    actualBaseRoas: portfolioDeliveredRevenue > 0 && rawMetaBaseSpend > 0 ? Number((portfolioDeliveredRevenue / rawMetaBaseSpend).toFixed(2)) : null
  };

  const fulfillmentPopulation = connectedFulfillment?.sourcePopulation;
  const connectedDeliveredParcels = connectedFulfillment?.courierScorecard.reduce((sum, courier) => sum + courier.delivered, 0) ?? 0;
  const verifiedAverageFreight = mixedSources
    ? (!connectedFulfillment.hasUnverifiedCosts && connectedDeliveredParcels > 0 && fulfillmentPopulation.totalFreight != null
      ? Number((fulfillmentPopulation.totalFreight / connectedDeliveredParcels).toFixed(2)) : null)
    : periodAvgFreightPerDelivered;

  // LOOMA Deterministic Business Insights (Answering the 5 CEO questions)
  const loomaInsights = [
    {
      id: 'ins_trajectory',
      question: 'How are we doing?',
      category: 'REVENUE_TRAJECTORY',
      title: 'Contribution Pacing & Profitability',
      status: projectedProfitKnown && portfolioProjectedDeliveredRev > 0 ? 'READY' : 'NEEDS_DATA',
      confidence: 'HIGH',
      finding: !projectedProfitKnown ? 'Projected contribution is Not Available until the required delivery and cost data can be verified.' : `Projected delivered revenue is pacing at ₹${(portfolioProjectedDeliveredRev/1000).toFixed(1)}k with Projected CM3 at ₹${(portfolioProjectedCm3/1000).toFixed(1)}k.`,
      recommendedAction: 'Protect CM3 margins by maintaining COGS discipline and monitoring freight costs on low-AOV SKUs.',
      supportingMetrics: {
        placedGmv: grossPlacedGmv,
        projectedDeliveredRevenue: projectedRevenueKnown ? portfolioProjectedDeliveredRev : null,
        metaSpend: portfolioMetaTotalSpend,
        metaBaseSpend: portfolioMetaBaseSpend,
        metaGst: portfolioMetaGst,
        projectedRoas: roasMetrics.projectedRoas
      }
    },
    {
      id: 'ins_roas',
      question: 'What is working?',
      category: 'ACQUISITION_EFFICIENCY',
      title: 'ROAS & Performance Ad Efficiency',
      status: 'READY',
      confidence: 'HIGH',
      finding: `Demand Placed ROAS is ${roasMetrics.placedRoas == null ? 'Not Available' : `${roasMetrics.placedRoas}x`} and Projected Delivered ROAS is ${roasMetrics.projectedRoas == null ? 'Not Available' : `${roasMetrics.projectedRoas}x`} across attributed campaigns.`,
      recommendedAction: 'Scale top attributed SKU campaigns while auditing unallocated ad sets with low return.',
      supportingMetrics: {
        placedRoas: roasMetrics.placedRoas,
        projectedRoas: roasMetrics.projectedRoas,
        actualRoas: roasMetrics.actualRoas
      }
    },
    {
      id: 'ins_retention',
      question: 'Are customers valuable?',
      category: 'CUSTOMER_VALUE',
      title: 'Customer Repeat & Retention Dynamics',
      status: 'NEEDS_DATA',
      confidence: null,
      finding: 'Customer retention requires a stable customer identifier across imported orders.',
      supportingMetrics: null
    },
    {
      id: 'ins_logistics',
      question: 'What is hurting us?',
      category: 'DELIVERY_ECONOMICS',
      title: 'Freight & Fulfillment Economics',
      status: verifiedAverageFreight == null ? 'NEEDS_DATA' : 'READY',
      confidence: verifiedAverageFreight == null ? null : 'HIGH',
      finding: verifiedAverageFreight == null ? 'Verified courier freight per delivered parcel is Not Available for this selection.'
        : `Observed courier freight averages ₹${verifiedAverageFreight} per delivered shipment with an outcome maturity of ${((distinctDeliveredOrderIds.size + distinctRtoOrderIds.size) / Math.max(1, placedOrders) * 100).toFixed(1)}%.`,
      recommendedAction: 'Route shipments via high-performing couriers with proven delivery rates above 75% on closed cohorts.',
      supportingMetrics: {
        avgFreightPerDelivered: verifiedAverageFreight,
        totalShipments: mixedSources ? fulfillmentPopulation.shipments : totalScopedShipments,
        delivered: mixedSources ? fulfillmentPopulation.deliveredOrders : periodDelivered,
        rto: mixedSources ? fulfillmentPopulation.returnedOrders : periodRto
      }
    }
  ];

  // 12. True Data Coverage Audit across all channels
  const isShopifyCovered = cleanStart ? Boolean(shopifyCoverageStart && cleanStart >= shopifyCoverageStart) : true;

  const metaCoverageStart = metaCoverageRow?.min_date || null;
  const metaCoverageEnd = metaCoverageRow?.max_date || null;
  const isMetaCovered = cleanStart ? Boolean(metaCoverageStart && cleanStart >= metaCoverageStart) : true;

  const srCoverageStart = srCoverageRow?.min_date || null;
  const srCoverageEnd = srCoverageRow?.max_date || null;
  const isSrCovered = cleanStart ? Boolean(srCoverageStart && cleanStart >= srCoverageStart) : true;

  const dataCoverage = {
    shopify: {
      coverageStart: shopifyCoverageStart,
      coverageEnd: shopifyCoverageEnd,
      isRangeFullyCovered: isShopifyCovered,
      totalRecords: parseInt(shopifyCoverageRow?.count, 10) || 0,
      status: !isShopifyCovered ? 'NOT_BACKFILLED' : (currentShopifyOrders.length === 0 ? 'NO_ACTIVITY' : 'AVAILABLE')
    },
    meta: {
      coverageStart: metaCoverageStart,
      coverageEnd: metaCoverageEnd,
      isRangeFullyCovered: isMetaCovered,
      totalRecords: parseInt(metaCoverageRow?.count, 10) || 0,
      status: !isMetaCovered ? 'NOT_BACKFILLED' : (currentMetaInsights.length === 0 ? 'NO_ACTIVITY' : 'AVAILABLE')
    },
    shiprocket: {
      coverageStart: srCoverageStart,
      coverageEnd: srCoverageEnd,
      isRangeFullyCovered: isSrCovered,
      totalRecords: parseInt(srCoverageRow?.count, 10) || 0,
      status: !isSrCovered ? 'NOT_BACKFILLED' : ((cohortShipments.length === 0 && dispatchedShipments.length === 0) ? 'NO_ACTIVITY' : 'AVAILABLE')
    }
  };

  const dataAvailability = {
    commerce: commerceAvailable,
    advertising: currentMetaInsights.length > 0 || hasPeriodCoverage(dataCoverage.meta),
    logistics: mixedSources ? Boolean(completeSourceActivity)
      : cohortShipments.length > 0 || dispatchedShipments.length > 0 || hasPeriodCoverage(dataCoverage.shiprocket)
  };

  const portfolioRates = mixedSources ? historicalProviderRates(providerHistory, isAllProduct ? null : targetSku) : null;
  const canonicalPortfolioRateInfo = mixedSources ? {
    scope: isAllProduct ? 'ALL_PRODUCTS' : 'SINGLE_PRODUCT',
    sku: targetSku,
    blendedDeliveryRate: portfolioRates?.blended.canonicalDeliveryRate ?? null,
    codDeliveryRate: portfolioRates?.cod.canonicalDeliveryRate ?? null,
    prepaidDeliveryRate: portfolioRates?.prepaid.canonicalDeliveryRate ?? null,
    blendedRateSource: portfolioRates?.blended.canonicalDeliveryRate != null ? 'Historical Fulfillment Truth' : 'Unavailable'
  } : currentLegacyDeliveryRates
    ? summarizePortfolioDeliveryRate(currentLegacyDeliveryRates, productId)
    : await getCurrentPortfolioDeliveryRate(cleanTenantId, productId);

  const result = {
    scope: { cleanStart, cleanEnd, timezone, preset: preset || 'custom', productId: targetSku, paymentMode: targetMode },
    coverage: dataCoverage,
    dataAvailability,
    customerIntelligence: null,
    roas: roasMetrics,
    insights: loomaInsights,
    overview: {
      coverage: dataCoverage,
      customerIntelligence: null,
      roas: roasMetrics,
      insights: loomaInsights,
      placedOrders,
      placedUnits,
      grossPlacedGmv: Number(grossPlacedGmv.toFixed(2)),
      deliveredOrders: isLogisticsMateriallyIncomplete ? null : distinctDeliveredOrderIds.size,
      deliveredUnits: isLogisticsMateriallyIncomplete ? null : deliveredUnitsCount,
      deliveredRevenue: isLogisticsMateriallyIncomplete ? null : portfolioDeliveredRevenue,
      deliveryRate: portfolioDeliveryRate,
      roas: roasMetrics,
      metaSpend: portfolioMetaBaseSpend,
      metaBaseSpend: portfolioMetaBaseSpend,
      metaAttributedSpend: Number(attributedMetaBaseSpend.toFixed(2)),
      metaUnallocatedSpend: Number(unallocatedMetaBaseSpend.toFixed(2)),
      metaConflictSpend: Number(conflictMetaBaseSpend.toFixed(2)),
      metaCoveragePct: rawMetaBaseSpend > 0 ? Number(((attributedMetaBaseSpend / rawMetaBaseSpend) * 100).toFixed(1)) : 0,
      realizedCogs: isLogisticsMateriallyIncomplete ? null : portfolioRealizedCogs,
      shippingFreight: portfolioShippingFreight,
      shippingBase: portfolioBaseShipping,
      courierGst: portfolioCourierGst,
      weightDiscrepancy: Number(weightDiscrepancyCohort.toFixed(2)),
      rtoFreight: Number(rtoFreightCohort.toFixed(2)),
      totalCourierDeduction: portfolioShippingFreight,
      netPat: portfolioNetPat,
      patMargin: portfolioPatMargin,
      unconfiguredSkuCount,
      configuredSkuCount,
      hasUnconfiguredSkus: unconfiguredSkuCount > 0,
      isLogisticsIncomplete: isLogisticsMateriallyIncomplete,
      remittance: {
        prepaidCashCollected: targetMode === 'COD' ? 0 : Number(prepaidCashCollected.toFixed(2)),
        prepaidPlacedOrders: targetMode === 'COD' ? 0 : prepOrders,
        prepaidDeliveredOrders: isLogisticsMateriallyIncomplete ? null : (targetMode === 'COD' ? 0 : prepaidDeliveredOrdersCount),
        prepaidDeliveredGmv: isLogisticsMateriallyIncomplete ? null : (targetMode === 'COD' ? 0 : Number(prepaidDeliveredGmv.toFixed(2))),

        deliveredCodOrders: isLogisticsMateriallyIncomplete ? null : (targetMode === 'PREPAID' ? 0 : deliveredCodOrdersCount),
        deliveredCodGross: isLogisticsMateriallyIncomplete ? null : (targetMode === 'PREPAID' ? 0 : Number(deliveredCodGross.toFixed(2))),
        deliveredCodDeductions: isLogisticsMateriallyIncomplete ? null : (targetMode === 'PREPAID' ? 0 : Number(deliveredCodDeductions.toFixed(2))),
        estimatedNetCodReceivable: isLogisticsMateriallyIncomplete ? null : (targetMode === 'PREPAID' ? 0 : Number(estimatedNetCodReceivable.toFixed(2))),

        actualCodRemitted: null,
        actualCodRemittedStatus: isLogisticsMateriallyIncomplete ? 'Data incomplete' : 'Data unavailable',

        codPending: isLogisticsMateriallyIncomplete ? null : (targetMode === 'PREPAID' ? 0 : Number(codPending.toFixed(2))),
        codPendingBreakdown: isLogisticsMateriallyIncomplete ? null : {
          inTransitGmv: Number(codInTransitGmv.toFixed(2)),
          inTransitOrders: codInTransitOrdersCount,
          ndrGmv: Number(codNdrGmv.toFixed(2)),
          ndrOrders: codNdrOrdersCount,
          awaitingGmv: Number(codAwaitingGmv.toFixed(2)),
          awaitingOrders: codAwaitingOrdersCount,
          rtoGmv: Number(codRtoGmv.toFixed(2)),
          rtoOrders: codRtoOrdersCount
        },

        deliveredRevenue: isLogisticsMateriallyIncomplete ? null : portfolioDeliveredRevenue,
        modeScope: targetMode || 'ALL'
      }
    },
    commerce: {
      grossSales: Number(grossPlacedGmv.toFixed(2)),
      merchandiseSubtotal: Number(merchandiseSubtotal.toFixed(2)),
      totalOrders: placedOrders,
      totalUnits: placedUnits,
      aov: placedOrders > 0 ? Number((grossPlacedGmv / placedOrders).toFixed(2)) : 0,
      codOrders,
      prepOrders,
      codGmv: Number(codGmv.toFixed(2)),
      prepGmv: Number(prepGmv.toFixed(2)),
      liquidityRisk,
      basketMetrics,
      preDispatchLeakage: mixedSources ? {
        ...preDispatchLeakage,
        savedCourierFreight: commerceAvailable && preDispatchLeakage.cancelledOrders === 0 ? 0 : null
      } : preDispatchLeakage,
      stateBreakdown,
      dayOfWeekDistribution,
      productRanking: Array.from(productCommerceMap.values()).map(({ orderIds, codOrderIds, ...p }) => ({
        ...p, orders: orderIds.size, codOrders: codOrderIds.size, prepOrders: orderIds.size - codOrderIds.size
      })).map(p => ({
        ...p,
        revenue: Number(p.gmv.toFixed(2)),
        gmv: Number(p.gmv.toFixed(2)),
        aov: p.orders > 0 ? Number((p.gmv / p.orders).toFixed(2)) : 0,
        avgPrice: p.orders > 0 ? Number((p.gmv / p.orders).toFixed(2)) : 0,
        codRatio: p.orders > 0 ? Number(((p.codOrders / p.orders) * 100).toFixed(1)) : 0,
        prepRatio: p.orders > 0 ? Number(((p.prepOrders / p.orders) * 100).toFixed(1)) : 0
      })).sort((a, b) => b.gmv - a.gmv),
      salesTrend: Array.from(dailyCommerceMap.values()).map(d => ({
        ...d,
        revenue: Number((d.revenue || d.gmv || 0).toFixed(2)),
        gmv: Number((d.gmv || 0).toFixed(2)),
        orders: d.ordersSet ? d.ordersSet.size : (d.orders || 0),
        units: d.units,
        aov: d.ordersSet?.size > 0 ? Number((d.gmv / d.ordersSet.size).toFixed(2)) : null,
        codOrders: d.codOrdersSet ? d.codOrdersSet.size : (d.codOrders || 0),
        prepaidOrders: d.prepOrdersSet ? d.prepOrdersSet.size : (d.prepaidOrders || 0),
        codGmv: Number((d.codGmv || 0).toFixed(2)),
        prepGmv: Number((d.prepGmv || 0).toFixed(2))
      })).sort((a, b) => a.date.localeCompare(b.date)),
      recentOrders: currentShopifyOrders.slice(0, 50)
    },
    logistics: {
      connectedSources: connectedFulfillment,
      geography: shiprocketCharts ? {
        stateBreakdown: shiprocketCharts.stateBreakdown, cohorts: shiprocketCharts.cohorts,
        geographyScopedOrders: shiprocketCharts.sourcePopulation.scopedOrders
      } : null,
      sourcePopulation: {
        scopedOrders: scopedShiprocketOrdersCount,
        shipments: totalScopedShipments,
        distinctAwbs: distinctScopedAwbs.size,
        deliveredOrders: periodDelivered,
        inTransitOrders: periodInTransit,
        ndrOrders: periodNdr,
        activeNdrOrders: periodActiveNdr,
        awaitingDispatchOrders: periodAwaitingDispatch,
        rtoOrders: periodRto,
        activeRtoOrders: periodActiveRto,
        returnedOrders: periodReturned,
        finalRtoOrders: periodReturned,
        cancelledOrders: periodCancelled,
        exceptionOrders: periodException,
        unknownOrders: periodUnknown,
        statusSum: statusSumAssert,
        deliveryRate: periodDeliveryRate,
        rtoRate: periodRtoRate,
        forwardFreight: forwardFreightScoped == null ? null : Number(forwardFreightScoped.toFixed(2)),
        rtoFreight: rtoFreightScoped == null ? null : Number(rtoFreightScoped.toFixed(2)),
        courierGst: scopedCourierGst,
        codCharges: codChargesScoped == null ? null : Number(codChargesScoped.toFixed(2)),
        totalFreight: scopedFreightIncomplete ? null : Number(totalFreightScoped.toFixed(2)),
        recordedFreight: pricedFreightParcels ? Number(totalFreightScoped.toFixed(2)) : null,
        pricedFreightParcels,
        missingFreightComponents,
        freightIncomplete: scopedFreightIncomplete,
        courierTaxIncomplete: scopedTaxIncomplete,
        baseFreight: scopedFreightIncomplete || scopedCourierGst == null
          ? null : Number((totalFreightScoped - courierGstScoped).toFixed(2)),
        gst: scopedCourierGst,
        avgFreightPerDelivered: periodAvgFreightPerDelivered
      },
      statusDistribution: [
        { name: 'Delivered', count: periodDelivered, percentage: scopedShiprocketOrdersCount > 0 ? Number(((periodDelivered / scopedShiprocketOrdersCount) * 100).toFixed(1)) : 0, color: '#10B981' },
        { name: 'Active RTO', count: periodActiveRto, percentage: scopedShiprocketOrdersCount > 0 ? Number(((periodActiveRto / scopedShiprocketOrdersCount) * 100).toFixed(1)) : 0, color: '#F43F5E' },
        { name: 'Returned', count: periodReturned, percentage: scopedShiprocketOrdersCount > 0 ? Number(((periodReturned / scopedShiprocketOrdersCount) * 100).toFixed(1)) : 0, color: '#BE123C' },
        { name: 'In Transit', count: periodInTransit, percentage: scopedShiprocketOrdersCount > 0 ? Number(((periodInTransit / scopedShiprocketOrdersCount) * 100).toFixed(1)) : 0, color: '#3B82F6' },
        { name: 'Active NDR', count: periodActiveNdr, percentage: scopedShiprocketOrdersCount > 0 ? Number(((periodActiveNdr / scopedShiprocketOrdersCount) * 100).toFixed(1)) : 0, color: '#F59E0B' },
        { name: 'Awaiting Dispatch', count: periodAwaitingDispatch, percentage: scopedShiprocketOrdersCount > 0 ? Number(((periodAwaitingDispatch / scopedShiprocketOrdersCount) * 100).toFixed(1)) : 0, color: '#64748B' },
        ...(periodCancelled > 0 ? [{ name: 'Cancelled', count: periodCancelled, percentage: Number(((periodCancelled / scopedShiprocketOrdersCount) * 100).toFixed(1)), color: '#94A3B8' }] : []),
        ...(periodException > 0 ? [{ name: 'Exception', count: periodException, percentage: Number(((periodException / scopedShiprocketOrdersCount) * 100).toFixed(1)), color: '#8B5CF6' }] : [])
      ],
      shopifyReconciliation: {
        shopifyPlacedOrders: placedOrders,
        shopifyCohortOrders: placedOrders,
        matchedShopifyOrders: matchedShopifyOrdersCount,
        unmatchedShopifyOrders: unmatchedShopifyOrdersCount,
        scopedSrOrdersWithShopifyMatch: matchedShopifyOrdersCount,
        scopedSrOrdersWithoutShopifyMatch: scopedSrOrdersWithoutShopifyMatch,
        breakdown: {
          customOrders: customOrdersCount,
          whatsappOrders: whatsappOrdersCount,
          otherUnmatchedOrders: otherUnmatchedOrdersCount
        },
        matchedOrders: matchedShopifyOrdersCount,
        unmatchedOrders: unmatchedShopifyOrdersCount,
        shiprocketOnlyOrders: scopedSrOrdersWithoutShopifyMatch
      },
      selectedCohort: {
        shopifyCohortOrders: placedOrders,
        matchedOrders: distinctMatchedOrderIds.size,
        unmatchedOrders: Math.max(0, placedOrders - distinctMatchedOrderIds.size),
        cohortShipments: (dispatchedShipments.length > 0 ? dispatchedShipments.length : cohortShipments.length) + extraCommerceParcels,
        distinctAwbs: new Set([...cohortShipments, ...dispatchedShipments].map(s => s.awb_code).filter(Boolean)).size,
        deliveredOrders: distinctDeliveredOrderIds.size,
        deliveredShipments: deliveredShipmentsCount,
        deliveredUnits: deliveredUnitsCount,
        inTransitOrders: distinctInTransitOrderIds.size,
        inTransitShipments: inTransitShipmentsCount,
        ndrOrders: distinctNdrOrderIds.size,
        ndrShipments: ndrShipmentsCount,
        rtoOrders: distinctRtoOrderIds.size,
        rtoShipments: rtoShipmentsCount,
        deliveryRate: portfolioDeliveryRate,
        cohortFreight: portfolioShippingFreight,
        forwardFreight: Number(forwardFreightCohort.toFixed(2)),
        rtoFreight: Number(rtoFreightCohort.toFixed(2)),
        weightDiscrepancy: Number(weightDiscrepancyCohort.toFixed(2)),
        courierGst: Number(courierGstCohort.toFixed(2)),
        codCharges: Number(codChargesCohort.toFixed(2)),
        avgFreightPerDelivered: distinctDeliveredOrderIds.size > 0 ? Number((portfolioShippingFreight / distinctDeliveredOrderIds.size).toFixed(2)) : 0
      },
      productDelivery: Array.from(productFinancialMap.values()).map(pf => {
        const nSku = normalizeSku(pf.sku);
        const lifetime = lifetimeDeliveryStats.get(nSku)?.lifetimeTerminalOrders || 0;
        const manualConfig = manualDeliveryRates.get(nSku);
        const manualRate = manualConfig?.manualDeliveryRate ?? (pf.product?.manual_delivery_rate != null ? parseFloat(pf.product.manual_delivery_rate) : null);

        const deliveryMetrics = calculateDeliveryRateMetrics({
          lifetimeTerminalOrders: lifetime,
          periodDelivered: pf.deliveredOrders,
          periodFinalRto: pf.rtoOrders || 0,
          periodActiveNdr: pf.ndrOrders || 0,
          manualRate,
          ndrAssumption
        });

        const weeklyDelta = weeklyDeliveryTrends.get(nSku) ?? null;
        const avgFreight = pf.deliveredOrders > 0 ? Number((pf.shippingFreight / pf.deliveredOrders).toFixed(2)) : 0;
        return {
          productId: pf.productId,
          sku: pf.sku,
          productName: pf.productName,
          shipments: pf.cohortShipments,
          delivered: pf.deliveredOrders,
          deliveredUnits: pf.deliveredUnits,
          inTransit: pf.inTransitOrders,
          ndr: pf.ndrOrders,
          rto: pf.rtoOrders,
          deliveryRate: deliveryMetrics.canonicalDeliveryRate,
          canonicalDeliveryRate: deliveryMetrics.canonicalDeliveryRate,
          observedDeliveryRate: deliveryMetrics.observedDeliveryRate,
          projectedDeliveryRate: deliveryMetrics.projectedDeliveryRate,
          deliveryMode: deliveryMetrics.mode,
          lifetimeTerminalOrders: deliveryMetrics.lifetimeTerminalOrders,
          progressToThreshold: deliveryMetrics.progressToThreshold,
          remainingToThreshold: deliveryMetrics.remainingToThreshold,
          deliveryState: deliveryMetrics.state,
          deliveryProvenance: deliveryMetrics.provenance,
          weeklyDeltaPoints: weeklyDelta,
          avgFreight,
          totalFreight: pf.shippingFreight,
          forwardFreight: Number(pf.baseShippingFreight.toFixed(2)),
          rtoFreight: Number((pf.rtoFreightCohort || 0).toFixed(2)),
          weightDiscrepancy: Number((pf.weightDiscrepancyCohort || 0).toFixed(2))
        };
      }).filter(p => p.shipments > 0 || p.delivered > 0 || p.inTransit > 0).sort((a, b) => b.shipments - a.shipments),
      allTimeSnapshot: {
        totalShipments: allShiprocketLedgers.length,
        delivered: allTimeDelivered,
        inTransit: allTimeInTransit,
        ndr: allTimeNdr,
        rto: allTimeRto,
        totalFreight: Number(allShiprocketLedgers.reduce((sum, l) => sum + (Number(l.total_deductions) || 0), 0).toFixed(2)),
        deliveryRate: allShiprocketLedgers.length > 0 ? Number(((allTimeDelivered / allShiprocketLedgers.length) * 100).toFixed(1)) : 0
      },
      courierScorecard,
      courierRankings: {
        bestDelivery: [...courierScorecard].sort((a, b) => (b.deliveryRate || 0) - (a.deliveryRate || 0)),
        fastest: [...courierScorecard].filter(c => c.medianDeliveryDays != null).sort((a, b) => a.medianDeliveryDays - b.medianDeliveryDays),
        lowestRto: [...courierScorecard].filter(c => c.rtoRate != null).sort((a, b) => a.rtoRate - b.rtoRate)
      }
    },
    marketing: (() => {
      // 1. Hourly Buying Rhythm & Ad Spend Velocity (00:00 to 23:00 IST)
      const hourlyMetaMap = new Map((rawHourlyMetaSpend || []).map(h => [h.hour, h]));
      const rawHourlySum = (rawHourlyMetaSpend || []).reduce((sum, h) => sum + (h.baseSpend || 0), 0);
      const spendScaleFactor = (rawMetaBaseSpend > 0 && rawHourlySum > 0) ? (rawMetaBaseSpend / rawHourlySum) : 1;

      const hourlyCounts = Array.from({ length: 24 }, (_, i) => {
        const hr = i;
        const period = hr >= 12 ? 'PM' : 'AM';
        const displayHr = hr === 0 ? 12 : (hr > 12 ? hr - 12 : hr);
        const metaH = hourlyMetaMap.get(hr) || { baseSpend: 0, spendWithGst: 0, impressions: 0, clicks: 0 };
        const scaledBase = (metaH.baseSpend || 0) * spendScaleFactor;
        const scaledWithGst = Number((scaledBase * 1.18).toFixed(2));
        return {
          hour: hr,
          label: `${displayHr} ${period}`,
          orders: 0,
          gmv: 0,
          codOrders: 0,
          prepOrders: 0,
          codRatio: 0,
          aov: 0,
          percentageOfTotal: 0,
          baseSpend: Number(scaledBase.toFixed(2)),
          spendWithGst: scaledWithGst,
          impressions: Math.round((metaH.impressions || 0) * spendScaleFactor),
          clicks: Math.round((metaH.clicks || 0) * spendScaleFactor),
          hourlyRoasWithGst: 0,
          baseHourlyRoas: 0,
          hourlyCacWithGst: null,
          baseHourlyCac: null
        };
      });

      for (const ord of orderLevelMap.values()) {
        if (ord.createdAt || ord.date) {
          try {
            let istHour = null;
            if (ord.createdAt) {
              const d = new Date(ord.createdAt);
              if (!isNaN(d.getTime())) {
                const utcMs = d.getTime();
                const istDate = new Date(utcMs + 19800000); // UTC + 5:30
                istHour = istDate.getUTCHours();
              }
            }
            if (istHour === null && ord.date) {
              istHour = 12;
            }
            if (istHour !== null && istHour >= 0 && istHour < 24) {
              const hEntry = hourlyCounts[istHour];
              hEntry.orders++;
              hEntry.gmv += (ord.gmv || 0);
              if (ord.isCod) hEntry.codOrders++;
              else hEntry.prepOrders++;
            }
          } catch (_) {}
        }
      }

      const totalHourlyOrders = hourlyCounts.reduce((sum, h) => sum + h.orders, 0);
      const totalHourlySpendWithGst = hourlyCounts.reduce((sum, h) => sum + h.spendWithGst, 0);
      const totalHourlyBaseSpend = hourlyCounts.reduce((sum, h) => sum + h.baseSpend, 0);

      for (const h of hourlyCounts) {
        h.gmv = Number(h.gmv.toFixed(2));
        h.codRatio = h.orders > 0 ? Number(((h.codOrders / h.orders) * 100).toFixed(1)) : 0;
        h.aov = h.orders > 0 ? Number((h.gmv / h.orders).toFixed(2)) : 0;
        h.percentageOfTotal = totalHourlyOrders > 0 ? Number(((h.orders / totalHourlyOrders) * 100).toFixed(1)) : 0;
        h.spendPercentageOfTotal = totalHourlySpendWithGst > 0 ? Number(((h.spendWithGst / totalHourlySpendWithGst) * 100).toFixed(1)) : 0;
        h.hourlyRoasWithGst = h.spendWithGst > 0 && h.gmv > 0 ? Number((h.gmv / h.spendWithGst).toFixed(2)) : 0;
        h.baseHourlyRoas = h.baseSpend > 0 && h.gmv > 0 ? Number((h.gmv / h.baseSpend).toFixed(2)) : 0;
        h.hourlyCacWithGst = h.orders > 0 && h.spendWithGst > 0 ? Number((h.spendWithGst / h.orders).toFixed(2)) : null;
        h.baseHourlyCac = h.orders > 0 && h.baseSpend > 0 ? Number((h.baseSpend / h.orders).toFixed(2)) : null;
      }

      const sortedHourlyByOrders = [...hourlyCounts].sort((a, b) => b.orders - a.orders);
      const peakHour = (sortedHourlyByOrders[0] && sortedHourlyByOrders[0].orders > 0) ? sortedHourlyByOrders[0] : null;
      const secondaryPeakHour = (sortedHourlyByOrders[1] && sortedHourlyByOrders[1].orders > 0) ? sortedHourlyByOrders[1] : null;

      const sortedHourlyBySpend = [...hourlyCounts].sort((a, b) => b.spendWithGst - a.spendWithGst);
      const peakSpendHour = (sortedHourlyBySpend[0] && sortedHourlyBySpend[0].spendWithGst > 0) ? sortedHourlyBySpend[0] : null;

      // 2. Weekly Buying & Advertising Rhythm (Sunday to Saturday)
      const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const weeklyAdRhythm = dayNames.map(day => {
        const dStats = dayOfWeekCounts[day] || { orders: 0, gmv: 0, codOrders: 0, prepOrders: 0 };
        return {
          day,
          orders: dStats.orders,
          gmv: Number(dStats.gmv.toFixed(2)),
          codOrders: dStats.codOrders,
          prepOrders: dStats.prepOrders,
          codRatio: dStats.orders > 0 ? Number(((dStats.codOrders / dStats.orders) * 100).toFixed(1)) : 0,
          baseSpend: 0,
          spendWithGst: 0,
          purchases: 0,
          roasWithGst: 0,
          baseRoas: 0
        };
      });
      const weeklyAdMap = new Map(weeklyAdRhythm.map(w => [w.day, w]));

      for (const dm of dailyMetaMap.values()) {
        try {
          const dObj = new Date(`${dm.date}T00:00:00Z`);
          if (!isNaN(dObj.getTime())) {
            const dayName = dayNames[dObj.getUTCDay()];
            const w = weeklyAdMap.get(dayName);
            if (w) {
              w.baseSpend += dm.baseSpend;
              w.spendWithGst += dm.spend;
              w.purchases += dm.purchases;
            }
          }
        } catch (_) {}
      }

      for (const w of weeklyAdRhythm) {
        w.baseSpend = Number(w.baseSpend.toFixed(2));
        w.spendWithGst = Number(w.spendWithGst.toFixed(2));
        w.roasWithGst = w.spendWithGst > 0 ? Number((w.gmv / w.spendWithGst).toFixed(2)) : 0;
        w.baseRoas = w.baseSpend > 0 ? Number((w.gmv / w.baseSpend).toFixed(2)) : 0;
      }

      const daysWithSpend = weeklyAdRhythm.filter(w => w.spendWithGst > 0 && w.orders > 0);
      const peakEfficiencyDay = daysWithSpend.length > 0 
        ? [...daysWithSpend].sort((a, b) => b.roasWithGst - a.roasWithGst)[0]
        : null;
      const peakVolumeDay = [...weeklyAdRhythm].sort((a, b) => b.orders - a.orders)[0] || null;

      const maxInsightDate = validMetaInsights.reduce((max, ins) => (ins.date && ins.date > max ? ins.date : max), '');
      let activeThresholdDate = '';
      if (maxInsightDate) {
        try {
          const d = new Date(maxInsightDate);
          d.setDate(d.getDate() - 7);
          activeThresholdDate = d.toISOString().slice(0, 10);
        } catch (_) {}
      }

      const projectedRowByKey = new Map(projectedProductLeaderboard.map(row => [financialKey({ id: row.productId, sku: row.sku }), row]));
      const adThresholdsFor = key => {
        if (key === 'UNALLOCATED' || key === 'CONFLICT') {
          return resolveAdThresholds({
            placedGmv: grossPlacedGmv, targetNetRoi,
            projectedSales: projectedRevenueKnown ? portfolioProjectedDeliveredRev : null,
            contributionBeforeAds: portfolioProjectedCm2 == null || portfolioProjectedMarketing.total == null
              ? null : portfolioProjectedCm2 - portfolioProjectedMarketing.total
          });
        }
        const row = projectedRowByKey.get(key);
        return resolveAdThresholds({
          placedGmv: row?.placedGmv, targetNetRoi, projectedSales: row?.projectedDeliveredRevenue,
          contributionBeforeAds: row?.projectedCm2 == null || row.marketingCosts == null ? null : row.projectedCm2 - row.marketingCosts
        });
      };
      const observedOrderValue = pf => pf?.shopifyOrders > 0 && pf.placedGmv > 0 ? pf.placedGmv / pf.shopifyOrders
        : placedOrders > 0 && grossPlacedGmv > 0 ? grossPlacedGmv / placedOrders : null;
      const estimateAdSales = (purchases, orderValue) => !purchases ? 0
        : orderValue == null ? null : Number((purchases * orderValue).toFixed(2));
      const adRoas = (sales, spend) => spend > 0 && sales != null ? Number((sales / spend).toFixed(2)) : null;

      // 3. Campaign Table & Variant Clustering Engine
      const enrichedCampaigns = Array.from(campaignGroupMap.values()).map(cg => {
        const baseSpend = Number(cg.baseSpend.toFixed(2));
        const spendWithGst = Number((baseSpend * 1.18).toFixed(2));
        const impressions = Number(cg.impressions || 0);
        const clicks = Number(cg.clicks || 0);
        const purchases = Number(cg.purchases || 0);
        const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
        const cpcWithGst = clicks > 0 ? Number((spendWithGst / clicks).toFixed(2)) : 0;
        const baseCpc = clicks > 0 ? Number((baseSpend / clicks).toFixed(2)) : 0;
        const cacWithGst = purchases > 0 ? Number((spendWithGst / purchases).toFixed(2)) : null;
        const baseCac = purchases > 0 ? Number((baseSpend / purchases).toFixed(2)) : null;

        const fullAdName = cg.adsetName || cg.campaignName || 'Campaign';
        const conceptFamily = normalizeCreativeConcept(fullAdName);
        const variantTag = extractVariantTag(fullAdName);

        // Resolve delivery status (ACTIVE, PAUSED, DELETED)
        let deliveryStatus = 'ACTIVE';
        if (cg.rawStatus) {
          const rs = String(cg.rawStatus).toUpperCase();
          if (rs.includes('DELETE') || rs.includes('ARCHIVE') || rs.includes('DISAPPROVED')) deliveryStatus = 'DELETED';
          else if (rs.includes('PAUSE') || rs.includes('IN_PROCESS') || rs.includes('PENDING')) deliveryStatus = 'PAUSED';
          else deliveryStatus = 'ACTIVE';
        } else if (/\b(DELETED|ARCHIVED)\b/i.test(fullAdName) || /\b(DELETED|ARCHIVED)\b/i.test(cg.adName || '')) {
          deliveryStatus = 'DELETED';
        } else if (activeThresholdDate && cg.lastActiveDate && cg.lastActiveDate < activeThresholdDate) {
          deliveryStatus = 'PAUSED';
        }
        cg.deliveryStatus = deliveryStatus;
        cg.adStatus = deliveryStatus;

        const sSku = cg.attributionStatus === 'MATCHED' ? cg.driverSku : null;
        const prodFinancial = sSku ? productFinancialMap.get(sSku) : null;
        const prodObj = prodFinancial?.product ?? null;
        const thresholds = adThresholdsFor(sSku ?? 'UNALLOCATED');
        const driverDeliveryRate = projectedRowByKey.get(sSku)?.canonicalDeliveryRate ?? null;

        // Meta purchases carry no order value here, so sales are estimated from the observed average order.
        const avgOrderPrice = observedOrderValue(prodFinancial);
        const estimatedCampaignGmv = estimateAdSales(purchases, avgOrderPrice);
        const roasWithGst = adRoas(estimatedCampaignGmv, spendWithGst);
        const baseRoas = adRoas(estimatedCampaignGmv, baseSpend);

        // Real-World Performance Classification
        let status = 'TESTING';
        let statusReason = 'Early spend; gathering statistical volume.';
        if (spendWithGst < 2500 && purchases < 3) {
          status = 'TESTING';
          statusReason = `Capital deployed ₹${spendWithGst.toLocaleString('en-IN')} is below maturity threshold (₹2,500).`;
        } else if (purchases > 0 && thresholds.thresholdStatus !== 'READY' && thresholds.thresholdStatus !== 'NOT_PROFITABLE') {
          status = 'NEEDS_DATA';
          statusReason = 'Break-even needs orders and complete product costs for this period.';
        } else if (thresholds.targetRoas != null && roasWithGst >= thresholds.targetRoas && (driverDeliveryRate === null || driverDeliveryRate >= 65)) {
          status = 'SCALE';
          statusReason = `High ad efficiency (${roasWithGst}× ROAS, ₹${cacWithGst || 0} CAC). Prime candidate for +15-20% budget scale.`;
        } else if (thresholds.breakEvenRoas != null && roasWithGst >= thresholds.breakEvenRoas && driverDeliveryRate !== null && driverDeliveryRate < 65) {
          status = 'LOGISTICS_RISK';
          statusReason = `Strong conversion (${roasWithGst}× ROAS), but SKU delivery rate is low (${driverDeliveryRate}%). Restrict COD or verify pincodes.`;
        } else if (spendWithGst >= 3500 && (ctr < 1.0 || (cacWithGst && avgOrderPrice && cacWithGst > avgOrderPrice * 0.45))) {
          status = 'FATIGUE';
          statusReason = `Creative engagement is declining (CTR ${ctr}%, CPC ₹${cpcWithGst}). Refresh video hook or creative angles.`;
        } else if (purchases === 0 || thresholds.breakEvenRoas == null || roasWithGst < thresholds.breakEvenRoas) {
          status = 'KILL';
          statusReason = `Below break-even (Spend ₹${spendWithGst.toLocaleString('en-IN')}, ${purchases} purchases, ${roasWithGst ?? 0}× estimated ROAS). Pause to stop bleeding.`;
        } else {
          status = 'STEADY';
          statusReason = `Above break-even (${roasWithGst}× estimated ROAS) but below target.`;
        }

        return {
          ...cg,
          baseSpend,
          spendWithGst,
          impressions,
          clicks,
          purchases,
          ctr,
          cpcWithGst,
          baseCpc,
          cpc: cpcWithGst,
          cacWithGst,
          baseCac,
          cac: cacWithGst,
          conceptFamily,
          variantTag,
          estimatedCampaignGmv,
          roasWithGst,
          baseRoas,
          roas: roasWithGst,
          driverDeliveryRate,
          driverProductName: prodObj?.name || cg.driverProduct,
          driverProductImage: prodObj?.featured_image_url || prodObj?.image_url || null,
          status,
          statusReason,
          adStatus: deliveryStatus,
          effectiveStatus: deliveryStatus,
          deliveryStatus
        };
      }).sort((a, b) => b.spendWithGst - a.spendWithGst);

      // 4. Product-Wise Active Advertised Cards
      const productCardsMap = new Map();

      // Collect all actively advertised products for the selected timeframe
      for (const cg of campaignGroupMap.values()) {
        const sSku = cg.attributionStatus === 'MATCHED' ? cg.driverSku : 'UNALLOCATED';

        if (!productCardsMap.has(sSku)) {
          const prodObj = productFinancialMap.get(sSku)?.product ?? null;

          productCardsMap.set(sSku, {
            conceptKey: sSku,
            conceptName: prodObj?.name || (sSku === 'UNALLOCATED' ? 'Catalogue / General Ads' : `Product ${sSku}`),
            driverSku: prodObj ? prodObj.sku || prodObj.id : sSku,
            driverProductName: prodObj?.name || (sSku === 'UNALLOCATED' ? 'Catalogue / General Ads' : `Product ${sSku}`),
            driverProductImage: prodObj?.featured_image_url || prodObj?.image_url || null,
            driverDeliveryRate: matureDeliveryMap.get(sSku)?.canonicalDeliveryRate
              ?? projectedRowByKey.get(sSku)?.canonicalDeliveryRate ?? null,
            ...adThresholdsFor(sSku),
            targetRoiPct: Math.round(targetNetRoi * 100),
            baseSpend: 0,
            spendWithGst: 0,
            impressions: 0,
            clicks: 0,
            purchases: 0,
            estimatedGmv: 0,
            rawAds: []
          });
        }

        const pCard = productCardsMap.get(sSku);
        pCard.baseSpend += cg.baseSpend;
        pCard.spendWithGst += Number((cg.baseSpend * 1.18).toFixed(2));
        pCard.impressions += cg.impressions;
        pCard.clicks += cg.clicks;
        pCard.purchases += cg.purchases;
        pCard.videoViews = (pCard.videoViews || 0) + (cg.videoViews || 0);
        pCard.rawAds.push(cg);
      }

      const activeProductCards = Array.from(productCardsMap.values()).map(pCard => {
        const sSku = pCard.conceptKey;
        const pf = productFinancialMap.get(sSku) ?? null;

        // Clean currency numbers
        pCard.baseSpend = Number(pCard.baseSpend.toFixed(2));
        pCard.spendWithGst = Number(pCard.spendWithGst.toFixed(2));

        const aov = observedOrderValue(pf);
        pCard.aov = aov;
        pCard.metaPurchases = pCard.purchases;

        // Sales GMV
        if (pf && pf.placedGmv > 0) {
          pCard.estimatedGmv = Number(pf.placedGmv.toFixed(2));
          if (pf.shopifyOrders > 0) {
            pCard.purchases = pf.shopifyOrders;
          }
        } else {
          pCard.estimatedGmv = estimateAdSales(pCard.purchases, aov);
        }

        pCard.ctr = pCard.impressions > 0 ? Number(((pCard.clicks / pCard.impressions) * 100).toFixed(2)) : 0;
        pCard.cpcWithGst = pCard.clicks > 0 ? Number((pCard.spendWithGst / pCard.clicks).toFixed(2)) : 0;
        pCard.baseCpc = pCard.clicks > 0 ? Number((pCard.baseSpend / pCard.clicks).toFixed(2)) : 0;
        pCard.cacWithGst = pCard.purchases > 0 ? Number((pCard.spendWithGst / pCard.purchases).toFixed(2)) : null;
        pCard.baseCac = pCard.purchases > 0 ? Number((pCard.baseSpend / pCard.purchases).toFixed(2)) : null;
        pCard.roasWithGst = adRoas(pCard.estimatedGmv, pCard.spendWithGst);
        pCard.baseRoas = adRoas(pCard.estimatedGmv, pCard.baseSpend);
        pCard.thumbstopRate = pCard.impressions > 0 && pCard.videoViews > 0 ? Number(((pCard.videoViews / pCard.impressions) * 100).toFixed(1)) : null;

        // Build individual ads for this product: Keep each distinct ad instance separate by its unique adId / instance key
        // Even if the same ad name was launched in different campaigns/adsets, keep them individual so user can group them!
        const individualAdMap = new Map();
        const hasTrueAds = pCard.rawAds.some(r => r.isTrueAd);
        for (const raw of pCard.rawAds) {
          if (hasTrueAds && !raw.isTrueAd) continue; // Strictly eliminate fake adset names from ad view
          const cleanAdName = raw.adName ? String(raw.adName).trim() : 'Ad';
          const adKey = raw.adId && !String(raw.adId).startsWith('meta_')
            ? String(raw.adId)
            : `${raw.campaignName}__${raw.adsetName}__${cleanAdName}`;

          if (!individualAdMap.has(adKey)) {
            individualAdMap.set(adKey, {
              id: raw.adId || `${sSku}_${adKey}`,
              adKey,
              adId: raw.adId || null,
              adName: cleanAdName,
              campaignName: raw.campaignName,
              adsetName: raw.adsetName,
              adStatus: raw.adStatus || raw.deliveryStatus || 'ACTIVE',
              effectiveStatus: raw.effectiveStatus || raw.deliveryStatus || 'ACTIVE',
              deliveryStatus: raw.deliveryStatus || 'ACTIVE',
              lastActiveDate: raw.lastActiveDate || '',
              baseSpend: 0,
              spendWithGst: 0,
              impressions: 0,
              clicks: 0,
              purchases: 0,
              videoViews: 0,
              estimatedGmv: 0
            });
          }
          const ea = individualAdMap.get(adKey);
          if (raw.adStatus) ea.adStatus = raw.adStatus;
          if (raw.effectiveStatus) ea.effectiveStatus = raw.effectiveStatus;
          if (raw.deliveryStatus) ea.deliveryStatus = raw.deliveryStatus;
          if (raw.lastActiveDate && (!ea.lastActiveDate || raw.lastActiveDate > ea.lastActiveDate)) {
            ea.lastActiveDate = raw.lastActiveDate;
          }
          ea.baseSpend += raw.baseSpend;
          ea.spendWithGst += Number((raw.baseSpend * 1.18).toFixed(2));
          ea.impressions += raw.impressions;
          ea.clicks += raw.clicks;
          ea.purchases += raw.purchases;
          ea.videoViews += (raw.videoViews || 0);
        }

        const combinedAds = Array.from(individualAdMap.values()).map(ea => {
          ea.baseSpend = Number(ea.baseSpend.toFixed(2));
          ea.spendWithGst = Number(ea.spendWithGst.toFixed(2));
          ea.estimatedGmv = estimateAdSales(ea.purchases, aov);
          ea.roasWithGst = adRoas(ea.estimatedGmv, ea.spendWithGst);
          ea.baseRoas = adRoas(ea.estimatedGmv, ea.baseSpend);
          ea.ctr = ea.impressions > 0 ? Number(((ea.clicks / ea.impressions) * 100).toFixed(2)) : 0;
          ea.cacWithGst = ea.purchases > 0 ? Number((ea.spendWithGst / ea.purchases).toFixed(2)) : null;
          ea.thumbstopRate = ea.impressions > 0 && ea.videoViews > 0 ? Number(((ea.videoViews / ea.impressions) * 100).toFixed(1)) : null;

          const performanceTier = resolveAdTier({ roas: ea.roasWithGst, spend: ea.spendWithGst, purchases: ea.purchases }, pCard);
          const [tierLabel, tierColor] = {
            BEST: ['Best Performing', 'emerald'], PROFITABLE: ['Profitable', 'blue'],
            LOSS_MAKING: ['Loss Making', 'rose'], UNRATED: ['Not Rated Yet', 'zinc']
          }[performanceTier];

          return {
            ...ea,
            adStatus: ea.adStatus || ea.deliveryStatus || 'ACTIVE',
            effectiveStatus: ea.effectiveStatus || ea.deliveryStatus || 'ACTIVE',
            deliveryStatus: ea.deliveryStatus || 'ACTIVE',
            performanceTier,
            tierLabel,
            tierColor,
            breakEvenRoas: pCard.breakEvenRoas,
            targetRoas: pCard.targetRoas,
            thresholdStatus: pCard.thresholdStatus
          };
        }).sort((a, b) => {
          const score = tier => ({ BEST: 3, PROFITABLE: 2, UNRATED: 1 })[tier] ?? 0;
          if (score(b.performanceTier) !== score(a.performanceTier)) {
            return score(b.performanceTier) - score(a.performanceTier);
          }
          return (b.spendWithGst || 0) - (a.spendWithGst || 0);
        });

        pCard.ads = combinedAds;
        pCard.customGroups = skuAdGroupsMap.get(sSku) || [];
        pCard.variantCount = combinedAds.length;
        pCard.variants = combinedAds;
        pCard.bestAdsCount = combinedAds.filter(a => a.performanceTier === 'BEST').length;
        pCard.lossMakingAdsCount = combinedAds.filter(a => a.performanceTier === 'LOSS_MAKING').length;
        pCard.profitableAdsCount = combinedAds.filter(a => a.performanceTier === 'PROFITABLE').length;
        pCard.totalAdsCount = combinedAds.length;

        // Product-level status verdict
        if (pCard.spendWithGst < 2500 && pCard.purchases < 3) {
          pCard.status = 'TESTING';
        } else if (pCard.thresholdStatus === 'NOT_PROFITABLE') {
          pCard.status = 'KILL';
        } else if (pCard.thresholdStatus !== 'READY' || pCard.roasWithGst == null) {
          pCard.status = 'NEEDS_DATA';
        } else if (pCard.roasWithGst >= pCard.breakEvenRoas && pCard.driverDeliveryRate !== null && pCard.driverDeliveryRate < 65) {
          pCard.status = 'LOGISTICS_RISK';
        } else if (pCard.targetRoas != null && pCard.roasWithGst >= pCard.targetRoas) {
          pCard.status = 'SCALE';
        } else if (pCard.spendWithGst >= 4000 && pCard.roasWithGst < pCard.breakEvenRoas) {
          pCard.status = 'KILL';
        } else if (pCard.ctr < 1.1) {
          pCard.status = 'FATIGUE';
        } else {
          pCard.status = 'STEADY';
        }

        return pCard;
      }).filter(p => p.spendWithGst > 0 || p.purchases > 0 || p.impressions > 0).sort((a, b) => b.spendWithGst - a.spendWithGst);

      const conceptClusters = activeProductCards;

      const purchaseSource = dataAvailability.commerce ? 'shopify' : dataAvailability.advertising ? 'meta' : null;
      const effectivePurchases = purchaseSource === 'shopify' ? placedOrders : purchaseSource === 'meta' ? totalPurchases : null;
      const hasVerifiedDelivery = dataAvailability.commerce && dataAvailability.logistics && unverifiedCommerceOutcomes.lines === 0;
      const effectiveDelivered = hasVerifiedDelivery ? deliveredOrdersCount : null;
      const effectiveReturned = hasVerifiedDelivery ? rtoOrdersCount : null;
      const hasAdData = dataAvailability.advertising;
      const effectiveThumbstops = hasAdData ? totalVideoViews : null;
      const effectiveClicks = hasAdData ? totalClicks : null;
      const costPerPurchase = spend => hasAdData && effectivePurchases > 0
        ? Number((spend / effectivePurchases).toFixed(2)) : null;

      const funnelJourney = {
        purchaseSource,
        stages: {
          impressions: hasAdData ? totalImpressions : null,
          thumbstops: effectiveThumbstops,
          clicks: effectiveClicks,
          landingPageViews: null,
          addToCarts: null,
          checkoutsInitiated: null,
          purchases: effectivePurchases,
          deliveredOrders: effectiveDelivered,
          returnedOrders: effectiveReturned
        },
        costs: {
          baseCpm: totalImpressions > 0 ? Number(((portfolioMetaBaseSpend / totalImpressions) * 1000).toFixed(2)) : 0,
          baseCostPerHook: effectiveThumbstops > 0 ? Number((portfolioMetaBaseSpend / effectiveThumbstops).toFixed(2)) : 0,
          baseCpc: effectiveClicks > 0 ? Number((portfolioMetaBaseSpend / effectiveClicks).toFixed(2)) : 0,
          baseCostPerLpv: null,
          baseCostPerAtc: null,
          baseCostPerCheckout: null,
          baseCpp: costPerPurchase(portfolioMetaBaseSpend),
          baseCostPerDelivered: effectiveDelivered > 0 ? Number((portfolioMetaBaseSpend / effectiveDelivered).toFixed(2)) : null,

          cpm: totalImpressions > 0 ? Number(((portfolioMetaTotalSpend / totalImpressions) * 1000).toFixed(2)) : 0,
          costPerHook: effectiveThumbstops > 0 ? Number((portfolioMetaTotalSpend / effectiveThumbstops).toFixed(2)) : 0,
          cpc: effectiveClicks > 0 ? Number((portfolioMetaTotalSpend / effectiveClicks).toFixed(2)) : 0,
          costPerLpv: null,
          costPerAtc: null,
          costPerCheckout: null,
          cpp: costPerPurchase(portfolioMetaTotalSpend),
          costPerDelivered: effectiveDelivered > 0 ? Number((portfolioMetaTotalSpend / effectiveDelivered).toFixed(2)) : null
        },
        rates: {
          thumbstopRate: totalImpressions > 0 ? Number(((effectiveThumbstops / totalImpressions) * 100).toFixed(1)) : 0,
          outboundCtr: totalImpressions > 0 ? Number(((effectiveClicks / totalImpressions) * 100).toFixed(2)) : 0,
          siteLoadRetentionRate: null,
          lpvToAtcRate: null,
          atcToCheckoutRate: null,
          checkoutToPurchaseRate: null,
          deliverySuccessRate: effectiveDelivered != null && placedOrders > 0 ? Number(((effectiveDelivered / placedOrders) * 100).toFixed(1)) : null
        },
        leakages: {
          scrollPastDropPct: null,
          siteBounceDropPct: null,
          windowShoppingDropPct: null,
          preCheckoutDropPct: null,
          checkoutAbandonmentDropPct: null,
          rtoLossDropPct: effectiveReturned != null && placedOrders > 0 ? Number((100 * effectiveReturned / placedOrders).toFixed(1)) : null
        },
        reverseMultipliers: {
          impressionsPerPurchase: hasAdData && effectivePurchases > 0 ? Number((totalImpressions / effectivePurchases).toFixed(1)) : null,
          thumbstopsPerPurchase: hasAdData && effectivePurchases > 0 ? Number((effectiveThumbstops / effectivePurchases).toFixed(1)) : null,
          clicksPerPurchase: hasAdData && effectivePurchases > 0 ? Number((effectiveClicks / effectivePurchases).toFixed(1)) : null,
          lpvPerPurchase: null,
          atcPerPurchase: null,
          checkoutsPerPurchase: null,
          purchasesPerDelivered: effectiveDelivered > 0 ? Number((placedOrders / effectiveDelivered).toFixed(2)) : null
        }
      };

      // Return fully enriched marketing object
      return {
        kpis: {
          rawSpend: portfolioMetaBaseSpend,
          baseSpend: portfolioMetaBaseSpend,
          gstAmount: Number((portfolioMetaBaseSpend * 0.18).toFixed(2)),
          totalSpend: Number((portfolioMetaBaseSpend * 1.18).toFixed(2)),
          totalSpendWithGst: Number((portfolioMetaBaseSpend * 1.18).toFixed(2)),
          attributedSpend: Number(attributedMetaBaseSpend.toFixed(2)),
          unallocatedSpend: Number(unallocatedMetaBaseSpend.toFixed(2)),
          conflictSpend: Number(conflictMetaBaseSpend.toFixed(2)),
          attributionCoveragePct: rawMetaBaseSpend > 0 ? Number(((attributedMetaBaseSpend / rawMetaBaseSpend) * 100).toFixed(1)) : 0,
          shopifyOrders: placedOrders,
          placedGmv: Number(grossPlacedGmv.toFixed(2)),
          deliveredRevenue: portfolioDeliveredRevenue,
          deliveredRoas: (portfolioMetaTotalSpend > 0 && portfolioDeliveredRevenue > 0)
            ? Number((portfolioDeliveredRevenue / portfolioMetaTotalSpend).toFixed(2))
            : null,
          baseDeliveredRoas: (portfolioMetaBaseSpend > 0 && portfolioDeliveredRevenue > 0)
            ? Number((portfolioDeliveredRevenue / portfolioMetaBaseSpend).toFixed(2))
            : null,
          placedRoas: (portfolioMetaTotalSpend > 0 && grossPlacedGmv > 0)
            ? Number((grossPlacedGmv / portfolioMetaTotalSpend).toFixed(2))
            : null,
          basePlacedRoas: (portfolioMetaBaseSpend > 0 && grossPlacedGmv > 0)
            ? Number((grossPlacedGmv / portfolioMetaBaseSpend).toFixed(2))
            : null,
          calculatedCpp: (placedOrders > 0 && portfolioMetaTotalSpend > 0)
            ? Number((portfolioMetaTotalSpend / placedOrders).toFixed(2))
            : null,
          baseCpp: (placedOrders > 0 && portfolioMetaBaseSpend > 0)
            ? Number((portfolioMetaBaseSpend / placedOrders).toFixed(2))
            : null,
          cpc: totalClicks > 0 ? Number((portfolioMetaTotalSpend / totalClicks).toFixed(2)) : 0,
          baseCpc: totalClicks > 0 ? Number((portfolioMetaBaseSpend / totalClicks).toFixed(2)) : 0,
          impressions: totalImpressions,
          clicks: totalClicks,
          purchases: totalPurchases,
          ctr: totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(2)) : 0,
          conversionRate: totalClicks > 0 ? Number(((totalPurchases / totalClicks) * 100).toFixed(2)) : 0,
          cpm: totalImpressions > 0 ? Number(((portfolioMetaTotalSpend / totalImpressions) * 1000).toFixed(2)) : 0,
          baseCpm: totalImpressions > 0 ? Number(((portfolioMetaBaseSpend / totalImpressions) * 1000).toFixed(2)) : 0
        },
        funnelJourney,
        dailyMetaSeries: Array.from(dailyMetaMap.values()).map(dm => ({
          ...dm,
          baseSpend: Number(dm.baseSpend.toFixed(2)),
          spend: Number(dm.spend.toFixed(2))
        })).sort((a, b) => a.date.localeCompare(b.date)),
        campaignTable: enrichedCampaigns,
        conceptClusters,
        starPerformers: (() => {
          // Gather all individual ads across products
          const allAds = [];
          for (const p of activeProductCards) {
            if (Array.isArray(p.ads)) {
              for (const ad of p.ads) {
                allAds.push({
                  ...ad,
                  driverSku: p.driverSku,
                  driverProductName: p.driverProductName,
                  driverProductImage: p.driverProductImage
                });
              }
            }
          }

          // 1. Top Performing Ad (highest purchases/volume with ROAS >= 2.0, or highest spend)
          const validAds = allAds.filter(a => (a.spendWithGst || a.baseSpend) >= 400);
          const sortedAds = [...validAds].sort((a, b) => {
            if ((b.purchases || 0) !== (a.purchases || 0)) {
              return (b.purchases || 0) - (a.purchases || 0);
            }
            return (b.roasWithGst || 0) - (a.roasWithGst || 0);
          });
          const topAd = sortedAds[0] || allAds[0] || null;

          // 2. Top Performing Campaign
          const validCampaigns = (enrichedCampaigns || []).filter(c => (c.spendWithGst || c.spend || 0) >= 1000);
          const sortedCampaigns = [...validCampaigns].sort((a, b) => {
            if ((b.purchases || 0) !== (a.purchases || 0)) {
              return (b.purchases || 0) - (a.purchases || 0);
            }
            return (b.roasWithGst || b.roas || 0) - (a.roasWithGst || a.roas || 0);
          });
          const topCampaign = sortedCampaigns[0] || (enrichedCampaigns || [])[0] || null;

          // 3. Creative Format Comparison (Short-Form Video vs Static Image vs Carousel)
          const formatAccumulator = {
            video: { formatKey: 'video', label: 'Short-Form Video (9:16)', baseSpend: 0, spendWithGst: 0, purchases: 0, estimatedGmv: 0, impressions: 0, clicks: 0, videoViews: 0 },
            static: { formatKey: 'static', label: 'Static Feed Image', baseSpend: 0, spendWithGst: 0, purchases: 0, estimatedGmv: 0, impressions: 0, clicks: 0, videoViews: 0 },
            carousel: { formatKey: 'carousel', label: 'Carousel / Multi-Card', baseSpend: 0, spendWithGst: 0, purchases: 0, estimatedGmv: 0, impressions: 0, clicks: 0, videoViews: 0 }
          };

          for (const ad of allAds) {
            const name = String(ad.adName || ad.name || '').toUpperCase();
            let key = 'static';
            if (/\b(CAROUSEL|MULTI|CAROUSELS|ALBUM)\b/i.test(name)) {
              key = 'carousel';
            } else if (/\b(VID|VIDEO|VIDS|REEL|REELS|UGC|HOOK)\b/i.test(name) || /\bV\d+\b/i.test(name) || name.includes('MRUNAL') || (ad.videoViews > 0)) {
              key = 'video';
            }

            const target = formatAccumulator[key];
            target.baseSpend += (ad.baseSpend || (ad.spendWithGst ? (ad.spendWithGst / 1.18) : 0));
            target.spendWithGst += (ad.spendWithGst || 0);
            target.purchases += (ad.purchases || 0);
            target.estimatedGmv += (ad.estimatedGmv || 0);
            target.impressions += (ad.impressions || 0);
            target.clicks += (ad.clicks || 0);
            target.videoViews += (ad.videoViews || 0);
          }

          const totalFormatSpend = Object.values(formatAccumulator).reduce((sum, f) => sum + f.spendWithGst, 0);
          const totalFormatPurchases = Object.values(formatAccumulator).reduce((sum, f) => sum + f.purchases, 0);

          const formats = Object.values(formatAccumulator).map(f => {
            const spendWithGst = Number(f.spendWithGst.toFixed(2));
            const baseSpend = Number(f.baseSpend.toFixed(2));
            const estimatedGmv = Number(f.estimatedGmv.toFixed(2));
            const roasWithGst = spendWithGst > 0 && estimatedGmv > 0 ? Number((estimatedGmv / spendWithGst).toFixed(2)) : 0;
            const baseRoas = baseSpend > 0 && estimatedGmv > 0 ? Number((estimatedGmv / baseSpend).toFixed(2)) : 0;
            const spendSharePct = totalFormatSpend > 0 ? Number(((spendWithGst / totalFormatSpend) * 100).toFixed(1)) : 0;
            const purchasesSharePct = totalFormatPurchases > 0 ? Number(((f.purchases / totalFormatPurchases) * 100).toFixed(1)) : 0;
            const cpp = f.purchases > 0 ? Number((spendWithGst / f.purchases).toFixed(2)) : null;
            const baseCpp = f.purchases > 0 ? Number((baseSpend / f.purchases).toFixed(2)) : null;
            const cpc = f.clicks > 0 ? Number((spendWithGst / f.clicks).toFixed(2)) : 0;
            const baseCpc = f.clicks > 0 ? Number((baseSpend / f.clicks).toFixed(2)) : 0;
            const ctr = f.impressions > 0 ? Number(((f.clicks / f.impressions) * 100).toFixed(2)) : 0;
            const thumbstopRate = f.impressions > 0 && f.videoViews > 0 ? Number(((f.videoViews / f.impressions) * 100).toFixed(1)) : null;

            return {
              ...f,
              spendWithGst,
              baseSpend,
              estimatedGmv,
              roasWithGst,
              baseRoas,
              spendSharePct,
              purchasesSharePct,
              cpp,
              baseCpp,
              cpc,
              baseCpc,
              ctr,
              thumbstopRate
            };
          }).filter(f => f.baseSpend > 0 || f.purchases > 0).sort((a, b) => b.spendWithGst - a.spendWithGst);

          const vF = formatAccumulator.video;
          const sF = formatAccumulator.static;
          const vRoas = vF.spendWithGst > 0 ? Number((vF.estimatedGmv / vF.spendWithGst).toFixed(2)) : 0;
          const sRoas = sF.spendWithGst > 0 ? Number((sF.estimatedGmv / sF.spendWithGst).toFixed(2)) : 0;

          const topFormat = {
            winningFormat: vRoas >= sRoas ? 'Short-Form Video (9:16)' : 'Static Feed Image',
            videoRoas: vRoas,
            videoSpend: Math.round(vF.spendWithGst),
            videoPurchases: vF.purchases,
            staticRoas: sRoas,
            staticSpend: Math.round(sF.spendWithGst),
            staticPurchases: sF.purchases
          };

          return {
            topAd,
            topCampaign,
            topFormat,
            formats
          };
        })(),
        hourlyBuyingRhythm: {
          hourlyDistribution: hourlyCounts,
          peakHour,
          secondaryPeakHour,
          peakSpendHour,
          totalOrders: totalHourlyOrders,
          totalSpendWithGst: Number(hourlyCounts.reduce((s, h) => s + h.spendWithGst, 0).toFixed(2)),
          totalBaseSpend: Number(hourlyCounts.reduce((s, h) => s + h.baseSpend, 0).toFixed(2))
        },
        weeklyAdvertisingRhythm: {
          weeklyDistribution: weeklyAdRhythm,
          peakEfficiencyDay,
          peakVolumeDay
        }
      };
    })(),
    pnl: {
      fulfillment: connectedFulfillment,
      // 1. Dual P&L View: Projected P&L (Forward-looking with explicit probability assumptions)
      projected: {
        availability: { revenue: projectedRevenueKnown, cogs: projectedCogsKnown, packaging: projectedPackagingKnown, freight: projectedFreightKnown, fees: projectedFeesKnown },
        portfolio: {
          grossPlacedGmv: Number(grossPlacedGmv.toFixed(2)),
          expectedCodDeliveredRev: projectedRevenueKnown ? Number(portfolioExpCodDelRev.toFixed(2)) : null,
          expectedPrepaidDeliveredRev: Number(portfolioExpPrepDelRev.toFixed(2)),
          projectedDeliveredRevenue: projectedRevenueKnown ? Number(portfolioProjectedDeliveredRev.toFixed(2)) : null,
          projectedBaseNetRevenue: round2(portfolioProjectedNetRev),
          projectedOutputGst: round2(projectedOutputGst),
          projectedCogs: projectedCogsKnown ? Number(portfolioProjectedCogs.toFixed(2)) : null,
          projectedPackagingCost: projectedPackagingKnown ? Number(portfolioProjectedPackaging.toFixed(2)) : null,
          projectedPackaging: projectedPackagingKnown ? Number(portfolioProjectedPackaging.toFixed(2)) : null,
          projectedShippingFreight: projectedFreightKnown ? Number(portfolioProjectedShipping.toFixed(2)) : null,
          projectedShippingNetOfGst: projectedFreightKnown ? Number(portfolioProjectedShippingNet.toFixed(2)) : null,
          projectedPgFees: projectedPgFeesKnown ? Number(portfolioProjectedPgFees.toFixed(2)) : null,
          projectedCheckoutFees: projectedCheckoutFeesKnown ? Number(portfolioProjectedCheckoutFees.toFixed(2)) : null,
          projectedLogisticsAndFees: round2(projectedLogisticsAndFeesTotal),
          projectedCm1: round2(portfolioProjectedCm1),
          projectedCm2: round2(portfolioProjectedCm2),
          metaSpend: portfolioMetaTotalSpend,
          metaBaseSpend: portfolioMetaBaseSpend,
          metaGst: portfolioMetaGst,
          totalSpendWithGst: portfolioMetaTotalSpend,
          marketingCosts: portfolioProjectedMarketing.total,
          marketingCostsBreakdown: portfolioProjectedMarketing.items,
          unsupportedMarketingRules: marketingRules.unsupported,
          projectedCm3: round2(portfolioProjectedCm3),
          operatingOverheads: portfolioOperatingOverheads,
          overheadsByCategory: portfolioOverheadsByCategory,
          overheadsBreakdown: portfolioOverheadsBreakdown,
          projectedEbitda: round2(portfolioProjectedEbitda),
          projectedMargin: portfolioProjectedEbitda != null && portfolioProjectedDeliveredRev > 0 ? Number(((portfolioProjectedEbitda / portfolioProjectedDeliveredRev) * 100).toFixed(1)) : null,
          projectedRoi: portfolioProjectedExpenses > 0 ? Number(((portfolioProjectedEbitda / portfolioProjectedExpenses) * 100).toFixed(1)) : null,
          portfolioProjectedDeliveryRate: canonicalPortfolioRateInfo.blendedDeliveryRate,
          portfolioRealizationRate: !projectedRevenueKnown ? null : grossPlacedGmv > 0 && portfolioProjectedDeliveredRev > 0
            ? Number(((portfolioProjectedDeliveredRev / grossPlacedGmv) * 100).toFixed(1))
            : canonicalPortfolioRateInfo.blendedDeliveryRate,
          blendedDeliveryRate: canonicalPortfolioRateInfo.blendedDeliveryRate,
          placedRoas: roasMetrics.placedRoas,
          projectedRoas: roasMetrics.projectedRoas,
          actualRoas: roasMetrics.actualRoas,
          outcomeMaturity: placedOrders > 0 ? Number((((distinctDeliveredOrderIds.size + distinctRtoOrderIds.size) / placedOrders) * 100).toFixed(1)) : 100,
          expectedFreightMetadata: {
            source: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK' ? 'Shiprocket Passbook' : 'Shiprocket Shipment Ledger',
            shippingCostSource: {
              tier: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK' ? 'PASSBOOK' : 'LEDGER_FALLBACK',
              reason: universalShippingCost.diagnostics?.healthGate?.reason || 'No posted Shiprocket transactions were available. Using the shipment ledger.',
              fallbackUsed: universalShippingCost.fallbackTier !== 'LEVEL_1_PASSBOOK',
              passbookApiAvailable: Boolean(universalShippingCost.diagnostics?.healthGate?.passbookApiAvailable),
              passbookRows: rawShiprocketPassbook?.length || 0,
              ledgerRows: allShiprocketLedgers?.length || 0,
              sampleSize: universalShippingCost.sampleSize || allShiprocketLedgers.length,
              confidence: universalShippingCost.confidence,
              healthGate: universalShippingCost.diagnostics?.healthGate
            },
            hierarchyLevel: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK' ? 'Passbook Net Billing Truth' : 'Tenant Historical All-In Average',
            historicalWindow: 'Last 30 Days',
            sampleSize: universalShippingCost.sampleSize || allShiprocketLedgers.length,
            totalHistoricalCharges: universalShippingCost.totalNetCost || Number(allShiprocketLedgers.reduce((sum, s) => sum + Number(s.total_deductions || 0), 0).toFixed(2)),
            effectiveCostPerShipment: universalShippingCost.historicalAllInRate || (allShiprocketLedgers.length > 0 ? Number((allShiprocketLedgers.reduce((sum, s) => sum + Number(s.total_deductions || 0), 0) / allShiprocketLedgers.length).toFixed(2)) : 0),
            calculationFormula: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK'
              ? 'Net Shipment Charges ÷ Qualified Distinct Shipments'
              : 'Total Valid Shipment Charges ÷ Qualified Shipments',
            tenantBenchmark: universalShippingCost.historicalAllInRate || 0,
            tenantBenchmarkNote: `Matches tenant historical average (₹${(universalShippingCost.historicalAllInRate || 0).toFixed(2)}/shipment).`,
            forwardShippingBenchmark: universalShippingCost.forwardBenchmark || 0,
            preTaxForwardBase: Number(((universalShippingCost.forwardBenchmark || 0) / 1.18).toFixed(2)),
            rtoCostEmbedded: universalShippingCost.embeddedRtoCost || 0.00,
            benchmarkExplanation: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK'
              ? 'Passbook netting reflects actual debits minus credits per distinct AWB.'
              : 'Shiprocket dashboard benchmark measures forward shipping only. LOOMA P&L rate reflects total historical logistics burden including realized return/RTO costs.',
            projectedShipments: Number((placedOrders * 1.0).toFixed(1)),
            projectedOrders: placedOrders,
            gstStatus: 'Included',
            rtoStatus: 'Included where actually billed',
            courierGstRatio: logisticsHierarchyIndex.get('__TENANT_OVERALL__')?.courierGstRatio || 0.1525,
            baseFreight: Number(portfolioProjectedForward.toFixed(2)),
            expectedRtoFreight: Number(portfolioProjectedRto.toFixed(2)),
            expectedCodCharges: Number(portfolioProjectedCod.toFixed(2)),
            expectedWeightDiscrepancy: Number(portfolioProjectedWeightDiscrepancy.toFixed(2)),
            courierGst: Number(portfolioProjectedCourierGst.toFixed(2)),
            totalExpectedFreight: Number(portfolioProjectedShipping.toFixed(2)),
            confidence: universalShippingCost.confidence,
            fallbackLevel: universalShippingCost.fallbackTier,
            diagnostics: universalShippingCost.diagnostics
          },
          hasMaterialConfigRequired: false
        },
        expectedFreightMetadata: {
          source: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK' ? 'Shiprocket Passbook' : 'Shiprocket Shipment Ledger',
          shippingCostSource: {
            tier: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK' ? 'PASSBOOK' : 'LEDGER_FALLBACK',
            reason: universalShippingCost.diagnostics?.healthGate?.reason || 'No posted Shiprocket transactions were available. Using the shipment ledger.',
            fallbackUsed: universalShippingCost.fallbackTier !== 'LEVEL_1_PASSBOOK',
            passbookApiAvailable: Boolean(universalShippingCost.diagnostics?.healthGate?.passbookApiAvailable),
            passbookRows: rawShiprocketPassbook?.length || 0,
            ledgerRows: allShiprocketLedgers?.length || 0,
            sampleSize: universalShippingCost.sampleSize || allShiprocketLedgers.length,
            confidence: universalShippingCost.confidence,
            healthGate: universalShippingCost.diagnostics?.healthGate
          },
          hierarchyLevel: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK' ? 'Passbook Net Billing Truth' : 'Tenant Historical All-In Average',
          historicalWindow: 'Last 30 Days',
          sampleSize: universalShippingCost.sampleSize || allShiprocketLedgers.length,
          totalHistoricalCharges: universalShippingCost.totalNetCost || Number(allShiprocketLedgers.reduce((sum, s) => sum + Number(s.total_deductions || 0), 0).toFixed(2)),
          effectiveCostPerShipment: universalShippingCost.historicalAllInRate || (allShiprocketLedgers.length > 0 ? Number((allShiprocketLedgers.reduce((sum, s) => sum + Number(s.total_deductions || 0), 0) / allShiprocketLedgers.length).toFixed(2)) : 0),
          calculationFormula: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK'
            ? 'Net Shipment Charges ÷ Qualified Distinct Shipments'
            : 'Total Valid Shipment Charges ÷ Qualified Shipments',
          tenantBenchmark: universalShippingCost.historicalAllInRate || 0,
          tenantBenchmarkNote: `Matches tenant historical average (₹${(universalShippingCost.historicalAllInRate || 0).toFixed(2)}/shipment).`,
          forwardShippingBenchmark: universalShippingCost.forwardBenchmark || 0,
          preTaxForwardBase: Number(((universalShippingCost.forwardBenchmark || 0) / 1.18).toFixed(2)),
          rtoCostEmbedded: universalShippingCost.embeddedRtoCost || 0.00,
          benchmarkExplanation: universalShippingCost.fallbackTier === 'LEVEL_1_PASSBOOK'
            ? 'Passbook netting reflects actual debits minus credits per distinct AWB.'
            : 'Shiprocket dashboard benchmark measures forward shipping only. LOOMA P&L rate reflects total historical logistics burden including realized return/RTO costs.',
          projectedShipments: Number((placedOrders * 1.0).toFixed(1)),
          projectedOrders: placedOrders,
          gstStatus: 'Included',
          rtoStatus: 'Included where actually billed',
          courierGstRatio: logisticsHierarchyIndex.get('__TENANT_OVERALL__')?.courierGstRatio || 0.1525,
          baseFreight: Number(portfolioProjectedForward.toFixed(2)),
          expectedRtoFreight: Number(portfolioProjectedRto.toFixed(2)),
          expectedCodCharges: Number(portfolioProjectedCod.toFixed(2)),
          expectedWeightDiscrepancy: Number(portfolioProjectedWeightDiscrepancy.toFixed(2)),
          courierGst: Number(portfolioProjectedCourierGst.toFixed(2)),
          totalExpectedFreight: Number(portfolioProjectedShipping.toFixed(2)),
          confidence: universalShippingCost.confidence,
          fallbackLevel: universalShippingCost.fallbackTier,
          diagnostics: universalShippingCost.diagnostics
        },
        products: projectedProductLeaderboard.sort((a, b) => (b.projectedDeliveredRevenue || 0) - (a.projectedDeliveredRevenue || 0)),
        leaderboard: projectedProductLeaderboard.sort((a, b) => (b.projectedDeliveredRevenue || 0) - (a.projectedDeliveredRevenue || 0)),
        reconciliation: {
          unallocatedMetaSpend: Number(Math.max(0, portfolioMetaTotalSpend - projectedProductLeaderboard.reduce((sum, p) => sum + (p.metaSpend || 0), 0)).toFixed(2)),
          unallocatedShipping: Number(Math.max(0, portfolioProjectedShipping - projectedProductLeaderboard.reduce((sum, p) => sum + (p.shipping || 0), 0)).toFixed(2)),
          unallocatedCogs: projectedCogsKnown ? Number(Math.max(0, portfolioProjectedCogs - projectedProductLeaderboard.reduce((sum, p) => sum + (p.cogs || 0), 0)).toFixed(2)) : null,
          unallocatedRevenue: projectedRevenueKnown ? Number(Math.max(0, portfolioProjectedDeliveredRev - projectedProductLeaderboard.reduce((sum, p) => sum + (p.projectedRevenue || 0), 0)).toFixed(2)) : null,
          operatingOverheads: portfolioOperatingOverheads,
          overheadsByCategory: portfolioOverheadsByCategory,
          overheadsBreakdown: portfolioOverheadsBreakdown,
          otherPortfolioCosts: 0
        },
        assumptions: {
            blendedDeliveryRate: canonicalPortfolioRateInfo.blendedDeliveryRate,
            blendedRateSource: canonicalPortfolioRateInfo.blendedRateSource,
            codDeliveryRate: canonicalPortfolioRateInfo.codDeliveryRate,
            prepaidDeliveryRate: canonicalPortfolioRateInfo.prepaidDeliveryRate,
            ...(providerHistory ? {
              historicalDeliveryWindow: {
                startDate: providerHistory.deliveryStartDate,
                endDate: providerHistory.endDate,
                completedOrders: providerHistory.rates.portfolioStats.blended.eligible
              }
            } : {}),
            portfolioScope: canonicalPortfolioRateInfo.scope,
            portfolioSku: canonicalPortfolioRateInfo.sku,
            activeNdrRecoveryRate: ndrStats?.activeRate ?? ndrAssumption,
            activeNdrRecoveryPct: ndrStats?.activeRatePct ?? (ndrAssumption !== null ? Number((ndrAssumption * 100).toFixed(1)) : null),
            ndrRecoveryMode: ndrStats?.mode || 'AUTO',
            autoNdrRecoveryRate: ndrStats?.autoRate ?? null,
            autoNdrRecoveryPct: ndrStats?.autoRatePct ?? null,
            manualNdrRecoveryRate: ndrStats?.manualRate ?? null,
            manualNdrRecoveryPct: ndrStats?.manualRatePct ?? null,
            ndrResolvedCases: ndrStats?.resolvedCases ?? 0,
            ndrDeliveredCases: ndrStats?.deliveredCases ?? 0,
            ndrFinalRtoCases: ndrStats?.finalRtoCases ?? 0,
            isNdrSufficientSample: ndrStats?.isSufficientSample ?? false,
            cogsCoveragePct: activeCatalogProducts.length > 0 ? Number((((activeCatalogProducts.length - unconfiguredSkuCount) / activeCatalogProducts.length) * 100).toFixed(1)) : 100,
            outcomeMaturity: placedOrders > 0 ? Number((((distinctDeliveredOrderIds.size + distinctRtoOrderIds.size) / placedOrders) * 100).toFixed(1)) : 100,
            asOf: new Date().toISOString()
        }
      },

      // 2. Dual P&L View: Live Actuals (Transaction-date operational event ledger with zero projections)
      liveActuals: {
        portfolio: (() => {
          const laGrossSales = Number(grossPlacedGmv.toFixed(2));
          const laRtoReturns = Number(liveActualsProductLeaderboard.reduce((sum, p) => sum + (p.rtoReturnsReversal || 0), 0).toFixed(2));
          const laDeliveredRev = Number(grossDeliveredRevenue.toFixed(2));
          const laInTransitGmv = Number((portfolioInTransitPipelineGmv || 0).toFixed(2));
          const sumKnown = field => liveActualsProductLeaderboard.some(p => p[field] == null) ? null
            : Number(liveActualsProductLeaderboard.reduce((sum, p) => sum + p[field], 0).toFixed(2));
          const laRefunds = sumKnown('refundReversal');
          // Sales occurs when order is received (Shopify Sales). Net Sales = Sales − RTO returns − customer refunds:
          const laNetSales = Number((laGrossSales - laRtoReturns - laRefunds).toFixed(2));
          // Ex-GST net sales: every product must carry a GST slab and all sales must map to the catalog
          const catalogNetSales = liveActualsProductLeaderboard.reduce((sum, p) => sum + p.netSalesActivity, 0);
          const laOutputGst = Math.abs(catalogNetSales - laNetSales) > 0.5 ? null : sumKnown('outputGstActivity');
          const laNetSalesExGst = laOutputGst == null ? null : Number((laNetSales - laOutputGst).toFixed(2));
          const laGrossCogs = sumKnown('grossCogsActivity');
          const laRtoCogs = Number(liveActualsProductLeaderboard.reduce((sum, p) => sum + (p.rtoCogsReversal || 0), 0).toFixed(2));
          // Net COGS reflects units placed minus units restocked from RTO returns:
          const laNetCogs = laGrossCogs == null ? null : Number((laGrossCogs - laRtoCogs).toFixed(2));
          // Packaging is 100% burned (no RTO reversal)
          const laPackaging = sumKnown('grossPackagingActivity');
          const laCm1 = laNetSalesExGst == null || laNetCogs == null || laPackaging == null ? null
            : Number((laNetSalesExGst - laNetCogs - laPackaging).toFixed(2));
          const laLogistics = isLogisticsMateriallyIncomplete ? null : Number(totalCohortFreight.toFixed(2));
          // Verified courier GST is claimable input credit; without a verified split the billed amount is the cost
          const laLogisticsNetOfGst = laLogistics == null ? null : shiprocketTaxIncomplete ? laLogistics : Number(baseCohortFreight.toFixed(2));
          const laPgFees = portfolioPgFees;
          const laCheckoutFees = portfolioCheckoutFees;
          const laCm2 = [laCm1, laLogisticsNetOfGst, laPgFees, laCheckoutFees].some(value => value == null) ? null
            : Number((laCm1 - laLogisticsNetOfGst - laPgFees - laCheckoutFees).toFixed(2));
          const laMetaSpend = portfolioMetaTotalSpend;
          const laMarketing = applyMarketingRules(marketingRules, laDeliveredRev);
          const laCm3 = laCm2 == null || laMarketing.total == null ? null : Number((laCm2 - laMetaSpend - laMarketing.total).toFixed(2));
          const liveOperatingEbitda = laCm3 == null ? null : Number((laCm3 - portfolioOperatingOverheads).toFixed(2));
          const liveOperatingMargin = liveOperatingEbitda != null && laNetSales > 0 ? Number(((liveOperatingEbitda / laNetSales) * 100).toFixed(1)) : null;
          const totalLaExp = liveOperatingEbitda == null ? null
            : Number((laNetCogs + laPackaging + laLogisticsNetOfGst + laPgFees + laCheckoutFees + laMetaSpend + laMarketing.total + portfolioOperatingOverheads).toFixed(2));
          const liveOperatingRoi = totalLaExp > 0 ? Number(((liveOperatingEbitda / totalLaExp) * 100).toFixed(1)) : null;
          const actualClosedRate = (distinctDeliveredOrderIds.size + distinctRtoOrderIds.size) > 0 
            ? Number(((distinctDeliveredOrderIds.size / (distinctDeliveredOrderIds.size + distinctRtoOrderIds.size)) * 100).toFixed(1))
            : null;

          return {
            grossSalesActivity: laGrossSales,
            rtoReturnsReversal: laRtoReturns,
            refundReversal: laRefunds,
            deliveredRevenue: laDeliveredRev,
            inTransitGmv: laInTransitGmv,
            pipelineGmv: laInTransitGmv,
            netSalesActivity: laNetSales,
            actualNetRevenue: laNetSales,
            outputGstActivity: laOutputGst,
            netSalesExGst: laNetSalesExGst,
            grossCogsActivity: laGrossCogs,
            rtoCogsReversal: laRtoCogs,
            netCogsActivity: laNetCogs,
            actualCogs: laNetCogs,
            grossPackagingActivity: laPackaging,
            packagingCost: laPackaging,
            cm1Activity: laCm1,
            cm1: laCm1,
            actualLogistics: laLogistics,
            actualLogisticsNetOfGst: laLogisticsNetOfGst,
            shipping: laLogistics,
            shippingFreight: laLogistics,
            forwardFreight: forwardFreightCohort,
            rtoFreight: rtoFreightCohort,
            weightDiscrepancy: weightDiscrepancyCohort,
            courierGst: courierGstCohort,
            codCharges: codChargesCohort,
            actualPgFees: laPgFees,
            actualCheckoutFees: laCheckoutFees,
            cm2Activity: laCm2,
            cm2: laCm2,
            actualMetaSpend: laMetaSpend,
            metaSpend: laMetaSpend,
            metaBaseSpend: portfolioMetaBaseSpend,
            metaGst: portfolioMetaGst,
            totalSpendWithGst: laMetaSpend,
            marketingCosts: laMarketing.total,
            marketingCostsBreakdown: laMarketing.items,
            unsupportedMarketingRules: marketingRules.unsupported,
            cm3Activity: laCm3,
            cm3: laCm3,
            operatingOverheads: portfolioOperatingOverheads,
            overheadsByCategory: portfolioOverheadsByCategory,
            overheadsBreakdown: portfolioOverheadsBreakdown,
            liveOperatingEbitda,
            ebitda: liveOperatingEbitda,
            liveOperatingMargin,
            margin: liveOperatingMargin,
            liveOperatingRoi,
            actualRoi: liveOperatingRoi,
            roi: liveOperatingRoi,
            placedRoas: roasMetrics.placedRoas,
            actualRoas: laMetaSpend > 0 ? Number((laNetSales / laMetaSpend).toFixed(2)) : null,
            actualClosedDeliveryRate: actualClosedRate,
            orderEventCounts: {
              placedOrders,
              placedUnits,
              deliveredOrders: distinctDeliveredOrderIds.size,
              deliveredUnits: deliveredUnitsCount,
              finalRtoOrders: distinctRtoOrderIds.size,
              ndrOrders: distinctNdrOrderIds.size,
              inTransitOrders: distinctInTransitOrderIds.size,
              awaitingOrders: Math.max(0, placedOrders - (distinctDeliveredOrderIds.size + distinctRtoOrderIds.size + distinctInTransitOrderIds.size + distinctNdrOrderIds.size)),
              unresolvedOrders: Math.max(0, placedOrders - (distinctDeliveredOrderIds.size + distinctRtoOrderIds.size)),
              unresolvedGmv: laInTransitGmv
            }
          };
        })(),
        freightMetadata: {
          source: liveActualsFreightData.metadata.source,
          storeScope: liveActualsFreightData.metadata.storeScope,
          pickupScope: liveActualsFreightData.metadata.pickupScope,
          confidence: liveActualsFreightData.metadata.confidence,
          verifiedAwbCount: liveActualsFreightData.metadata.verifiedAwbCount,
          eligibleAwbCount: liveActualsFreightData.metadata.eligibleAwbCount,
          reconciledAwbCount: liveActualsFreightData.metadata.reconciledAwbCount,
          unmappedShipmentCount: liveActualsFreightData.unmappedShipments.length,
          excludedOtherStoreCount: liveActualsFreightData.excludedOtherStoreShipments.length,
          excludedPickupCount: liveActualsFreightData.excludedPickupShipments.length,
          freightNotReconciledCount: liveActualsFreightData.metadata.freightNotReconciledCount,
          ownershipCoveragePct: liveActualsFreightData.coverage.ownershipCoveragePct,
          pickupCoveragePct: liveActualsFreightData.coverage.pickupCoveragePct,
          freightReconciliationCoveragePct: liveActualsFreightData.coverage.freightReconciliationCoveragePct,
          totals: liveActualsFreightData.totals,
          reconciliations: liveActualsFreightData.reconciliations,
          unmappedDiagnostics: liveActualsFreightData.unmappedShipments.slice(0, 50)
        },
        products: liveActualsProductLeaderboard.sort((a, b) => (b.grossSalesActivity || 0) - (a.grossSalesActivity || 0)),
        leaderboard: liveActualsProductLeaderboard.sort((a, b) => (b.grossSalesActivity || 0) - (a.grossSalesActivity || 0)),
        reconciliation: {
          unallocatedMetaSpend: Number(Math.max(0, portfolioMetaTotalSpend - liveActualsProductLeaderboard.reduce((sum, p) => sum + (p.metaSpend || 0), 0)).toFixed(2)),
          operatingOverheads: portfolioOperatingOverheads,
          overheadsByCategory: portfolioOverheadsByCategory,
          overheadsBreakdown: portfolioOverheadsBreakdown
        },
        timeline: liveActualsFreightData.eventLedger.slice(0, 100)
      },

      // 3. Projected vs Actual Variance (for matured cohorts)
      variance: {
        outcomeMaturity: placedOrders > 0 ? Number((((distinctDeliveredOrderIds.size + distinctRtoOrderIds.size) / placedOrders) * 100).toFixed(1)) : 100,
        isMatured: (placedOrders > 0 ? (((distinctDeliveredOrderIds.size + distinctRtoOrderIds.size) / placedOrders) * 100) : 100) >= 70,
        deliveryRateDeltaPts: (projectedRevenueKnown && portfolioDeliveryRate !== null && portfolioProjectedDeliveredRev > 0 && grossPlacedGmv > 0)
          ? Number((portfolioDeliveryRate - ((portfolioProjectedDeliveredRev / grossPlacedGmv) * 100)).toFixed(1))
          : null,
        ebitdaDelta: (portfolioProjectedEbitda != null && portfolioNetPat !== null && !hasMaterialConfigRequired)
          ? Number((portfolioNetPat - portfolioProjectedEbitda).toFixed(2))
          : null,
        revenueDelta: (projectedRevenueKnown && portfolioDeliveredRevenue !== null && portfolioProjectedDeliveredRev > 0)
          ? Number((portfolioDeliveredRevenue - portfolioProjectedDeliveredRev).toFixed(2))
          : null,
        cogsDelta: (projectedCogsKnown && portfolioRealizedCogs !== null && portfolioProjectedCogs > 0)
          ? Number((portfolioRealizedCogs - portfolioProjectedCogs).toFixed(2))
          : null,
        freightDelta: (projectedFreightKnown && portfolioShippingFreight !== null)
          ? Number((portfolioShippingFreight - portfolioProjectedShipping).toFixed(2))
          : null,
        metaSpendDelta: 0.0
      },

      // 4. Accounting/Settled Frozen Foundation (Immutable backwards compatibility)
      portfolio: {
        grossPlacedGmv: Number(grossPlacedGmv.toFixed(2)),
        deliveredRevenue: isLogisticsMateriallyIncomplete ? null : portfolioDeliveredRevenue,
        baseNetRevenue: isLogisticsMateriallyIncomplete ? null : portfolioBaseNetRevenue,
        realizedCogs: isLogisticsMateriallyIncomplete ? null : portfolioRealizedCogs,
        shippingFreight: portfolioShippingFreight,
        shippingBase: portfolioBaseShipping,
        courierGst: portfolioCourierGst,
        totalCourierDeduction: portfolioShippingFreight,
        metaBaseSpend: portfolioMetaBaseSpend,
        pgFees: portfolioPgFees,
        checkoutFees: portfolioCheckoutFees,
        operatingOverheads: portfolioOperatingOverheads,
        overheadsByCategory: portfolioOverheadsByCategory,
        overheadsBreakdown: portfolioOverheadsBreakdown,
        netGstPayable: portfolioNetGstPayable,
        netPat: portfolioNetPat,
        patMargin: portfolioPatMargin,
        isLogisticsIncomplete: isLogisticsMateriallyIncomplete
      },
      leaderboard: productLeaderboard.sort((a, b) => b.deliveredRevenue - a.deliveredRevenue)
    },
    freshness: includeFreshness ? await getConnectorFreshnessContract(cleanTenantId, { cleanStart, cleanEnd }) : null
  };
  if (unverifiedCommerceOutcomes.lines > 0) maskUnverifiedCommerceOutcomes(result);
  if (mixedSources) {
    markUnsupportedPaymentAndAdvertising(result.pnl, isAllProduct ? unallocatedMetaBaseSpend + conflictMetaBaseSpend : unmatchedProductAdSpend);
    if (!isAllProduct && unmatchedProductAdSpend > 0) {
      for (const field of ['projectedCm3', 'projectedEbitda', 'projectedMargin', 'projectedRoi']) result.pnl.projected.portfolio[field] = null;
    }
    const actualDiagnostics = describeCombinedActualFreight(connectedFulfillment, scopedFulfillment.packages, fulfillmentActivity.records);
    result.pnl.liveActuals.freightMetadata = actualDiagnostics.metadata;
    result.pnl.liveActuals.timeline = actualDiagnostics.timeline;
    const portfolioFreight = projectedFreightKnown ? Number(portfolioProjectedShipping.toFixed(2)) : null;
    result.pnl.projected.expectedFreightMetadata = describeCombinedFreightProjection(
      result.pnl.projected.expectedFreightMetadata, portfolioFreight, tenantOverallLogistics?.effectiveRate, providerHistory);
    result.pnl.projected.portfolio.expectedFreightMetadata = result.pnl.projected.expectedFreightMetadata;
    for (const product of result.pnl.projected.products) {
      product.expectedFreightMetadata = describeCombinedFreightProjection(product.expectedFreightMetadata,
        product.projectedShippingFreight, product.expectedFreightMetadata.effectiveCostPerShipment, providerHistory);
    }
  }
  const actualFreightIncomplete = !dataAvailability.logistics || shiprocketFreightIncomplete || connectedFulfillment?.hasUnverifiedCosts === true;
  result.dataAvailability.actualFreight = !actualFreightIncomplete;
  if (shiprocketTaxIncomplete) {
    const taxDependentFields = ['courierGst', 'shippingBase', 'baseShippingFreight', 'netGstPayable', 'netGst', 'netPat', 'patMargin'];
    for (const record of [result.overview, result.pnl.portfolio, result.pnl.liveActuals.portfolio]) {
      for (const field of taxDependentFields) {
        if (Object.hasOwn(record, field)) record[field] = null;
      }
    }
    result.pnl.liveActuals.freightMetadata.taxEvidenceIncomplete = true;
    for (const product of [...result.pnl.leaderboard, ...result.pnl.liveActuals.products]) {
      if (!productFinancialMap.get(financialKey({ id: product.productId, sku: product.sku }))?.shiprocketTaxIncomplete) continue;
      for (const field of taxDependentFields) {
        if (Object.hasOwn(product, field)) product[field] = null;
      }
    }
  }
  if (actualFreightIncomplete || !projectedFreightKnown) {
    maskUnverifiedFreightFinancials(result, actualFreightIncomplete, !projectedFreightKnown);
  }
  if (dailyPnlDrivers) {
    const marketingPercent = marketingRules.rules.reduce((sum, rule) => sum + rule.ratePercent, 0) / 100;
    const netFreightShare = portfolioProjectedShipping > 0 ? portfolioProjectedShippingNet / portfolioProjectedShipping : 1;
    const drivers = dailyPnlDates.map(date => {
      const driver = dailyPnlDrivers.get(date);
      const projected = { sales: 0, revenue: 0, cogs: 0, packaging: 0, fees: 0 };
      const actual = { revenue: 0, packaging: 0, fees: 0 };
      for (const [key, day] of driver.products) {
        const rates = dailyRates.get(key) ?? {};
        // An unknown rate gives NaN, which withholds that component for the day instead of counting it as zero.
        const times = (amount, rate) => amount === 0 ? 0 : amount * (rate ?? NaN);
        const beforeGst = amount => amount === 0 ? 0 : amount / (1 + (rates.gst ?? NaN));
        const sales = times(day.codSales, rates.codDelivery) - day.codRefunds + day.prepaidSales - day.prepaidRefunds;
        const placed = day.codSales + day.prepaidSales;
        const netSales = placed - day.returnedSales - day.codRefunds - day.prepaidRefunds;
        projected.sales += sales;
        projected.revenue += beforeGst(sales);
        projected.cogs += times(times(day.codUnits, rates.codDelivery) + day.prepaidUnits, rates.unitCogs);
        projected.packaging += mixedSources ? day.packaging : times(day.units, rates.unitPackaging);
        projected.fees += times(day.prepaidSales, rates.gateway) + times(placed, rates.checkout);
        actual.revenue += beforeGst(netSales);
        actual.packaging += day.packaging;
        actual.fees += times(day.prepaidSales, rates.actualGateway) + times(placed, rates.actualCheckout);
      }
      const dayFreight = projectFreightByOrder({
        selectedOrders: driver.orders,
        fullBasketRows: isAllProduct ? null : mixedSources ? fulfillmentActivity.commerceRows : [...fullBaskets.values()].flat(),
        productKey: orderFinancialKey,
        historicalRates: !mixedSources || providerHistory?.historicalSamples ? logisticsHierarchyIndex : new Map()
      }).total;
      const shared = { adSpend: driver.metaSpend, overheads: driver.overheads };
      return {
        placedGmv: driver.placedGmv, deliveredRevenue: driver.deliveredRevenue, metaSpend: driver.metaSpend,
        placedOrders: driver.placedOrders.size,
        projected: {
          ...projected, ...shared, freight: dayFreight == null ? NaN : dayFreight * netFreightShare, marketing: projected.sales * marketingPercent
        },
        liveActuals: {
          ...actual, ...shared, sales: driver.placedGmv - driver.rtoReversal - driver.refundReversal,
          cogs: driver.placedCogs - driver.rtoCogs, freight: shiprocketTaxIncomplete ? driver.freight : driver.freightBeforeGst,
          marketing: driver.deliveredRevenue * marketingPercent
        }
      };
    });
    const projectedPortfolio = result.pnl.projected.portfolio;
    const actualPortfolio = result.pnl.liveActuals.portfolio;
    const projectedFees = projectedPortfolio.projectedPgFees == null || projectedPortfolio.projectedCheckoutFees == null
      ? null : Number((projectedPortfolio.projectedPgFees + projectedPortfolio.projectedCheckoutFees).toFixed(2));
    const actualFees = actualPortfolio.actualPgFees == null || actualPortfolio.actualCheckoutFees == null
      ? null : Number((actualPortfolio.actualPgFees + actualPortfolio.actualCheckoutFees).toFixed(2));
    const productAdsUnmatched = !isAllProduct && result.pnl.productAdvertisingIncomplete === true;
    const commonUnavailable = productAdsUnmatched || !dataAvailability.commerce || !dataAvailability.advertising || !dataAvailability.logistics;
    const projectedUnavailable = commonUnavailable || Object.values(result.pnl.projected.availability).some(value => value === false)
      || projectedPortfolio.projectedOutputGst == null || projectedPortfolio.marketingCosts == null;
    const actualUnavailable = commonUnavailable || actualFreightIncomplete || unverifiedCommerceOutcomes.lines > 0
      || Object.values(result.pnl.liveActuals.availability || {}).some(value => value === false)
      || actualPortfolio.outputGstActivity == null || actualPortfolio.marketingCosts == null;
    const daily = buildDailyPnl({
      dates: dailyPnlDates,
      drivers,
      projected: {
        sales: projectedPortfolio.projectedDeliveredRevenue,
        revenue: projectedPortfolio.projectedBaseNetRevenue,
        cogs: projectedPortfolio.projectedCogs,
        packaging: projectedPortfolio.projectedPackagingCost,
        freight: projectedPortfolio.projectedShippingNetOfGst,
        fees: projectedFees,
        adSpend: productAdsUnmatched ? null : projectedPortfolio.metaSpend,
        marketing: projectedPortfolio.marketingCosts,
        overheads: projectedPortfolio.operatingOverheads,
        profitWithoutFixed: projectedUnavailable ? null : projectedPortfolio.projectedCm3,
        profitWithFixed: projectedUnavailable ? null : projectedPortfolio.projectedEbitda
      },
      liveActuals: {
        sales: actualPortfolio.netSalesActivity,
        revenue: actualPortfolio.netSalesExGst,
        cogs: actualPortfolio.netCogsActivity,
        packaging: actualPortfolio.grossPackagingActivity,
        freight: actualPortfolio.actualLogisticsNetOfGst,
        fees: actualFees,
        adSpend: productAdsUnmatched ? null : actualPortfolio.actualMetaSpend,
        marketing: actualPortfolio.marketingCosts,
        overheads: actualPortfolio.operatingOverheads,
        profitWithoutFixed: actualUnavailable ? null : actualPortfolio.cm3Activity,
        profitWithFixed: actualUnavailable ? null : actualPortfolio.liveOperatingEbitda
      }
    });
    result.pnl.daily = {
      range: { startDate: cleanStart, endDate: cleanEnd, timezone },
      rows: daily.rows,
      totals: daily.totals,
      notes: {
        calculation: 'Each day uses that day’s own orders, products, ad spend and fixed costs, and the days add up to the period P&L. Delivery rates and courier averages come from the whole selected period.',
        actualFreight: mixedSources
          ? 'Courier costs without a verified billing date cannot be placed on a day.'
          : 'Shiprocket freight follows dispatch date. Adjustments for earlier dispatches within this report window are assigned to the first day of the selected range.'
      }
    };
  }
  return result;
}

function markUnsupportedPaymentAndAdvertising(pnl, unallocatedAdvertisingBase) {
  const { liveActuals, projected } = pnl;
  // Shopify order payment modes do not contain posted gateway charges.
  const paymentFields = [
    'pgFees', 'actualPgFees', 'checkoutFees', 'actualCheckoutFees', 'logisticsAndFees',
    'cm2', 'cm2Activity', 'cm3', 'cm3Activity', 'liveOperatingEbitda', 'ebitda',
    'margin', 'liveOperatingMargin', 'roi', 'actualRoi', 'liveOperatingRoi', 'netPat', 'patMargin'
  ];
  for (const row of [pnl.portfolio, liveActuals.portfolio, ...pnl.leaderboard, ...liveActuals.products]) {
    for (const field of paymentFields) if (Object.hasOwn(row, field)) row[field] = null;
  }
  liveActuals.availability = { fees: false, packaging: liveActuals.products.every(row => !row.hasMissingPackaging) };
  if (!liveActuals.availability.packaging) {
    const fields = ['grossPackagingActivity', 'packagingCost', 'cm1', 'cm1Activity'];
    for (const row of [liveActuals.portfolio, ...liveActuals.products.filter(row => row.hasMissingPackaging)]) {
      for (const field of fields) row[field] = null;
    }
  }

  if (unallocatedAdvertisingBase <= 0) return;
  const adFields = ['adSpend', 'metaSpend', 'baseAdSpend', 'adGst', 'adSpendWithGst', 'unallocatedMetaShare',
    'costPerPlacedOrder', 'projectedRoas', 'projectedBaseRoas', 'actualRoas', 'actualBaseRoas'];
  const profits = ['projectedCm3', 'projectedEbitda', 'projectedMargin', 'projectedRoi', 'cm3', 'ebitda', 'margin', 'roi'];
  for (const row of [...projected.products, ...liveActuals.products, ...pnl.leaderboard]) {
    row.verifiedAdvertisingBase = row.directMetaSpend > 0 ? Number(row.directMetaSpend.toFixed(2)) : null;
    for (const field of [...adFields, ...profits]) if (Object.hasOwn(row, field)) row[field] = null;
    if (['Profitable', 'Loss Making', 'Break Even'].includes(row.status)) row.status = 'Not Available';
  }
  projected.reconciliation.unallocatedMetaSpend = Number((unallocatedAdvertisingBase * 1.18).toFixed(2));
  pnl.productAdvertisingIncomplete = true;
}

function maskUnverifiedCommerceOutcomes(result) {
  const outcomeDependent = [
    'netPat', 'patMargin', 'cm1', 'cm1Activity', 'cm2', 'cm2Activity', 'cm3', 'cm3Activity',
    'liveOperatingEbitda', 'ebitda', 'margin', 'roi', 'actualRoi', 'liveOperatingRoi', 'liveOperatingMargin',
    'netGstPayable', 'actualRoas', 'netSalesActivity', 'netSalesExGst', 'outputGstActivity', 'actualNetRevenue'
  ];
  const affectedProducts = [...result.pnl.leaderboard, ...result.pnl.liveActuals.products]
    .filter(product => product.hasUnverifiedFulfillmentOutcome);
  for (const record of [result.overview, result.pnl.portfolio, result.pnl.liveActuals.portfolio, ...affectedProducts]) {
    for (const field of outcomeDependent) {
      if (Object.hasOwn(record, field)) record[field] = null;
    }
  }
  for (const product of affectedProducts) {
    if (['Profitable', 'Loss Making', 'Break Even'].includes(product.status)) product.status = 'Not Available';
  }
  result.roas.actualRoas = null;
  result.roas.actualBaseRoas = null;
  result.pnl.variance.revenueDelta = null;
  result.pnl.variance.cogsDelta = null;
  result.pnl.variance.ebitdaDelta = null;
}

function describeCombinedActualFreight(fulfillment, parcels, records) {
  const selectedShiprocketAwbs = new Set(parcels.filter(parcel => parcel.awb && parcel.providers.includes('shiprocket'))
    .map(parcel => parcel.awb.toUpperCase()));
  const timeline = records.filter(record => record.provider === 'shiprocket' && record.awb
    && selectedShiprocketAwbs.has(record.awb.toUpperCase()) && Number.isFinite(record.ledgerFreight))
    .sort((first, second) => second.date.localeCompare(first.date) || first.awb.localeCompare(second.awb))
    .slice(0, 100)
    .map(record => ({
      idempotencyKey: JSON.stringify([record.provider, record.id, record.awb]),
      provider: record.provider,
      eventType: 'SHIPMENT_LEDGER_DEDUCTION',
      source: 'Shipment ledger',
      awb: record.awb,
      shipmentId: record.id,
      orderId: record.orderRef,
      channelId: record.channelId,
      courier: record.courier,
      shipmentDate: record.date,
      postingDate: null,
      amount: record.ledgerFreight
    }));
  const verifiedPartialDeductions = fulfillment.sourcePopulation.totalFreight;
  return {
    metadata: {
      source: 'Fulfillment Truth',
      sources: fulfillment.sources,
      coverageIncomplete: fulfillment.hasUnverifiedCosts,
      trackedParcels: fulfillment.sourcePopulation.shipments,
      unverifiedFreightParcels: fulfillment.unverifiedFreightParcels,
      verifiedPartialDeductions,
      partialDeductionsBasis: verifiedPartialDeductions == null ? null : 'Scoped parcel ledger',
      totals: null,
      reconciliations: null
    },
    timeline
  };
}

function describeCombinedFreightProjection({ projectedShipments, projectedOrders }, amount, rate, history) {
  const empty = projectedOrders === 0 && amount === 0;
  return {
    source: empty ? 'Empty order cohort' : amount == null ? null : 'Historical courier charges',
    coverageIncomplete: amount == null,
    historicalWindow: history ? `${history.startDate} to ${history.endDate}` : null,
    sampleSize: history?.historicalSamples ?? 0,
    eligibleLorrigoParcels: history?.eligibleParcels ?? 0,
    effectiveCostPerShipment: amount == null || empty ? null : rate,
    calculationFormula: 'Estimate one shipment per placed order from historical charges and split shared costs by quantity',
    projectedShipments,
    projectedOrders,
    baseFreight: empty ? 0 : null,
    expectedForwardFreight: empty ? 0 : null,
    expectedRtoFreight: empty ? 0 : null,
    expectedWeightDiscrepancy: empty ? 0 : null,
    expectedCodCharges: empty ? 0 : null,
    courierGst: empty ? 0 : null,
    expectedCourierGst: empty ? 0 : null,
    totalExpectedFreight: amount
  };
}

function maskUnverifiedFreightFinancials(result, actualIncomplete, projectedIncomplete) {
  const nullify = (record, fields) => {
    for (const field of fields) {
      if (Object.hasOwn(record, field)) record[field] = null;
    }
  };
  const costs = [
    'actualLogistics', 'logistics', 'shipping', 'shippingFreight', 'shippingBase', 'baseShippingFreight',
    'totalCourierDeduction', 'logisticsAndFees', 'forwardFreight', 'rtoFreight', 'weightDiscrepancy',
    'courierGst', 'codCharges', 'netGstPayable', 'netGst', 'actualLogisticsNetOfGst'
  ];
  const profits = [
    'netPat', 'patMargin', 'cm2', 'cm3', 'cm2Activity', 'cm3Activity', 'liveOperatingEbitda',
    'ebitda', 'liveOperatingMargin', 'margin', 'liveOperatingRoi', 'actualRoi', 'roi'
  ];
  const projections = [
    'projectedShippingFreight', 'projectedShippingNetOfGst', 'projectedLogisticsAndFees', 'projectedForwardFreight', 'projectedRtoFreight',
    'projectedWeightDiscrepancy', 'projectedCourierGst', 'projectedCodCharges', 'projectedCm2', 'projectedCm3',
    'projectedEbitda', 'projectedProfit', 'projectedMargin', 'projectedRoi'
  ];
  if (actualIncomplete) {
    nullify(result.overview, [...costs, ...profits]);
    nullify(result.overview.remittance, ['deliveredCodDeductions', 'estimatedNetCodReceivable']);
    nullify(result.pnl.portfolio, [...costs, ...profits]);
    nullify(result.pnl.liveActuals.portfolio, [...costs, ...profits]);
    result.pnl.liveActuals.freightMetadata.coverageIncomplete = true;
    for (const product of [...result.pnl.leaderboard, ...result.pnl.liveActuals.products]) {
      nullify(product, [...costs, ...profits]);
      product.hasUnverifiedFulfillmentCosts = true;
      if (['Profitable', 'Loss Making', 'Break Even'].includes(product.status)) product.status = 'Freight pending';
    }
  }
  nullify(result.pnl.variance, ['ebitdaDelta', 'freightDelta']);
  if (!projectedIncomplete) return;

  nullify(result.pnl.projected.portfolio, [...costs, ...profits, ...projections]);
  nullify(result.pnl.projected.reconciliation, ['unallocatedShipping']);
  for (const product of result.pnl.projected.products) {
    nullify(product, [...costs, ...profits, ...projections]);
    product.hasUnverifiedFulfillmentCosts = true;
    if (['Profitable', 'Loss Making', 'Break Even'].includes(product.status)) product.status = 'Freight pending';
  }
}

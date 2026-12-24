import { queryAllAsync, queryOneAsync } from '../db/database.js';
import { resolveCostVersion, normalizeSku, getAllCostHistoryGrouped } from './costHistoryService.js';
import { resolveInsightAttribution, deduplicateMetaInsights } from './metaAdsService.js';
import { getShiprocketStoreScope, isShipmentInStoreScope } from './shiprocketDirectService.js';
import { buildFulfillmentIntelligence, hasIncompleteFreightCoverage, readFulfillmentActivity, reconcileFulfillmentActivity, usesCombinedFinancialFulfillment, verifyCommerceLineOutcomes } from './fulfillmentReadService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { calculateProratedManualCost, manualCostFromRow, manualCostProfitAmount } from '../domain/manualCostsContract.js';
import { 
  getTenantFinancialConfig, 
  resolveCanonicalPaymentMode, 
  resolvePgEligibility, 
  resolveLineShipmentStatus 
} from './canonicalFinancialEngine.js';

/**
 * Builds the canonical cross-source Financial Data Health & Reconciliation Report
 * 
 * Strict Invariants:
 * 1. Consumes only canonical truth (Shopify = commercial, Shiprocket = logistics, Meta = ad spend)
 * 2. Mandatory tenant context (fail closed - no default fallback)
 * 3. Applies Shiprocket Store Scope FIRST before any matching
 * 4. Distinct grains maintained: Scoped Orders, Shipments, AWBs
 * 5. Deterministic Financial Readiness status (HEALTHY, ATTENTION_REQUIRED, BLOCKED)
 * 6. Strictly tenant-scoped queries
 * 7. Never exposes secrets/credentials
 */
export async function buildReconciliationReport({
  tenantId,
  preset,
  startDate,
  endDate,
  includeToday
} = {}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Reconciliation report requires a valid non-empty tenantId');
  }

  const cleanTenantId = tenantId.trim();
  const { cleanStart, cleanEnd, timezone } = resolveCanonicalDateRange({ preset, startDate, endDate, includeToday });
  const [financialConfig, fulfillmentActivity, connectionRows, syncRunRows, rawShopifyLines, rawShiprocketRows, allTimeSrCountRow, storeScope] = await Promise.all([
    getTenantFinancialConfig(cleanTenantId),
    readFulfillmentActivity({ tenantId: cleanTenantId, startDate: cleanStart, endDate: cleanEnd, preserveLegacy: true }),
    queryAllAsync(`SELECT id, tenant_id, provider, category, display_name, status, enabled,
                   last_attempt_at, last_success_at, last_failure_at, data_start_at, data_end_at
                   FROM tenant_connections WHERE tenant_id = ? ORDER BY category ASC, display_name ASC`, [cleanTenantId]),
    queryAllAsync(`SELECT id, tenant_id, provider, status, started_at, finished_at, records_fetched, records_written
                   FROM connector_sync_runs WHERE tenant_id = ? ORDER BY started_at DESC LIMIT 15`, [cleanTenantId]),
    queryAllAsync(`SELECT * FROM shopify_orders WHERE tenant_id = ? AND date >= ? AND date <= ?
                   ORDER BY date ASC, shopify_order_id ASC`, [cleanTenantId, cleanStart, cleanEnd]),
    queryAllAsync(`SELECT * FROM shiprocket_ledger WHERE tenant_id = ? AND order_date >= ? AND order_date <= ?
                   ORDER BY order_date ASC`, [cleanTenantId, cleanStart, cleanEnd]),
    queryOneAsync('SELECT COUNT(*) as count FROM shiprocket_ledger WHERE tenant_id = ?', [cleanTenantId]),
    getShiprocketStoreScope(cleanTenantId)
  ]);
  const fulfillmentSources = fulfillmentActivity.coverage || [];
  const useConnectedFulfillment = usesCombinedFinancialFulfillment(fulfillmentActivity);
  const hasFulfillmentActivity = fulfillmentSources.some(source => source.available);
  const fulfillment = useConnectedFulfillment && hasFulfillmentActivity
    ? buildFulfillmentIntelligence(fulfillmentActivity.records, fulfillmentActivity.commerceRows, fulfillmentActivity.filters)
    : null;

  const allTimeRawRecordsCount = Number(allTimeSrCountRow?.count) || 0;
  const coverageDate = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '').slice(0, 10);
  const coversWindow = provider => connectionRows.some(row => {
    const first = coverageDate(row.data_start_at);
    const last = coverageDate(row.data_end_at);
    return row.provider === provider && first && last && first <= cleanStart && last >= cleanEnd;
  });
  const commerceAvailable = rawShopifyLines.length > 0 || coversWindow('shopify');
  const scopedShiprocketRows = [];
  let foreignShiprocketCount = 0;

  for (const row of rawShiprocketRows) {
    if (isShipmentInStoreScope(row, storeScope)) {
      scopedShiprocketRows.push(row);
    } else {
      foreignShiprocketCount++;
    }
  }

  // Build Scoped Logistics Map indexed by canonical normalized Order ID
  const scopedSrByCanonicalOrder = new Map(); // normalizedOrderId -> [rows]
  const scopedSrAwbs = new Set();
  let scopedTotalDeductions = 0;
  let scopedCourierGst = 0;
  let missingCourierGst = false;
  let deliveredCount = 0;
  let rtoCount = 0;
  let inTransitCount = 0;
  let activeNdrCount = 0;
  let awaitingDispatchCount = 0;

  for (const sr of scopedShiprocketRows) {
    const rawOrd = String(sr.order_id || sr.channel_order_id || '').trim();
    if (!rawOrd) continue;

    const normOrd = rawOrd.replace(/^#/, '');
    if (!scopedSrByCanonicalOrder.has(normOrd)) {
      scopedSrByCanonicalOrder.set(normOrd, []);
    }
    scopedSrByCanonicalOrder.get(normOrd).push(sr);

    const awb = String(sr.awb_code || sr.id || '').trim();
    if (awb && !scopedSrAwbs.has(awb)) {
      scopedSrAwbs.add(awb);
      scopedTotalDeductions += (parseFloat(sr.total_deductions) || 0);
      const courierGst = sr.gst_deducted == null ? null : Number(sr.gst_deducted);
      if (Number.isFinite(courierGst)) scopedCourierGst += courierGst;
      else missingCourierGst = true;

      const st = String(sr.status || '').toUpperCase().trim();
      if (st.includes('DELIVERED') && !st.includes('RTO')) deliveredCount++;
      else if (st.includes('RTO') || st.includes('RETURN')) rtoCount++;
      else if (st.includes('NDR') || st.includes('UNDELIVERED')) activeNdrCount++;
      else if (st.includes('TRANSIT') || st.includes('SHIPPED') || st.includes('PICK') || st.includes('MANIFEST') || st.includes('OUT FOR DELIVERY')) inTransitCount++;
      else awaitingDispatchCount++;
    }
  }

  // Reconstruct Distinct Shopify Orders
  const distinctShopifyOrders = new Map(); // canonicalOrderId -> { orderId, lines: [], orderTotalGmv, createdAt, date, gateway, paymentMode, pgEligibility }
  let totalCommercialGmv = 0;
  let totalCommercialUnits = 0;
  let totalOrderLines = 0;
  let blankSkuLineCount = 0;
  const missingSkuLines = [];

  for (const line of rawShopifyLines) {
    if (line.cancelled_at || String(line.financial_status ?? '').toLowerCase() === 'voided'
      || String(line.fulfillment_status ?? '').toLowerCase() === 'cancelled'
      || String(line.tags ?? '').toLowerCase().includes('test')) continue;
    const rawOrdId = String(line.shopify_order_id || line.id || '').trim();
    if (!rawOrdId) continue;
    totalOrderLines++;
    const normOrdId = rawOrdId.replace(/^#/, '');

    const gmv = Number(line.total_gmv) || 0;
    const qty = Number(line.quantity) || 1;
    const sku = String(line.sku || '').trim();

    if (!sku) {
      blankSkuLineCount++;
      missingSkuLines.push({ orderId: rawOrdId, lineId: line.id, productName: line.product_name || 'Unknown' });
    }

    totalCommercialUnits += qty;

    if (!distinctShopifyOrders.has(normOrdId)) {
      // Find matching Shiprocket shipments for immutable payment mode precedence
      const matchedSrRows = scopedSrByCanonicalOrder.get(normOrdId) || [];
      const srPaymentMode = matchedSrRows[0]?.payment_mode;

      const mode = resolveCanonicalPaymentMode(srPaymentMode, line.payment_gateway);
      const pgElig = resolvePgEligibility(line.payment_gateway, mode);

      distinctShopifyOrders.set(normOrdId, {
        orderId: rawOrdId,
        canonicalId: normOrdId,
        lines: [],
        orderTotalGmv: 0,
        createdAt: line.created_at || line.date,
        date: line.date,
        gateway: line.payment_gateway,
        paymentMode: mode,
        pgEligibility: pgElig
      });
    }

    const ord = distinctShopifyOrders.get(normOrdId);
    ord.lines.push(line);
    ord.orderTotalGmv += gmv;
    totalCommercialGmv += gmv;
  }

  // Cross-Reconcile Shopify Commercial Orders vs Scoped Shiprocket
  let matchedShopifyOrderCount = 0;
  let unmatchedShopifyOrderCount = 0;
  const unmatchedShopifyOrders = [];

  for (const [normOrdId, ord] of distinctShopifyOrders.entries()) {
    const srMatches = scopedSrByCanonicalOrder.get(normOrdId) || [];
    if (srMatches.length > 0) {
      matchedShopifyOrderCount++;
    } else {
      unmatchedShopifyOrderCount++;
      if (unmatchedShopifyOrders.length < 20) {
        unmatchedShopifyOrders.push({
          orderId: ord.orderId,
          date: ord.date,
          gmv: Number(ord.orderTotalGmv.toFixed(2)),
          paymentMode: ord.paymentMode
        });
      }
    }
  }

  // Scoped Shiprocket records without Shopify commercial match
  let scopedSrWithoutShopifyMatchCount = 0;
  for (const normOrdId of scopedSrByCanonicalOrder.keys()) {
    if (!distinctShopifyOrders.has(normOrdId)) {
      scopedSrWithoutShopifyMatchCount++;
    }
  }

  const logisticsAvailable = useConnectedFulfillment ? Boolean(fulfillment) : scopedShiprocketRows.length > 0 || coversWindow('shiprocket');
  const matchCoveragePct = logisticsAvailable && distinctShopifyOrders.size > 0
    ? Number(((matchedShopifyOrderCount / distinctShopifyOrders.size) * 100).toFixed(1))
    : null;

  // 4. Product & COGS Configuration Health strictly scoped to tenant
  const [products, costHistoryMap] = await Promise.all([
    queryAllAsync('SELECT * FROM products WHERE tenant_id = ? ORDER BY name ASC', [cleanTenantId]),
    getAllCostHistoryGrouped(cleanTenantId)
  ]);
  const productsMissingCogs = products.filter(product => product.landed_cogs == null || !Number.isFinite(Number(product.landed_cogs))).length;
  const cogsCoveragePct = products.length ? Number((100 * (products.length - productsMissingCogs) / products.length).toFixed(1)) : null;
  const productsById = new Map(products.map(product => [product.id, product]));
  const parcelsByOrder = new Map();
  if (fulfillment) {
    const scoped = reconcileFulfillmentActivity(fulfillmentActivity.records, fulfillmentActivity.commerceRows, fulfillmentActivity.filters);
    for (const parcel of scoped.packages) {
      if (!parcel.commerceOrder || !parcel.awb) continue;
      if (!parcelsByOrder.has(parcel.commerceOrder)) parcelsByOrder.set(parcel.commerceOrder, []);
      parcelsByOrder.get(parcel.commerceOrder).push(parcel);
    }
  }

  let productsWithValidGst = 0;
  let productsMissingGst = 0;
  const missingGstProducts = [];

  for (const p of products) {
    if (p.product_gst_slab !== null && !isNaN(Number(p.product_gst_slab))) {
      productsWithValidGst++;
    } else {
      productsMissingGst++;
      missingGstProducts.push({ id: p.id, sku: p.sku, name: p.name });
    }
  }

  // Evaluate delivered lines for COGS & GST completeness
  let deliveredUnitsCount = 0;
  let deliveredUnitsWithCogs = 0;
  let deliveredUnitsMissingCogs = 0;
  let deliveredGrossRevenueWithMissingCogs = 0;
  let deliveredGrossRevenueWithMissingGst = 0;
  let missingDeliveredTax = false;
  let unverifiedTaxableFulfillment = false;
  const deliveredTaxGroups = new Map();
  const missingCogsSkuMap = new Map();

  for (const [normOrdId, ord] of distinctShopifyOrders.entries()) {
    const orderShipments = scopedSrByCanonicalOrder.get(normOrdId) || [];
    const isSingleLine = (ord.lines.length === 1);

    const outcomes = useConnectedFulfillment ? verifyCommerceLineOutcomes(ord.lines, parcelsByOrder.get(normOrdId.toUpperCase()) || []) : null;
    for (const [index, line] of ord.lines.entries()) {
      const lSku = String(line.sku || '').trim().toUpperCase();
      const status = outcomes?.[index] ?? resolveLineShipmentStatus(orderShipments, lSku, isSingleLine).status;
      const gmv = Number(line.total_gmv) || 0;
      if (gmv !== 0 && (status === 'UNKNOWN' || status === 'PARTIAL_OR_AMBIGUOUS_FULFILLMENT' || (!outcomes && !orderShipments.length))) {
        unverifiedTaxableFulfillment = true;
      }

      if (status === 'DELIVERED') {
        const qty = Number(line.quantity) || 1;
        deliveredUnitsCount += qty;

        const skuVersions = (costHistoryMap.get(normalizeSku(lSku) || line.product_id) || [])
          .filter(version => version.product_id === line.product_id);
        const costVer = resolveCostVersion(ord.createdAt || ord.date, skuVersions);

        let unitCogs = null;
        if (costVer && costVer.landed_cogs != null && !isNaN(parseFloat(costVer.landed_cogs))) {
          unitCogs = parseFloat(costVer.landed_cogs);
        }

        if (unitCogs !== null) {
          deliveredUnitsWithCogs += qty;
        } else {
          deliveredUnitsMissingCogs += qty;
          deliveredGrossRevenueWithMissingCogs += gmv;
          missingCogsSkuMap.set(lSku, (missingCogsSkuMap.get(lSku) || 0) + qty);
        }

        const prod = productsById.get(line.product_id);
        const configuredSlab = costVer?.product_gst_slab ?? prod?.product_gst_slab;
        const slab = configuredSlab == null ? null : Number(configuredSlab);
        if (!Number.isFinite(slab) || slab < 0 || slab > 100) {
          deliveredGrossRevenueWithMissingGst += gmv;
          missingDeliveredTax ||= gmv !== 0;
        } else {
          const rate = slab > 1 ? slab / 100 : slab;
          const key = JSON.stringify([line.product_id, rate]);
          const group = deliveredTaxGroups.get(key) ?? { rate, grossPaise: 0 };
          const refund = Math.min(gmv, Math.max(0, Number(line.refunded_amount) || 0));
          group.grossPaise += Math.round((gmv - refund) * 100);
          deliveredTaxGroups.set(key, group);
        }
      }
    }
  }

  // 5. Payment Health
  let codOrderCount = 0;
  let prepaidOrderCount = 0;
  let unknownPaymentOrderCount = 0;
  let unknownPaymentGmv = 0;
  let pgFeeEligibleGmv = 0;
  let hasUnverifiedGatewayGmv = false;

  for (const ord of distinctShopifyOrders.values()) {
    if (ord.pgEligibility === 'UNKNOWN' && ord.orderTotalGmv !== 0) hasUnverifiedGatewayGmv = true;
    if (ord.paymentMode === 'COD') {
      codOrderCount++;
    } else if (ord.paymentMode === 'Prepaid') {
      prepaidOrderCount++;
      if (ord.pgEligibility === 'ELIGIBLE') {
        pgFeeEligibleGmv += ord.orderTotalGmv;
      }
    } else {
      unknownPaymentOrderCount++;
      unknownPaymentGmv += ord.orderTotalGmv;
    }
  }

  // 6. Advertising Health (Meta Ads) strictly scoped by tenant and date
  const metaInsights = await queryAllAsync(
    `SELECT * FROM meta_insights WHERE tenant_id = ? AND date >= ? AND date <= ? ORDER BY date ASC`,
    [cleanTenantId, cleanStart, cleanEnd]
  );
  const advertisingAvailable = metaInsights.length > 0 || coversWindow('meta');

  let rawMetaBaseSpend = 0;
  let attributedMetaBaseSpend = 0;
  let unallocatedMetaBaseSpend = 0;
  let conflictMetaBaseSpend = 0;
  let activeAttributionConflictCount = 0;
  const conflictCampaigns = [];

  const validMetaInsights = deduplicateMetaInsights(metaInsights);
  for (const ins of validMetaInsights) {
    const spend = Number(ins.spend_base) || 0;
    rawMetaBaseSpend += spend;

    const attr = resolveInsightAttribution(ins, products);
    if ((attr.matched || attr.status === 'ATTRIBUTED') && attr.sku) {
      attributedMetaBaseSpend += spend;
    } else if (attr.isConflict || attr.status === 'CONFLICT') {
      conflictMetaBaseSpend += spend;
      activeAttributionConflictCount++;
      if (conflictCampaigns.length < 10) {
        conflictCampaigns.push({
          campaignName: ins.campaign_name,
          adsetName: ins.adset_name,
          spend: Number(spend.toFixed(2)),
          conflictSkus: attr.conflictSkus || []
        });
      }
    } else {
      unallocatedMetaBaseSpend += spend;
    }
  }

  const metaAttributionCoveragePct = rawMetaBaseSpend > 0
    ? Number(((attributedMetaBaseSpend / rawMetaBaseSpend) * 100).toFixed(1))
    : null;

  // 7. Manual Operating Overheads Health strictly scoped to tenant
  const manualCosts = await queryAllAsync(
    'SELECT * FROM manual_costs WHERE tenant_id = ? AND (is_active IS NOT FALSE)',
    [cleanTenantId]
  ).catch(() => []);

  const softDeletedCosts = await queryAllAsync(
    'SELECT COUNT(*) as count FROM manual_costs WHERE tenant_id = ? AND is_active = FALSE',
    [cleanTenantId]
  ).catch(() => [{ count: 0 }]);

  let activeManualCostCount = manualCosts.length;
  let recurringCostCount = 0;
  let oneTimeCostCount = 0;
  let totalProratedBaseOverhead = 0;
  let totalProratedManualItc = 0;
  let missingEvidenceItcCount = 0;

  for (const mc of manualCosts) {
    if (mc.is_recurring) recurringCostCount++;
    else oneTimeCostCount++;

    const prorated = calculateProratedManualCost(manualCostFromRow(mc), cleanStart, cleanEnd);

    // Same amount the P&L deducts: before GST, plus any GST that cannot be claimed.
    totalProratedBaseOverhead += manualCostProfitAmount(prorated);
    totalProratedManualItc += (prorated.eligibleItc || 0);

    if (mc.itc_eligible && (!mc.evidence_url || !String(mc.evidence_url).trim())) {
      missingEvidenceItcCount++;
    }
  }

  // Management estimates require evidence for both the underlying activity and applicable rates.
  const freightIncomplete = !logisticsAvailable || (useConnectedFulfillment
    && hasIncompleteFreightCoverage(fulfillmentSources, fulfillment?.sourcePopulation));
  const estimateInputGst = (amount, ...rates) => {
    if (amount === 0) return 0;
    if (amount == null || rates.some(rate => !Number.isFinite(rate))) return null;
    return Number(rates.reduce((total, rate) => total * rate, amount).toFixed(2));
  };
  const estimatedAdGst = estimateInputGst(advertisingAvailable ? rawMetaBaseSpend : null, financialConfig.defaultAdTaxRate);
  const estimatedPgGst = estimateInputGst(commerceAvailable && !hasUnverifiedGatewayGmv ? pgFeeEligibleGmv : null,
    financialConfig.pgFeeRate, financialConfig.defaultPgTaxRate);
  const estimatedCheckoutGst = estimateInputGst(commerceAvailable ? totalCommercialGmv : null,
    financialConfig.magicCheckoutFeeRate, financialConfig.defaultPgTaxRate);
  const sourceSupportedCourierGst = freightIncomplete || missingCourierGst ? null : Number(scopedCourierGst.toFixed(2));
  // Meta GST is shown on its own: there is no verified invoice to claim it, and the P&L keeps it as a cost.
  const credits = [sourceSupportedCourierGst, totalProratedManualItc, estimatedPgGst, estimatedCheckoutGst];
  const provisionalManagementItc = credits.every(Number.isFinite)
    ? Number(credits.reduce((total, value) => total + value, 0).toFixed(2)) : null;

  const hasOutputEvidence = commerceAvailable && (distinctShopifyOrders.size === 0
    || (logisticsAvailable && !unverifiedTaxableFulfillment && !missingDeliveredTax));
  const estimatedOutputGst = hasOutputEvidence ? [...deliveredTaxGroups.values()]
    .reduce((paise, { grossPaise, rate }) => paise + grossPaise - Math.round(grossPaise / (1 + rate)), 0) / 100 : null;
  const netGst = estimatedOutputGst == null || provisionalManagementItc == null
    ? null : Number((estimatedOutputGst - provisionalManagementItc).toFixed(2));

  // 9. Deterministic Financial Readiness Evaluation & Blocker/Warning Generation
  const blockers = [];
  const warnings = [];

  if (!commerceAvailable) {
    warnings.push({
      code: 'COMMERCE_DATA_UNAVAILABLE', severity: 'WARNING', title: 'Shopify Order Data Unavailable',
      explanation: 'There are no imported orders or verified Shopify coverage for this period.',
      sourceSystem: 'Shopify Admin API', targetLink: '/connections'
    });
  }

  // Blocker checks
  if (deliveredGrossRevenueWithMissingCogs > 0) {
    blockers.push({
      code: 'MISSING_HISTORICAL_COGS',
      severity: 'BLOCKER',
      title: 'Missing Historical Landed COGS',
      explanation: `${deliveredUnitsMissingCogs} delivered units (₹${deliveredGrossRevenueWithMissingCogs.toFixed(2)} revenue) lack effective historical COGS in product_cost_history.`,
      affectedCount: deliveredUnitsMissingCogs,
      affectedAmount: Number(deliveredGrossRevenueWithMissingCogs.toFixed(2)),
      recommendedAction: 'Add effective-dated cost versions in the Product Cost Management ledger.',
      sourceSystem: 'LOOMA Product Catalog',
      targetLink: '/products'
    });
  }

  if (deliveredGrossRevenueWithMissingGst > 0) {
    blockers.push({
      code: 'MISSING_GST_CONFIGURATION',
      severity: 'BLOCKER',
      title: 'Missing Product GST Slab Configuration',
      explanation: `Products generating ₹${deliveredGrossRevenueWithMissingGst.toFixed(2)} delivered revenue have no GST slab configured.`,
      affectedCount: productsMissingGst,
      affectedAmount: Number(deliveredGrossRevenueWithMissingGst.toFixed(2)),
      recommendedAction: 'Assign 3%, 5%, or 18% GST slab to all active SKUs in the catalog.',
      sourceSystem: 'LOOMA Product Catalog',
      targetLink: '/products'
    });
  }

  // Warning checks
  if (unallocatedMetaBaseSpend > 0) {
    warnings.push({
      code: 'META_UNALLOCATED_SPEND',
      severity: 'WARNING',
      title: 'Unallocated Meta Advertising Spend',
      explanation: `₹${unallocatedMetaBaseSpend.toFixed(2)} base ad spend could not be attributed to any catalog SKU.`,
      affectedCount: null,
      affectedAmount: Number(unallocatedMetaBaseSpend.toFixed(2)),
      recommendedAction: 'Create SKU matching rules or campaign naming conventions in Ads Attribution.',
      sourceSystem: 'Meta Marketing API',
      targetLink: '/attribution'
    });
  }

  if (conflictMetaBaseSpend > 0) {
    warnings.push({
      code: 'META_ATTRIBUTION_CONFLICT',
      severity: 'WARNING',
      title: 'Meta Campaign Attribution Conflicts',
      explanation: `${activeAttributionConflictCount} ad sets (₹${conflictMetaBaseSpend.toFixed(2)} spend) matched multiple conflicting product rules.`,
      affectedCount: activeAttributionConflictCount,
      affectedAmount: Number(conflictMetaBaseSpend.toFixed(2)),
      recommendedAction: 'Resolve ambiguous campaign keywords to target a single primary SKU.',
      sourceSystem: 'Meta Marketing API',
      targetLink: '/attribution'
    });
  }

  const fulfillmentUnmatchedOrders = useConnectedFulfillment ? fulfillment?.shopifyReconciliation.unmatchedShopifyOrders : unmatchedShopifyOrderCount;
  if (fulfillmentUnmatchedOrders > 0) {
    warnings.push({
      code: 'FULFILLMENT_MATCH_GAP',
      severity: 'WARNING',
      title: 'Shopify Orders Without a Fulfillment Match',
      explanation: `${fulfillmentUnmatchedOrders} commercial orders have no shipment match in the available fulfillment data.`,
      affectedCount: fulfillmentUnmatchedOrders,
      affectedAmount: null,
      recommendedAction: 'Check the channel and pickup scope of each connected fulfillment service.',
      sourceSystem: 'Fulfillment Truth',
      targetLink: '/connections'
    });
  }

  if (unknownPaymentOrderCount > 0) {
    warnings.push({
      code: 'UNKNOWN_PAYMENT_MODE',
      severity: 'WARNING',
      title: 'Unresolved Payment Modes',
      explanation: `${unknownPaymentOrderCount} orders (₹${unknownPaymentGmv.toFixed(2)} GMV) have unknown gateway tags.`,
      affectedCount: unknownPaymentOrderCount,
      affectedAmount: Number(unknownPaymentGmv.toFixed(2)),
      recommendedAction: 'Verify payment gateway names in Shopify settings.',
      sourceSystem: 'Shopify Commercial',
      targetLink: '/overview'
    });
  }

  if (blankSkuLineCount > 0) {
    warnings.push({
      code: 'BLANK_SKU_LINES',
      severity: 'WARNING',
      title: 'Blank SKU Order Lines',
      explanation: `${blankSkuLineCount} order lines have empty SKU identifiers in Shopify.`,
      affectedCount: blankSkuLineCount,
      affectedAmount: null,
      recommendedAction: 'Assign SKUs to all custom or line items in Shopify admin.',
      sourceSystem: 'Shopify Commercial',
      targetLink: '/products'
    });
  }

  if (freightIncomplete) {
    warnings.push({
      code: 'FULFILLMENT_FREIGHT_PENDING',
      severity: 'WARNING',
      title: 'Courier Charge Coverage Incomplete',
      explanation: 'The connected fulfillment data does not provide a verified total for billed courier charges.',
      affectedAmount: null,
      sourceSystem: 'Fulfillment Truth',
      targetLink: '/shiprocket'
    });
  }

  if (commerceAvailable && !freightIncomplete && netGst == null) {
    warnings.push({
      code: 'GST_ESTIMATE_INCOMPLETE', severity: 'WARNING', title: 'GST Estimate Incomplete',
      explanation: 'The period is missing verified delivery outcomes, configured tax rates, or the evidence needed to estimate input tax credits.',
      sourceSystem: 'LOOMA Tax Reconciliation Layer'
    });
  }

  // Determine Overall Financial Readiness Status
  let overallStatus = 'HEALTHY';
  if (blockers.length > 0) {
    overallStatus = 'BLOCKED';
  } else if (warnings.length > 0) {
    overallStatus = 'ATTENTION_REQUIRED';
  }

  return {
    tenantId: cleanTenantId,
    window: {
      startDate: cleanStart,
      endDate: cleanEnd,
      timezone
    },
    overallStatus,
    summary: {
      blockerCount: blockers.length,
      warningCount: warnings.length,
      isFinancialReady: blockers.length === 0 && commerceAvailable && !freightIncomplete && netGst != null
    },
    blockers,
    warnings,
    commerce: {
      provider: 'Shopify',
      available: commerceAvailable,
      distinctOrders: commerceAvailable ? distinctShopifyOrders.size : null,
      orderLines: commerceAvailable ? totalOrderLines : null,
      units: commerceAvailable ? totalCommercialUnits : null,
      gmv: commerceAvailable ? Number(totalCommercialGmv.toFixed(2)) : null,
      blankSkuLineCount,
      missingSkuLines: missingSkuLines.slice(0, 10)
    },
    logistics: {
      ...(useConnectedFulfillment ? { connectedSources: fulfillmentSources, activity: fulfillment } : {}),
      provider: useConnectedFulfillment ? 'Fulfillment Truth' : 'Shiprocket',
      available: logisticsAvailable,
      rawRecordsCount: rawShiprocketRows.length,
      foreignRecordsExcludedCount: foreignShiprocketCount,
      scopedDistinctOrdersCount: scopedSrByCanonicalOrder.size,
      scopedShipmentsCount: scopedShiprocketRows.length,
      distinctAwbsCount: scopedSrAwbs.size,
      matchedShopifyOrdersCount: matchedShopifyOrderCount,
      unmatchedShopifyOrdersCount: unmatchedShopifyOrderCount,
      scopedSrWithoutShopifyMatchCount,
      matchCoveragePct,
      breakdown: {
        delivered: deliveredCount,
        rto: rtoCount,
        inTransit: inTransitCount,
        activeNdr: activeNdrCount,
        awaitingDispatch: awaitingDispatchCount
      },
      financials: {
        totalCourierDeductions: freightIncomplete ? null : Number(scopedTotalDeductions.toFixed(2)),
        courierGst: freightIncomplete ? null : Number(scopedCourierGst.toFixed(2)),
        baseFreight: freightIncomplete ? null : Number(Math.max(0, scopedTotalDeductions - scopedCourierGst).toFixed(2)),
        ...(useConnectedFulfillment ? {
          coverageIncomplete: freightIncomplete,
          verifiedPartialDeductions: freightIncomplete ? fulfillment?.sourcePopulation.totalFreight ?? null : null
        } : {})
      },
      unmatchedSample: unmatchedShopifyOrders
    },
    products: {
      totalCatalogProducts: products.length,
      productsMissingCogs,
      cogsCoveragePct,
      productsWithValidGst,
      productsMissingGst,
      missingGstProducts: missingGstProducts.slice(0, 10),
      deliveredUnitsCount: logisticsAvailable && commerceAvailable ? deliveredUnitsCount : null,
      deliveredUnitsWithCogs: logisticsAvailable && commerceAvailable ? deliveredUnitsWithCogs : null,
      deliveredUnitsMissingCogs: logisticsAvailable && commerceAvailable ? deliveredUnitsMissingCogs : null,
      deliveredGrossRevenueWithMissingCogs: Number(deliveredGrossRevenueWithMissingCogs.toFixed(2)),
      missingCogsSkus: Array.from(missingCogsSkuMap.entries()).map(([sku, units]) => ({ sku, units }))
    },
    payments: {
      available: commerceAvailable,
      codOrders: commerceAvailable ? codOrderCount : null,
      prepaidOrders: commerceAvailable ? prepaidOrderCount : null,
      unknownPaymentOrders: commerceAvailable ? unknownPaymentOrderCount : null,
      unknownPaymentGmv: commerceAvailable ? Number(unknownPaymentGmv.toFixed(2)) : null,
      pgFeeEligibleGmv: commerceAvailable ? Number(pgFeeEligibleGmv.toFixed(2)) : null
    },
    advertising: {
      provider: 'Meta Ads',
      available: advertisingAvailable,
      rawBaseSpend: advertisingAvailable ? Number(rawMetaBaseSpend.toFixed(2)) : null,
      attributedBaseSpend: advertisingAvailable ? Number(attributedMetaBaseSpend.toFixed(2)) : null,
      unallocatedBaseSpend: advertisingAvailable ? Number(unallocatedMetaBaseSpend.toFixed(2)) : null,
      conflictBaseSpend: Number(conflictMetaBaseSpend.toFixed(2)),
      attributionCoveragePct: metaAttributionCoveragePct,
      activeConflictCount: activeAttributionConflictCount,
      conflictSample: conflictCampaigns
    },
    overheads: {
      activeCostsCount: activeManualCostCount,
      recurringCostCount,
      oneTimeCostCount,
      softDeletedCount: softDeletedCosts[0]?.count || 0,
      totalProratedBaseOverhead: Number(totalProratedBaseOverhead.toFixed(2)),
      totalProratedManualItc: Number(totalProratedManualItc.toFixed(2)),
      missingEvidenceItcCount
    },
    gst: {
      provisionalManagement: {
        sourceSupportedCourierGst,
        invoiceSupportedManualGst: Number(totalProratedManualItc.toFixed(2)),
        estimatedAdGst,
        estimatedPgGst,
        estimatedCheckoutGst,
        totalProvisionalManagementItc: provisionalManagementItc,
        estimatedOutputGst,
        estimatedNetGstPayable: netGst == null ? null : Math.max(0, netGst),
        gstCreditCarryForward: netGst == null ? null : Math.max(0, -netGst)
      },
      statutory: {
        statutoryClaimableItc: null,
        statutoryNetGstPayable: null,
        status: 'NOT_YET_AVAILABLE',
        reason: 'GSTR-2B statutory reconciliation not connected'
      }
    },
    connections: connectionRows,
    recentSyncRuns: syncRunRows
  };
}

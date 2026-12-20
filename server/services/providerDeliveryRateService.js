import { queryAllAsync } from '../db/database.js';
import { getKolkataTodayString } from '../utils/dateResolver.js';
import { readFulfillmentActivity, reconcileFulfillmentActivity } from './fulfillmentReadService.js';

const percentage = (count, total) => total ? Number((100 * count / total).toFixed(1)) : null;
const skuKey = value => String(value || '').trim().toUpperCase();

const statusFields = {
  NEW: 'unfulfilled', PICKUP_PENDING: 'pickupPending', IN_TRANSIT: 'inTransit',
  ACTIVE_NDR: 'ndr', DELIVERED: 'delivered', ACTIVE_RTO: 'activeRto',
  FINAL_RTO: 'finalRto', LOST: 'lost', CANCELLED: 'cancelled', UNKNOWN: 'unknown'
};

function summarizeOrders(orders) {
  const pipeline = Object.fromEntries(Object.values(statusFields).map(key => [key, 0]));
  const cod = { orders: 0, delivered: 0, rto: 0, finalRto: 0, ndr: 0 };
  const prepaid = { orders: 0, delivered: 0, rto: 0, finalRto: 0, ndr: 0 };
  for (const order of orders) {
    const field = statusFields[order.status] || 'unknown';
    pipeline[field]++;
    const group = order.payment === 'COD' ? cod : order.payment === 'Prepaid' ? prepaid : null;
    if (!group) continue;
    group.orders++;
    if (field === 'delivered') group.delivered++;
    if (field === 'activeRto' || field === 'finalRto') group.rto++;
    if (field === 'finalRto') group.finalRto++;
    if (field === 'ndr') group.ndr++;
  }
  for (const group of [cod, prepaid]) {
    group.eligible = group.delivered + group.rto;
    group.deliveryRate = percentage(group.delivered, group.eligible);
    group.expectedDelivered = group.delivered;
  }
  pipeline.rto = pipeline.activeRto + pipeline.finalRto;
  pipeline.returned = pipeline.finalRto;
  pipeline.exception = pipeline.lost;
  pipeline.activeNdr = pipeline.ndr;
  pipeline.new = pipeline.unfulfilled;
  pipeline.total = orders.length;
  const eligible = pipeline.delivered + pipeline.rto;
  const blended = {
    eligible, deliveryRate: percentage(pipeline.delivered, eligible),
    orders: pipeline.total, delivered: pipeline.delivered, rto: pipeline.rto, finalRto: pipeline.finalRto, ndr: pipeline.ndr,
    expectedDelivered: pipeline.delivered
  };
  return { pipeline, cod, prepaid, blended };
}

function productOrders(orders, packages) {
  const parcelStatesByProduct = new Map();
  for (const parcel of packages) {
    for (const product of parcel.explicitProducts ?? []) {
      const key = JSON.stringify([parcel.orderKey, product.sku]);
      if (!parcelStatesByProduct.has(key)) parcelStatesByProduct.set(key, new Set());
      const states = parcelStatesByProduct.get(key);
      const terminalWithoutTracking = !parcel.awb && ['DELIVERED', 'FINAL_RTO'].includes(parcel.status);
      states.add(product.ambiguous || terminalWithoutTracking ? 'UNKNOWN' : parcel.status);
    }
  }

  const groups = new Map();
  for (const order of orders) {
    const seen = new Set();
    for (const product of order.products) {
      const sku = skuKey(product.sku);
      if (!sku || seen.has(sku)) continue;
      seen.add(sku);
      if (!groups.has(sku)) groups.set(sku, { sku, name: product.name, orders: [] });
      const states = parcelStatesByProduct.get(JSON.stringify([order.orderKey, sku]));
      const active = ['ACTIVE_NDR', 'ACTIVE_RTO', 'IN_TRANSIT', 'PICKUP_PENDING', 'NEW'].find(status => states?.has(status));
      const status = states?.size === 1 ? states.values().next().value : active ?? 'UNKNOWN';
      groups.get(sku).orders.push({ ...order, status });
    }
  }
  return groups;
}

export function summarizeProviderNdr(packages) {
  let deliveredCases = 0;
  let finalRtoCases = 0;
  let activeUnresolvedCases = 0;
  let missingOutcomeEvidence = 0;
  for (const item of packages) {
    if (!item.awb) continue;
    if (!item.firstNdrAt) {
      // Without NDR event times, a recorded failed attempt is resolved by the parcel's current outcome.
      if (item.hadNdr && item.status === 'DELIVERED') deliveredCases++;
      else if (item.hadNdr && ['ACTIVE_RTO', 'FINAL_RTO'].includes(item.status)) finalRtoCases++;
      else if (item.hadNdr || item.status === 'ACTIVE_NDR') activeUnresolvedCases++;
      continue;
    }
    if (item.status === 'DELIVERED' && item.deliveredAt > item.firstNdrAt) deliveredCases++;
    else if (item.status === 'FINAL_RTO' && item.returnedAt > item.firstNdrAt) finalRtoCases++;
    else if (['DELIVERED', 'FINAL_RTO'].includes(item.status)) missingOutcomeEvidence++;
    else activeUnresolvedCases++;
  }
  const resolvedCases = deliveredCases + finalRtoCases;
  const autoRatePct = percentage(deliveredCases, resolvedCases);
  return {
    mode: 'AUTO', deliveredCases, finalRtoCases, activeUnresolvedCases, missingOutcomeEvidence,
    totalNdrCases: resolvedCases + activeUnresolvedCases + missingOutcomeEvidence,
    failedAttemptCases: resolvedCases, resolvedCases, autoRatePct, activeRatePct: autoRatePct,
    activeRate: resolvedCases ? deliveredCases / resolvedCases : null, hasSufficientData: resolvedCases > 0
  };
}

function describeGroup(group) {
  return {
    mode: 'AUTO', state: group.deliveryRate === null ? 'INSUFFICIENT_DATA' : 'AUTO_VERIFIED',
    provenance: 'DYNAMIC_LOGISTICS', deliveryRate: group.deliveryRate,
    canonicalDeliveryRate: group.deliveryRate, activeDeliveryRate: group.deliveryRate,
    ordersCount: group.orders, eligibleOrders: group.eligible, deliveredOrders: group.delivered,
    rtoOrders: group.rto, finalRtoOrders: group.finalRto, activeNdrOrders: group.ndr
  };
}

export function buildProviderDeliveryRates({ scopedOrders, packages }, catalog = []) {
  const catalogBySku = new Map();
  for (const item of catalog) {
    const key = skuKey(item.sku);
    if (!key) continue;
    if (!catalogBySku.has(key)) catalogBySku.set(key, []);
    catalogBySku.get(key).push(item);
  }
  const products = [...productOrders(scopedOrders, packages).values()].map(group => {
    const { pipeline, cod, prepaid, blended } = summarizeOrders(group.orders);
    const variants = catalogBySku.get(group.sku) || [];
    const product = variants[0];
    const matchedOrders = group.orders.filter(order => order.commerceOrder).length;
    return {
      productId: product?.id || null, shopifyProductId: product?.shopify_product_id || null,
      productName: product?.name || group.name || group.sku, sku: group.sku,
      imageUrl: product?.image_url || product?.featured_image_url || null,
      variantCount: variants.length,
      variants: variants.map(variant => ({ id: variant.id, variantId: variant.variant_id, variantTitle: variant.variant_title })),
      totalOrders: pipeline.total, terminalOrders: blended.eligible,
      deliveredOrders: pipeline.delivered, finalRtoOrders: pipeline.finalRto, activeNdrOrders: pipeline.ndr,
      shopifyOrderMix: {
        totalOrders: pipeline.total, codOrders: cod.orders, prepaidOrders: prepaid.orders,
        unknownOrders: pipeline.total - cod.orders - prepaid.orders,
        codPct: percentage(cod.orders, pipeline.total), prepaidPct: percentage(prepaid.orders, pipeline.total)
      },
      logisticsMatching: { matchedOrders, unmatchedOrders: pipeline.total - matchedOrders, totalLogisticsRecords: pipeline.total },
      pipelineBreakdown: pipeline, statusBreakdown: pipeline,
      codCalculation: cod, prepaidCalculation: prepaid, blendedCalculation: blended,
      codDeliveryRate: cod.deliveryRate, prepaidDeliveryRate: prepaid.deliveryRate, blendedDeliveryRate: blended.deliveryRate,
      canonicalDeliveryRate: blended.deliveryRate, cod: describeGroup(cod), prepaid: describeGroup(prepaid),
      blended: { ...describeGroup(blended), totalOrders: pipeline.total }
    };
  });
  const { pipeline, cod, prepaid, blended } = summarizeOrders(scopedOrders);
  const matchedOrders = scopedOrders.filter(order => order.commerceOrder).length;
  const ndrStats = summarizeProviderNdr(packages);
  const productMap = new Map();
  for (const item of products) {
    productMap.set(item.sku, item);
    if (item.productId) productMap.set(String(item.productId), item);
    for (const variant of item.variants) {
      if (variant.id) productMap.set(String(variant.id), item);
      if (variant.variantId) productMap.set(String(variant.variantId), item);
    }
  }
  return {
    products, productMap, totalCount: products.length, autoCount: products.length, manualCount: 0,
    counts: { activeShopifyVariants: catalog.length, distinctLogisticsSkus: products.length },
    portfolioStats: {
      ...pipeline, totalShopifyOrders: pipeline.total, totalMatchedOrders: matchedOrders,
      totalUnmatchedOrders: pipeline.total - matchedOrders, totalLogisticsRecords: pipeline.total,
      cod, prepaid, blended
    },
    statusSummary: pipeline, ndrStats, ndrRecoveryStats: ndrStats, ndrAssumption: ndrStats.activeRate
  };
}

export function projectScopedDelivery({ rates, codGmv, codUnits, prepaidUnits, orders }) {
  const applyRate = (value, rate) => value === 0 ? 0 : Number.isFinite(rate) ? value * rate / 100 : null;
  const codRevenue = applyRate(codGmv, rates?.cod?.canonicalDeliveryRate);
  const codDelivered = applyRate(codUnits, rates?.cod?.canonicalDeliveryRate);
  const prepaidDelivered = applyRate(prepaidUnits, rates?.prepaid?.canonicalDeliveryRate);
  const delivered = applyRate(orders, rates?.blended?.canonicalDeliveryRate);
  const deliveredOrders = delivered == null ? null : Math.round(delivered);

  return {
    codRevenue: codRevenue == null ? null : Number(codRevenue.toFixed(2)),
    deliveredUnits: codDelivered == null || prepaidDelivered == null ? null : Number((codDelivered + prepaidDelivered).toFixed(1)),
    deliveredOrders,
    rtoOrders: deliveredOrders == null ? null : Math.max(0, orders - deliveredOrders)
  };
}

export async function getProviderDeliveryRates(selection) {
  const activity = await readFulfillmentActivity({ ...selection, preserveLegacy: true });
  if (activity.legacy) return activity;
  const cohort = reconcileFulfillmentActivity(activity.records, activity.commerceRows, activity.filters);
  const catalog = await queryAllAsync(
    "SELECT id, name, sku, shopify_product_id, variant_id, variant_title, image_url, featured_image_url FROM products WHERE tenant_id = ? AND status = 'active'",
    [selection.tenantId]
  );
  return {
    ...buildProviderDeliveryRates(cohort, catalog), coverage: activity.coverage,
    scopeRequired: activity.scopeRequired, dateRange: activity.range, source: selection.provider
  };
}

function describeMonth(month, orders) {
  const { pipeline, cod, prepaid, blended } = summarizeOrders(orders);
  return {
    month, isCurrentMonth: month === getKolkataTodayString().slice(0, 7), status: 'OBSERVED',
    totalOrders: pipeline.total, placedOrders: pipeline.total,
    codOrders: cod.orders, prepaidOrders: prepaid.orders, codRate: cod.deliveryRate,
    prepaidRate: prepaid.deliveryRate, blendedDeliveryRate: blended.deliveryRate, totalGmv: null
  };
}

export function buildObservedDeliveryHistory({ scopedOrders, packages }, sku) {
  const months = new Map();
  for (const order of scopedOrders) {
    const month = order.date.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(order);
  }
  const portfolioHistory = [];
  const productBlendedHistory = [];
  for (const [month, orders] of months) portfolioHistory.push(describeMonth(month, orders));
  for (const group of productOrders(scopedOrders, packages).values()) {
    if (sku && group.sku !== skuKey(sku)) continue;
    const orderMonths = new Map();
    for (const order of group.orders) {
      const month = order.date.slice(0, 7);
      if (!orderMonths.has(month)) orderMonths.set(month, []);
      orderMonths.get(month).push(order);
    }
    for (const [month, orders] of orderMonths) {
      productBlendedHistory.push({ ...describeMonth(month, orders), sku: group.sku });
    }
  }
  return { portfolioHistory, productBlendedHistory };
}

export async function getProviderDeliveryHistory({ tenantId, provider, sku, productId, paymentMode }) {
  const activity = await readFulfillmentActivity({
    tenantId, provider, preset: 'maximum', productId: sku || productId, paymentMode, preserveLegacy: true
  });
  if (activity.legacy) return activity;
  const cohort = reconcileFulfillmentActivity(activity.records, activity.commerceRows, activity.filters);
  return {
    ...buildObservedDeliveryHistory(cohort, sku), coverage: activity.coverage, snapshotMode: 'OBSERVED'
  };
}

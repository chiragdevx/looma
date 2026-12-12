/**
 * Canonical Adapter for Shiprocket Logistics Intelligence
 */
export function normalizeShiprocketIntelligenceResponse(apiData) {
  if (!apiData) return null;
  const kpis = apiData.kpis || {};
  const src = apiData.sourcePopulation || {};
  const rec = apiData.shopifyReconciliation || {};
  const recBreakdown = rec.breakdown || kpis.reconciliationBreakdown || {};
  
  const scopedOrders = parseInt(src.scopedOrders ?? kpis.scopedOrders ?? 0, 10);
  const shipments = parseInt(src.shipments ?? kpis.shipments ?? kpis.totalShipments ?? 0, 10);
  const distinctAwbs = parseInt(src.distinctAwbs ?? kpis.distinctAwbs ?? 0, 10);
  const deliveredOrders = parseInt(src.deliveredOrders ?? kpis.deliveredOrders ?? kpis.delivered ?? 0, 10);
  const inTransit = parseInt(src.inTransitOrders ?? kpis.inTransitOrders ?? kpis.inTransit ?? 0, 10);
  const ndr = parseInt(src.ndrOrders ?? kpis.ndrOrders ?? kpis.ndr ?? 0, 10);
  const pickupPending = parseInt(src.pickupPending ?? kpis.pickupPending ?? 0, 10);
  const awaitingDispatch = parseInt(src.awaitingDispatchOrders ?? kpis.awaitingDispatchOrders ?? kpis.awaitingDispatch ?? 0, 10);
  const rto = parseInt(src.rtoOrders ?? kpis.rtoOrders ?? kpis.rto ?? kpis.rtoDelivered ?? 0, 10);
  const cancelled = parseInt(src.cancelledOrders ?? kpis.cancelledOrders ?? kpis.cancelled ?? 0, 10);
  const unknown = parseInt(src.unknownOrders ?? kpis.unknownOrders ?? kpis.unknown ?? 0, 10);
  const inTransitAndNdr = inTransit + ndr;

  const deliveryRate = Number(src.deliveryRate ?? kpis.deliveryRate ?? 0);
  const rtoRate = Number(src.rtoRate ?? kpis.rtoRate ?? 0);

  const forwardFreight = Number(src.forwardFreight ?? kpis.forwardFreight ?? 0);
  const rtoFreight = Number(src.rtoFreight ?? kpis.rtoFreight ?? 0);
  const courierGst = Number(src.courierGst ?? kpis.courierGst ?? kpis.gst ?? 0);
  const codCharges = Number(src.codCharges ?? kpis.codCharges ?? 0);
  const baseFreight = Number(src.baseFreight ?? kpis.baseFreight ?? (forwardFreight + rtoFreight));
  const gst = Number(src.gst ?? kpis.gst ?? courierGst);
  const totalFreight = Number(src.totalFreight ?? kpis.totalFreight ?? (baseFreight + gst + codCharges));
  const avgFreightPerDelivered = Number(src.avgFreightPerDelivered ?? kpis.avgFreightPerDelivered ?? (deliveredOrders > 0 ? (totalFreight / deliveredOrders) : 0));

  const shopifyPlacedOrders = parseInt(rec.shopifyPlacedOrders ?? src.shopifyTotalPlacedOrders ?? kpis.shopifyPlacedOrders ?? 0, 10);
  const matchedShopifyOrders = parseInt(rec.matchedShopifyOrders ?? src.shopifyMatchedInPeriod ?? kpis.matchedShopifyOrders ?? 0, 10);
  const unmatchedShopifyOrders = parseInt(rec.unmatchedShopifyOrders ?? kpis.unmatchedShopifyOrders ?? 0, 10);
  const scopedSrOrdersWithShopifyMatch = parseInt(rec.scopedSrOrdersWithShopifyMatch ?? kpis.scopedSrOrdersWithShopifyMatch ?? matchedShopifyOrders, 10);
  const scopedSrOrdersWithoutShopifyMatch = parseInt(rec.scopedSrOrdersWithoutShopifyMatch ?? kpis.scopedSrOrdersWithoutShopifyMatch ?? 0, 10);
  const customOrders = parseInt(recBreakdown.customOrders ?? 0, 10);
  const whatsappOrders = parseInt(recBreakdown.whatsappOrders ?? 0, 10);
  const otherUnmatchedOrders = parseInt(recBreakdown.otherUnmatchedOrders ?? 0, 10);

  return {
    scopedOrders,
    shipments,
    totalShipments: shipments,
    distinctAwbs,
    deliveredOrders,
    delivered: deliveredOrders,
    inTransit,
    inTransitOrders: inTransit,
    ndr,
    ndrOrders: ndr,
    pickupPending,
    awaitingDispatch,
    awaitingDispatchOrders: awaitingDispatch,
    rto,
    rtoOrders: rto,
    cancelled,
    cancelledOrders: cancelled,
    unknown,
    unknownOrders: unknown,
    inTransitAndNdr,
    deliveryRate,
    rtoRate,
    forwardFreight,
    rtoFreight,
    courierGst,
    codCharges,
    baseFreight,
    gst,
    totalFreight,
    avgFreightPerDelivered,
    shopifyPlacedOrders,
    matchedShopifyOrders,
    unmatchedShopifyOrders,
    scopedSrOrdersWithShopifyMatch,
    scopedSrOrdersWithoutShopifyMatch,
    customOrders,
    whatsappOrders,
    otherUnmatchedOrders,
    statusDistribution: Array.isArray(apiData.statusDistribution) ? apiData.statusDistribution : [],
    productDelivery: Array.isArray(apiData.productDelivery) ? apiData.productDelivery : [],
    cohorts: Array.isArray(apiData.cohorts) ? apiData.cohorts : [],
    stateBreakdown: Array.isArray(apiData.stateBreakdown) ? apiData.stateBreakdown : [],
    freightBreakdown: apiData.freightBreakdown || {},
    allTimeSnapshot: apiData.allTimeSnapshot || null,
    courierScorecard: Array.isArray(apiData.courierScorecard) ? apiData.courierScorecard : [],
    courierRankings: apiData.courierRankings || { bestDelivery: [], fastest: [], lowestRto: [] }
  };
}

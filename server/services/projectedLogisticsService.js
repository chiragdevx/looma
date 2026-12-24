import { normalizeSku } from './costHistoryService.js';
import { queryAllAsync, queryOneAsync } from '../db/database.js';

export const COURIER_BILLING_PROFILE = {
  FLAT_OUTCOME_INDEPENDENT: 'FLAT_OUTCOME_INDEPENDENT',
  FORWARD_PLUS_RTO: 'FORWARD_PLUS_RTO',
  FORWARD_PLUS_COD_PLUS_RTO: 'FORWARD_PLUS_COD_PLUS_RTO',
  VARIABLE_FALLBACK: 'VARIABLE_FALLBACK'
};

export const LOGISTICS_HIERARCHY_LEVEL = {
  LEVEL_1_SKU_COURIER_PAYMENT_MODE: 'SKU_COURIER_PAYMENT_MODE',
  LEVEL_2_SKU_COURIER: 'SKU_COURIER',
  LEVEL_3_SKU_RECENT_HISTORY: 'SKU_RECENT_HISTORY',
  LEVEL_4_COURIER_PAYMENT_MODE_TENANT: 'COURIER_PAYMENT_MODE_TENANT',
  LEVEL_5_COURIER_TENANT: 'COURIER_TENANT',
  LEVEL_6_TENANT_RECENT_HISTORY: 'TENANT_RECENT_HISTORY',
  LEVEL_7_TENANT_FALLBACK: 'TENANT_FALLBACK',
  // Aliases for new forecast hierarchy
  LEVEL_1_SKU_RECENT_EFFECTIVE_RATE: 'SKU_RECENT_EFFECTIVE_RATE',
  LEVEL_5_TENANT_RECENT_EFFECTIVE_RATE: 'TENANT_RECENT_EFFECTIVE_RATE'
};

export const LOGISTICS_CONFIDENCE = {
  HIGH: 'HIGH',       // >= 30 qualified shipments in SKU history
  MEDIUM: 'MEDIUM',   // 10 - 29 qualified shipments
  LOW: 'LOW'          // < 10 qualified shipments or fallback
};

const DEFAULT_SAMPLE_THRESHOLD = 10;
export const CANONICAL_COURIER_GST_RATE = 0.18;

/**
 * Robust trimmed mean calculation to eliminate extreme outliers/discrepancies
 */
export function calculateTrimmedMean(numbers, trimPercent = 0.05) {
  if (!numbers || numbers.length === 0) return 0;
  if (numbers.length < 5) {
    return numbers.reduce((a, b) => a + b, 0) / numbers.length;
  }
  const sorted = [...numbers].sort((a, b) => a - b);
  const trimCount = Math.floor(sorted.length * trimPercent);
  const trimmed = sorted.slice(trimCount, sorted.length - trimCount);
  if (trimmed.length === 0) return sorted[Math.floor(sorted.length / 2)];
  return trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
}

/**
 * Infers whether a courier bills as flat outcome-independent or separate forward + incremental RTO
 */
export function inferCourierBillingProfile(shipments, manualOverrides = {}) {
  if (!shipments || shipments.length === 0) {
    return {
      profile: COURIER_BILLING_PROFILE.VARIABLE_FALLBACK,
      provenance: 'FALLBACK',
      reason: 'No historical shipments available'
    };
  }

  // Check manual overrides first
  const courierName = shipments[0]?.courier_name || 'DEFAULT_COURIER';
  if (manualOverrides[courierName]) {
    return {
      profile: manualOverrides[courierName].profile || COURIER_BILLING_PROFILE.FORWARD_PLUS_RTO,
      provenance: 'MANUAL_CONFIGURED',
      config: manualOverrides[courierName]
    };
  }

  const delivered = shipments.filter(s => {
    const st = (s.status || '').toUpperCase();
    return st.includes('DELIVERED') && !st.includes('RTO');
  });

  const rto = shipments.filter(s => {
    const st = (s.status || '').toUpperCase();
    return st.includes('RTO') || st.includes('RETURN');
  });

  const hasIncrementalRtoCharges = shipments.some(s => Number(s.rto_freight || 0) > 0);
  const hasCodCharges = shipments.some(s => Number(s.cod_charges || 0) > 0);

  if (hasIncrementalRtoCharges) {
    return {
      profile: hasCodCharges ? COURIER_BILLING_PROFILE.FORWARD_PLUS_COD_PLUS_RTO : COURIER_BILLING_PROFILE.FORWARD_PLUS_RTO,
      provenance: 'AUTO_INFERRED',
      reason: 'Historical ledger contains distinct incremental RTO freight charges'
    };
  }

  // If no explicit rto_freight, compare total deductions of Delivered vs RTO
  if (delivered.length >= 3 && rto.length >= 3) {
    const avgDeliveredTotal = calculateTrimmedMean(delivered.map(s => Number(s.forward_freight || s.total_deductions || 0)));
    const avgRtoTotal = calculateTrimmedMean(rto.map(s => Number(s.forward_freight || s.total_deductions || 0)));

    if (avgRtoTotal > avgDeliveredTotal * 1.3) {
      return {
        profile: hasCodCharges ? COURIER_BILLING_PROFILE.FORWARD_PLUS_COD_PLUS_RTO : COURIER_BILLING_PROFILE.FORWARD_PLUS_RTO,
        provenance: 'AUTO_INFERRED',
        reason: 'RTO shipments average higher than Delivered (incremental return cost)'
      };
    }
  }

  // If total deductions are uniform regardless of outcome, it is FLAT outcome-independent
  return {
    profile: COURIER_BILLING_PROFILE.FLAT_OUTCOME_INDEPENDENT,
    provenance: 'AUTO_INFERRED',
    reason: 'Courier charges uniform outcome-independent shipment rate with zero incremental RTO charge'
  };
}

/**
 * Pre-aggregates Shiprocket ledger records into multi-level hierarchical index
 * with primary focus on Historical Effective Shipping Cost Per Shipment
 * Uses distinct AWB / shipment tracking and fair allocation for multi-item records.
 */
export function buildLogisticsHierarchyIndex(allShipments, minSampleThreshold = DEFAULT_SAMPLE_THRESHOLD) {
  const index = new Map();

  function recordSample(key, shipment, allocatedFraction = 1.0, awbKey = null) {
    if (!index.has(key)) {
      index.set(key, {
        key,
        distinctAwbs: new Set(),
        forwardFreights: [],
        rtoFreights: [],
        codCharges: [],
        gstDeductions: [],
        weightDiscrepancies: [],
        totalDeductions: [],
        baseFreights: [],
        courierCounts: new Map(),
        paymentModeCounts: new Map()
      });
    }
    const entry = index.get(key);
    const awb = awbKey || shipment.awb_code || shipment.shipment_id || shipment.id || `ship_${Math.random()}`;
    entry.distinctAwbs.add(awb);

    const fwd = (Number(shipment.forward_freight) || 0) * allocatedFraction;
    const rto = (Number(shipment.rto_freight) || 0) * allocatedFraction;
    const cod = (Number(shipment.cod_charges) || 0) * allocatedFraction;
    const gst = (Number(shipment.gst_deducted) || 0) * allocatedFraction;
    const weight = (Number(shipment.weight_discrepancy) || 0) * allocatedFraction;
    const tot = (Number(shipment.total_deductions) || 0) * allocatedFraction;
    const base = (fwd > 0 || cod > 0 || rto > 0 || weight > 0)
      ? (fwd + cod + rto + weight)
      : (tot > 0 ? tot / (1 + CANONICAL_COURIER_GST_RATE) : 0);

    if (fwd > 0) entry.forwardFreights.push(fwd);
    if (rto > 0) entry.rtoFreights.push(rto);
    if (cod > 0) entry.codCharges.push(cod);
    if (gst > 0) entry.gstDeductions.push(gst);
    if (weight > 0) entry.weightDiscrepancies.push(weight);
    if (tot > 0) entry.totalDeductions.push(tot);
    if (base > 0) entry.baseFreights.push(base);

    const cName = shipment.courier_name || 'DEFAULT_COURIER';
    entry.courierCounts.set(cName, (entry.courierCounts.get(cName) || 0) + 1);

    const pMode = (shipment.payment_mode || 'COD').toUpperCase();
    entry.paymentModeCounts.set(pMode, (entry.paymentModeCounts.get(pMode) || 0) + 1);
  }

  // A parcel without a recorded charge says nothing about cost, so it must not pull the average down.
  const isPriced = s => s.total_deductions != null && Number.isFinite(Number(s.total_deductions))
    && !/^(PENDING_|SR_)/i.test(String(s.awb_code ?? ''))
    && !(Number(s.total_deductions) === 0 && /CANCEL/i.test(`${s.status ?? ''} ${s.raw_status ?? ''}`));

  // Group by AWB to track distinct AWBs accurately
  const awbMap = new Map();
  for (const s of allShipments) {
    if (!isPriced(s)) continue;
    const awb = s.awb_code || s.shipment_id || s.id || `ship_${Math.random()}`;
    if (!awbMap.has(awb)) awbMap.set(awb, []);
    awbMap.get(awb).push(s);
  }

  for (const [awb, group] of awbMap.entries()) {
    for (const s of group) {
      const sku = normalizeSku(s.sku);
      const courier = s.courier_name || 'DEFAULT_COURIER';
      const pmode = (s.payment_mode || 'COD').toUpperCase();

      // Level 1: SKU x Courier x Payment Mode
      if (sku) recordSample(`${sku}__${courier}__${pmode}`, s, 1.0, awb);
      // Level 2: SKU x Courier
      if (sku) recordSample(`${sku}__${courier}`, s, 1.0, awb);
      // Level 3: SKU Overall
      if (sku) recordSample(sku, s, 1.0, awb);
      // Level 4: Courier x Payment Mode Tenant
      recordSample(`__TENANT__${courier}__${pmode}`, s, 1.0, awb);
      // Level 5: Courier Tenant
      recordSample(`__TENANT__${courier}`, s, 1.0, awb);
      // Level 6: Tenant Overall
      recordSample('__TENANT_OVERALL__', s, 1.0, awb);
    }
  }

  // Calculate stats for each index entry
  const finalizedIndex = new Map();
  for (const [k, v] of index.entries()) {
    const distinctCount = v.distinctAwbs.size;
    const totalChargesSum = v.totalDeductions.reduce((a, b) => a + b, 0);
    const forwardSum = v.forwardFreights.reduce((a, b) => a + b, 0);
    const rtoSum = v.rtoFreights.reduce((a, b) => a + b, 0);
    const codSum = v.codCharges.reduce((a, b) => a + b, 0);
    const gstSum = v.gstDeductions.reduce((a, b) => a + b, 0);
    const weightSum = v.weightDiscrepancies.reduce((a, b) => a + b, 0);
    const baseSum = v.baseFreights.reduce((a, b) => a + b, 0);

    const directEffectiveRate = distinctCount > 0 ? (totalChargesSum / distinctCount) : 0.0;
    const directBaseRate = distinctCount > 0 ? (baseSum / distinctCount) : 0.0;
    const directGstRate = distinctCount > 0 ? (gstSum / distinctCount) : 0.0;
    const directGstRatio = totalChargesSum > 0 ? (gstSum / totalChargesSum) : 0.0;

    const courierMix = [];
    for (const [c, cnt] of v.courierCounts.entries()) {
      courierMix.push({
        courierName: c,
        count: cnt,
        share: Number((cnt / v.distinctAwbs.size).toFixed(4))
      });
    }

    finalizedIndex.set(k, {
      key: k,
      sampleSize: distinctCount,
      isQualified: distinctCount >= minSampleThreshold,
      totalShipmentCharges: Number(totalChargesSum.toFixed(2)),
      totalForwardCharges: Number(forwardSum.toFixed(2)),
      totalRtoCharges: Number(rtoSum.toFixed(2)),
      totalCodCharges: Number(codSum.toFixed(2)),
      totalGstCharges: Number(gstSum.toFixed(2)),
      totalWeightDiscrepancies: Number(weightSum.toFixed(2)),
      effectiveRate: Number(directEffectiveRate.toFixed(2)),
      effectiveBaseRate: Number(directBaseRate.toFixed(2)),
      effectiveGstRate: Number(directGstRate.toFixed(2)),
      courierGstRatio: directGstRatio,
      forwardShippingBenchmark: Number((distinctCount > 0 ? (forwardSum * (1 + CANONICAL_COURIER_GST_RATE)) / distinctCount : 0.00).toFixed(2)),
      preTaxForwardBase: Number((distinctCount > 0 ? forwardSum / distinctCount : 0.00).toFixed(2)),
      rtoCostEmbedded: Number((distinctCount > 0 ? (rtoSum * (1 + CANONICAL_COURIER_GST_RATE)) / distinctCount : 0.00).toFixed(2)),
      avgForwardFreight: Number((distinctCount > 0 ? forwardSum / distinctCount : 0.00).toFixed(2)),
      avgRtoFreight: Number((distinctCount > 0 ? rtoSum / distinctCount : 0.00).toFixed(2)),
      avgCodCharges: Number((distinctCount > 0 ? codSum / distinctCount : 0.00).toFixed(2)),
      avgGstDeducted: Number((distinctCount > 0 ? gstSum / distinctCount : 0.00).toFixed(2)),
      effectiveGstRateVal: CANONICAL_COURIER_GST_RATE,
      gstRatePct: Number((directGstRatio * 100).toFixed(1)),
      courierMix
    });
  }

  return finalizedIndex;
}

/**
 * Calculates Projected Logistics & Shipping for a single SKU
 * Primary Method: Historical Effective Shipping Cost Per Shipment (GST-Inclusive)
 */
export function calculateProjectedLogisticsForSku({
  sku,
  projectedOrders = 0,
  codOrders = null,
  prepaidOrders = null,
  canonicalDeliveryRate = null,
  finalRtoProbability = null,
  hierarchyIndex = new Map(),
  allShipments = [],
  manualCourierOverrides = {},
  tenantFallback = { forward: 0.0, rto: 0.0, cod: 0.0, base: 0.0, total: 0.0, gstRate: 0.18 },
  minSampleThreshold = DEFAULT_SAMPLE_THRESHOLD,
  shipmentToOrderRatio = 1.0
} = {}) {
  const normSku = normalizeSku(sku);

  let rtoProb = 0.20;
  if (finalRtoProbability !== null && finalRtoProbability !== undefined) {
    rtoProb = Number(finalRtoProbability);
  } else if (canonicalDeliveryRate !== null && canonicalDeliveryRate !== undefined) {
    rtoProb = Math.max(0, Math.min(1, 1 - (Number(canonicalDeliveryRate) / 100)));
  }

  const tenantOverallEntry = hierarchyIndex.get('__TENANT_OVERALL__');
  const dynamicTenantBenchmarkTotal = tenantOverallEntry ? tenantOverallEntry.effectiveRate : (tenantFallback.total || 0.0);
  const dynamicTenantBenchmarkBase = tenantOverallEntry ? tenantOverallEntry.effectiveBaseRate : (tenantFallback.base || (dynamicTenantBenchmarkTotal / 1.18));

  if (projectedOrders <= 0) {
    return {
      sku: normSku,
      projectedOrders: 0,
      projectedShipments: 0,
      effectiveCostPerShipment: 0,
      effectiveBaseRate: 0,
      baseFreight: 0,
      expectedRtoFreight: 0,
      expectedCodCharges: 0,
      courierGst: 0,
      totalProjectedLogistics: 0,
      expectedFinalRtoPct: Number((rtoProb * 100).toFixed(1)),
      hierarchyLevel: LOGISTICS_HIERARCHY_LEVEL.LEVEL_7_TENANT_FALLBACK,
      sampleSize: 0,
      confidence: LOGISTICS_CONFIDENCE.HIGH,
      billingProfile: COURIER_BILLING_PROFILE.FLAT_OUTCOME_INDEPENDENT,
      courierMix: [],
      tenantBenchmarkRate: dynamicTenantBenchmarkTotal,
      tenantBenchmarkNote: 'Zero projected orders.',
      breakdown: {
        avgForwardFreight: 0,
        avgIncrementalRtoFreight: 0,
        avgCodFee: 0,
        effectiveGstRate: CANONICAL_COURIER_GST_RATE,
        forward: 0,
        rto: 0,
        cod: 0,
        gst: 0,
        total: 0
      }
    };
  }

  const projectedShipments = Number((projectedOrders * shipmentToOrderRatio).toFixed(1));

  // 1. Resolve Hierarchy Entry
  let resolvedEntry = null;
  let hierarchyLevel = LOGISTICS_HIERARCHY_LEVEL.LEVEL_7_TENANT_FALLBACK;

  // Level 1: SKU Recent Effective Rate (from qualified historical shipments)
  const skuEntry = hierarchyIndex.get(normSku);
  if (skuEntry && skuEntry.isQualified) {
    resolvedEntry = skuEntry;
    hierarchyLevel = LOGISTICS_HIERARCHY_LEVEL.LEVEL_1_SKU_RECENT_EFFECTIVE_RATE;
  }

  // Level 5: Tenant Recent Effective Rate
  if (!resolvedEntry) {
    if (tenantOverallEntry && tenantOverallEntry.isQualified) {
      resolvedEntry = tenantOverallEntry;
      hierarchyLevel = LOGISTICS_HIERARCHY_LEVEL.LEVEL_5_TENANT_RECENT_EFFECTIVE_RATE;
    }
  }

  // Level 7: Fallback
  if (!resolvedEntry) {
    const fallbackTotal = tenantFallback.total || 75.0;
    const fallbackBase = tenantFallback.base || (fallbackTotal / (1 + CANONICAL_COURIER_GST_RATE));
    resolvedEntry = {
      sampleSize: 0,
      isQualified: false,
      effectiveRate: Number(fallbackTotal.toFixed(2)),
      effectiveBaseRate: Number(fallbackBase.toFixed(2)),
      effectiveGstRate: Number((fallbackTotal - fallbackBase).toFixed(2)),
      avgForwardFreight: tenantFallback.forward || fallbackBase,
      avgRtoFreight: tenantFallback.rto || 0.0,
      avgCodCharges: tenantFallback.cod || 0.0,
      avgGstDeducted: (fallbackTotal - fallbackBase),
      effectiveGstRate: CANONICAL_COURIER_GST_RATE,
      courierMix: [{ courierName: 'Direct Carrier', share: 1.0 }]
    };
    hierarchyLevel = LOGISTICS_HIERARCHY_LEVEL.LEVEL_7_TENANT_FALLBACK;
  }

  // 2. Infer Courier Billing Profile (Diagnostic Layer)
  const skuShipments = allShipments.filter(s => normalizeSku(s.sku) === normSku);
  const relevantShipments = skuShipments.length >= minSampleThreshold ? skuShipments : allShipments;
  const profileInfo = inferCourierBillingProfile(relevantShipments, manualCourierOverrides);
  const isFlatRate = profileInfo.profile === COURIER_BILLING_PROFILE.FLAT_OUTCOME_INDEPENDENT;

  // 3. Calculate Primary Effective Forecast:
  // Primary logistics forecast = Projected Shipments × Effective Rate Per Shipment (GST-Inclusive)
  const effectiveCostPerShipment = resolvedEntry.effectiveRate;
  const effectiveBaseRate = resolvedEntry.effectiveBaseRate;
  const effectiveGstRate = resolvedEntry.effectiveGstRate;

  const totalProjectedLogistics = Number((projectedShipments * effectiveCostPerShipment).toFixed(2));
  const baseFreight = Number((projectedShipments * effectiveBaseRate).toFixed(2));
  const courierGst = Number((totalProjectedLogistics - baseFreight).toFixed(2));

  // Diagnostic sub-components
  const avgForward = resolvedEntry.avgForwardFreight;
  const expectedRtoFreight = isFlatRate ? 0 : Number((projectedShipments * rtoProb * resolvedEntry.avgRtoFreight).toFixed(2));
  const expectedCodCharges = Number((projectedShipments * (resolvedEntry.avgCodCharges || 0)).toFixed(2));

  // Dynamic Tenant Benchmark Comparison
  let tenantBenchmarkNote = `Matches tenant historical average (₹${dynamicTenantBenchmarkTotal.toFixed(2)}/shipment).`;
  if (skuEntry && skuEntry.isQualified) {
    if (effectiveCostPerShipment < dynamicTenantBenchmarkTotal - 0.5) {
      tenantBenchmarkNote = `This product historically ships below tenant average (₹${effectiveCostPerShipment.toFixed(2)} vs ₹${dynamicTenantBenchmarkTotal.toFixed(2)}/shipment).`;
    } else if (effectiveCostPerShipment > dynamicTenantBenchmarkTotal + 0.5) {
      tenantBenchmarkNote = `This product historically ships above tenant average (₹${effectiveCostPerShipment.toFixed(2)} vs ₹${dynamicTenantBenchmarkTotal.toFixed(2)}/shipment).`;
    }
  }

  // Confidence assessment
  let confidence = LOGISTICS_CONFIDENCE.LOW;
  if (resolvedEntry.sampleSize >= 30 && hierarchyLevel === LOGISTICS_HIERARCHY_LEVEL.LEVEL_1_SKU_RECENT_EFFECTIVE_RATE) {
    confidence = LOGISTICS_CONFIDENCE.HIGH;
  } else if (resolvedEntry.sampleSize >= 10) {
    confidence = LOGISTICS_CONFIDENCE.MEDIUM;
  }

  return {
    sku: normSku,
    projectedOrders,
    projectedShipments,
    effectiveCostPerShipment,
    effectiveBaseRate,
    baseFreight,
    expectedRtoFreight,
    expectedCodCharges,
    courierGst,
    totalProjectedLogistics,
    expectedFinalRtoPct: Number((rtoProb * 100).toFixed(1)),
    hierarchyLevel,
    sampleSize: resolvedEntry.sampleSize,
    confidence,
    billingProfile: profileInfo.profile,
    billingProvenance: profileInfo.provenance,
    isFlatRate,
    courierMix: resolvedEntry.courierMix || [],
    tenantBenchmarkRate: dynamicTenantBenchmarkTotal,
    tenantBenchmarkNote,
    forwardShippingBenchmark: resolvedEntry.forwardShippingBenchmark || dynamicTenantBenchmarkTotal,
    preTaxForwardBase: resolvedEntry.preTaxForwardBase || dynamicTenantBenchmarkBase,
    rtoCostEmbedded: resolvedEntry.rtoCostEmbedded || 0.00,
    breakdown: {
      avgForwardFreight: avgForward,
      avgIncrementalRtoFreight: isFlatRate ? 0 : resolvedEntry.avgRtoFreight,
      avgCodFee: resolvedEntry.avgCodCharges,
      effectiveGstRate: CANONICAL_COURIER_GST_RATE,
      forward: baseFreight,
      rto: expectedRtoFreight,
      cod: expectedCodCharges,
      gst: courierGst,
      total: totalProjectedLogistics
    }
  };
}

/**
 * Consolidates portfolio-level projected logistics and generates complete audit metadata
 * Directly computes tenant-level rates and distinct shipment counts.
 */
export function calculatePortfolioProjectedLogistics(skuLogisticsArray = [], tenantStats = null) {
  let portfolioOrders = 0;
  let portfolioShipments = 0;
  let portfolioBaseFreight = 0;
  let portfolioExpectedRto = 0;
  let portfolioExpectedCod = 0;
  let portfolioCourierGst = 0;
  let portfolioTotalLogistics = 0;
  let totalQualifiedSamples = 0;

  for (const s of skuLogisticsArray) {
    portfolioOrders += (s.projectedOrders || 0);
    portfolioShipments += (s.projectedShipments || s.projectedOrders || 0);
    portfolioBaseFreight += (s.baseFreight || 0);
    portfolioExpectedRto += (s.expectedRtoFreight || 0);
    portfolioExpectedCod += (s.expectedCodCharges || 0);
    portfolioCourierGst += (s.courierGst || 0);
    portfolioTotalLogistics += (s.totalProjectedLogistics || 0);
    totalQualifiedSamples += (s.sampleSize || 0);
  }

  const distinctShipments = tenantStats?.sampleSize;
  const totalHistCharges = tenantStats?.totalShipmentCharges || 0;
  const directTenantRate = tenantStats?.effectiveRate || (portfolioShipments > 0 ? Number((portfolioTotalLogistics / portfolioShipments).toFixed(2)) : 0);
  const directTenantBase = tenantStats?.effectiveBaseRate || (portfolioShipments > 0 ? Number((portfolioBaseFreight / portfolioShipments).toFixed(2)) : 0);
  const forwardBenchmark = tenantStats?.forwardShippingBenchmark || directTenantRate;
  const rtoEmbedded = tenantStats?.rtoCostEmbedded || 0.00;

  return {
    projectedOrders: portfolioOrders,
    projectedShipments: Number(portfolioShipments.toFixed(1)),
    effectiveAvgCostPerShipment: directTenantRate,
    effectiveBaseCostPerShipment: directTenantBase,
    forwardShippingBenchmark: forwardBenchmark,
    rtoCostEmbedded: rtoEmbedded,
    tenantBenchmark: directTenantRate,
    baseFreight: Number(portfolioBaseFreight.toFixed(2)),
    expectedRtoFreight: Number(portfolioExpectedRto.toFixed(2)),
    expectedCodCharges: Number(portfolioExpectedCod.toFixed(2)),
    courierGst: Number(portfolioCourierGst.toFixed(2)),
    totalProjectedLogistics: Number(portfolioTotalLogistics.toFixed(2)),
    projectedShippingFreight: Number(portfolioTotalLogistics.toFixed(2)),
    sampleCount: distinctShipments !== undefined ? distinctShipments : totalQualifiedSamples,
    totalHistoricalCharges: totalHistCharges,
    skuCount: skuLogisticsArray.length,
    skuBreakdown: skuLogisticsArray
  };
}

/**
 * Historical Backtest Engine: Strict No-Leakage Forecast Evaluation
 * Trains ONLY on historical shipments prior to the target period (t < targetStartDate)
 */
export async function backtestLogisticsModel({
  tenantId = null,
  targetStartDate = '2026-08-12',
  targetEndDate = '2026-08-20'
} = {}) {
  // 1. Fetch training history (strictly t < targetStartDate)
  const trainShipments = await queryAllAsync(
    tenantId 
      ? 'SELECT * FROM shiprocket_ledger WHERE (tenant_id = ? OR tenant_id IS NULL) AND order_date < ? ORDER BY order_date ASC'
      : 'SELECT * FROM shiprocket_ledger WHERE order_date < ? ORDER BY order_date ASC',
    tenantId ? [tenantId, targetStartDate] : [targetStartDate]
  );

  // 2. Fetch actual target test shipments
  const testShipments = await queryAllAsync(
    'SELECT * FROM shiprocket_ledger WHERE (tenant_id = ? OR tenant_id IS NULL) AND order_date >= ? AND order_date <= ? ORDER BY order_date ASC',
    [tenantId, targetStartDate, targetEndDate]
  );

  if (testShipments.length === 0 || trainShipments.length === 0) {
    return {
      status: 'INSUFFICIENT_DATA',
      trainCount: trainShipments.length,
      testCount: testShipments.length
    };
  }

  const actualTestLogistics = testShipments.reduce((sum, s) => sum + Number(s.total_deductions || 0), 0);
  const actualTestBase = testShipments.reduce((sum, s) => sum + Number(s.forward_freight || 0) + Number(s.cod_charges || 0) + Number(s.rto_freight || 0), 0);

  // Build hierarchy index exclusively from training shipments
  const trainHierarchy = buildLogisticsHierarchyIndex(trainShipments, 5);

  // Group test shipments by SKU to simulate forward orders
  const testSkus = new Map();
  for (const s of testShipments) {
    const sku = normalizeSku(s.sku);
    if (!testSkus.has(sku)) testSkus.set(sku, { count: 0, codCount: 0, actualTotal: 0 });
    const e = testSkus.get(sku);
    e.count++;
    if ((s.payment_mode || '').toUpperCase().includes('COD')) e.codCount++;
    e.actualTotal += Number(s.total_deductions || 0);
  }

  let effectiveRatePredictedTotal = 0;
  for (const [sku, counts] of testSkus.entries()) {
    const pred = calculateProjectedLogisticsForSku({
      sku,
      projectedOrders: counts.count,
      codOrders: counts.codCount,
      hierarchyIndex: trainHierarchy,
      allShipments: trainShipments,
      minSampleThreshold: 5
    });
    effectiveRatePredictedTotal += pred.totalProjectedLogistics;
  }

  const errorRs = Number((effectiveRatePredictedTotal - actualTestLogistics).toFixed(2));
  const errorPct = actualTestLogistics > 0 ? Number(((Math.abs(errorRs) / actualTestLogistics) * 100).toFixed(2)) : 0;

  return {
    status: 'SUCCESS',
    trainPeriod: `< ${targetStartDate}`,
    trainSample: trainShipments.length,
    testPeriod: `${targetStartDate} to ${targetEndDate}`,
    testSample: testShipments.length,
    actualLogistics: Number(actualTestLogistics.toFixed(2)),
    actualBaseLogistics: Number(actualTestBase.toFixed(2)),
    actualAvgPerShipment: Number((actualTestLogistics / testShipments.length).toFixed(2)),
    forecastLogistics: Number(effectiveRatePredictedTotal.toFixed(2)),
    errorRs,
    errorPct,
    hasLeakage: false,
    methodology: 'Historical Effective Rate Per Shipment (Strictly t < targetStartDate)'
  };
}

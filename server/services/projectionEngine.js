import {
  buildCommercialCohort,
  computeHistoricalDeliveryBaselines,
  calculateUnifiedFinancials
} from './canonicalFinancialEngine.js';
import { getAllProductDeliveryRates } from './productDeliveryRateService.js';
import { normalizeSku } from './costHistoryService.js';
import { buildFulfillmentIntelligence, hasIncompleteFreightCoverage, readFulfillmentActivity, reconcileFulfillmentActivity, usesCombinedFinancialFulfillment } from './fulfillmentReadService.js';
import { buildProviderDeliveryRates } from './providerDeliveryRateService.js';
import { FINANCIAL_PROVENANCE } from '../domain/financialClassification.js';

/**
 * Computes rolling baseline historical delivery rates per SKU and payment mode
 */
export async function computeHistorical30DayBaseline(asOfDate = null) {
  const { rates } = await computeHistoricalDeliveryBaselines(asOfDate);
  return rates;
}

/**
 * Aggregates multi-channel data and computes Realized vs. Projected Ledgers with Strict Attribution & Cost History
 */
export async function computeDualLedger({ startDate, endDate, productId = null, paymentMode = null, tenantId = 'buddhaji', includeCoverage = false } = {}) {
  const activity = await readFulfillmentActivity({ tenantId, startDate, endDate, productId, paymentMode, preserveLegacy: true });
  const useProviderCohort = usesCombinedFinancialFulfillment(activity);
  const allSourcesAvailable = useProviderCohort && activity.coverage.every(source => source.available);
  const sourceFreightIncomplete = useProviderCohort && hasIncompleteFreightCoverage(activity.coverage);
  const [cohort, deliveryRatesData] = await Promise.all([
    buildCommercialCohort({
      startDate,
      endDate,
      productId,
      paymentMode,
      tenantId,
      fulfillmentActivity: useProviderCohort ? activity : null
    }),
    useProviderCohort
      ? (allSourcesAvailable ? buildProviderDeliveryRates(reconcileFulfillmentActivity(activity.records, activity.commerceRows, activity.filters)) : null)
      : getAllProductDeliveryRates({ tenantId }).catch(err => {
          console.warn('[ProjectionEngine] Failed to load canonical delivery rates:', err.message);
          return { products: [] };
        })
  ]);

  const productRateMap = new Map();
  for (const p of deliveryRatesData?.products || []) {
    const s = normalizeSku(p.sku);
    if (s) productRateMap.set(s, p);
  }

  const rows = [];

  for (const group of cohort.groupedProducts.values()) {
    const sSku = normalizeSku(group.sku);
    const mode = group.paymentMode; // 'COD' | 'Prepaid' | 'UNKNOWN'
    const prodRate = productRateMap.get(sSku);

    let baselineRate = null;
    let rateMetadata = null;

    if (prodRate) {
      if (mode === 'COD' && prodRate.cod) {
        baselineRate = (prodRate.cod.canonicalDeliveryRate !== null && prodRate.cod.canonicalDeliveryRate !== undefined)
          ? (prodRate.cod.canonicalDeliveryRate / 100)
          : (prodRate.cod.activeRate !== null && prodRate.cod.activeRate !== undefined ? (prodRate.cod.activeRate / 100) : null);
        rateMetadata = {
          rate: prodRate.cod.canonicalDeliveryRate,
          mode: prodRate.cod.mode || prodRate.cod.state,
          state: prodRate.cod.state,
          terminalOrders: useProviderCohort ? prodRate.cod.deliveredOrders + prodRate.cod.finalRtoOrders : prodRate.cod.lifetimeTerminalOrders || 0,
          threshold: useProviderCohort ? null : 50
        };
      } else if (mode === 'Prepaid' && prodRate.prepaid) {
        baselineRate = (prodRate.prepaid.canonicalDeliveryRate !== null && prodRate.prepaid.canonicalDeliveryRate !== undefined)
          ? (prodRate.prepaid.canonicalDeliveryRate / 100)
          : (prodRate.prepaid.activeRate !== null && prodRate.prepaid.activeRate !== undefined ? (prodRate.prepaid.activeRate / 100) : null);
        rateMetadata = {
          rate: prodRate.prepaid.canonicalDeliveryRate,
          mode: prodRate.prepaid.mode || prodRate.prepaid.state,
          state: prodRate.prepaid.state,
          terminalOrders: useProviderCohort ? prodRate.prepaid.deliveredOrders + prodRate.prepaid.finalRtoOrders : prodRate.prepaid.lifetimeTerminalOrders || 0,
          threshold: useProviderCohort ? null : 50
        };
      } else {
        baselineRate = (prodRate.canonicalDeliveryRate !== null && prodRate.canonicalDeliveryRate !== undefined)
          ? (prodRate.canonicalDeliveryRate / 100)
          : null;
        rateMetadata = {
          rate: prodRate.canonicalDeliveryRate,
          mode: useProviderCohort ? prodRate.blended?.mode : prodRate.deliveryMode || prodRate.deliveryState,
          state: useProviderCohort ? prodRate.blended?.state : prodRate.deliveryState,
          terminalOrders: useProviderCohort ? prodRate.terminalOrders : prodRate.lifetimeTerminalOrders || 0,
          threshold: useProviderCohort ? null : 50
        };
      }
    }

    const row = calculateUnifiedFinancials(group, baselineRate, rateMetadata, cohort.financialConfig);
    if (useProviderCohort) applyScopedLedgerAvailability(row, group, allSourcesAvailable, sourceFreightIncomplete);
    rows.push({
      id: `row_${row.productId}_${row.paymentMode}`,
      ...row,
      canonicalDeliveryRate: rateMetadata?.rate ?? row.canonicalDeliveryRate,
      deliveryMode: rateMetadata?.mode ?? row.deliveryMode,
      deliveryState: rateMetadata?.state ?? row.deliveryState,
      lifetimeTerminalOrders: rateMetadata?.terminalOrders ?? row.lifetimeTerminalOrders,
      cod: prodRate?.cod || null,
      prepaid: prodRate?.prepaid || null
    });
  }

  if (!includeCoverage) return rows;
  if (!useProviderCohort) return { rows };

  const uniqueCount = (field, mode) => {
    const values = new Set();
    for (const group of cohort.groupedProducts.values()) {
      if (mode && group.paymentMode !== mode) continue;
      for (const orderId of group[field]) values.add(orderId);
    }
    return values.size;
  };
  const hasSourceData = activity.coverage.some(source => source.available);
  const sourcePopulation = hasSourceData
    ? buildFulfillmentIntelligence(activity.records, activity.commerceRows, activity.filters).sourcePopulation
    : null;
  return {
    rows,
    fulfillment: {
      coverage: activity.coverage,
      activity: sourcePopulation,
      freightIncomplete: hasIncompleteFreightCoverage(activity.coverage, sourcePopulation),
      cohortRate: deliveryRatesData?.portfolioStats.blended.deliveryRate ?? null
    },
    dataAvailability: cohort.dataAvailability,
    counts: {
      placed: uniqueCount('distinctPlacedOrderIds'),
      delivered: uniqueCount('distinctDeliveredOrderIds'),
      ndr: uniqueCount('distinctNdrOrderIds'),
      inTransit: uniqueCount('distinctTransitOrderIds'),
      cod: uniqueCount('distinctPlacedOrderIds', 'COD'),
      prepaid: uniqueCount('distinctPlacedOrderIds', 'Prepaid')
    }
  };
}

function applyScopedLedgerAvailability(row, group, allSourcesAvailable, sourceFreightIncomplete) {
  const outcomeIncomplete = !allSourcesAvailable || group.unverifiedOutcome === true;
  const freightIncomplete = sourceFreightIncomplete || group.unverifiedFreight === true;
  const projectedFreightIncomplete = !allSourcesAvailable || group.placedOrders > 0;
  row.coverage = { outcomeIncomplete, freightIncomplete, projectedFreightIncomplete };
  const freightFields = ['shipping', 'baseShipping', 'courierGst', 'provisionalManagementItc', 'totalItc'];
  const earningsFields = [
    'cm2', 'cm3', 'ebitda', 'ebitdaMargin', 'provisionalNetGstPayable', 'netGstPayable',
    'cashProfitAfterGst', 'netPat', 'roi'
  ];
  if (freightIncomplete) {
    for (const field of freightFields) row.settled[field] = null;
    row.provenance.baseShipping = FINANCIAL_PROVENANCE.INCOMPLETE;
    row.provenance.courierGst = FINANCIAL_PROVENANCE.INCOMPLETE;
    row.gstProvenance.courierGst = null;
  }
  if (outcomeIncomplete || freightIncomplete) {
    for (const field of earningsFields) row.settled[field] = null;
    row.provenance.ebitda = FINANCIAL_PROVENANCE.INCOMPLETE;
    row.variance.netPat = null;
    row.variance.roi = null;
  }
  if (!allSourcesAvailable || group.deliveredOrders + group.rtoOrders === 0) {
    row.settled.delRate = null;
    row.variance.delRate = null;
  }
  if (projectedFreightIncomplete) {
    for (const field of [...freightFields, ...earningsFields]) {
      if (Object.hasOwn(row.projected, field)) row.projected[field] = null;
    }
    row.variance.netPat = null;
    row.variance.roi = null;
  }
  if (outcomeIncomplete) {
    row.settled.cm1 = null;
    for (const field of ['deliveredOrders', 'deliveredUnits', 'delRate', 'grossRevenue', 'cogs']) row.variance[field] = null;
    if (group.deliveredOrders === 0) {
      for (const field of ['deliveredOrders', 'deliveredUnits', 'grossRevenue', 'baseNetRevenue', 'outputGst', 'cogs']) row.settled[field] = null;
    }
  }
}

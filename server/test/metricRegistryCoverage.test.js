import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { METRIC_HELP_REGISTRY, getMetricHelp } from '../../client/src/domain/MetricHelpRegistry.js';

describe('LOOMA Canonical Metric Help Registry Tests', () => {
  it('should have all required Live Actuals event ledger metric keys', () => {
    const requiredKeys = [
      'grossSalesActivity',
      'netSalesActivity',
      'grossCogsActivity',
      'rtoCogsReversal',
      'netCogsActivity',
      'actualLogistics',
      'forwardFreight',
      'rtoFreight',
      'courierGst',
      'actualRoas',
      'actualRoi',
      'liveOperatingEbitda',
      'cm1Activity',
      'cm2Activity',
      'cm3Activity'
    ];

    for (const key of requiredKeys) {
      const entry = METRIC_HELP_REGISTRY[key];
      assert.ok(entry, `Missing required Live Actuals metric key: ${key}`);
      assert.ok(entry.title, `Metric ${key} must have a title`);
      assert.ok(entry.meaning, `Metric ${key} must have a meaning`);
      assert.ok(entry.formula, `Metric ${key} must have an exact formula`);
      assert.ok(entry.source, `Metric ${key} must have a data source`);
      assert.ok(entry.type, `Metric ${key} must have a classification type`);
      assert.ok(entry.dateBasis, `Metric ${key} must have a date basis`);
      assert.ok(entry.grain, `Metric ${key} must have a grain`);
    }
  });

  it('should have all required Projected P&L model metric keys', () => {
    const requiredKeys = [
      'placedOrders',
      'demandPlacedRoas',
      'projectedDeliveredRevenue',
      'projectedCogs',
      'projectedShippingFreight',
      'projectedRoas',
      'projectedRoi',
      'projectedEbitda',
      'blendedDeliveryRate',
      'codDeliveryModel',
      'prepaidDeliveryModel',
      'activeNdrRecovery',
      'outcomeMaturity'
    ];

    for (const key of requiredKeys) {
      const entry = METRIC_HELP_REGISTRY[key];
      assert.ok(entry, `Missing required Projected P&L metric key: ${key}`);
      assert.ok(entry.formula, `Metric ${key} must have an exact formula`);
      assert.ok(entry.provenance, `Metric ${key} must have provenance/fallback`);
    }
  });

  it('should have all required Customer Intelligence and Product Cost keys', () => {
    const requiredKeys = [
      'repeatCustomerRate',
      'repeatRevenueShare',
      'returningCustomerAov',
      'newCustomerAov',
      'blendedCac',
      'historicalMedianRepeatIntervalDays',
      'landedUnitCost',
      'cogsCoveragePct',
      'operatingOverheads',
      'paymentGatewayFee',
      'magicCheckoutFee'
    ];

    for (const key of requiredKeys) {
      const entry = METRIC_HELP_REGISTRY[key];
      assert.ok(entry, `Missing required Customer/Product metric key: ${key}`);
    }
  });

  it('should have all required Commerce, Logistics, Marketing, and Courier keys', () => {
    const requiredKeys = [
      'grossPlacedGmv',
      'merchandiseSubtotal',
      'averageOrderValue',
      'codRatio',
      'prepRatio',
      'scopedOrders',
      'shipments',
      'deliveredOrders',
      'inTransitAndNdr',
      'rtoOrders',
      'awaitingDispatch',
      'cancelledOrders',
      'totalLogisticsDeductions',
      'baseFreight',
      'avgFreightPerDelivered',
      'rawMetaSpend',
      'attributedMetaSpend',
      'unallocatedMetaSpend',
      'attributionCoverageRate',
      'blendedCpp',
      'metaTotalSpendWithGst',
      'impressions',
      'linkClicks',
      'ctr',
      'cpc',
      'courierScorecard',
      'courierDeliveryRate',
      'courierRtoRate',
      'medianDeliveryDays',
      'proratedBaseOverhead',
      'invoiceVerifiedItc',
      'orderMatchCoverage'
    ];

    for (const key of requiredKeys) {
      const entry = METRIC_HELP_REGISTRY[key];
      assert.ok(entry, `Missing required Commerce/Logistics/Marketing/Courier metric key: ${key}`);
      assert.ok(entry.title, `Metric ${key} must have a title`);
      assert.ok(entry.formula, `Metric ${key} must have an exact formula`);
      assert.ok(entry.source, `Metric ${key} must have a data source`);
    }
  });

  it('getMetricHelp() should resolve case-insensitively and handle unknown keys safely', () => {
    const exact = getMetricHelp('grossSalesActivity');
    assert.ok(exact);
    assert.equal(exact.title, 'Gross Sales Activity');

    const lower = getMetricHelp('grosssalesactivity');
    assert.ok(lower);
    assert.equal(lower.title, 'Gross Sales Activity');

    const unknown = getMetricHelp('nonExistentMetricXYZ');
    assert.equal(unknown, null);

    const empty = getMetricHelp('');
    assert.equal(empty, null);
  });

  it('ROI and ROAS definitions must maintain strict mathematical separation', () => {
    const actualRoas = METRIC_HELP_REGISTRY.actualRoas;
    const actualRoi = METRIC_HELP_REGISTRY.actualRoi;
    const projRoas = METRIC_HELP_REGISTRY.projectedRoas;
    const projRoi = METRIC_HELP_REGISTRY.projectedRoi;

    // ROAS denominator must be Ad Spend
    assert.ok(actualRoas.formula.includes('Spend'), 'Actual ROAS formula must divide by Spend');
    assert.ok(projRoas.formula.includes('Spend'), 'Projected ROAS formula must divide by Spend');

    // ROI denominator must be invested costs, NOT revenue
    assert.ok(actualRoi.formula.includes('Net Activity COGS + Actual Logistics'), 'Actual ROI formula must divide by Invested Costs');
    assert.ok(projRoi.formula.includes('Projected COGS + Expected Shipping'), 'Projected ROI formula must divide by Invested Costs');
  });
});

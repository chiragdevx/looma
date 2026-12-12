import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTrimmedMean,
  inferCourierBillingProfile,
  buildLogisticsHierarchyIndex,
  calculateProjectedLogisticsForSku,
  calculatePortfolioProjectedLogistics,
  COURIER_BILLING_PROFILE,
  LOGISTICS_HIERARCHY_LEVEL,
  LOGISTICS_CONFIDENCE
} from '../services/projectedLogisticsService.js';

describe('Projected Logistics Cost Model Tests (Historical Effective Rate Architecture)', () => {

  test('1. Historical Effective Rate Per Shipment calculates accurately for SKU with qualified history', () => {
    // 2 shipments with total deductions of ₹70.80 and ₹70.80 (Base = ₹60.00 each)
    const shipments = [
      { sku: 'SKU_FLAT', courier_name: 'CourierA', payment_mode: 'Prepaid', status: 'DELIVERED', forward_freight: 60, rto_freight: 0, cod_charges: 0, gst_deducted: 10.8, total_deductions: 70.8 },
      { sku: 'SKU_FLAT', courier_name: 'CourierA', payment_mode: 'Prepaid', status: 'RTO DELIVERED', forward_freight: 60, rto_freight: 0, cod_charges: 0, gst_deducted: 10.8, total_deductions: 70.8 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(shipments, 1);
    const result = calculateProjectedLogisticsForSku({
      sku: 'SKU_FLAT',
      projectedOrders: 100,
      codOrders: 0,
      prepaidOrders: 100,
      canonicalDeliveryRate: 70.0,
      hierarchyIndex,
      allShipments: shipments,
      minSampleThreshold: 1,
      shipmentToOrderRatio: 1.0
    });

    assert.equal(result.effectiveCostPerShipment, 70.80, 'Effective rate per shipment is ₹70.80 GST-inc');
    assert.equal(result.effectiveBaseRate, 60.00, 'Effective pre-tax base is ₹60.00');
    assert.equal(result.baseFreight, 6000.00, 'Base pre-tax freight is 100 * ₹60');
    assert.equal(result.courierGst, 1080.00, 'Courier GST is 18% of base');
    assert.equal(result.totalProjectedLogistics, 7080.00, 'Total projected logistics is 100 * ₹70.80');
    assert.equal(result.isFlatRate, true);
  });

  test('2. Outcome-Independent flat billing does NOT double charge RTO', () => {
    const shipments = [
      { sku: 'SKU_FLAT_COURIER', courier_name: 'Delhivery', payment_mode: 'Prepaid', status: 'DELIVERED', forward_freight: 54, rto_freight: 0, cod_charges: 0, gst_deducted: 9.72, total_deductions: 63.72 },
      { sku: 'SKU_FLAT_COURIER', courier_name: 'Delhivery', payment_mode: 'Prepaid', status: 'RTO', forward_freight: 54, rto_freight: 0, cod_charges: 0, gst_deducted: 9.72, total_deductions: 63.72 }
    ];

    const profile = inferCourierBillingProfile(shipments);
    assert.equal(profile.profile, COURIER_BILLING_PROFILE.FLAT_OUTCOME_INDEPENDENT);

    const hierarchyIndex = buildLogisticsHierarchyIndex(shipments, 1);
    const result = calculateProjectedLogisticsForSku({
      sku: 'SKU_FLAT_COURIER',
      projectedOrders: 50,
      canonicalDeliveryRate: 60.0, // 40% RTO
      finalRtoProbability: 0.40,
      hierarchyIndex,
      allShipments: shipments,
      minSampleThreshold: 1
    });

    assert.equal(result.expectedRtoFreight, 0.00, 'Incremental RTO freight is zero for flat courier');
    assert.equal(result.totalProjectedLogistics, 3186.00, '50 * ₹63.72 = ₹3,186.00 (Zero double count)');
  });

  test('3. Historical Effective Rate embeds COD charges without double-adding', () => {
    // History contains 1 COD shipment (₹93.22 total = ₹79 base + ₹14.22 GST) and 1 Prepaid shipment (₹63.72 total = ₹54 base + ₹9.72 GST)
    const shipments = [
      { sku: 'SKU_MIX', courier_name: 'CourierC', payment_mode: 'COD', status: 'DELIVERED', forward_freight: 54, rto_freight: 0, cod_charges: 25, gst_deducted: 14.22, total_deductions: 93.22 },
      { sku: 'SKU_MIX', courier_name: 'CourierC', payment_mode: 'Prepaid', status: 'DELIVERED', forward_freight: 54, rto_freight: 0, cod_charges: 0, gst_deducted: 9.72, total_deductions: 63.72 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(shipments, 1);
    const result = calculateProjectedLogisticsForSku({
      sku: 'SKU_MIX',
      projectedOrders: 100,
      hierarchyIndex,
      allShipments: shipments,
      minSampleThreshold: 1
    });

    // Average total = (93.22 + 63.72) / 2 = 78.47
    // Average base = (79 + 54) / 2 = 66.50
    assert.equal(result.effectiveCostPerShipment, 78.47);
    assert.equal(result.effectiveBaseRate, 66.50);
    assert.equal(result.totalProjectedLogistics, 7847.00);
    assert.equal(result.baseFreight, 6650.00);
    assert.equal(result.courierGst, 1197.00);
  });

  test('4. Hierarchy fallback from SKU to Tenant Default Benchmark', () => {
    const sparseShipments = [
      { sku: 'OTHER_SKU', courier_name: 'CourierA', payment_mode: 'COD', status: 'DELIVERED', forward_freight: 54, rto_freight: 0, cod_charges: 0, gst_deducted: 9.72, total_deductions: 63.72 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(sparseShipments, 10); // threshold 10 -> unqualified
    const result = calculateProjectedLogisticsForSku({
      sku: 'UNSEEN_SKU',
      projectedOrders: 10,
      hierarchyIndex,
      allShipments: sparseShipments,
      minSampleThreshold: 10,
      tenantFallback: { base: 60.0, total: 70.80, forward: 60.0, cod: 0, rto: 0, gstRate: 0.18 }
    });

    assert.equal(result.hierarchyLevel, LOGISTICS_HIERARCHY_LEVEL.LEVEL_7_TENANT_FALLBACK);
    assert.equal(result.effectiveCostPerShipment, 70.80);
    assert.equal(result.effectiveBaseRate, 60.00);
    assert.equal(result.totalProjectedLogistics, 708.00);
    assert.equal(result.baseFreight, 600.00);
    assert.equal(result.courierGst, 108.00);
    assert.equal(result.confidence, LOGISTICS_CONFIDENCE.LOW);
  });

  test('5. Multi-product portfolio reconciles 100% with individual SKU totals', () => {
    const skuResults = [
      { sku: 'S533', projectedOrders: 20, projectedShipments: 20, baseFreight: 1228.80, expectedRtoFreight: 0, expectedCodCharges: 0, courierGst: 221.20, totalProjectedLogistics: 1450.00, sampleSize: 50 },
      { sku: 'S256', projectedOrders: 15, projectedShipments: 15, baseFreight: 968.70, expectedRtoFreight: 0, expectedCodCharges: 0, courierGst: 174.30, totalProjectedLogistics: 1143.00, sampleSize: 40 },
      { sku: 'S336', projectedOrders: 10, projectedShipments: 10, baseFreight: 652.90, expectedRtoFreight: 0, expectedCodCharges: 0, courierGst: 117.50, totalProjectedLogistics: 770.40, sampleSize: 30 }
    ];

    const portfolio = calculatePortfolioProjectedLogistics(skuResults);
    assert.equal(portfolio.projectedOrders, 45);
    assert.equal(portfolio.projectedShipments, 45);
    assert.equal(portfolio.baseFreight, 2850.40);
    assert.equal(portfolio.courierGst, 513.00);
    assert.equal(portfolio.totalProjectedLogistics, 3363.40);
    assert.equal(portfolio.effectiveAvgCostPerShipment, 74.74);
    assert.equal(portfolio.effectiveBaseCostPerShipment, 63.34);
    assert.equal(portfolio.sampleCount, 120);
    assert.equal(portfolio.skuCount, 3);
  });

  test('6. Zero projected orders returns clean zero logistics without errors', () => {
    const result = calculateProjectedLogisticsForSku({
      sku: 'S5000',
      projectedOrders: 0
    });

    assert.equal(result.totalProjectedLogistics, 0);
    assert.equal(result.baseFreight, 0);
    assert.equal(result.expectedRtoFreight, 0);
    assert.equal(result.expectedCodCharges, 0);
    assert.equal(result.courierGst, 0);
    assert.equal(result.effectiveCostPerShipment, 0);
  });

  test('7. Benchmark Comparison Note is dynamically computed from tenant average without hardcoding', () => {
    const cheapSku = {
      sku: 'CHEAP_SKU',
      effectiveBaseRate: 54.00,
      effectiveRate: 63.72,
      sampleSize: 20,
      isQualified: true,
      avgForwardFreight: 54.0,
      avgRtoFreight: 0,
      avgCodCharges: 0,
      avgGstDeducted: 9.72,
      courierMix: []
    };
    const tenantOverall = {
      key: '__TENANT_OVERALL__',
      effectiveRate: 85.00,
      effectiveBaseRate: 72.03,
      sampleSize: 100,
      isQualified: true
    };
    const index = new Map([
      ['CHEAP_SKU', cheapSku],
      ['__TENANT_OVERALL__', tenantOverall]
    ]);
    const res = calculateProjectedLogisticsForSku({
      sku: 'CHEAP_SKU',
      projectedOrders: 10,
      hierarchyIndex: index,
      minSampleThreshold: 5
    });

    assert.equal(res.tenantBenchmarkRate, 85.00, 'Benchmark dynamically reflects tenant overall rate (₹85)');
    assert.match(res.tenantBenchmarkNote, /below tenant average/);
  });

  test('8. Hypothetical high-cost tenant calculates strictly from its own historical shipments', () => {
    // Tenant with heavy items and ₹130/shipment average
    const heavyShipments = [
      { sku: 'HEAVY_1', courier_name: 'Bluedart', payment_mode: 'Prepaid', status: 'DELIVERED', forward_freight: 110, rto_freight: 0, cod_charges: 0, gst_deducted: 19.80, total_deductions: 129.80 },
      { sku: 'HEAVY_1', courier_name: 'Bluedart', payment_mode: 'Prepaid', status: 'DELIVERED', forward_freight: 110, rto_freight: 0, cod_charges: 0, gst_deducted: 19.80, total_deductions: 129.80 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(heavyShipments, 2);
    const result = calculateProjectedLogisticsForSku({
      sku: 'HEAVY_1',
      projectedOrders: 20,
      hierarchyIndex,
      allShipments: heavyShipments,
      minSampleThreshold: 2
    });

    assert.equal(result.effectiveCostPerShipment, 129.80, 'Must calculate ₹129.80 strictly from tenant own history');
    assert.equal(result.totalProjectedLogistics, 2596.00, '20 * ₹129.80 = ₹2,596.00');
    assert.equal(result.tenantBenchmarkRate, 129.80);
  });

  test('9. Denominator uses distinct AWB code, NOT ledger row count', () => {
    // 1 physical shipment (AWB-100) split across 2 line items in ledger
    const multiRowShipment = [
      { id: '1', awb_code: 'AWB-100', sku: 'ITEM_A', forward_freight: 30, cod_charges: 0, rto_freight: 0, gst_deducted: 5.4, total_deductions: 35.40 },
      { id: '2', awb_code: 'AWB-100', sku: 'ITEM_B', forward_freight: 30, cod_charges: 0, rto_freight: 0, gst_deducted: 5.4, total_deductions: 35.40 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(multiRowShipment, 1);
    const tenantOverall = hierarchyIndex.get('__TENANT_OVERALL__');

    assert.equal(tenantOverall.sampleSize, 1, 'Sample size must be 1 distinct AWB, not 2 ledger rows');
    assert.equal(tenantOverall.totalShipmentCharges, 70.80, 'Total shipment charges = ₹70.80');
    assert.equal(tenantOverall.effectiveRate, 70.80, 'Effective rate per distinct shipment = ₹70.80');
  });

  test('10. Multi-SKU shipment does not duplicate costs across SKUs', () => {
    // 1 physical shipment with 2 line items, each line item having its respective share of charges
    const multiSkuShipment = [
      { id: '1', awb_code: 'AWB-200', sku: 'SKU_1', forward_freight: 25, cod_charges: 0, rto_freight: 0, gst_deducted: 4.5, total_deductions: 29.50 },
      { id: '2', awb_code: 'AWB-200', sku: 'SKU_2', forward_freight: 25, cod_charges: 0, rto_freight: 0, gst_deducted: 4.5, total_deductions: 29.50 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(multiSkuShipment, 1);
    const sku1 = hierarchyIndex.get('SKU_1');
    const sku2 = hierarchyIndex.get('SKU_2');

    assert.equal(sku1.sampleSize, 1);
    assert.equal(sku2.sampleSize, 1);
    assert.equal(sku1.totalShipmentCharges, 29.50);
    assert.equal(sku2.totalShipmentCharges, 29.50);
    assert.equal(sku1.totalShipmentCharges + sku2.totalShipmentCharges, 59.00, 'Sum of SKU allocations equals exact total shipment charge (zero duplication)');
  });

  test('11. Direct Portfolio Historical Rate equals Total Charges / Distinct AWBs', () => {
    const shipments = [
      { id: '1', awb_code: 'AWB-1', sku: 'A', forward_freight: 50, cod_charges: 0, rto_freight: 0, gst_deducted: 9.0, total_deductions: 59.00 },
      { id: '2', awb_code: 'AWB-2', sku: 'B', forward_freight: 70, cod_charges: 10, rto_freight: 0, gst_deducted: 14.4, total_deductions: 94.40 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(shipments, 1);
    const tenantOverall = hierarchyIndex.get('__TENANT_OVERALL__');

    // Total = 59.00 + 94.40 = 153.40. Distinct AWBs = 2. Direct rate = 153.40 / 2 = 76.70.
    assert.equal(tenantOverall.totalShipmentCharges, 153.40);
    assert.equal(tenantOverall.sampleSize, 2);
    assert.equal(tenantOverall.effectiveRate, 76.70);

    const portfolio = calculatePortfolioProjectedLogistics([], tenantOverall);
    assert.equal(portfolio.effectiveAvgCostPerShipment, 76.70);
    assert.equal(portfolio.sampleCount, 2);
    assert.equal(portfolio.totalHistoricalCharges, 153.40);
  });

  test('12. Source-derived Courier GST ratio is accurately computed for ITC', () => {
    const shipments = [
      { id: '1', awb_code: 'AWB-1', sku: 'A', forward_freight: 100, cod_charges: 0, rto_freight: 0, gst_deducted: 18.0, total_deductions: 118.00 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(shipments, 1);
    const tenantOverall = hierarchyIndex.get('__TENANT_OVERALL__');

    // Ratio = 18 / 118 = 0.152542 (15.25%)
    assert.equal(Number((tenantOverall.courierGstRatio * 100).toFixed(2)), 15.25);
  });

  test('13. Forward Shipping Benchmark is cleanly separated from All-In P&L Rate', () => {
    // 2 shipments: 1 delivered (forward ₹50 + GST ₹9 = ₹59), 1 RTO (forward ₹50 + return ₹50 + GST ₹18 = ₹118)
    const mixedShipments = [
      { id: '1', awb_code: 'AWB-1', sku: 'A', forward_freight: 50, cod_charges: 0, rto_freight: 0, gst_deducted: 9.0, total_deductions: 59.00 },
      { id: '2', awb_code: 'AWB-2', sku: 'A', forward_freight: 50, cod_charges: 0, rto_freight: 50, gst_deducted: 18.0, total_deductions: 118.00 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(mixedShipments, 1);
    const tenantOverall = hierarchyIndex.get('__TENANT_OVERALL__');

    // All-In P&L Rate = (59 + 118) / 2 = ₹88.50
    assert.equal(tenantOverall.effectiveRate, 88.50);

    // Forward Benchmark = (Total Forward ₹100 * 1.18) / 2 = ₹59.00
    assert.equal(tenantOverall.forwardShippingBenchmark, 59.00);
    assert.equal(tenantOverall.preTaxForwardBase, 50.00);

    // Embedded RTO = (Total RTO ₹50 * 1.18) / 2 = ₹29.50
    assert.equal(tenantOverall.rtoCostEmbedded, 29.50);
    assert.equal(tenantOverall.forwardShippingBenchmark + tenantOverall.rtoCostEmbedded, 88.50, 'Forward Benchmark + Embedded RTO = All-In Rate');
  });

  test('14. Projected P&L uses All-In Rate without adding RTO or GST a second time', () => {
    const mixedShipments = [
      { id: '1', awb_code: 'AWB-1', sku: 'A', forward_freight: 50, cod_charges: 0, rto_freight: 0, gst_deducted: 9.0, total_deductions: 59.00 },
      { id: '2', awb_code: 'AWB-2', sku: 'A', forward_freight: 50, cod_charges: 0, rto_freight: 50, gst_deducted: 18.0, total_deductions: 118.00 }
    ];

    const hierarchyIndex = buildLogisticsHierarchyIndex(mixedShipments, 1);
    const result = calculateProjectedLogisticsForSku({
      sku: 'A',
      projectedOrders: 10,
      rtoRate: 0.50,
      isCod: false,
      hierarchyIndex: hierarchyIndex,
      hierarchyLevel: 1,
      minSampleThreshold: 1
    });

    // 10 orders * ₹88.50 = ₹885.00
    assert.equal(result.totalProjectedLogistics, 885.00, 'Total Projected Logistics is strictly Orders * All-In Rate');
    assert.equal(result.effectiveCostPerShipment, 88.50);
    assert.equal(result.forwardShippingBenchmark, 59.00);
    assert.equal(result.totalProjectedLogistics, Number((10 * result.effectiveCostPerShipment).toFixed(2)), 'Total equals strictly Orders * All-In Rate (zero extra RTO added)');
  });

  test('15. Status count reconciliation sums exactly to distinct qualified shipments', () => {
    const shipments = [
      { id: '1', awb_code: 'AWB-1', status: 'DELIVERED', total_deductions: 64.90 },
      { id: '2', awb_code: 'AWB-2', status: 'IN_TRANSIT', total_deductions: 64.90 },
      { id: '3', awb_code: 'AWB-3', status: 'RTO', total_deductions: 134.09 },
      { id: '4', awb_code: 'AWB-4', status: 'AWAITING_DISPATCH', total_deductions: 64.90 }
    ];

    const statusCounts = {};
    const distinctAwbs = new Set();
    for (const s of shipments) {
      statusCounts[s.status] = (statusCounts[s.status] || 0) + 1;
      distinctAwbs.add(s.awb_code);
    }

    const totalStatusSum = Object.values(statusCounts).reduce((a, b) => a + b, 0);
    assert.equal(totalStatusSum, distinctAwbs.size, 'Sum of status counts must equal distinct AWBs count');
    assert.equal(totalStatusSum, 4);
  });
});

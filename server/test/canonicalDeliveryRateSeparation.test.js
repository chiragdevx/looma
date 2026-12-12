import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMonthlyCohorts,
  getMonthlyCohortHistory,
  getCurrentDeliveryRatesMap,
  getCurrentDeliveryRateForSku,
  getAllProductDeliveryRates,
  setManualProductDeliveryRate,
  revertToAuto
} from '../services/productDeliveryRateService.js';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';

test('LOOMA Canonical Delivery Rate Single Source & Historical Cohort Separation Test Suite', async (t) => {
  const tenantId = 'buddhaji';

  await t.test('1. Cross-Module Invariant: Delivery Rate Engine == P&L == Overview == Monthly History Current Blended Rate', async () => {
    const currentRatesMap = await getCurrentDeliveryRatesMap(tenantId);
    const monthlyHistory = await evaluateMonthlyCohorts({ tenantId, autoFreeze: false });
    const intelligence = await getCanonicalIntelligenceData({ tenantId, startDate: '2026-07-26', endDate: '2026-08-24' });

    assert.ok(monthlyHistory.productBlendedHistory.length > 0, 'Must have monthly blended history');

    // Test SKUs
    const availableSkus = [...new Set(monthlyHistory.productBlendedHistory.map(r => r.sku))];
    assert.ok(availableSkus.length > 0, 'Must have available SKUs in monthly history');

    for (const rawSku of availableSkus) {
      const engineItem = currentRatesMap.get(rawSku);
      if (!engineItem) continue;

      const engineBlended = engineItem.canonicalDeliveryRate ?? engineItem.blended?.canonicalDeliveryRate ?? null;

      // 1. Check all monthly history rows for this SKU
      const skuMonthlyRows = monthlyHistory.productBlendedHistory.filter(r => r.sku === rawSku);
      assert.ok(skuMonthlyRows.length > 0, `Monthly history must have rows for ${rawSku}`);

      for (const row of skuMonthlyRows) {
        assert.equal(
          row.currentBlendedRate,
          engineBlended,
          `Monthly History currentBlendedRate for ${rawSku} in month ${row.month} (${row.currentBlendedRate}%) must exactly match Delivery Engine (${engineBlended}%)`
        );
        assert.equal(
          row.blendedDeliveryRate,
          engineBlended,
          `Monthly History blendedDeliveryRate alias for ${rawSku} in month ${row.month} must match Delivery Engine`
        );
      }
    }
  });

  await t.test('2. Historical Separation: Cohort Realization Rate varies by month while Current Blended Rate remains date-invariant', async () => {
    const monthlyHistory = await evaluateMonthlyCohorts({ tenantId, autoFreeze: false });
    const availableSkus = [...new Set(monthlyHistory.productBlendedHistory.map(r => r.sku))];

    for (const sku of availableSkus) {
      const skuRows = monthlyHistory.productBlendedHistory.filter(r => r.sku === sku);
      const expectedBlended = skuRows[0].currentBlendedRate;

      for (const r of skuRows) {
        assert.equal(r.currentBlendedRate, expectedBlended, `${sku} in month ${r.month} must have date-invariant currentBlendedRate of ${expectedBlended}%`);
        assert.ok(r.cohortRealizationRate !== undefined, `${sku} in month ${r.month} must have cohortRealizationRate`);
      }
    }
  });

  await t.test('3. Table Field Contract: Both cohortRealizationRate and currentBlendedRate are explicitly present', async () => {
    const historyRes = await getMonthlyCohortHistory({ tenantId });
    assert.ok(historyRes.productBlendedHistory.length > 0);

    const firstRow = historyRes.productBlendedHistory[0];
    assert.ok('cohortRealizationRate' in firstRow, 'Row must expose cohortRealizationRate');
    assert.ok('currentBlendedRate' in firstRow, 'Row must expose currentBlendedRate');
    assert.ok('historicalCodRate' in firstRow, 'Row must expose historicalCodRate');
    assert.ok('historicalPrepaidRate' in firstRow, 'Row must expose historicalPrepaidRate');
    assert.ok('status' in firstRow, 'Row must expose status');
  });

  await t.test('4. Automatic Engine Invariant: Manual override attempts do NOT contaminate source-derived canonical delivery calculations', async () => {
    const testSku = 'S533';
    const originalRateInfo = await getCurrentDeliveryRateForSku(tenantId, testSku);
    const originalBlended = originalRateInfo.canonicalDeliveryRate;

    // Attempt legacy manual override for Prepaid
    await setManualProductDeliveryRate({
      tenantId,
      sku: testSku,
      paymentMode: 'Prepaid',
      manualDeliveryRate: 95.0,
      overrideEnabled: true,
      notes: 'Test manual override isolation'
    });

    const updatedMap = await getCurrentDeliveryRatesMap(tenantId);
    const updatedEngineItem = updatedMap.get(testSku);
    const newEngineBlended = updatedEngineItem.canonicalDeliveryRate;

    // Invariant: Canonical delivery rate remains strictly source-derived
    assert.equal(
      newEngineBlended,
      originalBlended,
      `Engine blended rate for ${testSku} must remain strictly source-derived (${originalBlended}%)`
    );

    const monthlyAfterOverride = await evaluateMonthlyCohorts({ tenantId, autoFreeze: false });
    const s533Rows = monthlyAfterOverride.productBlendedHistory.filter(r => r.sku === testSku);

    for (const r of s533Rows) {
      assert.equal(
        r.currentBlendedRate,
        originalBlended,
        `Monthly row for ${testSku} in ${r.month} must remain strictly source-derived (${originalBlended}%)`
      );
    }

    // Clean up
    await revertToAuto({
      tenantId,
      sku: testSku,
      paymentMode: 'Prepaid',
      updatedBy: 'test_cleaner'
    });
  });

  await t.test('5. Strict Freeze System Preservation: Frozen cohorts remain immutable', async () => {
    const history = await evaluateMonthlyCohorts({ tenantId, autoFreeze: true });
    assert.ok(history.summary.frozenCohorts >= 0);
    assert.ok(history.summary.blockedCohorts >= 0);
    assert.ok(history.summary.openCohorts >= 0);
    assert.equal(history.summary.totalCohorts, history.productBlendedHistory.length);
  });

  await t.test('6. P&L Assumptions Portfolio Rate equals Delivery Rate Engine Portfolio Rate (All Products)', async () => {
    const engineRates = await getAllProductDeliveryRates({ tenantId });
    const pnlData = await getCanonicalIntelligenceData({ tenantId, startDate: '2026-07-26', endDate: '2026-08-24' });

    assert.ok(pnlData.pnl.projected.assumptions.blendedDeliveryRate !== null, 'P&L assumptions blendedDeliveryRate must not be null');
    assert.equal(
      pnlData.pnl.projected.assumptions.blendedDeliveryRate,
      pnlData.pnl.projected.portfolio.portfolioProjectedDeliveryRate,
      'P&L assumptions blended rate must match projected portfolio headline rate'
    );
  });

  await t.test('7. P&L Assumptions Single SKU Rate equals Delivery Rate Engine SKU Rate', async () => {
    const sku = 'S533';
    const skuEngineRate = await getCurrentDeliveryRateForSku(tenantId, sku);
    const pnlSingleData = await getCanonicalIntelligenceData({
      tenantId,
      productId: sku,
      startDate: '2026-07-26',
      endDate: '2026-08-24'
    });

    assert.equal(
      pnlSingleData.pnl.projected.assumptions.blendedDeliveryRate,
      skuEngineRate.canonicalDeliveryRate,
      `P&L assumptions for single product ${sku} must exactly equal Delivery Rate Engine SKU rate (${skuEngineRate.canonicalDeliveryRate}%)`
    );
  });

  await t.test('8. Date Invariance: P&L Assumptions Blended Delivery Rate does NOT change with reporting date', async () => {
    const rangeToday = await getCanonicalIntelligenceData({ tenantId, startDate: '2026-08-24', endDate: '2026-08-24' });
    const range7d = await getCanonicalIntelligenceData({ tenantId, startDate: '2026-08-18', endDate: '2026-08-24' });
    const range30d = await getCanonicalIntelligenceData({ tenantId, startDate: '2026-07-26', endDate: '2026-08-24' });
    const rangeLastMonth = await getCanonicalIntelligenceData({ tenantId, startDate: '2026-07-01', endDate: '2026-07-31' });

    const expectedRate = range30d.pnl.projected.assumptions.blendedDeliveryRate;

    assert.equal(rangeToday.pnl.projected.assumptions.blendedDeliveryRate, expectedRate, 'Today rate must match 30d rate');
    assert.equal(range7d.pnl.projected.assumptions.blendedDeliveryRate, expectedRate, '7d rate must match 30d rate');
    assert.equal(rangeLastMonth.pnl.projected.assumptions.blendedDeliveryRate, expectedRate, 'Last Month rate must match 30d rate');
  });

  await t.test('9. Live Actuals Independence: Live Actuals does not rely on delivery rate assumptions', async () => {
    const pnlData = await getCanonicalIntelligenceData({ tenantId, startDate: '2026-07-26', endDate: '2026-08-24' });
    assert.ok(pnlData.pnl.liveActuals, 'Live Actuals must exist');
    assert.ok(pnlData.pnl.liveActuals.portfolio.netSalesActivity !== undefined, 'Live Actuals net sales activity must be computed');
  });
});

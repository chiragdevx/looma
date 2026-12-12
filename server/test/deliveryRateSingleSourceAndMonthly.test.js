import test from 'node:test';
import assert from 'node:assert/strict';
import { 
  getAllProductDeliveryRates, 
  getCurrentDeliveryRatesMap, 
  getCurrentDeliveryRateForSku,
  evaluateMonthlyCohorts,
  backfillHistoricalMonthlyCohorts,
  getMonthlyCohortHistory
} from '../services/productDeliveryRateService.js';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';

test('LOOMA Delivery Rate Engine Single Source & Date-Invariance Test Suite', async (t) => {
  const tenantId = 'buddhaji';

  await t.test('1. getCurrentDeliveryRatesMap should return valid Map with normalized SKUs', async () => {
    const rateMap = await getCurrentDeliveryRatesMap(tenantId);
    assert.ok(rateMap instanceof Map, 'rateMap should be an instance of Map');
    assert.ok(rateMap.size > 0, 'rateMap should contain catalog products');
    
    for (const [sku, p] of rateMap.entries()) {
      assert.equal(typeof sku, 'string');
      assert.ok(p.cod !== undefined, `Product ${sku} must have cod delivery model`);
      assert.ok(p.prepaid !== undefined, `Product ${sku} must have prepaid delivery model`);
      assert.ok(p.blended !== undefined, `Product ${sku} must have blended delivery model`);
    }
  });

  await t.test('2. P&L Intelligence should use current canonical delivery rates date-invariantly', async () => {
    const rateMap = await getCurrentDeliveryRatesMap(tenantId);
    
    // Test across various presets
    const presets = ['yesterday', 'last7d', 'last30d'];
    for (const preset of presets) {
      const pnlData = await getCanonicalIntelligenceData({ tenantId, preset });
      const leaderboard = pnlData.projectedProductLeaderboard || [];
      
      for (const row of leaderboard) {
        const canonical = rateMap.get(row.sku);
        if (canonical && canonical.blended?.canonicalDeliveryRate !== null) {
          assert.equal(
            row.blendedDeliveryRate,
            canonical.blended.canonicalDeliveryRate,
            `SKU ${row.sku} blendedDeliveryRate in P&L preset=${preset} must match Delivery Engine (${canonical.blended.canonicalDeliveryRate}%)`
          );
          assert.equal(
            row.canonicalDeliveryRate,
            canonical.blended.canonicalDeliveryRate,
            `SKU ${row.sku} canonicalDeliveryRate in P&L preset=${preset} must match Delivery Engine`
          );
        }
      }
    }
  });

  await t.test('3. backfillHistoricalMonthlyCohorts should return structured statistics and portfolio history', async () => {
    const res = await backfillHistoricalMonthlyCohorts({ tenantId });
    assert.equal(res.success, true);
    assert.ok(typeof res.monthsStored === 'number');
    assert.ok(Array.isArray(res.monthsList));
    assert.ok(Array.isArray(res.portfolioHistory));
    assert.ok(typeof res.frozenCohorts === 'number');
    assert.ok(typeof res.blockedCohorts === 'number');
    assert.ok(typeof res.openCohorts === 'number');
    assert.ok(typeof res.totalCohorts === 'number');

    // Verify status rules on portfolio history
    for (const p of res.portfolioHistory) {
      if (p.isCurrentMonth) {
        assert.equal(p.status, 'OPEN', `Current month ${p.month} must have status OPEN`);
      } else if (p.unresolvedOrders > 0) {
        assert.equal(p.status, 'CLOSE_BLOCKED', `Historical month ${p.month} with unresolved orders must be CLOSE_BLOCKED`);
      } else if (p.totalOrders > 0) {
        assert.equal(p.status, 'FROZEN', `Historical month ${p.month} with 0 unresolved orders must be FROZEN`);
      }
    }
  });

  await t.test('4. getMonthlyCohortHistory should read persisted cohorts without error', async () => {
    const res = await getMonthlyCohortHistory({ tenantId });
    assert.ok(res.summary);
    assert.ok(Array.isArray(res.portfolioHistory));
    assert.ok(Array.isArray(res.productBlendedHistory));

    // Drilldown by specific SKU
    if (res.productBlendedHistory.length > 0) {
      const firstSku = res.productBlendedHistory[0].sku;
      const skuRes = await getMonthlyCohortHistory({ tenantId, sku: firstSku });
      assert.equal(skuRes.sku, firstSku);
      assert.ok(skuRes.productBlendedHistory.every(r => r.sku === firstSku));
    }
  });
});

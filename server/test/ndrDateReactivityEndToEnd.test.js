import test from 'node:test';
import assert from 'node:assert/strict';
import { getAutoNdrRecoveryStats, getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

test('LOOMA NDR Dynamic Range Reactivity & End-to-End State Parity Suite', async (t) => {

  await t.test('GATE 1: Maximum and Last 30 Days return distinct cohorts', async () => {
    const maxStats = await getAutoNdrRecoveryStats('buddhaji', { preset: 'maximum' });
    const last30Stats = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last_30d' });

    assert.equal(maxStats.rangeLabel, 'MAXIMUM');
    assert.equal(last30Stats.rangeLabel, 'LAST 30 DAYS');

    // Distinct total counts (145 vs 126)
    assert.equal(maxStats.totalNdrCases, 145, 'Maximum includes all 145 NDR history rows');
    assert.equal(last30Stats.totalNdrCases, 126, 'Last 30 Days strictly isolates 126 cohort rows');

    // Delivered counts (46 vs 39)
    assert.equal(maxStats.deliveredCases, 46, 'Maximum has 46 delivered NDR cases');
    assert.equal(last30Stats.deliveredCases, 39, 'Last 30 Days has 39 delivered NDR cases');

    // RTO counts (78 vs 66)
    assert.equal(maxStats.finalRtoCases, 78, 'Maximum has 78 RTO cases');
    assert.equal(last30Stats.finalRtoCases, 66, 'Last 30 Days has 66 RTO cases');
  });

  await t.test('GATE 2: Last 30 Days and Last 7 Days return distinct cohorts and percentages', async () => {
    const last30Stats = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last_30d' });
    const last7Stats = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last_7d' });

    assert.equal(last7Stats.rangeLabel, 'LAST 7 DAYS');
    assert.equal(last7Stats.totalNdrCases, 13, 'Last 7 Days isolates 13 NDR cases');
    assert.equal(last7Stats.deliveredCases, 1, 'Last 7 Days has 1 delivered case');
    assert.equal(last7Stats.finalRtoCases, 5, 'Last 7 Days has 5 RTO cases');
    assert.equal(last7Stats.activeUnresolvedCases, 7, 'Last 7 Days has 7 open cases');
    assert.equal(last7Stats.resolvedCases, 6, 'Resolved = 1 + 5 = 6');
    assert.equal(last7Stats.activeRatePct, 16.7, 'Recovery = 1 / 6 = 16.7%');

    assert.notEqual(last30Stats.activeRatePct, last7Stats.activeRatePct, 'Recovery % must differ between 30d (37.1%) and 7d (16.7%)');
  });

  await t.test('GATE 3: This Month isolates current calendar month cohort', async () => {
    const thisMonthStats = await getAutoNdrRecoveryStats('buddhaji', { preset: 'this_month' });

    assert.equal(thisMonthStats.rangeLabel, 'THIS MONTH');
    assert.equal(thisMonthStats.totalNdrCases, 97);
    assert.equal(thisMonthStats.deliveredCases, 29);
    assert.equal(thisMonthStats.finalRtoCases, 47);
    assert.equal(thisMonthStats.activeUnresolvedCases, 21);
    assert.equal(thisMonthStats.resolvedCases, 76);
    assert.equal(thisMonthStats.activeRatePct, 38.2);
  });

  await t.test('GATE 4: Custom date range strictly constrains evaluation interval', async () => {
    const customStats = await getAutoNdrRecoveryStats('buddhaji', {
      preset: 'custom',
      startDate: '2026-08-01',
      endDate: '2026-08-15'
    });

    assert.equal(customStats.rangeLabel, '2026-08-01 – 2026-08-15');
    assert.equal(customStats.totalNdrCases, 58);
    assert.equal(customStats.deliveredCases, 25);
    assert.equal(customStats.finalRtoCases, 29);
    assert.equal(customStats.activeUnresolvedCases, 4);
    assert.equal(customStats.resolvedCases, 54);
    assert.equal(customStats.activeRatePct, 46.3);
  });

  await t.test('GATE 5: Delivery Rate engine embedded ndrStats matches direct NDR endpoint across all presets', async () => {
    const presets = ['maximum', 'last_30d', 'last_7d', 'this_month'];
    for (const p of presets) {
      const direct = await getAutoNdrRecoveryStats('buddhaji', { preset: p });
      const dr = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: p });

      assert.equal(dr.ndrStats.activeRatePct, direct.activeRatePct, `Embedded NDR rate must equal direct NDR rate for ${p}`);
      assert.equal(dr.ndrStats.totalNdrCases, direct.totalNdrCases, `Embedded total NDR must equal direct total for ${p}`);
      assert.equal(dr.ndrStats.deliveredCases, direct.deliveredCases, `Embedded delivered must equal direct delivered for ${p}`);
      assert.equal(dr.ndrStats.finalRtoCases, direct.finalRtoCases, `Embedded RTO must equal direct RTO for ${p}`);
    }
  });

  await t.test('GATE 6: Invariant category exclusivity holds across all ranges', async () => {
    const ranges = [
      { preset: 'maximum' },
      { preset: 'last_30d' },
      { preset: 'last_7d' },
      { preset: 'this_month' },
      { preset: 'custom', startDate: '2026-08-01', endDate: '2026-08-15' }
    ];

    for (const r of ranges) {
      const stats = await getAutoNdrRecoveryStats('buddhaji', r);
      assert.equal(stats.totalNdrCases, stats.deliveredCases + stats.finalRtoCases + stats.activeUnresolvedCases);
      assert.equal(stats.resolvedCases, stats.deliveredCases + stats.finalRtoCases);
      if (stats.resolvedCases > 0) {
        assert.equal(stats.activeRatePct, Number(((stats.deliveredCases / stats.resolvedCases) * 100).toFixed(1)));
      }
    }
  });

});

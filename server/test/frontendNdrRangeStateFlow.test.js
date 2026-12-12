import test from 'node:test';
import assert from 'node:assert/strict';
import { getAutoNdrRecoveryStats, getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

test('LOOMA Frontend Dynamic Range State Flow & Delivery Rate Parity Suite', async (t) => {

  await t.test('GATE 1: Last 7 Days (snake_case and camelCase preset) returns LAST 7 DAYS', async () => {
    const resSnake = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last_7d' });
    const resCamel = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last7d' });

    assert.equal(resSnake.rangeLabel, 'LAST 7 DAYS');
    assert.equal(resCamel.rangeLabel, 'LAST 7 DAYS');
    assert.equal(resSnake.deliveredCases, 1);
    assert.equal(resSnake.finalRtoCases, 5);
    assert.equal(resSnake.activeUnresolvedCases, 5);
    assert.equal(resSnake.totalNdrCases, 11);
    assert.equal(resSnake.activeRatePct, 16.7);
  });

  await t.test('GATE 2: Last 30 Days (snake_case and camelCase preset) returns LAST 30 DAYS', async () => {
    const resSnake = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last_30d' });
    const resCamel = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last30d' });

    assert.equal(resSnake.rangeLabel, 'LAST 30 DAYS');
    assert.equal(resCamel.rangeLabel, 'LAST 30 DAYS');
    assert.equal(resSnake.deliveredCases, 39);
    assert.equal(resSnake.finalRtoCases, 66);
    assert.equal(resSnake.activeUnresolvedCases, 19);
    assert.equal(resSnake.totalNdrCases, 124);
    assert.equal(resSnake.activeRatePct, 37.1);
  });

  await t.test('GATE 3: This Month (this_month and thisMonth) returns THIS MONTH', async () => {
    const resSnake = await getAutoNdrRecoveryStats('buddhaji', { preset: 'this_month' });
    const resCamel = await getAutoNdrRecoveryStats('buddhaji', { preset: 'thisMonth' });

    assert.equal(resSnake.rangeLabel, 'THIS MONTH');
    assert.equal(resCamel.rangeLabel, 'THIS MONTH');
    assert.equal(resSnake.deliveredCases, 29);
    assert.equal(resSnake.finalRtoCases, 47);
    assert.equal(resSnake.activeUnresolvedCases, 19);
    assert.equal(resSnake.totalNdrCases, 95);
    assert.equal(resSnake.activeRatePct, 38.2);
  });

  await t.test('GATE 4: Maximum preset returns MAXIMUM with full available history', async () => {
    const res = await getAutoNdrRecoveryStats('buddhaji', { preset: 'maximum' });

    assert.equal(res.rangeLabel, 'MAXIMUM');
    assert.equal(res.deliveredCases, 46);
    assert.equal(res.finalRtoCases, 78);
    assert.equal(res.activeUnresolvedCases, 19);
    assert.equal(res.totalNdrCases, 143);
    assert.equal(res.activeRatePct, 37.1);
    assert.equal(res.availableFrom, '2026-07-14');
    assert.equal(res.sourceCoverage, '100% of locally synced Shiprocket AWBs');
  });

  await t.test('GATE 5: Custom start and end timestamps return formatted range', async () => {
    const res = await getAutoNdrRecoveryStats('buddhaji', { startDate: '2026-08-01', endDate: '2026-08-15' });

    assert.equal(res.rangeLabel, '2026-08-01 – 2026-08-15');
    assert.equal(res.deliveredCases, 25);
    assert.equal(res.finalRtoCases, 29);
    assert.equal(res.activeUnresolvedCases, 4);
    assert.equal(res.totalNdrCases, 58);
    assert.equal(res.activeRatePct, 46.3);
  });

  await t.test('GATE 6: getAllProductDeliveryRates passes selected range into embedded ndrRecoveryStats', async () => {
    const dr7 = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'last_7d' });
    const dr30 = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'last_30d' });
    const drMax = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'maximum' });

    assert.equal(dr7.ndrRecoveryStats.rangeLabel, 'LAST 7 DAYS');
    assert.equal(dr7.ndrRecoveryStats.activeRatePct, 16.7);

    assert.equal(dr30.ndrRecoveryStats.rangeLabel, 'LAST 30 DAYS');
    assert.equal(dr30.ndrRecoveryStats.activeRatePct, 37.1);

    assert.equal(drMax.ndrRecoveryStats.rangeLabel, 'MAXIMUM');
    assert.equal(drMax.ndrRecoveryStats.activeRatePct, 37.1);
  });

  await t.test('GATE 7: Invariant OPEN + DELIVERED + RTO = TOTAL holds across every range', async () => {
    const presets = ['last_7d', 'last_30d', 'this_month', 'maximum'];
    for (const p of presets) {
      const res = await getAutoNdrRecoveryStats('buddhaji', { preset: p });
      assert.equal(res.totalNdrCases, res.deliveredCases + res.finalRtoCases + res.activeUnresolvedCases);
      if (res.resolvedCases > 0) {
        const expectedRate = Number(((res.deliveredCases / res.resolvedCases) * 100).toFixed(1));
        assert.equal(res.activeRatePct, expectedRate);
      }
    }
  });

});

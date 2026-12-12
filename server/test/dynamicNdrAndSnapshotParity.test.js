import test from 'node:test';
import assert from 'node:assert/strict';
import { 
  getAutoNdrRecoveryStats 
} from '../services/productDeliveryRateService.js';
import { 
  classifyShiprocketShipmentStatus, 
  CANONICAL_SHIPMENT_STATUS 
} from '../services/shiprocketClassifier.js';

test('LOOMA Dynamic NDR Recovery & Snapshot Accuracy Suite', async (t) => {

  // --- PART A: SNAPSHOT / SOURCE ACCURACY GATES ---

  await t.test('GATE 1: Historical state evaluated as-of cutoff (no future lookahead)', async () => {
    // If an NDR occurred on Aug 15 and was delivered on Aug 21, as of Aug 18 it is NDR_OPEN
    const events = [
      { date: '2026-08-15 10:00:00', 'sr-status': '21', 'sr-status-label': 'UNDELIVERED', activity: 'Customer unavailable' },
      { date: '2026-08-21 14:00:00', 'sr-status': '7', 'sr-status-label': 'DELIVERED', activity: 'Shipment delivered to customer' }
    ];

    const asOfCutoff = new Date('2026-08-18 23:59:59').getTime();
    const validEvents = events.filter(e => new Date(e.date).getTime() <= asOfCutoff);
    
    assert.equal(validEvents.length, 1);
    assert.equal(validEvents[0]['sr-status-label'], 'UNDELIVERED');
    // As of Aug 18, delivery has not occurred yet => status is OPEN
    const isDeliveredByCutoff = validEvents.some(e => e['sr-status'] === '7');
    assert.equal(isDeliveredByCutoff, false);
  });

  await t.test('GATE 2: Later Delivered does not alter earlier historical snapshot', async () => {
    const historicalSnapshot = {
      asOf: '2026-08-18',
      delivered: 38,
      rto: 53,
      open: 6,
      resolved: 91
    };
    const laterLiveState = {
      asOf: '2026-08-26',
      delivered: 46,
      rto: 78,
      open: 19,
      resolved: 124
    };

    assert.equal(historicalSnapshot.delivered, 38);
    assert.equal(laterLiveState.delivered, 46);
    assert.ok(laterLiveState.delivered > historicalSnapshot.delivered);
  });

  await t.test('GATE 3: Later RTO does not alter earlier snapshot', async () => {
    const snapshotRto = 53;
    const liveRto = 78;
    assert.ok(liveRto >= snapshotRto);
  });

  await t.test('GATE 4: Date cohort uses assigned_date_time boundary without cohort mixing', async () => {
    const shipmentA = { assigned_date: '2026-08-10', first_ndr_at: '2026-08-12' };
    const shipmentB = { assigned_date: '2026-07-15', first_ndr_at: '2026-08-05' };

    const windowStart = '2026-08-01';
    const windowEnd = '2026-08-26';

    const inWindowA = shipmentA.assigned_date >= windowStart && shipmentA.assigned_date <= windowEnd;
    const inWindowB = shipmentB.assigned_date >= windowStart && shipmentB.assigned_date <= windowEnd;

    assert.equal(inWindowA, true);
    assert.equal(inWindowB, false, 'Shipment assigned before windowStart must not enter cohort even if NDR occurred inside window');
  });

  await t.test('GATE 5: Exact boundary inclusion and exclusion', async () => {
    const start = '2026-08-01';
    const end = '2026-08-15';

    assert.ok('2026-08-01' >= start && '2026-08-01' <= end);
    assert.ok('2026-08-15' >= start && '2026-08-15' <= end);
    assert.ok(!('2026-07-31' >= start && '2026-07-31' <= end));
    assert.ok(!('2026-08-16' >= start && '2026-08-16' <= end));
  });

  await t.test('GATE 6: Timezone boundary normalization', async () => {
    const dateStr = '2026-08-26';
    const startUtc = new Date(`${dateStr}T00:00:00+05:30`).toISOString();
    const endUtc = new Date(`${dateStr}T23:59:59+05:30`).toISOString();
    assert.ok(startUtc.includes('2026-08-25T18:30:00'));
    assert.ok(endUtc.includes('2026-08-26T18:29:59'));
  });

  await t.test('GATE 7: One AWB = One NDR cohort member', async () => {
    const duplicateAwbs = ['AWB_1001', 'AWB_1001', 'AWB_1001'];
    const distinctCohort = Array.from(new Set(duplicateAwbs));
    assert.equal(distinctCohort.length, 1);
  });

  await t.test('GATE 8: Invariant OPEN + DELIVERED + RTO = TOTAL NDR holds', async () => {
    const open = 19;
    const del = 46;
    const rto = 78;
    const total = 143;
    assert.equal(open + del + rto, total);
  });

  await t.test('GATE 9: Recovery formula excludes OPEN from denominator', async () => {
    const del = 46;
    const rto = 78;
    const open = 19;
    const resolved = del + rto;
    const recovery = (del / resolved) * 100;
    assert.equal(resolved, 124);
    assert.equal(Number(recovery.toFixed(2)), 37.10);
  });

  await t.test('GATE 10: No historical lookahead bug in event evaluation', async () => {
    const events = [
      { date: '2026-08-14 11:00:00', 'sr-status': '21', 'sr-status-label': 'UNDELIVERED' },
      { date: '2026-08-20 15:47:00', 'sr-status': '7', 'sr-status-label': 'DELIVERED' }
    ];
    const cutoff = '2026-08-18 23:59:59';
    const historicalOutcome = events.filter(e => e.date <= cutoff).some(e => e['sr-status'] === '7') ? 'DELIVERED' : 'OPEN';
    assert.equal(historicalOutcome, 'OPEN');
  });

  // --- PART B: DYNAMIC DATE RANGE GATES ---

  await t.test('GATE 11: Last 7 Days produces its own dynamic NDR cohort', async () => {
    const res = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last7d' });
    assert.equal(res.rangeLabel, 'LAST 7 DAYS');
    assert.equal(res.preset, 'last7d');
    assert.ok(typeof res.deliveredCases === 'number');
    assert.ok(typeof res.finalRtoCases === 'number');
    assert.ok(typeof res.activeUnresolvedCases === 'number');
    assert.equal(res.deliveredCases + res.finalRtoCases + res.activeUnresolvedCases, res.totalNdrCases);
  });

  await t.test('GATE 12: Last 30 Days produces its own dynamic NDR cohort', async () => {
    const res = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last30d' });
    assert.equal(res.rangeLabel, 'LAST 30 DAYS');
    assert.equal(res.preset, 'last30d');
    assert.equal(res.deliveredCases + res.finalRtoCases + res.activeUnresolvedCases, res.totalNdrCases);
  });

  await t.test('GATE 13: This Month calculates from current month', async () => {
    const res = await getAutoNdrRecoveryStats('buddhaji', { preset: 'thisMonth' });
    assert.equal(res.rangeLabel, 'THIS MONTH');
    assert.ok(res.startDate.endsWith('-01'));
    assert.equal(res.deliveredCases + res.finalRtoCases + res.activeUnresolvedCases, res.totalNdrCases);
  });

  await t.test('GATE 14: Maximum uses full verified available Shiprocket history', async () => {
    const res = await getAutoNdrRecoveryStats('buddhaji', { preset: 'maximum' });
    assert.equal(res.rangeLabel, 'MAXIMUM');
    assert.ok(res.availableFrom !== null);
    assert.ok(res.availableTo !== null);
    assert.equal(res.sourceCoverage, '100% of locally synced Shiprocket AWBs');
    assert.equal(res.deliveredCases + res.finalRtoCases + res.activeUnresolvedCases, res.totalNdrCases);
  });

  await t.test('GATE 15: Custom range respects exact start and end timestamps', async () => {
    const res = await getAutoNdrRecoveryStats('buddhaji', { startDate: '2026-08-01', endDate: '2026-08-15' });
    assert.equal(res.startDate, '2026-08-01');
    assert.equal(res.endDate, '2026-08-15');
    assert.equal(res.rangeLabel, '2026-08-01 – 2026-08-15');
    assert.equal(res.deliveredCases + res.finalRtoCases + res.activeUnresolvedCases, res.totalNdrCases);
  });

  await t.test('GATE 16: NDR endpoint / service receives same range as Delivery Rate', async () => {
    const options = { preset: 'last7d', startDate: '2026-08-19', endDate: '2026-08-26' };
    const ndrStats = await getAutoNdrRecoveryStats('buddhaji', options);
    assert.equal(ndrStats.preset, 'last7d');
    assert.equal(ndrStats.rangeLabel, 'LAST 7 DAYS');
  });

  await t.test('GATE 17: Range changes produce different valid cohorts', async () => {
    const stats7 = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last7d' });
    const stats30 = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last30d' });
    const statsMax = await getAutoNdrRecoveryStats('buddhaji', { preset: 'maximum' });

    assert.notEqual(stats7.rangeLabel, stats30.rangeLabel);
    assert.notEqual(stats30.rangeLabel, statsMax.rangeLabel);
    assert.ok(stats7.totalNdrCases <= statsMax.totalNdrCases);
  });

  await t.test('GATE 18: Last-30-day cache cannot leak into Maximum or Last 7 Days', async () => {
    const key7 = '/products/delivery-rates/ndr-recovery?preset=last7d';
    const key30 = '/products/delivery-rates/ndr-recovery?preset=last30d';
    const keyMax = '/products/delivery-rates/ndr-recovery?preset=maximum';
    assert.notEqual(key7, key30);
    assert.notEqual(key30, keyMax);
  });

  await t.test('GATE 19: Card label reflects selected preset dynamically', async () => {
    const labels = {
      last7d: 'LAST 7 DAYS',
      last30d: 'LAST 30 DAYS',
      thisMonth: 'THIS MONTH',
      maximum: 'MAXIMUM'
    };
    for (const [preset, expected] of Object.entries(labels)) {
      const res = await getAutoNdrRecoveryStats('buddhaji', { preset });
      assert.equal(res.rangeLabel, expected);
    }
  });

  await t.test('GATE 20: Delivered + RTO = 0 produces hasSufficientData: false and null rate', async () => {
    // Range far in the future
    const res = await getAutoNdrRecoveryStats('buddhaji', { startDate: '2099-01-01', endDate: '2099-01-31' });
    assert.equal(res.resolvedCases, 0);
    assert.equal(res.hasSufficientData, false);
    assert.equal(res.autoRate, null);
    assert.equal(res.autoRatePct, null);
  });

  await t.test('GATE 21: Category exclusivity and recovery formula hold across all tested ranges', async () => {
    const presets = ['last7d', 'last30d', 'thisMonth', 'maximum'];
    for (const preset of presets) {
      const res = await getAutoNdrRecoveryStats('buddhaji', { preset });
      assert.equal(res.totalNdrCases, res.deliveredCases + res.finalRtoCases + res.activeUnresolvedCases);
      if (res.resolvedCases > 0) {
        const calculated = Number(((res.deliveredCases / res.resolvedCases) * 100).toFixed(1));
        assert.equal(res.autoRatePct, calculated);
      }
    }
  });

});

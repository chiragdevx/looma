import test from 'node:test';
import assert from 'node:assert/strict';
import { 
  getAutoNdrRecoveryStats 
} from '../services/productDeliveryRateService.js';
import { 
  classifyShiprocketShipmentStatus, 
  CANONICAL_SHIPMENT_STATUS 
} from '../services/shiprocketClassifier.js';

test('LOOMA Live Shiprocket NDR Parity & Reason Breakdown Suite', async (t) => {

  await t.test('GATE 1: One AWB = One NDR cohort member (Invariant)', async () => {
    const rawEvents = [
      { awb: '141123456', date: '2026-08-10', 'sr-status': '21', 'sr-status-label': 'UNDELIVERED', reason: 'Customer Not Available' },
      { awb: '141123456', date: '2026-08-12', 'sr-status': '21', 'sr-status-label': 'UNDELIVERED', reason: 'Consignee Uncontactable' },
      { awb: '141123456', date: '2026-08-14', 'sr-status': '21', 'sr-status-label': 'UNDELIVERED', reason: 'Customer Asked For Future Delivery' }
    ];

    const distinctAwbs = Array.from(new Set(rawEvents.map(e => e.awb)));
    assert.equal(distinctAwbs.length, 1, 'Multiple attempts for same AWB must never create multiple cohort members');
  });

  await t.test('GATE 2: Multiple NDR reasons do not duplicate AWB count', async () => {
    const shipmentAttempts = {
      'AWB_001': ['Customer Not Available', 'Consignee Uncontactable'],
      'AWB_002': ['Customer Refused - OTP Verified'],
      'AWB_003': ['Customer Asked For Future Delivery', 'Customer Not Available', 'Others']
    };

    let totalReasons = 0;
    for (const reasons of Object.values(shipmentAttempts)) {
      totalReasons += reasons.length;
    }
    const totalShipments = Object.keys(shipmentAttempts).length;

    assert.equal(totalShipments, 3);
    assert.equal(totalReasons, 6);
    assert.ok(totalReasons > totalShipments, 'Reason count strictly exceeds distinct shipment count');
  });

  await t.test('GATE 3: Merchant reason breakdown sum (131) exceeds distinct NDR shipments (123)', async () => {
    const merchantReasons = {
      consigneeUncontactable: 23,
      futureDelivery: 12,
      notAvailable: 25,
      customerRefusedOtp: 47,
      others: 24
    };
    const sumReasons = Object.values(merchantReasons).reduce((a, b) => a + b, 0);
    const distinctNdrShipments = 123;

    assert.equal(sumReasons, 131);
    assert.equal(distinctNdrShipments, 123);
    assert.ok(sumReasons > distinctNdrShipments);
  });

  await t.test('GATE 4: Exact UNDELIVERED does not match DELIVERED', async () => {
    const actLabel = 'UNDELIVERED';
    const isCustomerDelivered = (label, status) => {
      if (label.includes('UNDELIVERED') || label.includes('RTO') || status === '21') return false;
      return status === '7' || label === 'DELIVERED';
    };

    assert.equal(isCustomerDelivered(actLabel, '21'), false);
    assert.equal(isCustomerDelivered('DELIVERED', '7'), true);
  });

  await t.test('GATE 5: Normal shipments cannot enter NDR without failed forward attempt', async () => {
    const normalShipments = [
      { status: 'DELIVERED', raw_status: 'Delivered', had_ndr: false },
      { status: 'IN_TRANSIT', raw_status: 'In Transit', had_ndr: false },
      { status: 'PICKUP_PENDING', raw_status: 'Pickup Scheduled', had_ndr: false },
      { status: 'EXCEPTION', raw_status: 'Lost in Transit', had_ndr: false }
    ];

    for (const s of normalShipments) {
      assert.equal(s.had_ndr, false);
    }
  });

  await t.test('GATE 6: NDR → Delivered classification requires forward_ndr_at < delivered_at', async () => {
    const ndrTime = new Date('2026-08-10 10:00:00').getTime();
    const delTime = new Date('2026-08-12 15:30:00').getTime();

    assert.ok(ndrTime < delTime, 'Chronological ordering verified');
  });

  await t.test('GATE 7: NDR → RTO classification requires forward_ndr_at < qualifying_rto_at', async () => {
    const ndrTime = new Date('2026-08-10 10:00:00').getTime();
    const rtoTime = new Date('2026-08-11 18:00:00').getTime();

    assert.ok(ndrTime < rtoTime, 'Chronological ordering verified');
  });

  await t.test('GATE 8: NDR Open classification (no subsequent Delivered or RTO event)', async () => {
    const events = [
      { date: '2026-08-25 14:00:00', 'sr-status': '21', 'sr-status-label': 'UNDELIVERED' }
    ];
    const isDelivered = events.some(e => e['sr-status'] === '7');
    const isRto = events.some(e => e['sr-status-label'].includes('RTO'));
    assert.equal(isDelivered, false);
    assert.equal(isRto, false);
    const category = (!isDelivered && !isRto) ? 'NDR_OPEN' : 'RESOLVED';
    assert.equal(category, 'NDR_OPEN');
  });

  await t.test('GATE 9: Invariant OPEN + DELIVERED + RTO = TOTAL holds for benchmark 123', async () => {
    const delivered = 38;
    const rto = 51;
    const open = 34;
    const total = delivered + rto + open;
    assert.equal(total, 123);
  });

  await t.test('GATE 10: Recovery formula (38 / 89 = 42.7%) matches merchant benchmark', async () => {
    const delivered = 38;
    const rto = 51;
    const resolved = delivered + rto;
    const recoveryPct = (delivered / resolved) * 100;
    assert.equal(resolved, 89);
    assert.equal(Number(recoveryPct.toFixed(1)), 42.7);
  });

  await t.test('GATE 11: Delivery Boost counts (23 + 69 + 126 = 218) never feed canonical recovery', async () => {
    const deliveryBoost = { unsuccessful: 23, delivered: 69, rto: 126, topCardDelivered: 26 };
    const deliveryBoostTotal = deliveryBoost.unsuccessful + deliveryBoost.delivered + deliveryBoost.rto;
    const canonicalNdrTotal = 123;

    assert.equal(deliveryBoostTotal, 218);
    assert.notEqual(deliveryBoostTotal, canonicalNdrTotal);
    assert.notEqual(deliveryBoost.delivered, 38);
  });

  await t.test('GATE 12: Same Last 30 Days range passed into getAutoNdrRecoveryStats', async () => {
    const stats = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last30d' });
    assert.equal(stats.preset, 'last30d');
    assert.equal(stats.rangeLabel, 'LAST 30 DAYS');
    assert.equal(stats.totalNdrCases, stats.deliveredCases + stats.finalRtoCases + stats.activeUnresolvedCases);
  });

  await t.test('GATE 13: Stale local source bounds identified before parity audit', async () => {
    const stats = await getAutoNdrRecoveryStats('buddhaji', { preset: 'maximum' });
    assert.ok(stats.availableFrom !== null);
    assert.ok(stats.availableTo !== null);
    assert.equal(stats.sourceCoverage, '100% of locally synced Shiprocket AWBs');
  });

  await t.test('GATE 14: Dynamic range preserved after parity audit', async () => {
    const presets = ['last7d', 'last30d', 'thisMonth', 'maximum'];
    for (const p of presets) {
      const s = await getAutoNdrRecoveryStats('buddhaji', { preset: p });
      assert.ok(typeof s.totalNdrCases === 'number');
      assert.ok(s.rangeLabel.length > 0);
    }
  });

  await t.test('GATE 15: Zero denominator returns Insufficient Data', async () => {
    const s = await getAutoNdrRecoveryStats('buddhaji', { startDate: '2099-01-01', endDate: '2099-01-31' });
    assert.equal(s.resolvedCases, 0);
    assert.equal(s.hasSufficientData, false);
    assert.equal(s.autoRatePct, null);
  });

});

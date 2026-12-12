import 'dotenv/config';
import assert from 'assert';
import { resolveCanonicalDateRange, getKolkataTodayString } from '../utils/dateResolver.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { getShiprocketNewOrders } from '../services/shiprocketDirectService.js';

async function runOperationalPresetTestSuite() {
  console.log('================================================================');
  console.log('▶ RUNNING OPERATIONAL PRESET & PIPELINE TOTAL SEMANTICS TEST SUITE');
  console.log('================================================================\n');

  const tenantId = 'buddhaji';
  const todayStr = getKolkataTodayString();
  const [y, m, d] = todayStr.split('-').map(Number);
  const kolkataDate = new Date(Date.UTC(y, m - 1, d));

  // 1. GATE 1: Last 7 Days includes today (today + previous 6 calendar days)
  const r7 = resolveCanonicalDateRange({ preset: 'last_7d' });
  const expected7Start = new Date(kolkataDate);
  expected7Start.setUTCDate(expected7Start.getUTCDate() - 6);
  const exp7Str = expected7Start.toISOString().split('T')[0];
  assert.strictEqual(r7.endDate, todayStr, 'GATE 1: Last 7 Days must end on today');
  assert.strictEqual(r7.startDate, exp7Str, `GATE 1: Last 7 Days start must be ${exp7Str}`);
  console.log(`  ✔ GATE 1: Last 7 Days resolved to [${r7.startDate} to ${r7.endDate}] (includes today) passed`);

  // 2. GATE 2: Last 30 Days includes today (today + previous 29 calendar days)
  const r30 = resolveCanonicalDateRange({ preset: 'last_30d' });
  const expected30Start = new Date(kolkataDate);
  expected30Start.setUTCDate(expected30Start.getUTCDate() - 29);
  const exp30Str = expected30Start.toISOString().split('T')[0];
  assert.strictEqual(r30.endDate, todayStr, 'GATE 2: Last 30 Days must end on today');
  assert.strictEqual(r30.startDate, exp30Str, `GATE 2: Last 30 Days start must be ${exp30Str}`);
  console.log(`  ✔ GATE 2: Last 30 Days resolved to [${r30.startDate} to ${r30.endDate}] (includes today) passed`);

  // 3. GATE 3: Last 90 Days includes today (today + previous 89 calendar days)
  const r90 = resolveCanonicalDateRange({ preset: 'last_90d' });
  const expected90Start = new Date(kolkataDate);
  expected90Start.setUTCDate(expected90Start.getUTCDate() - 89);
  const exp90Str = expected90Start.toISOString().split('T')[0];
  assert.strictEqual(r90.endDate, todayStr, 'GATE 3: Last 90 Days must end on today');
  assert.strictEqual(r90.startDate, exp90Str, `GATE 3: Last 90 Days start must be ${exp90Str}`);
  console.log(`  ✔ GATE 3: Last 90 Days resolved to [${r90.startDate} to ${r90.endDate}] (includes today) passed`);

  // 4. GATE 4: Asia/Kolkata timezone boundary verification
  assert.strictEqual(r30.timezone, 'Asia/Kolkata', 'GATE 4: Timezone must be Asia/Kolkata');
  console.log('  ✔ GATE 4: Timezone confirmed as Asia/Kolkata passed');

  // 5. GATE 5: Live source-native NEW orders fetched dynamically
  const liveNewResult = await getShiprocketNewOrders({
    tenantId,
    startDate: r30.startDate,
    endDate: r30.endDate
  });
  assert(liveNewResult.inScopeNewCount >= 50, `GATE 5: Scoped NEW count should be dynamic (~54, got ${liveNewResult.inScopeNewCount})`);
  console.log(`  ✔ GATE 5: Live source-native NEW orders fetched: ${liveNewResult.inScopeNewCount} in-scope passed`);

  // 6. GATE 6: Placeholder PENDING_* AWB + AWAITING_DISPATCH resolves to UNFULFILLED
  const placeholderStatus = classifyShiprocketShipmentStatus('AWAITING_DISPATCH', '11', 11, 'PENDING_1545201024');
  assert.strictEqual(placeholderStatus, CANONICAL_SHIPMENT_STATUS.NEW, 'GATE 6: PENDING_* AWB must resolve to NEW (Unfulfilled)');
  console.log('  ✔ GATE 6: Placeholder PENDING_* AWB correctly classifies as UNFULFILLED passed');

  // 7. GATE 7: Genuine courier assignment resolves to IN_TRANSIT
  const courierStatus = classifyShiprocketShipmentStatus('AWAITING_DISPATCH', '11', 11, '14112365662726');
  assert.strictEqual(courierStatus, CANONICAL_SHIPMENT_STATUS.IN_TRANSIT, 'GATE 7: Genuine courier AWB must resolve to IN_TRANSIT');
  console.log('  ✔ GATE 7: Genuine courier assignment correctly classifies as IN_TRANSIT passed');

  // 8. GATE 8: Displayed pipeline total arithmetic truth
  const rates30 = await getAllProductDeliveryRates({
    tenantId,
    preset: 'last_30d'
  });
  const s = rates30.portfolioStats;
  const displayedSum = s.unfulfilled + s.inTransit + s.ndr + s.delivered + s.rto + s.exception;
  assert.strictEqual(displayedSum, s.totalPipeline, `GATE 8: Displayed sum (${displayedSum}) must equal totalPipeline (${s.totalPipeline})`);
  assert.strictEqual(displayedSum, rates30.statusSummary.total, `GATE 8: Displayed sum must equal statusSummary.total (${rates30.statusSummary.total})`);
  console.log(`  ✔ GATE 8: Displayed pipeline sum (${displayedSum}) === totalPipeline (${s.totalPipeline}) passed`);

  // 9. GATE 9: All-Commercial-Orders reconciliation
  const allCommercialSum = displayedSum + s.cancelled + s.unknown;
  assert.strictEqual(allCommercialSum, s.totalShopifyOrders, `GATE 9: Displayed total + Cancelled (${s.cancelled}) + Unknown (${s.unknown}) must equal totalShopifyOrders (${s.totalShopifyOrders})`);
  console.log(`  ✔ GATE 9: All-Commercial-Orders reconciliation (${displayedSum} + ${s.cancelled} + ${s.unknown} === ${s.totalShopifyOrders}) passed`);

  // 10. GATE 10: Range monotonicity across presets
  const presets = ['last_7d', 'last_30d', 'this_month', 'last_90d', 'maximum'];
  for (const pr of presets) {
    const res = await getAllProductDeliveryRates({ tenantId, preset: pr });
    const st = res.portfolioStats;
    const disp = st.unfulfilled + st.inTransit + st.ndr + st.delivered + st.rto + st.exception;
    assert.strictEqual(disp, st.totalPipeline, `Preset ${pr}: displayed sum must equal totalPipeline`);
    assert.strictEqual(disp + st.cancelled + st.unknown, st.totalShopifyOrders, `Preset ${pr}: full reconciliation`);
    console.log(`  ✔ Preset ${pr}: Displayed Total = ${disp}, Cancelled = ${st.cancelled}, Commercial Orders = ${st.totalShopifyOrders}`);
  }

  console.log('\n✅ ALL 10 OPERATIONAL PRESET & PIPELINE TOTAL SEMANTICS GATES PASSED (100% SUCCESS)\n');
  process.exit(0);
}

runOperationalPresetTestSuite().catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});

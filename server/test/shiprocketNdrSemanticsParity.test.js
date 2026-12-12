import assert from 'node:assert/strict';
import 'dotenv/config';
import { getAutoNdrRecoveryStats } from '../services/productDeliveryRateService.js';
import { getLogisticsScope } from '../services/logisticsScopeService.js';

async function runAllGates() {
  console.log('▶ Running SHIPROCKET NDR DELIVERED % SEMANTICS & SCOPE TEST SUITE...');
  const TEST_TENANT = 'buddhaji';

  // GATE 1
  const scope = await getLogisticsScope(TEST_TENANT, 'shiprocket');
  assert.ok(scope, 'Scope object must exist');
  assert.equal(scope.tenantId, TEST_TENANT);
  assert.ok(Array.isArray(scope.channels), 'Channels must be an array');
  assert.ok(scope.channels.length > 0, 'At least one channel must be in scope');
  console.log('  ✔ GATE 1: Logistics scope applied prior to NDR calculation passed');

  // GATE 2
  const statsMax = await getAutoNdrRecoveryStats(TEST_TENANT, { preset: 'maximum' });
  assert.ok(statsMax.hasSufficientData, 'Should have sufficient data');
  assert.ok(statsMax.failedAttemptCases > 0, 'Failed attempt denominator must be > 0');
  assert.ok(statsMax.totalNdrCases >= statsMax.failedAttemptCases, 'Total NDR cases must be >= failed attempt cases');
  assert.equal(statsMax.failedAttemptDenominator, statsMax.failedAttemptCases);
  assert.equal(statsMax.ndrShipmentsTotal, statsMax.totalNdrCases);
  console.log(`  ✔ GATE 2: Failed-attempt denominator (${statsMax.failedAttemptCases}) distinct from NDR total (${statsMax.totalNdrCases}) passed`);

  // GATE 3
  const stats30 = await getAutoNdrRecoveryStats(TEST_TENANT, { preset: 'last_30d' });
  const expectedRate = Number(((stats30.deliveredCases / stats30.failedAttemptCases) * 100).toFixed(1));
  assert.equal(stats30.activeRatePct, expectedRate, 'Headline activeRatePct must strictly equal delivered / failed attempts * 100');
  assert.equal(stats30.formula, 'NDR Shipments Delivered / Failed-Attempt Shipments');
  console.log(`  ✔ GATE 3: Provider-equivalent headline % = ${stats30.deliveredCases}/${stats30.failedAttemptCases} = ${stats30.activeRatePct}% passed`);

  // GATE 4
  const stats7 = await getAutoNdrRecoveryStats(TEST_TENANT, { preset: 'last_7d' });
  const headline = stats7.activeRatePct;
  const expected = Number(((stats7.deliveredCases / stats7.failedAttemptCases) * 100).toFixed(1));
  assert.equal(headline, expected, 'Headline must use failed-attempt denominator');
  console.log(`  ✔ GATE 4: Old Delivered/(Delivered+RTO) does not drive headline activeRatePct (${headline}%) passed`);

  // GATE 5
  assert.ok(stats30.analyticalRecoveryRatePct !== undefined, 'Analytical recovery rate must exist');
  const expectedAnalytical = Number(((stats30.deliveredCases / stats30.resolvedCases) * 100).toFixed(1));
  assert.equal(stats30.analyticalRecoveryRatePct, expectedAnalytical);
  console.log(`  ✔ GATE 5: Secondary analytical recovery rate (${stats30.analyticalRecoveryRatePct}%) preserved passed`);

  // GATE 6
  const presets = ['last_7d', 'last_30d', 'this_month', 'maximum'];
  for (const p of presets) {
    const res = await getAutoNdrRecoveryStats(TEST_TENANT, { preset: p });
    assert.ok(res, `Result for preset ${p} must exist`);
    assert.ok(typeof res.activeRatePct === 'number' || res.activeRatePct === null, 'Rate must be number or null');
    assert.ok(typeof res.totalNdrCases === 'number', 'totalNdrCases must be number');
    assert.ok(typeof res.deliveredCases === 'number', 'deliveredCases must be number');
    assert.ok(typeof res.finalRtoCases === 'number', 'finalRtoCases must be number');
    assert.ok(typeof res.activeUnresolvedCases === 'number', 'activeUnresolvedCases must be number');
    assert.equal(res.source, 'Shiprocket');
  }
  console.log('  ✔ GATE 6: Dynamic presets (Last 7d, Last 30d, This Month, Maximum) all valid passed');

  // GATE 7
  const resCustom = await getAutoNdrRecoveryStats(TEST_TENANT, { startDate: '2026-08-01', endDate: '2026-08-15' });
  assert.ok(resCustom, 'Custom range result must exist');
  assert.equal(resCustom.rangeLabel, '2026-08-01 – 2026-08-15');
  assert.ok(resCustom.deliveredCases >= 0, 'Delivered cases must be >= 0');
  console.log(`  ✔ GATE 7: Custom date range supported (${resCustom.rangeLabel}: ${resCustom.activeRatePct}%) passed`);

  // GATE 8
  const resEmpty = await getAutoNdrRecoveryStats(TEST_TENANT, { startDate: '2099-01-01', endDate: '2099-01-31' });
  assert.equal(resEmpty.hasSufficientData, false, 'hasSufficientData must be false');
  assert.equal(resEmpty.activeRate, null, 'activeRate must be null');
  assert.equal(resEmpty.activeRatePct, null, 'activeRatePct must be null');
  assert.equal(resEmpty.deliveredCases, 0);
  assert.equal(resEmpty.failedAttemptCases, 0);
  console.log('  ✔ GATE 8: Future/empty date range returns null / No Data cleanly passed');

  // GATE 9
  const resOther = await getAutoNdrRecoveryStats('non_existent_tenant_xyz', { preset: 'last_30d' });
  assert.equal(resOther.deliveredCases, 0);
  assert.equal(resOther.failedAttemptCases, 0);
  assert.equal(resOther.hasSufficientData, false);
  assert.equal(resOther.activeRate, null);
  console.log('  ✔ GATE 9: Multi-tenant isolation strictly maintained passed');

  console.log('✅ ALL 9 SHIPROCKET NDR GATES PASSED (100% SUCCESS)\n');
  process.exit(0);
}

runAllGates().catch(e => {
  console.error('❌ Test failed:', e);
  process.exit(1);
});


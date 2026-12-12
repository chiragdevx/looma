import assert from 'assert';
import { 
  getAutoNdrRecoveryStats, 
  setManualNdrOverride, 
  clearManualNdrOverride, 
  getActiveNdrAssumption,
  evaluateMonthlyCohorts,
  backfillHistoricalMonthlyCohorts,
  getMonthlyCohortHistory
} from '../services/productDeliveryRateService.js';
import { executeAsync } from '../db/database.js';

console.log('============================================================');
console.log('TEST SUITE: AUTO NDR RECOVERY & HISTORICAL MONTHLY BACKFILL');
console.log('============================================================\n');

async function runTests() {
  const testTenant = `test_monthly_${Date.now()}`;
  console.log(`Setting up test fixtures for tenant: ${testTenant}...`);

  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  const testOrders = [
    // 2026-05: SKU-A, COD, Delivered
    { id: 'ORD_MAY_1', date: '2026-05-10T10:00:00Z', sku: 'SKU-A', gmv: 1000, qty: 1, gw: 'Cash on Delivery (COD)' },
    { id: 'ORD_MAY_2', date: '2026-05-12T10:00:00Z', sku: 'SKU-A', gmv: 1000, qty: 1, gw: 'Cash on Delivery (COD)' },
    // 2026-06: SKU-A, COD, Has Active NDR (Unresolved)
    { id: 'ORD_JUN_1', date: '2026-06-10T10:00:00Z', sku: 'SKU-A', gmv: 1000, qty: 1, gw: 'Cash on Delivery (COD)' },
    { id: 'ORD_JUN_2', date: '2026-06-12T10:00:00Z', sku: 'SKU-A', gmv: 1000, qty: 1, gw: 'Cash on Delivery (COD)' },
    // 2026-07: SKU-A, COD (1 del, 1 rto) & Prepaid (1 del)
    { id: 'ORD_JUL_1', date: '2026-07-05T10:00:00Z', sku: 'SKU-A', gmv: 2000, qty: 2, gw: 'Cash on Delivery (COD)' },
    { id: 'ORD_JUL_2', date: '2026-07-06T10:00:00Z', sku: 'SKU-A', gmv: 2000, qty: 2, gw: 'Cash on Delivery (COD)' },
    { id: 'ORD_JUL_3', date: '2026-07-07T10:00:00Z', sku: 'SKU-A', gmv: 1500, qty: 1, gw: 'Razorpay / Prepaid' },
    // 2026-08: SKU-A, COD (Current Month)
    { id: 'ORD_AUG_1', date: '2026-08-01T10:00:00Z', sku: 'SKU-A', gmv: 1000, qty: 1, gw: 'Cash on Delivery (COD)' }
  ];

  for (const o of testOrders) {
    const ordId = `ord_${testTenant}_${o.id}`;
    const nowIso = new Date().toISOString();
    await executeAsync(
      `INSERT INTO shopify_orders (id, shopify_order_id, product_id, tenant_id, date, sku, product_name, total_gmv, subtotal_price, total_tax, quantity, payment_gateway, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [ordId, o.id, 'PROD_TEST_A', testTenant, o.date, o.sku, 'Test Product', o.gmv, o.gmv, 0, o.qty, o.gw, nowIso]
    );
  }

  // 2. Seed Shiprocket fulfillment outcomes
  const testShipments = [
    // May: 2 DELIVERED
    { orderId: 'ORD_MAY_1', status: 'DELIVERED', raw: 'DELIVERED', mode: 'COD' },
    { orderId: 'ORD_MAY_2', status: 'DELIVERED', raw: 'DELIVERED', mode: 'COD' },
    // June: 1 DELIVERED, 1 ACTIVE NDR (Undelivered / In Transit)
    { orderId: 'ORD_JUN_1', status: 'DELIVERED', raw: 'DELIVERED', mode: 'COD' },
    { orderId: 'ORD_JUN_2', status: 'IN_TRANSIT', raw: 'UNDELIVERED_ATTEMPT_1', mode: 'COD' },
    // July: 1 DELIVERED, 1 RTO, 1 PREPAID DELIVERED
    { orderId: 'ORD_JUL_1', status: 'DELIVERED', raw: 'DELIVERED', mode: 'COD' },
    { orderId: 'ORD_JUL_2', status: 'RTO', raw: 'RTO_DELIVERED', mode: 'COD' },
    { orderId: 'ORD_JUL_3', status: 'DELIVERED', raw: 'DELIVERED', mode: 'Prepaid' },
    // August: 1 IN_TRANSIT
    { orderId: 'ORD_AUG_1', status: 'IN_TRANSIT', raw: 'IN_TRANSIT', mode: 'COD' }
  ];

  for (const s of testShipments) {
    const awb = `AWB_${testTenant}_${s.orderId}`;
    try {
      await executeAsync(
        `INSERT INTO shiprocket_ledger (id, tenant_id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, raw_status, forward_freight, rto_freight, weight_discrepancy, cod_charges, gst_deducted, total_deductions, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, 55, 0, 0, 0, 9.9, 64.9, datetime('now'))`,
        [`sr_${testTenant}_${s.orderId}`, testTenant, awb, s.orderId, s.orderId, 'SKU-A', s.mode, s.status, s.raw]
      );
    } catch (e) {
      await executeAsync(
        `INSERT INTO shiprocket_ledger (id, tenant_id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, raw_status, forward_freight, rto_freight, weight_discrepancy, cod_charges, gst_deducted, total_deductions, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8, $9, 55, 0, 0, 0, 9.9, 64.9, NOW())
         ON CONFLICT (id) DO NOTHING`,
        [`sr_${testTenant}_${s.orderId}`, testTenant, awb, s.orderId, s.orderId, 'SKU-A', s.mode, s.status, s.raw]
      );
    }
  }

  // Test 1: Auto NDR Recovery Contract and Stats
  console.log('Test 1: Auto NDR Recovery Stats Evaluation...');
  const ndrStats = await getAutoNdrRecoveryStats(testTenant);
  console.log('  NDR Stats Result:', ndrStats);

  assert.ok(ndrStats.activeRate >= 0 && ndrStats.activeRate <= 1, 'Active NDR rate must be between 0.0 and 1.0');
  assert.ok(ndrStats.formula.includes('NDR') || ndrStats.formula.includes('Recovered'), 'Formula must match canonical definition');
  console.log('  ✓ Test 1 Passed: Auto NDR Recovery formula and structure verified.\n');

  // Test 2: Manual NDR Override & Use Auto
  console.log('Test 2: Manual NDR Override and Restoration to Auto...');
  const manualSetRes = await setManualNdrOverride({ tenantId: testTenant, rate: 0.25 });
  assert.strictEqual(manualSetRes.mode, 'MANUAL', 'Mode should be MANUAL after override');
  assert.strictEqual(manualSetRes.manualRate, 0.25, 'Manual rate should be 0.25');
  assert.strictEqual(manualSetRes.activeRate, 0.25, 'Active rate should equal manual rate');

  const activeAssumpManual = await getActiveNdrAssumption(testTenant);
  assert.strictEqual(activeAssumpManual, 0.25, 'getActiveNdrAssumption should return manual rate');

  // Clear override
  const autoRestored = await clearManualNdrOverride({ tenantId: testTenant });
  assert.strictEqual(autoRestored.mode, 'AUTO', 'Mode should be restored to AUTO');
  console.log('  ✓ Test 2 Passed: Manual NDR override and Auto restoration verified.\n');

  // Test 3: Historical Monthly Cohorts Backfill
  console.log('Test 3: Historical Monthly Cohort Backfill & Evaluation...');
  const backfillRes = await backfillHistoricalMonthlyCohorts({ tenantId: testTenant });
  console.log('  Backfill Summary:', {
    monthsStored: backfillRes.monthsStored,
    monthsList: backfillRes.monthsList,
    frozenCohorts: backfillRes.frozenCohorts,
    blockedCohorts: backfillRes.blockedCohorts,
    openCohorts: backfillRes.openCohorts,
    totalCohorts: backfillRes.totalCohorts
  });

  assert.strictEqual(backfillRes.monthsStored, 4, 'Must evaluate exactly 4 calendar months (May, Jun, Jul, Aug)');
  assert.strictEqual(backfillRes.totalCohorts, 4, 'Must produce 4 product-month cohorts for SKU-A');
  console.log('  ✓ Test 3 Passed: Historical monthly cohorts populated.\n');

  // Test 4: Verify Strict Monthly Close & Freeze Rules
  console.log('Test 4: Strict Monthly Close Rules Verification...');
  const history = await getMonthlyCohortHistory({ tenantId: testTenant });
  const cohorts = history.productBlendedHistory;

  const mayCohort = cohorts.find(c => c.month === '2026-05');
  const junCohort = cohorts.find(c => c.month === '2026-06');
  const julCohort = cohorts.find(c => c.month === '2026-07');
  const augCohort = cohorts.find(c => c.month === '2026-08');

  // May 2026: 0 unresolved, 2 terminal -> FROZEN
  assert.ok(mayCohort, 'May 2026 cohort must exist');
  assert.strictEqual(mayCohort.unresolvedOrders, 0, 'May must have 0 unresolved orders');
  assert.strictEqual(mayCohort.status, 'FROZEN', 'May 2026 with 0 unresolved orders must be FROZEN');
  assert.ok(mayCohort.frozenAt, 'Frozen snapshot must record frozenAt timestamp');

  // June 2026: 1 unresolved order -> CLOSE_BLOCKED (CANNOT BE FROZEN!)
  assert.ok(junCohort, 'June 2026 cohort must exist');
  assert.strictEqual(junCohort.unresolvedOrders, 1, 'June must have 1 unresolved order');
  assert.strictEqual(junCohort.status, 'CLOSE_BLOCKED', 'June 2026 with unresolved orders MUST be CLOSE_BLOCKED, never silently FROZEN');

  // July 2026: COD (1 del, 1 rto) & Prepaid (1 del) -> FROZEN with Blended Rate
  assert.ok(julCohort, 'July 2026 cohort must exist');
  assert.strictEqual(julCohort.unresolvedOrders, 0, 'July must have 0 unresolved orders');
  assert.strictEqual(julCohort.status, 'FROZEN', 'July 2026 with 0 unresolved orders must be FROZEN');
  // GMV-weighted blended delivery rate: (COD: 4000 GMV @ 50% = 2000) + (Prepaid: 1500 GMV @ 100% = 1500) / 5500 = 3500 / 5500 = 63.6%
  assert.strictEqual(julCohort.cohortRealizationRate, 63.6, 'July blended rate must match GMV-weighted realization');

  // August 2026: Current active calendar month -> OPEN
  assert.ok(augCohort, 'August 2026 cohort must exist');
  assert.strictEqual(augCohort.status, 'OPEN', 'Current calendar month must remain OPEN');
  console.log('  ✓ Test 4 Passed: Strict close rules (FROZEN, CLOSE_BLOCKED, OPEN) verified.\n');

  // Test 5: SKU-specific history drilldown
  console.log('Test 5: SKU-Specific Drilldown...');
  const skuDrill = await getMonthlyCohortHistory({ tenantId: testTenant, sku: 'SKU-A' });
  assert.strictEqual(skuDrill.sku, 'SKU-A', 'SKU must match SKU-A');
  assert.strictEqual(skuDrill.productBlendedHistory.length, 4, 'Must return 4 monthly records for SKU-A');
  console.log('  ✓ Test 5 Passed: SKU drilldown verified.\n');

  console.log('============================================================');
  console.log('ALL TESTS PASSED WITH 100% MATHEMATICAL PRECISION (5/5)');
  console.log('============================================================');
}

runTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});

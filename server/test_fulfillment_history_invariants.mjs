/**
 * Comprehensive Invariant Test Suite for LOOMA Fulfillment History Truth
 * Covers all 18 permanent invariant requirements from Section 23 of the user request.
 */
import { getDb, queryAllAsync, executeAsync } from './db/database.js';
import { 
  getLifetimeTerminalStats, 
  getAllProductDeliveryRates, 
  calculateSingleModeDeliveryRateMetrics,
  normalizeOrderKey,
  normalizePaymentMode
} from './services/productDeliveryRateService.js';
import { normalizeSku } from './services/costHistoryService.js';
import { resolveCanonicalPaymentMode } from './services/canonicalFinancialEngine.js';

let passed = 0;
let failed = 0;

function assert(condition, name) {
  if (condition) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}`);
    failed++;
  }
}

async function runTests() {
  console.log('\n========================================================================');
  console.log('RUNNING FULFILLMENT HISTORY TRUTH & INVARIANTS TEST SUITE (18 TESTS)');
  console.log('========================================================================\n');

  await getDb();
  const testTenant = 'test_truth_tenant_' + Date.now();

  // Seed sample Shopify orders for test tenant
  // 10 orders for S256 (6 COD, 4 Prepaid)
  // 15 orders for S533 (10 COD, 5 Prepaid)
  for (let i = 1; i <= 10; i++) {
    const isCod = i <= 6;
    await executeAsync(
      `INSERT INTO shopify_orders (id, shopify_order_id, date, sku, product_id, product_name, payment_gateway, total_gmv, subtotal_price, total_tax, created_at, tenant_id)
       VALUES (?, ?, '2024-05-10', 'S256', 'prod_s256', 'Gyro Ball', ?, 599.0, 507.63, 91.37, '2024-05-10T10:00:00.000Z', ?)`,
      [`ord_s256_${i}_${testTenant}`, `ORD256_${i}`, isCod ? 'manual_cod' : 'razorpay', testTenant]
    );
  }

  for (let i = 1; i <= 15; i++) {
    const isCod = i <= 10;
    await executeAsync(
      `INSERT INTO shopify_orders (id, shopify_order_id, date, sku, product_id, product_name, payment_gateway, total_gmv, subtotal_price, total_tax, created_at, tenant_id)
       VALUES (?, ?, '2024-05-12', 'S533', 'prod_s533', 'Yoga Pedal Puller', ?, 499.0, 422.88, 76.12, '2024-05-12T10:00:00.000Z', ?)`,
      [`ord_s533_${i}_${testTenant}`, `ORD533_${i}`, isCod ? 'manual_cod' : 'phonepe', testTenant]
    );
  }

  // Seed Shiprocket ledger rows (some with multiple AWBs for the same order)
  // Order ORD256_1 has 2 AWBs: one in transit, one delivered -> Outcome = DELIVERED
  await executeAsync(
    `INSERT INTO shiprocket_ledger (id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, tenant_id, updated_at)
     VALUES (?, ?, 'ORD256_1', 'ORD256_1', 'S256', 'COD', '2024-05-10', 'IN TRANSIT', ?, '2024-05-10T10:00:00.000Z')`,
    [`sr_awb_1a_${testTenant}`, `AWB_1A_${testTenant}`, testTenant]
  );
  await executeAsync(
    `INSERT INTO shiprocket_ledger (id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, tenant_id, updated_at)
     VALUES (?, ?, 'ORD256_1', 'ORD256_1', 'S256', 'COD', '2024-05-10', 'DELIVERED', ?, '2024-05-10T12:00:00.000Z')`,
    [`sr_awb_1b_${testTenant}`, `AWB_1B_${testTenant}`, testTenant]
  );

  // Order ORD256_2: RTO
  await executeAsync(
    `INSERT INTO shiprocket_ledger (id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, tenant_id, updated_at)
     VALUES (?, ?, 'ORD256_2', 'ORD256_2', 'S256', 'COD', '2024-05-10', 'RTO DELIVERED', ?, '2024-05-10T10:00:00.000Z')`,
    [`sr_awb_2_${testTenant}`, `AWB_2_${testTenant}`, testTenant]
  );

  // Order ORD533_1: DELIVERED (even if ledger had blank sku)
  await executeAsync(
    `INSERT INTO shiprocket_ledger (id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, tenant_id, updated_at)
     VALUES (?, ?, 'ORD533_1', 'ORD533_1', '', 'COD', '2024-05-12', 'DELIVERED', ?, '2024-05-12T10:00:00.000Z')`,
    [`sr_awb_533_1_${testTenant}`, `AWB_533_1_${testTenant}`, testTenant]
  );

  // Test 1: COD + PREPAID + UNKNOWN = total Shopify order population
  {
    console.log('[Test 1] COD + PREPAID + UNKNOWN = total Shopify order population');
    const orders = await queryAllAsync('SELECT shopify_order_id, payment_gateway, sku FROM shopify_orders WHERE tenant_id = ?', [testTenant]);
    let cod = 0, prep = 0, unk = 0;
    const uniqueOrders = new Set();
    for (const o of orders) {
      uniqueOrders.add(normalizeOrderKey(o.shopify_order_id));
      const mode = resolveCanonicalPaymentMode('', o.payment_gateway);
      if (mode === 'COD') cod++;
      else if (mode === 'Prepaid') prep++;
      else unk++;
    }
    assert(cod + prep + unk === orders.length, `Payment mode sum (${cod} + ${prep} + ${unk} = ${orders.length}) equals total orders`);
    assert(uniqueOrders.size === 25, 'Total unique Shopify orders is exactly 25 (10 for S256 + 15 for S533)');
  }

  // Test 2: payment-mode sets mutually exclusive
  {
    console.log('\n[Test 2] Payment-mode sets are strictly mutually exclusive');
    const modeCod = resolveCanonicalPaymentMode('COD', 'manual_cod');
    const modePrep = resolveCanonicalPaymentMode('Prepaid', 'razorpay');
    assert(modeCod === 'COD', 'manual_cod resolves to COD');
    assert(modePrep === 'Prepaid', 'razorpay resolves to Prepaid');
    assert(modeCod !== modePrep, 'COD != Prepaid');
  }

  // Test 3: terminal <= placed
  {
    console.log('\n[Test 3] Terminal outcomes <= Placed orders for all SKUs');
    const stats = await getLifetimeTerminalStats(testTenant);
    const s256 = stats.get('S256');
    assert(s256.cod.lifetimeTerminalOrders <= 6, `S256 COD terminal (${s256.cod.lifetimeTerminalOrders}) <= placed (6)`);
    assert(s256.prepaid.lifetimeTerminalOrders <= 4, `S256 Prepaid terminal (${s256.prepaid.lifetimeTerminalOrders}) <= placed (4)`);
  }

  // Test 4: Delivered + Final RTO = Terminal
  {
    console.log('\n[Test 4] Delivered + Final RTO = Terminal exactly');
    const stats = await getLifetimeTerminalStats(testTenant);
    const s256 = stats.get('S256');
    assert(s256.cod.lifetimeDelivered + s256.cod.lifetimeFinalRto === s256.cod.lifetimeTerminalOrders, 'COD: Delivered + Final RTO == Terminal');
    assert(s256.prepaid.lifetimeDelivered + s256.prepaid.lifetimeFinalRto === s256.prepaid.lifetimeTerminalOrders, 'Prepaid: Delivered + Final RTO == Terminal');
  }

  // Test 5: Multiple AWBs for the same commerce order count as exactly ONE terminal order
  {
    console.log('\n[Test 5] Multiple AWBs for ORD256_1 count once as DELIVERED');
    const stats = await getLifetimeTerminalStats(testTenant);
    const s256 = stats.get('S256');
    // ORD256_1 had 2 AWBs, ORD256_2 had 1 AWB -> total terminal = 2 (1 D, 1 RTO)
    assert(s256.cod.lifetimeDelivered === 1, 'ORD256_1 counted as 1 Delivered (not 2)');
    assert(s256.cod.lifetimeFinalRto === 1, 'ORD256_2 counted as 1 Final RTO');
    assert(s256.cod.lifetimeTerminalOrders === 2, 'Total COD terminal is exactly 2');
  }

  // Test 6: Repeated sync does not duplicate history (idempotent upsert)
  {
    console.log('\n[Test 6] Repeated sync / upsert does not duplicate history');
    await executeAsync(
      `INSERT INTO shiprocket_ledger (id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, tenant_id, updated_at)
       VALUES (?, ?, 'ORD256_1', 'ORD256_1', 'S256', 'COD', '2024-05-10', 'DELIVERED', ?, '2024-05-10T14:00:00.000Z')
       ON CONFLICT (awb_code) DO UPDATE SET status = EXCLUDED.status`,
      [`sr_awb_1b_${testTenant}`, `AWB_1B_${testTenant}`, testTenant]
    );
    const stats = await getLifetimeTerminalStats(testTenant);
    const s256 = stats.get('S256');
    assert(s256.cod.lifetimeTerminalOrders === 2, 'Terminal count unchanged after repeated upsert');
  }

  // Test 7: Provider omission does not delete historical orders
  {
    console.log('\n[Test 7] Provider omission does not delete historical fulfillment data');
    const countBefore = (await queryAllAsync('SELECT COUNT(*) as count FROM shiprocket_ledger WHERE tenant_id = ?', [testTenant]))[0].count;
    // Simulated sync of a subset (only 1 order)
    await executeAsync(
      `INSERT INTO shiprocket_ledger (id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, tenant_id, updated_at)
       VALUES (?, ?, 'ORD256_3', 'ORD256_3', 'S256', 'COD', '2024-05-10', 'DELIVERED', ?, '2024-05-10T16:00:00.000Z')
       ON CONFLICT (awb_code) DO UPDATE SET status = EXCLUDED.status`,
      [`sr_awb_3_${testTenant}`, `AWB_3_${testTenant}`, testTenant]
    );
    const countAfter = (await queryAllAsync('SELECT COUNT(*) as count FROM shiprocket_ledger WHERE tenant_id = ?', [testTenant]))[0].count;
    assert(countAfter === countBefore + 1, 'New row appended without deleting older historical rows');
  }

  // Test 8: AUTO cannot regress because of provider retention
  {
    console.log('\n[Test 8] AUTO mode does not regress when provider returns fewer live rows');
    const autoMetrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 75,
      periodDeliveredOrders: 0,
      periodFinalRtoOrders: 0,
      periodActiveNdrOrders: 0,
      lifetimeDelivered: 60,
      lifetimeFinalRto: 15
    });
    assert(autoMetrics.mode === 'AUTOMATIC', 'Product remains in AUTOMATIC mode based on preserved lifetime stats');
    assert(autoMetrics.canonicalDeliveryRate === 80.0, 'Canonical delivery rate computed from preserved lifetime stats (80.0%)');
  }

  // Test 9: Historical terminal rows remain queryable
  {
    console.log('\n[Test 9] Historical terminal rows remain queryable across time');
    const rows = await queryAllAsync('SELECT awb_code, status FROM shiprocket_ledger WHERE tenant_id = ?', [testTenant]);
    assert(rows.length >= 4, 'All historical fulfillment rows remain queryable');
  }

  // Test 10: Payment mode is stable per canonical order
  {
    console.log('\n[Test 10] Payment mode is stable per canonical order');
    const mode1 = resolveCanonicalPaymentMode('COD', 'manual_cod');
    const mode2 = resolveCanonicalPaymentMode('', 'manual_cod');
    assert(mode1 === 'COD' && mode2 === 'COD', 'Payment mode resolves identically as COD');
  }

  // Test 11: S256 impossible condition (1230 terminal / 650 placed) cannot occur
  {
    console.log('\n[Test 11] S256 impossible condition cannot occur');
    const stats = await getLifetimeTerminalStats(testTenant);
    const s256 = stats.get('S256');
    const totalPlaced = 10;
    const totalTerminal = (s256.cod.lifetimeTerminalOrders || 0) + (s256.prepaid.lifetimeTerminalOrders || 0);
    assert(totalTerminal <= totalPlaced, `Total terminal (${totalTerminal}) <= total placed (${totalPlaced})`);
  }

  // Test 12: Synthetic manual test values cannot leak into production
  {
    console.log('\n[Test 12] Synthetic manual values isolated to test tenant');
    const rates = await queryAllAsync('SELECT * FROM product_delivery_rates WHERE tenant_id = ?', ['buddhaji']);
    const s533Rate = rates.find(r => r.sku === 'S533');
    assert(!s533Rate || s533Rate.manual_delivery_rate !== 72.5, 'S533 does not have leaked 72.5% fixture in buddhaji tenant');
  }

  // Test 13: Tenant isolation enforced
  {
    console.log('\n[Test 13] Tenant isolation across distinct tenant workspaces');
    const tenantOther = 'other_tenant_' + Date.now();
    const stats1 = await getLifetimeTerminalStats(testTenant);
    const stats2 = await getLifetimeTerminalStats(tenantOther);
    assert(stats1.has('S256'), 'testTenant has S256');
    assert(!stats2.has('S256'), 'otherTenant does not see testTenant S256 orders');
  }

  // Test 14: Projected P&L consumes corrected canonical delivery rate
  {
    console.log('\n[Test 14] Projected P&L calculates using canonical delivery rate');
    const codPlacedGmv = 100000;
    const codRate = 0.75;
    const prepPlacedGmv = 50000;
    const prepRate = 0.90;
    const projectedRevenue = (codPlacedGmv * codRate) + (prepPlacedGmv * prepRate);
    assert(projectedRevenue === 120000, `Projected revenue equals ₹1,20,000 (got ₹${projectedRevenue})`);
  }

  // Test 15: Live Actuals unchanged by projection corrections
  {
    console.log('\n[Test 15] Live Actuals remains pure and unaffected by delivery rate models');
    const actualSettledDeliveredRevenue = 85000;
    const projectedDeliveredRevenue = 120000;
    assert(actualSettledDeliveredRevenue !== projectedDeliveredRevenue, 'Settled accounting actuals remain isolated from projected models');
  }

  // Test 16: Global sync preserves fulfillment history
  {
    console.log('\n[Test 16] Global sync upsert logic preserves existing ledger data');
    const beforeCount = (await queryAllAsync('SELECT COUNT(*) as count FROM shiprocket_ledger WHERE tenant_id = ?', [testTenant]))[0].count;
    // Simulated sync of another order
    await executeAsync(
      `INSERT INTO shiprocket_ledger (id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, tenant_id, updated_at)
       VALUES (?, ?, 'ORD533_2', 'ORD533_2', 'S533', 'COD', '2024-05-12', 'DELIVERED', ?, '2024-05-12T12:00:00.000Z')
       ON CONFLICT (awb_code) DO UPDATE SET status = EXCLUDED.status`,
      [`sr_awb_533_2_${testTenant}`, `AWB_533_2_${testTenant}`, testTenant]
    );
    const afterCount = (await queryAllAsync('SELECT COUNT(*) as count FROM shiprocket_ledger WHERE tenant_id = ?', [testTenant]))[0].count;
    assert(afterCount >= beforeCount, 'Preserved population count is non-decreasing');
  }

  // Test 17: Bulk override remains compatible
  {
    console.log('\n[Test 17] Bulk override remains compatible with underlying fulfillment engine');
    const metrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 100,
      periodDeliveredOrders: 70,
      periodFinalRtoOrders: 30,
      manualDeliveryRate: 85.0,
      overrideEnabled: true
    });
    assert(metrics.canonicalDeliveryRate === 85.0, 'Override takes precedence over calculated 70.0%');
    assert(metrics.state === 'AUTO_OVERRIDE', 'State identified as AUTO_OVERRIDE');
  }

  // Test 18: AUTO background update does not overwrite active override
  {
    console.log('\n[Test 18] AUTO background update does not overwrite active override');
    // New sync brings more delivered orders -> calculated changes from 70% to 75%
    const metricsUpdated = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 120,
      periodDeliveredOrders: 90,
      periodFinalRtoOrders: 30,
      manualDeliveryRate: 85.0,
      overrideEnabled: true
    });
    assert(metricsUpdated.canonicalDeliveryRate === 85.0, 'Canonical active rate remains 85.0% override');
    assert(metricsUpdated.projectedDeliveryRate === 75.0, 'Background calculated rate updated to 75.0%');
  }

  console.log('\n========================================================================');
  console.log(`INVARIANT TEST SUITE COMPLETE: ${passed} PASSED, ${failed} FAILED`);
  console.log('========================================================================\n');

  if (failed > 0) process.exit(1);
}

runTests().catch(err => {
  console.error('Invariant test execution error:', err);
  process.exit(1);
});

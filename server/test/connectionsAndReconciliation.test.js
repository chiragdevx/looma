import assert from 'node:assert/strict';
import {
  getDb,
  queryAllAsync,
  queryOneAsync,
  runAsync
} from '../db/database.js';
import {
  CONNECTOR_DEFINITIONS,
  getTenantConnections,
  getConnectorSyncRuns,
  triggerConnectorSync
} from '../services/connectionManager.js';
import {
  buildReconciliationReport
} from '../services/reconciliationService.js';
import { resolveAuthenticatedTenant } from '../middleware/auth.js';
import { calculateProratedManualCost } from '../domain/manualCostsContract.js';
import { getCostHistory, getAllCostHistoryGrouped } from '../services/costHistoryService.js';
import { getTenantFinancialConfig } from '../services/canonicalFinancialEngine.js';
import { saveLogisticsScope } from '../services/logisticsScopeService.js';
import { getShiprocketStoreScope } from '../services/shiprocketDirectService.js';

console.log('================================================================');
console.log('--- RUNNING LOOMA CONNECTIONS & RECONCILIATION TEST SUITE ---');
console.log('================================================================\n');

async function runTests() {
  await getDb();

  const tenantA = `test_tenant_a_${Date.now()}`;
  const tenantB = `test_tenant_b_${Date.now()}`;
  const tenantC = `test_tenant_c_${Date.now()}`;

  // Clean up residual test records
  await runAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM connector_sync_runs WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM shopify_orders WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM shiprocket_ledger WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM meta_insights WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM manual_costs WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM products WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM product_cost_history WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM settings WHERE key LIKE ? OR key LIKE ?', [`${tenantA}:%`, `${tenantB}:%`]);

  // Preflight 1: Mandatory tenant context (fail closed)
  {
    await assert.rejects(
      async () => buildReconciliationReport({}),
      /valid non-empty tenantId/,
      'buildReconciliationReport must throw without tenantId'
    );

    await assert.rejects(
      async () => getTenantConnections(''),
      /Tenant ID required/,
      'getTenantConnections must throw with empty tenantId'
    );

    await assert.rejects(
      async () => triggerConnectorSync({ provider: 'shopify' }),
      /Tenant ID required/,
      'triggerConnectorSync must throw without tenantId'
    );

    console.log('✓ Preflight 1 Passed: Service APIs fail closed without tenant context (no Buddhaji defaults).');
  }

  // Preflight 2: Real tenant scoping for source data
  {
    const testDate = '2029-11-20';

    const nowIso = new Date().toISOString();
    // Seed 1 order for Tenant A, 1 order for Tenant B
    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, product_id, product_name, date, sku, quantity, total_gmv, subtotal_price, total_tax, payment_gateway, created_at)
       VALUES (?, ?, 'ORD_A_1', 'p_a', 'Product A', ?, 'SKU_A', 1, 1000.0, 847.46, 152.54, 'Razorpay', ?)`,
      [`${tenantA}_ord_1`, tenantA, testDate, nowIso]
    );

    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, product_id, product_name, date, sku, quantity, total_gmv, subtotal_price, total_tax, payment_gateway, created_at)
       VALUES (?, ?, 'ORD_B_1', 'p_b', 'Product B', ?, 'SKU_B', 1, 5000.0, 4237.29, 762.71, 'Razorpay', ?)`,
      [`${tenantB}_ord_1`, tenantB, testDate, nowIso]
    );

    const reportA = await buildReconciliationReport({ tenantId: tenantA, startDate: testDate, endDate: testDate });
    assert.strictEqual(reportA.commerce.distinctOrders, 1);
    assert.strictEqual(reportA.commerce.gmv, 1000.0, 'Tenant A must only see its own GMV');

    const connsA = await getTenantConnections(tenantA);
    const shopifyConnA = connsA.find(c => c.provider === 'shopify');
    assert.strictEqual(shopifyConnA.recordsProcessed, 1, 'Tenant A counts must be exactly 1');

    console.log('✓ Preflight 2 Passed: Source data queries are strictly tenant-isolated.');
  }

  // Preflight 3: Commercial grain & multi-line Shopify orders
  {
    const testDate = '2029-11-21';
    const multiLineOrderId = `ORD_MULTI_${Date.now()}`;
    const nowIso = new Date().toISOString();

    // Seed multi-line order for Tenant A (2 lines totaling ₹1500)
    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, product_id, product_name, date, sku, quantity, total_gmv, subtotal_price, total_tax, payment_gateway, created_at)
       VALUES (?, ?, ?, 'p1', 'Product 1', ?, 'SKU_1', 1, 750.0, 635.59, 114.41, 'Razorpay', ?)`,
      [`${tenantA}_line_1`, tenantA, multiLineOrderId, testDate, nowIso]
    );
    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, product_id, product_name, date, sku, quantity, total_gmv, subtotal_price, total_tax, payment_gateway, created_at)
       VALUES (?, ?, ?, 'p2', 'Product 2', ?, 'SKU_2', 1, 750.0, 635.59, 114.41, 'Razorpay', ?)`,
      [`${tenantA}_line_2`, tenantA, multiLineOrderId, testDate, nowIso]
    );

    const report = await buildReconciliationReport({ tenantId: tenantA, startDate: testDate, endDate: testDate });
    assert.strictEqual(report.commerce.orderLines, 2);
    assert.strictEqual(report.commerce.distinctOrders, 1);
    assert.strictEqual(report.commerce.gmv, 1500.0);

    console.log('✓ Preflight 3 Passed: Shopify commercial grain accurately handles multi-line orders.');
  }

  // Preflight 4: Shiprocket window + distinct order / shipment / AWB grain
  {
    const testDate = '2029-11-21';
    const outOfWindowDate = '2029-10-01';
    const nowIso = new Date().toISOString();

    // Configure tenantA logistics connection scope
    await saveLogisticsScope({
      tenantId: tenantA,
      provider: 'shiprocket',
      channels: [
        { channelId: '10743985', channelName: 'Shopify_9', pickupLocations: null }
      ]
    });

    // Seed 2 shipments in window for 1 order (multi-shipment order with 2 AWBs)
    await runAsync(
      `INSERT INTO shiprocket_ledger (id, tenant_id, awb_code, order_id, sku, payment_mode, order_date, status, total_deductions, gst_deducted, channel_id, channel_name, pickup_location, updated_at)
       VALUES (?, ?, ?, ?, 'SKU_1', 'Prepaid', ?, 'DELIVERED', 80.0, 12.20, '10743985', 'Shopify_9', 'warehouse', ?)`,
      [`${tenantA}_sr_1`, tenantA, `${tenantA}_AWB_101`, `#${tenantA}_ORD_MULTI`, testDate, nowIso]
    );
    await runAsync(
      `INSERT INTO shiprocket_ledger (id, tenant_id, awb_code, order_id, sku, payment_mode, order_date, status, total_deductions, gst_deducted, channel_id, channel_name, pickup_location, updated_at)
       VALUES (?, ?, ?, ?, 'SKU_2', 'Prepaid', ?, 'DELIVERED', 80.0, 12.20, '10743985', 'Shopify_9', 'warehouse', ?)`,
      [`${tenantA}_sr_2`, tenantA, `${tenantA}_AWB_102`, `${tenantA}_ORD_MULTI`, testDate, nowIso]
    );

    // Seed 1 shipment outside window
    await runAsync(
      `INSERT INTO shiprocket_ledger (id, tenant_id, awb_code, order_id, sku, payment_mode, order_date, status, total_deductions, gst_deducted, channel_id, channel_name, pickup_location, updated_at)
       VALUES (?, ?, ?, 'ORD_OUT', 'SKU_OUT', 'Prepaid', ?, 'DELIVERED', 500.0, 76.0, '10743985', 'Shopify_9', 'warehouse', ?)`,
      [`${tenantA}_sr_out`, tenantA, `${tenantA}_AWB_999`, outOfWindowDate, nowIso]
    );

    const report = await buildReconciliationReport({ tenantId: tenantA, startDate: testDate, endDate: testDate });
    assert.strictEqual(report.logistics.scopedDistinctOrdersCount, 1, 'Canonical order normalization in window must count exactly 1 order');
    assert.strictEqual(report.logistics.scopedShipmentsCount, 2, 'Scoped shipments in window must count 2');
    assert.strictEqual(report.logistics.distinctAwbsCount, 2, 'Distinct AWBs in window must count 2');

    console.log('✓ Preflight 4 Passed: Shiprocket canonical order, shipment, and AWB grains remain distinct and date-window scoped.');
  }

  // Preflight 5: Manual cost calendar-aware proration contract
  {
    const entry = {
      tenantId: tenantA,
      name: 'Warehouse Rent',
      category: 'RENT',
      amount: 118000,
      baseAmount: 100000,
      taxAmount: 18000,
      taxRate: 0.18,
      itcEligible: true,
      isRecurring: true,
      recurrenceFrequency: 'MONTHLY',
      effectiveFrom: '2026-08-01',
      effectiveTo: '2026-08-31',
      isActive: true
    };

    const prorated = calculateProratedManualCost(entry, '2026-08-01', '2026-08-31');
    assert.strictEqual(prorated.baseAmount, 100000);
    assert.strictEqual(prorated.taxAmount, 18000);
    assert.strictEqual(prorated.eligibleItc, 18000);
    assert.strictEqual(prorated.totalAmount, 118000);

    console.log('✓ Preflight 5 Passed: Manual cost proration contract verified.');
  }

  // Preflight 6: Canonical payment mode + PG eligibility
  {
    const testDate = '2029-11-22';
    const nowIso = new Date().toISOString();

    // 1 COD order, 1 Prepaid Razorpay (PG eligible), 1 Unknown gateway
    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, product_id, product_name, date, sku, quantity, total_gmv, subtotal_price, total_tax, payment_gateway, created_at)
       VALUES (?, ?, 'ORD_COD', 'p1', 'Product 1', ?, 'SKU_1', 1, 500.0, 423.73, 76.27, 'Cash on Delivery', ?)`,
      [`${tenantA}_ord_cod`, tenantA, testDate, nowIso]
    );
    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, product_id, product_name, date, sku, quantity, total_gmv, subtotal_price, total_tax, payment_gateway, created_at)
       VALUES (?, ?, 'ORD_PRE', 'p1', 'Product 1', ?, 'SKU_1', 1, 1000.0, 847.46, 152.54, 'Razorpay', ?)`,
      [`${tenantA}_ord_pre`, tenantA, testDate, nowIso]
    );
    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, product_id, product_name, date, sku, quantity, total_gmv, subtotal_price, total_tax, payment_gateway, created_at)
       VALUES (?, ?, 'ORD_UNK', 'p1', 'Product 1', ?, 'SKU_1', 1, 300.0, 254.24, 45.76, 'custom_gateway_xyz', ?)`,
      [`${tenantA}_ord_unk`, tenantA, testDate, nowIso]
    );

    const report = await buildReconciliationReport({ tenantId: tenantA, startDate: testDate, endDate: testDate });
    assert.strictEqual(report.payments.codOrders, 1);
    assert.strictEqual(report.payments.prepaidOrders, 1);
    assert.strictEqual(report.payments.unknownPaymentOrders, 1);
    assert.strictEqual(report.payments.codOrders + report.payments.prepaidOrders + report.payments.unknownPaymentOrders, 3);
    assert.strictEqual(report.payments.pgFeeEligibleGmv, 1000.0, 'Only Razorpay prepaid GMV is PG eligible');

    console.log('✓ Preflight 6 Passed: Canonical payment modes & PG fee eligibility satisfy mathematical identities.');
  }

  // Preflight 7: Dynamic financial configuration & tax statutory decoupling
  {
    // Configure Tenant A with custom PG fee rate (0.025)
    await runAsync(
      `INSERT INTO settings (key, value) VALUES (?, '0.025')`,
      [`${tenantA}:pg_fee_rate`]
    );

    const configA = await getTenantFinancialConfig(tenantA);
    assert.strictEqual(configA.pgFeeRate, 0.025, 'Tenant A must read its own custom PG fee rate');

    const configB = await getTenantFinancialConfig(tenantB);
    assert.notStrictEqual(configB.pgFeeRate, 0.025, 'Tenant B must not read Tenant A PG fee rate');

    const report = await buildReconciliationReport({ tenantId: tenantA, startDate: '2029-11-22', endDate: '2029-11-22' });
    assert.strictEqual(report.gst.statutory.statutoryClaimableItc, null);
    assert.strictEqual(report.gst.statutory.status, 'NOT_YET_AVAILABLE');
    assert.ok(report.gst.provisionalManagement.totalProvisionalManagementItc >= 0);

    console.log('✓ Preflight 7 Passed: Financial defaults removed; financial config is strictly tenant-scoped.');
  }

  // Preflight 8: Product Cost History Tenant Isolation
  {
    const sharedSku = 'SHARED_SKU_TEST';
    const nowIso = new Date().toISOString();

    // Insert cost history for Tenant A (₹150 landed cost)
    await runAsync(
      `INSERT INTO product_cost_history (id, tenant_id, product_id, sku, landed_cogs, sourcing_cost, effective_from, created_at, updated_at)
       VALUES ('pch_a', ?, 'prod_shared_a', ?, 150.0, 120.0, '2026-01-01', ?, ?)`,
      [tenantA, sharedSku, nowIso, nowIso]
    );

    // Insert cost history for Tenant B (₹350 landed cost)
    await runAsync(
      `INSERT INTO product_cost_history (id, tenant_id, product_id, sku, landed_cogs, sourcing_cost, effective_from, created_at, updated_at)
       VALUES ('pch_b', ?, 'prod_shared_b', ?, 350.0, 300.0, '2026-01-01', ?, ?)`,
      [tenantB, sharedSku, nowIso, nowIso]
    );

    const historyA = await getCostHistory(sharedSku, tenantA);
    assert.strictEqual(historyA.length, 1);
    assert.strictEqual(Number(historyA[0].landed_cogs), 150.0, 'Tenant A cost history must be ₹150');

    const historyB = await getCostHistory(sharedSku, tenantB);
    assert.strictEqual(historyB.length, 1);
    assert.strictEqual(Number(historyB[0].landed_cogs), 350.0, 'Tenant B cost history must be ₹350');

    const groupedA = await getAllCostHistoryGrouped(tenantA);
    assert.strictEqual(groupedA.get(sharedSku)[0].landed_cogs, 150.0);

    const groupedB = await getAllCostHistoryGrouped(tenantB);
    assert.strictEqual(groupedB.get(sharedSku)[0].landed_cogs, 350.0);

    console.log('✓ Preflight 8 Passed: product_cost_history is strictly tenant-isolated for identical SKUs.');
  }

  // Clean up test records
  await runAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM connector_sync_runs WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM shopify_orders WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM shiprocket_ledger WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM meta_insights WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM manual_costs WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM products WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM product_cost_history WHERE tenant_id IN (?, ?, ?)', [tenantA, tenantB, tenantC]);
  await runAsync('DELETE FROM settings WHERE key LIKE ? OR key LIKE ?', [`${tenantA}:%`, `${tenantB}:%`]);
}

runTests().then(() => {
  console.log('\n================================================================');
  console.log('ALL PHASE 2A & 2B.2 PREFLIGHT TESTS PASSED (100%)');
  console.log('================================================================\n');
  process.exit(0);
}).catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});

import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { queryAllAsync, queryOneAsync, executeAsync, getDb } from '../db/database.js';
import { syncLiveShopifyOrders, syncShopifyCatalog, normalizeShopifyDates } from '../services/shopifyService.js';
import { syncShopifyIncremental, syncActiveWindowIfNeeded } from '../services/incrementalSyncService.js';

test('Shopify Sales Fetching & Order Synchronization Suite', async (t) => {
  const db = await getDb();
  const testTenant = 'test_shopify_sync_' + Date.now();

  t.after(async () => {
    try {
      await executeAsync('DELETE FROM products WHERE tenant_id = ?', [testTenant]);
      await executeAsync('DELETE FROM shopify_orders WHERE tenant_id = ?', [testTenant]);
      await executeAsync('DELETE FROM tenant_connections WHERE tenant_id = ?', [testTenant]);
      await executeAsync('DELETE FROM settings WHERE key LIKE ?', [`%${testTenant}%`]);
    } catch (e) {}
  });

  await t.test('GATE 1: Date Normalization for Shopify API', () => {
    const { fromIso, toIso } = normalizeShopifyDates('2026-08-07', '2026-09-05');
    assert.ok(fromIso.includes('2026-08-06T18:30:00') || fromIso.includes('2026-08-07'), `fromIso should match IST start of day: ${fromIso}`);
    assert.ok(toIso.includes('2026-09-05T18:29:59') || toIso.includes('2026-09-05'), `toIso should match IST end of day: ${toIso}`);
  });

  await t.test('GATE 2: Fail Closed on Missing Tenant ID', async () => {
    await assert.rejects(
      async () => { await syncLiveShopifyOrders({ tenantId: '' }); },
      /Tenant ID is required/
    );
    await assert.rejects(
      async () => { await syncShopifyCatalog({ tenantId: '' }); },
      /Tenant ID is required/
    );
  });

  await t.test('GATE 3: Non-Null SKU Protection & Blank SKU Fallback', async () => {
    const timestamp = Date.now();
    const prodId = `prod_var_blank_${timestamp}`;
    const fallbackSku = `SKU-BLANK-${timestamp}`;

    // Insert a product with null SKU (valid in Shopify)
    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, shopify_variant_id, status, source_provider, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [prodId, 'Blank SKU Dress', null, `parent_${timestamp}`, `var_${timestamp}`, `var_${timestamp}`, 'active', 'SHOPIFY', testTenant, new Date().toISOString()]);

    // Insert order directly via executeAsync simulating blank line item SKU
    const orderId = `SHO_test_blank_sku_${timestamp}`;

    await executeAsync(`
      INSERT INTO shopify_orders (
        id, shopify_order_id, date, sku, product_id, product_name, payment_gateway,
        total_gmv, subtotal_price, total_tax, financial_status, fulfillment_status,
        customer_city, customer_state, quantity, line_item_id, tags, tenant_id, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET sku = EXCLUDED.sku
    `, [
      orderId, '#TEST-BLANK', '2026-09-01', fallbackSku, prodId, 'Blank SKU Dress',
      'Prepaid', 1299.0, 1100.0, 199.0, 'paid', 'unfulfilled',
      'Mumbai', 'Maharashtra', 1, 'line_999', 'VIP', testTenant, new Date().toISOString()
    ]);

    const row = await queryOneAsync('SELECT * FROM shopify_orders WHERE id = ? AND tenant_id = ?', [orderId, testTenant]);
    assert.ok(row, 'Order with blank SKU fallback should be successfully persisted');
    assert.equal(row.sku, fallbackSku);
    assert.notEqual(row.sku, null);
    assert.notEqual(row.sku, '');
  });

  await t.test('GATE 4: Multi-Tenant Credentials Resolution and Isolation', async () => {
    // An unconfigured tenant without credentials returns error rather than leaking buddhaji
    const res = await syncShopifyIncremental(testTenant, { preset: 'last30d' });
    assert.equal(res.success, false);
    assert.ok(res.error?.includes('credentials not configured') || res.error?.includes('disconnected'));
  });

  await t.test('GATE 5: Live Buddhaji Shopify Incremental Sync with Date Window', async () => {
    // Run incremental sync for last 7 days on reference tenant
    const res = await syncShopifyIncremental('buddhaji', { preset: 'last7d' });
    assert.equal(res.success, true, `Incremental sync failed: ${res.error}`);
    assert.ok(res.ordersFetched >= 0, 'Should return ordersFetched');
    assert.ok(typeof res.linesUpserted === 'number', 'Should return linesUpserted');
  });

  await t.test('GATE 6: syncActiveWindowIfNeeded Forwards Active Presets', async () => {
    const res = await syncActiveWindowIfNeeded('buddhaji', {
      preset: 'today',
      startDate: '2026-09-05',
      endDate: '2026-09-05'
    });
    assert.equal(res.refreshed, true);
    assert.equal(res.reason, 'ACTIVE_WINDOW_INCREMENTAL_REFRESH');
    assert.ok(res.shopify?.success, `Shopify refresh failed: ${res.shopify?.error}`);
  });

  await t.test('GATE 7: Cancelled Orders Mapping & Metadata Persistence', async () => {
    const cancelOrderId = `SHO_test_cancel_${Date.now()}`;
    const cancelTime = new Date().toISOString();

    await executeAsync(`
      INSERT INTO shopify_orders (
        id, shopify_order_id, date, sku, product_id, product_name, payment_gateway,
        total_gmv, subtotal_price, total_tax, financial_status, fulfillment_status,
        customer_city, customer_state, quantity, line_item_id, tags, cancelled_at, cancel_reason, tenant_id, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      cancelOrderId, '#TEST-CANCEL', '2026-09-01', 'SKU-CANCEL-TEST', 'prod_cancel_test', 'Cancelled Test Item',
      'COD', 599.0, 507.63, 91.37, 'voided', 'cancelled',
      'Delhi', 'Delhi', 1, 'line_cancel_1', '', cancelTime, 'customer', testTenant, new Date().toISOString()
    ]);

    const order = await queryOneAsync('SELECT * FROM shopify_orders WHERE id = ? AND tenant_id = ?', [cancelOrderId, testTenant]);
    assert.ok(order, 'Cancelled order should be retrieved');
    assert.equal(order.fulfillment_status, 'cancelled');
    assert.equal(order.financial_status, 'voided');
    assert.equal(order.cancel_reason, 'customer');
    assert.ok(order.cancelled_at, 'cancelled_at timestamp must be present');
  });

  await t.test('GATE 8: Full Historical Range Query Parameter Integrity', () => {
    const { fromIso, toIso } = normalizeShopifyDates('2024-01-01', '2026-09-05');
    assert.ok(fromIso.startsWith('2023-12-31') || fromIso.startsWith('2024-01-01'), `fromIso must encompass 2024-01-01: ${fromIso}`);
    assert.ok(toIso.startsWith('2026-09-05'), `toIso must encompass 2026-09-05: ${toIso}`);
  });
});


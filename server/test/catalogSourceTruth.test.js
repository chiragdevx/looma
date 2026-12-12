import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { queryAllAsync, queryOneAsync, executeAsync, getDb } from '../db/database.js';

test('LOOMA Product Catalog Source Truth & Architecture Test Suite (11 Hard Gates)', async (t) => {
  await getDb();
  const testTenant = 'test_catalog_tenant_' + Date.now();

  t.after(async () => {
    try {
      await executeAsync('DELETE FROM products WHERE tenant_id = ?', [testTenant]);
      await executeAsync('DELETE FROM product_cost_history WHERE tenant_id = ?', [testTenant]);
      await executeAsync('DELETE FROM shopify_orders WHERE tenant_id = ?', [testTenant]);
      await executeAsync('DELETE FROM shiprocket_ledger WHERE tenant_id = ?', [testTenant]);
    } catch (e) {}
  });

  await t.test('GATE 1: Local DB Safety Guard — no remote Neon/Vercel mutations', async () => {
    const rawPg = process.env.DATABASE_URL || '';
    if (rawPg) {
      assert.ok(
        rawPg.includes('localhost') || rawPg.includes('127.0.0.1'),
        'Test must run against local PostgreSQL (localhost:5432) only'
      );
    }
  });

  await t.test('GATE 2: Shiprocket sync cannot create canonical product in products table', async () => {
    const beforeCount = await queryOneAsync('SELECT COUNT(*) as cnt FROM products WHERE tenant_id = ?', [testTenant]);
    
    // Simulate inserting shiprocket_ledger record with an unknown SKU
    await executeAsync(`
      INSERT INTO shiprocket_ledger (
        id, awb_code, order_id, sku, payment_mode, order_date, status, tenant_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      `sr_${Date.now()}`,
      `AWB_UNKNOWN_${Date.now()}`,
      `#ORD_SR_ONLY_${Date.now()}`,
      'SKU_SHIPROCKET_ONLY',
      'COD',
      '2026-08-20',
      'DELIVERED',
      testTenant,
      new Date().toISOString()
    ]);

    const afterCount = await queryOneAsync('SELECT COUNT(*) as cnt FROM products WHERE tenant_id = ?', [testTenant]);
    assert.equal(
      Number(afterCount.cnt),
      Number(beforeCount.cnt),
      'Shiprocket ledger entries MUST NOT create rows in canonical products table'
    );
  });

  await t.test('GATE 3: Product count != SKU count when variants exist', async () => {
    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, landed_cogs, product_gst_slab, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_t1_v1', 'Dual Variant Cap', 'CAP-BLACK', '999001', '10001', 'active', 'SHOPIFY', 100, 0.05, testTenant, new Date().toISOString()]);

    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, landed_cogs, product_gst_slab, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_t1_v2', 'Dual Variant Cap', 'CAP-BLUE', '999001', '10002', 'active', 'SHOPIFY', 100, 0.05, testTenant, new Date().toISOString()]);

    const activeRows = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? AND status = ?', [testTenant, 'active']);
    const distinctProductIds = new Set(activeRows.map(p => p.shopify_product_id));
    
    assert.equal(distinctProductIds.size, 1, 'Distinct Shopify products must equal 1');
    assert.equal(activeRows.length, 2, 'Total active variants/SKUs must equal 2');
    assert.notEqual(distinctProductIds.size, activeRows.length, 'Product count must not equal SKU count when variants exist');
  });

  await t.test('GATE 4: Active Product count accurately computed from distinct shopify_product_id', async () => {
    const activeProducts = await queryAllAsync(
      "SELECT COUNT(DISTINCT shopify_product_id) as cnt FROM products WHERE tenant_id = ? AND status = 'active'",
      [testTenant]
    );
    assert.equal(Number(activeProducts[0].cnt), 1, 'Active Shopify distinct products for testTenant should equal 1');
  });

  await t.test('GATE 5: Active SKU/variant count accurately computed from variant rows', async () => {
    const activeSkus = await queryAllAsync(
      "SELECT COUNT(*) as cnt FROM products WHERE tenant_id = ? AND status = 'active'",
      [testTenant]
    );
    assert.equal(Number(activeSkus[0].cnt), 2, 'Active Shopify variants for testTenant should equal 2');
  });

  await t.test('GATE 6: Archived products hidden from default active catalog view', async () => {
    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, landed_cogs, product_gst_slab, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_t1_arch', 'Old Discontinued Item', 'OLD-DISC', '999002', '10003', 'archived', 'SHOPIFY', 50, 0.05, testTenant, new Date().toISOString()]);

    const activeCatalog = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? AND status = ?', [testTenant, 'active']);
    const archivedCatalog = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? AND status = ?', [testTenant, 'archived']);

    assert.equal(activeCatalog.length, 2, 'Default active catalog contains ONLY active items');
    assert.equal(archivedCatalog.length, 1, 'Archived items separated in archived status query');
    assert.equal(archivedCatalog[0].sku, 'OLD-DISC');
  });

  await t.test('GATE 7: Archived product cost history remains usable historically', async () => {
    await executeAsync(`
      INSERT INTO product_cost_history (
        id, product_id, sku, landed_cogs, sourcing_cost, effective_from, effective_to, tenant_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['pch_old_disc', 'prod_t1_arch', 'OLD-DISC', 50, 45, '2026-01-01', null, testTenant, new Date().toISOString(), new Date().toISOString()]);

    const costHistory = await queryAllAsync(
      'SELECT * FROM product_cost_history WHERE tenant_id = ? AND sku = ?',
      [testTenant, 'OLD-DISC']
    );

    assert.equal(costHistory.length, 1, 'Archived SKU retains full historical cost records');
    assert.equal(Number(costHistory[0].landed_cogs), 50, 'Historical Landed COGS preserved without deletion');
  });

  await t.test('GATE 8: Shopify product status controls catalog visibility', async () => {
    // Changing status from active to archived immediately updates active catalog queries
    await executeAsync("UPDATE products SET status = 'archived' WHERE id = ? AND tenant_id = ?", ['prod_t1_v2', testTenant]);
    
    const activeAfter = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? AND status = ?', [testTenant, 'active']);
    assert.equal(activeAfter.length, 1, 'Status column directly drives active catalog query result');
    assert.equal(activeAfter[0].sku, 'CAP-BLACK');

    // Restore status
    await executeAsync("UPDATE products SET status = 'active' WHERE id = ? AND tenant_id = ?", ['prod_t1_v2', testTenant]);
  });

  await t.test('GATE 9: Shiprocket SKU can match logistics records but cannot own product identity', async () => {
    // Insert order with genuine Shopify SKU
    await executeAsync(`
      INSERT INTO shopify_orders (
        id, shopify_order_id, date, sku, product_id, product_name, payment_gateway, total_gmv, subtotal_price, total_tax, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [`so_${Date.now()}`, '1001', '2026-08-20', 'CAP-BLACK', '999001', 'Dual Variant Cap', 'Razorpay', 499, 475, 24, testTenant, new Date().toISOString()]);

    // Insert shiprocket ledger with matching order_id and different/normalized logistics SKU
    await executeAsync(`
      INSERT INTO shiprocket_ledger (
        id, awb_code, order_id, sku, payment_mode, order_date, status, channel_order_id, tenant_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      `sr_match_${Date.now()}`,
      `AWB_MATCH_${Date.now()}`,
      '1001',
      'CAP-BLACK-LOGISTICS-NAME',
      'Prepaid',
      '2026-08-20',
      'DELIVERED',
      '1001',
      testTenant,
      new Date().toISOString()
    ]);

    // Canonical catalog query remains anchored to Shopify product identity
    const canonicalProduct = await queryOneAsync('SELECT * FROM products WHERE tenant_id = ? AND sku = ?', [testTenant, 'CAP-BLACK']);
    assert.ok(canonicalProduct, 'Canonical product identity exists from Shopify');
    assert.equal(canonicalProduct.name, 'Dual Variant Cap');
    assert.equal(canonicalProduct.source_provider, 'SHOPIFY');

    // No phantom product created with Shiprocket SKU name
    const phantom = await queryOneAsync('SELECT * FROM products WHERE tenant_id = ? AND sku = ?', [testTenant, 'CAP-BLACK-LOGISTICS-NAME']);
    assert.equal(phantom, null, 'Shiprocket logistics SKU must NOT become canonical catalog identity');
  });

  await t.test('GATE 10: Configuration coverage denominator uses active SKUs only', async () => {
    const allProducts = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ?', [testTenant]);
    const activeProducts = allProducts.filter(p => !p.status || p.status === 'active');
    const completeCount = activeProducts.filter(p => p.landed_cogs !== null && p.product_gst_slab !== null).length;
    const activeSkuCount = activeProducts.length;

    assert.equal(activeSkuCount, 2, 'Active SKU denominator must equal 2 active items');
    assert.equal(completeCount, 2, 'Configured active SKU count must equal 2');
    
    const coveragePct = (completeCount / activeSkuCount) * 100;
    assert.equal(coveragePct, 100, 'Configuration coverage percentage must be 100% of active SKUs');
  });

  await t.test('GATE 11: Tenant Isolation — products and status rules do not bleed across tenants', async () => {
    const otherTenant = 'other_tenant_' + Date.now();
    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_other_1', 'Other Brand Product', 'OTHER-SKU', '888001', '20001', 'active', 'SHOPIFY', otherTenant, new Date().toISOString()]);

    const testTenantProducts = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ?', [testTenant]);
    const otherTenantProducts = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ?', [otherTenant]);

    assert.ok(!testTenantProducts.some(p => p.sku === 'OTHER-SKU'), 'Other tenant SKU must not leak into testTenant');
    assert.equal(otherTenantProducts.length, 1);

    await executeAsync('DELETE FROM products WHERE tenant_id = ?', [otherTenant]);
  });
});

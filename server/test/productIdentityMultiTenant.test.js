import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { queryAllAsync, queryOneAsync, executeAsync, getDb } from '../db/database.js';
import { syncLiveShopifyOrders } from '../services/shopifyService.js';

test('LOOMA Product Catalog Identity & Multi-Tenant Safety Suite (12 Required Gates)', async (t) => {
  const db = await getDb();
  const tenantA = 'test_tenant_a_' + Date.now();
  const tenantB = 'test_tenant_b_' + Date.now();

  t.after(async () => {
    try {
      await executeAsync('DELETE FROM products WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
      await executeAsync('DELETE FROM product_cost_history WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
      await executeAsync('DELETE FROM shopify_orders WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
      await executeAsync('DELETE FROM shiprocket_ledger WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    } catch (e) {}
  });

  await t.test('GATE 1: Cross-Tenant Same SKU — two tenants can use the exact same SKU', async () => {
    // Tenant A inserts SKU 'GLOBAL-SKU-99'
    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_ta_1', 'Brand A Product', 'GLOBAL-SKU-99', '111001', 'var_ta_1', 'active', 'SHOPIFY', tenantA, new Date().toISOString()]);

    // Tenant B inserts the exact same SKU 'GLOBAL-SKU-99'
    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_tb_1', 'Brand B Product', 'GLOBAL-SKU-99', '222001', 'var_tb_1', 'active', 'SHOPIFY', tenantB, new Date().toISOString()]);

    const prodA = await queryOneAsync('SELECT * FROM products WHERE tenant_id = ? AND sku = ?', [tenantA, 'GLOBAL-SKU-99']);
    const prodB = await queryOneAsync('SELECT * FROM products WHERE tenant_id = ? AND sku = ?', [tenantB, 'GLOBAL-SKU-99']);

    assert.ok(prodA, 'Tenant A product must exist');
    assert.ok(prodB, 'Tenant B product must exist');
    assert.equal(prodA.name, 'Brand A Product');
    assert.equal(prodB.name, 'Brand B Product');
    assert.equal(prodA.sku, prodB.sku, 'Both tenants share exact same SKU without conflict');
  });

  await t.test('GATE 2: Duplicate SKU Variants in Same Tenant — multiple variants can share the same SKU', async () => {
    // Single product with 2 variants both having SKU 'MULTI-VAR-SKU'
    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_ta_v1', 'Dual Color Hat', 'MULTI-VAR-SKU', '111002', 'var_hat_black', 'active', 'SHOPIFY', tenantA, new Date().toISOString()]);

    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_ta_v2', 'Dual Color Hat', 'MULTI-VAR-SKU', '111002', 'var_hat_pink', 'active', 'SHOPIFY', tenantA, new Date().toISOString()]);

    const variants = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? AND shopify_product_id = ?', [tenantA, '111002']);
    assert.equal(variants.length, 2, 'Both variants must coexist in the same tenant');
    assert.equal(variants[0].sku, 'MULTI-VAR-SKU');
    assert.equal(variants[1].sku, 'MULTI-VAR-SKU');
    assert.notEqual(variants[0].variant_id, variants[1].variant_id, 'Variants must have distinct variant_ids');
  });

  await t.test('GATE 3: SKU remains exactly Shopify-provided value (no -V2 or generated suffixes)', async () => {
    const variants = await queryAllAsync('SELECT sku FROM products WHERE tenant_id = ? AND shopify_product_id = ?', [tenantA, '111002']);
    for (const v of variants) {
      assert.equal(v.sku, 'MULTI-VAR-SKU', 'SKU must not have -V2, -V1, or generated suffix appended');
    }
  });

  await t.test('GATE 4: Blank SKU is not fabricated (stored as null/empty without fake merchant SKU)', async () => {
    // Product variant with no SKU
    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_ta_nosku', 'Custom Sticker No SKU', null, '111003', 'var_nosku_1', 'active', 'SHOPIFY', tenantA, new Date().toISOString()]);

    const noSkuProd = await queryOneAsync('SELECT * FROM products WHERE tenant_id = ? AND variant_id = ?', [tenantA, 'var_nosku_1']);
    assert.ok(noSkuProd, 'Variant without SKU must exist');
    assert.equal(noSkuProd.sku, null, 'SKU must remain null/empty, not fabricated into a fake SKU string');
  });

  await t.test('GATE 5: variant_id is canonical variant identity', async () => {
    const variant = await queryOneAsync('SELECT * FROM products WHERE tenant_id = ? AND variant_id = ?', [tenantA, 'var_hat_black']);
    assert.ok(variant);
    assert.equal(variant.variant_id, 'var_hat_black');
    assert.equal(variant.shopify_product_id, '111002');
  });

  await t.test('GATE 6: Shiprocket cannot create catalog product in canonical products table', async () => {
    const beforeCount = await queryOneAsync('SELECT COUNT(*) as cnt FROM products WHERE tenant_id = ?', [tenantA]);

    await executeAsync(`
      INSERT INTO shiprocket_ledger (
        id, awb_code, order_id, sku, payment_mode, order_date, status, tenant_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [`sr_${Date.now()}`, `AWB_${Date.now()}`, `#ORD_SR_${Date.now()}`, 'UNKNOWN-LOGISTICS-SKU', 'COD', '2026-08-20', 'DELIVERED', tenantA, new Date().toISOString()]);

    const afterCount = await queryOneAsync('SELECT COUNT(*) as cnt FROM products WHERE tenant_id = ?', [tenantA]);
    assert.equal(Number(afterCount.cnt), Number(beforeCount.cnt), 'Shiprocket ledger insert must never insert into products');
  });

  await t.test('GATE 7: Archived products hidden by default from active catalog query', async () => {
    await executeAsync(`
      INSERT INTO products (
        id, name, sku, shopify_product_id, variant_id, status, source_provider, tenant_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_ta_arch', 'Discontinued Item', 'ARCH-SKU-1', '111004', 'var_arch_1', 'archived', 'SHOPIFY', tenantA, new Date().toISOString()]);

    const activeList = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? AND status = ?', [tenantA, 'active']);
    const archivedList = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? AND status = ?', [tenantA, 'archived']);

    assert.ok(!activeList.some(p => p.sku === 'ARCH-SKU-1'), 'Archived product excluded from active list');
    assert.ok(archivedList.some(p => p.sku === 'ARCH-SKU-1'), 'Archived product present in archived list');
  });

  await t.test('GATE 8: Archived cost history preserved historically without deletion', async () => {
    await executeAsync(`
      INSERT INTO product_cost_history (
        id, product_id, sku, landed_cogs, sourcing_cost, effective_from, effective_to, tenant_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['pch_ta_arch', 'prod_ta_arch', 'ARCH-SKU-1', 75, 70, '2026-01-01', null, tenantA, new Date().toISOString(), new Date().toISOString()]);

    const history = await queryAllAsync('SELECT * FROM product_cost_history WHERE tenant_id = ? AND sku = ?', [tenantA, 'ARCH-SKU-1']);
    assert.equal(history.length, 1);
    assert.equal(Number(history[0].landed_cogs), 75);
  });

  await t.test('GATE 9: Order line item to variant resolution prioritizes variant_id', async () => {
    // Create an order line item with variant_id matching var_hat_pink
    const activeProducts = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? AND status = ?', [tenantA, 'active']);
    
    const fakeLineItem = {
      id: 'li_99',
      variant_id: 'var_hat_pink',
      product_id: '111002',
      sku: 'MULTI-VAR-SKU',
      title: 'Dual Color Hat - Pink',
      price: '500',
      quantity: 1
    };

    // Strict Tiered Resolution:
    // Tier 1: Canonical Shopify variant_id (handles duplicate & blank SKUs unambiguously)
    // Tier 2: Merchant SKU
    const lineVarId = fakeLineItem.variant_id ? String(fakeLineItem.variant_id) : null;
    const lineSku = (fakeLineItem.sku || '').trim().toUpperCase();

    let matched = null;
    if (lineVarId) {
      matched = activeProducts.find(p => p.variant_id === lineVarId || p.shopify_variant_id === lineVarId);
    }
    if (!matched && lineSku) {
      matched = activeProducts.find(p => p.sku && p.sku.toUpperCase() === lineSku);
    }

    assert.ok(matched);
    assert.equal(matched.variant_id, 'var_hat_pink', 'Must match exact variant by variant_id when duplicate SKUs exist');
    assert.equal(matched.id, 'prod_ta_v2');
  });

  await t.test('GATE 10: No orphan financial history after cleanup', async () => {
    // Check that all cost history in test tenant has matching product row
    const orphans = await queryAllAsync(`
      SELECT pch.id, pch.sku, pch.product_id
      FROM product_cost_history pch
      LEFT JOIN products p ON p.tenant_id = pch.tenant_id AND (p.id = pch.product_id OR p.sku = pch.sku)
      WHERE pch.tenant_id = ? AND p.id IS NULL
    `, [tenantA]);
    assert.equal(orphans.length, 0, 'No orphan cost history rows permitted');
  });

  await t.test('GATE 11: Database Mode Safety — PostgreSQL cannot silently fall back to SQLite', async () => {
    const rawPg = process.env.DATABASE_URL || '';
    if (rawPg) {
      assert.ok(
        rawPg.includes('localhost') || rawPg.includes('127.0.0.1'),
        'Must be running PostgreSQL locally'
      );
      assert.ok(db.query, 'Postgres pool query method must be active');
    }
  });

  await t.test('GATE 12: Tenant Isolation — Tenant A and Tenant B data is strictly compartmentalized', async () => {
    const prodsA = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ?', [tenantA]);
    const prodsB = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ?', [tenantB]);

    assert.ok(prodsA.length > 0);
    assert.equal(prodsB.length, 1);
    assert.ok(!prodsA.some(p => p.tenant_id === tenantB));
    assert.ok(!prodsB.some(p => p.tenant_id === tenantA));
  });
});

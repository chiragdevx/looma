import test from 'node:test';
import assert from 'node:assert/strict';
import { executeAsync, queryOneAsync, queryAllAsync } from '../db/database.js';
import { addCostVersion, getCostHistory, previewCostVersionImpact, syncCurrentProductEconomicsCache } from '../services/costHistoryService.js';

test('LOOMA Backdated Cost Versioning & Cache Resolution Suite', async (t) => {
  const tenant = 'test_backdate_suite_tenant';

  // Setup & teardown helpers
  const cleanup = async () => {
    await executeAsync('DELETE FROM product_cost_history WHERE tenant_id = ?', [tenant]);
    await executeAsync('DELETE FROM products WHERE tenant_id = ?', [tenant]);
  };

  await cleanup();

  await t.test('RULE 1: Backdate with NO newer version → current cost changes immediately', async () => {
    const prodId = 'prod_bk_1';
    const sku = 'BK-100';

    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [prodId, 'Backdate Base Product', sku, '8801', 'var_bk_1', 'active', 100, 0.05, tenant, new Date().toISOString()]);

    // Initial version from Jan 1: ₹100, 5%
    await addCostVersion({
      productId: prodId,
      sku,
      landedCogs: 100,
      productGstSlab: 0.05,
      effectiveFrom: '2026-01-01T00:00:00.000Z',
      tenantId: tenant
    });

    // Backdate edit: Aug 1 (24 days in past), COGS ₹200, 12% GST
    const res = await addCostVersion({
      productId: prodId,
      sku,
      landedCogs: 200,
      productGstSlab: 0.12,
      effectiveFrom: '2026-08-01T00:00:00.000Z',
      note: 'Aug 1 price adjustment',
      tenantId: tenant
    });

    assert.equal(res.isCurrentActive, true, 'Must report as current active version');

    // Verify products table cache
    const prod = await queryOneAsync('SELECT landed_cogs, product_gst_slab FROM products WHERE id = ? AND tenant_id = ?', [prodId, tenant]);
    assert.equal(Number(prod.landed_cogs), 200, 'products.landed_cogs must be updated to ₹200');
    assert.equal(Number(prod.product_gst_slab), 0.12, 'products.product_gst_slab must be updated to 0.12');

    // Verify history intervals
    const history = await getCostHistory(prodId, tenant);
    assert.equal(history.length, 2);
    assert.equal(history[0].effective_from, '2026-01-01T00:00:00.000Z');
    assert.equal(history[0].effective_to, '2026-08-01T00:00:00.000Z');
    assert.equal(Number(history[0].landed_cogs), 100);

    assert.equal(history[1].effective_from, '2026-08-01T00:00:00.000Z');
    assert.equal(history[1].effective_to, null, 'Must be open-ended');
    assert.equal(Number(history[1].landed_cogs), 200);
  });

  await t.test('RULE 2: Backdate with a NEWER later version → current cost does NOT change', async () => {
    const prodId = 'prod_bk_2';
    const sku = 'BK-200';

    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [prodId, 'Multi-Version Product', sku, '8802', 'var_bk_2', 'active', 100, 0.05, tenant, new Date().toISOString()]);

    // Initial Jan 1 -> Aug 20
    await addCostVersion({
      productId: prodId,
      sku,
      landedCogs: 100,
      productGstSlab: 0.05,
      effectiveFrom: '2026-01-01T00:00:00.000Z',
      tenantId: tenant
    });

    // Newer version: Aug 20 -> null (₹300, 18%)
    await addCostVersion({
      productId: prodId,
      sku,
      landedCogs: 300,
      productGstSlab: 0.18,
      effectiveFrom: '2026-08-20T00:00:00.000Z',
      tenantId: tenant
    });

    // Check preview before saving
    const preview = await previewCostVersionImpact({
      productId: prodId,
      sku,
      effectiveFrom: '2026-08-10T00:00:00.000Z',
      tenantId: tenant
    });
    assert.equal(preview.hasNewerVersion, true, 'Preview must detect newer version');
    assert.equal(preview.effectiveTo, '2026-08-20T00:00:00.000Z', 'Preview must slice end to Aug 20');

    // Backdate edit: Aug 10 (between Jan 1 and Aug 20), COGS ₹250
    const res = await addCostVersion({
      productId: prodId,
      sku,
      landedCogs: 250,
      productGstSlab: 0.18,
      effectiveFrom: '2026-08-10T00:00:00.000Z',
      tenantId: tenant
    });

    assert.equal(res.isCurrentActive, false, 'Must report as NOT current active version');
    assert.equal(res.currentActiveRate, 300, 'Must report current active rate as ₹300');

    // Verify products table cache remained ₹300
    const prod = await queryOneAsync('SELECT landed_cogs, product_gst_slab FROM products WHERE id = ? AND tenant_id = ?', [prodId, tenant]);
    assert.equal(Number(prod.landed_cogs), 300, 'products.landed_cogs must remain ₹300');
    assert.equal(Number(prod.product_gst_slab), 0.18);

    // Verify history intervals
    const history = await getCostHistory(prodId, tenant);
    assert.equal(history.length, 3);
    assert.equal(history[0].effective_from, '2026-01-01T00:00:00.000Z');
    assert.equal(history[0].effective_to, '2026-08-10T00:00:00.000Z');
    assert.equal(Number(history[0].landed_cogs), 100);

    assert.equal(history[1].effective_from, '2026-08-10T00:00:00.000Z');
    assert.equal(history[1].effective_to, '2026-08-20T00:00:00.000Z');
    assert.equal(Number(history[1].landed_cogs), 250);

    assert.equal(history[2].effective_from, '2026-08-20T00:00:00.000Z');
    assert.equal(history[2].effective_to, null);
    assert.equal(Number(history[2].landed_cogs), 300);
  });

  await t.test('RULE 3: Exact-date edit updates the version in place without duplicate records', async () => {
    const prodId = 'prod_bk_3';
    const sku = 'BK-300';

    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [prodId, 'Exact Match Product', sku, '8803', 'var_bk_3', 'active', null, null, tenant, new Date().toISOString()]);

    await addCostVersion({
      productId: prodId,
      sku,
      landedCogs: 150,
      productGstSlab: 0.12,
      effectiveFrom: '2026-05-01T00:00:00.000Z',
      tenantId: tenant
    });

    // Update exact same date with new COGS ₹175
    await addCostVersion({
      productId: prodId,
      sku,
      landedCogs: 175,
      productGstSlab: 0.18,
      effectiveFrom: '2026-05-01T00:00:00.000Z',
      tenantId: tenant
    });

    const history = await getCostHistory(prodId, tenant);
    assert.equal(history.length, 1, 'Must have exactly 1 record, not duplicate');
    assert.equal(Number(history[0].landed_cogs), 175);
    assert.equal(Number(history[0].product_gst_slab), 0.18);

    const prod = await queryOneAsync('SELECT landed_cogs, product_gst_slab FROM products WHERE id = ? AND tenant_id = ?', [prodId, tenant]);
    assert.equal(Number(prod.landed_cogs), 175);
    assert.equal(Number(prod.product_gst_slab), 0.18);
  });

  await t.test('RULE 4: Refresh/Query products from API returns the identical truth', async () => {
    const prods = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? ORDER BY id ASC', [tenant]);
    assert.equal(prods.length, 3);
    assert.equal(Number(prods.find(p => p.id === 'prod_bk_1').landed_cogs), 200);
    assert.equal(Number(prods.find(p => p.id === 'prod_bk_2').landed_cogs), 300);
    assert.equal(Number(prods.find(p => p.id === 'prod_bk_3').landed_cogs), 175);
  });

  await cleanup();
});

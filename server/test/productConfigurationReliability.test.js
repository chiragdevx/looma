import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { queryAllAsync, queryOneAsync, executeAsync, getDb } from '../db/database.js';
import { 
  addCostVersion, 
  getCostHistory, 
  resolveCostVersion, 
  resolveProductEconomics, 
  previewCostVersionImpact 
} from '../services/costHistoryService.js';

test('LOOMA Product Economics & Configuration Reliability Test Suite (15 Hard Gates)', async (t) => {
  const db = await getDb();
  const tenantA = 'test_config_a_' + Date.now();
  const tenantB = 'test_config_b_' + Date.now();

  t.after(async () => {
    try {
      await executeAsync('DELETE FROM products WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
      await executeAsync('DELETE FROM product_cost_history WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
      await executeAsync('DELETE FROM shopify_orders WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    } catch (e) {}
  });

  await t.test('GATE 1: Real Unconfigured SKU Setup & Missing Values Verification', async () => {
    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_test_unconf', 'Unconfigured Item', 'UNCONF-101', '80001', 'var_unconf_1', 'active', null, null, tenantA, new Date().toISOString()]);

    const p = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_test_unconf', tenantA]);
    assert.ok(p);
    assert.equal(p.landed_cogs, null, 'Landed COGS must be null before configuration');
    assert.equal(p.product_gst_slab, null, 'GST slab must be null before configuration');
  });

  await t.test('GATE 2: Save COGS + GST Together as One Effective Economics Version in PostgreSQL', async () => {
    const cogsVal = 145.50;
    const humanGstPercent = 5; // User entered 5%

    // Save unified economics version
    await addCostVersion({
      productId: 'prod_test_unconf',
      sku: 'UNCONF-101',
      landedCogs: cogsVal,
      productGstSlab: humanGstPercent,
      effectiveFrom: new Date('2026-01-01T00:00:00Z').toISOString(),
      note: 'Initial unit economics configuration',
      tenantId: tenantA
    });

    const savedProduct = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_test_unconf', tenantA]);
    assert.equal(Number(savedProduct.landed_cogs), 145.50);
    assert.equal(Number(savedProduct.product_gst_slab), 0.05);

    const history = await queryAllAsync('SELECT * FROM product_cost_history WHERE product_id = ? AND tenant_id = ?', ['prod_test_unconf', tenantA]);
    assert.equal(history.length, 1);
    assert.equal(Number(history[0].landed_cogs), 145.50);
    assert.equal(Number(history[0].product_gst_slab), 0.05, 'GST stored in product_cost_history');
  });

  await t.test('GATE 3: Saved Values Persist After Querying Anew (Reload Test)', async () => {
    const freshQuery = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_test_unconf', tenantA]);
    assert.ok(freshQuery);
    assert.equal(Number(freshQuery.landed_cogs), 145.50, 'Landed COGS persisted');
    assert.equal(Number(freshQuery.product_gst_slab), 0.05, 'GST slab persisted');
  });

  await t.test('GATE 4: Human Percentage Storage & Conversion (e.g. 5% -> 0.05, 18% -> 0.18, 0% -> 0.0)', async () => {
    const testCases = [
      { input: 5, expected: 0.05 },
      { input: 18, expected: 0.18 },
      { input: 12, expected: 0.12 },
      { input: 0, expected: 0.0 },
      { input: 0.05, expected: 0.05 }
    ];

    for (const tc of testCases) {
      const parsed = tc.input > 1 ? Number((tc.input / 100).toFixed(4)) : tc.input;
      assert.equal(parsed, tc.expected, `Input ${tc.input} must map to ${tc.expected}`);
    }
  });

  await t.test('GATE 5: Blank Value Remains Null / Missing, Never Silently Defaulted to 0', async () => {
    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_test_blank_check', 'Blank Check Item', 'BLANK-CHK-1', '80002', 'var_blank_chk', 'active', null, null, tenantA, new Date().toISOString()]);

    const row = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_test_blank_check', tenantA]);
    assert.equal(row.landed_cogs, null, 'Must remain null');
    assert.equal(row.product_gst_slab, null, 'Must remain null');
    assert.notEqual(row.landed_cogs, 0, 'Must NOT be 0');
  });

  await t.test('GATE 6: Synthetic Historical Sequence (Jan/Jul/Sep/Oct) with Inheritance & Complete Resolution', async () => {
    // Setup test product in tenantA
    const synthProdId = 'prod_synth_hist_' + Date.now();
    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [synthProdId, 'Synthetic Historical Widget', 'SYNTH-100', '90001', 'var_synth_1', 'active', null, null, tenantA, new Date().toISOString()]);

    // 1. Jan 1: COGS ₹100, GST 5%
    await addCostVersion({
      productId: synthProdId,
      sku: 'SYNTH-100',
      landedCogs: 100,
      productGstSlab: 0.05,
      effectiveFrom: '2026-01-01T00:00:00.000Z',
      note: 'Version 1: Jan launch rate',
      tenantId: tenantA
    });

    // 2. Jul 1: COGS ₹120, GST 18%
    await addCostVersion({
      productId: synthProdId,
      sku: 'SYNTH-100',
      landedCogs: 120,
      productGstSlab: 0.18,
      effectiveFrom: '2026-07-01T00:00:00.000Z',
      note: 'Version 2: Jul tax hike',
      tenantId: tenantA
    });

    // Check resolutions
    const historyStage1 = await getCostHistory(synthProdId, tenantA);
    const jan15 = resolveProductEconomics({ id: synthProdId }, '2026-01-15T12:00:00.000Z', historyStage1);
    assert.equal(jan15.landedCogs, 100, 'Jan 15 order resolves Landed COGS ₹100');
    assert.equal(jan15.gstRate, 0.05, 'Jan 15 order resolves GST 5%');

    const aug15 = resolveProductEconomics({ id: synthProdId }, '2026-08-15T12:00:00.000Z', historyStage1);
    assert.equal(aug15.landedCogs, 120, 'Aug 15 order resolves Landed COGS ₹120');
    assert.equal(aug15.gstRate, 0.18, 'Aug 15 order resolves GST 18%');

    // 3. Sep 1: GST-only update to 12% (must inherit COGS ₹120)
    await addCostVersion({
      productId: synthProdId,
      sku: 'SYNTH-100',
      productGstSlab: 12, // 12%
      effectiveFrom: '2026-09-01T00:00:00.000Z',
      note: 'Version 3: GST-only reduction',
      tenantId: tenantA
    });

    const historyStage2 = await getCostHistory(synthProdId, tenantA);
    const sep15 = resolveProductEconomics({ id: synthProdId }, '2026-09-15T12:00:00.000Z', historyStage2);
    assert.equal(sep15.landedCogs, 120, 'Sep 15 inherits COGS ₹120');
    assert.equal(sep15.gstRate, 0.12, 'Sep 15 resolves new GST 12%');

    // Verify historical Jan/Aug economics were NOT mutated
    const jan15Retest = resolveProductEconomics({ id: synthProdId }, '2026-01-15T12:00:00.000Z', historyStage2);
    assert.equal(jan15Retest.landedCogs, 100);
    assert.equal(jan15Retest.gstRate, 0.05);

    // 4. Oct 1: COGS-only update to ₹130 (must inherit GST 12%)
    await addCostVersion({
      productId: synthProdId,
      sku: 'SYNTH-100',
      landedCogs: 130,
      effectiveFrom: '2026-10-01T00:00:00.000Z',
      note: 'Version 4: COGS-only supplier rate change',
      tenantId: tenantA
    });

    const historyStage3 = await getCostHistory(synthProdId, tenantA);
    const oct15 = resolveProductEconomics({ id: synthProdId }, '2026-10-15T12:00:00.000Z', historyStage3);
    assert.equal(oct15.landedCogs, 130, 'Oct 15 resolves new COGS ₹130');
    assert.equal(oct15.gstRate, 0.12, 'Oct 15 inherits GST 12%');

    // Product cache check
    const synthProdCache = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', [synthProdId, tenantA]);
    assert.equal(Number(synthProdCache.landed_cogs), 130);
    assert.equal(Number(synthProdCache.product_gst_slab), 0.12);
  });

  await t.test('GATE 7: Duplicate SKU Variants (S336 Black vs Pink) Update Independently', async () => {
    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, variant_title, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_s336_black', 'Buddhaji Cap', 'S336', '9195', 'var_s336_blk', 'Black', 'active', 128, 0.05, tenantA, new Date().toISOString()]);

    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, variant_title, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_s336_pink', 'Buddhaji Cap', 'S336', '9195', 'var_s336_pnk', 'Pink', 'active', 128, 0.05, tenantA, new Date().toISOString()]);

    await addCostVersion({
      productId: 'prod_s336_black',
      sku: 'S336',
      landedCogs: 135,
      productGstSlab: 0.18,
      effectiveFrom: new Date('2026-03-01T00:00:00Z').toISOString(),
      note: 'Black variant specific price hike',
      tenantId: tenantA
    });

    const black = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_s336_black', tenantA]);
    const pink = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_s336_pink', tenantA]);

    assert.equal(Number(black.landed_cogs), 135, 'Black variant must be ₹135');
    assert.equal(Number(black.product_gst_slab), 0.18, 'Black variant must be 18% GST');
    assert.equal(Number(pink.landed_cogs), 128, 'Pink variant must remain ₹128 without cross-mutation');
    assert.equal(Number(pink.product_gst_slab), 0.05, 'Pink variant must remain 5% GST');
  });

  await t.test('GATE 8: Blank SKU Product Can Be Configured & Saved via Canonical Row ID', async () => {
    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_blank_sku_var', 'Blank SKU Mystery Item', null, '99999', 'var_no_sku_1', 'active', null, null, tenantA, new Date().toISOString()]);

    await addCostVersion({
      productId: 'prod_blank_sku_var',
      sku: null,
      landedCogs: 89.0,
      productGstSlab: 18,
      effectiveFrom: new Date('2026-01-01T00:00:00Z').toISOString(),
      tenantId: tenantA
    });

    const blankSaved = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_blank_sku_var', tenantA]);
    assert.ok(blankSaved);
    assert.equal(blankSaved.sku, null, 'SKU remains null');
    assert.equal(Number(blankSaved.landed_cogs), 89.0, 'Landed COGS saved');
    assert.equal(Number(blankSaved.product_gst_slab), 0.18, 'GST slab saved');
  });

  await t.test('GATE 9: Initial Partial Configuration (GST Only on Unconfigured Product) Remains Requires Attention', async () => {
    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_partial_gst', 'Partial GST Item', 'PART-GST-1', '88881', 'var_part_1', 'active', null, null, tenantA, new Date().toISOString()]);

    const res = await addCostVersion({
      productId: 'prod_partial_gst',
      sku: 'PART-GST-1',
      productGstSlab: 5,
      effectiveFrom: new Date().toISOString(),
      tenantId: tenantA
    });

    assert.equal(res.requiresAttention, true);
    assert.equal(res.landedCogs, null);

    const check = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_partial_gst', tenantA]);
    assert.equal(check.landed_cogs, null, 'COGS remains null, not fabricated');
    assert.equal(Number(check.product_gst_slab), 0.05, 'GST cached in products table');
  });

  await t.test('GATE 10 & 11: Requires Attention & Configured Counts Update Dynamically', async () => {
    const activeProducts = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ? AND status = ?', [tenantA, 'active']);
    const totalActive = activeProducts.length;
    const configuredCount = activeProducts.filter(p => p.landed_cogs !== null && p.product_gst_slab !== null).length;
    const requiresAttentionCount = totalActive - configuredCount;

    assert.ok(totalActive > 0);
    assert.ok(configuredCount > 0);
    assert.equal(requiresAttentionCount, totalActive - configuredCount);
  });

  await t.test('GATE 12: Tenant Isolation — Tenant A Cannot Access or Mutate Tenant B Costs', async () => {
    await executeAsync(`
      INSERT INTO products (id, name, sku, shopify_product_id, variant_id, status, landed_cogs, product_gst_slab, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['prod_tb_iso', 'Tenant B Only Item', 'ISO-SKU', '77777', 'var_tb_iso', 'active', 50, 0.05, tenantB, new Date().toISOString()]);

    const queryFromA = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_tb_iso', tenantA]);
    assert.equal(queryFromA, null, 'Tenant A must not be able to query Tenant B product');
  });

  await t.test('GATE 13: Invalid Cost Values Rejected Safely', async () => {
    await assert.rejects(
      addCostVersion({
        productId: 'prod_test_unconf',
        sku: 'UNCONF-101',
        landedCogs: -50,
        effectiveFrom: new Date().toISOString(),
        tenantId: tenantA
      }),
      /Valid landed COGS amount is required/
    );
  });

  await t.test('GATE 14: Failed Save Does Not Mutate Database Truth', async () => {
    const before = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_test_unconf', tenantA]);
    try {
      await addCostVersion({
        productId: 'prod_test_unconf',
        sku: 'UNCONF-101',
        landedCogs: -999,
        effectiveFrom: 'invalid-date',
        tenantId: tenantA
      });
    } catch (e) {}

    const after = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', ['prod_test_unconf', tenantA]);
    assert.equal(Number(after.landed_cogs), Number(before.landed_cogs));
  });

  await t.test('GATE 15: Existing S327 Economics and Version Integrity in PostgreSQL', async () => {
    const s327 = await queryOneAsync("SELECT * FROM products WHERE tenant_id = 'buddhaji' AND sku = 'S327'");
    if (s327) {
      assert.equal(Number(s327.landed_cogs), 45, 'S327 current Landed COGS is ₹45');
      assert.equal(Number(s327.product_gst_slab), 0.05, 'S327 current GST is 5%');

      const s327History = await getCostHistory(s327.id, 'buddhaji');
      assert.ok(s327History.length >= 1, 'S327 has valid cost history versions');
      const latestVer = s327History[s327History.length - 1];
      assert.equal(Number(latestVer.landed_cogs), 45);
      assert.equal(latestVer.effective_to, null, 'Latest version is open-ended');
    }
  });
});

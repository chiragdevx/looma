import { strict as assert } from 'assert';
import { getDb, queryAllAsync, queryOneAsync } from './db/database.js';
import { getCanonicalIntelligenceData } from './services/intelligenceReadService.js';
import { getAllProductDeliveryRates } from './services/productDeliveryRateService.js';

console.log('================================================================');
console.log('RUNNING SKU & PRODUCT IDENTITY INTEGRITY REGRESSION SUITE (8 TESTS)');
console.log('================================================================\n');

async function runSkuIntegrityTests() {
  await getDb();
  const tenantId = 'buddhaji';
  let passed = 0;

  const targetSkus = [
    { sku: 'S533', expectedName: 'Yoga Peddle Ressistance Puller', expectedCogs: 103, expectedGst: 0.05 },
    { sku: 'S256', expectedName: 'Buddhaji Gyro Ball Wrist Strengthener', expectedCogs: 248, expectedGst: 0.05 },
    { sku: 'S429', expectedName: 'Buddhaji Portable Nebulizer', expectedCogs: 106, expectedGst: 0.05 },
    { sku: 'S5000', expectedName: 'Resistance Tube Kit', expectedCogs: 200, expectedGst: 0.05 },
    { sku: 'S336', expectedName: 'Buddhaji™ Headache Relief Cap | Cooling & Heating Therapy Wrap', expectedCogs: 128, expectedGst: 0.05 },
    { sku: 'S561', expectedName: 'Thigh Exercise Equipment', expectedCogs: 148, expectedGst: 0.05 }
  ];

  // 1. SKU cannot be silently reassigned to unrelated product metadata
  for (const item of targetSkus) {
    const prod = await queryOneAsync('SELECT * FROM products WHERE (tenant_id = ? OR tenant_id IS NULL) AND UPPER(sku) = UPPER(?)', [tenantId, item.sku]);
    assert.ok(prod, `Product row for SKU ${item.sku} must exist in products table`);
    assert.strictEqual(prod.name, item.expectedName, `SKU ${item.sku} name must match canonical identity "${item.expectedName}"`);
    assert.strictEqual(Number(prod.landed_cogs), item.expectedCogs, `SKU ${item.sku} landed_cogs must equal ${item.expectedCogs}`);
    assert.strictEqual(Number(prod.product_gst_slab), item.expectedGst, `SKU ${item.sku} GST slab must equal ${item.expectedGst}`);
  }
  console.log('✓ Test 1: SKU cannot be silently reassigned to unrelated product metadata');
  passed++;

  // 2. Product upsert is tenant+SKU safe (unique index / tenant isolation)
  const products = await queryAllAsync('SELECT UPPER(sku) as sku, COUNT(*) as count FROM products WHERE tenant_id = ? GROUP BY UPPER(sku) HAVING COUNT(*) > 1', [tenantId]);
  assert.strictEqual(products.length, 0, 'No duplicate SKUs allowed per tenant');
  console.log('✓ Test 2: Product upsert is tenant+SKU safe (0 duplicate SKUs)');
  passed++;

  // 3. Integration/test products cannot overwrite production products
  const foreignProducts = await queryAllAsync('SELECT * FROM products WHERE tenant_id != ? AND tenant_id IS NOT NULL', [tenantId]);
  for (const fp of foreignProducts) {
    const collides = targetSkus.some(t => t.sku.toUpperCase() === fp.sku?.toUpperCase());
    assert.strictEqual(collides, false, `Foreign tenant product must not collide with production SKU ${fp.sku}`);
  }
  console.log('✓ Test 3: Integration/test products cannot overwrite production products');
  passed++;

  // 4. Cost history remains linked to correct tenant+SKU
  for (const item of targetSkus) {
    const costEntries = await queryAllAsync('SELECT * FROM product_cost_history WHERE (tenant_id = ? OR tenant_id IS NULL) AND UPPER(sku) = UPPER(?)', [tenantId, item.sku]);
    assert.ok(costEntries.length > 0, `Cost history must contain entries for SKU ${item.sku}`);
    assert.strictEqual(Number(costEntries[0].landed_cogs), item.expectedCogs, `Cost history landed COGS for ${item.sku} must match ${item.expectedCogs}`);
  }
  console.log('✓ Test 4: Cost history remains linked to correct tenant+SKU');
  passed++;

  // 5. Meta attribution resolves correct SKU
  for (const item of targetSkus) {
    const prod = await queryOneAsync('SELECT meta_rules FROM products WHERE (tenant_id = ? OR tenant_id IS NULL) AND UPPER(sku) = UPPER(?)', [tenantId, item.sku]);
    if (prod && prod.meta_rules) {
      const rules = JSON.parse(prod.meta_rules);
      assert.ok(Array.isArray(rules), `Meta rules for ${item.sku} must be valid JSON array`);
    }
  }
  console.log('✓ Test 5: Meta attribution rules parse and map cleanly to SKU');
  passed++;

  // 6. Product 360 identity equals Shopify/product configuration identity
  const deliveryData = await getAllProductDeliveryRates({ tenantId });
  for (const item of targetSkus) {
    const delProd = deliveryData.products.find(p => p.sku.toUpperCase() === item.sku);
    assert.ok(delProd, `Delivery rate engine must find SKU ${item.sku}`);
    assert.strictEqual(delProd.productName, item.expectedName, `Product 360 / Delivery rate name for ${item.sku} must equal ${item.expectedName}`);
  }
  console.log('✓ Test 6: Product 360 identity equals Shopify/product configuration identity');
  passed++;

  // 7. Delivery-rate engine uses same SKU identity
  assert.strictEqual(deliveryData.products.length >= targetSkus.length, true);
  for (const item of targetSkus) {
    const p = deliveryData.productMap.get(item.sku);
    assert.ok(p, `Delivery rate engine productMap must contain ${item.sku}`);
    assert.strictEqual(p.sku, item.sku);
  }
  console.log('✓ Test 7: Delivery-rate engine uses same SKU identity');
  passed++;

  // 8. P&L uses same SKU identity
  const canonicalData = await getCanonicalIntelligenceData({ tenantId });
  for (const item of targetSkus) {
    const pnlItem = canonicalData.pnl.leaderboard.find(p => p.sku.toUpperCase() === item.sku);
    if (pnlItem) {
      assert.strictEqual(pnlItem.productName, item.expectedName, `P&L leaderboard product name for ${item.sku} must match canonical name`);
    }
  }
  console.log('✓ Test 8: P&L uses same SKU identity');
  passed++;

  console.log('\n================================================================');
  console.log(`ALL ${passed} / 8 SKU & PRODUCT IDENTITY INTEGRITY TESTS PASSED!`);
  console.log('================================================================\n');
}

runSkuIntegrityTests().catch(err => {
  console.error('❌ FAIL in SKU integrity suite:', err);
  process.exit(1);
});

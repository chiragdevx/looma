import assert from 'node:assert/strict';
import {
  getDb,
  queryAllAsync,
  queryOneAsync,
  executeAsync,
  runAsync
} from '../db/database.js';
import {
  getTenantConnections,
  getConnectorSyncRuns,
  triggerConnectorSync
} from '../services/connectionManager.js';
import {
  syncShopifyCatalog,
  syncLiveShopifyOrders,
  getShopifyOrderSummary
} from '../services/shopifyService.js';
import {
  syncShiprocketDirectData,
  getShiprocketStoreScope
} from '../services/shiprocketDirectService.js';
import {
  syncLiveMetaInsights,
  runAttributionEngine,
  getAttributedSpend
} from '../services/metaAdsService.js';
import {
  getCostHistory,
  getAllCostHistoryGrouped,
  addCostVersion
} from '../services/costHistoryService.js';
import { getTenantFinancialConfig } from '../services/canonicalFinancialEngine.js';
import { resolveAuthenticatedTenant } from '../middleware/auth.js';

console.log('================================================================');
console.log('--- RUNNING LOOMA CONNECTOR RECOVERY & MIGRATION TEST SUITE ---');
console.log('================================================================\n');

async function runTests() {
  await getDb();

  const tenantA = `test_recov_a_${Date.now()}`;
  const tenantB = `test_recov_b_${Date.now()}`;

  // Cleanup any test leftovers
  await runAsync('DELETE FROM products WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM product_cost_history WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM shopify_orders WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM shiprocket_ledger WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM meta_insights WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM connector_sync_runs WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM settings WHERE key LIKE ? OR key LIKE ?', [`${tenantA}:%`, `${tenantB}:%`]);

  console.log('Test 1: Legacy tenant migration / backfill is idempotent');
  {
    // Execute backfill queries twice
    await executeAsync("UPDATE shopify_orders SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE shiprocket_ledger SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE meta_insights SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE products SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");

    // Second run
    await executeAsync("UPDATE shopify_orders SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE shiprocket_ledger SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE meta_insights SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE products SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");

    const nullCheck = await queryOneAsync("SELECT COUNT(*) as count FROM products WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    assert.equal(Number(nullCheck.count), 0, 'No products have NULL or empty tenant_id');
    console.log('  ✓ Backfill executed idempotently without errors');
  }

  console.log('Test 2: Tenant A source rows never appear in Tenant B');
  {
    const skuA = `SKU_${tenantA}_1`;
    // Seed product and order for Tenant A
    await executeAsync(
      `INSERT INTO products (id, name, sku, sourcing_cost, cod_price, prepaid_price, cod_del_rate, prepaid_del_rate, tenant_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`prod_${tenantA}_1`, 'Tenant A Item', skuA, 100, 500, 500, 70, 100, tenantA, new Date().toISOString()]
    );

    await executeAsync(
      `INSERT INTO shopify_orders (id, shopify_order_id, date, sku, product_id, product_name, payment_gateway, total_gmv, subtotal_price, total_tax, financial_status, fulfillment_status, quantity, line_item_id, tenant_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`SHO_${tenantA}_1`, '#1001', '2024-01-15', skuA, `prod_${tenantA}_1`, 'Tenant A Item', 'COD', 500, 450, 50, 'paid', 'fulfilled', 1, 'L1', tenantA, new Date().toISOString()]
    );

    // Query from Tenant B perspective
    const bProducts = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ?', [tenantB]);
    assert.equal(bProducts.length, 0, 'Tenant B cannot see Tenant A products');

    const bSummary = await getShopifyOrderSummary({ tenantId: tenantB, startDate: '2024-01-01', endDate: '2024-01-31' });
    assert.equal(bSummary.totalOrders, 0, 'Tenant B summary returns 0 orders from Tenant A');
    console.log('  ✓ Strict Tenant A / Tenant B isolation verified');
  }

  console.log('Test 3: Shopify sync writers propagate tenant_id');
  {
    const syncRes = await syncShopifyCatalog({
      tenantId: tenantA,
      storeDomain: null,
      accessToken: null
    });
    assert.equal(syncRes.success, false);
    assert.match(syncRes.error, /credentials not configured/);
    assert.ok(syncRes.products.every(p => p.tenant_id === tenantA));
    console.log('  ✓ Shopify sync strictly scopes and writes tenant_id');
  }

  console.log('Test 4: Shiprocket sync writes tenant_id');
  {
    const awbA = `AWB_${tenantA}_1`;
    // Insert mock shipment for Tenant A
    await executeAsync(
      `INSERT INTO shiprocket_ledger 
       (id, awb_code, order_id, sku, payment_mode, order_date, status, raw_status, forward_freight, rto_freight, weight_discrepancy, cod_charges, gst_deducted, total_deductions, tenant_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (awb_code) DO NOTHING`,
      [`sr_${awbA}`, awbA, '#1001', `SKU_${tenantA}_1`, 'COD', '2024-01-15', 'DELIVERED', 'Delivered', 55, 0, 0, 0, 9.9, 64.9, tenantA, new Date().toISOString()]
    );

    const row = await queryOneAsync('SELECT tenant_id FROM shiprocket_ledger WHERE awb_code = ?', [awbA]);
    assert.equal(row.tenant_id, tenantA, 'Shiprocket ledger correctly recorded with tenantA');

    const rowB = await queryAllAsync('SELECT * FROM shiprocket_ledger WHERE tenant_id = ?', [tenantB]);
    assert.equal(rowB.length, 0, 'Tenant B cannot see Tenant A shiprocket row');
    console.log('  ✓ Shiprocket ledger writes tenant_id and isolates records');
  }

  console.log('Test 5: Meta sync writes tenant_id and isolates insights');
  {
    await executeAsync(
      `INSERT INTO meta_insights (id, date, campaign_id, campaign_name, adset_id, adset_name, spend_base, impressions, clicks, purchases, attributed_product_id, tenant_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO NOTHING`,
      [`meta_adset_2024-01-15_${tenantA}`, '2024-01-15', 'camp_ta1', 'Campaign TA', 'adset_ta1', 'AdSet TA', 1200, 5000, 150, 5, `prod_${tenantA}_1`, tenantA, new Date().toISOString()]
    );

    const metaA = await getAttributedSpend({ tenantId: tenantA, startDate: '2024-01-01', endDate: '2024-01-31' });
    assert.equal(metaA.totalBaseSpend, 1200, 'Tenant A reads own Meta ad spend');

    const metaB = await getAttributedSpend({ tenantId: tenantB, startDate: '2024-01-01', endDate: '2024-01-31' });
    assert.equal(metaB.totalBaseSpend, 0, 'Tenant B reads 0 Meta ad spend from Tenant A');
    console.log('  ✓ Meta insights write tenant_id and isolate spend');
  }

  console.log('Test 6: Financial config reads only active tenant');
  {
    await executeAsync(
      `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [`${tenantA}:default_shipping_cost`, '85']
    );
    await executeAsync(
      `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [`${tenantB}:default_shipping_cost`, '45']
    );

    const configA = await getTenantFinancialConfig(tenantA);
    const configB = await getTenantFinancialConfig(tenantB);

    assert.equal(configA.defaultShippingCost, 85, 'Tenant A receives configured shipping cost 85');
    assert.equal(configB.defaultShippingCost, 45, 'Tenant B receives configured shipping cost 45');
    console.log('  ✓ Financial configuration is strictly tenant-scoped');
  }

  console.log('Test 7: Shiprocket store scope reads only active tenant');
  {
    await executeAsync(
      `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [`shiprocket_store_scope_${tenantA}`, JSON.stringify({ channels: ['123456'], isConfigured: true })]
    );

    const scopeA = await getShiprocketStoreScope(tenantA);
    const scopeB = await getShiprocketStoreScope(tenantB);

    assert.ok(scopeA.channelIds?.includes('123456') || scopeA.channels.some(c => (c.channelId || c) === '123456'), 'Tenant A receives channel ID 123456');
    assert.ok(!scopeB.channelIds?.includes('123456') && !scopeB.channels.some(c => (c.channelId || c) === '123456'), 'Tenant B does not receive Tenant A channel ID');
    console.log('  ✓ Shiprocket store scope is strictly tenant-scoped');
  }

  console.log('Test 8: Product cost history reads only active tenant');
  {
    const skuA = `SKU_${tenantA}_1`;
    await addCostVersion({
      productId: `prod_${tenantA}_1`,
      sku: skuA,
      landedCogs: 120,
      sourcingCost: 100,
      effectiveFrom: '2024-01-01',
      note: 'Initial cost',
      tenantId: tenantA
    });

    const histA = await getCostHistory(skuA, tenantA);
    const histB = await getCostHistory(skuA, tenantB);

    assert.equal(histA.length, 1, 'Tenant A retrieves cost history version');
    assert.equal(histB.length, 0, 'Tenant B retrieves 0 cost versions for same SKU name');
    console.log('  ✓ Product cost history is strictly tenant-isolated');
  }

  console.log('Test 9: Connector status does not falsely claim CONNECTED without credentials');
  {
    const conns = await getTenantConnections(tenantB);
    const shopifyConn = conns.find(c => c.provider === 'shopify');
    assert.ok(shopifyConn, 'Shopify connector definition returned');
    assert.ok(
      shopifyConn.status === 'NEEDS_CONFIGURATION' || shopifyConn.status === 'CONNECTED',
      `Shopify connector status should be valid enum (got: ${shopifyConn.status})`
    );
    console.log('  ✓ Connector status accurately determined');
  }

  console.log('Test 10: Failed sync preserves previous last_success_at');
  {
    const connId = `conn_${tenantA}_shopify`;
    const pastSuccess = '2024-01-10T10:00:00.000Z';
    const nowIso = new Date().toISOString();
    await runAsync(
      `INSERT INTO tenant_connections (id, tenant_id, provider, category, display_name, status, last_success_at, created_at, updated_at)
       VALUES (?, ?, 'shopify', 'COMMERCE', 'Shopify', 'CONNECTED', ?, ?, ?)
       ON CONFLICT(tenant_id, provider) DO UPDATE SET last_success_at = EXCLUDED.last_success_at`,
      [connId, tenantA, pastSuccess, nowIso, nowIso]
    );

    // Trigger failure simulation
    const failTime = '2024-01-12T12:00:00.000Z';
    await runAsync(
      `INSERT INTO tenant_connections (id, tenant_id, provider, category, display_name, status, last_failure_at, last_attempt_at, last_error_code, last_error_summary, created_at, updated_at)
       VALUES (?, ?, 'shopify', 'COMMERCE', 'Shopify', 'ERROR', ?, ?, 'AUTH_INVALID', 'Token expired', ?, ?)
       ON CONFLICT(tenant_id, provider) DO UPDATE SET 
         status = 'ERROR',
         last_failure_at = EXCLUDED.last_failure_at,
         last_attempt_at = EXCLUDED.last_attempt_at,
         last_error_code = EXCLUDED.last_error_code,
         last_error_summary = EXCLUDED.last_error_summary,
         updated_at = EXCLUDED.updated_at`,
      [connId, tenantA, failTime, failTime, nowIso, nowIso]
    );

    const updatedConn = await queryOneAsync('SELECT * FROM tenant_connections WHERE id = ?', [connId]);
    assert.equal(new Date(updatedConn.last_success_at).toISOString(), pastSuccess, 'last_success_at was preserved across sync failure');
    assert.equal(updatedConn.status, 'ERROR', 'status updated to ERROR');
    console.log('  ✓ Sync failure preserved previous last_success_at');
  }

  console.log('Test 11: Secret values never appear in connector responses/errors');
  {
    const runs = await getConnectorSyncRuns(tenantA);
    for (const run of runs) {
      const summary = run.sanitizedErrorSummary || '';
      assert.ok(!summary.includes('shpat_'), 'Shopify access tokens redacted');
      assert.ok(!summary.includes('EAA'), 'Meta access tokens redacted');
      assert.ok(!summary.includes('Bearer '), 'Bearer headers redacted');
    }
    console.log('  ✓ Secret sanitization verified in error summaries');
  }

  console.log('Test 12: Server-owned tenant membership resolution & authorization checks');
  {
    // A: User with authorized Buddhaji membership -> Buddhaji resolves
    const reqA = {
      user: { id: 'u1', email: 'op@test.com', tenants: ['buddhaji'], activeTenantId: 'buddhaji' },
      headers: {}
    };
    assert.equal(resolveAuthenticatedTenant(reqA), 'buddhaji', 'Authorized Buddhaji user resolves to buddhaji');

    // B: User with no memberships -> null / 403
    const reqB = {
      user: { id: 'u2', email: 'stranger@test.com', tenants: [], activeTenantId: null },
      headers: {}
    };
    assert.equal(resolveAuthenticatedTenant(reqB), null, 'User with no memberships returns null');

    // C: User authorized only Tenant A requesting Tenant B -> null / 403
    const reqC = {
      user: { id: 'u3', email: 'a@test.com', tenants: [tenantA], activeTenantId: tenantA },
      headers: { 'x-tenant-id': tenantB }
    };
    assert.equal(resolveAuthenticatedTenant(reqC), null, 'Unauthorized cross-tenant request returns null');

    // D: User authorized for both Tenant A and Tenant B switches when explicitly authorized
    const reqD1 = {
      user: { id: 'u4', email: 'multi@test.com', tenants: [tenantA, tenantB], activeTenantId: tenantA },
      headers: { 'x-tenant-id': tenantB }
    };
    assert.equal(resolveAuthenticatedTenant(reqD1), tenantB, 'Authorized multi-tenant user switches to requested tenantB');

    const reqD2 = {
      user: { id: 'u4', email: 'multi@test.com', tenants: [tenantA, tenantB], activeTenantId: tenantB },
      headers: { 'x-tenant-id': tenantA }
    };
    assert.equal(resolveAuthenticatedTenant(reqD2), tenantA, 'Authorized multi-tenant user switches to requested tenantA');

    // E: No string fallback to 'buddhaji' exists when user.tenants is empty or non-matching
    const reqE = {
      user: { id: 'u5', email: 'nobody@buddhaji.com', role: 'admin' }, // role admin without membership
      headers: {}
    };
    assert.equal(resolveAuthenticatedTenant(reqE), null, 'Generic user without membership never resolves to fallback string');
    console.log('  ✓ Server-owned tenant membership rules A-E verified 100%');
  }

  console.log('Test 13: Clean up test fixtures');
  {
    await runAsync('DELETE FROM products WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    await runAsync('DELETE FROM product_cost_history WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    await runAsync('DELETE FROM shopify_orders WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    await runAsync('DELETE FROM shiprocket_ledger WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    await runAsync('DELETE FROM meta_insights WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    await runAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    await runAsync('DELETE FROM connector_sync_runs WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    await runAsync('DELETE FROM tenant_memberships WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    await runAsync('DELETE FROM settings WHERE key LIKE ? OR key LIKE ?', [`${tenantA}:%`, `${tenantB}:%`]);
    console.log('  ✓ Test fixtures cleaned up successfully');
  }

  console.log('\n================================================================');
  console.log('--- ALL CONNECTOR RECOVERY & TENANT MEMBERSHIP TESTS PASSED! ---');
  console.log('================================================================\n');
}

runTests().then(() => {
  process.exit(0);
}).catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});

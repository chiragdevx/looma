import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import app from '../index.js';
import { closeDb, executeAsync } from '../db/database.js';
import { COOKIE_NAME, getSessionSecret } from '../middleware/auth.js';
import { saveLogisticsScope } from '../services/logisticsScopeService.js';
import { encryptCredentials } from '../utils/credentialCrypto.js';

const database = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const target = database ? new URL(database) : null;
const local = target?.pathname === '/looma_dev' && ['localhost', '127.0.0.1'].includes(target.hostname);
test.after(closeDb);

test('Product 360 and Data Health use verified delivery, payment, and tax evidence', { skip: !local }, async t => {
  const empty = randomUUID();
  const populated = randomUUID();
  const catalogless = randomUUID();
  const user = randomUUID();
  const sku = 'REPORT-FIXTURE';
  const store = 'fixture-product-360.myshopify.com';
  const date = '2026-03-10';
  const orders = [
    { id: 'fixture-cod', mode: 'COD', gmv: 1000 },
    { id: 'fixture-prepaid', mode: 'Prepaid', gmv: 500 }
  ];

  t.after(async () => {
    for (const table of ['tenant_memberships', 'tenant_connections', 'logistics_scope_pickup_locations', 'logistics_scope_channels', 'logistics_connections', 'shiprocket_ledger', 'shopify_orders', 'product_cost_history', 'products', 'financial_cost_rules', 'manual_costs', 'meta_insights']) {
      await executeAsync(`DELETE FROM ${table} WHERE tenant_id IN (?, ?, ?)`, [empty, populated, catalogless]);
    }
    await executeAsync('DELETE FROM settings WHERE key = ?', [`logistics_scope_${populated}_lorrigo`]);
  });

  const productIds = new Map();
  for (const workspace of [empty, populated]) {
    const productId = randomUUID();
    productIds.set(workspace, productId);
    await executeAsync('INSERT INTO tenant_memberships (id, tenant_id, user_id, role) VALUES (?, ?, ?, ?)',
      [randomUUID(), workspace, user, 'manager']);
    await executeAsync(`INSERT INTO products (id, tenant_id, name, sku, landed_cogs, packaging_cost, product_gst_slab, pg_fee_rate, magic_checkout_fee_rate)
                        VALUES (?, ?, ?, ?, 100, 20, 0.18, 0.04, NULL)`, [productId, workspace, 'Example Product', sku]);
  }
  await executeAsync('INSERT INTO tenant_memberships (id, tenant_id, user_id, role) VALUES (?, ?, ?, ?)',
    [randomUUID(), catalogless, user, 'manager']);

  for (const [provider, category, creds] of [
    ['shopify', 'COMMERCE', { storeDomain: store, accessToken: 'fixture-shopify-key' }],
    ['lorrigo', 'LOGISTICS', { apiKey: 'fixture-lorrigo-key' }],
    ['shiprocket', 'LOGISTICS', {}]
  ]) {
    await executeAsync(`INSERT INTO tenant_connections (id, tenant_id, provider, category, display_name, status, credentials_encrypted)
                        VALUES (?, ?, ?, ?, ?, 'CONNECTED', ?)`, [randomUUID(), populated, provider, category, provider, encryptCredentials(creds)]);
  }
  await executeAsync(`UPDATE tenant_connections SET data_start_at = ?, data_end_at = ? WHERE tenant_id = ? AND provider = 'shopify'`,
    [date, '2026-03-12', populated]);
  await executeAsync(`INSERT INTO financial_cost_rules
    (id, tenant_id, name, category, rule_type, source_provider, calculation_basis, rate_percent, effective_from, is_active)
    VALUES (?, ?, 'Magic Checkout Fee', 'PAYMENT_FEES', 'PERCENTAGE', 'SHOPIFY', 'SALES_AMOUNT', 0.65, ?, TRUE)`,
    [`rule_${populated}_magic_checkout`, populated, date]);
  for (const order of orders) {
    await executeAsync(`INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, date, sku, product_id, product_name,
                        payment_gateway, total_gmv, subtotal_price, total_tax, quantity, created_at, fulfillment_tracking)
                        VALUES (?, ?, ?, ?, ?, ?, 'Example Product', ?, ?, ?, 0, 1, ?, ?)`,
      [randomUUID(), populated, order.id, date, sku, productIds.get(populated), order.mode, order.gmv, order.gmv, `${date}T12:00:00+05:30`,
        JSON.stringify([{ number: `${order.id}-${populated}`, quantity: 1 }])]);
  }
  await saveLogisticsScope({ tenantId: populated, provider: 'lorrigo', channels: [{ channelId: 'generic-shopify' }] });
  await executeAsync(`INSERT INTO shiprocket_ledger (id, tenant_id, awb_code, order_id, sku, payment_mode,
                      order_date, status, channel_name, courier_name, forward_freight, gst_deducted, total_deductions)
                      VALUES (?, ?, ?, ?, ?, 'COD', ?, 'DELIVERED', ?, 'Fixture Carrier', 50, 9, 59)`,
  [randomUUID(), populated, `${orders[0].id}-${populated}`, orders[0].id, sku, date, store]);

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const host = `http://127.0.0.1:${server.address().port}`;
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (String(url).startsWith(host)) return realFetch(url, options);
    if (new URL(url).pathname === '/api/v2/transactions/shipping-charges') {
      return Promise.resolve(Response.json({
        success: true, pagination: { page: 1, total: 2, totalPages: 1 },
        data: orders.map(order => ({
          awb: `${order.id}-${populated}`, total_freight_charges: 75, fw_charge: 75, rto_charge: 0, on_hold_amount: 0
        }))
      }));
    }
    assert.equal(new URL(url).origin + new URL(url).pathname, 'https://app.lorrigo.com/api/v2/orders');
    return Promise.resolve(Response.json({ hasMore: false, orders: orders.map(order => ({
      id: order.id, awb: `${order.id}-${populated}`, orderNumber: 'ref-' + order.id, channel: 'SHOPIFY', channelCode: 'generic-shopify',
      courier: 'Fixture Carrier', createdAt: date, status: 'DELIVERED', paymentType: order.mode,
      productDetails: { products: [{ sku, quantity: 1 }] }
    })) }));
  });
  const session = jwt.sign({ id: user, activeTenantId: empty, tenants: [empty, populated, catalogless], role: 'manager' }, getSessionSecret());
  const requestReport = async (workspace, route, dateFilter = date, extra = {}) => {
    const query = new URLSearchParams({ preset: 'custom', startDate: dateFilter, endDate: dateFilter, ...extra });
    const response = await fetch(`${host}${route}?${query}`, {
      headers: { Cookie: `${COOKIE_NAME}=${session}`, 'X-Tenant-ID': workspace }
    });
    const body = await response.json();
    assert.equal(response.status, 200, body.error);
    return body.data;
  };

  const productRoute = `/api/intelligence/product-360/${sku}`;
  const result = await requestReport(populated, productRoute);
  assert.equal(result.summary360.commerce.deliveredRevenue, 1500);
  assert.equal(result.dualLedgerBreakdown.cod.settled.grossRevenue, 1000);
  assert.equal(result.dualLedgerBreakdown.prepaid.settled.grossRevenue, 500);
  assert.equal(result.dualLedgerBreakdown.prepaid.settled.pgFees, null);
  assert.equal(result.dualLedgerBreakdown.cod.settled.shipping, null);

  const missing = await requestReport(empty, productRoute);
  assert.equal(missing.summary360.commerce.orders, null);
  assert.equal(missing.summary360.commerce.deliveredRevenue, null);
  assert.equal(missing.summary360.advertising.baseSpend, null);
  assert.equal(missing.summary360.logistics.deliveryRate, null);
  assert.equal(missing.summary360.logistics.shipmentsCount, null);
  assert.equal(missing.dualLedgerBreakdown.prepaid.settled.pgFees, null);

  const health = await requestReport(populated, '/api/data-health');
  assert.equal(health.products.cogsCoveragePct, 100);
  assert.equal(health.products.deliveredUnitsMissingCogs, 2);
  assert.equal(health.blockers[0].code, 'MISSING_HISTORICAL_COGS');
  assert.equal(health.gst.provisionalManagement.estimatedOutputGst, 228.81);
  const pnl = await requestReport(populated, '/api/intelligence/pnl');
  assert.equal(pnl.liveActuals.portfolio.deliveredRevenue, 1500);
  assert.equal(pnl.liveActuals.portfolio.orderEventCounts.deliveredOrders, 2);
  assert.equal(pnl.liveActuals.portfolio.actualLogistics, null);
  assert.equal(pnl.projected.portfolio.projectedDeliveredRevenue, 1500);
  assert.equal(pnl.projected.portfolio.projectedShippingFreight, 134);
  assert.equal(pnl.projected.portfolio.projectedOutputGst, 228.81);
  assert.equal(pnl.projected.assumptions.historicalDeliveryWindow.completedOrders, 2);
  assert.equal(pnl.projected.portfolio.projectedPgFees, 20);
  assert.equal(pnl.projected.portfolio.projectedCheckoutFees, null);
  assert.equal(pnl.projected.portfolio.projectedEbitda, null);
  assert.equal(pnl.liveActuals.portfolio.actualPgFees, null);
  assert.equal(pnl.projected.portfolio.expectedFreightMetadata.courierGst, null);
  await executeAsync('UPDATE products SET magic_checkout_fee_rate = 0 WHERE id = ? AND tenant_id = ?', [productIds.get(populated), populated]);
  const configuredPnl = await requestReport(populated, '/api/intelligence/pnl');
  assert.equal(configuredPnl.projected.portfolio.projectedCheckoutFees, 0);
  assert.ok(Number.isFinite(configuredPnl.projected.portfolio.projectedEbitda));

  for (const [workspace, name, amount, allocation, allocatedSku, effectiveFrom, tax = 0, itc = false] of [
    [populated, 'Rent', 40, 'PORTFOLIO_OVERHEAD', null, date, 7.2, false],
    [populated, 'Product software', 60, 'PRODUCT_ALLOCATION', sku, date, 10.8, true],
    [populated, 'Other product', 30, 'PRODUCT_ALLOCATION', 'OTHER-SKU', date],
    [empty, 'Other tenant', 999, 'PORTFOLIO_OVERHEAD', null, date],
    [populated, 'Outside period', 999, 'PORTFOLIO_OVERHEAD', null, '2026-03-09']
  ]) {
    await executeAsync(`INSERT INTO manual_costs
      (id, tenant_id, name, category, amount, base_amount, tax_amount, itc_eligible, effective_from, allocation_type, allocated_sku)
      VALUES (?, ?, ?, 'SOFTWARE', ?, ?, ?, ?, ?, ?, ?)`,
    [randomUUID(), workspace, name, amount + tax, amount, tax, itc, effectiveFrom, allocation, allocatedSku]);
  }
  const withCosts = await requestReport(populated, '/api/intelligence/pnl');
  for (const portfolio of [withCosts.projected.portfolio, withCosts.liveActuals.portfolio]) {
    assert.equal(portfolio.operatingOverheads, 137.2);
    assert.deepEqual(portfolio.overheadsBreakdown.map(cost => cost.name).sort(), ['Other product', 'Product software', 'Rent']);
    assert.equal(portfolio.overheadsBreakdown.find(cost => cost.name === 'Rent').profitCost, 47.2);
  }
  assert.equal(withCosts.projected.portfolio.projectedEbitda, Number((configuredPnl.projected.portfolio.projectedEbitda - 137.2).toFixed(2)));
  const productCosts = await requestReport(populated, '/api/intelligence/pnl', date, { productId: sku });
  assert.equal(productCosts.projected.portfolio.operatingOverheads, 60);
  assert.deepEqual(productCosts.projected.portfolio.overheadsBreakdown.map(cost => cost.name), ['Product software']);
  const productIdCosts = await requestReport(populated, '/api/intelligence/pnl', date, { productId: productIds.get(populated) });
  assert.equal(productIdCosts.projected.portfolio.operatingOverheads, 60);
  await executeAsync(`INSERT INTO financial_cost_rules
    (id, tenant_id, name, category, rule_type, source_provider, calculation_basis, rate_percent, effective_from, is_active)
    VALUES (?, ?, 'Marketing commission', 'MARKETING', 'PERCENTAGE', 'SHOPIFY', 'DELIVERED_SALES', 5, '2026-01-01', TRUE)`,
  [`rule_${populated}_marketing`, populated]);
  const withMarketing = await requestReport(populated, '/api/intelligence/pnl');
  assert.equal(withMarketing.projected.portfolio.marketingCosts, 75);
  assert.equal(withMarketing.projected.portfolio.projectedEbitda, Number((withCosts.projected.portfolio.projectedEbitda - 75).toFixed(2)));
  assert.equal(withMarketing.liveActuals.portfolio.marketingCosts, 75);
  assert.deepEqual(withMarketing.liveActuals.portfolio.marketingCostsBreakdown.map(item => [item.name, item.amount]), [['Marketing commission', 75]]);
  assert.equal(withMarketing.projected.products.find(row => row.sku === sku).marketingCosts, 75);
  await executeAsync('DELETE FROM financial_cost_rules WHERE id = ?', [`rule_${populated}_marketing`]);
  await executeAsync('DELETE FROM manual_costs WHERE tenant_id IN (?, ?)', [empty, populated]);
  const both = await requestReport(populated, '/api/intelligence/logistics', date, { provider: 'all' });
  assert.equal(both.sourcePopulation.shipments, 2);
  assert.equal(both.sourcePopulation.deliveredOrders, 2);
  assert.equal(health.gst.provisionalManagement.estimatedOutputGst, pnl.leaderboard.find(row => row.sku === sku).outputGst);
  assert.equal(health.gst.provisionalManagement.sourceSupportedCourierGst, null);
  assert.equal(health.gst.provisionalManagement.totalProvisionalManagementItc, null);
  assert.ok(health.connections.every(row => !Object.hasOwn(row, 'credentials_encrypted') && !Object.hasOwn(row, 'config_json')));

  const noCatalog = await requestReport(catalogless, '/api/data-health');
  assert.equal(noCatalog.products.cogsCoveragePct, null);
  assert.equal(noCatalog.commerce.distinctOrders, null);
  assert.equal(noCatalog.commerce.gmv, null);
  assert.equal(noCatalog.payments.prepaidOrders, null);
  assert.equal(noCatalog.logistics.matchCoveragePct, null);
  assert.equal(noCatalog.summary.isFinancialReady, false);
  assert.equal(noCatalog.gst.provisionalManagement.estimatedOutputGst, null);
  assert.equal(noCatalog.gst.provisionalManagement.estimatedAdGst, null);

  const coveredEmpty = await requestReport(populated, '/api/data-health', '2026-03-11');
  assert.equal(coveredEmpty.commerce.available, true);
  assert.equal(coveredEmpty.commerce.distinctOrders, 0);
  assert.equal(coveredEmpty.commerce.gmv, 0);
  assert.equal(coveredEmpty.gst.provisionalManagement.estimatedOutputGst, 0);

  await executeAsync('UPDATE products SET product_gst_slab = NULL WHERE tenant_id = ? AND id = ?', [populated, productIds.get(populated)]);
  const missingRate = await requestReport(populated, '/api/data-health');
  assert.equal(missingRate.gst.provisionalManagement.estimatedOutputGst, null);
  assert.equal(missingRate.gst.provisionalManagement.estimatedNetGstPayable, null);

  await executeAsync(`INSERT INTO product_cost_history (id, tenant_id, product_id, sku, landed_cogs, sourcing_cost,
                      product_gst_slab, effective_from, effective_to)
                      VALUES (?, ?, ?, ?, 100, 100, 0.05, '2026-01-01', '2026-04-01')`, [randomUUID(), populated, productIds.get(populated), sku]);
  const historicalTax = await requestReport(populated, '/api/data-health');
  assert.equal(historicalTax.gst.provisionalManagement.estimatedOutputGst, 71.43);

  const accessory = { id: randomUUID(), sku: 'REPORT-ACCESSORY' };
  await executeAsync(`INSERT INTO products (id, tenant_id, name, sku, landed_cogs, packaging_cost, product_gst_slab, pg_fee_rate, magic_checkout_fee_rate)
                      VALUES (?, ?, 'Example Accessory', ?, 50, 0, 0.18, 0.04, 0)`, [accessory.id, populated, accessory.sku]);
  await executeAsync(`INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, date, sku, product_id, product_name,
                      payment_gateway, total_gmv, subtotal_price, total_tax, quantity, created_at, fulfillment_tracking)
                      VALUES (?, ?, ?, ?, ?, ?, 'Example Accessory', 'Prepaid', 100, 100, 0, 2, ?, ?)`,
    [randomUUID(), populated, orders[1].id, date, accessory.sku, accessory.id, `${date}T12:00:00+05:30`,
      JSON.stringify([{ number: `${orders[1].id}-${populated}`, quantity: 2 }])]);
  const basketReport = await requestReport(populated, '/api/intelligence/pnl');
  assert.equal(basketReport.projected.portfolio.expectedFreightMetadata.projectedOrders, 2);
  assert.equal(basketReport.projected.portfolio.projectedShippingFreight, 126);
  assert.equal(basketReport.projected.products.find(row => row.sku === sku).projectedShippingFreight, 81.33);
  assert.equal(basketReport.projected.products.find(row => row.sku === accessory.sku).projectedShippingFreight, 44.67);
  const accessoryReport = await requestReport(populated, '/api/intelligence/pnl', date, { productId: accessory.sku });
  assert.equal(accessoryReport.projected.portfolio.projectedShippingFreight, 44.67);

  await executeAsync(`INSERT INTO meta_insights (id, tenant_id, date, campaign_id, campaign_name, adset_id, adset_name, ad_id,
                      ad_name, ad_account_id, spend_base, attributed_product_id, verified_product_id)
                      VALUES (?, ?, ?, 'fixture-campaign', 'General Campaign', 'fixture-ad-set', 'Group', '8910',
                        'Unnamed Ad', 'fixture-account', 100, ?, ?)`,
    [randomUUID(), populated, date, productIds.get(populated), accessory.id]);
  const withAdvertising = await requestReport(populated, '/api/intelligence/pnl');
  assert.equal(withAdvertising.projected.portfolio.metaSpend, 118);
  assert.equal(withAdvertising.projected.products.find(row => row.sku === sku).adSpend, 0);
  assert.equal(withAdvertising.projected.products.find(row => row.sku === accessory.sku).adSpend, 118);
  await executeAsync(`INSERT INTO meta_insights (id, tenant_id, date, campaign_id, campaign_name, adset_id, adset_name,
                      ad_id, ad_name, ad_account_id, spend_base)
                      VALUES (?, ?, ?, 'fixture-campaign', 'General Campaign', 'fixture-ad-set', 'Group',
                        '8911', 'Unnamed Ad', 'fixture-account', 25)`, [randomUUID(), populated, date]);
  const partialAdvertising = await requestReport(populated, '/api/intelligence/pnl');
  const accessoryAds = partialAdvertising.projected.products.find(row => row.sku === accessory.sku);
  assert.equal(partialAdvertising.projected.portfolio.metaSpend, 147.5);
  assert.equal(partialAdvertising.projected.reconciliation.unallocatedMetaSpend, 29.5);
  assert.equal(accessoryAds.adSpend, null);
  assert.equal(accessoryAds.verifiedAdvertisingBase, 100);
});

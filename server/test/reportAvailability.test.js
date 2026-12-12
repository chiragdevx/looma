import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { closeDb, executeAsync, getDb } from '../db/database.js';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';
import { getLifetimeTerminalStats } from '../services/productDeliveryRateService.js';

const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const database = databaseUrl ? new URL(databaseUrl) : null;
const localPostgres = database?.pathname === '/looma_dev' && ['localhost', '127.0.0.1'].includes(database.hostname);
const options = { skip: !localPostgres };
const date = '2026-06-01';
const selection = { startDate: date, endDate: date, includeHourlyMeta: false };

test.after(closeDb);

test('empty workspace reports require Shopify order and billed freight evidence', options, async () => {
  const report = await getCanonicalIntelligenceData({ ...selection, tenantId: randomUUID() });

  assert.equal(report.dataAvailability.commerce, false);
  assert.equal(report.dataAvailability.logistics, false);
  assert.equal(report.dataAvailability.actualFreight, false);
  assert.equal(report.pnl.liveActuals.freightMetadata.coverageIncomplete, true);
  assert.equal(report.pnl.liveActuals.portfolio.shippingFreight, null);
  assert.equal(report.pnl.portfolio.netPat, null);
  assert.equal(report.customerIntelligence, null);
  assert.equal(report.insights.find(insight => insight.id === 'ins_retention')?.status, 'NEEDS_DATA');
});

test('campaign reporting preserves provider totals and excludes coverage from another workspace', options, async t => {
  await getDb();
  const workspace = randomUUID();
  const otherWorkspace = randomUUID();
  t.after(async () => {
    await executeAsync('DELETE FROM shopify_orders WHERE tenant_id IN (?, ?)', [workspace, otherWorkspace]);
    await executeAsync('DELETE FROM meta_insights WHERE tenant_id IN (?, ?)', [workspace, otherWorkspace]);
  });

  await executeAsync(`
    INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, date, sku, product_id, product_name, payment_gateway, total_gmv, subtotal_price, total_tax)
    VALUES (?, ?, ?, ?, 'SKU', 'product', 'Product', 'card', 100, 100, 0)
  `, [randomUUID(), workspace, randomUUID(), date]);
  for (const tenantId of [workspace, otherWorkspace]) {
    await executeAsync(`
      INSERT INTO meta_insights (id, tenant_id, date, campaign_id, campaign_name, adset_id, adset_name, spend_base, impressions, clicks, purchases)
      VALUES (?, ?, ?, ?, ?, ?, 'Set', 50, 200, 6, 3)
    `, [randomUUID(), tenantId, date, randomUUID(), tenantId === workspace ? 'Visible Campaign' : 'Other Campaign', randomUUID()]);
  }
  const full = await getCanonicalIntelligenceData({ ...selection, tenantId: workspace });
  const marketing = await getCanonicalIntelligenceData({ ...selection, tenantId: workspace, includeFreshness: false });

  assert.equal(full.coverage.shopify.totalRecords, 1);
  assert.equal(full.coverage.meta.totalRecords, 1);
  assert.equal(full.coverage.shiprocket.totalRecords, 0);
  assert.equal(full.dataAvailability.commerce, true);
  assert.equal(full.dataAvailability.advertising, true);
  assert.equal(full.customerIntelligence, null);
  assert.equal(full.insights.find(insight => insight.id === 'ins_retention')?.status, 'NEEDS_DATA');
  assert.equal(marketing.marketing.campaignTable.length, 1);
  assert.match(JSON.stringify(marketing.marketing.campaignTable), /Visible Campaign/);
  assert.doesNotMatch(JSON.stringify(marketing.marketing.campaignTable), /Other Campaign/);
  assert.deepEqual(marketing.marketing, full.marketing);
  assert.deepEqual(marketing.dataAvailability, full.dataAvailability);
  assert.ok(full.freshness);
  assert.equal(marketing.freshness, null);

  const shopifyFunnel = marketing.marketing.funnelJourney;
  assert.equal(shopifyFunnel.purchaseSource, 'shopify');
  assert.equal(shopifyFunnel.stages.purchases, 1);
  assert.equal(shopifyFunnel.stages.thumbstops, 0);
  assert.equal(shopifyFunnel.stages.landingPageViews, null);
  assert.equal(shopifyFunnel.stages.addToCarts, null);
  assert.equal(shopifyFunnel.stages.checkoutsInitiated, null);
  assert.equal(shopifyFunnel.rates.checkoutToPurchaseRate, null);

  const metaOnly = await getCanonicalIntelligenceData({ ...selection, tenantId: otherWorkspace, includeFreshness: false });
  assert.equal(metaOnly.dataAvailability.commerce, false);
  assert.equal(metaOnly.marketing.funnelJourney.purchaseSource, 'meta');
  assert.equal(metaOnly.marketing.funnelJourney.stages.purchases, 3);
  assert.equal(metaOnly.marketing.funnelJourney.stages.deliveredOrders, null);

  const emptySelection = await getCanonicalIntelligenceData({ ...selection, tenantId: workspace, productId: 'missing', includeFreshness: false });
  assert.equal(emptySelection.marketing.funnelJourney.purchaseSource, 'shopify');
  assert.equal(emptySelection.marketing.funnelJourney.stages.purchases, 0);
});

test('one report shares delivery reads and the workspace excludes ownerless shipment history', options, async t => {
  await getDb();
  const tenantId = randomUUID();
  const sku = `TEST-${randomUUID()}`.toUpperCase();
  const shipmentIds = [randomUUID(), randomUUID()];
  t.after(async () => {
    await executeAsync('DELETE FROM shiprocket_ledger WHERE id IN (?, ?)', shipmentIds);
  });

  const addShipment = (shipmentId, owner) => executeAsync(`
    INSERT INTO shiprocket_ledger (id, tenant_id, awb_code, order_id, sku, payment_mode, order_date, status)
    VALUES (?, ?, ?, ?, ?, 'COD', ?, 'DELIVERED')
  `, [shipmentId, owner, shipmentId, shipmentId, sku, date]);
  await addShipment(shipmentIds[0], tenantId);
  await addShipment(shipmentIds[1], null);

  const delivered = await getLifetimeTerminalStats(tenantId);
  assert.equal(delivered.get(sku)?.cod.lifetimeDelivered, 1);

  const queries = [];
  const query = pg.Pool.prototype.query;
  t.mock.method(pg.Pool.prototype, 'query', function (...args) {
    if (args[1]?.[0] === tenantId && /SELECT MIN\(order_date\).*MAX\(order_date\).*FROM shiprocket_ledger/s.test(args[0])) {
      queries.push(args[0]);
    }
    return query.apply(this, args);
  });

  await getCanonicalIntelligenceData({ ...selection, tenantId, includeFreshness: false });
  assert.equal(queries.length, 1);
  await getCanonicalIntelligenceData({ ...selection, tenantId, includeFreshness: false });
  assert.equal(queries.length, 2);
});

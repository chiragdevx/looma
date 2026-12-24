import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { closeDb, executeAsync } from '../db/database.js';
import { resolveAdThresholds, resolveAdTier } from '../domain/adEconomics.js';
import { calculateProratedManualCost } from '../domain/manualCostsContract.js';
import { currentCostVersion } from '../services/costHistoryService.js';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';
import { classifyPaymentMode } from '../services/paymentClassifierService.js';
import { buildLogisticsHierarchyIndex } from '../services/projectedLogisticsService.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';
import { computeShopifyLineRefunds, shopifyLineAmounts, splitMoney } from '../services/shopifyService.js';

const database = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const local = database?.pathname === '/looma_dev' && ['localhost', '127.0.0.1'].includes(database.hostname);
const sumOf = (rows, pick) => Number(rows.reduce((sum, row) => sum + pick(row), 0).toFixed(2));
test.after(closeDb);

test('P&L, ads and daily figures agree for a store with different products, returns and baskets', { skip: !local }, async t => {
  const tenantId = `test_corrections_${randomUUID()}`;
  const A = `${tenantId}-a`;
  const B = `${tenantId}-b`;
  const [day1, day2] = ['2026-08-10', '2026-08-11'];
  t.after(async () => {
    for (const table of ['shopify_orders', 'shiprocket_ledger', 'meta_insights', 'manual_costs', 'products', 'financial_cost_rules']) {
      await executeAsync(`DELETE FROM ${table} WHERE tenant_id = ?`, [tenantId]);
    }
  });
  for (const [id, sku, cost, gst] of [[A, 'FIX-A', 100, 0.05], [B, 'FIX-B', 300, 0.18]]) {
    await executeAsync(`INSERT INTO products (id, sku, name, landed_cogs, packaging_cost, product_gst_slab, pg_fee_rate, magic_checkout_fee_rate, tenant_id, created_at)
      VALUES (?, ?, ?, ?, 10, ?, 0, 0, ?, '2026-08-01T00:00:00Z')`, [id, sku, `Fixture ${sku}`, cost, gst, tenantId]);
  }
  await executeAsync(`INSERT INTO financial_cost_rules (id, tenant_id, name, category, rule_type, source_provider, calculation_basis, rate_percent, filters_json, effective_from, is_active)
    VALUES (?, ?, 'Commission', 'MARKETING', 'PERCENTAGE', 'SHOPIFY', 'DELIVERED_SALES', 5, '[]', '2026-01-01', TRUE)`, [randomUUID(), tenantId]);

  const order = (id, date, lines, mode, status, tags = '') => Promise.all([
    ...lines.map(([product, sku, gmv]) => executeAsync(`INSERT INTO shopify_orders
      (id, shopify_order_id, product_id, date, sku, product_name, total_gmv, subtotal_price, total_tax, quantity, payment_gateway, tags, tenant_id, created_at)
      VALUES (?, ?, ?, ?, ?, 'Fixture', ?, ?, 0, 1, ?, ?, ?, ?)`,
    [randomUUID(), `${tenantId}-${id}`, product, date, sku, gmv, gmv, mode, tags, tenantId, `${date}T10:00:00Z`])),
    executeAsync(`INSERT INTO shiprocket_ledger (id, awb_code, order_id, sku, payment_mode, order_date, status, raw_status,
      forward_freight, rto_freight, cod_charges, weight_discrepancy, gst_deducted, total_deductions, updated_at, tenant_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 100, 0, 0, 0, 18, 118, '2026-08-20T00:00:00Z', ?)`,
    [randomUUID(), `${tenantId}-awb-${id}`, `${tenantId}-${id}`, lines[0][1], mode, date, status, status, tenantId])
  ]);
  await order('delivered', day1, [[A, 'FIX-A', 1050]], 'COD', 'DELIVERED', 'contest, latest');
  await order('returned', day1, [[A, 'FIX-A', 1050]], 'COD', 'RTO_DELIVERED');
  await order('returning', day1, [[A, 'FIX-A', 1050]], 'COD', 'RTO_IN_TRANSIT');
  await order('resent', day2, [[B, 'FIX-B', 2360]], 'Prepaid', 'RTO_DELIVERED');
  await order('basket', day2, [[A, 'FIX-A', 1050], [B, 'FIX-B', 2360]], 'COD', 'DELIVERED');

  const ad = (date, name, spend, purchases) => executeAsync(`INSERT INTO meta_insights
    (id, tenant_id, date, campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name, spend_base, impressions, clicks, purchases)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1000, 100, ?)`,
  [randomUUID(), tenantId, date, randomUUID(), name, randomUUID(), name, randomUUID(), `${name} ad`, spend, purchases]);
  await ad(day1, 'FIX-A', 100, 2);
  await ad(day2, 'FIX-B', 500, 0);
  await ad(day1, 'Everything', 60, 1);

  const read = options => getCanonicalIntelligenceData({ tenantId, startDate: day1, endDate: day2, includeHourlyMeta: false, includeFreshness: false, ...options });
  const report = await read({ includeDailyPnl: true });
  const actual = report.pnl.liveActuals;
  const projected = report.pnl.projected;
  const productRow = (rows, sku) => rows.find(row => row.sku === sku);

  // Tags that merely contain "test" are real orders.
  assert.equal(report.overview.placedOrders, 5);
  // Only the completed COD return gives stock back; one is still travelling and the prepaid one is sent again.
  assert.equal(actual.portfolio.rtoReturnsReversal, 1050);
  assert.equal(actual.portfolio.rtoCogsReversal, 100);
  assert.equal(productRow(actual.products, 'FIX-B').netCogsActivity, 600);
  // One parcel holding two products is shared between them although the courier recorded only the first.
  assert.equal(productRow(actual.products, 'FIX-B').actualLogistics, 118 + 59);
  assert.equal(projected.portfolio.projectedShippingFreight, 5 * 118);

  const { rows, totals } = report.pnl.daily;
  for (const [ledger, field, total] of [
    ['projected', 'ebitda', totals.projected.ebitda], ['projected', 'cogs', projected.portfolio.projectedCogs],
    ['liveActuals', 'ebitda', totals.liveActuals.ebitda], ['liveActuals', 'cogs', actual.portfolio.netCogsActivity]
  ]) {
    assert.ok(Number.isFinite(total), `${ledger} ${field} should be known`);
    assert.equal(sumOf(rows, row => row[ledger][field]), total);
  }
  assert.deepEqual(rows.map(row => row.liveActuals.adSpend), [188.8, 590]);
  assert.deepEqual(rows.map(row => row.liveActuals.cogs), [200, 700]);

  // A single day in the graph is the P&L for that day.
  const oneDay = await read({ startDate: day2, endDate: day2 });
  assert.equal(rows[1].liveActuals.ebitda, oneDay.pnl.liveActuals.portfolio.liveOperatingEbitda);

  // One product carries its own ads and half of the ads that promote everything.
  const onlyA = await read({ productId: 'FIX-A' });
  assert.equal(onlyA.pnl.projected.portfolio.metaBaseSpend, 130);
  assert.equal(onlyA.pnl.projected.portfolio.projectedShippingFreight, 3 * 118 + 59);
  assert.equal(onlyA.pnl.projected.portfolio.projectedCm3, productRow(projected.products, 'FIX-A').projectedCm3);

  const cards = report.marketing.conceptClusters;
  const cardA = cards.find(card => card.driverSku === 'FIX-A');
  const rowA = productRow(projected.products, 'FIX-A');
  assert.equal(cardA.breakEvenRoas, Number((rowA.placedGmv / (rowA.projectedCm2 - rowA.marketingCosts)).toFixed(2)));
  const [failingAd] = cards.find(card => card.driverSku === 'FIX-B').ads;
  assert.deepEqual([failingAd.estimatedGmv, failingAd.roasWithGst, failingAd.performanceTier], [0, 0, 'LOSS_MAKING']);
  assert.equal(report.commerce.salesTrend[0].aov, 1050);
  assert.equal(report.commerce.productRanking.reduce((sum, row) => sum + row.orders, 0), 6);
});

test('break-even is withheld when costs are unknown or orders lose money before ads', () => {
  const base = { placedGmv: 1000, projectedSales: 700, targetNetRoi: 0.15 };
  assert.deepEqual(resolveAdThresholds({ ...base, contributionBeforeAds: 250 }), { breakEvenRoas: 4, targetRoas: 6.9, thresholdStatus: 'READY' });
  assert.equal(resolveAdThresholds({ ...base, contributionBeforeAds: null }).thresholdStatus, 'COSTS_MISSING');
  const losing = resolveAdThresholds({ ...base, contributionBeforeAds: -10 });
  assert.deepEqual([losing.breakEvenRoas, losing.thresholdStatus], [null, 'NOT_PROFITABLE']);
  assert.equal(resolveAdThresholds({ ...base, contributionBeforeAds: 50 }).targetRoas, null);

  const strong = { roas: 9, spend: 1000, purchases: 9 };
  assert.equal(resolveAdTier(strong, losing), 'LOSS_MAKING');
  assert.equal(resolveAdTier(strong, resolveAdThresholds({ ...base, contributionBeforeAds: null })), 'UNRATED');
});

test('a custom-period cost charges each day once', () => {
  const cost = { isActive: true, isRecurring: true, recurrenceFrequency: 'CUSTOM', baseAmount: 1000, taxAmount: 0, amount: 1000, effectiveFrom: '2026-12-01', effectiveTo: '2026-12-10' };
  assert.equal(calculateProratedManualCost(cost, '2026-12-05', '2026-12-05').baseAmount, 100);
  assert.equal(calculateProratedManualCost(cost, '2026-12-01', '2026-12-31').baseAmount, 1000);
});

test('a scheduled cost starts on its date', () => {
  const versions = [
    { landed_cogs: 100, effective_from: '2026-01-01T00:00:00Z', effective_to: '2026-12-25T00:00:00Z' },
    { landed_cogs: 200, effective_from: '2026-12-25T00:00:00Z', effective_to: null }
  ];
  assert.equal(currentCostVersion(versions, Date.parse('2026-12-24T12:00:00Z')).landed_cogs, 100);
  assert.equal(currentCostVersion(versions, Date.parse('2026-12-25T12:00:00Z')).landed_cogs, 200);
  assert.equal(currentCostVersion(versions.slice(1), Date.parse('2026-12-24T12:00:00Z')), null);
});

test('parcels without a recorded charge do not lower the average courier cost', () => {
  const priced = { awb_code: 'A1', sku: 'X', total_deductions: 118, forward_freight: 100, gst_deducted: 18 };
  const unknown = Array.from({ length: 9 }, (_, index) => ({ awb_code: `U${index}`, sku: 'X', total_deductions: null }));
  const index = buildLogisticsHierarchyIndex([priced, { awb_code: 'PENDING_1', sku: 'X', total_deductions: 0 }, ...unknown]);
  assert.equal(index.get('X').effectiveRate, 118);
  assert.equal(buildLogisticsHierarchyIndex(unknown).get('X'), undefined);
});

test('a return that is requested or moving is not complete', () => {
  for (const status of ['RTO_REQUESTED', 'RTO_NDR', 'RETURN_IN_TRANSIT', 'RTO_IN_TRANSIT', 'RTO UNDELIVERED']) {
    assert.equal(classifyShiprocketShipmentStatus(status, status), 'ACTIVE_RTO', status);
  }
  for (const status of ['RTO_DELIVERED', 'RETURN DELIVERED', 'RTO']) assert.equal(classifyShiprocketShipmentStatus(status, status), 'FINAL_RTO', status);
});

test('Shopify lines keep their own tax and discounts, and always add up', () => {
  const line = (price, tax, extra) => ({ price, quantity: 1, tax_lines: [{ price: tax }], ...extra });
  assert.deepEqual([line('10000', '500'), line('10000', '1800')].map(item => shopifyLineAmounts(item, false).charged), [10500, 11800]);
  assert.equal(shopifyLineAmounts(line('1000', '0', { discount_allocations: [{ amount: '100' }, { amount: '50' }] })).net, 850);
  assert.deepEqual(splitMoney(100, [1, 1, 1]), [33.33, 33.34, 33.33]);
});

test('only refunds that were paid out reduce sales', () => {
  const order = transactions => ({ line_items: [{ id: 1 }], refunds: [{ refund_line_items: [{ line_item_id: 1, subtotal: '300' }], transactions }] });
  const refund = transactions => computeShopifyLineRefunds(order(transactions)).get('1') ?? 0;
  assert.equal(refund([{ kind: 'refund', status: 'failure', amount: '300' }]), 0);
  assert.equal(refund([{ kind: 'refund', status: 'success', amount: '250' }]), 250);
  assert.equal(refund([]), 300);
});

test('an untagged cash-on-delivery order is COD', () => {
  assert.equal(classifyPaymentMode({ id: 1, tags: '', payment_gateway_names: ['Cash on Delivery (COD)'] }), 'COD');
  assert.equal(classifyPaymentMode({ id: 1, tags: '', payment_gateway_names: ['razorpay'] }), 'PREPAID');
});

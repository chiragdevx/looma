import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { getDb, executeAsync, queryOneAsync } from '../db/database.js';
import { syncShopifyCatalog, syncLiveShopifyOrders, computeShopifyLineRefunds } from '../services/shopifyService.js';

const creds = { storeDomain: 'sync-fixture.myshopify.com', accessToken: 'fixture-token' };
const date = '2026-11-19';
const order = {
  id: 'shopify-sync-fixture',
  name: '#SYNC-FIXTURE',
  created_at: `${date}T10:00:00Z`,
  total_price: '500.00',
  subtotal_price: '500.00',
  total_tax: '0.00',
  line_items: [{ id: 'line-1', title: 'Archived item', sku: 'ARCHIVED-1', quantity: 1, price: '500.00' }]
};

test('Shopify sync distinguishes access failures from genuine empty results', async (t) => {
  await getDb();
  const tenantId = `test_shopify_errors_${randomUUID()}`;
  t.after(() => executeAsync('DELETE FROM shopify_orders WHERE tenant_id = ?', [tenantId]));
  const options = { tenantId, ...creds, dateFrom: date, dateTo: date };

  await t.test('a rejected catalog token fails synchronization', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }));
    const result = await syncShopifyCatalog(options);
    assert.equal(result.success, false);
    assert.equal(result.status, 'FAILED');
    assert.match(result.error, /rejected the access token/);
  });

  await t.test('a rejected order permission is not a successful empty sync', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
    const result = await syncLiveShopifyOrders({ tenantId, creds, dateFrom: date, dateTo: date });
    assert.equal(result.success, false);
    assert.equal(result.linesUpserted, 0);
    assert.match(result.error, /read_orders/);
  });

  await t.test('a store with zero active products can still import its orders', async (t) => {
    const uniqueOrder = { ...order, id: randomUUID() };
    t.mock.method(globalThis, 'fetch', async (url) =>
      new URL(url).pathname.endsWith('/products.json')
        ? Response.json({ products: [] })
        : Response.json({ orders: [uniqueOrder] })
    );
    const result = await syncShopifyCatalog(options);
    assert.equal(result.success, true);
    assert.equal(result.shopifyProductCount, 0);
    assert.equal(result.ordersIngested, 1);
    const saved = await queryOneAsync('SELECT total_gmv FROM shopify_orders WHERE tenant_id = ? AND id = ?', [
      tenantId, `SHO_${uniqueOrder.id}_${uniqueOrder.line_items[0].id}`
    ]);
    assert.equal(Number(saved?.total_gmv), 500);
  });
});

test('Shopify refunds split the refunded cash across order lines', () => {
  const lines = [{ id: 1 }, { id: 2 }];
  const weights = new Map([['1', 0.6], ['2', 0.4]]);
  const refund = (items, transactions = [], adjustments = []) => ({
    taxes_included: true,
    line_items: lines,
    refunds: [{ refund_line_items: items, transactions, order_adjustments: adjustments }]
  });

  // Transaction total is the cash truth; itemized lines decide the split
  const paid = computeShopifyLineRefunds(refund(
    [{ line_item_id: 1, subtotal: 500, total_tax: 23.81 }],
    [{ kind: 'refund', status: 'success', amount: '500.00' }, { kind: 'refund', status: 'failure', amount: '500.00' }]
  ), weights);
  assert.deepEqual([paid.get('1'), paid.get('2')], [500, 0]);

  // Manual refunds without a transaction use itemized amounts plus weighted shipping refunds
  const manual = computeShopifyLineRefunds(refund(
    [{ line_item_id: 2, subtotal: 300, total_tax: 14.29 }], [], [{ kind: 'shipping_refund', amount: '-50.00', tax_amount: '0' }]
  ), weights);
  assert.deepEqual([manual.get('1'), manual.get('2')], [30, 320]);

  // Tax-exclusive stores add the refunded tax
  const exclusive = computeShopifyLineRefunds({ ...refund([{ line_item_id: 1, subtotal: 100, total_tax: 18 }]), taxes_included: false }, weights);
  assert.equal(exclusive.get('1'), 118);

  // Orders without refunds record verified zero refunds
  assert.deepEqual([...computeShopifyLineRefunds({ line_items: lines, refunds: [] }, weights).values()], [0, 0]);
});

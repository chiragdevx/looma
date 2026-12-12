import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import app from '../index.js';
import { closeDb, executeAsync } from '../db/database.js';
import { COOKIE_NAME, getSessionSecret, requireLocalAuditOperator } from '../middleware/auth.js';
import { getTenantFinancialConfig } from '../services/canonicalFinancialEngine.js';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const target = url ? new URL(url) : null;
const local = target?.pathname === '/looma_dev' && ['localhost', '127.0.0.1'].includes(target.hostname);
test.after(closeDb);

test('settings and overrides follow the authenticated workspace and its editor role', { skip: !local }, async t => {
  const first = randomUUID();
  const second = randomUUID();
  const user = randomUUID();
  t.after(async () => {
    await executeAsync('DELETE FROM tenant_memberships WHERE user_id = ?', [user]);
    await executeAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?)', [first, second]);
    await executeAsync('DELETE FROM settings WHERE key LIKE ? OR key LIKE ?', [`${first}:%`, `${second}:%`]);
    await executeAsync('DELETE FROM shiprocket_ledger WHERE tenant_id IN (?, ?)', [first, second]);
  });

  for (const [workspace, role, pgFee] of [[first, 'manager', 0.015], [second, 'basic_access', 0.04]]) {
    await executeAsync('INSERT INTO tenant_memberships (id, tenant_id, user_id, role) VALUES (?, ?, ?, ?)',
      [randomUUID(), workspace, user, role]);
    await executeAsync('INSERT INTO settings (key, value) VALUES (?, ?)', [`${workspace}:pg_fee_rate`, String(pgFee)]);
    const shipment = randomUUID();
    await executeAsync(`INSERT INTO shiprocket_ledger (id, tenant_id, awb_code, order_id, sku, payment_mode, order_date, status)
                       VALUES (?, ?, ?, ?, 'Example', 'COD', '2026-03-01', 'DELIVERED')`, [shipment, workspace, shipment, shipment]);
  }
  await executeAsync(`INSERT INTO tenant_connections (id, tenant_id, provider, category, display_name, status, account_identifier)
                      VALUES (?, ?, 'shopify', 'COMMERCE', 'Shopify', 'ERROR', 'first-store.myshopify.com')`, [randomUUID(), first]);

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const host = `http://127.0.0.1:${server.address().port}`;
  const session = jwt.sign({ id: user, activeTenantId: first, tenants: [first, second], role: 'manager' }, getSessionSecret());
  const call = (workspace, path, payload, method = 'PUT') => fetch(`${host}${path}`, {
    headers: { Cookie: `${COOKIE_NAME}=${session}`, 'X-Tenant-ID': workspace, 'Content-Type': 'application/json' },
    ...(payload && { method, body: JSON.stringify(payload) })
  });

  const firstResponse = await call(first, '/api/settings');
  const firstSettings = (await firstResponse.json()).data;
  assert.equal(firstResponse.status, 200);
  assert.equal(firstSettings.shopify_store, 'first-store.myshopify.com');
  assert.equal(firstSettings.pg_fee_rate, 0.015);
  assert.equal(firstSettings.magic_checkout_fee_rate, null);
  assert.equal(firstSettings.last_sync_shiprocket, undefined);

  const updated = await call(first, '/api/settings', { pg_fee_rate: 0, magic_checkout_fee_rate: 0.0065, ndr_recovery_rate: 0, target_net_roi: 0.27 });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).data.ndr_recovery_rate, 0);
  const financial = await getTenantFinancialConfig(first);
  assert.equal(financial.pgFeeRate, 0);
  assert.equal(financial.magicCheckoutFeeRate, 0.0065);

  const recovery = await call(first, '/api/products/delivery-rates/ndr-recovery');
  assert.equal(recovery.status, 200);
  assert.equal((await recovery.json()).data.activeRate, 0);
  const preview = await call(first, '/api/settings/shiprocket-scope-preview', {}, 'POST');
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).data.totalRawShipments, 1);

  assert.equal((await call(second, '/api/settings', { pg_fee_rate: 0.09 })).status, 403);
  const secondSettings = (await (await call(second, '/api/settings')).json()).data;
  assert.equal(secondSettings.pg_fee_rate, 0.04);
  assert.equal(secondSettings.ndr_recovery_rate, null);
  assert.equal(secondSettings.shopify_store, null);

  const auto = await call(first, '/api/products/delivery-rates/ndr-recovery/use-auto', {}, 'POST');
  assert.equal(auto.status, 200);
  assert.equal((await auto.json()).data.mode, 'AUTO');
  assert.equal((await (await call(first, '/api/settings')).json()).data.ndr_recovery_rate, null);
});

test('diagnostics use only active workspace rows, and maintenance tools require operator authorization', { skip: !local }, async t => {
  const first = randomUUID();
  const second = randomUUID();
  const user = randomUUID();
  const dated = '2026-03-01';
  t.after(async () => {
    for (const table of ['tenant_memberships', 'meta_insights', 'shopify_orders', 'shiprocket_ledger', 'products']) {
      await executeAsync(`DELETE FROM ${table} WHERE tenant_id IN (?, ?)`, [first, second]);
    }
  });

  for (const workspace of [first, second]) {
    await executeAsync('INSERT INTO tenant_memberships (id, tenant_id, user_id, role) VALUES (?, ?, ?, ?)',
      [randomUUID(), workspace, user, 'basic_access']);
  }
  const product = randomUUID();
  await executeAsync('INSERT INTO products (id, tenant_id, sku, name) VALUES (?, ?, ?, ?)', [product, second, 'Fixture', 'Fixture']);
  await executeAsync(`INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, date, sku, product_id, product_name,
    payment_gateway, total_gmv, subtotal_price, total_tax) VALUES (?, ?, ?, ?, 'Fixture', ?, 'Fixture', 'COD', 231, 231, 0)`,
    [randomUUID(), second, randomUUID(), dated, product]);
  await executeAsync(`INSERT INTO meta_insights (id, tenant_id, date, campaign_id, campaign_name, spend_base)
    VALUES (?, ?, ?, ?, 'Fixture Campaign', 19)`, [randomUUID(), second, dated, randomUUID()]);
  await executeAsync(`INSERT INTO shiprocket_ledger (id, tenant_id, awb_code, order_id, sku, payment_mode, order_date, status, total_deductions)
    VALUES (?, ?, ?, ?, 'Fixture', 'COD', ?, 'DELIVERED', 27)`, [randomUUID(), second, randomUUID(), randomUUID(), dated]);

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const host = `http://127.0.0.1:${server.address().port}`;
  const session = jwt.sign({ id: user, activeTenantId: first, tenants: [first, second], role: 'basic_access' }, getSessionSecret());
  const call = (workspace, endpoint, method = 'GET') => fetch(`${host}${endpoint}`, {
    method, headers: { Cookie: `${COOKIE_NAME}=${session}`, 'X-Tenant-ID': workspace }
  });

  const route = `/api/intelligence/diagnostics?preset=custom&startDate=${dated}&endDate=${dated}`;
  const firstResponse = await call(first, route);
  const secondResponse = await call(second, route);
  assert.equal(firstResponse.status, 200);
  assert.equal(secondResponse.status, 200);
  const empty = (await firstResponse.json()).data;
  const filled = (await secondResponse.json()).data;
  const amounts = stats => [stats.shopify.total_gmv, stats.meta.total_spend_base, stats.shiprocket.total_freight, stats.catalog.total_products].map(Number);
  assert.deepEqual(amounts(empty), [0, 0, 0, 0]);
  assert.deepEqual(amounts(filled), [231, 19, 27, 1]);
  assert.equal((await call(first, '/api/audit/freshness')).status, 200);
  assert.equal((await call(first, '/api/audit/refresh-now', 'POST')).status, 403);
});

test('legacy operator authorization stays unavailable in a hosted client deployment', { skip: !local }, () => {
  const original = process.env.VERCEL;
  process.env.VERCEL = '1';
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  try {
    requireLocalAuditOperator({ isAuditOperator: true }, res, () => assert.fail('Hosted deployment permitted local maintenance.'));
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
  } finally {
    if (original === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = original;
  }
});

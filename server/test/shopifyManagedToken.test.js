import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import app from '../index.js';
import { closeDb, executeAsync, queryOneAsync } from '../db/database.js';
import { COOKIE_NAME, getSessionSecret } from '../middleware/auth.js';
import { decryptCredentials, encryptCredentials } from '../utils/credentialCrypto.js';
import { issueShopifyClientToken } from '../services/shopifyTokenService.js';

const storeDomain = 'managed-shopify-test.myshopify.com';
const appCredentials = { storeDomain, authType: 'client_credentials', clientId: 'fixture-id', clientSecret: 'fixture-secret' };
const tokenResult = (number, scope = 'read_orders,read_products') =>
  Response.json({ access_token: `fixture-token-${number}`, scope, expires_in: 86399 });

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const database = connectionString ? new URL(connectionString) : null;
const local = database?.pathname === '/looma_dev' && ['localhost', '127.0.0.1'].includes(database.hostname);
test.after(closeDb);

test('managed issuance accepts any read-only scope set', async t => {
  t.mock.method(globalThis, 'fetch', async () => tokenResult(1, 'read_orders,read_all_orders,read_products,read_inventory,read_fulfillments,read_locations'));
  assert.equal((await issueShopifyClientToken(appCredentials)).renewalMode, 'client_credentials');
});

test('managed issuance rejects unknown domains, excess access, and unsanitized provider errors', async t => {
  let providerResponse = () => tokenResult(1, 'read_orders,read_products,write_products');
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => providerResponse());
  await assert.rejects(issueShopifyClientToken({ ...appCredentials, storeDomain: 'https://example.net' }), /myshopify\.com/);
  assert.equal(fetchMock.mock.callCount(), 0);
  await assert.rejects(issueShopifyClientToken(appCredentials), /read-only access/);
  providerResponse = () => tokenResult(1, 'read_orders');
  await assert.rejects(issueShopifyClientToken(appCredentials), /Read orders and Read products/);
  providerResponse = () => Response.json({ error: 'shop_not_permitted', error_description: 'fixture-secret' }, { status: 403 });
  await assert.rejects(issueShopifyClientToken(appCredentials), error =>
    /same Shopify organization/.test(error.message) && !error.message.includes('fixture-secret'));
});

test('the saved Shopify app token renews for catalog and orders and recovers once from rejection', { skip: !local }, async t => {
  const tenantId = randomUUID();
  const userId = randomUUID();
  t.after(async () => {
    for (const table of ['tenant_memberships', 'tenant_connections', 'connector_sync_runs', 'shopify_orders', 'products']) {
      await executeAsync(`DELETE FROM ${table} WHERE tenant_id = ?`, [tenantId]);
    }
  });
  await executeAsync('INSERT INTO tenant_memberships (id, tenant_id, user_id, role) VALUES (?, ?, ?, ?)',
    [randomUUID(), tenantId, userId, 'admin']);

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const realFetch = globalThis.fetch;
  let issued = 0;
  let rejected = false;
  const productTokens = [];
  const orderTokens = [];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    const requested = new URL(url);
    if (requested.origin === origin) return realFetch(url, options);
    assert.equal(requested.origin, `https://${storeDomain}`);
    if (requested.pathname === '/admin/oauth/access_token') {
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'error');
      assert.equal(options.body.get('grant_type'), 'client_credentials');
      assert.equal(options.body.get('client_id'), appCredentials.clientId);
      assert.equal(options.body.get('client_secret'), appCredentials.clientSecret);
      assert.equal(options.body.has('scope'), false);
      issued++;
      return Promise.resolve(tokenResult(issued));
    }
    const accessToken = options.headers['X-Shopify-Access-Token'];
    if (requested.pathname.endsWith('/shop.json')) return Promise.resolve(Response.json({ shop: { name: 'Example Store' } }));
    if (requested.pathname.endsWith('/products.json')) {
      productTokens.push(accessToken);
      return Promise.resolve(Response.json({ products: [] }));
    }
    assert.ok(requested.pathname.endsWith('/orders.json'));
    orderTokens.push(accessToken);
    if (rejected && accessToken === 'fixture-token-2') return Promise.resolve(new Response(null, { status: 401 }));
    return Promise.resolve(Response.json({ orders: [] }));
  });

  const session = jwt.sign({ id: userId, activeTenantId: tenantId, tenants: [tenantId], role: 'admin' }, getSessionSecret());
  const post = (path, body) => fetch(`${origin}/api/connections/shopify/${path}`, {
    method: 'POST', headers: { Cookie: `${COOKIE_NAME}=${session}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const saved = await post('connect', appCredentials);
  assert.equal(saved.status, 200);
  assert.doesNotMatch(await saved.text(), /fixture-secret|fixture-token/);
  assert.equal(issued, 1);

  const readStored = async () => {
    const row = await queryOneAsync("SELECT credentials_encrypted FROM tenant_connections WHERE tenant_id = ? AND provider = 'shopify'", [tenantId]);
    assert.doesNotMatch(row.credentials_encrypted, /fixture-secret|fixture-token/);
    return decryptCredentials(row.credentials_encrypted);
  };
  const credentials = await readStored();
  assert.equal(credentials.accessToken, 'fixture-token-1');
  await executeAsync("UPDATE tenant_connections SET credentials_encrypted = ? WHERE tenant_id = ? AND provider = 'shopify'", [
    encryptCredentials({ ...credentials, expiresAt: Date.now() - 1 }), tenantId
  ]);

  const dates = { dateFrom: '2026-12-04', dateTo: '2026-12-04' };
  const catalog = await post('sync', dates);
  assert.equal((await catalog.json()).success, true);
  assert.equal(issued, 2);
  assert.deepEqual(productTokens, ['fixture-token-2']);
  assert.deepEqual(orderTokens, ['fixture-token-2']);

  rejected = true;
  const orders = await post('sync', { ...dates, ordersOnly: true });
  assert.equal((await orders.json()).success, true);
  assert.equal(issued, 3);
  assert.deepEqual(orderTokens.slice(-2), ['fixture-token-2', 'fixture-token-3']);
  assert.equal((await readStored()).accessToken, 'fixture-token-3');
});

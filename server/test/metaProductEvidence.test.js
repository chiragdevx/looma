import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { readMetaProductEvidence, verifiedCreativeProduct } from '../services/metaProductEvidence.js';

const product = {
  id: 'neb-variant', shopify_product_id: '401', shopify_variant_id: '202',
  shopify_product_url: 'https://merchant.example/products/nebulizer'
};
const url = product.shopify_product_url;
const index = new Map([['merchant.example/nebulizer', [product]]]);

test('Meta creative evidence requires one Shopify product and does not infer a variant', () => {
  assert.equal(verifiedCreativeProduct({ link_url: url + '?utm_source=facebook' }, index), product.id);
  assert.equal(verifiedCreativeProduct({ link_url: url, asset_feed_spec: { link_urls: [
    { website_url: 'https://unrelated.example/products/nebulizer' }
  ] } }, index), null);
  assert.equal(verifiedCreativeProduct({ link_url: url, product_set_id: '201' }, index), null);
  const multiple = new Map([['merchant.example/nebulizer', [product, { ...product, id: 'other-color', shopify_variant_id: '203' }]]]);
  assert.equal(verifiedCreativeProduct({ link_url: url }, multiple), null);
  assert.equal(verifiedCreativeProduct({ link_url: url + '?variant=202' }, multiple), product.id);
});

test('after a creative change, only the later verified date can use the current link', async t => {
  t.mock.method(globalThis, 'fetch', input => {
    const request = new URL(input);
    if (request.pathname.endsWith('/activities')) {
      return Response.json({ data: [
        { object_id: '108', event_type: 'update_ad_creative', event_time: '2026-11-19T12:00:00+05:30' },
        { object_id: '108', event_type: 'update_ad_run_status', event_time: '2026-11-21T12:00:00+05:30' }
      ] });
    }
    if (request.pathname.endsWith('/108')) return Response.json({
      id: '108', account_id: '123', created_time: '2026-11-12T03:00:00+05:30', updated_time: '2026-11-21T12:00:00+05:30',
      creative: { link_url: url }
    });
    return Response.json({ timezone_name: 'Asia/Kolkata' });
  });
  const resolved = await readMetaProductEvidence({
    account: 'act_123', token: 'fixture-token', products: [product], cache: { ads: new Map() },
    insights: ['2026-11-18', '2026-11-19', '2026-11-20'].map(date_start => ({ ad_id: '108', date_start, spend: '1.20' }))
  });
  assert.deepEqual([...resolved], [['108:2026-11-20', product.id]]);
});

test('when Meta history cannot be read, dates before the last recorded update remain unresolved', async t => {
  t.mock.method(globalThis, 'fetch', input => {
    const request = new URL(input);
    if (request.pathname.endsWith('/activities')) return new Response('', { status: 403 });
    if (request.pathname.endsWith('/108')) return Response.json({
      id: '108', account_id: '123', created_time: '2026-11-12T03:00:00+05:30', updated_time: '2026-11-19T23:48:00+05:30',
      creative: { link_url: url }
    });
    return Response.json({ timezone_name: 'Asia/Kolkata' });
  });
  const resolved = await readMetaProductEvidence({
    account: 'act_123', token: 'fixture-token', products: [product], cache: { ads: new Map() },
    insights: ['2026-11-18', '2026-11-19', '2026-11-20'].map(date_start => ({ ad_id: '108', date_start, spend: '1.20' }))
  });
  assert.deepEqual([...resolved], [['108:2026-11-20', product.id]]);
});

test('Meta delivery and review status updates preserve the proved historical destination', async t => {
  t.mock.method(globalThis, 'fetch', input => {
    const request = new URL(input);
    if (request.pathname.endsWith('/activities')) return Response.json({ data: [
      { object_id: '108', event_type: 'first_delivery_event', event_time: '2026-11-13T09:00:00+05:30' },
      { object_id: '108', event_type: 'ad_review_approved', event_time: '2026-11-16T10:00:00+05:30' },
      { object_id: '108', event_type: 'update_ad_run_status_to_be_set_after_review', event_time: '2026-11-20T12:00:00+05:30' }
    ] });
    if (request.pathname.endsWith('/108')) return Response.json({
      id: '108', account_id: '123', created_time: '2026-11-12T03:00:00+05:30', updated_time: '2026-11-20T12:00:00+05:30',
      creative: { link_url: url }
    });
    return Response.json({ timezone_name: 'Asia/Kolkata' });
  });
  const resolved = await readMetaProductEvidence({
    account: 'act_123', token: 'fixture-token', products: [product], cache: { ads: new Map() },
    insights: ['2026-11-13', '2026-11-20'].map(date_start => ({ ad_id: '108', date_start, spend: '1.20' }))
  });
  assert.deepEqual([...resolved], [['108:2026-11-13', product.id], ['108:2026-11-20', product.id]]);
});

test('an account ad list supplies multiple dated matches without per-ad requests', async t => {
  const listPages = [];
  t.mock.method(globalThis, 'fetch', input => {
    const request = new URL(input);
    if (request.pathname.endsWith('/activities')) return Response.json({ data: [] });
    if (request.pathname.endsWith('/ads')) {
      const cursor = request.searchParams.get('after');
      listPages.push(cursor);
      return Response.json({
        data: [{
          id: cursor ? '109' : '108', account_id: '123', created_time: '2026-11-12T03:00:00+05:30',
          updated_time: '2026-11-12T03:00:00+05:30', creative: { link_url: url }
        }],
        ...(cursor ? {} : { paging: { next: 'https://graph.facebook.com/next', cursors: { after: 'next' } } })
      });
    }
    assert.ok(request.pathname.endsWith('/act_123'));
    return Response.json({ timezone_name: 'Asia/Kolkata' });
  });
  const resolved = await readMetaProductEvidence({
    account: 'act_123', token: 'fixture-token', products: [product], cache: { ads: new Map() },
    insights: ['108', '109'].map(ad_id => ({ ad_id, date_start: '2026-11-18', spend: '1.20' }))
  });
  assert.deepEqual(listPages, [null, 'next']);
  assert.deepEqual([...resolved], [['108:2026-11-18', product.id], ['109:2026-11-18', product.id]]);
});

test('a Meta rate limit stops further evidence calls for that sync', async t => {
  const requested = [];
  t.mock.method(globalThis, 'fetch', input => {
    requested.push(new URL(input).pathname);
    return Response.json({ error: { code: 80004 } }, {
      status: 400,
      headers: { 'x-business-use-case-usage': JSON.stringify({ '123': [{ estimated_time_to_regain_access: 19 }] }) }
    });
  });
  const options = {
    account: 'act_123', token: 'fixture-token', products: [product], cache: { ads: new Map() },
    insights: [{ ad_id: '108', date_start: '2026-11-18', spend: '1.20' }]
  };
  assert.equal((await readMetaProductEvidence(options)).size, 0);
  assert.equal((await readMetaProductEvidence(options)).size, 0);
  assert.deepEqual(requested, ['/v23.0/act_123']);
  assert.equal(options.cache.rateLimited.retryAfterMinutes, 19);
});

const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const targetDb = dbUrl ? new URL(dbUrl) : null;
const localDatabase = targetDb?.pathname === '/looma_dev' && ['localhost', '127.0.0.1'].includes(targetDb.hostname);

test('the next Meta sync respects a saved provider pause and still refreshes spend', { skip: !localDatabase }, async t => {
  const { closeDb, executeAsync, queryOneAsync } = await import('../db/database.js');
  const { syncLiveMetaInsights } = await import('../services/metaAdsService.js');
  const tenantId = randomUUID();
  const date = '2026-11-18';
  const accountId = `act_${Date.now()}`;
  const cooldownKey = `${tenantId}:meta_product_evidence_retry_after:${accountId}`;
  t.after(async () => {
    await executeAsync('DELETE FROM meta_insights WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM products WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM settings WHERE key = ?', [cooldownKey]);
    await closeDb();
  });
  await executeAsync('INSERT INTO products (id, tenant_id, name, shopify_product_id, shopify_product_url) VALUES (?, ?, ?, ?, ?)',
    [randomUUID(), tenantId, 'Fixture product', product.shopify_product_id, url]);
  let insightReads = 0;
  let evidenceReads = 0;
  t.mock.method(globalThis, 'fetch', input => {
    if (new URL(input).pathname.endsWith('/insights')) {
      insightReads++;
      return Response.json({ data: [{ ad_id: '108', date_start: date, spend: String(insightReads * 10) }] });
    }
    evidenceReads++;
    return Response.json({ error: { code: 80004 } }, {
      status: 400,
      headers: { 'x-business-use-case-usage': JSON.stringify({ '123': [{ estimated_time_to_regain_access: 19 }] }) }
    });
  });
  const options = { tenantId, adAccountId: accountId, accessToken: 'fixture-token', dateFrom: date, dateTo: date };
  assert.equal((await syncLiveMetaInsights(options)).success, true);
  const cooldown = await queryOneAsync('SELECT value FROM settings WHERE key = ?', [cooldownKey]);
  assert.ok(Date.parse(cooldown.value) > Date.now());
  assert.equal((await syncLiveMetaInsights(options)).success, true);
  assert.equal(evidenceReads, 1);
  assert.equal(insightReads, 2);
  const insight = await queryOneAsync('SELECT spend_base FROM meta_insights WHERE tenant_id = ?', [tenantId]);
  assert.equal(Number(insight.spend_base), 20);
});

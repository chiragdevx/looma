import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { closeDb, executeAsync, getDb, queryOneAsync } from '../db/database.js';
import { getLogisticsScope, saveLogisticsScope, withFulfillmentReportReads } from '../services/logisticsScopeService.js';
import { matchesLorrigoScope } from '../services/fulfillmentReadService.js';
import { getConnectorFreshnessContract, syncActiveWindowIfNeeded, verifySyncCounts } from '../services/incrementalSyncService.js';
import { encryptCredentials } from '../utils/credentialCrypto.js';
import { getConnectorSyncRuns, triggerConnectorSync } from '../services/connectionManager.js';

const postgresOnly = { skip: !(process.env.DATABASE_URL || process.env.POSTGRES_URL) };
test.after(closeDb);

test('report scope reads share a snapshot only for the same workspace, provider, and report', postgresOnly, async (t) => {
  await getDb();
  const reads = new Map();
  let activeChannel = 'current';

  t.mock.method(pg.Pool.prototype, 'query', async (sql, params) => {
    if (sql.includes('FROM logistics_scope_pickup_locations')) return { rows: [] };
    assert.match(sql, /FROM logistics_scope_channels/);
    const [tenant, provider] = params;
    const key = `${tenant}/${provider}`;
    reads.set(key, (reads.get(key) || 0) + 1);
    return { rows: [{ provider_channel_id: `${key}/${activeChannel}` }] };
  });

  await withFulfillmentReportReads(async () => {
    const [first, repeated, otherProvider, otherWorkspace] = await Promise.all([
      getLogisticsScope('workspace-a', 'lorrigo'),
      getLogisticsScope('workspace-a', 'lorrigo'),
      getLogisticsScope('workspace-a', 'shiprocket'),
      getLogisticsScope('workspace-b', 'lorrigo')
    ]);
    assert.deepEqual(Object.fromEntries(reads), {
      'workspace-a/lorrigo': 1, 'workspace-a/shiprocket': 1, 'workspace-b/lorrigo': 1
    });
    assert.deepEqual(first.channels, repeated.channels);
    assert.notEqual(first.channels[0].channelId, otherProvider.channels[0].channelId);
    assert.notEqual(first.channels[0].channelId, otherWorkspace.channels[0].channelId);
    repeated.channels.length = 0;
    assert.equal((await getLogisticsScope('workspace-a', 'lorrigo')).channels.length, 1);
  });

  activeChannel = 'updated';
  const next = await withFulfillmentReportReads(() => getLogisticsScope('workspace-a', 'lorrigo'));
  assert.equal(next.channels[0].channelId, 'workspace-a/lorrigo/updated');
  assert.equal(reads.get('workspace-a/lorrigo'), 2);
});

test('an unconfigured client cannot inherit the reference workspace Shiprocket scope', postgresOnly, async (t) => {
  await getDb();
  const legacyKey = 'shiprocket_store_scope';
  const value = JSON.stringify({ channels: ['reference-only'] });

  t.mock.method(pg.Pool.prototype, 'query', async (sql, params) => {
    if (sql.includes('FROM logistics_scope_channels')) return { rows: [] };
    assert.match(sql, /FROM settings/);
    return { rows: params.includes(legacyKey) ? [{ key: legacyKey, value }] : [] };
  });

  assert.deepEqual((await getLogisticsScope('workspace-a', 'shiprocket')).channels, []);
  assert.equal((await getLogisticsScope('buddhaji', 'shiprocket')).channels[0].channelId, 'reference-only');
});

test('an empty Lorrigo pickup restriction matches no parcels and cannot replace the saved scope', async () => {
  const order = { channelCode: 'shop-channel', hub: { id: 'own-pickup' } };
  const restriction = pickups => [{ channelId: 'shop-channel', pickupLocations: pickups }];

  assert.equal(matchesLorrigoScope(order, restriction(null)), true);
  assert.equal(matchesLorrigoScope(order, restriction([])), false);
  assert.equal(matchesLorrigoScope(order, restriction(['other-pickup'])), false);
  assert.equal(matchesLorrigoScope(order, restriction(['own-pickup'])), true);

  for (const invalid of [[], ['  '], [null, {}], 'own-pickup']) {
    await assert.rejects(saveLogisticsScope({
      tenantId: 'workspace-not-to-be-written', provider: 'lorrigo', channels: restriction(invalid)
    }), { statusCode: 400 });
  }
});

test('scope readers keep the previous pickup restriction during a failed save', postgresOnly, async t => {
  const tenantId = randomUUID();
  const provider = 'lorrigo';
  const settingsKey = `logistics_scope_${tenantId}_${provider}`;
  t.after(async () => {
    await executeAsync('DELETE FROM logistics_scope_pickup_locations WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM logistics_scope_channels WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM logistics_connections WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM settings WHERE key = ?', [settingsKey]);
  });

  const channelId = 'shop-channel';
  const current = await saveLogisticsScope({
    tenantId, provider,
    channels: [{ channelId, pickupLocations: [{ pickupLocationId: 'current-pickup', pickupLocationName: 'Warehouse' }] }]
  });
  assert.deepEqual(current.channels[0].pickupLocations, ['current-pickup']);
  assert.equal(matchesLorrigoScope({ channelCode: channelId, pickupId: 'Warehouse' }, current.channels), false);

  const writePaused = Promise.withResolvers();
  const writeMayFinish = Promise.withResolvers();
  const query = pg.Client.prototype.query;
  const spy = t.mock.method(pg.Client.prototype, 'query', function (...args) {
    if (typeof args[0] === 'string' && args[0].includes('INSERT INTO logistics_scope_pickup_locations') && args[1]?.includes('new-pickup')) {
      writePaused.resolve();
      return writeMayFinish.promise.then(() => { throw new Error('Fixture write failure'); });
    }
    return query.apply(this, args);
  });
  const failedSave = assert.rejects(saveLogisticsScope({
    tenantId, provider, channels: [{ channelId, pickupLocations: ['new-pickup'] }]
  }), /Fixture write failure/);

  try {
    await Promise.race([writePaused.promise, failedSave]);
    assert.deepEqual((await getLogisticsScope(tenantId, provider)).channels[0].pickupLocations, ['current-pickup']);
  } finally {
    writeMayFinish.resolve();
    try { await failedSave; } finally { spy.mock.restore(); }
  }

  assert.deepEqual((await getLogisticsScope(tenantId, provider)).channels[0].pickupLocations, ['current-pickup']);
  const stored = await queryOneAsync('SELECT value FROM settings WHERE key = ?', [settingsKey]);
  assert.deepEqual(JSON.parse(stored.value).channels[0].pickupLocations, ['current-pickup']);

  const cleared = await saveLogisticsScope({ tenantId, provider, channels: [] });
  assert.equal(cleared.isConfigured, false);
  const clearedBackup = await queryOneAsync('SELECT value FROM settings WHERE key = ?', [settingsKey]);
  assert.deepEqual(JSON.parse(clearedBackup.value).channels, []);
});

const testDatabase = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const databaseUrl = testDatabase ? new URL(testDatabase) : null;
const localOnly = { skip: databaseUrl?.pathname !== '/looma_dev' || !['localhost', '127.0.0.1'].includes(databaseUrl?.hostname) };

test('workspace refresh reads Lorrigo only for a saved scope and skips unlinked providers', localOnly, async t => {
  const tenantId = randomUUID();
  const otherTenant = randomUUID();
  const stateKey = `sync_state_lorrigo_${tenantId}`;
  const scopeKey = `logistics_scope_${tenantId}_lorrigo`;
  t.after(async () => {
    await executeAsync('DELETE FROM logistics_scope_pickup_locations WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM logistics_scope_channels WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM logistics_connections WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?)', [tenantId, otherTenant]);
    await executeAsync('DELETE FROM connector_sync_runs WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM settings WHERE key IN (?, ?)', [stateKey, scopeKey]);
  });
  const providerFetch = t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(new URL(url).pathname, '/api/v2/orders');
    return Response.json({ orders: [
      { id: 'owned-order', channelCode: 'shop-channel', hub: { id: 'owned-pickup' } },
      { id: 'different-pickup', channelCode: 'shop-channel', hub: { id: 'other-pickup' } },
      { id: 'different-channel', channelCode: 'other-channel', hub: { id: 'owned-pickup' } }
    ], hasMore: false });
  });

  await executeAsync(`INSERT INTO tenant_connections
    (id, tenant_id, provider, category, display_name, status, enabled, credentials_encrypted)
    VALUES (?, ?, 'lorrigo', 'LOGISTICS', 'Lorrigo', 'CONNECTED', TRUE, ?),
           (?, ?, 'lorrigo', 'LOGISTICS', 'Lorrigo', 'DISCONNECTED', FALSE, ?)`,
    [randomUUID(), tenantId, encryptCredentials({ apiKey: 'fixture-key' }),
      randomUUID(), otherTenant, encryptCredentials({ apiKey: 'other-fixture-key' })]);

  const unscoped = await syncActiveWindowIfNeeded(tenantId, { forceSync: true });
  assert.equal(unscoped.lorrigo.scopeRequired, true);
  assert.equal(unscoped.lorrigo.success, false);
  assert.deepEqual([unscoped.shopify, unscoped.shiprocket, unscoped.meta], [null, null, null]);
  assert.equal((await syncActiveWindowIfNeeded(otherTenant, { forceSync: true })).lorrigo, null);
  assert.equal(providerFetch.mock.callCount(), 0);

  await saveLogisticsScope({ tenantId, provider: 'lorrigo', channels: [{ channelId: 'shop-channel', pickupLocations: ['owned-pickup'] }] });
  const scoped = await syncActiveWindowIfNeeded(tenantId, { forceSync: true });
  assert.equal(scoped.lorrigo.success, true);
  assert.equal(scoped.lorrigo.ordersRead, 1);
  assert.equal(providerFetch.mock.callCount(), 1);

  const { providers } = await getConnectorFreshnessContract(tenantId);
  assert.equal(providers.lorrigo.lastSuccessAt, scoped.lorrigo.lastSuccessAt);
  assert.equal(providers.lorrigo.connectionStatus, 'CONNECTED');
  assert.equal(providers.shiprocket.connectionStatus, 'NEEDS_CONFIGURATION');
  assert.equal((await getConnectorFreshnessContract(otherTenant)).providers.lorrigo.connectionStatus, 'DISCONNECTED');

  const manual = await triggerConnectorSync({ tenantId, provider: 'lorrigo' });
  assert.equal(manual.status, 'SUCCESS');
  assert.equal(manual.recordsFetched, 1);
  assert.equal(manual.recordsWritten, 0);
  assert.equal(providerFetch.mock.callCount(), 2);
  const [run] = await getConnectorSyncRuns(tenantId, 'lorrigo');
  assert.equal(run.status, 'SUCCESS');
  assert.equal(run.recordsFetched, 1);

  await assert.rejects(triggerConnectorSync({ tenantId: otherTenant, provider: 'lorrigo' }), /disconnected/i);
  assert.equal(providerFetch.mock.callCount(), 2);
});

test('sync verification fails when the provider total or stored rows differ from what was read', () => {
  assert.equal(verifySyncCounts({ unit: 'orders', providerTotal: 144, read: 144, stored: 144 }).matched, true);
  const short = verifySyncCounts({ unit: 'orders', providerTotal: 144, read: 100, stored: 100 });
  assert.equal(short.matched, false);
  assert.match(short.message, /read 100 of 144 orders/);
  const stale = verifySyncCounts({ unit: 'orders', providerTotal: 10, read: 10, stored: 12, expectedStored: 9 });
  assert.match(stale.message, /Looma stores 12 orders for this range, expected 9/);
});

test('a manual sync re-reads the selected range and verifies the Lorrigo total', localOnly, async t => {
  const tenantId = randomUUID();
  t.after(async () => {
    await executeAsync('DELETE FROM logistics_scope_pickup_locations WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM logistics_scope_channels WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM logistics_connections WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM tenant_connections WHERE tenant_id = ?', [tenantId]);
    await executeAsync('DELETE FROM settings WHERE key IN (?, ?)', [`sync_state_lorrigo_${tenantId}`, `logistics_scope_${tenantId}_lorrigo`]);
  });
  const providerFetch = t.mock.method(globalThis, 'fetch', async url => {
    const page = Number(new URL(url).searchParams.get('page'));
    const ids = page === 1 ? ['a', 'b'] : ['c'];
    return Response.json({
      orders: ids.map(id => ({ id, channelCode: id === 'c' ? 'other-channel' : 'shop-channel' })),
      total: 3, page, totalPages: 2, hasMore: false
    });
  });
  await executeAsync(`INSERT INTO tenant_connections
    (id, tenant_id, provider, category, display_name, status, enabled, credentials_encrypted)
    VALUES (?, ?, 'lorrigo', 'LOGISTICS', 'Lorrigo', 'CONNECTED', TRUE, ?)`,
    [randomUUID(), tenantId, encryptCredentials({ apiKey: 'fixture-key' })]);
  await saveLogisticsScope({ tenantId, provider: 'lorrigo', channels: [{ channelId: 'shop-channel', pickupLocations: null }] });

  const result = await syncActiveWindowIfNeeded(tenantId, { manual: true, preset: 'custom', startDate: '2026-12-01', endDate: '2026-12-20' });
  assert.deepEqual(result.range, { startDate: '2026-12-01', endDate: '2026-12-20' });
  assert.equal(result.lorrigo.success, true);
  assert.equal(result.lorrigo.ordersRead, 2);
  assert.deepEqual([result.lorrigo.verification.providerTotal, result.lorrigo.verification.read, result.lorrigo.verification.inScope], [3, 3, 2]);
  const params = new URL(providerFetch.mock.calls[0].arguments[0]).searchParams;
  assert.deepEqual([params.get('from_date'), params.get('to_date')], ['2026-12-01', '2026-12-20']);
  assert.equal(providerFetch.mock.callCount(), 2);
});

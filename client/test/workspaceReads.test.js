import assert from 'node:assert/strict';
import { test } from 'node:test';
import { api, fetchJson } from '../src/utils/api.js';
import { summarizeQuickSync } from '../src/utils/syncContextResolver.js';

function reply(data, status = 200) {
  return Response.json({ success: status < 400, data }, { status });
}

test('workspace switch separates both pending and cached reads for the same report', async t => {
  api.clearCache();
  const previous = Promise.withResolvers();
  const current = Promise.withResolvers();
  const endpoint = '/report';
  let reportCalls = 0;
  let activeWorkspace = 'First workspace';
  t.mock.method(globalThis, 'fetch', url => {
    if (url === '/api/auth/switch-workspace') {
      activeWorkspace = 'Second workspace';
      return Promise.resolve(reply({ user: { activeTenantId: 'second' } }));
    }
    if (url === '/api/workspace-label') return Promise.resolve(reply(activeWorkspace));
    assert.equal(url, `/api${endpoint}`);
    reportCalls += 1;
    return reportCalls === 1 ? previous.promise : current.promise;
  });

  assert.equal(await fetchJson('/workspace-label'), 'First workspace');
  const firstReport = fetchJson(endpoint);
  const discardedReport = assert.rejects(firstReport, { name: 'AbortError' });
  await api.switchWorkspace({ tenantId: 'second' });
  const secondReport = fetchJson(endpoint);
  assert.equal(reportCalls, 2);

  previous.resolve(reply('First workspace report'));
  await discardedReport;
  const duplicateReport = fetchJson(endpoint);
  assert.equal(reportCalls, 2);
  current.resolve(reply('Second workspace report'));
  assert.equal(await duplicateReport, 'Second workspace report');
  assert.equal(await secondReport, 'Second workspace report');
  assert.equal(await fetchJson(endpoint), 'Second workspace report');
  assert.equal(await fetchJson('/workspace-label'), 'Second workspace');
  assert.equal(reportCalls, 2);
});

test('a failed workspace switch keeps the existing report and workspace session', async t => {
  api.clearCache();
  t.mock.method(globalThis, 'fetch', url => Promise.resolve(url === '/api/auth/switch-workspace'
    ? reply({}, 403)
    : reply('Current workspace report')));

  assert.equal(await fetchJson('/report'), 'Current workspace report');
  await assert.rejects(api.switchWorkspace({ tenantId: 'unavailable' }), { status: 403 });
  assert.equal(await fetchJson('/report'), 'Current workspace report');
  assert.equal(globalThis.fetch.mock.callCount(), 2);
});

test('a successful sync prevents older reads from feeding the next report and returns real per-channel outcomes', async t => {
  api.clearCache();
  const preSync = Promise.withResolvers();
  const result = {
    refreshed: true,
    shopify: { success: false },
    shiprocket: { success: false },
    meta: { success: true, insightsUpserted: 4 }
  };
  let reportCalls = 0;
  t.mock.method(globalThis, 'fetch', url => {
    if (url === '/api/sync/quick') return Promise.resolve(reply(result));
    reportCalls += 1;
    return reportCalls === 1 ? preSync.promise : Promise.resolve(reply('Updated'));
  });

  const oldReport = fetchJson('/report');
  const sync = await api.syncQuick();
  assert.deepEqual(sync, result);
  assert.deepEqual(summarizeQuickSync(sync), {
    state: 'PARTIAL_SUCCESS', successful: ['Meta Ads'], failed: ['Shopify', 'Shiprocket']
  });
  assert.equal(await fetchJson('/report'), 'Updated');
  preSync.resolve(reply('Outdated'));
  assert.equal(await oldReport, 'Outdated');
  assert.equal(await fetchJson('/report'), 'Updated');
  assert.equal(reportCalls, 2);
});

test('sync summary distinguishes complete refresh, total failure, and a closed historical window', () => {
  const ran = providers => summarizeQuickSync({ refreshed: true, ...providers });
  assert.equal(ran({ shopify: { success: true }, meta: { success: true } }).state, 'SUCCESS');
  assert.equal(ran({ shopify: { success: false }, meta: { success: false } }).state, 'ERROR');
  assert.equal(summarizeQuickSync({ refreshed: false }).state, 'IDLE');
  assert.equal(ran({ shopify: null, meta: null, shiprocket: null, lorrigo: null }).state, 'IDLE');
  assert.deepEqual(ran({ meta: { success: true }, shiprocket: null, lorrigo: { success: false, scopeRequired: true } }), {
    state: 'PARTIAL_SUCCESS', successful: ['Meta Ads'], failed: ['Lorrigo']
  });
  assert.deepEqual(ran({ lorrigo: { success: true, ordersRead: 0 }, shiprocket: null }), {
    state: 'SUCCESS', successful: ['Lorrigo'], failed: []
  });
});

test('startup can wait for a report already loading before it starts a sync', async t => {
  api.clearCache();
  const report = Promise.withResolvers();
  const startOrder = [];
  t.mock.method(globalThis, 'fetch', url => {
    startOrder.push(url);
    return url === '/api/report' ? report.promise : Promise.resolve(reply({ refreshed: true }));
  });

  const openReport = fetchJson('/report');
  const queuedSync = api.waitForCurrentReads().then(() => api.syncQuick());
  await Promise.resolve();
  assert.deepEqual(startOrder, ['/api/report']);

  report.resolve(reply('Saved report'));
  assert.equal(await openReport, 'Saved report');
  await queuedSync;
  assert.deepEqual(startOrder, ['/api/report', '/api/sync/quick']);
});

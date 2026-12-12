import assert from 'node:assert/strict';
import test from 'node:test';
import { testLorrigoConnection } from '../services/lorrigoService.js';

test('requires an API key before making a request', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch');
  assert.equal((await testLorrigoConnection('  ')).connected, false);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('checks the documented pickup address endpoint without returning account data', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ hubs: [{ name: 'Example pickup' }], total: 1 })
  );

  assert.deepEqual(await testLorrigoConnection(' fixture-key '), { connected: true });
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, 'https://app.lorrigo.com/api/v2/pickup-address?page=1&limit=15');
  assert.equal(options.headers.Authorization, 'Bearer fixture-key');
  assert.equal(options.redirect, 'error');
  assert.ok(options.signal instanceof AbortSignal);
});

test('an account with no pickup addresses still verifies', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ hubs: [], total: 0 }));
  assert.deepEqual(await testLorrigoConnection('fixture-key'), { connected: true });
});

test('rejects denied keys, throttling, and upstream errors without exposing their bodies', async (t) => {
  for (const status of [401, 403, 429, 500]) {
    await t.test(`HTTP ${status}`, async (t) => {
      t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'private body' }, { status }));
      const result = await testLorrigoConnection('fixture-key');
      assert.equal(result.connected, false);
      assert.doesNotMatch(result.error, /private body|fixture-key/);
    });
  }
});

test('rejects HTML or unexpected JSON success responses', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('<html>sign in</html>'));
  assert.equal((await testLorrigoConnection('fixture-key')).connected, false);
  fetchMock.mock.mockImplementation(async () => Response.json({ data: [] }));
  assert.equal((await testLorrigoConnection('fixture-key')).connected, false);
});

test('does not expose a failed request or credentials in the error', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture-key'); });
  const result = await testLorrigoConnection('fixture-key');
  assert.equal(result.connected, false);
  assert.doesNotMatch(result.error, /fixture-key/);
});

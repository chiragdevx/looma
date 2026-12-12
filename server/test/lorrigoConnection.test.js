import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchWithRetry, mintLorrigoApiKey, testLorrigoConnection } from '../services/lorrigoService.js';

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

test('flags a rejected key so recovery can tell it apart from an outage', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 401 }));
  assert.equal((await testLorrigoConnection('fixture-key')).authRejected, true);
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 503 }));
  assert.equal((await testLorrigoConnection('fixture-key')).authRejected, undefined);
});

test('retries 5xx responses but returns auth errors immediately', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: ++calls < 3 ? 503 : 200 }));
  assert.equal((await fetchWithRetry('https://example.test', {}, [0, 0])).status, 200);
  assert.equal(calls, 3);

  calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls += 1; return new Response('{}', { status: 401 }); });
  assert.equal((await fetchWithRetry('https://example.test', {}, [0, 0])).status, 401);
  assert.equal(calls, 1);
});

test('logs in and regenerates the stored key, falling back to creating one', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(`${options.method} ${String(url).replace('https://app.lorrigo.com/api/v2', '')}`);
    if (String(url).endsWith('/auth/login')) return Response.json({ data: { accessToken: 'session-token' } });
    if (String(url).includes('/regenerate')) return new Response('{}', { status: 404 });
    return Response.json({ apiKey: { id: 'key-2', key: 'lor_sk_newkey' } });
  });

  const result = await mintLorrigoApiKey({ email: 'a@b.test', password: 'secret1', keyId: 'key-1' });
  assert.deepEqual(result, { ok: true, apiKey: 'lor_sk_newkey', keyId: 'key-2' });
  assert.deepEqual(calls, ['POST /auth/login', 'POST /users/api-keys/key-1/regenerate', 'POST /users/api-keys']);
});

test('reports bad logins and logins without a usable session token', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'Invalid email or password' }, { status: 401 }));
  assert.equal((await mintLorrigoApiKey({ email: 'a@b.test', password: 'secret1' })).code, 'INVALID_LOGIN');

  t.mock.method(globalThis, 'fetch', async () => Response.json({ requiresOtp: true }));
  assert.equal((await mintLorrigoApiKey({ email: 'a@b.test', password: 'secret1' })).code, 'UNSUPPORTED_LOGIN');
});

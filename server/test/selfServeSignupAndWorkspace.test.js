import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { initApp } from '../index.js';
import { executeAsync } from '../db/database.js';

async function requestJson(server, method, path, body = null, cookie = '') {
  const addr = server.address();
  const payload = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: addr.port,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
        }
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          const setCookie = res.headers['set-cookie'];
          let nextCookie = cookie;
          if (Array.isArray(setCookie) && setCookie.length > 0) {
            const loomaCookie = setCookie.find(c => c.startsWith('looma_session='));
            if (loomaCookie) nextCookie = loomaCookie.split(';')[0];
          }
          resolve({
            status: res.statusCode,
            json: data ? JSON.parse(data) : {},
            cookie: nextCookie
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function run() {
  const app = await initApp();
  const server = app.listen(0);
  const tag = crypto.randomBytes(4).toString('hex');
  const testEmail = `test_signup_${tag}@example.com`;
  const testPassword = 'StrongPassword123!';
  let createdUserId = null;
  const createdWorkspaceIds = [];

  try {
    // 1. Register new user without workspace (triggers first-time onboarding)
    const reg = await requestJson(server, 'POST', '/api/auth/register', {
      name: 'Test Founder',
      email: testEmail,
      password: testPassword
    });
    assert.equal(reg.status, 201, `Expected 201 on register, got ${reg.status}: ${JSON.stringify(reg.json)}`);
    assert.equal(reg.json.success, true);
    assert.equal(reg.json.data.user.email, testEmail);
    assert.equal(reg.json.data.user.activeTenantId, null);
    assert.deepEqual(reg.json.data.user.tenants, []);
    createdUserId = reg.json.data.user.id;
    let cookie = reg.cookie;
    assert.ok(cookie.includes('looma_session='), 'Expected looma_session cookie on register');

    // 2. Duplicate registration should return 409
    const dup = await requestJson(server, 'POST', '/api/auth/register', {
      name: 'Test Founder',
      email: testEmail,
      password: testPassword
    });
    assert.equal(dup.status, 409);

    // 3. /api/auth/me works with 0 workspaces (returns 200)
    const me0 = await requestJson(server, 'GET', '/api/auth/me', null, cookie);
    assert.equal(me0.status, 200);
    assert.equal(me0.json.data.user.activeTenantId, null);

    // 4. Business routes remain fail-closed (403) until workspace is created
    const prods0 = await requestJson(server, 'GET', '/api/products', null, cookie);
    assert.equal(prods0.status, 403);

    // 5. Create first workspace
    const ws1 = await requestJson(server, 'POST', '/api/auth/workspaces', {
      name: `Aura Brand ${tag}`
    }, cookie);
    assert.equal(ws1.status, 201);
    assert.equal(ws1.json.data.workspace.role, 'admin');
    const ws1Id = ws1.json.data.workspace.id;
    createdWorkspaceIds.push(ws1Id);
    cookie = ws1.cookie;
    assert.equal(ws1.json.data.user.activeTenantId, ws1Id);

    // 6. Business route now succeeds (200) for new isolated workspace with 0 products
    const prods1 = await requestJson(server, 'GET', '/api/products', null, cookie);
    assert.equal(prods1.status, 200);
    assert.deepEqual(prods1.json.data || [], []);

    // 7. Create second workspace & switch back to first
    const ws2 = await requestJson(server, 'POST', '/api/auth/workspaces', {
      name: `Second Store ${tag}`
    }, cookie);
    assert.equal(ws2.status, 201);
    const ws2Id = ws2.json.data.workspace.id;
    createdWorkspaceIds.push(ws2Id);
    cookie = ws2.cookie;
    assert.equal(ws2.json.data.user.activeTenantId, ws2Id);
    assert.equal(ws2.json.data.workspaces.length, 2);

    const sw1 = await requestJson(server, 'POST', '/api/auth/switch-workspace', { tenantId: ws1Id }, cookie);
    assert.equal(sw1.status, 200);
    assert.equal(sw1.json.data.user.activeTenantId, ws1Id);

    // 8. Switching to unauthorized workspace (e.g. 'buddhaji') must fail closed with 403
    const swForbidden = await requestJson(server, 'POST', '/api/auth/switch-workspace', { tenantId: 'buddhaji' }, cookie);
    assert.equal(swForbidden.status, 403);

    // 9. Email + password login: wrong password -> 401, right password -> 200
    const badLogin = await requestJson(server, 'POST', '/api/auth/login', { email: testEmail, password: 'WrongPassword!' });
    assert.equal(badLogin.status, 401);

    const goodLogin = await requestJson(server, 'POST', '/api/auth/login', { email: testEmail, password: testPassword });
    assert.equal(goodLogin.status, 200);
    assert.equal(goodLogin.json.data.user.email, testEmail);
    assert.equal(goodLogin.json.data.workspaces.length, 2);

    console.log('ALL SELF-SERVE SIGNUP & WORKSPACE TESTS PASSED!');
  } finally {
    // Cleanup test records from looma_dev
    if (createdUserId) {
      await executeAsync('DELETE FROM tenant_memberships WHERE user_id = ?', [createdUserId]).catch(() => {});
      await executeAsync('DELETE FROM users WHERE id = ?', [createdUserId]).catch(() => {});
    }
    for (const wsId of createdWorkspaceIds) {
      await executeAsync('DELETE FROM workspaces WHERE id = ?', [wsId]).catch(() => {});
    }
    server.close();
  }
}

run().then(() => process.exit(0)).catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

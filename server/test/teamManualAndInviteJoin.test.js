import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getDb, executeAsync, queryOneAsync } from '../db/database.js';
import app from '../index.js';
import { createTeamInvitation } from '../services/teamService.js';
import { grantUserTenantMembership } from '../services/tenantMembershipService.js';
import { hashPassword } from '../utils/passwords.js';

test('Manual team members, forced password change and invitation password join', async (t) => {
  await getDb();
  const stamp = Date.now();
  const tenant = `test_team_join_${stamp}`;
  const otherTenant = `test_team_join_other_${stamp}`;
  const adminEmail = `admin_join_${stamp}@example.com`;
  const managerEmail = `manager_join_${stamp}@example.com`;
  const existingEmail = `existing_join_${stamp}@example.com`;
  const manualEmail = `manual_join_${stamp}@example.com`;
  const invitedEmail = `invited_join_${stamp}@example.com`;
  const emails = [adminEmail, managerEmail, existingEmail, manualEmail, invitedEmail];

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (path, { cookie, body, method = body ? 'POST' : 'GET' } = {}) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const json = await res.json().catch(() => ({}));
    const setCookie = res.headers.getSetCookie?.().map(value => value.split(';')[0]).join('; ');
    return { status: res.status, json, cookie: setCookie || cookie };
  };
  const login = (email, password) => call('/auth/login', { body: { email, password } });

  t.after(async () => {
    server.close();
    await executeAsync('DELETE FROM team_invitations WHERE tenant_id IN (?, ?)', [tenant, otherTenant]);
    await executeAsync('DELETE FROM tenant_memberships WHERE tenant_id IN (?, ?)', [tenant, otherTenant]);
    for (const email of emails) await executeAsync('DELETE FROM users WHERE LOWER(email) = ?', [email]);
  });

  const now = new Date().toISOString();
  const seedUser = async (email, role, tenantId, password) => {
    const id = `usr_${email.split('@')[0]}`;
    await executeAsync(
      `INSERT INTO users (id, email, name, picture, google_id, password_hash, auth_provider, role, created_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, email, email.split('@')[0], '', null, hashPassword(password), 'email', role, now, now]
    );
    await grantUserTenantMembership(id, tenantId, role);
    return id;
  };
  await seedUser(adminEmail, 'admin', tenant, 'admin-password-1');
  await seedUser(managerEmail, 'manager', tenant, 'manager-password-1');
  await seedUser(existingEmail, 'admin', otherTenant, 'existing-password-1');

  const admin = await login(adminEmail, 'admin-password-1');
  assert.equal(admin.status, 200);

  await t.test('only admins can add users manually', async () => {
    const manager = await login(managerEmail, 'manager-password-1');
    const res = await call('/team/members', { cookie: manager.cookie, body: { name: 'Blocked', email: `blocked_${stamp}@example.com`, password: 'temp-pass-123', role: 'manager' } });
    assert.equal(res.status, 403);
  });

  await t.test('a manually added user must replace the temporary password', async () => {
    const added = await call('/team/members', { cookie: admin.cookie, body: { name: 'Manual User', email: manualEmail, password: 'temp-pass-123', role: 'manager' } });
    assert.equal(added.status, 201);
    assert.equal(added.json.data.created, true);
    const membership = await queryOneAsync(
      'SELECT tm.role FROM tenant_memberships tm JOIN users u ON u.id = tm.user_id WHERE tm.tenant_id = ? AND LOWER(u.email) = ?',
      [tenant, manualEmail]
    );
    assert.equal(membership.role, 'manager');

    const first = await login(manualEmail, 'temp-pass-123');
    assert.equal(first.status, 200);
    assert.equal(first.json.data.user.mustChangePassword, true);

    const wrong = await call('/auth/change-password', { cookie: first.cookie, body: { currentPassword: 'not-it-123', newPassword: 'my-own-pass-456' } });
    assert.equal(wrong.status, 401);
    const changed = await call('/auth/change-password', { cookie: first.cookie, body: { currentPassword: 'temp-pass-123', newPassword: 'my-own-pass-456' } });
    assert.equal(changed.status, 200);

    const me = await call('/auth/me', { cookie: first.cookie });
    assert.equal(me.json.data.user.mustChangePassword, false);
    assert.equal((await login(manualEmail, 'temp-pass-123')).status, 401);
    assert.equal((await login(manualEmail, 'my-own-pass-456')).status, 200);
  });

  await t.test('adding an existing account keeps its password', async () => {
    const added = await call('/team/members', { cookie: admin.cookie, body: { name: 'Ignored', email: existingEmail, password: 'ignored-pass-1', role: 'basic_access' } });
    assert.equal(added.status, 200);
    assert.equal(added.json.data.created, false);
    const again = await call('/team/members', { cookie: admin.cookie, body: { name: 'Ignored', email: existingEmail, password: 'ignored-pass-1', role: 'basic_access' } });
    assert.equal(again.status, 400);
    const existing = await login(existingEmail, 'existing-password-1');
    assert.equal(existing.status, 200);
    assert.equal(existing.json.data.user.mustChangePassword, false);
    assert.ok(existing.json.data.user.tenants.includes(tenant));
  });

  await t.test('an invitee sets a password from the invitation link and joins', async () => {
    const invite = await createTeamInvitation({ tenantId: tenant, email: invitedEmail, role: 'basic_access', invitedBy: adminEmail });
    const short = await call('/auth/invite-join', { body: { token: invite.token, mode: 'register', name: 'Invited User', password: 'short' } });
    assert.equal(short.status, 400);

    const joined = await call('/auth/invite-join', { body: { token: invite.token, mode: 'register', name: 'Invited User', password: 'invited-pass-1' } });
    assert.equal(joined.status, 201);
    assert.equal(joined.json.data.user.activeTenantId, tenant);
    const status = await queryOneAsync('SELECT status FROM team_invitations WHERE id = ?', [invite.id]);
    assert.equal(status.status, 'ACCEPTED');

    const reused = await call('/auth/invite-join', { body: { token: invite.token, mode: 'register', name: 'Someone', password: 'another-pass-1' } });
    assert.equal(reused.status, 400);
    assert.equal((await login(invitedEmail, 'invited-pass-1')).status, 200);
  });

  await t.test('an invitee with an existing account signs in to join', async () => {
    const invite = await createTeamInvitation({ tenantId: otherTenant, email: managerEmail, role: 'manager', invitedBy: existingEmail });
    const register = await call('/auth/invite-join', { body: { token: invite.token, mode: 'register', name: 'Dup', password: 'whatever-pass-1' } });
    assert.equal(register.status, 409);
    const wrong = await call('/auth/invite-join', { body: { token: invite.token, mode: 'login', password: 'wrong-pass-1' } });
    assert.equal(wrong.status, 401);
    const joined = await call('/auth/invite-join', { body: { token: invite.token, mode: 'login', password: 'manager-password-1' } });
    assert.equal(joined.status, 200);
    assert.equal(joined.json.data.user.activeTenantId, otherTenant);
  });
});

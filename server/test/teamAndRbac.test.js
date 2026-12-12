import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { queryAllAsync, queryOneAsync, executeAsync, getDb, closeDb } from '../db/database.js';
import {
  getTeamMembers,
  createTeamInvitation,
  getTeamInvitations,
  revokeTeamInvitation,
  updateMemberRole,
  removeTeamMember,
  verifyInviteToken,
  acceptTeamInvitation,
  autoAcceptPendingInvitationsForUser,
  VALID_ROLES
} from '../services/teamService.js';
import { grantUserTenantMembership } from '../services/tenantMembershipService.js';

test('LOOMA Team Management & Role-Based Access Control (RBAC) Test Suite', async (t) => {
  await getDb();

  const testTenant = `test_tenant_rbac_${Date.now()}`;
  const testTenantB = `test_tenant_rbac_b_${Date.now()}`;

  const adminUserId = `usr_test_admin_${Date.now()}`;
  const adminEmail = `admin_${Date.now()}@example.com`;

  const managerUserId = `usr_test_mgr_${Date.now()}`;
  const managerEmail = `mgr_${Date.now()}@example.com`;

  const invitedEmail = `invited_${Date.now()}@example.com`;

  t.after(async () => {
    try {
      await executeAsync('DELETE FROM team_invitations WHERE tenant_id IN (?, ?)', [testTenant, testTenantB]);
      await executeAsync('DELETE FROM tenant_memberships WHERE tenant_id IN (?, ?)', [testTenant, testTenantB]);
      await executeAsync('DELETE FROM users WHERE id IN (?, ?)', [adminUserId, managerUserId]);
    } catch (e) {
      console.warn('Cleanup error:', e.message);
    }
    await closeDb();
  });

  await t.test('STEP 1: Seed Initial Admin and Tenant Workspace', async () => {
    const now = new Date().toISOString();
    await executeAsync(
      `INSERT INTO users (id, email, name, picture, google_id, role, created_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [adminUserId, adminEmail, 'Primary Admin', null, `google_${adminUserId}`, 'admin', now, now]
    );

    await grantUserTenantMembership(adminUserId, testTenant, 'owner');

    const members = await getTeamMembers(testTenant);
    assert.equal(members.length, 1);
    assert.equal(members[0].id, adminUserId);
    assert.equal(members[0].role, 'admin');
    assert.equal(members[0].isOwner, true);
  });

  let inviteToken = '';
  let invitationId = '';

  await t.test('STEP 2: Create Team Invitation for Manager Role', async () => {
    const invite = await createTeamInvitation({
      tenantId: testTenant,
      email: invitedEmail,
      role: 'manager',
      invitedBy: adminEmail,
      origin: 'http://localhost:3000'
    });

    assert.ok(invite.id);
    assert.equal(invite.tenantId, testTenant);
    assert.equal(invite.email, invitedEmail);
    assert.equal(invite.role, 'manager');
    assert.equal(invite.status, 'PENDING');
    assert.ok(invite.token);
    assert.ok(invite.inviteLink.includes(`/invite?token=${invite.token}`));

    inviteToken = invite.token;
    invitationId = invite.id;

    // Check expiration is ~7 days ahead
    const expires = new Date(invite.expiresAt).getTime();
    const created = new Date(invite.createdAt).getTime();
    const diffDays = Math.round((expires - created) / (1000 * 60 * 60 * 24));
    assert.equal(diffDays, 7, 'Invitation must be valid for 7 days');
  });

  await t.test('STEP 3: List Pending Invitations (Tenant Scoped)', async () => {
    const invites = await getTeamInvitations(testTenant);
    assert.equal(invites.length, 1);
    assert.equal(invites[0].email, invitedEmail);
    assert.equal(invites[0].role, 'manager');

    // Verify isolation - tenantB should have zero invitations
    const invitesB = await getTeamInvitations(testTenantB);
    assert.equal(invitesB.length, 0, 'Invitations must be isolated by tenant_id');
  });

  await t.test('STEP 4: Public Token Verification', async () => {
    const verification = await verifyInviteToken(inviteToken);
    assert.equal(verification.valid, true);
    assert.equal(verification.invitation.tenantId, testTenant);
    assert.equal(verification.invitation.email, invitedEmail);
    assert.equal(verification.invitation.role, 'manager');

    // Invalid token check
    const invalidCheck = await verifyInviteToken('invalid_garbage_token_123');
    assert.equal(invalidCheck.valid, false);
  });

  await t.test('STEP 5: Prevent Duplicate Pending Invitations for Same Email (Upsert Renewal)', async () => {
    // Calling createTeamInvitation again for the same email updates the role and refreshes token
    const renewed = await createTeamInvitation({
      tenantId: testTenant,
      email: invitedEmail,
      role: 'admin',
      invitedBy: adminEmail
    });

    assert.equal(renewed.id, invitationId, 'Must update existing invitation rather than create duplicate');
    assert.equal(renewed.role, 'admin', 'Updated role to admin');

    const invites = await getTeamInvitations(testTenant);
    assert.equal(invites.length, 1, 'Still only 1 pending invitation');

    // Switch back to manager for subsequent acceptance test
    await createTeamInvitation({
      tenantId: testTenant,
      email: invitedEmail,
      role: 'manager',
      invitedBy: adminEmail
    });
    const latest = (await getTeamInvitations(testTenant))[0];
    inviteToken = latest.token;
  });

  await t.test('STEP 6: Auto-Accept Pending Invitations on User Login', async () => {
    const now = new Date().toISOString();
    await executeAsync(
      `INSERT INTO users (id, email, name, picture, google_id, role, created_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [managerUserId, invitedEmail, 'Invited Manager User', null, `google_${managerUserId}`, 'basic_access', now, now]
    );

    // Run autoAcceptPendingInvitationsForUser
    const acceptedTenants = await autoAcceptPendingInvitationsForUser(managerUserId, invitedEmail);
    assert.ok(acceptedTenants.includes(testTenant));

    // Verify user is now an active member with role 'manager'
    const members = await getTeamMembers(testTenant);
    assert.equal(members.length, 2);

    const mgr = members.find(m => m.id === managerUserId);
    assert.ok(mgr, 'Invited user must now be a tenant member');
    assert.equal(mgr.role, 'manager', 'Invited user must have assigned manager role');

    // Verify invitation status is now ACCEPTED
    const pendingInvites = await getTeamInvitations(testTenant);
    assert.equal(pendingInvites.length, 0, 'Accepted invitation should no longer appear in pending list');
  });

  await t.test('STEP 7: Update Member Role (Manager -> Basic Access -> Manager)', async () => {
    const updated = await updateMemberRole({
      tenantId: testTenant,
      userId: managerUserId,
      newRole: 'basic_access',
      updatedBy: adminUserId
    });
    assert.equal(updated.role, 'basic_access');

    let members = await getTeamMembers(testTenant);
    let member = members.find(m => m.id === managerUserId);
    assert.equal(member.role, 'basic_access');

    // Change back to manager
    await updateMemberRole({
      tenantId: testTenant,
      userId: managerUserId,
      newRole: 'manager',
      updatedBy: adminUserId
    });
    members = await getTeamMembers(testTenant);
    member = members.find(m => m.id === managerUserId);
    assert.equal(member.role, 'manager');
  });

  await t.test('STEP 8: Last Admin Protection Guard', async () => {
    // Attempting to demote the only admin must throw an error
    await assert.rejects(
      async () => {
        await updateMemberRole({
          tenantId: testTenant,
          userId: adminUserId,
          newRole: 'manager',
          updatedBy: adminUserId
        });
      },
      /The workspace must retain at least one active Admin/
    );

    // Attempting to remove the only admin must throw an error
    await assert.rejects(
      async () => {
        await removeTeamMember({
          tenantId: testTenant,
          userId: adminUserId,
          removedBy: 'system_other'
        });
      },
      /The workspace must retain at least one active Admin/
    );
  });

  await t.test('STEP 9: Self-Removal Guard', async () => {
    await assert.rejects(
      async () => {
        await removeTeamMember({
          tenantId: testTenant,
          userId: managerUserId,
          removedBy: managerUserId
        });
      },
      /You cannot remove yourself from the workspace/
    );
  });

  await t.test('STEP 10: Revoke Invitation Flow', async () => {
    const revokeEmail = `to_revoke_${Date.now()}@example.com`;
    const newInvite = await createTeamInvitation({
      tenantId: testTenant,
      email: revokeEmail,
      role: 'basic_access',
      invitedBy: adminEmail
    });

    const revoked = await revokeTeamInvitation({
      tenantId: testTenant,
      invitationId: newInvite.id,
      revokedBy: adminEmail
    });
    assert.equal(revoked.status, 'REVOKED');

    // Verifying token after revocation should fail
    const checkRevoked = await verifyInviteToken(newInvite.token);
    assert.equal(checkRevoked.valid, false);
    assert.ok(checkRevoked.reason.includes('revoked'));
  });

  await t.test('STEP 11: Remove Team Member', async () => {
    const removal = await removeTeamMember({
      tenantId: testTenant,
      userId: managerUserId,
      removedBy: adminUserId
    });
    assert.equal(removal.success, true);

    const members = await getTeamMembers(testTenant);
    assert.equal(members.length, 1);
    assert.equal(members[0].id, adminUserId);
  });
});

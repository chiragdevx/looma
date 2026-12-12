import crypto from 'crypto';
import { queryAllAsync, queryOneAsync, executeAsync } from '../db/database.js';
import { grantUserTenantMembership } from './tenantMembershipService.js';
import { hashPassword, MIN_PASSWORD_LENGTH } from '../utils/passwords.js';

export const VALID_ROLES = ['admin', 'manager', 'basic_access'];

/**
 * Normalizes email address for safe comparisons
 */
export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

/**
 * Validates role string
 */
export function isValidRole(role) {
  return VALID_ROLES.includes(String(role || '').trim().toLowerCase());
}

/**
 * Returns all active members of a tenant with their tenant-scoped roles and user profiles.
 * 
 * @param {string} tenantId 
 * @returns {Promise<Array>}
 */
export async function getTeamMembers(tenantId) {
  if (!tenantId) return [];
  const cleanTenantId = String(tenantId).trim();
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  const query = isPostgres
    ? `SELECT tm.id as membership_id, tm.user_id, tm.tenant_id, tm.role, tm.created_at as joined_at,
              u.email, u.name, u.picture, u.last_login_at
       FROM tenant_memberships tm
       LEFT JOIN users u ON tm.user_id = u.id
       WHERE tm.tenant_id = $1
       ORDER BY tm.created_at ASC`
    : `SELECT tm.id as membership_id, tm.user_id, tm.tenant_id, tm.role, tm.created_at as joined_at,
              u.email, u.name, u.picture, u.last_login_at
       FROM tenant_memberships tm
       LEFT JOIN users u ON tm.user_id = u.id
       WHERE tm.tenant_id = ?
       ORDER BY tm.created_at ASC`;

  const rows = await queryAllAsync(query, [cleanTenantId]).catch(err => {
    console.error('Error querying team members:', err.message);
    return [];
  });

  return rows.map(r => {
    const rawRole = String(r.role || 'basic_access').toLowerCase();
    const normalizedRole = rawRole === 'owner' ? 'admin' : (VALID_ROLES.includes(rawRole) ? rawRole : 'basic_access');
    return {
      id: r.user_id,
      membershipId: r.membership_id,
      tenantId: r.tenant_id,
      email: r.email || '',
      name: r.name || (r.email ? r.email.split('@')[0] : 'Team Member'),
      picture: r.picture || null,
      role: normalizedRole,
      rawRole: r.role,
      isOwner: r.role === 'owner',
      joinedAt: r.joined_at,
      lastLoginAt: r.last_login_at
    };
  });
}

/**
 * Creates or updates an invitation for a user to join a tenant with an assigned role.
 * 
 * @param {Object} params
 * @param {string} params.tenantId
 * @param {string} params.email
 * @param {string} params.role ('admin' | 'manager' | 'basic_access')
 * @param {string} params.invitedBy
 * @param {string} [params.origin] (e.g. 'http://localhost:3000')
 * @returns {Promise<Object>}
 */
export async function createTeamInvitation({ tenantId, email, role = 'basic_access', invitedBy, origin = '' }) {
  if (!tenantId) throw new Error('Tenant workspace context is required.');
  const cleanTenantId = String(tenantId).trim();
  const cleanEmail = normalizeEmail(email);

  if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
    throw new Error('A valid email address is required.');
  }

  const cleanRole = String(role || '').trim().toLowerCase();
  if (!isValidRole(cleanRole)) {
    throw new Error(`Invalid role "${role}". Role must be one of: ${VALID_ROLES.join(', ')}.`);
  }

  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  // 1. Check if user is already an active member of this tenant
  const existingMember = await queryOneAsync(
    isPostgres
      ? `SELECT tm.id, tm.role FROM tenant_memberships tm 
         JOIN users u ON tm.user_id = u.id 
         WHERE tm.tenant_id = $1 AND LOWER(u.email) = $2`
      : `SELECT tm.id, tm.role FROM tenant_memberships tm 
         JOIN users u ON tm.user_id = u.id 
         WHERE tm.tenant_id = ? AND LOWER(u.email) = ?`,
    [cleanTenantId, cleanEmail]
  ).catch(() => null);

  if (existingMember) {
    throw new Error(`User with email "${cleanEmail}" is already an active member of this workspace.`);
  }

  // 2. Generate secure token & 7-day expiration
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = now.toISOString();

  // 3. Check for existing pending invitation for same email + tenant
  const existingInvite = await queryOneAsync(
    isPostgres
      ? `SELECT id FROM team_invitations WHERE tenant_id = $1 AND email = $2 AND status = 'PENDING'`
      : `SELECT id FROM team_invitations WHERE tenant_id = ? AND email = ? AND status = 'PENDING'`,
    [cleanTenantId, cleanEmail]
  ).catch(() => null);

  let invitationId;

  if (existingInvite) {
    invitationId = existingInvite.id;
    await executeAsync(
      isPostgres
        ? `UPDATE team_invitations 
           SET role = $1, token = $2, invited_by = $3, expires_at = $4, created_at = $5 
           WHERE id = $6`
        : `UPDATE team_invitations 
           SET role = ?, token = ?, invited_by = ?, expires_at = ?, created_at = ? 
           WHERE id = ?`,
      [cleanRole, token, invitedBy || 'admin', expiresAt, nowIso, invitationId]
    );
  } else {
    invitationId = `inv_${crypto.randomUUID()}`;
    await executeAsync(
      isPostgres
        ? `INSERT INTO team_invitations (id, tenant_id, email, role, invited_by, token, status, expires_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7, $8)`
        : `INSERT INTO team_invitations (id, tenant_id, email, role, invited_by, token, status, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
      [invitationId, cleanTenantId, cleanEmail, cleanRole, invitedBy || 'admin', token, expiresAt, nowIso]
    );
  }

  const baseUrl = origin ? origin.replace(/\/$/, '') : 'http://localhost:3000';
  const inviteLink = `${baseUrl}/invite?token=${token}`;

  return {
    id: invitationId,
    tenantId: cleanTenantId,
    email: cleanEmail,
    role: cleanRole,
    token,
    inviteLink,
    expiresAt,
    createdAt: nowIso,
    status: 'PENDING'
  };
}

/**
 * Returns all active/pending invitations for a tenant.
 */
export async function getTeamInvitations(tenantId) {
  if (!tenantId) return [];
  const cleanTenantId = String(tenantId).trim();
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  const query = isPostgres
    ? `SELECT id, tenant_id, email, role, invited_by, status, expires_at, created_at, accepted_at, token
       FROM team_invitations 
       WHERE tenant_id = $1 AND status = 'PENDING' AND expires_at > NOW()
       ORDER BY created_at DESC`
    : `SELECT id, tenant_id, email, role, invited_by, status, expires_at, created_at, accepted_at, token
       FROM team_invitations 
       WHERE tenant_id = ? AND status = 'PENDING' AND expires_at > datetime('now')
       ORDER BY created_at DESC`;

  const rows = await queryAllAsync(query, [cleanTenantId]).catch(err => {
    console.error('Error fetching team invitations:', err.message);
    return [];
  });

  return rows.map(r => ({
    id: r.id,
    tenantId: r.tenant_id,
    email: r.email,
    role: r.role,
    invitedBy: r.invited_by,
    status: r.status,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    acceptedAt: r.accepted_at,
    token: r.token
  }));
}

/**
 * Revokes a pending invitation.
 */
export async function revokeTeamInvitation({ tenantId, invitationId, revokedBy }) {
  if (!tenantId || !invitationId) throw new Error('Tenant and Invitation ID are required.');
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  const invite = await queryOneAsync(
    isPostgres
      ? `SELECT id, status FROM team_invitations WHERE id = $1 AND tenant_id = $2`
      : `SELECT id, status FROM team_invitations WHERE id = ? AND tenant_id = ?`,
    [invitationId, tenantId]
  );

  if (!invite) {
    throw new Error('Invitation not found.');
  }

  if (invite.status !== 'PENDING') {
    throw new Error(`Invitation is already ${invite.status.toLowerCase()}.`);
  }

  const nowIso = new Date().toISOString();
  await executeAsync(
    isPostgres
      ? `UPDATE team_invitations SET status = 'REVOKED', revoked_at = $1 WHERE id = $2`
      : `UPDATE team_invitations SET status = 'REVOKED', revoked_at = ? WHERE id = ?`,
    [nowIso, invitationId]
  );

  return { success: true, id: invitationId, status: 'REVOKED' };
}

/**
 * Updates an existing member's role in a tenant.
 */
export async function updateMemberRole({ tenantId, userId, newRole, updatedBy }) {
  if (!tenantId || !userId) throw new Error('Tenant and User ID are required.');
  const cleanRole = String(newRole || '').trim().toLowerCase();

  if (!isValidRole(cleanRole)) {
    throw new Error(`Invalid role "${newRole}". Must be one of: ${VALID_ROLES.join(', ')}.`);
  }

  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  // Check current membership
  const member = await queryOneAsync(
    isPostgres
      ? `SELECT id, role FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2`
      : `SELECT id, role FROM tenant_memberships WHERE tenant_id = ? AND user_id = ?`,
    [tenantId, userId]
  );

  if (!member) {
    throw new Error('User is not a member of this workspace.');
  }

  // Guard against demoting the last admin
  const currentRole = String(member.role || '').toLowerCase();
  const isCurrentAdmin = currentRole === 'admin' || currentRole === 'owner';
  const willBeAdmin = cleanRole === 'admin';

  if (isCurrentAdmin && !willBeAdmin) {
    const adminCountRow = await queryOneAsync(
      isPostgres
        ? `SELECT COUNT(*) as count FROM tenant_memberships WHERE tenant_id = $1 AND role IN ('admin', 'owner')`
        : `SELECT COUNT(*) as count FROM tenant_memberships WHERE tenant_id = ? AND role IN ('admin', 'owner')`,
      [tenantId]
    );
    const count = parseInt(adminCountRow?.count || '0', 10);
    if (count <= 1) {
      throw new Error('Cannot demote member: The workspace must retain at least one active Admin.');
    }
  }

  await executeAsync(
    isPostgres
      ? `UPDATE tenant_memberships SET role = $1 WHERE tenant_id = $2 AND user_id = $3`
      : `UPDATE tenant_memberships SET role = ? WHERE tenant_id = ? AND user_id = ?`,
    [cleanRole, tenantId, userId]
  );

  return {
    userId,
    tenantId,
    role: cleanRole
  };
}

/**
 * Removes a member from the workspace.
 */
export async function removeTeamMember({ tenantId, userId, removedBy }) {
  if (!tenantId || !userId) throw new Error('Tenant and User ID are required.');

  if (userId === removedBy) {
    throw new Error('You cannot remove yourself from the workspace.');
  }

  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  const member = await queryOneAsync(
    isPostgres
      ? `SELECT id, role FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2`
      : `SELECT id, role FROM tenant_memberships WHERE tenant_id = ? AND user_id = ?`,
    [tenantId, userId]
  );

  if (!member) {
    throw new Error('User is not a member of this workspace.');
  }

  // Check last admin guard
  const role = String(member.role || '').toLowerCase();
  if (role === 'admin' || role === 'owner') {
    const adminCountRow = await queryOneAsync(
      isPostgres
        ? `SELECT COUNT(*) as count FROM tenant_memberships WHERE tenant_id = $1 AND role IN ('admin', 'owner')`
        : `SELECT COUNT(*) as count FROM tenant_memberships WHERE tenant_id = ? AND role IN ('admin', 'owner')`,
      [tenantId]
    );
    const count = parseInt(adminCountRow?.count || '0', 10);
    if (count <= 1) {
      throw new Error('Cannot remove member: The workspace must retain at least one active Admin.');
    }
  }

  await executeAsync(
    isPostgres
      ? `DELETE FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2`
      : `DELETE FROM tenant_memberships WHERE tenant_id = ? AND user_id = ?`,
    [tenantId, userId]
  );

  return { success: true, userId, tenantId };
}

/**
 * Adds a member directly (admin action). A new account gets the admin-set password and must change it
 * at first sign-in; an existing account is only added to the workspace and keeps its own password.
 */
export async function addTeamMemberManually({ tenantId, name, email, password, role = 'basic_access' }) {
  if (!tenantId) throw new Error('Tenant workspace context is required.');
  const cleanTenantId = String(tenantId).trim();
  const cleanEmail = normalizeEmail(email);
  const cleanName = String(name || '').trim();
  const cleanRole = String(role || '').trim().toLowerCase();

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('A valid email address is required.');
  }
  if (!isValidRole(cleanRole)) {
    throw new Error(`Invalid role "${role}". Role must be one of: ${VALID_ROLES.join(', ')}.`);
  }

  const existingUser = await queryOneAsync('SELECT id, name FROM users WHERE LOWER(email) = ?', [cleanEmail]);
  if (existingUser) {
    const membership = await queryOneAsync(
      'SELECT id FROM tenant_memberships WHERE tenant_id = ? AND user_id = ?',
      [cleanTenantId, existingUser.id]
    );
    if (membership) {
      throw new Error(`User with email "${cleanEmail}" is already an active member of this workspace.`);
    }
    await grantUserTenantMembership(existingUser.id, cleanTenantId, cleanRole);
    return { userId: existingUser.id, email: cleanEmail, role: cleanRole, created: false };
  }

  if (cleanName.length < 2) {
    throw new Error('Please enter the user\'s full name (minimum 2 characters).');
  }
  if (String(password || '').length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
  }

  const userId = `usr_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  await executeAsync(
    `INSERT INTO users (id, email, name, picture, google_id, password_hash, auth_provider, role, must_change_password, created_at, last_login_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?, ?)`,
    [userId, cleanEmail, cleanName, '', null, hashPassword(password), 'email', cleanRole, now, now]
  );
  await grantUserTenantMembership(userId, cleanTenantId, cleanRole);
  return { userId, email: cleanEmail, role: cleanRole, created: true };
}

/**
 * Publicly verifies an invite token without requiring authentication.
 */
export async function verifyInviteToken(token) {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'Invalid or missing invitation token.' };
  }
  const cleanToken = token.trim();
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  const invite = await queryOneAsync(
    isPostgres
      ? `SELECT id, tenant_id, email, role, invited_by, status, expires_at, created_at 
         FROM team_invitations WHERE token = $1`
      : `SELECT id, tenant_id, email, role, invited_by, status, expires_at, created_at 
         FROM team_invitations WHERE token = ?`,
    [cleanToken]
  );

  if (!invite) {
    return { valid: false, reason: 'Invitation not found. Please check your invitation link or ask an admin for a new one.' };
  }

  if (invite.status !== 'PENDING') {
    return { valid: false, reason: `This invitation has already been ${invite.status.toLowerCase()}.` };
  }

  const expiresAt = new Date(invite.expires_at);
  if (expiresAt < new Date()) {
    return { valid: false, reason: 'This invitation has expired (valid for 7 days). Please request a new invite link.' };
  }

  return {
    valid: true,
    invitation: {
      id: invite.id,
      tenantId: invite.tenant_id,
      email: invite.email,
      role: invite.role,
      invitedBy: invite.invited_by,
      expiresAt: invite.expires_at,
      createdAt: invite.created_at
    }
  };
}

/**
 * Accepts an invitation for a specific user and joins them to the workspace.
 */
export async function acceptTeamInvitation({ token, userId, email }) {
  if (!token || !userId) {
    throw new Error('Token and User ID are required to accept an invitation.');
  }

  const verification = await verifyInviteToken(token);
  if (!verification.valid) {
    throw new Error(verification.reason);
  }

  const inv = verification.invitation;
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const nowIso = new Date().toISOString();

  // 1. Mark invitation accepted
  await executeAsync(
    isPostgres
      ? `UPDATE team_invitations SET status = 'ACCEPTED', accepted_at = $1 WHERE id = $2`
      : `UPDATE team_invitations SET status = 'ACCEPTED', accepted_at = ? WHERE id = ?`,
    [nowIso, inv.id]
  );

  // 2. Grant membership to tenant
  await grantUserTenantMembership(userId, inv.tenantId, inv.role);

  return {
    success: true,
    tenantId: inv.tenantId,
    role: inv.role
  };
}

/**
 * Checks for any pending invitations for an email and auto-accepts them.
 * Used during Google OAuth or dev-login.
 */
export async function autoAcceptPendingInvitationsForUser(userId, email) {
  if (!userId || !email) return [];
  const cleanEmail = normalizeEmail(email);
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  const pendingInvites = await queryAllAsync(
    isPostgres
      ? `SELECT id, tenant_id, role, token FROM team_invitations 
         WHERE LOWER(email) = $1 AND status = 'PENDING' AND expires_at > NOW()`
      : `SELECT id, tenant_id, role, token FROM team_invitations 
         WHERE LOWER(email) = ? AND status = 'PENDING' AND expires_at > datetime('now')`,
    [cleanEmail]
  ).catch(() => []);

  const acceptedTenants = [];

  for (const inv of pendingInvites) {
    try {
      await acceptTeamInvitation({ token: inv.token, userId, email: cleanEmail });
      acceptedTenants.push(inv.tenant_id);
    } catch (e) {
      console.warn(`Could not auto-accept invite ${inv.id}:`, e.message);
    }
  }

  return acceptedTenants;
}

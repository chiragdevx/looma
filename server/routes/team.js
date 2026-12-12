import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { queryOneAsync } from '../db/database.js';
import {
  getTeamMembers,
  createTeamInvitation,
  getTeamInvitations,
  revokeTeamInvitation,
  updateMemberRole,
  removeTeamMember,
  verifyInviteToken,
  acceptTeamInvitation,
  addTeamMemberManually
} from '../services/teamService.js';

const router = express.Router();

/**
 * Middleware ensuring the authenticated user has Admin or Owner role within the active tenant
 */
async function requireTenantAdmin(req, res, next) {
  try {
    const tenantId = req.tenantId;
    const userId = req.user?.id;

    if (!tenantId || !userId) {
      return res.status(403).json({ success: false, error: 'Unauthorized workspace access.' });
    }

    const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
    const membership = await queryOneAsync(
      isPostgres
        ? `SELECT role FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2`
        : `SELECT role FROM tenant_memberships WHERE tenant_id = ? AND user_id = ?`,
      [tenantId, userId]
    );

    const userRole = String(membership?.role || req.user?.role || '').toLowerCase();
    const isAdmin = userRole === 'admin' || userRole === 'owner';

    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only workspace Admins can manage team members, roles, and invitations.'
      });
    }

    req.userRole = userRole;
    next();
  } catch (err) {
    console.error('Error verifying tenant admin role:', err);
    res.status(500).json({ success: false, error: 'Server error checking team permissions.' });
  }
}

/**
 * GET /api/team/members
 * Returns all active members in the active tenant workspace
 */
router.get('/members', requireAuth, async (req, res) => {
  try {
    const members = await getTeamMembers(req.tenantId);
    res.json({ success: true, data: members });
  } catch (err) {
    console.error('Error fetching team members:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/team/invitations
 * Invites a user to the workspace with role: admin, manager, or basic_access (Admin only)
 */
router.post('/invitations', requireAuth, requireTenantAdmin, async (req, res) => {
  try {
    const { email, role } = req.body;
    const origin = req.headers.origin || (req.headers.referer ? new URL(req.headers.referer).origin : 'http://localhost:3000');

    const invitation = await createTeamInvitation({
      tenantId: req.tenantId,
      email,
      role,
      invitedBy: req.user.email || req.user.name || 'Admin',
      origin
    });

    res.json({ success: true, data: invitation });
  } catch (err) {
    console.error('Error creating team invitation:', err.message);
    res.status(400).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/team/invitations
 * Returns pending invitations for the workspace (Admin only)
 */
router.get('/invitations', requireAuth, requireTenantAdmin, async (req, res) => {
  try {
    const invitations = await getTeamInvitations(req.tenantId);
    res.json({ success: true, data: invitations });
  } catch (err) {
    console.error('Error listing team invitations:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/team/invitations/:id
 * Revokes a pending invitation (Admin only)
 */
router.delete('/invitations/:id', requireAuth, requireTenantAdmin, async (req, res) => {
  try {
    const result = await revokeTeamInvitation({
      tenantId: req.tenantId,
      invitationId: req.params.id,
      revokedBy: req.user.email
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error revoking team invitation:', err.message);
    res.status(400).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/team/members
 * Adds a member directly with email + password (Admin only)
 */
router.post('/members', requireAuth, requireTenantAdmin, async (req, res) => {
  try {
    const { name, email, password, role } = req.body || {};
    const result = await addTeamMemberManually({ tenantId: req.tenantId, name, email, password, role });
    res.status(result.created ? 201 : 200).json({ success: true, data: result });
  } catch (err) {
    console.error('Error adding team member:', err.message);
    res.status(400).json({ success: false, error: err.message });
  }
});

/**
 * PATCH /api/team/members/:userId/role
 * Updates an existing member's role (Admin only)
 */
router.patch('/members/:userId/role', requireAuth, requireTenantAdmin, async (req, res) => {
  try {
    const { role } = req.body;
    const updated = await updateMemberRole({
      tenantId: req.tenantId,
      userId: req.params.userId,
      newRole: role,
      updatedBy: req.user.id
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Error updating member role:', err.message);
    res.status(400).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/team/members/:userId
 * Removes a member from the workspace (Admin only)
 */
router.delete('/members/:userId', requireAuth, requireTenantAdmin, async (req, res) => {
  try {
    const removed = await removeTeamMember({
      tenantId: req.tenantId,
      userId: req.params.userId,
      removedBy: req.user.id
    });
    res.json({ success: true, data: removed });
  } catch (err) {
    console.error('Error removing team member:', err.message);
    res.status(400).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/team/invitations/verify/:token
 * Public endpoint: verifies an invitation token before joining
 */
router.get('/invitations/verify/:token', async (req, res) => {
  try {
    const result = await verifyInviteToken(req.params.token);
    if (!result.valid) {
      return res.status(400).json({ success: false, error: result.reason });
    }
    res.json({ success: true, data: result.invitation });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/team/invitations/accept
 * Authenticated endpoint: accepts an invitation for the logged in user
 */
router.post('/invitations/accept', requireAuth, async (req, res) => {
  try {
    const { token } = req.body;
    const result = await acceptTeamInvitation({
      token,
      userId: req.user.id,
      email: req.user.email
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error accepting invitation:', err.message);
    res.status(400).json({ success: false, error: err.message });
  }
});

export default router;

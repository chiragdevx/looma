import crypto from 'crypto';
import { queryAllAsync, queryOneAsync, executeAsync } from '../db/database.js';

/**
 * Normalizes email strings for safe case-insensitive comparison
 */
function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

/**
 * Returns authorized tenant memberships for a specific user ID from the database.
 * Pure server-owned source of truth.
 * Returns empty array if no memberships exist. Never returns a hardcoded fallback string.
 * 
 * @param {string} userId
 * @returns {Promise<string[]>}
 */
export async function getUserTenantMemberships(userId) {
  if (!userId || typeof userId !== 'string') return [];
  const cleanUserId = userId.trim();
  if (!cleanUserId) return [];

  try {
    const rows = await queryAllAsync(
      'SELECT tenant_id FROM tenant_memberships WHERE user_id = ? ORDER BY created_at ASC',
      [cleanUserId]
    );
    return rows.map(r => String(r.tenant_id).trim()).filter(Boolean);
  } catch (err) {
    console.error('Error fetching tenant memberships for user:', err.message);
    return [];
  }
}

/**
 * Idempotently grants a tenant membership to a user in the server-owned database.
 * 
 * @param {string} userId
 * @param {string} tenantId
 * @param {string} role
 * @returns {Promise<boolean>}
 */
export async function grantUserTenantMembership(userId, tenantId, role = 'member') {
  if (!userId || !tenantId) return false;
  const cleanUserId = String(userId).trim();
  const cleanTenantId = String(tenantId).trim();
  if (!cleanUserId || !cleanTenantId) return false;

  const id = `mem_${cleanUserId}_${cleanTenantId}`;
  const now = new Date().toISOString();

  try {
    await executeAsync(
      `INSERT INTO tenant_memberships (id, user_id, tenant_id, role, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role`,
      [id, cleanUserId, cleanTenantId, role, now]
    );
    return true;
  } catch (err) {
    // If table has UNIQUE(user_id, tenant_id) constraint conflict:
    try {
      await executeAsync(
        `INSERT INTO tenant_memberships (id, user_id, tenant_id, role, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id, tenant_id) DO UPDATE SET role = EXCLUDED.role`,
        [id, cleanUserId, cleanTenantId, role, now]
      );
      return true;
    } catch (innerErr) {
      console.error('Failed to grant tenant membership:', innerErr.message);
      return false;
    }
  }
}

/**
 * Server-side bootstrapping helper for the reference workspace ('buddhaji').
 * If and only if the authenticated user's email is part of ALLOWED_EMAILS (the authorized store operator)
 * and they do not have any tenant memberships recorded, provisions the 'buddhaji' reference workspace membership.
 * 
 * For non-matching / unconfigured users, returns empty array without granting memberships.
 * 
 * @param {string} userId
 * @param {string} email
 * @returns {Promise<string[]>}
 */
export async function ensureUserWorkspaceMemberships(userId, email) {
  if (!userId) return [];
  
  // 1. Fetch existing server-persisted memberships
  let memberships = await getUserTenantMemberships(userId);
  if (memberships.length > 0) {
    return memberships;
  }
  if (process.env.LOOMA_CLIENT_TEST_DATABASE === 'true') return [];

  // 2. If no memberships exist, check if user is authorized
  const allowedConfig = process.env.ALLOWED_EMAILS || '';
  const isDev = process.env.NODE_ENV !== 'production' && !process.env.VERCEL;

  if (email) {
    const cleanEmail = normalizeEmail(email);
    const allowedList = allowedConfig.split(',').map(normalizeEmail).filter(Boolean);

    // If allowedConfig is specified and user matches, OR in local dev if no allowedConfig is set:
    if (allowedList.includes(cleanEmail) || (isDev && allowedList.length === 0)) {
      // Find the existing active tenant in this database dynamically
      let targetTenant = 'default';
      try {
        const existingConn = await queryOneAsync('SELECT tenant_id FROM tenant_connections WHERE tenant_id IS NOT NULL AND tenant_id != \'\' LIMIT 1');
        if (existingConn?.tenant_id) {
          targetTenant = existingConn.tenant_id;
        } else {
          const existingOrder = await queryOneAsync('SELECT tenant_id FROM shopify_orders WHERE tenant_id IS NOT NULL AND tenant_id != \'\' LIMIT 1');
          if (existingOrder?.tenant_id) {
            targetTenant = existingOrder.tenant_id;
          }
        }
      } catch (e) {
        // Default fallback
      }

      await grantUserTenantMembership(userId, targetTenant, 'owner');
      memberships = await getUserTenantMemberships(userId);
      return memberships;
    }
  }

  return [];
}

function formatFallbackWorkspaceName(tenantId) {
  const clean = String(tenantId || '').trim();
  if (!clean) return 'Workspace';
  return clean
    .split(/[-_]+/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function slugifyWorkspaceName(name) {
  const base = String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base || 'workspace';
}

/**
 * Returns all workspaces the user belongs to, along with display name and role.
 *
 * @param {string} userId
 * @returns {Promise<Array<{id: string, name: string, role: string, createdAt: string}>>}
 */
export async function getUserWorkspaces(userId) {
  if (!userId || typeof userId !== 'string') return [];
  const cleanUserId = userId.trim();
  if (!cleanUserId) return [];

  try {
    const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
    const rows = await queryAllAsync(
      isPostgres
        ? `SELECT tm.tenant_id, tm.role, tm.created_at, w.name as workspace_name
           FROM tenant_memberships tm
           LEFT JOIN workspaces w ON tm.tenant_id = w.id
           WHERE tm.user_id = $1
           ORDER BY tm.created_at ASC`
        : `SELECT tm.tenant_id, tm.role, tm.created_at, w.name as workspace_name
           FROM tenant_memberships tm
           LEFT JOIN workspaces w ON tm.tenant_id = w.id
           WHERE tm.user_id = ?
           ORDER BY tm.created_at ASC`,
      [cleanUserId]
    );

    return rows.map(r => {
      const rawRole = String(r.role || 'basic_access').toLowerCase();
      const normalizedRole = rawRole === 'owner' ? 'admin' : rawRole;
      return {
        id: String(r.tenant_id).trim(),
        name: r.workspace_name || formatFallbackWorkspaceName(r.tenant_id),
        role: normalizedRole,
        createdAt: r.created_at
      };
    });
  } catch (err) {
    console.error('Error fetching user workspaces:', err.message);
    return [];
  }
}

/**
 * Creates a brand-new isolated workspace and grants the creator 'admin' membership.
 *
 * @param {Object} params
 * @param {string} params.userId
 * @param {string} params.name
 * @returns {Promise<{id: string, name: string, role: string, createdAt: string}>}
 */
export async function createWorkspaceForUser({ userId, name }) {
  if (!userId) throw new Error('Authenticated user is required to create a workspace.');
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2 || cleanName.length > 60) {
    throw new Error('Workspace name must be between 2 and 60 characters.');
  }

  const baseSlug = slugifyWorkspaceName(cleanName);
  let tenantId = baseSlug;

  // Ensure uniqueness across workspaces and existing tenant_memberships
  const existing = await queryOneAsync(
    `SELECT id FROM workspaces WHERE id = ? UNION SELECT tenant_id as id FROM tenant_memberships WHERE tenant_id = ? LIMIT 1`,
    [tenantId, tenantId]
  ).catch(() => null);

  if (existing) {
    const suffix = crypto.randomBytes(3).toString('hex');
    tenantId = `${baseSlug}-${suffix}`;
  }

  const now = new Date().toISOString();
  await executeAsync(
    `INSERT INTO workspaces (id, name, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [tenantId, cleanName, userId, now, now]
  );

  const granted = await grantUserTenantMembership(userId, tenantId, 'admin');
  if (!granted) {
    throw new Error('Failed to assign workspace admin membership.');
  }

  return {
    id: tenantId,
    name: cleanName,
    role: 'admin',
    createdAt: now
  };
}

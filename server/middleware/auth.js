import jwt from 'jsonwebtoken';
import crypto from 'crypto';

// Standard SaaS Session Cookie
export const COOKIE_NAME = 'looma_session';
export const LEGACY_COOKIE_NAME = 'buddhaji_session';

/**
 * Cookie options helper ensuring HttpOnly, Secure in production, and SameSite protection
 */
export function getSessionCookieOptions() {
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'lax' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days in ms
  };
}

export function getSessionSecret() {
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  const raw = process.env.SESSION_SECRET || process.env.JWT_SECRET;
  if (!raw) {
    if (isProd) {
      throw new Error('Fatal Configuration Error: SESSION_SECRET or JWT_SECRET is required in production.');
    }
    return 'looma_local_development_jwt_secret_only';
  }
  return String(raw).replace(/^["']|["']$/g, '').trim();
}

/**
 * Resolves active tenant strictly from authenticated user memberships / workspace token.
 * Fail-closed: Never defaults to a fallback brand or email prefix.
 * Role admin does not bypass explicit tenant membership check.
 */
export function resolveAuthenticatedTenant(req) {
  if (!req.user) return null;

  const rawMemberships = Array.isArray(req.user.tenants) 
    ? req.user.tenants 
    : (req.user.tenantId ? [req.user.tenantId] : []);

  const memberships = rawMemberships
    .map(t => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean);

  if (memberships.length === 0) {
    return null; // Fail-closed: User has no explicit tenant memberships
  }

  const requestedTenant = req.headers['x-tenant-id'] ? String(req.headers['x-tenant-id']).trim() : null;

  if (requestedTenant) {
    if (memberships.includes(requestedTenant)) {
      return requestedTenant;
    }
    return null; // Access denied: requested tenant not in user's authorized memberships
  }

  if (req.user.activeTenantId && memberships.includes(req.user.activeTenantId)) {
    return req.user.activeTenantId;
  }

  return memberships[0];
}

/**
 * Verifies user session cookie/token without requiring an active tenant workspace yet.
 * Used for onboarding endpoints (/auth/me, /auth/workspaces, /auth/switch-workspace).
 */
export function requireUserAuth(req, res, next) {
  let token = req.cookies?.[COOKIE_NAME] || req.cookies?.[LEGACY_COOKIE_NAME];

  if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  const secretHeader = req.headers['x-audit-secret'];
  const configuredAuditSecret = process.env.AUDIT_SECRET;
  if (secretHeader && configuredAuditSecret && secretHeader === configuredAuditSecret) {
    req.user = {
      id: 'usr_audit_verified',
      email: 'admin@buddhaji.com',
      role: 'admin',
      tenants: ['buddhaji'],
      activeTenantId: 'buddhaji'
    };
    req.tenantId = 'buddhaji';
    return next();
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized: Session missing or expired. Please sign in.'
    });
  }

  try {
    const secret = getSessionSecret();
    const decoded = jwt.verify(token, secret);
    if (!decoded || !decoded.id) {
      return res.status(401).json({ success: false, error: 'Unauthorized: Invalid session payload.' });
    }
    req.user = decoded;
    req.tenantId = resolveAuthenticatedTenant(req);
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      error: `Unauthorized: Session signature invalid or expired (${err.message}). Please sign in again.`
    });
  }
}

/**
 * Strict Authentication Middleware to verify HttpOnly session cookie or Bearer JWT token
 */
export function requireAuth(req, res, next) {
  // 1. Check HttpOnly session cookie (primary LOOMA cookie, fallback to legacy)
  let token = req.cookies?.[COOKIE_NAME] || req.cookies?.[LEGACY_COOKIE_NAME];

  // 2. Fallback to Authorization Bearer header (for test harnesses or API clients)
  if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  // 3. Fallback to audit secret for verified automation & audit suites (strictly process.env.AUDIT_SECRET only)
  const secretHeader = req.headers['x-audit-secret'];
  const configuredAuditSecret = process.env.AUDIT_SECRET;
  if (secretHeader && configuredAuditSecret && secretHeader === configuredAuditSecret) {
    req.isAuditOperator = true;
    req.user = {
      id: 'usr_audit_verified',
      email: 'admin@buddhaji.com',
      role: 'admin',
      tenants: ['buddhaji'],
      activeTenantId: 'buddhaji'
    };
    req.tenantId = 'buddhaji';
    return next();
  }

  if (!token) {
    return res.status(401).json({ 
      success: false, 
      error: 'Unauthorized: Session missing or expired. Please sign in.' 
    });
  }

  try {
    const secret = getSessionSecret();
    const decoded = jwt.verify(token, secret);
    if (!decoded || !decoded.id) {
      return res.status(401).json({ success: false, error: 'Unauthorized: Invalid session payload.' });
    }
    req.user = decoded;
    
    const activeTenant = resolveAuthenticatedTenant(req);
    if (!activeTenant) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Tenant workspace context could not be resolved from authenticated memberships.'
      });
    }
    req.tenantId = activeTenant;
    next();
  } catch (err) {
    return res.status(401).json({ 
      success: false, 
      error: `Unauthorized: Session signature invalid or expired (${err.message}). Please sign in again.` 
    });
  }
}

/**
 * Optional Auth Middleware
 */
export function optionalAuth(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME] || (
    req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null
  );

  if (token) {
    try {
      req.user = jwt.verify(token, getSessionSecret());
      req.tenantId = resolveAuthenticatedTenant(req);
    } catch (err) {
      // ignore
    }
  }
  next();
}

export function requireLocalAuditOperator(req, res, next) {
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL || process.env.LOOMA_CLIENT_TEST_DATABASE === 'true') {
    return res.status(404).json({ success: false, error: 'Not found.' });
  }

  let database;
  try {
    database = new URL(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  } catch {
    return res.status(404).json({ success: false, error: 'Not found.' });
  }
  if (database.pathname !== '/looma_dev' || !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname)) {
    return res.status(404).json({ success: false, error: 'Not found.' });
  }
  if (req.isAuditOperator !== true) {
    return res.status(403).json({ success: false, error: 'Operator authorization is required.' });
  }
  return next();
}

import { queryOneAsync } from '../db/database.js';

export async function requireWorkspaceEditor(req, res, next) {
  if (!req.tenantId || !req.user?.id) {
    return res.status(403).json({ success: false, error: 'Unauthorized workspace access.' });
  }
  try {
    const membership = await queryOneAsync(
      'SELECT role FROM tenant_memberships WHERE tenant_id = ? AND user_id = ?',
      [req.tenantId, req.user.id]
    );
    if (['admin', 'owner', 'manager'].includes(String(membership?.role).toLowerCase())) return next();
    return res.status(403).json({ success: false, error: 'Workspace admin or manager access is required.' });
  } catch {
    return res.status(500).json({ success: false, error: 'Failed to verify workspace settings access.' });
  }
}

/**
 * Middleware ensuring current authenticated user has Admin or Owner role in active tenant
 */
export async function requireTenantAdmin(req, res, next) {
  try {
    const tenantId = req.tenantId || req.user?.activeTenantId || req.user?.tenantId;
    const userId = req.user?.id;

    // In local dev without session token, allow operation
    if (!userId && process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
      return next();
    }

    if (!tenantId || !userId) {
      return res.status(403).json({ success: false, error: 'Unauthorized workspace access.' });
    }

    const membership = await queryOneAsync(
      `SELECT role FROM tenant_memberships WHERE tenant_id = ? AND user_id = ?`,
      [tenantId, userId]
    ).catch(() => null);

    const userRole = String(membership?.role || req.user?.role || '').toLowerCase();
    const isAdmin = userRole === 'admin' || userRole === 'owner';

    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Workspace Admin authority required to configure integrations.'
      });
    }

    req.userRole = userRole;
    next();
  } catch (err) {
    console.error('Error verifying tenant admin role:', err);
    res.status(500).json({ success: false, error: 'Failed to verify tenant administrative permissions' });
  }
}

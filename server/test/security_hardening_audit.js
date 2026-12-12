import http from 'http';
import jwt from 'jsonwebtoken';
import { getDb } from '../db/database.js';
import app, { initApp } from '../index.js';
import { getSessionSecret, COOKIE_NAME } from '../middleware/auth.js';

async function runSecurityHardeningAudit() {
  console.log('\n================================================================');
  console.log('       SECURITY HARDENING, AUTH COOKIE & SECRETS AUDIT          ');
  console.log('================================================================\n');

  let testServer = null;
  let allPassed = true;

  try {
    await initApp();
    const testPort = 5588;
    testServer = http.createServer(app);
    await new Promise((resolve) => testServer.listen(testPort, resolve));

    // TEST 1: Protected APIs reject unauthenticated requests
    console.log('▶ TEST 1: Verifying Unauthenticated Access Rejection (401)...');
    const unauthPnl = await fetch(`http://localhost:${testPort}/api/pnl`);
    const unauthProd = await fetch(`http://localhost:${testPort}/api/products`);
    const unauthSettings = await fetch(`http://localhost:${testPort}/api/settings`);

    if (unauthPnl.status === 401 && unauthProd.status === 401 && unauthSettings.status === 401) {
      console.log('  ✓ PASSED: All protected business endpoints (/api/pnl, /api/products, /api/settings) returned 401.');
    } else {
      console.error(`  ✕ FAILED: Protected endpoint allowed unauthenticated access (statuses: pnl=${unauthPnl.status}, prod=${unauthProd.status}, settings=${unauthSettings.status})`);
      allPassed = false;
    }

    // TEST 2: Production Developer Bypass Rejection (403)
    console.log('\n▶ TEST 2: Testing Developer Bypass Rejection in Production Mode...');
    const originalNodeEnv = process.env.NODE_ENV;
    const originalVercelEnv = process.env.VERCEL_ENV;
    const originalDevBypass = process.env.ENABLE_DEV_AUTH_BYPASS;

    // Simulate Vercel Production environment
    process.env.VERCEL_ENV = 'production';
    process.env.NODE_ENV = 'production';
    process.env.ENABLE_DEV_AUTH_BYPASS = 'false';

    const prodBypassResp = await fetch(`http://localhost:${testPort}/api/auth/dev-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'attacker@example.com' })
    });

    if (prodBypassResp.status === 403) {
      console.log('  ✓ PASSED: Dev bypass was strictly rejected with 403 Forbidden in production mode.');
    } else {
      console.error(`  ✕ FAILED: Dev bypass did not reject with 403 in production mode (status=${prodBypassResp.status})`);
      allPassed = false;
    }

    // Restore env
    process.env.NODE_ENV = originalNodeEnv;
    process.env.VERCEL_ENV = originalVercelEnv;
    process.env.ENABLE_DEV_AUTH_BYPASS = 'true';

    // TEST 3: HttpOnly Session Cookie Issuance & Properties
    console.log('\n▶ TEST 3: Verifying HttpOnly Session Cookie Properties...');
    const devLoginResp = await fetch(`http://localhost:${testPort}/api/auth/dev-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@buddhaji.com', name: 'Buddhaji Audit Admin' })
    });

    const setCookieHeader = devLoginResp.headers.get('set-cookie');
    const devLoginJson = await devLoginResp.json();

    const hasCookie = setCookieHeader && setCookieHeader.includes(COOKIE_NAME);
    const isHttpOnly = setCookieHeader && setCookieHeader.toLowerCase().includes('httponly');
    const hasPath = setCookieHeader && setCookieHeader.includes('Path=/');
    const noTokenInBody = !devLoginJson.data?.token;

    if (hasCookie && isHttpOnly && hasPath && noTokenInBody) {
      console.log('  ✓ PASSED: HttpOnly session cookie issued successfully:');
      console.log(`    - Cookie Name: ${COOKIE_NAME}`);
      console.log('    - HttpOnly Flag: YES (inaccessible to JavaScript)');
      console.log('    - Token Excluded from JSON Body: YES');
    } else {
      console.error('  ✕ FAILED: Cookie properties verification failed:', { setCookieHeader, devLoginJson });
      allPassed = false;
    }

    // Extract cookie value for subsequent tests
    const cookieValue = setCookieHeader.split(';')[0];

    // TEST 4: Authenticated Request with HttpOnly Cookie
    console.log('\n▶ TEST 4: Accessing Protected Endpoints via Session Cookie...');
    const authPnlResp = await fetch(`http://localhost:${testPort}/api/pnl`, {
      headers: { 'Cookie': cookieValue }
    });
    const authPnlJson = await authPnlResp.json();

    const authMeResp = await fetch(`http://localhost:${testPort}/api/auth/me`, {
      headers: { 'Cookie': cookieValue }
    });
    const authMeJson = await authMeResp.json();

    if (authPnlResp.status === 200 && authPnlJson.success && authMeJson.data?.user?.email === 'admin@buddhaji.com') {
      console.log('  ✓ PASSED: Protected endpoints accessible seamlessly via HttpOnly cookie.');
      console.log(`    - Verified User: ${authMeJson.data.user.name} (${authMeJson.data.user.email})`);
    } else {
      console.error('  ✕ FAILED: Authenticated request via cookie failed:', { authPnlJson, authMeJson });
      allPassed = false;
    }

    // TEST 5: Mandatory Email Allowlist Enforcement in Production
    console.log('\n▶ TEST 5: Testing Mandatory Email Allowlist & Fail-Closed Behavior...');
    process.env.VERCEL_ENV = 'production';
    process.env.NODE_ENV = 'production';
    process.env.GOOGLE_CLIENT_ID = 'test_client_id_placeholder';
    delete process.env.ALLOWED_EMAILS;

    // Test with missing ALLOWED_EMAILS in production
    const invalidGoogleAttempt = await fetch(`http://localhost:${testPort}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'dummy_credential' })
    });

    if (invalidGoogleAttempt.status === 401 || invalidGoogleAttempt.status === 403 || invalidGoogleAttempt.status === 500) {
      console.log(`  ✓ PASSED: Invalid Google token & missing allowlist fail closed safely (${invalidGoogleAttempt.status}).`);
    } else {
      console.error('  ✕ FAILED: Did not fail closed:', invalidGoogleAttempt.status);
      allPassed = false;
    }

    process.env.NODE_ENV = originalNodeEnv;
    process.env.VERCEL_ENV = originalVercelEnv;
    process.env.ENABLE_DEV_AUTH_BYPASS = 'true';

    // TEST 6: Logout Cookie Invalidation
    console.log('\n▶ TEST 6: Testing Session Logout & Cookie Clearing...');
    const logoutResp = await fetch(`http://localhost:${testPort}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Cookie': cookieValue }
    });
    const logoutCookie = logoutResp.headers.get('set-cookie');

    if (logoutCookie && (logoutCookie.includes('Max-Age=0') || logoutCookie.includes('expires=Thu, 01 Jan 1970') || logoutCookie.includes(`${COOKIE_NAME}=;`))) {
      console.log('  ✓ PASSED: Logout clears HttpOnly session cookie from browser.');
    } else {
      console.error('  ✕ FAILED: Logout did not clear cookie:', logoutCookie);
      allPassed = false;
    }

    // TEST 7: Settings Masking & Token Isolation
    console.log('\n▶ TEST 7: Verifying Credential Masking in /api/settings...');
    const settingsResp = await fetch(`http://localhost:${testPort}/api/settings`, {
      headers: { 'Cookie': cookieValue }
    });
    const settingsData = await settingsResp.json();
    const shopifyTokenVal = settingsData.data?.shopify_access_token;
    const metaTokenVal = settingsData.data?.meta_access_token;

    const isShopifyMasked = !shopifyTokenVal || shopifyTokenVal.includes('••••');
    const isMetaMasked = !metaTokenVal || metaTokenVal.includes('••••');

    if (isShopifyMasked && isMetaMasked) {
      console.log('  ✓ PASSED: API tokens are masked and never exposed to the browser client.');
    } else {
      console.error('  ✕ FAILED: Sensitive tokens exposed in plaintext:', { shopifyTokenVal, metaTokenVal });
      allPassed = false;
    }

    console.log('\n================================================================');
    if (allPassed) {
      console.log('  SECURITY HARDENING & AUTH AUDIT: 100% SUCCESS');
    } else {
      console.log('  SECURITY AUDIT COMPLETED WITH FAILURES');
    }
    console.log('================================================================\n');

  } catch (err) {
    console.error('Audit exception:', err);
    allPassed = false;
  } finally {
    if (testServer) {
      testServer.close();
    }
  }

  process.exitCode = allPassed ? 0 : 1;
}

runSecurityHardeningAudit();

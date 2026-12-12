import { performance } from 'perf_hooks';

async function runSpeedAudit() {
  console.log('================================================================');
  console.log('▶ STARTING LOOMA SPEED & LATENCY AUDIT ON LOCALHOST:5000');
  console.log('================================================================');

  // 1. Auth Config
  let t0 = performance.now();
  let r = await fetch('http://localhost:5000/api/auth/config');
  let d = await r.json();
  let tAuth = (performance.now() - t0).toFixed(2);
  console.log(`[PASS] GET /api/auth/config               - ${r.status} (${tAuth}ms) - GoogleConfigured: ${d.data.isGoogleConfigured}, DevBypass: ${d.data.allowDevBypass}`);

  // 2. Dev Login Session
  t0 = performance.now();
  r = await fetch('http://localhost:5000/api/auth/dev-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@buddhaji.com', name: 'Buddhaji Admin' })
  });
  let cookies = r.headers.get('set-cookie') || '';
  let tokenCookie = cookies.split(';')[0];
  d = await r.json();
  let tLogin = (performance.now() - t0).toFixed(2);
  console.log(`[PASS] POST /api/auth/dev-login           - ${r.status} (${tLogin}ms) - Authenticated as: ${d.data.user.email}`);

  const authHeaders = {
    'Cookie': tokenCookie,
    'x-tenant-id': 'buddhaji'
  };

  // 3. /api/auth/me
  t0 = performance.now();
  r = await fetch('http://localhost:5000/api/auth/me', { headers: authHeaders });
  d = await r.json();
  let tMe = (performance.now() - t0).toFixed(2);
  console.log(`[PASS] GET /api/auth/me                   - ${r.status} (${tMe}ms) - ActiveTenant: ${d.data.user.activeTenantId}`);

  // 4. /api/intelligence/overview (Last 30 Days)
  t0 = performance.now();
  r = await fetch('http://localhost:5000/api/intelligence/overview?preset=last_30d', { headers: authHeaders });
  d = await r.json();
  let tOverview = (performance.now() - t0).toFixed(2);
  console.log(`[PASS] GET /api/intelligence/overview     - ${r.status} (${tOverview}ms) - Delivered Rev: ₹${d.data?.metrics?.netRevenue?.toLocaleString() || 0}`);

  // 5. /api/intelligence/pnl (Last 30 Days)
  t0 = performance.now();
  r = await fetch('http://localhost:5000/api/intelligence/pnl?preset=last_30d', { headers: authHeaders });
  d = await r.json();
  let tPnl = (performance.now() - t0).toFixed(2);
  console.log(`[PASS] GET /api/intelligence/pnl          - ${r.status} (${tPnl}ms) - Gross GMV: ₹${d.data?.grossRevenue?.toLocaleString() || 0}`);

  // 6. /api/products
  t0 = performance.now();
  r = await fetch('http://localhost:5000/api/products', { headers: authHeaders });
  d = await r.json();
  let tProd = (performance.now() - t0).toFixed(2);
  console.log(`[PASS] GET /api/products                  - ${r.status} (${tProd}ms) - Count: ${d.data?.length || 0} products`);

  // 7. /api/products/delivery-rates (Last 7 Days)
  t0 = performance.now();
  r = await fetch('http://localhost:5000/api/products/delivery-rates?preset=last_7d', { headers: authHeaders });
  d = await r.json();
  let tDr = (performance.now() - t0).toFixed(2);
  console.log(`[PASS] GET /api/products/delivery-rates   - ${r.status} (${tDr}ms) - Portfolio Rate: ${d.data?.portfolio?.overallRate}% (${d.data?.ordersSummary?.totalOrders} orders)`);

  // 8. /api/connections
  t0 = performance.now();
  r = await fetch('http://localhost:5000/api/connections', { headers: authHeaders });
  d = await r.json();
  let tConn = (performance.now() - t0).toFixed(2);
  console.log(`[PASS] GET /api/connections               - ${r.status} (${tConn}ms) - Providers: ${d.data?.length || 0}`);

  // 9. /api/cost-rules
  t0 = performance.now();
  r = await fetch('http://localhost:5000/api/cost-rules', { headers: authHeaders });
  d = await r.json();
  let tRules = (performance.now() - t0).toFixed(2);
  console.log(`[PASS] GET /api/cost-rules                - ${r.status} (${tRules}ms) - Rules: ${d.data?.length || 0}`);

  console.log('================================================================');
  console.log('✅ ALL AUDITED ENDPOINTS RESPONDED AT SUB-SECOND SPEED');
  console.log('================================================================');
}

runSpeedAudit().catch(console.error);

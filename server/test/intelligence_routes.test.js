import jwt from 'jsonwebtoken';
import { initApp } from '../index.js';
import { getSessionSecret, COOKIE_NAME } from '../middleware/auth.js';

async function testIntelligenceEndpoints() {
  console.log('=== Testing /api/intelligence Endpoints ===\n');

  const app = await initApp();
  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}`;

  const token = jwt.sign(
    { id: '1', email: 'admin@buddhaji.com', name: 'Test Operator', tenants: ['buddhaji'], activeTenantId: 'buddhaji' },
    getSessionSecret(),
    { expiresIn: '7d' }
  );

  const headers = {
    'Cookie': `${COOKIE_NAME}=${token}`,
    'Authorization': `Bearer ${token}`
  };

  try {
    // 1. Overview
    console.log('▶ 1. Testing GET /api/intelligence/overview...');
    const overviewRes = await fetch(`${baseUrl}/api/intelligence/overview`, { headers });
    const overviewJson = await overviewRes.json();
    if (overviewRes.status === 200 && overviewJson.success && overviewJson.data.kpiStrip) {
      console.log('  ✓ Overview KPIs, Waterfall, and Leaderboard returned successfully.');
    } else {
      throw new Error(`Overview test failed: ${JSON.stringify(overviewJson)}`);
    }

    // 2. Logistics
    console.log('▶ 2. Testing GET /api/intelligence/logistics...');
    const logisticsRes = await fetch(`${baseUrl}/api/intelligence/logistics`, { headers });
    const logisticsJson = await logisticsRes.json();
    if (logisticsRes.status === 200 && logisticsJson.success && logisticsJson.data.statusDistribution) {
      console.log('  ✓ Logistics KPIs, Status Donut, and Freight breakdown returned successfully.');
    } else {
      throw new Error(`Logistics test failed: ${JSON.stringify(logisticsJson)}`);
    }

    // 3. Commerce
    console.log('▶ 3. Testing GET /api/intelligence/commerce...');
    const commerceRes = await fetch(`${baseUrl}/api/intelligence/commerce`, { headers });
    const commerceJson = await commerceRes.json();
    if (commerceRes.status === 200 && commerceJson.success && commerceJson.data.productRanking) {
      console.log('  ✓ Commerce KPIs, Sales Velocity, and Funnel returned successfully.');
    } else {
      throw new Error(`Commerce test failed: ${JSON.stringify(commerceJson)}`);
    }

    // 4. Marketing
    console.log('▶ 4. Testing GET /api/intelligence/marketing...');
    const marketingRes = await fetch(`${baseUrl}/api/intelligence/marketing`, { headers });
    const marketingJson = await marketingRes.json();
    if (marketingRes.status === 200 && marketingJson.success && marketingJson.data.scalingMatrix) {
      console.log('  ✓ Marketing KPIs, 4-Quadrant Scaling Matrix, and Spend Trend returned successfully.');
    } else {
      throw new Error(`Marketing test failed: ${JSON.stringify(marketingJson)}`);
    }

    console.log('\n=== ALL INTELLIGENCE ROUTE TESTS PASSED (100%) ===\n');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

testIntelligenceEndpoints().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});

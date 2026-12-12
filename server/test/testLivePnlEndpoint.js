async function test() {
  const loginRes = await fetch('http://localhost:5000/api/auth/dev-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@buddhaji.com', role: 'admin', tenants: ['buddhaji'] })
  });
  const setCookie = loginRes.headers.get('set-cookie');
  const tokenMatch = setCookie.match(/looma_session=([^;]+)/);
  const token = tokenMatch ? tokenMatch[1] : '';
  console.log('Got auth token successfully.');

  // 1. Test /api/intelligence/pnl?preset=yesterday
  console.log('\n--- 1. Testing GET /api/intelligence/pnl?preset=yesterday ---');
  const pnlRes = await fetch('http://localhost:5000/api/intelligence/pnl?preset=yesterday', {
    headers: { 
      'Cookie': `looma_session=${token}`,
      'x-tenant-id': 'buddhaji'
    }
  });
  const pnlData = await pnlRes.json();
  console.log('Response success:', pnlData.success);
  const proj = pnlData.data?.projected?.portfolio || {};
  console.log({
    projectedDeliveredRevenue: proj.projectedDeliveredRevenue,
    projectedCogs: proj.projectedCogs,
    projectedCm1: proj.projectedCm1,
    projectedShippingFreight: proj.projectedShippingFreight,
    metaBaseSpend: proj.metaBaseSpend,
    projectedEbitda: proj.projectedEbitda,
    projectedMargin: proj.projectedMargin
  });

  // 2. Test /api/ledger?preset=yesterday
  console.log('\n--- 2. Testing GET /api/ledger?preset=yesterday ---');
  const ledgerRes = await fetch('http://localhost:5000/api/ledger?preset=yesterday', {
    headers: { 
      'Cookie': `looma_session=${token}`,
      'x-tenant-id': 'buddhaji'
    }
  });
  const ledgerData = await ledgerRes.json();
  console.log('Ledger items count:', Array.isArray(ledgerData) ? ledgerData.length : Object.keys(ledgerData));

  // 3. Test /api/reconciliation?preset=yesterday
  console.log('\n--- 3. Testing GET /api/reconciliation?preset=yesterday ---');
  const reconRes = await fetch('http://localhost:5000/api/reconciliation?preset=yesterday', {
    headers: { 
      'Cookie': `looma_session=${token}`,
      'x-tenant-id': 'buddhaji'
    }
  });
  const reconData = await reconRes.json();
  console.log('Reconciliation response:', reconData.success);
}

test().catch(console.error);

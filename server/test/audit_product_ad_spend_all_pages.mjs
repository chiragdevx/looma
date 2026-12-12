import http from 'http';
import jwt from 'jsonwebtoken';
import { getSessionSecret } from '../middleware/auth.js';

async function loginAndGetCookie() {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({
      email: 'admin@buddhaji.com',
      name: 'Admin',
      role: 'admin',
      tenants: ['buddhaji'],
      activeTenantId: 'buddhaji'
    });

    const req = http.request({
      hostname: 'localhost',
      port: 5000,
      path: '/api/auth/dev-login',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        const rawCookies = res.headers['set-cookie'] || [];
        const cookieHeader = rawCookies.map(c => c.split(';')[0]).join('; ');
        resolve(cookieHeader);
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

let sessionCookie = '';

function getJson(path) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: 'localhost',
      port: 5000,
      path: path,
      method: 'GET',
      headers: {
        'Cookie': sessionCookie,
        'Content-Type': 'application/json'
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`Failed to parse JSON: ${data.slice(0, 200)}`));
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function verify() {
  sessionCookie = await loginAndGetCookie();
  console.log('Obtained session cookie:', sessionCookie ? 'YES' : 'NO');
  console.log('================================================================');
  console.log('--- AUDITING PRODUCT-WISE AD SPEND ACCROSS ALL PAGES ---');
  console.log('================================================================\n');

  console.log('--- 1. Fetching /api/attribution/summary ---');
  const attrSummary = await getJson('/api/attribution/summary');
  const sumData = attrSummary.data || {};
  console.log('Attribution Engine Truth:', {
    rawSpend: sumData.rawSpend,
    attributedSpend: sumData.attributedSpend,
    unallocatedSpend: sumData.unallocatedSpend,
    activeAdProductCount: sumData.activeAdProductCount,
    unallocatedPerProduct: sumData.unallocatedPerProduct,
    activeAdProductSkus: sumData.activeAdProductSkus
  });

  console.log('\n--- 2. Fetching /api/intelligence/pnl?preset=last_30_days ---');
  const pnlRes = await getJson('/api/intelligence/pnl?preset=last_30_days');
  const pnlData = pnlRes.data || {};
  
  const liveProds = pnlData.liveActuals?.products || [];
  const projProds = pnlData.projected?.products || [];

  console.log(`\nLive Actuals Products (${liveProds.length}):`);
  for (const p of liveProds) {
    if ((p.metaSpend || p.adSpend || 0) > 0 || (p.directMetaSpend || 0) > 0) {
      console.log(`  SKU: ${p.sku.padEnd(8)} | Name: ${(p.productName || '').slice(0, 24).padEnd(24)} | Direct: ₹${(p.directMetaSpend || 0).toFixed(2).padStart(9)} | Unalloc: ₹${(p.unallocatedMetaShare || 0).toFixed(2).padStart(8)} | Total Base: ₹${(p.metaSpend || p.adSpend || 0).toFixed(2).padStart(9)} | With GST: ₹${(p.adSpendWithGst || 0).toFixed(2).padStart(9)}`);
    }
  }

  console.log(`\nProjected Products (${projProds.length}):`);
  for (const p of projProds) {
    if ((p.metaSpend || p.adSpend || 0) > 0 || (p.directMetaSpend || 0) > 0) {
      console.log(`  SKU: ${p.sku.padEnd(8)} | Name: ${(p.productName || '').slice(0, 24).padEnd(24)} | Direct: ₹${(p.directMetaSpend || 0).toFixed(2).padStart(9)} | Unalloc: ₹${(p.unallocatedMetaShare || 0).toFixed(2).padStart(8)} | Total Base: ₹${(p.metaSpend || p.adSpend || 0).toFixed(2).padStart(9)} | With GST: ₹${(p.adSpendWithGst || 0).toFixed(2).padStart(9)}`);
    }
  }

  // Check products without rules or active ad campaigns
  const inactiveAdProds = liveProds.filter(p => !sumData.activeAdProductSkus.includes(p.sku));
  console.log(`\nProducts Without Active Ad Campaigns (${inactiveAdProds.length}):`);
  for (const p of inactiveAdProds) {
    console.log(`  SKU: ${p.sku.padEnd(8)} | Direct: ₹${(p.directMetaSpend || 0).toFixed(2)} | Unalloc: ₹${(p.unallocatedMetaShare || 0).toFixed(2)} | Total Base: ₹${(p.metaSpend || p.adSpend || 0).toFixed(2)}`);
  }

  console.log('\n--- 3. Testing Product 360 Deep-Dives ---');
  for (const sku of ['S256', 'S429', 'S336', 'S533', 'S5000', 'S556']) {
    const p360 = await getJson(`/api/intelligence/product-360/${sku}?preset=last_30_days`);
    const adv = p360.data?.summary360?.advertising || {};
    console.log(`  SKU: ${sku.padEnd(6)} -> BaseSpend: ₹${(adv.baseSpend || 0).toFixed(2).padStart(9)} | With GST: ₹${(adv.adSpend || 0).toFixed(2).padStart(9)} | Matched Campaigns: ${adv.matchedCampaigns?.length || 0}`);
  }

  console.log('\n--- 4. Fetching /api/intelligence/marketing?preset=last_30_days ---');
  const mktRes = await getJson('/api/intelligence/marketing?preset=last_30_days');
  const mktData = mktRes.data || {};
  console.log('Marketing KPIs:', {
    rawSpend: mktData.kpis?.rawSpend,
    attributedSpend: mktData.kpis?.attributedSpend,
    unallocatedSpend: mktData.kpis?.unallocatedSpend,
    totalSpendWithGst: mktData.kpis?.totalSpendWithGst
  });

  console.log('\nCross-Channel Scaling Matrix (Products with Spend):');
  for (const s of (mktData.scalingMatrix || [])) {
    console.log(`  SKU: ${s.sku.padEnd(8)} | Spend (with GST): ₹${s.spend.toFixed(2).padStart(9)} | DeliveredRev: ₹${s.deliveredRevenue.toFixed(2).padStart(9)} | ROAS: ${s.roas} | Quadrant: ${s.quadrant}`);
  }

  console.log('\n================================================================');
  console.log('--- AUDIT COMPLETED SUCCESSFULLY ---');
  console.log('================================================================');
}

verify().catch(console.error);

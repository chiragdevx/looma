import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { getSessionSecret } from '../middleware/auth.js';

async function testApiEndpoints() {
  const token = jwt.sign({
    id: 'usr_local_test',
    email: 'admin@buddhaji.com',
    role: 'admin',
    tenants: ['buddhaji'],
    activeTenantId: 'buddhaji'
  }, getSessionSecret());

  const presets = ['last_7d', 'last_30d', 'this_month', 'maximum'];
  
  for (const p of presets) {
    console.log(`\n=================== PRESET: ${p} ===================`);
    
    // 1. Delivery Rates Endpoint via port 5000
    const res1 = await fetch(`http://localhost:5000/api/products/delivery-rates?preset=${p}&tenantId=buddhaji`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const json1 = await res1.json();
    const data1 = json1.data || json1;
    
    // 2. NDR Endpoint via port 5000
    const res2 = await fetch(`http://localhost:5000/api/products/delivery-rates/ndr-recovery?preset=${p}&tenantId=buddhaji`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const json2 = await res2.json();
    const data2 = json2.data || json2;
    
    console.log('Top Delivery Rate:', {
      status: res1.status,
      portfolioRate: data1.portfolioStats?.blended?.deliveryRate,
      codRate: data1.portfolioStats?.cod?.deliveryRate,
      prepaidRate: data1.portfolioStats?.prepaid?.deliveryRate
    });

    console.log('NDR Recovery:', {
      status: res2.status,
      ratePct: data2.activeRatePct,
      delivered: data2.deliveredCases,
      rto: data2.finalRtoCases,
      open: data2.activeUnresolvedCases,
      resolved: data2.resolvedCases,
      total: data2.totalNdrCases
    });

    console.log('Fulfillment Pipeline:', data1.statusSummary);

    const neb = data1.products?.find(prod => prod.sku === 'S429');
    if (neb) {
      console.log('Nebulizer (S429):', {
        orders: neb.totalOrders,
        mix: neb.shopifyOrderMix,
        pipeline: neb.pipelineBreakdown,
        codCalc: neb.codCalculation,
        prepCalc: neb.prepaidCalculation,
        blendedCalc: neb.blendedCalculation
      });
    }
  }
}

testApiEndpoints().catch(console.error);

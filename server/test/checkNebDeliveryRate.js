import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { getSessionSecret } from '../middleware/auth.js';

async function checkNebDeliveryRate() {
  const token = jwt.sign({
    id: 'usr_audit_verified',
    email: 'admin@buddhaji.com',
    role: 'admin',
    tenants: ['buddhaji'],
    activeTenantId: 'buddhaji'
  }, getSessionSecret());

  const presets = ['last_7d', 'last_30d'];
  for (const p of presets) {
    const res = await fetch(`http://localhost:5000/api/products/delivery-rates?preset=${p}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const json = await res.json();
    const data = json.data || json;
    const neb = data.products?.find(prod => prod.sku === 'S429');
    if (neb) {
      console.log(`\n==== PRESET: ${p} ==== Nebulizer (S429) ====`);
      console.log('totalOrders:', neb.totalOrders);
      console.log('shopifyOrderMix:', neb.shopifyOrderMix);
      console.log('pipelineBreakdown:', neb.pipelineBreakdown);
      console.log('codCalculation:', neb.codCalculation);
      console.log('prepaidCalculation:', neb.prepaidCalculation);
      console.log('blendedCalculation:', neb.blendedCalculation);
      console.log('cod field:', JSON.stringify(neb.cod));
      console.log('prepaid field:', JSON.stringify(neb.prepaid));
    }
  }
}

checkNebDeliveryRate().catch(console.error);

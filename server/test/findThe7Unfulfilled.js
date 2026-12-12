import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';
import { queryAllAsync } from '../db/database.js';

async function findThe7Unfulfilled() {
  const res = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'last30d' });
  
  // Let's find which orders are unfulfilled
  const ledgers = await queryAllAsync(`
    SELECT order_id, channel_order_id, sku, payment_mode, status, raw_status, awb_code, order_date
    FROM shiprocket_ledger
    WHERE tenant_id = 'buddhaji'
  `);
  const srByOrderKey = new Map();
  for (const l of ledgers) {
    const rawKeyCh = String(l.channel_order_id || '').trim().replace(/^#/, '');
    const rawKeyOrd = String(l.order_id || '').trim().replace(/^#/, '');
    for (const k of [rawKeyCh, rawKeyOrd].filter(Boolean)) {
      if (!srByOrderKey.has(k)) srByOrderKey.set(k, []);
      srByOrderKey.get(k).push(l);
    }
  }

  // Let's check all shopify orders for S429, S533, S256 that were unfulfilled
  const unfulfilledProducts = res.products.filter(p => (p.pipelineBreakdown?.overall?.unfulfilled || 0) > 0);
  console.log('Products with unfulfilled > 0:');
  for (const p of unfulfilledProducts) {
    console.log(`- ${p.title} (${p.sku}): unfulfilled = ${p.pipelineBreakdown?.overall?.unfulfilled}`);
  }
}

findThe7Unfulfilled().catch(console.error);

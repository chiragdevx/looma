import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';

async function checkRemainingInTransit() {
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });
  const shopifyOrders = await queryAllAsync(`
    SELECT shopify_order_id, sku, payment_gateway, date, tags, financial_status, fulfillment_status
    FROM shopify_orders
    WHERE tenant_id = 'buddhaji' AND date >= ? AND date <= ?
  `, [cleanStart, cleanEnd]);

  const ledgers = await queryAllAsync(`
    SELECT order_id, channel_order_id, sku, payment_mode, status, raw_status, awb_code, order_date, courier_name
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

  const inTransitByStatus = {};
  for (const o of shopifyOrders) {
    const cleanId = String(o.shopify_order_id || '').trim().replace(/^#/, '');
    const srRows = srByOrderKey.get(cleanId) || [];
    const realSrRows = srRows.filter(r => {
      const awb = String(r.awb_code || '');
      return !awb.startsWith('AWB-') && !awb.startsWith('PENDING_') && !awb.startsWith('SR_');
    });
    const candidateRows = realSrRows.length > 0 ? realSrRows : srRows;

    if (candidateRows.length > 0) {
      const b = classifyShiprocketShipmentStatus(candidateRows[0].status, candidateRows[0].raw_status, candidateRows[0].status_code, candidateRows[0].awb_code);
      if (b === 'IN_TRANSIT') {
        const k = `raw: "${candidateRows[0].raw_status}" | status: "${candidateRows[0].status}" | courier: "${candidateRows[0].courier_name}"`;
        inTransitByStatus[k] = (inTransitByStatus[k] || 0) + 1;
      }
    }
  }

  console.log('=== Remaining In-Transit Rows Details ===');
  console.table(inTransitByStatus);
}

checkRemainingInTransit().catch(console.error);

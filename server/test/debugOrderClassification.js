import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';

async function debugOrderClassification() {
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });
  const shopifyOrders = await queryAllAsync(`
    SELECT shopify_order_id, sku, payment_gateway, date, tags, financial_status, fulfillment_status
    FROM shopify_orders
    WHERE tenant_id = 'buddhaji' AND date >= ? AND date <= ?
  `, [cleanStart, cleanEnd]);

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

  const breakdown = {};
  for (const o of shopifyOrders) {
    const cleanId = String(o.shopify_order_id || '').trim().replace(/^#/, '');
    const srRows = srByOrderKey.get(cleanId) || [];
    const realSrRows = srRows.filter(r => {
      const awb = String(r.awb_code || '');
      return !awb.startsWith('AWB-') && !awb.startsWith('PENDING_') && !awb.startsWith('SR_');
    });
    const candidateRows = realSrRows.length > 0 ? realSrRows : srRows;

    let bucket = 'UNFULFILLED';
    if (candidateRows.length > 0) {
      const bList = candidateRows.map(r => classifyShiprocketShipmentStatus(r.status, r.raw_status, r.status_code, r.awb_code));
      bucket = bList[0];
    } else {
      const fin = String(o.financial_status || '').toLowerCase();
      const tags = String(o.tags || '').toLowerCase();
      if (fin === 'voided' || fin === 'refunded' || tags.includes('canceled') || tags.includes('cancelled')) {
        bucket = 'CANCELLED';
      }
    }

    breakdown[bucket] = (breakdown[bucket] || 0) + 1;
  }

  console.log('=== Shopify Orders Classification Breakdown (Last 30 Days) ===');
  console.table(breakdown);
}

debugOrderClassification().catch(console.error);

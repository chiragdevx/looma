import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

async function inspect372Unfulfilled() {
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'all_time' });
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

  const unmatchedByMonth = {};
  for (const o of shopifyOrders) {
    const cleanId = String(o.shopify_order_id || '').trim().replace(/^#/, '');
    const srRows = srByOrderKey.get(cleanId) || [];
    if (srRows.length === 0) {
      const month = String(o.date || '').slice(0, 7);
      unmatchedByMonth[month] = (unmatchedByMonth[month] || 0) + 1;
    }
  }

  console.log('=== Unmatched Shopify Orders by Month (No Shiprocket record) ===');
  console.table(unmatchedByMonth);
}

inspect372Unfulfilled().catch(console.error);

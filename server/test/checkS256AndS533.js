import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';

async function checkS256AndS533() {
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });
  const shopifyOrders = await queryAllAsync(`
    SELECT shopify_order_id, sku, payment_gateway, date, tags, financial_status, fulfillment_status
    FROM shopify_orders
    WHERE tenant_id = 'buddhaji' AND date >= ? AND date <= ? AND (sku LIKE '%S256%' OR sku LIKE '%S533%')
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

  for (const o of shopifyOrders) {
    const cleanId = String(o.shopify_order_id || '').trim().replace(/^#/, '');
    const srRows = srByOrderKey.get(cleanId) || [];
    const realSrRows = srRows.filter(r => {
      const awb = String(r.awb_code || '');
      return !awb.startsWith('AWB-') && !awb.startsWith('PENDING_') && !awb.startsWith('SR_');
    });
    const candidateRows = realSrRows.length > 0 ? realSrRows : srRows;

    let orderStatus = 'NEW';
    const finStatus = String(o.financial_status || '').toLowerCase();
    const tagsStr = String(o.tags || '').toLowerCase();
    const isVoidedOrRefunded = finStatus === 'voided' || finStatus === 'refunded' || tagsStr.includes('order canceled') || tagsStr.includes('order cancelled') || tagsStr.includes('canceled') || tagsStr.includes('cancelled');

    if (candidateRows.length > 0) {
      const buckets = candidateRows.map(r => classifyShiprocketShipmentStatus(r.status, r.raw_status, r.status_code, r.awb_code));
      if (buckets.includes('DELIVERED')) orderStatus = 'DELIVERED';
      else if (buckets.includes('FINAL_RTO')) orderStatus = 'FINAL_RTO';
      else if (buckets.includes('ACTIVE_RTO')) orderStatus = 'ACTIVE_RTO';
      else if (buckets.includes('ACTIVE_NDR')) orderStatus = 'ACTIVE_NDR';
      else if (buckets.includes('IN_TRANSIT')) orderStatus = 'IN_TRANSIT';
      else if (buckets.includes('CANCELLED') || isVoidedOrRefunded) orderStatus = 'CANCELLED';
      else if (buckets.includes('PICKUP_PENDING')) orderStatus = 'PICKUP_PENDING';
      else orderStatus = 'NEW';
    } else {
      const ful = String(o.fulfillment_status || '').toLowerCase();
      if (isVoidedOrRefunded || ful === 'cancelled') orderStatus = 'CANCELLED';
      else orderStatus = 'NEW';
    }

    if (orderStatus === 'NEW') {
      console.log('Unfulfilled order:', {
        orderId: o.shopify_order_id,
        sku: o.sku,
        date: o.date,
        financialStatus: o.financial_status,
        fulfillmentStatus: o.fulfillment_status,
        tags: o.tags,
        srRows: candidateRows.map(r => ({ status: r.status, raw_status: r.raw_status, awb: r.awb_code }))
      });
    }
  }
}

checkS256AndS533().catch(console.error);

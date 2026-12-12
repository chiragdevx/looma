import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';

async function deepShopifyMatch() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  // Query Shiprocket ledgers for buddhaji in date range
  const srRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE tenant_id = $1 AND order_date >= $2 AND order_date <= $3
  `, [tenantId, startDate, endDate]);

  const scopedSr = srRows.filter(r => matchesLogisticsScope(r, scope));
  console.log(`Scoped Shiprocket Rows for buddhaji: ${scopedSr.length}`);

  const srByOrderKey = new Map();
  for (const l of scopedSr) {
    const rawKeyCh = String(l.channel_order_id || '').trim().replace(/^#/, '');
    const rawKeyOrd = String(l.order_id || '').trim().replace(/^#/, '');
    const keys = [rawKeyCh, rawKeyOrd].filter(Boolean);
    for (const k of keys) {
      if (!srByOrderKey.has(k)) srByOrderKey.set(k, []);
      srByOrderKey.get(k).push(l);
    }
  }

  // Query Shopify orders for buddhaji in date range
  const shopifyRows = await queryAllAsync(`
    SELECT shopify_order_id, sku, payment_gateway, date, tags, total_gmv 
    FROM shopify_orders 
    WHERE tenant_id = $1 AND date >= $2 AND date <= $3
  `, [tenantId, startDate, endDate]);

  console.log(`Shopify order rows for buddhaji: ${shopifyRows.length}`);

  const distinctShopify = new Map(); // cleanId -> order
  for (const o of shopifyRows) {
    const cleanId = String(o.shopify_order_id || '').trim().replace(/^#/, '');
    if (!cleanId) continue;
    if (!distinctShopify.has(cleanId)) distinctShopify.set(cleanId, o);
  }
  console.log(`Distinct Shopify Commercial Order IDs for buddhaji: ${distinctShopify.size}`);

  const matched = [];
  const unfulfilled = [];

  for (const [cleanId, ord] of distinctShopify.entries()) {
    const matchedSr = srByOrderKey.get(cleanId) || [];
    if (matchedSr.length > 0) {
      matched.push({ cleanId, ord, matchedSr });
    } else {
      unfulfilled.push({ cleanId, ord });
    }
  }

  console.log(`Matched with Shiprocket: ${matched.length}`);
  console.log(`Unfulfilled count: ${unfulfilled.length}`);

  console.log('\n=== ALL UNFULFILLED ORDERS (Count: ' + unfulfilled.length + ') ===');
  console.table(unfulfilled.map(u => ({
    orderId: u.cleanId,
    sku: u.ord.sku,
    date: u.ord.date,
    gateway: u.ord.payment_gateway,
    tags: u.ord.tags
  })));

  // Let's search each unfulfilled order in the entire Shiprocket ledger (regardless of date)
  console.log('\nChecking if unfulfilled orders exist in Shiprocket with different order_date:');
  const foundOtherDates = [];
  const genuinelyNotFound = [];

  for (const u of unfulfilled) {
    const found = await queryAllAsync(`
      SELECT awb_code, order_id, channel_order_id, channel_id, pickup_location, status, raw_status, order_date 
      FROM shiprocket_ledger 
      WHERE (channel_order_id LIKE $1 OR order_id LIKE $1) AND tenant_id = $2
    `, [`%${u.cleanId}%`, tenantId]);
    if (found.length > 0) {
      foundOtherDates.push({ orderId: u.cleanId, shopifyDate: u.ord.date, srRows: found });
    } else {
      genuinelyNotFound.push(u);
    }
  }

  console.log(`Unfulfilled orders found in Shiprocket with different date/channel: ${foundOtherDates.length}`);
  if (foundOtherDates.length > 0) {
    console.table(foundOtherDates.map(f => ({
      orderId: f.orderId,
      shopifyDate: f.shopifyDate,
      srDate: f.srRows[0].order_date,
      srChannel: f.srRows[0].channel_id,
      srStatus: f.srRows[0].status,
      srRaw: f.srRows[0].raw_status
    })));
  }

  console.log(`Genuinely unfulfilled / pre-dispatch in Shiprocket (New Orders): ${genuinelyNotFound.length}`);
  console.table(genuinelyNotFound.map(g => ({
    orderId: g.cleanId,
    sku: g.ord.sku,
    date: g.ord.date,
    gateway: g.ord.payment_gateway
  })));

  process.exit(0);
}

deepShopifyMatch().catch(console.error);

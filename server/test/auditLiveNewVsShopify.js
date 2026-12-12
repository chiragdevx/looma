import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

const normalizeOrderKey = (id) => String(id || '').trim().replace(/^#/, '');

async function auditLiveNewOrders() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  console.log('================================================================');
  console.log('AUDITING LIVE SHIPROCKET "ORDERS → NEW" VS SHOPIFY ORDERS');
  console.log('================================================================\n');

  const token = await getShiprocketAuthToken(tenantId);

  // Fetch all orders with status = 'NEW' from live Shiprocket API
  let page = 1;
  let allLiveNew = [];
  while (page <= 3) {
    const res = await fetch(`https://apiv2.shiprocket.in/v1/external/orders?filter_by=NEW&page=${page}&per_page=50`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) break;
    const data = await res.json();
    const list = data.data || [];
    if (list.length === 0) break;
    allLiveNew.push(...list);
    if (list.length < 50) break;
    page++;
  }

  console.log(`Total Live Shiprocket Orders with status = 'NEW': ${allLiveNew.length}`);

  // Group live new orders by channel & pickup location
  const byChannel = new Map();
  for (const o of allLiveNew) {
    const key = `channel_id: '${o.channel_id}', channel_name: '${o.channel_name}', pickup: '${o.pickup_location}'`;
    byChannel.set(key, (byChannel.get(key) || 0) + 1);
  }
  console.log('\n--- Live New Orders by Channel & Pickup ---');
  for (const [k, count] of byChannel.entries()) {
    console.log(`  ${k} => ${count}`);
  }

  // Filter in-scope live new orders
  const inScopeLiveNew = allLiveNew.filter(o => matchesLogisticsScope({
    channel_id: String(o.channel_id),
    channel_name: o.channel_name,
    pickup_location: o.pickup_location,
    pickup_location_id: ''
  }, scope));

  console.log(`\nTotal In-Scope Live New Orders (Shopify_9 + CUSTOM, warehouse): ${inScopeLiveNew.length}`);

  // Compare each in-scope live new order against shopify_orders in DB
  const dbShopifyOrders = await queryAllAsync(`
    SELECT shopify_order_id, date, sku, product_name, payment_gateway, total_gmv
    FROM shopify_orders
    WHERE tenant_id = $1
  `, [tenantId]);

  const shopifyOrderMap = new Map();
  for (const o of dbShopifyOrders) {
    const k = normalizeOrderKey(o.shopify_order_id);
    shopifyOrderMap.set(k, o);
  }

  // Check how many in-scope live new orders exist in shopify_orders
  let inShopify = 0;
  let missingFromShopify = 0;
  const missingFromShopifyList = [];
  const inShopifyList = [];

  for (const o of inScopeLiveNew) {
    const k = normalizeOrderKey(o.channel_order_id);
    if (shopifyOrderMap.has(k)) {
      inShopify++;
      inShopifyList.push({ channel_order_id: o.channel_order_id, date: o.created_at, shopifyOrder: shopifyOrderMap.get(k) });
    } else {
      missingFromShopify++;
      missingFromShopifyList.push({ id: o.id, channel_order_id: o.channel_order_id, channel: o.channel_name, date: o.created_at });
    }
  }

  console.log(`  In-Scope Live New Orders present in shopify_orders table: ${inShopify}`);
  console.log(`  In-Scope Live New Orders MISSING from shopify_orders table: ${missingFromShopify}`);
  if (missingFromShopifyList.length > 0) {
    console.log('Sample missing from shopify_orders:', missingFromShopifyList.slice(0, 10));
  }
  if (inShopifyList.length > 0) {
    console.log('Sample present in shopify_orders:', inShopifyList.slice(0, 5));
  }

  process.exit(0);
}

auditLiveNewOrders().catch(console.error);

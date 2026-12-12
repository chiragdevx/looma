import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

const normalizeOrderKey = (id) => String(id || '').trim().replace(/^#/, '');

async function checkSync() {
  const token = await getShiprocketAuthToken('buddhaji');
  const scope = await getLogisticsScope('buddhaji', 'shiprocket');

  let page = 1;
  const inScopeTrulyNew = [];

  while (page <= 20) {
    const res = await fetch(`https://apiv2.shiprocket.in/v1/external/orders?page=${page}&per_page=50`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) break;
    const json = await res.json();
    const data = json.data || [];
    if (data.length === 0) break;

    for (const o of data) {
      const isNew = String(o.status || '').toUpperCase() === 'NEW' || Number(o.status_code) === 1;
      if (isNew) {
        if (matchesLogisticsScope({
          channel_id: String(o.channel_id),
          channel_name: o.channel_name,
          pickup_location: o.pickup_location,
          pickup_location_id: ''
        }, scope)) {
          inScopeTrulyNew.push(o);
        }
      }
    }
    if (data.length < 50) break;
    page++;
  }

  console.log(`Total In-Scope Truly NEW Orders in Live Shiprocket: ${inScopeTrulyNew.length}`);

  // Check how many exist in local shopify_orders
  const allShopifyRows = await queryAllAsync(`SELECT shopify_order_id, date, sku, product_name FROM shopify_orders WHERE tenant_id = 'buddhaji'`);
  const shopifyMap = new Map();
  for (const s of allShopifyRows) {
    shopifyMap.set(normalizeOrderKey(s.shopify_order_id), s);
  }

  // Check how many exist in local shiprocket_ledger
  const allLedgerRows = await queryAllAsync(`SELECT order_id, channel_order_id, status, raw_status FROM shiprocket_ledger WHERE tenant_id = 'buddhaji'`);
  const ledgerMap = new Map();
  for (const l of allLedgerRows) {
    const k1 = normalizeOrderKey(l.channel_order_id);
    const k2 = normalizeOrderKey(l.order_id);
    if (k1) ledgerMap.set(k1, l);
    if (k2) ledgerMap.set(k2, l);
  }

  let inShopifyDb = 0;
  let inLedgerDb = 0;
  const missingFromShopify = [];
  const inShopifyList = [];

  for (const o of inScopeTrulyNew) {
    const k = normalizeOrderKey(o.channel_order_id);
    const hasShopify = shopifyMap.has(k);
    const hasLedger = ledgerMap.has(k) || ledgerMap.has(String(o.id));

    if (hasShopify) {
      inShopifyDb++;
      inShopifyList.push({ k, shopifyDate: shopifyMap.get(k).date, srCreatedAt: o.created_at });
    } else {
      missingFromShopify.push({ k, id: o.id, channelId: o.channel_id, channelName: o.channel_name, createdAt: o.created_at });
    }

    if (hasLedger) inLedgerDb++;
  }

  console.log(`In-Scope Truly NEW orders present in local shopify_orders: ${inShopifyDb} / ${inScopeTrulyNew.length}`);
  console.log(`In-Scope Truly NEW orders present in local shiprocket_ledger: ${inLedgerDb} / ${inScopeTrulyNew.length}`);
  console.log(`In-Scope Truly NEW orders MISSING from local shopify_orders: ${missingFromShopify.length}`);

  if (missingFromShopify.length > 0) {
    console.log('\nSample Truly NEW Orders missing from local shopify_orders:', missingFromShopify.slice(0, 10));
  }
  if (inShopifyList.length > 0) {
    console.log('\nTruly NEW Orders present in local shopify_orders:', inShopifyList);
  }

  process.exit(0);
}

checkSync().catch(console.error);

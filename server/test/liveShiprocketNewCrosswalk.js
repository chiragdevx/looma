import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

const normalizeOrderKey = (id) => String(id || '').trim().replace(/^#/, '');

async function runLiveCrosswalk() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  console.log('================================================================================');
  console.log('PHASE 1–4: LIVE SHIPROCKET "ORDERS → NEW" ↔ SHOPIFY COMMERCIAL ORDERS CROSSWALK');
  console.log('================================================================================\n');

  console.log('Active Scope:', JSON.stringify(scope, null, 2));

  const token = await getShiprocketAuthToken(tenantId);

  // 1. Fetch live New orders from Shiprocket (up to 6 pages)
  let page = 1;
  const allLiveNew = [];
  while (page <= 6) {
    const res = await fetch(`https://apiv2.shiprocket.in/v1/external/orders?filter_by=NEW&page=${page}&per_page=50`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) break;
    const json = await res.json();
    const data = json.data || [];
    if (data.length === 0) break;
    allLiveNew.push(...data);
    if (data.length < 50) break;
    page++;
  }

  console.log(`\nTotal Live Orders in Shiprocket under status = 'NEW': ${allLiveNew.length}`);

  // Filter for in-scope live New orders
  const inScopeLiveNew = allLiveNew.filter(o => matchesLogisticsScope({
    channel_id: String(o.channel_id),
    channel_name: o.channel_name,
    pickup_location: o.pickup_location,
    pickup_location_id: ''
  }, scope));

  console.log(`Total In-Scope Live New Orders: ${inScopeLiveNew.length}`);

  // Fetch all real Shopify orders in DB for Last 30 Days (2026-07-28 to 2026-08-27)
  const range30 = resolveCanonicalDateRange({ preset: 'last_30d', includeToday: true });
  console.log(`\nLast 30 Days Window: ${range30.startDate} to ${range30.endDate}`);

  const shopifyOrders30 = await queryAllAsync(`
    SELECT shopify_order_id, date, sku, product_name, payment_gateway, total_gmv, financial_status, fulfillment_status
    FROM shopify_orders
    WHERE tenant_id = $1
      AND date >= $2 AND date <= $3
  `, [tenantId, range30.startDate, range30.endDate]);

  const distinctShopify30 = new Map();
  for (const o of shopifyOrders30) {
    const k = normalizeOrderKey(o.shopify_order_id);
    if (!distinctShopify30.has(k)) {
      distinctShopify30.set(k, {
        orderId: k,
        rawId: o.shopify_order_id,
        date: o.date,
        paymentGateway: o.payment_gateway,
        totalGmv: o.total_gmv,
        financialStatus: o.financial_status,
        fulfillmentStatus: o.fulfillment_status,
        items: []
      });
    }
    distinctShopify30.get(k).items.push(o);
  }
  console.log(`Total Distinct Commercial Shopify Orders in Last 30 Days: ${distinctShopify30.size}`);

  // Fetch all Shiprocket Ledger rows in Last 30 Days
  const ledgerRows30 = await queryAllAsync(`
    SELECT id, awb_code, order_id, channel_order_id, sku, payment_mode, order_date, status, raw_status, channel_id, channel_name, pickup_location
    FROM shiprocket_ledger
    WHERE tenant_id = $1
      AND order_date >= $2 AND order_date <= $3
  `, [tenantId, range30.startDate, range30.endDate]);

  const inScopeLedger30 = ledgerRows30.filter(r => matchesLogisticsScope(r, scope));
  console.log(`Total Scoped Shiprocket Ledger Rows in Last 30 Days: ${inScopeLedger30.length}`);

  // Index ledger rows by order key
  const ledgerByOrderKey = new Map();
  for (const r of inScopeLedger30) {
    const k1 = normalizeOrderKey(r.channel_order_id);
    const k2 = normalizeOrderKey(r.order_id);
    for (const k of [k1, k2].filter(Boolean)) {
      if (!ledgerByOrderKey.has(k)) ledgerByOrderKey.set(k, []);
      ledgerByOrderKey.get(k).push(r);
    }
  }

  // Crosswalk Live New Orders against Shopify
  const liveNewWithShopifyMatch = [];
  const liveNewWithoutShopifyMatch = [];

  for (const o of inScopeLiveNew) {
    const k = normalizeOrderKey(o.channel_order_id);
    if (distinctShopify30.has(k)) {
      liveNewWithShopifyMatch.push({ liveOrder: o, shopifyOrder: distinctShopify30.get(k) });
    } else {
      liveNewWithoutShopifyMatch.push(o);
    }
  }

  console.log(`\n--- CROSSWALK RESULTS (Last 30 Days) ---`);
  console.log(`Category A: Live Shiprocket New MATCHED in Shopify 30d cohort: ${liveNewWithShopifyMatch.length}`);
  console.log(`Category B: Live Shiprocket New NOT in Shopify 30d cohort: ${liveNewWithoutShopifyMatch.length}`);

  // Let's inspect Category B: Why are they not in Shopify 30d cohort?
  // Is it because:
  // 1. Their creation date is outside Last 30 Days (older or today)?
  // 2. They belong to CUSTOM channel (not Shopify)?
  // 3. They are in shopify_orders on a different date?
  const catBByReason = {
    customChannel: 0,
    outside30dDate: 0,
    inShopifyOtherDate: 0,
    trulyMissingFromShopify: 0
  };

  // Fetch all shopify_orders all-time to check
  const allShopify = await queryAllAsync(`SELECT shopify_order_id, date FROM shopify_orders WHERE tenant_id = $1`, [tenantId]);
  const allShopifyMap = new Map();
  for (const s of allShopify) allShopifyMap.set(normalizeOrderKey(s.shopify_order_id), s.date);

  for (const o of liveNewWithoutShopifyMatch) {
    const k = normalizeOrderKey(o.channel_order_id);
    if (String(o.channel_id) === '6566908') {
      catBByReason.customChannel++;
    } else if (allShopifyMap.has(k)) {
      catBByReason.inShopifyOtherDate++;
    } else {
      catBByReason.trulyMissingFromShopify++;
    }
  }
  console.log('Category B Reasons Breakdown:', catBByReason);

  // Now inspect all Shopify 30d orders and their Shiprocket status
  const shopifyWithLiveNew = [];
  const shopifyWithAssignedShipment = [];
  const shopifyWithoutAnyShiprocket = [];

  for (const [k, sOrd] of distinctShopify30.entries()) {
    const lRows = ledgerByOrderKey.get(k) || [];
    if (lRows.length > 0) {
      const assigned = lRows.filter(r => {
        const raw = String(r.raw_status || '').toUpperCase();
        return raw !== 'NEW' && raw !== 'UNASSIGNED' && raw !== 'CANCELED';
      });
      if (assigned.length > 0) {
        shopifyWithAssignedShipment.push({ k, assignedCount: assigned.length, rawStatuses: assigned.map(r => r.raw_status) });
      } else {
        shopifyWithLiveNew.push(k);
      }
    } else {
      shopifyWithoutAnyShiprocket.push(sOrd);
    }
  }

  console.log(`\n--- SHOPIFY 30D ORDERS BREAKDOWN ---`);
  console.log(`Category C: Shopify Orders with Live/Ledger NEW status: ${shopifyWithLiveNew.length}`);
  console.log(`Category D: Shopify Orders with Assigned Shiprocket Shipment: ${shopifyWithAssignedShipment.length}`);
  console.log(`Category E: Shopify Orders with NO Shiprocket match at all: ${shopifyWithoutAnyShiprocket.length}`);

  if (shopifyWithoutAnyShiprocket.length > 0) {
    console.log('Sample Shopify Orders with NO Shiprocket match:', shopifyWithoutAnyShiprocket.map(o => ({
      orderId: o.orderId,
      date: o.date,
      financialStatus: o.financialStatus,
      fulfillmentStatus: o.fulfillmentStatus,
      paymentGateway: o.paymentGateway
    })));
  }

  process.exit(0);
}

runLiveCrosswalk().catch(console.error);

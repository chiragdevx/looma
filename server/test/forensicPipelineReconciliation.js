import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

const normalizeSku = s => String(s || '').trim().toUpperCase();

async function runForensicAudit() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  console.log('Active Scope:', JSON.stringify(scope, null, 2));

  // 1. Fetch Shiprocket ledger in range
  const allLedgers = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE (tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')
      AND order_date >= $2 AND order_date <= $3
  `, [tenantId, startDate, endDate]);

  const scopedLedgers = allLedgers.filter(l => matchesLogisticsScope(l, scope));
  console.log(`\nScoped Shiprocket Rows in date range (${startDate} to ${endDate}): ${scopedLedgers.length}`);

  // Distinct Shiprocket shipments, orders, AWBs
  const srShipments = new Map(); // shipment_id -> [rows]
  const srOrders = new Map(); // cleanOrderKey -> [rows]
  const srAwbs = new Map(); // awb_code -> row

  for (const l of scopedLedgers) {
    const rawKeyCh = String(l.channel_order_id || '').trim().replace(/^#/, '');
    const rawKeyOrd = String(l.order_id || '').trim().replace(/^#/, '');
    const key = rawKeyCh || rawKeyOrd;

    if (l.shipment_id) {
      if (!srShipments.has(l.shipment_id)) srShipments.set(l.shipment_id, []);
      srShipments.get(l.shipment_id).push(l);
    }
    if (key) {
      if (!srOrders.has(key)) srOrders.set(key, []);
      srOrders.get(key).push(l);
    }
    if (l.awb_code) {
      srAwbs.set(l.awb_code, l);
    }
  }

  console.log(`Distinct Scoped Shipments: ${srShipments.size}`);
  console.log(`Distinct Scoped Orders in Shiprocket: ${srOrders.size}`);
  console.log(`Distinct Scoped AWBs: ${srAwbs.size}`);

  // 2. Classify each distinct shipment in Shiprocket
  const shipmentBuckets = {
    READY_TO_SHIP: 0,
    PICKUP_PENDING: 0,
    IN_TRANSIT: 0,
    DELIVERED: 0,
    ACTIVE_NDR: 0,
    RTO: 0,
    OTHER_EXCEPTION: 0,
    NEW: 0,
    CANCELLED: 0
  };

  const shipmentDetails = [];

  for (const [shipmentId, rows] of srShipments.entries()) {
    const primary = rows[0];
    const rawStatus = String(primary.raw_status || '').trim();
    const status = String(primary.status || '').trim();
    const bucket = classifyShiprocketShipmentStatus(status, rawStatus);

    // Shiprocket operational buckets mapping:
    // - Ready to Ship: Code 44 / MANIFESTED
    // - Pickup Pending: Codes 3, 4, 8, 11, 38, 41, 42, 46 (or raw Awaiting Pickup / Pickup Queued)
    // - In Transit: Codes 6, 18, 19, 20, 39
    // - Delivered: Code 7 / DELIVERED
    // - NDR: Code 12, 21 / UNDELIVERED / ACTIVE_NDR
    // - RTO: Codes 9, 10, 17, 40, 46, RTO Delivered, RTO in Transit
    // - Other: Codes 15, 22 Damaged/Lost/Disposed

    shipmentDetails.push({
      shipmentId,
      orderKey: primary.channel_order_id || primary.order_id,
      awb: primary.awb_code,
      status,
      rawStatus,
      bucket
    });

    if (bucket === CANONICAL_SHIPMENT_STATUS.DELIVERED) shipmentBuckets.DELIVERED++;
    else if (bucket === CANONICAL_SHIPMENT_STATUS.FINAL_RTO || bucket === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) shipmentBuckets.RTO++;
    else if (bucket === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) shipmentBuckets.ACTIVE_NDR++;
    else if (bucket === CANONICAL_SHIPMENT_STATUS.IN_TRANSIT) shipmentBuckets.IN_TRANSIT++;
    else if (bucket === CANONICAL_SHIPMENT_STATUS.NEW) shipmentBuckets.NEW++;
    else if (bucket === CANONICAL_SHIPMENT_STATUS.EXCEPTION) shipmentBuckets.OTHER_EXCEPTION++;
    else if (bucket === CANONICAL_SHIPMENT_STATUS.CANCELLED) shipmentBuckets.CANCELLED++;
  }

  console.log('\nShiprocket Scoped Shipment Grain Classification:');
  console.table(shipmentBuckets);

  // 3. Inspect Shopify Orders in range
  const shopifyOrders = await queryAllAsync(`
    SELECT shopify_order_id, sku, payment_gateway, date, tags, total_gmv 
    FROM shopify_orders 
    WHERE (tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')
      AND date >= $2 AND date <= $3
  `, [tenantId, startDate, endDate]);

  console.log(`\nTotal Shopify Order rows in date range: ${shopifyOrders.length}`);
  
  // Deduplicate Shopify orders by order ID and SKU
  const distinctShopifyOrders = new Map(); // cleanId -> orderObj
  for (const o of shopifyOrders) {
    const rawId = String(o.shopify_order_id || '').trim();
    const cleanId = rawId.replace(/^#/, '').trim();
    if (!cleanId) continue;
    if (!distinctShopifyOrders.has(cleanId)) {
      distinctShopifyOrders.set(cleanId, o);
    }
  }
  console.log(`Distinct Shopify Commercial Order IDs: ${distinctShopifyOrders.size}`);

  // 4. Match Shopify orders against Shiprocket
  const matchedShopify = [];
  const unfulfilledShopify = [];

  for (const [cleanId, ord] of distinctShopifyOrders.entries()) {
    const srRows = srOrders.get(cleanId) || [];
    if (srRows.length > 0) {
      matchedShopify.push({ cleanId, ord, srRows });
    } else {
      unfulfilledShopify.push({ cleanId, ord });
    }
  }

  console.log(`Matched with Shiprocket: ${matchedShopify.length}`);
  console.log(`Unfulfilled (no Shiprocket record in scope/range): ${unfulfilledShopify.length}`);

  // 5. Inspect the Unfulfilled Shopify orders!
  console.log('\n=== UNFULFILLED SHOPIFY ORDERS (Sample of 15) ===');
  console.table(unfulfilledShopify.slice(0, 15).map(u => ({
    orderId: u.cleanId,
    sku: u.ord.sku,
    date: u.ord.date,
    gateway: u.ord.payment_gateway,
    tags: u.ord.tags
  })));

  // Check if any of these "unfulfilled" orders actually exist in shiprocket_ledger with a different date, different channel, or unassigned status
  console.log('\nChecking if unfulfilled orders exist elsewhere in shiprocket_ledger:');
  for (const u of unfulfilledShopify.slice(0, 15)) {
    const foundAny = await queryAllAsync(`
      SELECT awb_code, order_id, channel_order_id, channel_id, channel_name, pickup_location, status, raw_status, order_date 
      FROM shiprocket_ledger 
      WHERE (channel_order_id LIKE $1 OR order_id LIKE $1)
    `, [`%${u.cleanId}%`]);
    console.log(`Order ${u.cleanId} (Shopify date: ${u.ord.date}): ${foundAny.length} rows found in shiprocket_ledger:`, foundAny);
  }

  process.exit(0);
}

runForensicAudit().catch(e => { console.error(e); process.exit(1); });

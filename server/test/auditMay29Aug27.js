import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function auditDateRange() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  // 1. Check all rows in shiprocket_ledger between 2026-05-29 and 2026-08-27
  const allLedgers = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE (tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')
      AND order_date >= $2 AND order_date <= $3
  `, [tenantId, startDate, endDate]);

  console.log(`\n======================================================`);
  console.log(`TOTAL ROWS IN SHIPROCKET_LEDGER (${startDate} to ${endDate}): ${allLedgers.length}`);

  // Breakdown by channel
  const byChannel = {};
  for (const l of allLedgers) {
    const ch = `${l.channel_id} | ${l.channel_name}`;
    if (!byChannel[ch]) byChannel[ch] = { rows: 0, distinctShipments: new Set(), distinctOrders: new Set(), distinctAwbs: new Set() };
    byChannel[ch].rows++;
    if (l.shipment_id) byChannel[ch].distinctShipments.add(l.shipment_id);
    if (l.order_id) byChannel[ch].distinctOrders.add(l.order_id);
    if (l.awb_code) byChannel[ch].distinctAwbs.add(l.awb_code);
  }
  console.log('\nBreakdown by channel for May 29 – Aug 27:');
  const channelTable = Object.entries(byChannel).map(([k, v]) => ({
    channel: k,
    rows: v.rows,
    distinctShipments: v.distinctShipments.size,
    distinctOrders: v.distinctOrders.size,
    distinctAwbs: v.distinctAwbs.size
  }));
  console.table(channelTable);

  // Breakdown by pickup location
  const byPickup = {};
  for (const l of allLedgers) {
    const pk = `${l.pickup_location} | ${l.pickup_location_id}`;
    if (!byPickup[pk]) byPickup[pk] = { rows: 0, distinctShipments: new Set(), distinctOrders: new Set() };
    byPickup[pk].rows++;
    if (l.shipment_id) byPickup[pk].distinctShipments.add(l.shipment_id);
    if (l.order_id) byPickup[pk].distinctOrders.add(l.order_id);
  }
  console.log('\nBreakdown by pickup location for May 29 – Aug 27:');
  const pickupTable = Object.entries(byPickup).map(([k, v]) => ({
    pickup: k,
    rows: v.rows,
    distinctShipments: v.distinctShipments.size,
    distinctOrders: v.distinctOrders.size
  }));
  console.table(pickupTable);

  // Status breakdown for Shopify_9 (10743985) only
  const shopify9Rows = allLedgers.filter(l => String(l.channel_id) === '10743985');
  console.log(`\nShopify_9 rows: ${shopify9Rows.length}`);

  // Canonical classification counts for Shopify_9
  const bucketCounts = {};
  for (const l of shopify9Rows) {
    const b = classifyShiprocketShipmentStatus(l.status, l.raw_status);
    bucketCounts[b] = (bucketCounts[b] || 0) + 1;
  }
  console.log('\nCanonical Bucket counts for Shopify_9 (row grain):');
  console.table(bucketCounts);

  // Check Shopify Orders columns
  const orderCols = await queryAllAsync("SELECT column_name FROM information_schema.columns WHERE table_name = 'shopify_orders'");
  console.log('Columns in shopify_orders:', orderCols.map(c => c.column_name));

  // Query shopify_orders with created_at or order_number or whatever date column exists
  const shopifyOrders = await queryAllAsync(`
    SELECT * FROM shopify_orders 
    WHERE (tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')
      AND created_at >= $2 AND created_at <= $3
  `, [tenantId, startDate + 'T00:00:00.000Z', endDate + 'T23:59:59.999Z']);
  console.log(`\nTotal Shopify Orders in date range (${startDate} to ${endDate}): ${shopifyOrders.length}`);
  const distinctShopifyOrderIds = new Set(shopifyOrders.map(o => o.order_id || o.order_number || o.id));
  console.log(`Distinct Shopify Order IDs: ${distinctShopifyOrderIds.size}`);

  process.exit(0);
}

auditDateRange().catch(e => { console.error(e); process.exit(1); });

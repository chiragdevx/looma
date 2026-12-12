import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

const normalizeOrderKey = (id) => String(id || '').trim().replace(/^#/, '');

async function inspectClassificationOf54() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  const range30 = resolveCanonicalDateRange({ preset: 'last_30d', includeToday: true });

  console.log(`Inspecting Last 30 Days: ${range30.startDate} to ${range30.endDate}`);

  // Fetch the 54 NEW orders
  const newOrders54 = [
    'B26395906J', 'B26395806J', 'B26395706J', 'B26395606J', 'B26395506J',
    'B26395406J', 'B26395306J', 'B26395206J', 'B26395106J', 'B26395006J',
    'B26394906J', 'B26394806J', 'B26394706J', 'B26394606J', 'B26394506J',
    'B26394406J', 'B26394306J', 'B26394206J', 'B26394106J', 'B26394006J',
    'B26393906J', 'B26393806J', 'B26393706J', 'B26393606J', 'B26393506J',
    'B26393406J', 'B26393306J', 'B26393206J', 'B26393106J', 'B26393006J',
    'B26392906J', 'B26392806J', 'B26392706J', 'B26392606J', 'B26392506J',
    'B26392406J', 'B26392306J', 'B26392206J', 'B26392106J', 'B26392006J',
    'B26391906J', 'B26391806J', 'B26391706J', 'B26391606J', 'B26391506J',
    'B26391406J', 'B26391306J', 'B26391206J', 'B26391106J', 'B26391006J',
    'B26390906J', 'B26390806J', 'B26390706J', 'B26349206J'
  ];

  // Inspect their rows in shopify_orders
  const sRows = await queryAllAsync(`
    SELECT shopify_order_id, date, sku, product_name
    FROM shopify_orders
    WHERE tenant_id = $1
      AND shopify_order_id = ANY($2)
  `, [tenantId, newOrders54.map(id => `#${id}`)]);

  console.log(`Found in shopify_orders: ${sRows.length} rows for the 54 order IDs.`);

  // Inspect their rows in shiprocket_ledger
  const lRows = await queryAllAsync(`
    SELECT order_id, channel_order_id, status, raw_status, channel_id, pickup_location, awb_code
    FROM shiprocket_ledger
    WHERE tenant_id = $1
      AND (channel_order_id = ANY($2) OR order_id = ANY($3))
  `, [tenantId, newOrders54, newOrders54]);

  console.log(`Found in shiprocket_ledger: ${lRows.length} rows for the 54 order IDs.`);
  console.log('Sample ledger rows for NEW orders:', lRows.slice(0, 10));

  // Check what status they have in shiprocket_ledger
  const statusCounts = {};
  for (const r of lRows) {
    statusCounts[`status:${r.status}, raw:${r.raw_status}`] = (statusCounts[`status:${r.status}, raw:${r.raw_status}`] || 0) + 1;
  }
  console.log('Status counts in shiprocket_ledger for these 54 orders:', JSON.stringify(statusCounts, null, 2));

  process.exit(0);
}

inspectClassificationOf54().catch(console.error);

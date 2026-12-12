import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function testWithCustomChannel() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  // Query Shiprocket ledgers for both 10743985 and 6566908 with pickup_location = 'warehouse' or null
  const srRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE (tenant_id = $1 OR tenant_id IS NULL) 
      AND order_date >= $2 AND order_date <= $3
      AND (channel_id IN ('10743985', '6566908'))
      AND (pickup_location IS NULL OR pickup_location = '' OR pickup_location = 'warehouse')
  `, [tenantId, startDate, endDate]);

  console.log(`Scoped Rows (Shopify_9 + CUSTOM, warehouse pickup): ${srRows.length}`);

  const shipmentMap = new Map();
  for (const s of srRows) {
    const key = s.shipment_id || s.awb_code || s.order_id;
    if (!shipmentMap.has(key)) shipmentMap.set(key, s);
  }
  console.log(`Total Distinct Scoped Shipments: ${shipmentMap.size}`);

  const categories = {
    NEW_UNASSIGNED: [],
    READY_TO_SHIP: [],
    PICKUP_PENDING: [],
    IN_TRANSIT: [],
    DELIVERED: [],
    NDR: [],
    RTO_LIFECYCLE: [],
    OTHER_EXCEPTION: [],
    CANCELLED: []
  };

  for (const [key, s] of shipmentMap.entries()) {
    const raw = String(s.raw_status || '').trim().toUpperCase();
    const st = String(s.status || '').trim().toUpperCase();

    const isRto = raw === '10' || raw.includes('RTO') || st.includes('RTO') || (s.eventual_outcome === 'FINAL_RTO' && (raw === '17' || raw === '18' || raw === '9'));
    const isDelivered = (raw === '7' || st === 'DELIVERED' || raw === 'DELIVERED') && !isRto;
    const isNdr = (raw === '12' || raw === '21' || raw === 'UNDELIVERED' || st === 'ACTIVE_NDR') && !isRto && !isDelivered;
    const isException = (raw === '13' || raw === '14' || raw === '15' || raw === '22' || st.includes('LOST') || st.includes('DAMAGE') || st.includes('EXCEPTION')) && !isRto && !isDelivered;
    const isCancelled = (raw === 'CANCELED' || raw === 'CANCELLED' || st.includes('CANCEL') || raw === '16') && !isRto && !isDelivered;
    const isNew = raw === 'NEW' || (st === 'AWAITING_DISPATCH' && (raw === 'NEW' || !s.awb_code || s.awb_code.startsWith('AWB-') || s.awb_code.startsWith('PENDING_')));
    const isPickupPending = (raw === '3' || raw === '4' || raw === '8' || raw === '11') && !isRto && !isDelivered && !isNew;

    if (isNew) {
      categories.NEW_UNASSIGNED.push(s);
    } else if (isDelivered) {
      categories.DELIVERED.push(s);
    } else if (isRto) {
      categories.RTO_LIFECYCLE.push(s);
    } else if (isNdr) {
      categories.NDR.push(s);
    } else if (isException) {
      categories.OTHER_EXCEPTION.push(s);
    } else if (isCancelled) {
      categories.CANCELLED.push(s);
    } else if (isPickupPending) {
      categories.PICKUP_PENDING.push(s);
    } else {
      categories.IN_TRANSIT.push(s);
    }
  }

  console.log('\n=== RECONSTRUCTED SHIPROCKET OPERATIONAL (Shopify_9 + CUSTOM) ===');
  console.log(`Pre-Dispatch / New Orders: ${categories.NEW_UNASSIGNED.length} (Shiprocket screenshot: 39 New)`);
  console.log(`Assigned Forward Shipments Breakdown:`);
  console.log(`  - Ready To Ship: ${categories.READY_TO_SHIP.length} (Shiprocket screenshot: 0)`);
  console.log(`  - Pickup Pending: ${categories.PICKUP_PENDING.length} (Shiprocket screenshot: 18)`);
  console.log(`  - In Transit: ${categories.IN_TRANSIT.length} (Shiprocket screenshot: 156)`);
  console.log(`  - Delivered: ${categories.DELIVERED.length} (Shiprocket screenshot: 1,730)`);
  console.log(`  - NDR: ${categories.NDR.length} (Shiprocket screenshot: 19)`);
  console.log(`  - RTO Lifecycle: ${categories.RTO_LIFECYCLE.length} (Shiprocket screenshot: 460)`);
  console.log(`  - Other / Exception: ${categories.OTHER_EXCEPTION.length} (Shiprocket screenshot: 3)`);
  console.log(`  - Cancelled: ${categories.CANCELLED.length}`);

  const totalAssigned = categories.READY_TO_SHIP.length + 
                        categories.PICKUP_PENDING.length + 
                        categories.IN_TRANSIT.length + 
                        categories.DELIVERED.length + 
                        categories.NDR.length + 
                        categories.RTO_LIFECYCLE.length + 
                        categories.OTHER_EXCEPTION.length;

  console.log(`\n>>> TOTAL ASSIGNED SHIPMENTS: ${totalAssigned} (Shiprocket Screenshot: 2,386) <<<`);

  process.exit(0);
}

testWithCustomChannel().catch(console.error);

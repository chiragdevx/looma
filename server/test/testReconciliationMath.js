import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function testReconciliationMath() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  // Query Shiprocket ledgers for buddhaji in date range
  const srRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE (tenant_id = $1 OR tenant_id IS NULL) AND order_date >= $2 AND order_date <= $3
  `, [tenantId, startDate, endDate]);

  const scopedSr = srRows.filter(l => matchesLogisticsScope(l, scope));
  console.log(`Total Scoped Rows: ${scopedSr.length}`);

  // Deduplicate by shipment_id / awb_code to get distinct assigned shipments
  const shipmentMap = new Map();
  for (const s of scopedSr) {
    const key = s.shipment_id || s.awb_code || s.order_id;
    if (!shipmentMap.has(key)) shipmentMap.set(key, s);
  }
  console.log(`Total Distinct Scoped Shipments: ${shipmentMap.size}`);

  // Let's categorize every distinct shipment by Shiprocket Operational Rules:
  // 1. Ready To Ship: 0
  // 2. Pickup Pending: raw_status in (3, 4, 8, 11) or status 'PICKUP'
  // 3. In Transit: raw_status in (6, 18, 19, 20, 24, 38, 39, 41, 42, 43, 46, SELF FULFILLED) without RTO
  // 4. Delivered: raw_status 7 / DELIVERED
  // 5. NDR: raw_status 12, 21 / UNDELIVERED
  // 6. RTO: raw_status 10 (RTO Delivered) OR raw_status 9, 17, 18 (RTO In Transit) OR has RTO in label
  // 7. Other: raw_status 13, 14, 15, 22 (Damaged/Lost/Exception)
  // 8. New (Pre-dispatch, unassigned): raw_status 'NEW'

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

  console.log('\n=== RECONSTRUCTED SHIPROCKET OPERATIONAL CATEGORIES ===');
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

testReconciliationMath().catch(console.error);

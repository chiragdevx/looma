import 'dotenv/config';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { normalizeRawDateToIso } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { getShiprocketNewOrders } from '../services/shiprocketDirectService.js';

async function testSnapshot() {
  const tenantId = 'buddhaji';
  const startDate = '2026-07-29';
  const endDate = '2026-08-27';

  console.log('================================================================');
  console.log(`TESTING LIVE SHIPROCKET OPERATIONAL SNAPSHOT [${startDate} to ${endDate}]`);
  console.log('================================================================\n');

  const token = await getShiprocketAuthToken(tenantId);
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  // 1. Fetch live NEW orders
  const newOrdersResult = await getShiprocketNewOrders({
    tenantId,
    startDate,
    endDate
  });
  console.log(`1. Live In-Scope NEW Orders: ${newOrdersResult.inScopeNewCount}`);

  // 2. Fetch live /shipments with full pagination
  let page = 1;
  const perPage = 100;
  let totalRawRows = 0;
  const distinctShipments = new Map();
  const distinctOrders = new Set();
  const distinctAwbs = new Set();

  const counts = {
    pickupPending: 0,
    inTransit: 0,
    ndr: 0,
    delivered: 0,
    rto: 0,
    other: 0,
    assignedShipmentsTotal: 0
  };

  while (true) {
    const url = `https://apiv2.shiprocket.in/v1/external/shipments?page=${page}&per_page=${perPage}&from=${startDate}&to=${endDate}`;
    const res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!res.ok) {
      console.warn(`Page ${page} failed with status: ${res.status}`);
      break;
    }

    const json = await res.json();
    const data = json.data || [];
    if (data.length === 0) break;

    totalRawRows += data.length;

    for (const s of data) {
      // 1. Scope filter
      const inScope = matchesLogisticsScope({
        channel_id: String(s.channel_id || ''),
        channel_name: s.channel_name || '',
        pickup_location: s.pickup_location || '',
        pickup_location_id: ''
      }, scope);

      if (!inScope) continue;

      // 2. Date filter
      const rawDate = s.created_at || s.order_date || s.assigned_date_time || '';
      const isoDate = normalizeRawDateToIso(rawDate);
      if (startDate && isoDate && isoDate < startDate) continue;
      if (endDate && isoDate && isoDate > endDate) continue;

      const shipmentId = String(s.id || s.shipment_id || '');
      const awb = String(s.awb || s.awb_code || '').trim();
      const orderId = String(s.channel_order_id || s.order_id || '').trim();

      // Deduplicate by shipmentId or awb
      const key = shipmentId || awb || orderId;
      if (key && !distinctShipments.has(key)) {
        distinctShipments.set(key, s);
        if (orderId) distinctOrders.add(orderId);
        if (awb) distinctAwbs.add(awb);

        // Classify shipment
        const st = String(s.status || s.current_status || '').trim().toUpperCase();
        const code = Number(s.status_code);
        const classified = classifyShiprocketShipmentStatus(st, s.status, code, awb);

        counts.assignedShipmentsTotal++;
        if (classified === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
          counts.delivered++;
        } else if (classified === CANONICAL_SHIPMENT_STATUS.FINAL_RTO || classified === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) {
          counts.rto++;
        } else if (classified === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) {
          counts.ndr++;
        } else if (classified === CANONICAL_SHIPMENT_STATUS.EXCEPTION) {
          counts.other++;
        } else if (code === 11 || code === 8 || code === 24 || st.includes('PICKUP') || st.includes('MANIFEST')) {
          counts.pickupPending++;
        } else {
          counts.inTransit++;
        }
      }
    }

    if (data.length < perPage) break;
    page++;
  }

  console.log(`\n2. Live Shipments Scan Complete:`);
  console.log(`  Pages Fetched: ${page}`);
  console.log(`  Raw Rows Scanned: ${totalRawRows}`);
  console.log(`  Distinct Scoped Shipments: ${distinctShipments.size}`);
  console.log(`  Distinct Scoped Orders: ${distinctOrders.size}`);
  console.log(`  Distinct Scoped AWBs: ${distinctAwbs.size}`);

  console.log('\n3. Live Operational Snapshot (SHIPMENT Grain):');
  console.log(`  New Orders:              ${newOrdersResult.inScopeNewCount}`);
  console.log(`  Assigned Shipments Total: ${counts.assignedShipmentsTotal}`);
  console.log(`  Pickup Pending:          ${counts.pickupPending}`);
  console.log(`  In Transit:              ${counts.inTransit}`);
  console.log(`  NDR:                     ${counts.ndr}`);
  console.log(`  Delivered:               ${counts.delivered}`);
  console.log(`  RTO:                     ${counts.rto}`);
  console.log(`  Other/Exception:         ${counts.other}`);

  process.exit(0);
}

testSnapshot().catch(console.error);

import 'dotenv/config';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { normalizeRawDateToIso } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function testFullPipelineSnapshot() {
  const tenantId = 'buddhaji';
  const startDate = '2026-07-29';
  const endDate = '2026-08-27';

  console.log('================================================================');
  console.log(`TESTING OPERATIONAL SNAPSHOT EXTRACTION [${startDate} to ${endDate}]`);
  console.log('================================================================\n');

  const token = await getShiprocketAuthToken(tenantId);
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  let page = 1;
  const perPage = 50;
  let totalProviderOrdersScanned = 0;

  const newOrdersMap = new Map();
  const assignedShipmentsMap = new Map();
  const assignedOrdersMap = new Map();

  const shipmentCounts = {
    pickupPending: 0,
    inTransit: 0,
    ndr: 0,
    delivered: 0,
    rto: 0,
    other: 0,
    totalAssignedShipments: 0
  };

  while (true) {
    const url = `https://apiv2.shiprocket.in/v1/external/orders?page=${page}&per_page=${perPage}`;
    const res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!res.ok) {
      console.warn(`Page ${page} failed: ${res.status}`);
      break;
    }

    const json = await res.json();
    const data = json.data || [];
    if (data.length === 0) break;

    totalProviderOrdersScanned += data.length;

    for (const order of data) {
      // 1. Saved scope filter
      const inScope = matchesLogisticsScope({
        channel_id: String(order.channel_id || ''),
        channel_name: order.channel_name || '',
        pickup_location: order.pickup_location || '',
        pickup_location_id: ''
      }, scope);

      if (!inScope) continue;

      // 2. Date window filter
      const rawDate = order.order_date || order.created_at || '';
      const isoDate = normalizeRawDateToIso(rawDate);
      if (startDate && isoDate && isoDate < startDate) continue;
      if (endDate && isoDate && isoDate > endDate) continue;

      const orderKey = String(order.id || order.order_id || '');
      const channelOrderId = String(order.channel_order_id || '').trim();
      const st = String(order.status || '').trim().toUpperCase();
      const code = Number(order.status_code);

      // Check shipments inside order
      const shipments = Array.isArray(order.shipments) ? order.shipments : (order.shipment_id ? [{ id: order.shipment_id, awb: order.awb_code, status: order.status, status_code: order.status_code, courier: order.courier_name }] : []);

      const realShipments = shipments.filter(s => {
        const awb = String(s.awb || s.awb_code || '').trim();
        return awb && !awb.startsWith('PENDING_') && !awb.startsWith('AWB-') && !awb.startsWith('SR_') && awb !== 'NONE' && awb !== 'N/A';
      });

      if (realShipments.length === 0 && (st === 'NEW' || code === 1 || st === 'UNASSIGNED' || st === 'AWAITING_DISPATCH')) {
        // True source NEW order
        if (!newOrdersMap.has(orderKey)) {
          newOrdersMap.set(orderKey, {
            id: order.id,
            channelOrderId,
            date: isoDate
          });
        }
      } else {
        // Real assigned shipment(s)
        for (const s of (realShipments.length > 0 ? realShipments : shipments)) {
          const shipId = String(s.id || s.shipment_id || s.awb || orderKey);
          if (!assignedShipmentsMap.has(shipId)) {
            assignedShipmentsMap.set(shipId, s);
            assignedOrdersMap.set(orderKey, order);

            const shipSt = String(s.status || order.status || '').trim().toUpperCase();
            const shipCode = Number(s.status_code || order.status_code);
            const shipAwb = String(s.awb || s.awb_code || '');
            const classified = classifyShiprocketShipmentStatus(shipSt, s.status || order.status, shipCode, shipAwb);

            shipmentCounts.totalAssignedShipments++;
            if (classified === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
              shipmentCounts.delivered++;
            } else if (classified === CANONICAL_SHIPMENT_STATUS.FINAL_RTO || classified === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) {
              shipmentCounts.rto++;
            } else if (classified === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) {
              shipmentCounts.ndr++;
            } else if (classified === CANONICAL_SHIPMENT_STATUS.EXCEPTION) {
              shipmentCounts.other++;
            } else if (shipCode === 11 || shipCode === 8 || shipCode === 24 || shipSt.includes('PICKUP') || shipSt.includes('MANIFEST')) {
              shipmentCounts.pickupPending++;
            } else {
              shipmentCounts.inTransit++;
            }
          }
        }
      }
    }

    if (data.length < perPage) break;
    page++;
  }

  console.log(`1. LIVE SHIPROCKET SCAN (${page} pages, ${totalProviderOrdersScanned} raw rows):`);
  console.log(`  Live Scoped NEW Orders:           ${newOrdersMap.size}`);
  console.log(`  Live Scoped Assigned Shipments:   ${shipmentCounts.totalAssignedShipments}`);
  console.log(`  - Pickup Pending:                 ${shipmentCounts.pickupPending}`);
  console.log(`  - In Transit:                     ${shipmentCounts.inTransit}`);
  console.log(`  - NDR:                            ${shipmentCounts.ndr}`);
  console.log(`  - Delivered:                      ${shipmentCounts.delivered}`);
  console.log(`  - RTO:                            ${shipmentCounts.rto}`);
  console.log(`  - Other/Exception:                ${shipmentCounts.other}`);

  // 2. LOOMA Order Grain Calculation
  const loomaRates = await getAllProductDeliveryRates({
    tenantId,
    startDate,
    endDate
  });
  const ls = loomaRates.portfolioStats;

  console.log(`\n2. LOOMA COMMERCIAL ORDER GRAIN [${startDate} to ${endDate}]:`);
  console.log(`  Unfulfilled:                      ${ls.unfulfilled}`);
  console.log(`  In Transit:                       ${ls.inTransit}`);
  console.log(`  NDR:                              ${ls.ndr}`);
  console.log(`  Delivered:                        ${ls.delivered}`);
  console.log(`  RTO:                              ${ls.rto}`);
  console.log(`  Exception:                        ${ls.exception}`);
  console.log(`  Cancelled (Excluded):             ${ls.cancelled}`);
  console.log(`  Displayed Operational Orders:     ${ls.totalPipeline}`);
  console.log(`  All Commercial Orders:            ${ls.totalShopifyOrders}`);

  process.exit(0);
}

testFullPipelineSnapshot().catch(console.error);

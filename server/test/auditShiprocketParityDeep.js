import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';

async function auditShiprocketProviderParity() {
  console.log('================================================================');
  console.log('SHIPROCKET PERFORMANCE OVERVIEW SOURCE-NATIVE RECONSTRUCTION');
  console.log('================================================================\n');

  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  console.log('Active Saved Scope:', JSON.stringify(scope, null, 2));

  // Fetch all rows from shiprocket_ledger for this tenant
  const allRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
  `, [tenantId]);

  console.log(`\nTotal shiprocket_ledger rows in DB: ${allRows.length}`);

  // Filter by active scope (Shopify_9 + CUSTOM, pickup: warehouse)
  const scopedAllRows = allRows.filter(r => matchesLogisticsScope(r, scope));
  console.log(`Total in-scope rows across all time: ${scopedAllRows.length}`);

  // Test different date anchors for the range 2026-05-29 to 2026-08-27
  // 1. order_date
  const byOrderDate = scopedAllRows.filter(r => {
    if (!r.order_date) return false;
    const d = r.order_date.slice(0, 10);
    return d >= startDate && d <= endDate;
  });

  // 2. assigned_date (if present, else order_date)
  const byAssignedDate = scopedAllRows.filter(r => {
    const dStr = r.assigned_date || r.order_date;
    if (!dStr) return false;
    const d = dStr.slice(0, 10);
    return d >= startDate && d <= endDate;
  });

  console.log('\n--- DATE ANCHOR CANDIDATE COMPARISON ---');
  console.log(`Anchor 1: order_date -> Scoped Rows: ${byOrderDate.length}`);
  if (byOrderDate.length > 0) {
    const sorted = [...byOrderDate].sort((a, b) => (a.order_date || '').localeCompare(b.order_date || ''));
    console.log(`   Oldest: ${sorted[0].order_date}, Newest: ${sorted[sorted.length - 1].order_date}`);
  }

  console.log(`Anchor 2: COALESCE(assigned_date, order_date) -> Scoped Rows: ${byAssignedDate.length}`);
  if (byAssignedDate.length > 0) {
    const sorted = [...byAssignedDate].sort((a, b) => (a.assigned_date || a.order_date || '').localeCompare(b.assigned_date || b.order_date || ''));
    console.log(`   Oldest: ${sorted[0].assigned_date || sorted[0].order_date}, Newest: ${sorted[sorted.length - 1].assigned_date || sorted[sorted.length - 1].order_date}`);
  }

  // Check distinct grains for Anchor 1 (order_date)
  const distinctAwbs1 = new Set(byOrderDate.map(r => r.awb_code).filter(Boolean));
  const distinctOrders1 = new Set(byOrderDate.map(r => r.order_id || r.channel_order_id).filter(Boolean));
  const distinctShipments1 = new Set(byOrderDate.map(r => r.shipment_id || r.awb_code).filter(Boolean));

  console.log('\n--- GRAIN BREAKDOWN (order_date anchor) ---');
  console.log(`Total Scoped Rows: ${byOrderDate.length}`);
  console.log(`Distinct AWBs: ${distinctAwbs1.size}`);
  console.log(`Distinct Orders: ${distinctOrders1.size}`);
  console.log(`Distinct Shipment IDs/AWBs: ${distinctShipments1.size}`);

  // Provider wording: "Shipments assigned to a courier, created during the selected date range."
  // Filter for ASSIGNED shipments (i.e. has AWB or assigned courier status, excluding unassigned/pre-dispatch NEW)
  const assignedShipments = byOrderDate.filter(r => {
    const raw = String(r.raw_status || '').trim().toUpperCase();
    const st = String(r.status || '').trim().toUpperCase();
    // Exclude unassigned / pure NEW orders if any
    const isNew = (raw === 'NEW' || st === 'NEW' || raw === 'UNASSIGNED' || st === 'UNASSIGNED') && (!r.awb_code || r.awb_code.startsWith('AWB-') || r.awb_code.startsWith('PENDING_'));
    return !isNew;
  });

  console.log(`\nAssigned Shipments in Scope: ${assignedShipments.length}`);

  // Map into Provider Performance Overview operational buckets
  // Ready To Ship (0)
  // Pickup Pending (Codes 3, 4, 8, 11, 24, 38, 41, 42, 46, Manifest Generated, Pickup Scheduled/Queued)
  // In Transit (Codes 6, 18, 19, 20, 36, 39, Shipped, OFD)
  // Delivered (Code 7, Delivered)
  // NDR (Codes 12, 21, Undelivered / Active NDR)
  // RTO (Codes 8/9/17/18/19/20 RTO legs, Code 10 RTO Delivered, RTO In Transit, RTO Initiated)
  // Other Status (Codes 13, 14, 15 Lost / Damaged / Exception, Destroyed, On Hold)

  const providerBuckets = {
    readyToShip: 0,
    pickupPending: 0,
    inTransit: 0,
    delivered: 0,
    ndr: 0,
    rto: 0,
    otherStatus: 0,
    unmapped: 0
  };

  const statusFrequency = new Map();

  for (const r of assignedShipments) {
    const raw = String(r.raw_status || '').trim().toUpperCase();
    const st = String(r.status || '').trim().toUpperCase();
    const code = !isNaN(Number(r.status_code)) ? Number(r.status_code) : (!isNaN(Number(r.raw_status)) ? Number(r.raw_status) : null);
    
    const key = `status: '${r.status}', raw_status: '${r.raw_status}', status_code: ${r.status_code}`;
    statusFrequency.set(key, (statusFrequency.get(key) || 0) + 1);

    // 1. Delivered
    if (
      (code === 7 || st === 'DELIVERED' || raw === 'DELIVERED') &&
      !raw.includes('RTO') && !st.includes('RTO')
    ) {
      providerBuckets.delivered++;
    }
    // 2. RTO (Active Return Legs + Terminal Return)
    else if (
      code === 10 ||
      raw.includes('RTO') ||
      st.includes('RTO') ||
      st === 'RTO_IN_TRANSIT' ||
      raw.includes('RETURN')
    ) {
      providerBuckets.rto++;
    }
    // 3. NDR / Undelivered (Active forward attempt)
    else if (
      (code === 12 || code === 21 || raw.includes('UNDELIVERED') || raw === 'NDR' || st === 'NDR' || st === 'ACTIVE_NDR') &&
      !raw.includes('RTO') && !st.includes('RTO')
    ) {
      providerBuckets.ndr++;
    }
    // 4. Other Status / Exception (Lost, Damaged, Destroyed, On Hold)
    else if (
      code === 13 || code === 14 || code === 15 ||
      st.includes('LOST') || raw.includes('LOST') ||
      st.includes('DAMAGE') || raw.includes('DAMAGE') ||
      st.includes('DISPOSED') || raw.includes('DISPOSED') ||
      st.includes('DESTROYED') || raw.includes('DESTROYED') ||
      st.includes('ON HOLD') || raw.includes('ON HOLD') ||
      st.includes('EXCEPTION') || raw.includes('EXCEPTION')
    ) {
      providerBuckets.otherStatus++;
    }
    // 5. Pickup Pending (Pre-transit courier pickup / manifest)
    else if (
      [3, 4, 8, 11, 24, 41, 42].includes(code) ||
      raw === '8' || raw === '24' || raw === '3' || raw === '11' ||
      raw.includes('PICKUP') || st.includes('PICKUP') ||
      raw.includes('MANIFEST') || st.includes('MANIFEST') ||
      st === 'AWAITING_DISPATCH' || raw === 'AWAITING_DISPATCH'
    ) {
      providerBuckets.pickupPending++;
    }
    // 6. Ready To Ship (0)
    else if (raw === 'READY_TO_SHIP' || st === 'READY_TO_SHIP') {
      providerBuckets.readyToShip++;
    }
    // 7. In Transit (Active forward movement)
    else if (
      [6, 18, 19, 20, 36, 38, 39, 46].includes(code) ||
      st.includes('TRANSIT') || raw.includes('TRANSIT') ||
      st.includes('SHIPPED') || raw.includes('SHIPPED') ||
      st.includes('OFD') || raw.includes('OFD') ||
      st.includes('OUT FOR DELIVERY') || raw.includes('OUT FOR DELIVERY') ||
      st.includes('DELAY') || raw.includes('DELAY')
    ) {
      providerBuckets.inTransit++;
    } else {
      providerBuckets.unmapped++;
      console.log('Unmapped assigned record:', r);
    }
  }

  console.log('\n--- PROVIDER PERFORMANCE OVERVIEW RECONSTRUCTION ---');
  console.log('Ready To Ship:   ', providerBuckets.readyToShip);
  console.log('Pickup Pending:  ', providerBuckets.pickupPending);
  console.log('In Transit:      ', providerBuckets.inTransit);
  console.log('Delivered:       ', providerBuckets.delivered);
  console.log('NDR:             ', providerBuckets.ndr);
  console.log('RTO:             ', providerBuckets.rto);
  console.log('Other Status:    ', providerBuckets.otherStatus);
  console.log('Unmapped:        ', providerBuckets.unmapped);

  const providerSum = providerBuckets.readyToShip + providerBuckets.pickupPending + providerBuckets.inTransit +
                      providerBuckets.delivered + providerBuckets.ndr + providerBuckets.rto + providerBuckets.otherStatus;
  console.log('Total Provider Sum: ', providerSum, 'vs Assigned Shipments:', assignedShipments.length);

  console.log('\n--- STATUS FREQUENCIES IN COHORT ---');
  for (const [k, count] of statusFrequency.entries()) {
    console.log(`  ${k} => ${count}`);
  }

  process.exit(0);
}

auditShiprocketProviderParity().catch(console.error);

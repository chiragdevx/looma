import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
function normalizeSku(sku) {
  return String(sku || '').trim().toUpperCase();
}

const CANONICAL_STATUS = {
  NEW: 'NEW',
  PICKUP_PENDING: 'PICKUP_PENDING',
  IN_TRANSIT: 'IN_TRANSIT',
  ACTIVE_NDR: 'ACTIVE_NDR',
  DELIVERED: 'DELIVERED',
  ACTIVE_RTO: 'ACTIVE_RTO',
  FINAL_RTO: 'FINAL_RTO',
  EXCEPTION: 'EXCEPTION',
  CANCELLED: 'CANCELLED',
  UNKNOWN: 'UNKNOWN'
};

function classify(status, rawStatus, statusCode, awbCode = '') {
  const st = String(status || '').trim().toUpperCase();
  const raw = String(rawStatus || '').trim().toUpperCase();
  const awb = String(awbCode || '').trim().toUpperCase();
  const parsedCode = !isNaN(Number(statusCode)) ? Number(statusCode) : (!isNaN(Number(rawStatus)) ? Number(rawStatus) : null);

  const isPlaceholderAwb = !awb || awb === 'NONE' || awb === 'N/A' || awb.startsWith('PENDING_') || awb.startsWith('AWB-') || awb.startsWith('SR_');

  // 1. FINAL_RTO
  if (parsedCode === 10 || raw === 'RTO_DELIVERED' || raw === 'RTO DELIVERED' || st === 'RTO DELIVERED' || st === 'RTO_DELIVERED' || (st === 'DELIVERED' && raw.includes('RTO'))) {
    return CANONICAL_STATUS.FINAL_RTO;
  }

  // 2. ACTIVE_RTO
  if (raw.includes('RTO') || st.includes('RTO') || st === 'RTO_IN_TRANSIT' || (raw.includes('RETURN') && (raw.includes('TRANSIT') || raw.includes('INITIATED') || raw.includes('OFD')))) {
    return CANONICAL_STATUS.ACTIVE_RTO;
  }

  // 3. DELIVERED
  if ((parsedCode === 7 || st === 'DELIVERED' || raw === 'DELIVERED') && !raw.includes('RTO') && !st.includes('RTO')) {
    return CANONICAL_STATUS.DELIVERED;
  }

  // 4. EXCEPTION
  if (parsedCode === 13 || parsedCode === 14 || parsedCode === 15 || st.includes('LOST') || raw.includes('LOST') || st.includes('DAMAGE') || raw.includes('DAMAGE') || st.includes('ON HOLD') || raw.includes('ON HOLD') || st === 'ON_HOLD' || raw === 'ON_HOLD') {
    return CANONICAL_STATUS.EXCEPTION;
  }

  // 5. ACTIVE_NDR
  if (!raw.includes('RTO') && !st.includes('RTO') && (parsedCode === 12 || parsedCode === 21 || raw.includes('UNDELIVERED') || raw === 'NDR' || st === 'NDR' || st === 'ACTIVE_NDR')) {
    return CANONICAL_STATUS.ACTIVE_NDR;
  }

  // 6. CANCELLED
  if (st.includes('CANCEL') || raw.includes('CANCEL') || parsedCode === 16 || parsedCode === 22) {
    return CANONICAL_STATUS.CANCELLED;
  }

  // 7. NEW (Unfulfilled without courier AWB)
  if (raw === 'NEW' || st === 'NEW' || raw === 'UNASSIGNED' || st === 'UNASSIGNED' || ((st === 'AWAITING_DISPATCH' || raw === 'AWAITING_DISPATCH') && isPlaceholderAwb) || (parsedCode === 11 && isPlaceholderAwb)) {
    return CANONICAL_STATUS.NEW;
  }

  // 8. PICKUP_PENDING (Manifest Generated / Pickup Scheduled / Pickup Queued with real courier AWB)
  if (
    [3, 4, 8, 11, 24].includes(parsedCode) ||
    st === 'AWAITING_DISPATCH' || raw === 'AWAITING_DISPATCH' ||
    st.includes('PICKUP') || raw.includes('PICKUP') ||
    st.includes('MANIFEST') || raw.includes('MANIFEST')
  ) {
    return CANONICAL_STATUS.PICKUP_PENDING;
  }

  // 9. IN_TRANSIT (Courier has picked up and parcel is in active transit)
  if (
    [6, 18, 19, 20, 36, 38, 39, 41, 42, 46, 76].includes(parsedCode) ||
    st.includes('TRANSIT') || raw.includes('TRANSIT') ||
    st.includes('SHIPPED') || raw.includes('SHIPPED') ||
    st.includes('OFD') || raw.includes('OFD') ||
    st.includes('OUT FOR DELIVERY') || raw.includes('OUT FOR DELIVERY') ||
    st.includes('DELAY') || raw.includes('DELAY')
  ) {
    return CANONICAL_STATUS.IN_TRANSIT;
  }

  return CANONICAL_STATUS.UNKNOWN;
}

async function testPipelineGrain() {
  const scope = await getLogisticsScope('buddhaji', 'shiprocket');

  const rawLedgers = await queryAllAsync(`
    SELECT id, shipment_id, order_id, channel_order_id, sku, payment_mode, status, raw_status, awb_code, order_date, channel_id, channel_name, pickup_location
    FROM shiprocket_ledger 
    WHERE (tenant_id = 'buddhaji' OR tenant_id IS NULL)
  `);
  const periodLedgers = rawLedgers.filter(l => matchesLogisticsScope(l, scope));

  const srByOrderKey = new Map();
  for (const l of periodLedgers) {
    const rawDate = String(l.order_date || '').split('T')[0].split(' ')[0];
    if (rawDate < '2026-08-01' || rawDate > '2026-08-31') continue;
    const rawKeyCh = String(l.channel_order_id || '').trim().replace(/^#/, '');
    const rawKeyOrd = String(l.order_id || '').trim().replace(/^#/, '');
    const keys = [rawKeyCh, rawKeyOrd].filter(Boolean);
    for (const k of keys) {
      if (!srByOrderKey.has(k)) srByOrderKey.set(k, []);
      srByOrderKey.get(k).push(l);
    }
  }

  const sOrders = await queryAllAsync(`
    SELECT shopify_order_id, sku, payment_gateway, date, tags, financial_status, fulfillment_status
    FROM shopify_orders
    WHERE (tenant_id = 'buddhaji' OR tenant_id IS NULL)
      AND date >= '2026-08-01' AND date <= '2026-08-31'
  `);

  const orderMap = new Map();
  for (const o of sOrders) {
    const cleanId = String(o.shopify_order_id || '').trim().replace(/^#/, '');
    if (!orderMap.has(cleanId)) orderMap.set(cleanId, o);
  }

  let unfulfilled = 0;
  let pickupPending = 0;
  let inTransit = 0;
  let ndr = 0;
  let delivered = 0;
  let rto = 0;
  let exception_ = 0;
  let cancelled = 0;

  for (const [cleanId, ord] of orderMap.entries()) {
    const srRows = srByOrderKey.get(cleanId) || [];
    const realSrRows = srRows.filter(r => {
      const awb = String(r.awb_code || '');
      return !awb.startsWith('AWB-') && !awb.startsWith('PENDING_') && !awb.startsWith('SR_');
    });
    const candidateRows = realSrRows.length > 0 ? realSrRows : srRows;

    let orderStatus = CANONICAL_STATUS.NEW;
    if (candidateRows.length > 0) {
      const buckets = candidateRows.map(r => classify(r.status, r.raw_status, null, r.awb_code));
      if (buckets.includes(CANONICAL_STATUS.DELIVERED)) {
        orderStatus = CANONICAL_STATUS.DELIVERED;
      } else if (buckets.includes(CANONICAL_STATUS.FINAL_RTO)) {
        orderStatus = CANONICAL_STATUS.FINAL_RTO;
      } else if (buckets.includes(CANONICAL_STATUS.ACTIVE_RTO)) {
        orderStatus = CANONICAL_STATUS.ACTIVE_RTO;
      } else if (buckets.includes(CANONICAL_STATUS.ACTIVE_NDR)) {
        orderStatus = CANONICAL_STATUS.ACTIVE_NDR;
      } else if (buckets.includes(CANONICAL_STATUS.IN_TRANSIT)) {
        orderStatus = CANONICAL_STATUS.IN_TRANSIT;
      } else if (buckets.includes(CANONICAL_STATUS.PICKUP_PENDING)) {
        orderStatus = CANONICAL_STATUS.PICKUP_PENDING;
      } else if (buckets.includes(CANONICAL_STATUS.EXCEPTION)) {
        orderStatus = CANONICAL_STATUS.EXCEPTION;
      } else if (buckets.includes(CANONICAL_STATUS.CANCELLED)) {
        orderStatus = CANONICAL_STATUS.CANCELLED;
      } else {
        orderStatus = CANONICAL_STATUS.NEW;
      }
    } else {
      const fin = String(ord.financial_status || '').toLowerCase();
      const ful = String(ord.fulfillment_status || '').toLowerCase();
      if (fin === 'voided' || fin === 'refunded' || ful === 'cancelled') {
        orderStatus = CANONICAL_STATUS.CANCELLED;
      } else {
        orderStatus = CANONICAL_STATUS.NEW;
      }
    }

    if (orderStatus === CANONICAL_STATUS.DELIVERED) delivered++;
    else if (orderStatus === CANONICAL_STATUS.FINAL_RTO || orderStatus === CANONICAL_STATUS.ACTIVE_RTO) rto++;
    else if (orderStatus === CANONICAL_STATUS.ACTIVE_NDR) ndr++;
    else if (orderStatus === CANONICAL_STATUS.IN_TRANSIT) inTransit++;
    else if (orderStatus === CANONICAL_STATUS.PICKUP_PENDING) pickupPending++;
    else if (orderStatus === CANONICAL_STATUS.EXCEPTION) exception_++;
    else if (orderStatus === CANONICAL_STATUS.CANCELLED) cancelled++;
    else unfulfilled++;
  }

  console.log('=== COMMERCIAL ORDER GRAIN WITH SEPARATE PICKUP PENDING ===');
  console.log({
    totalCommercialOrders: orderMap.size,
    unfulfilled,
    pickupPending,
    inTransit,
    ndr,
    delivered,
    rto,
    exception: exception_,
    cancelled,
    displayedTotal: unfulfilled + pickupPending + inTransit + ndr + delivered + rto + exception_
  });
}

testPipelineGrain().catch(console.error);

import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { getAllProductDeliveryRates } from './productDeliveryRateService.js';
import { getLogisticsScope, matchesLogisticsScope } from './logisticsScopeService.js';

/**
 * Pure provider classifier for Shiprocket Dashboard Operational Statuses.
 * Maps raw provider status codes directly into Shiprocket's 7 operational dashboard buckets:
 * 1. READY_TO_SHIP (Code 11 ready)
 * 2. PICKUP_PENDING (Codes 3, 8, 11 awaiting pickup, 38, 41, 42, 46)
 * 3. IN_TRANSIT (Codes 9, 19, 20, 39)
 * 4. DELIVERED (Code 7 / DELIVERED)
 * 5. NDR (Code 21 / UNDELIVERED)
 * 6. RTO (Codes 17, 18, RTO DELIVERED)
 * 7. OTHER (Code 15 / EXCEPTION / LOST / DAMAGED)
 */
export function classifyShiprocketDashboardStatus(rawStatus, status) {
  const raw = String(rawStatus || '').toUpperCase().trim();
  const st = String(status || '').toUpperCase().trim();

  // 1. Delivered
  if (raw === '7' || raw === 'DELIVERED' || st === 'DELIVERED') {
    return 'DELIVERED';
  }
  // 2. RTO (Terminal Returned + In-Flight Return Legs)
  if (raw === '10' || raw === '17' || raw === '18' || raw === 'RTO DELIVERED' || st.startsWith('RTO') || raw.includes('RTO') || raw.includes('RETURN')) {
    return 'RTO';
  }
  // 3. NDR / Undelivered (Active Forward Reattempt)
  if (raw === '21' || raw === '12' || raw.includes('UNDELIVERED') || raw.includes('NDR') || st.includes('NDR')) {
    return 'NDR';
  }
  // 4. Other Status / Exception (Lost, Damaged, Destroyed, Disposed, On Hold)
  if (['13', '14', '15'].includes(raw) || raw.includes('LOST') || raw.includes('DAMAGE') || raw.includes('DESTROY') || st.includes('EXCEPTION') || raw.includes('EXCEPTION')) {
    return 'OTHER';
  }
  // 5. In Transit (Active Forward Movement, Hub, OFD, Reattempts)
  if (['6', '9', '19', '20', '36', '38', '39', '42', '46', '43', 'SELF FULFILLED'].includes(raw) ||
      raw.includes('TRANSIT') || st.includes('TRANSIT') ||
      raw.includes('SHIPPED') || st.includes('SHIPPED') ||
      raw.includes('OFD') || raw.includes('OUT FOR DELIVERY')) {
    return 'IN_TRANSIT';
  }
  // 6. Pickup Pending (Pre-dispatch courier assigned: Scheduled, Queued, Manifest Generated)
  if (['3', '4', '8', '11', '24', '41'].includes(raw) || raw.includes('PICKUP') || raw.includes('MANIFEST') || st === 'AWAITING_DISPATCH') {
    return 'PICKUP_PENDING';
  }
  // 7. Ready To Ship (0)
  if (raw === 'READY_TO_SHIP' || st === 'READY_TO_SHIP') {
    return 'READY_TO_SHIP';
  }
  // 8. Cancelled (Pre-dispatch cancelled)
  if (raw === 'CANCELED' || raw === 'CANCELLED' || raw === '16' || raw === '22') {
    return 'CANCELLED';
  }
  // 9. New (Pre-dispatch unassigned)
  if (raw === 'NEW' || raw === 'UNASSIGNED' || st === 'NEW') {
    return 'NEW';
  }
  return 'IN_TRANSIT';
}

/**
 * Reconstructs the exact source-native Shiprocket Operational Performance Overview snapshot.
 */
export async function getShiprocketOperationalSnapshot({
  tenantId = 'buddhaji',
  savedScope,
  startDate,
  endDate,
  dateFrom,
  dateTo,
  preset
} = {}) {
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const activeScope = savedScope || await getLogisticsScope(tenantId, 'shiprocket');

  const effectivePreset = (startDate || endDate || dateFrom || dateTo) ? 'custom' : (preset || 'last_30d');
  const range = resolveCanonicalDateRange({
    preset: effectivePreset,
    startDate: startDate || dateFrom,
    endDate: endDate || dateTo,
    dateFrom: dateFrom || startDate,
    dateTo: dateTo || endDate
  });

  const allRows = await queryAllAsync(
    isPostgres
      ? `SELECT id, shiprocket_order_id, channel_order_id, order_id, shipment_id, awb_code, sku, payment_mode, order_date, status, raw_status, channel_id, channel_name, pickup_location, pickup_address, had_ndr, eventual_outcome
         FROM shiprocket_ledger 
         WHERE (tenant_id = $1 OR tenant_id IS NULL)
           AND order_date >= $2 AND order_date <= $3
         ORDER BY order_date ASC`
      : `SELECT id, shiprocket_order_id, channel_order_id, order_id, shipment_id, awb_code, sku, payment_mode, order_date, status, raw_status, pickup_location, pickup_address, had_ndr, eventual_outcome
         FROM shiprocket_ledger 
         WHERE (tenant_id = ? OR tenant_id IS NULL)
           AND order_date >= ? AND order_date <= ?
         ORDER BY order_date ASC`,
    [tenantId, range.startDate, range.endDate]
  ).catch(() => []);

  const scopedRows = allRows.filter(r => matchesLogisticsScope(r, activeScope));

  const newOrders = scopedRows.filter(r => {
    const raw = String(r.raw_status || '').trim().toUpperCase();
    return raw === 'NEW' || raw === 'UNASSIGNED';
  });

  const cancelledOrders = scopedRows.filter(r => {
    const raw = String(r.raw_status || '').trim().toUpperCase();
    return raw === 'CANCELED' || raw === 'CANCELLED' || raw === '16' || raw === '22';
  });

  const assignedShipments = scopedRows.filter(r => {
    const raw = String(r.raw_status || '').trim().toUpperCase();
    const isNew = raw === 'NEW' || raw === 'UNASSIGNED';
    const isCanceled = raw === 'CANCELED' || raw === 'CANCELLED' || raw === '16' || raw === '22';
    return !isNew && !isCanceled;
  });

  const buckets = {
    totalShipments: assignedShipments.length,
    readyToShip: 0,
    pickupPending: 0,
    inTransit: 0,
    delivered: 0,
    ndr: 0,
    rto: 0,
    other: 0,
    newOrders: newOrders.length,
    cancelledOrders: cancelledOrders.length
  };

  for (const s of assignedShipments) {
    const b = classifyShiprocketDashboardStatus(s.raw_status, s.status);
    if (b === 'DELIVERED') buckets.delivered++;
    else if (b === 'RTO') buckets.rto++;
    else if (b === 'NDR') buckets.ndr++;
    else if (b === 'PICKUP_PENDING') buckets.pickupPending++;
    else if (b === 'READY_TO_SHIP') buckets.readyToShip++;
    else if (b === 'IN_TRANSIT') buckets.inTransit++;
    else if (b === 'OTHER') buckets.other++;
    else buckets.inTransit++;
  }

  const sumBuckets = buckets.readyToShip + buckets.pickupPending + buckets.inTransit +
                     buckets.delivered + buckets.ndr + buckets.rto + buckets.other;

  return {
    tenantId,
    dateWindow: {
      startDate: range.startDate,
      endDate: range.endDate,
      timezone: 'Asia/Kolkata'
    },
    scope: {
      channels: activeScope.channels?.map(c => c.channelName || c.channelId),
      pickupLocations: activeScope.channels?.map(c => c.pickupLocations).flat().filter(Boolean)
    },
    ...buckets,
    sumBuckets,
    isInvariantValid: sumBuckets === buckets.totalShipments
  };
}

export async function getShiprocketSourceParityAudit({
  tenantId = 'buddhaji',
  preset = 'last_30d',
  dateFrom,
  dateTo,
  startDate,
  endDate,
  pickupLocation = 'warehouse'
} = {}) {
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

  const effectivePreset = (startDate || endDate || dateFrom || dateTo) ? 'custom' : preset;
  const window = resolveCanonicalDateRange({
    preset: effectivePreset,
    startDate: startDate || dateFrom,
    endDate: endDate || dateTo,
    dateFrom: dateFrom || startDate,
    dateTo: dateTo || endDate
  });

  // 1. Fetch LOOMA Delivery Rate Engine Commercial Order metrics
  const loomaDeliveryRates = await getAllProductDeliveryRates({
    tenantId,
    preset,
    dateFrom: window.startDate,
    dateTo: window.endDate,
    startDate: window.startDate,
    endDate: window.endDate
  });

  // 2. Fetch all raw Shiprocket shipments for the tenant within the cohort window
  const allShiprocketRows = await queryAllAsync(
    isPostgres
      ? `SELECT id, shiprocket_order_id, channel_order_id, order_id, shipment_id, awb_code, sku, payment_mode, order_date, status, raw_status, pickup_location, pickup_address, had_ndr, eventual_outcome
         FROM shiprocket_ledger 
         WHERE (tenant_id = $1 OR tenant_id IS NULL)
           AND order_date >= $2 AND order_date <= $3
         ORDER BY order_date ASC`
      : `SELECT id, shiprocket_order_id, channel_order_id, order_id, shipment_id, awb_code, sku, payment_mode, order_date, status, raw_status, pickup_location, pickup_address, had_ndr, eventual_outcome
         FROM shiprocket_ledger 
         WHERE (tenant_id = ? OR tenant_id IS NULL)
           AND order_date >= ? AND order_date <= ?
         ORDER BY order_date ASC`,
    [tenantId, window.startDate, (window.endDate || window.startDate) + ' 23:59:59']
  ).catch(() => []);

  // Filter for specific pickup location if requested (Shiprocket dashboard filter: "Pickup Address = Warehouse")
  const targetLocation = (pickupLocation || '').toLowerCase().trim();
  const locationFilteredRows = targetLocation
    ? allShiprocketRows.filter(r => (r.pickup_location || '').toLowerCase().trim() === targetLocation)
    : allShiprocketRows;

  // Deduplicate to distinct shipment grain
  const distinctShipmentsMap = new Map();
  for (const row of locationFilteredRows) {
    const key = row.shipment_id || row.awb_code || row.id;
    if (!distinctShipmentsMap.has(key)) {
      distinctShipmentsMap.set(key, row);
    }
  }
  const distinctShipments = Array.from(distinctShipmentsMap.values());

  // 3. Classify Shiprocket Operational Dashboard Buckets
  const srBuckets = {
    totalShipments: distinctShipments.length,
    readyToShip: 0,
    pickupPending: 0,
    inTransit: 0,
    delivered: 0,
    ndr: 0,
    rto: 0,
    other: 0,
    cancelled: 0
  };

  const srStatusBreakdown = {};

  for (const s of distinctShipments) {
    const raw = String(s.raw_status || '').toUpperCase();
    const st = String(s.status || '').toUpperCase();
    const comboKey = `${st} (Code ${raw})`;
    srStatusBreakdown[comboKey] = (srStatusBreakdown[comboKey] || 0) + 1;

    const bucket = classifyShiprocketDashboardStatus(s.raw_status, s.status);
    if (bucket === 'DELIVERED') srBuckets.delivered++;
    else if (bucket === 'RTO') srBuckets.rto++;
    else if (bucket === 'NDR') srBuckets.ndr++;
    else if (bucket === 'PICKUP_PENDING') srBuckets.pickupPending++;
    else if (bucket === 'READY_TO_SHIP') srBuckets.readyToShip++;
    else if (bucket === 'IN_TRANSIT') srBuckets.inTransit++;
    else if (bucket === 'OTHER') srBuckets.other++;
    else if (bucket === 'CANCELLED') srBuckets.cancelled++;
    else srBuckets.inTransit++;
  }

  // 4. Extract LOOMA Commercial Order Grain Metrics
  const pStats = loomaDeliveryRates.portfolioStats || {};
  const loomaCommercial = {
    totalOrders: pStats.totalShopifyOrders || 0,
    unfulfilled: pStats.unfulfilled || 0,
    inTransit: pStats.inTransit || 0,
    activeNdr: pStats.ndr || 0,
    delivered: pStats.delivered || 0,
    rto: pStats.rto || 0,
    exception: pStats.exception || 0,
    cancelled: pStats.cancelled || 0,
    unknown: pStats.unknown || 0,
    totalAccounted: (pStats.unfulfilled || 0) + (pStats.inTransit || 0) + (pStats.ndr || 0) + (pStats.delivered || 0) + (pStats.rto || 0) + (pStats.exception || 0) + (pStats.cancelled || 0),
    deliveryRate: pStats.blended?.deliveryRate ?? null,
    ndrRecoveryRate: loomaDeliveryRates.ndrStats?.recoveryRate ?? null
  };

  // Multi-shipment orders in Shiprocket
  const shipmentsPerOrder = new Map();
  for (const s of distinctShipments) {
    const ordKey = (s.channel_order_id || s.order_id || '').replace(/^#/, '');
    if (ordKey) {
      shipmentsPerOrder.set(ordKey, (shipmentsPerOrder.get(ordKey) || 0) + 1);
    }
  }
  const multiShipmentOrders = Array.from(shipmentsPerOrder.entries())
    .filter(([k, v]) => v > 1)
    .map(([orderKey, count]) => ({ orderKey, shipmentCount: count }));

  return {
    dateWindow: {
      preset,
      startDate: window.startDate,
      endDate: window.endDate,
      timezone: 'Asia/Kolkata'
    },
    pickupLocationFilter: targetLocation || 'all',
    shiprocketOperational: {
      grain: 'SHIPMENT',
      benchmarkTotal: srBuckets.totalShipments,
      readyToShip: srBuckets.readyToShip,
      pickupPending: srBuckets.pickupPending,
      inTransit: srBuckets.inTransit,
      delivered: srBuckets.delivered,
      operationalNdr: srBuckets.ndr,
      operationalRto: srBuckets.rto,
      otherStatus: srBuckets.other,
      cancelled: srBuckets.cancelled,
      rawStatusBreakdown: srStatusBreakdown
    },
    loomaCommercial: {
      grain: 'ORDER',
      ...loomaCommercial
    },
    grainReconciliation: {
      commercialOrderCount: loomaCommercial.totalOrders,
      shiprocketShipmentCount: srBuckets.totalShipments,
      multiShipmentOrdersCount: multiShipmentOrders.length,
      multiShipmentOrders,
      internalReconciliationDiff: loomaCommercial.totalOrders - loomaCommercial.totalAccounted
    }
  };
}

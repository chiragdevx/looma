import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

const normalizeSku = s => String(s || '').trim().toUpperCase();
const normalizeOrderKey = id => String(id || '').trim().replace(/^#/, '');

/**
 * Canonical Order Fulfillment State Resolver
 */
function resolveOrderFulfillmentState(orderKey, relatedShipmentRows, shopifyOrderData) {
  // 1. If no logistics records exist at all -> UNFULFILLED
  if (!relatedShipmentRows || relatedShipmentRows.length === 0) {
    return CANONICAL_SHIPMENT_STATUS.NEW; // UNFULFILLED
  }

  // 2. Filter placeholder/dummy AWBs if real courier AWBs exist
  const realSrRows = relatedShipmentRows.filter(r => {
    const awb = String(r.awb_code || '').trim();
    return !awb.startsWith('AWB-') && !awb.startsWith('PENDING_');
  });
  const candidateRows = realSrRows.length > 0 ? realSrRows : relatedShipmentRows;

  // 3. Classify each shipment row
  const classifiedRows = candidateRows.map(r => {
    const raw = String(r.raw_status || '').trim().toUpperCase();
    const st = String(r.status || '').trim().toUpperCase();
    const parsedCode = !isNaN(Number(r.raw_status)) ? Number(r.raw_status) : null;

    // Check RTO Lifecycle: Code 10 (RTO Delivered), or Codes 8/9/17/18/19/20/40/46 when in RTO context, or raw/status has RTO
    const isRto = parsedCode === 10 || 
                  raw === 'RTO_DELIVERED' || raw === 'RTO DELIVERED' || st === 'RTO DELIVERED' || st === 'RTO_DELIVERED' ||
                  raw.includes('RTO') || st.includes('RTO') ||
                  (r.eventual_outcome === 'FINAL_RTO' && [8, 9, 17, 18, 19, 20].includes(parsedCode));

    // Check Delivered (Code 7)
    const isDelivered = !isRto && (parsedCode === 7 || st === 'DELIVERED' || raw === 'DELIVERED');

    // Check Exception (Lost, Damaged, Destroyed, On Hold - Codes 13, 14, 15, 22)
    const isException = !isRto && !isDelivered && (
      [13, 14, 15, 22].includes(parsedCode) ||
      st.includes('LOST') || raw.includes('LOST') ||
      st.includes('DAMAGE') || raw.includes('DAMAGE') ||
      st.includes('DISPOSED') || raw.includes('DISPOSED') ||
      st.includes('DESTROYED') || raw.includes('DESTROYED') ||
      st.includes('ON HOLD') || raw.includes('ON HOLD') ||
      st === 'ON_HOLD' || raw === 'ON_HOLD' ||
      st.includes('EXCEPTION') || raw.includes('EXCEPTION')
    );

    // Check Active NDR (Undelivered / NDR - Codes 12, 21)
    const isNdr = !isRto && !isDelivered && !isException && (
      parsedCode === 12 || parsedCode === 21 ||
      raw.includes('UNDELIVERED') || raw === 'NDR' || st === 'NDR' || st === 'ACTIVE_NDR'
    );

    // Check Cancelled (Codes 16, 22 or CANCELLED)
    const isCancelled = !isRto && !isDelivered && !isException && !isNdr && (
      parsedCode === 16 || st.includes('CANCEL') || raw.includes('CANCEL') || raw === 'CANCELED' || st === 'CANCELED'
    );

    // Check Genuine Pre-Dispatch NEW (raw_status === 'NEW' or unassigned without courier tracking)
    const isNew = !isRto && !isDelivered && !isException && !isNdr && !isCancelled && (
      raw === 'NEW' || (st === 'NEW' && (!r.awb_code || r.awb_code.startsWith('AWB-') || r.awb_code.startsWith('PENDING_')))
    );

    // Check Forward In-Transit (including Pickup Pending: Codes 3, 4, 8, 11, 24, 38, 41, 42, 46, Shipped, OFD)
    // Note: Assigned shipments in Code 8 (Pickup Scheduled) or Code 24 (Manifest Generated) are IN_TRANSIT, NOT NEW!
    if (isDelivered) return CANONICAL_SHIPMENT_STATUS.DELIVERED;
    if (isRto) return CANONICAL_SHIPMENT_STATUS.FINAL_RTO; // Represented as RTO in pipeline
    if (isException) return CANONICAL_SHIPMENT_STATUS.EXCEPTION;
    if (isNdr) return CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR;
    if (isCancelled) return CANONICAL_SHIPMENT_STATUS.CANCELLED;
    if (isNew) return CANONICAL_SHIPMENT_STATUS.NEW;
    return CANONICAL_SHIPMENT_STATUS.IN_TRANSIT;
  });

  // State Priority for Multi-Shipment Commercial Orders:
  // 1. DELIVERED (if any package was successfully delivered)
  // 2. FINAL_RTO / RTO (if any package is in active or final RTO)
  // 3. EXCEPTION (if lost/damaged/destroyed)
  // 4. ACTIVE_NDR (if currently in active NDR retry)
  // 5. IN_TRANSIT (if courier assigned / pickup pending / in flight)
  // 6. NEW / UNFULFILLED (if pre-dispatch / unassigned)
  // 7. CANCELLED (if all packages cancelled)
  if (classifiedRows.includes(CANONICAL_SHIPMENT_STATUS.DELIVERED)) return CANONICAL_SHIPMENT_STATUS.DELIVERED;
  if (classifiedRows.includes(CANONICAL_SHIPMENT_STATUS.FINAL_RTO)) return CANONICAL_SHIPMENT_STATUS.FINAL_RTO;
  if (classifiedRows.includes(CANONICAL_SHIPMENT_STATUS.EXCEPTION)) return CANONICAL_SHIPMENT_STATUS.EXCEPTION;
  if (classifiedRows.includes(CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR)) return CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR;
  if (classifiedRows.includes(CANONICAL_SHIPMENT_STATUS.IN_TRANSIT)) return CANONICAL_SHIPMENT_STATUS.IN_TRANSIT;
  if (classifiedRows.includes(CANONICAL_SHIPMENT_STATUS.NEW)) return CANONICAL_SHIPMENT_STATUS.NEW;
  if (classifiedRows.includes(CANONICAL_SHIPMENT_STATUS.CANCELLED)) return CANONICAL_SHIPMENT_STATUS.CANCELLED;

  return CANONICAL_SHIPMENT_STATUS.UNKNOWN;
}

async function testOrderGrainPipeline() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  // Query all active products in catalog
  const products = await queryAllAsync(`
    SELECT * FROM products WHERE (tenant_id = $1 OR tenant_id IS NULL) AND status != 'archived'
  `, [tenantId]);
  const activeCatalogSkus = new Set(products.map(p => normalizeSku(p.sku)).filter(Boolean));

  // Query Shopify orders in range
  const shopifyOrders = await queryAllAsync(`
    SELECT shopify_order_id, sku, payment_gateway, date, tags 
    FROM shopify_orders 
    WHERE (tenant_id = $1 OR tenant_id IS NULL) AND date >= $2 AND date <= $3
  `, [tenantId, startDate, endDate]);

  // Group by distinct commercial order ID
  // Map: cleanOrderId -> { orderId, skus: Set, paymentMode, date }
  const distinctCommercialOrders = new Map();
  for (const o of shopifyOrders) {
    const rawDate = String(o.date || '').split('T')[0].split(' ')[0];
    if (rawDate < startDate || rawDate > endDate) continue;
    const cleanId = normalizeOrderKey(o.shopify_order_id);
    const nSku = normalizeSku(o.sku);
    if (!cleanId || !nSku) continue;
    if (!activeCatalogSkus.has(nSku)) continue; // Must belong to active catalog product

    if (!distinctCommercialOrders.has(cleanId)) {
      distinctCommercialOrders.set(cleanId, {
        orderId: cleanId,
        date: rawDate,
        skus: new Set(),
        paymentGateway: o.payment_gateway,
        tags: o.tags
      });
    }
    distinctCommercialOrders.get(cleanId).skus.add(nSku);
  }

  console.log(`\nDistinct Commercial Shopify Orders in Scope: ${distinctCommercialOrders.size}`);

  // Query Shiprocket ledgers in range
  const rawSrRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE (tenant_id = $1 OR tenant_id IS NULL) AND order_date >= $2 AND order_date <= $3
  `, [tenantId, startDate, endDate]);

  const scopedSr = rawSrRows.filter(l => matchesLogisticsScope(l, scope));
  console.log(`Scoped Shiprocket Rows: ${scopedSr.length}`);

  // Index Shiprocket rows by clean order ID
  const srByOrderKey = new Map();
  for (const l of scopedSr) {
    const keyCh = normalizeOrderKey(l.channel_order_id);
    const keyOrd = normalizeOrderKey(l.order_id);
    const keys = [keyCh, keyOrd].filter(Boolean);
    for (const k of keys) {
      if (!srByOrderKey.has(k)) srByOrderKey.set(k, []);
      srByOrderKey.get(k).push(l);
    }
  }

  // Resolve each commercial order to EXACTLY ONE operational state
  const portfolioCounts = {
    UNFULFILLED: 0,
    IN_TRANSIT: 0,
    ACTIVE_NDR: 0,
    DELIVERED: 0,
    RTO: 0,
    EXCEPTION: 0,
    CANCELLED: 0,
    UNKNOWN: 0
  };

  const orderStateMap = new Map(); // cleanId -> state
  const unfulfilledOrders = [];
  const exceptionOrders = [];
  const rtoOrders = [];
  const transitOrders = [];
  const deliveredOrders = [];
  const ndrOrders = [];
  const cancelledOrders = [];

  for (const [cleanId, ord] of distinctCommercialOrders.entries()) {
    const relatedSr = srByOrderKey.get(cleanId) || [];
    const state = resolveOrderFulfillmentState(cleanId, relatedSr, ord);
    orderStateMap.set(cleanId, state);

    if (state === CANONICAL_SHIPMENT_STATUS.NEW) {
      portfolioCounts.UNFULFILLED++;
      unfulfilledOrders.push({ cleanId, ord, relatedSr });
    } else if (state === CANONICAL_SHIPMENT_STATUS.IN_TRANSIT) {
      portfolioCounts.IN_TRANSIT++;
      transitOrders.push({ cleanId, ord, relatedSr });
    } else if (state === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) {
      portfolioCounts.ACTIVE_NDR++;
      ndrOrders.push({ cleanId, ord, relatedSr });
    } else if (state === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
      portfolioCounts.DELIVERED++;
      deliveredOrders.push({ cleanId, ord, relatedSr });
    } else if (state === CANONICAL_SHIPMENT_STATUS.FINAL_RTO || state === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) {
      portfolioCounts.RTO++;
      rtoOrders.push({ cleanId, ord, relatedSr });
    } else if (state === CANONICAL_SHIPMENT_STATUS.EXCEPTION) {
      portfolioCounts.EXCEPTION++;
      exceptionOrders.push({ cleanId, ord, relatedSr });
    } else if (state === CANONICAL_SHIPMENT_STATUS.CANCELLED) {
      portfolioCounts.CANCELLED++;
      cancelledOrders.push({ cleanId, ord, relatedSr });
    } else {
      portfolioCounts.UNKNOWN++;
    }
  }

  console.log('\n=== RECONCILED COMMERCIAL ORDER-GRAIN PORTFOLIO PIPELINE ===');
  console.table(portfolioCounts);

  const totalCalculated = portfolioCounts.UNFULFILLED + 
                          portfolioCounts.IN_TRANSIT + 
                          portfolioCounts.ACTIVE_NDR + 
                          portfolioCounts.DELIVERED + 
                          portfolioCounts.RTO + 
                          portfolioCounts.EXCEPTION + 
                          portfolioCounts.CANCELLED + 
                          portfolioCounts.UNKNOWN;

  console.log(`Total Calculated Sum: ${totalCalculated} vs Total Distinct Commercial Orders: ${distinctCommercialOrders.size}`);
  console.log(`Exact 1:1 Invariant Match: ${totalCalculated === distinctCommercialOrders.size}`);

  console.log('\n--- UNFULFILLED BREAKDOWN (' + unfulfilledOrders.length + ' Orders) ---');
  const genuineNew = unfulfilledOrders.filter(u => u.relatedSr.length > 0 && u.relatedSr.some(r => r.raw_status === 'NEW'));
  const unpushed = unfulfilledOrders.filter(u => u.relatedSr.length === 0);
  console.log(`- Genuine Shiprocket Pre-Dispatch NEW: ${genuineNew.length}`);
  console.log(`- Shopify Never Pushed to Shiprocket: ${unpushed.length}`);
  console.log(`- Total Unfulfilled: ${genuineNew.length + unpushed.length}`);

  console.log('\n--- EXCEPTION BREAKDOWN (' + exceptionOrders.length + ' Distinct Orders) ---');
  console.table(exceptionOrders.map(e => ({
    orderId: e.cleanId,
    skus: Array.from(e.ord.skus).join(', '),
    srRows: e.relatedSr.map(r => `status: ${r.status}, raw: ${r.raw_status}`).join(' | ')
  })));

  process.exit(0);
}

testOrderGrainPipeline().catch(console.error);

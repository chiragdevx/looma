import 'dotenv/config';
import { queryAllAsync, queryOneAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

const normalizeSku = s => String(s || '').trim().toUpperCase();

async function traceDeliveryEnginePipeline() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  const products = await queryAllAsync(`
    SELECT * FROM products WHERE (tenant_id = $1 OR tenant_id IS NULL) AND status != 'archived'
  `, [tenantId]);
  console.log(`Active catalog products in DB: ${products.length}`);

  const rawPeriodLedgers = await queryAllAsync(`
    SELECT order_id, channel_order_id, sku, payment_mode, status, raw_status, order_date, channel_id, channel_name, pickup_location, pickup_location_id, awb_code, shipment_id 
    FROM shiprocket_ledger 
    WHERE (tenant_id = $1 OR tenant_id IS NULL) AND order_date >= $2 AND order_date <= $3
  `, [tenantId, startDate, endDate]);

  const periodLedgers = (rawPeriodLedgers || []).filter(l => matchesLogisticsScope(l, scope));
  console.log(`Scoped period ledgers: ${periodLedgers.length}`);

  const shopifyOrders = await queryAllAsync(`
    SELECT shopify_order_id, sku, payment_gateway, date, tags 
    FROM shopify_orders 
    WHERE (tenant_id = $1 OR tenant_id IS NULL) AND date >= $2 AND date <= $3
  `, [tenantId, startDate, endDate]);
  console.log(`Shopify orders in range: ${shopifyOrders.length}`);

  // Build skuShopifyOrdersMap
  const skuShopifyOrdersMap = new Map();
  for (const o of shopifyOrders) {
    const rawDate = String(o.date || '').split('T')[0].split(' ')[0];
    if (rawDate < startDate || rawDate > endDate) continue;
    const rawId = String(o.shopify_order_id || '').trim();
    const cleanId = rawId.replace(/^#/, '').trim();
    const nSku = normalizeSku(o.sku);
    if (!cleanId || !nSku) continue;

    const gw = String(o.payment_gateway || '').toUpperCase();
    const tags = String(o.tags || '').toLowerCase();
    let mode = 'UNKNOWN';
    const isCod = gw.includes('COD') || gw.includes('CASH ON DELIVERY') || gw.includes('MANUAL') || tags.includes('cod');
    const isPrep = gw.includes('PREPAID') || gw.includes('RAZORPAY') || gw.includes('PHONEPE') || 
                   gw.includes('PAYTM') || gw.includes('UPI') || gw.includes('ONLINE') || gw.includes('CARD') ||
                   tags.includes('prepaid') || tags.includes('upi') || tags.includes('razorpay');

    if (isCod && !isPrep) mode = 'COD';
    else if (isPrep && !isCod) mode = 'Prepaid';
    else if (isCod && isPrep) mode = 'COD';

    if (!skuShopifyOrdersMap.has(nSku)) skuShopifyOrdersMap.set(nSku, new Map());
    skuShopifyOrdersMap.get(nSku).set(cleanId, { orderId: cleanId, rawId, date: rawDate, paymentMode: mode });
  }

  // Index period Shiprocket ledger rows by order key
  const srByOrderKey = new Map();
  for (const l of periodLedgers) {
    const rawKeyCh = String(l.channel_order_id || '').trim().replace(/^#/, '');
    const rawKeyOrd = String(l.order_id || '').trim().replace(/^#/, '');
    const keys = [rawKeyCh, rawKeyOrd].filter(Boolean);
    for (const k of keys) {
      if (!srByOrderKey.has(k)) srByOrderKey.set(k, []);
      srByOrderKey.get(k).push(l);
    }
  }

  // Group active catalog products by distinct normalized SKU (logistics grain)
  const skuGroupMap = new Map();
  for (const p of products) {
    const nSku = normalizeSku(p.sku) || `UNMAPPED_${p.id}`;
    if (!skuGroupMap.has(nSku)) {
      skuGroupMap.set(nSku, { primaryProduct: p, variants: [] });
    }
    skuGroupMap.get(nSku).variants.push(p);
  }

  console.log(`Distinct catalog SKUs: ${skuGroupMap.size}`);

  let totalPortfolioOrders = 0;
  let portfolioUnfulfilled = 0;
  let portfolioInTransit = 0;
  let portfolioNdr = 0;
  let portfolioDelivered = 0;
  let portfolioRto = 0;
  let portfolioException = 0;
  let portfolioCancelled = 0;

  const skuBreakdowns = [];
  const unfulfilledOrdersList = [];
  const exceptionOrdersList = [];

  for (const [nSku, group] of skuGroupMap.entries()) {
    const p = group.primaryProduct;
    const shopifyOrders = skuShopifyOrdersMap.get(nSku) || new Map();
    const totalOrdersCount = shopifyOrders.size;

    let unfulfilled = 0, inTransit = 0, ndr = 0, delivered = 0, rto = 0, exception_ = 0, cancelled = 0;

    for (const ord of shopifyOrders.values()) {
      const cleanId = ord.orderId;
      const srRows = srByOrderKey.get(cleanId) || [];

      const realSrRows = srRows.filter(r => {
        const awb = String(r.awb_code || '');
        return !awb.startsWith('AWB-') && !awb.startsWith('PENDING_');
      });
      const candidateRows = realSrRows.length > 0 ? realSrRows : srRows;

      let orderStatus = CANONICAL_SHIPMENT_STATUS.NEW;
      if (candidateRows.length > 0) {
        const buckets = candidateRows.map(r => classifyShiprocketShipmentStatus(r.status, r.raw_status));
        if (buckets.includes(CANONICAL_SHIPMENT_STATUS.DELIVERED)) {
          orderStatus = CANONICAL_SHIPMENT_STATUS.DELIVERED;
        } else if (buckets.includes(CANONICAL_SHIPMENT_STATUS.FINAL_RTO)) {
          orderStatus = CANONICAL_SHIPMENT_STATUS.FINAL_RTO;
        } else if (buckets.includes(CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO)) {
          orderStatus = CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO;
        } else if (buckets.includes(CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR)) {
          orderStatus = CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR;
        } else if (buckets.includes(CANONICAL_SHIPMENT_STATUS.IN_TRANSIT)) {
          orderStatus = CANONICAL_SHIPMENT_STATUS.IN_TRANSIT;
        } else if (buckets.includes(CANONICAL_SHIPMENT_STATUS.EXCEPTION)) {
          orderStatus = CANONICAL_SHIPMENT_STATUS.EXCEPTION;
        } else if (buckets.includes(CANONICAL_SHIPMENT_STATUS.CANCELLED)) {
          orderStatus = CANONICAL_SHIPMENT_STATUS.CANCELLED;
        } else {
          orderStatus = CANONICAL_SHIPMENT_STATUS.NEW;
        }
      }

      if (orderStatus === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
        delivered++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.FINAL_RTO || orderStatus === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) {
        rto++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) {
        ndr++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.IN_TRANSIT) {
        inTransit++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.CANCELLED) {
        cancelled++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.EXCEPTION) {
        exception_++;
        exceptionOrdersList.push({ orderId: cleanId, sku: nSku, candidateRows });
      } else {
        unfulfilled++;
        unfulfilledOrdersList.push({ orderId: cleanId, sku: nSku, candidateRows });
      }
    }

    const skuTotal = unfulfilled + inTransit + ndr + delivered + rto + exception_ + cancelled;
    totalPortfolioOrders += skuTotal;
    portfolioUnfulfilled += unfulfilled;
    portfolioInTransit += inTransit;
    portfolioNdr += ndr;
    portfolioDelivered += delivered;
    portfolioRto += rto;
    portfolioException += exception_;
    portfolioCancelled += cancelled;

    if (skuTotal > 0) {
      skuBreakdowns.push({
        sku: nSku,
        name: p.title || p.product_name,
        orders: skuTotal,
        unf: unfulfilled,
        transit: inTransit,
        ndr,
        del: delivered,
        rto,
        exc: exception_,
        canc: cancelled
      });
    }
  }

  console.log('\n=== CURRENT LOOMA PORTFOLIO PIPELINE BREAKDOWN ===');
  console.log(`Total Scoped Catalog Orders: ${totalPortfolioOrders}`);
  console.log(`Unfulfilled: ${portfolioUnfulfilled}`);
  console.log(`Transit: ${portfolioInTransit}`);
  console.log(`NDR: ${portfolioNdr}`);
  console.log(`Delivered: ${portfolioDelivered}`);
  console.log(`RTO: ${portfolioRto}`);
  console.log(`Exception: ${portfolioException}`);
  console.log(`Cancelled: ${portfolioCancelled}`);
  console.log(`Sum: ${portfolioUnfulfilled + portfolioInTransit + portfolioNdr + portfolioDelivered + portfolioRto + portfolioException + portfolioCancelled}`);

  console.log('\nTop SKU Breakdown:');
  console.table(skuBreakdowns.sort((a, b) => b.orders - a.orders).slice(0, 15));

  console.log('\n=== ALL UNFULFILLED ORDERS (Total: ' + unfulfilledOrdersList.length + ') ===');
  console.table(unfulfilledOrdersList.map(u => ({
    orderId: u.orderId,
    sku: u.sku,
    hasCandidateRows: u.candidateRows.length > 0,
    rawStatuses: u.candidateRows.map(r => r.raw_status).join(', ')
  })));

  console.log('\n=== ALL EXCEPTION ORDERS (Total: ' + exceptionOrdersList.length + ') ===');
  console.table(exceptionOrdersList.map(e => ({
    orderId: e.orderId,
    sku: e.sku,
    rawStatuses: e.candidateRows.map(r => r.raw_status).join(', ')
  })));

  process.exit(0);
}

traceDeliveryEnginePipeline().catch(console.error);

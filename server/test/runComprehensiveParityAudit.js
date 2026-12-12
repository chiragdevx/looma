import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

const normalizeOrderKey = (id) => String(id || '').trim().replace(/^#/, '');

async function runComprehensiveParityAudit() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  console.log('================================================================================');
  console.log('COMPREHENSIVE FINAL SHIPROCKET DATA ACCURACY PASS & GRAIN BRIDGE AUDIT');
  console.log('================================================================================\n');

  // 1. Saved Scope
  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  console.log('1. EXACT SAVED LOGISTICS SCOPE:');
  console.log(JSON.stringify(scope, null, 2));

  // 2. Fetch all Shopify Orders in Date Range
  const shopifyOrdersRaw = await queryAllAsync(`
    SELECT shopify_order_id, sku, payment_gateway, date, tags, total_gmv, quantity
    FROM shopify_orders
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
      AND date >= $2
      AND date <= $3
  `, [tenantId, startDate, endDate]);

  const distinctShopifyOrders = new Map();
  for (const o of shopifyOrdersRaw) {
    const oid = normalizeOrderKey(o.shopify_order_id);
    if (!distinctShopifyOrders.has(oid)) {
      distinctShopifyOrders.set(oid, {
        orderId: oid,
        date: o.date,
        paymentGateway: o.payment_gateway,
        lineItems: []
      });
    }
    distinctShopifyOrders.get(oid).lineItems.push(o);
  }
  console.log(`\n2. TOTAL SHOPIFY COMMERCIAL ORDERS IN RANGE: ${distinctShopifyOrders.size}`);
  console.log(`   Total SKU Line-Items: ${shopifyOrdersRaw.length}`);

  // 3. Fetch all Shiprocket Ledger Rows in Date Range
  const srRowsRaw = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
      AND order_date >= $2
      AND order_date <= $3
  `, [tenantId, startDate, endDate]);

  const scopedSrRows = srRowsRaw.filter(r => matchesLogisticsScope(r, scope));
  console.log(`\n3. SHIPROCKET PROVIDER ROWS IN RANGE:`);
  console.log(`   Total Raw Rows: ${srRowsRaw.length}`);
  console.log(`   In-Scope Rows (Shopify_9 + CUSTOM, warehouse): ${scopedSrRows.length}`);
  console.log(`   Out-of-Scope Rows Excluded: ${srRowsRaw.length - scopedSrRows.length}`);

  // 4. Provider-only vs Shopify matched crosswalk
  const matchedOrders = new Set();
  const providerOnlyRecords = [];
  const multiShipmentOrders = new Map();
  const replacementAwbs = [];

  const srByOrderKey = new Map();
  for (const r of scopedSrRows) {
    const oKeyCh = normalizeOrderKey(r.channel_order_id);
    const oKeyOrd = normalizeOrderKey(r.order_id);
    const oKey = oKeyCh || oKeyOrd;
    if (!oKey) continue;

    if (!srByOrderKey.has(oKey)) srByOrderKey.set(oKey, []);
    srByOrderKey.get(oKey).push(r);

    if (distinctShopifyOrders.has(oKey) || (oKeyCh && distinctShopifyOrders.has(oKeyCh)) || (oKeyOrd && distinctShopifyOrders.has(oKeyOrd))) {
      matchedOrders.add(oKey);
    } else {
      providerOnlyRecords.push(r);
    }
  }

  for (const [oKey, rows] of srByOrderKey.entries()) {
    if (rows.length > 1) {
      multiShipmentOrders.set(oKey, rows);
      const awbs = rows.map(r => r.awb_code).filter(Boolean);
      const uniqueAwbs = new Set(awbs);
      if (uniqueAwbs.size > 1) {
        replacementAwbs.push({ orderId: oKey, awbs: Array.from(uniqueAwbs) });
      }
    }
  }

  const shopifyOnlyUnmatched = [];
  for (const [oKey, o] of distinctShopifyOrders.entries()) {
    if (!srByOrderKey.has(oKey)) {
      shopifyOnlyUnmatched.push(oKey);
    }
  }

  console.log(`\n4. POPULATION CROSSWALK:`);
  console.log(`   Matched Shopify Orders: ${matchedOrders.size}`);
  console.log(`   Shopify-Only Unmatched Orders (Unfulfilled/Never Pushed): ${shopifyOnlyUnmatched.length}`);
  console.log(`   Provider-Only Scoped Records (e.g. standalone CUSTOM/direct): ${providerOnlyRecords.length}`);
  console.log(`   Multi-Shipment Orders: ${multiShipmentOrders.size}`);
  console.log(`   Orders with Multiple/Replaced AWBs: ${replacementAwbs.length}`);

  // 5. LOOMA Delivery Rate Engine Calculation & Stats
  const deliveryRatesResult = await getAllProductDeliveryRates({
    tenantId,
    startDate,
    endDate
  });

  const pStats = deliveryRatesResult.portfolioStats;
  console.log(`\n5. LOOMA DELIVERY RATE ENGINE PORTFOLIO PIPELINE:`);
  console.log(`   Total Displayed Orders: ${pStats.totalShopifyOrders}`);
  console.log(`   Unfulfilled: ${pStats.unfulfilled}`);
  console.log(`   In Transit:  ${pStats.inTransit}`);
  console.log(`   NDR:         ${pStats.ndr}`);
  console.log(`   Delivered:   ${pStats.delivered}`);
  console.log(`   RTO:         ${pStats.rto}`);
  console.log(`   Exception:   ${pStats.exception}`);
  console.log(`   Cancelled:   ${pStats.cancelled}`);
  console.log(`   Unknown:     ${pStats.unknown}`);

  const loomaSum = pStats.unfulfilled + pStats.inTransit + pStats.ndr +
                   pStats.delivered + pStats.rto + pStats.exception +
                   pStats.cancelled + pStats.unknown;

  console.log(`   Pipeline Sum: ${loomaSum} vs Total Orders: ${pStats.totalShopifyOrders}`);
  console.log(`   Exact 1:1 Invariant Match: ${loomaSum === pStats.totalShopifyOrders}`);

  // 6. Passbook / Freight linkage audit
  const passbookRows = await queryAllAsync(`
    SELECT * FROM shiprocket_passbook
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
  `, [tenantId]).catch(() => []);

  console.log(`\n6. PASSBOOK / FREIGHT AUDIT:`);
  console.log(`   Total Passbook Records in DB: ${passbookRows.length}`);
  if (passbookRows.length > 0) {
    const linkedPassbook = passbookRows.filter(p => {
      const awb = String(p.awb_code || '').trim();
      const oid = String(p.order_id || '').trim();
      return (awb && scopedSrRows.some(r => r.awb_code === awb)) || (oid && scopedSrRows.some(r => r.order_id === oid || r.channel_order_id === oid));
    });
    console.log(`   Linked in-scope passbook charges: ${linkedPassbook.length}`);
    console.log(`   Unlinked / out-of-scope passbook charges: ${passbookRows.length - linkedPassbook.length}`);
  }

  // 7. Data Health & Tracking Coverage
  const shipmentsWithTracking = scopedSrRows.filter(r => r.awb_code && !r.awb_code.startsWith('AWB-') && !r.awb_code.startsWith('PENDING_'));
  const shipmentsMissingTracking = scopedSrRows.filter(r => !r.awb_code || r.awb_code.startsWith('AWB-') || r.awb_code.startsWith('PENDING_'));
  console.log(`\n7. DATA HEALTH COVERAGE:`);
  console.log(`   Scoped Shipments with Courier AWB / Tracking: ${shipmentsWithTracking.length}`);
  console.log(`   Scoped Shipments Pending / Placeholder AWB: ${shipmentsMissingTracking.length}`);

  process.exit(0);
}

runComprehensiveParityAudit().catch(console.error);

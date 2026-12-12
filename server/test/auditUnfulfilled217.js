import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

const normalizeOrderKey = (id) => String(id || '').trim().replace(/^#/, '');

async function auditUnfulfilledPopulation() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  console.log('================================================================================');
  console.log('FORENSIC AUDIT OF THE ~217 "UNFULFILLED" POPULATION (May 29 – Aug 27)');
  console.log('================================================================================\n');

  // 1. Saved Scope
  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  console.log('Active Saved Scope:', JSON.stringify(scope, null, 2));

  // 2. Fetch all Shopify Orders in Date Range
  const shopifyOrdersRaw = await queryAllAsync(`
    SELECT shopify_order_id, date, sku, product_name, payment_gateway,
           total_gmv, financial_status, fulfillment_status
    FROM shopify_orders
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
      AND date >= $2 AND date <= $3
  `, [tenantId, startDate, endDate]);

  const distinctShopifyOrders = new Map();
  for (const o of shopifyOrdersRaw) {
    const oid = normalizeOrderKey(o.shopify_order_id);
    if (!distinctShopifyOrders.has(oid)) {
      distinctShopifyOrders.set(oid, {
        orderId: oid,
        date: o.date,
        paymentGateway: o.payment_gateway,
        financialStatus: o.financial_status,
        fulfillmentStatus: o.fulfillment_status,
        lineItems: []
      });
    }
    distinctShopifyOrders.get(oid).lineItems.push(o);
  }
  console.log(`Total Distinct Shopify Orders in Range: ${distinctShopifyOrders.size}`);

  // 3. Fetch all Shiprocket Ledger Rows in Date Range
  const srRowsRaw = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
      AND order_date >= $2 AND order_date <= $3
  `, [tenantId, startDate, endDate]);

  const scopedSrRows = srRowsRaw.filter(r => matchesLogisticsScope(r, scope));
  console.log(`Total Scoped Shiprocket Rows: ${scopedSrRows.length}`);

  // Index Shiprocket rows by order key
  const srByOrderKey = new Map();
  for (const r of scopedSrRows) {
    const oKeyCh = normalizeOrderKey(r.channel_order_id);
    const oKeyOrd = normalizeOrderKey(r.order_id);
    if (oKeyCh) {
      if (!srByOrderKey.has(oKeyCh)) srByOrderKey.set(oKeyCh, []);
      srByOrderKey.get(oKeyCh).push(r);
    }
    if (oKeyOrd && oKeyOrd !== oKeyCh) {
      if (!srByOrderKey.has(oKeyOrd)) srByOrderKey.set(oKeyOrd, []);
      srByOrderKey.get(oKeyOrd).push(r);
    }
  }

  // Identify all Shopify orders that previously fell into "Unfulfilled" (meaning candidateRows had no terminal/transit/exception/cancelled status or candidateRows was empty)
  const oldUnfulfilledList = [];
  const matchedList = [];

  for (const [oid, shopifyOrder] of distinctShopifyOrders.entries()) {
    const srRows = srByOrderKey.get(oid) || [];
    if (srRows.length === 0) {
      oldUnfulfilledList.push({
        oid,
        date: shopifyOrder.date,
        financialStatus: shopifyOrder.financialStatus,
        fulfillmentStatus: shopifyOrder.fulfillmentStatus,
        paymentGateway: shopifyOrder.paymentGateway,
        srRowsCount: 0,
        reason: 'NO_SHIPROCKET_MATCH'
      });
    } else {
      matchedList.push({ oid, srRows });
    }
  }

  console.log(`\nTotal Old Unfulfilled (Unmatched Shopify Orders): ${oldUnfulfilledList.length}`);

  // Breakdown oldUnfulfilledList by Date / Month
  const byMonth = new Map();
  const byFinancialStatus = new Map();
  const byFulfillmentStatus = new Map();

  for (const item of oldUnfulfilledList) {
    const m = (item.date || '').slice(0, 7); // YYYY-MM
    byMonth.set(m, (byMonth.get(m) || 0) + 1);

    const fin = String(item.financialStatus || 'empty').toLowerCase();
    byFinancialStatus.set(fin, (byFinancialStatus.get(fin) || 0) + 1);

    const ful = String(item.fulfillmentStatus || 'empty').toLowerCase();
    byFulfillmentStatus.set(ful, (byFulfillmentStatus.get(ful) || 0) + 1);
  }

  console.log('\n--- BREAKDOWN BY MONTH ---');
  for (const [m, c] of byMonth.entries()) {
    console.log(`  ${m} => ${c} orders`);
  }

  console.log('\n--- BREAKDOWN BY FINANCIAL STATUS ---');
  for (const [fin, c] of byFinancialStatus.entries()) {
    console.log(`  financial_status: '${fin}' => ${c} orders`);
  }

  console.log('\n--- BREAKDOWN BY FULFILLMENT STATUS (SHOPIFY) ---');
  for (const [ful, c] of byFulfillmentStatus.entries()) {
    console.log(`  fulfillment_status: '${ful}' => ${c} orders`);
  }

  // Check recent unfulfilled orders (e.g. within last 7-14 days vs historical > 30 days)
  const recentUnmatched = oldUnfulfilledList.filter(o => o.date >= '2026-08-14');
  const historicalUnmatched = oldUnfulfilledList.filter(o => o.date < '2026-08-14');
  console.log(`\nRecent Unmatched Orders (Aug 14 – Aug 27): ${recentUnmatched.length}`);
  console.log(`Historical Unmatched Orders (< Aug 14): ${historicalUnmatched.length}`);

  console.log('\nSample Recent Unmatched:', recentUnmatched.slice(0, 10));
  console.log('\nSample Historical Unmatched:', historicalUnmatched.slice(0, 5));

  process.exit(0);
}

auditUnfulfilledPopulation().catch(console.error);

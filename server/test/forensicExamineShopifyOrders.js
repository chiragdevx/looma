import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function forensicExamineShopifyOrders() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  const rows = await queryAllAsync(`
    SELECT id, shopify_order_id, date, sku, product_id, product_name, payment_gateway, total_gmv
    FROM shopify_orders
    WHERE (tenant_id = $1)
      AND date >= $2 AND date <= $3
  `, [tenantId, startDate, endDate]);

  console.log(`Total shopify_orders for tenant 'buddhaji' in range: ${rows.length}`);

  const testRows = rows.filter(r => r.shopify_order_id.includes('test') || r.shopify_order_id.startsWith('ORD_AUTO_'));
  const realRows = rows.filter(r => !r.shopify_order_id.includes('test') && !r.shopify_order_id.startsWith('ORD_AUTO_'));

  console.log(`  Synthetic / Test rows inside 'buddhaji': ${testRows.length}`);
  console.log(`  Real Commercial Merchant rows inside 'buddhaji': ${realRows.length}`);

  console.log('\n--- Real Merchant Orders breakdown ---');
  console.log(`Real rows count: ${realRows.length}`);
  const realOids = new Set(realRows.map(r => r.shopify_order_id.replace(/^#/, '')));
  console.log(`Distinct Real Order IDs: ${realOids.size}`);

  // Check how many of these real order IDs match shiprocket_ledger
  const srRows = await queryAllAsync(`
    SELECT channel_order_id, order_id, status, raw_status, awb_code
    FROM shiprocket_ledger
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
      AND order_date >= $2 AND order_date <= $3
  `, [tenantId, startDate, endDate]);

  const srOrderKeys = new Set();
  for (const r of srRows) {
    if (r.channel_order_id) srOrderKeys.add(r.channel_order_id.replace(/^#/, ''));
    if (r.order_id) srOrderKeys.add(r.order_id.replace(/^#/, ''));
  }

  const realMatched = [];
  const realUnmatched = [];

  for (const oid of realOids) {
    if (srOrderKeys.has(oid)) realMatched.push(oid);
    else realUnmatched.push(oid);
  }

  console.log(`  Real Matched with Shiprocket: ${realMatched.length}`);
  console.log(`  Real Unmatched with Shiprocket: ${realUnmatched.length}`);
  console.log(`  Real Unmatched Order IDs:`, realUnmatched);

  process.exit(0);
}

forensicExamineShopifyOrders().catch(console.error);

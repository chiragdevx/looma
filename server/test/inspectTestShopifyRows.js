import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function inspectTestShopifyRows() {
  const rows = await queryAllAsync(`
    SELECT id, shopify_order_id, date, sku, product_name, total_gmv, created_at
    FROM shopify_orders
    WHERE tenant_id = 'buddhaji'
      AND (id LIKE '%test%' OR id LIKE '%AUTO_%' OR sku LIKE '%AUTO_%' OR sku LIKE '%test%' OR product_name LIKE '%Auto Product%')
  `);

  console.log(`Total test rows in shopify_orders for buddhaji: ${rows.length}`);
  const distinctOids = new Set(rows.map(r => r.shopify_order_id));
  console.log(`Distinct Test Order IDs: ${distinctOids.size}`);
  console.log('Sample test rows:', rows.slice(0, 10));

  // Date distribution of test rows
  const byDate = new Map();
  for (const r of rows) {
    byDate.set(r.date, (byDate.get(r.date) || 0) + 1);
  }
  console.log('Test rows by date:', Object.fromEntries(byDate));

  process.exit(0);
}

inspectTestShopifyRows().catch(console.error);

import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function checkTestRows() {
  const rows = await queryAllAsync(`
    SELECT id, shopify_order_id, tenant_id, date, sku, product_name, total_gmv, created_at
    FROM shopify_orders
    WHERE shopify_order_id LIKE '%test%' OR shopify_order_id LIKE 'ORD_AUTO_%'
    LIMIT 20
  `);
  console.log('Sample test rows in shopify_orders:', rows);

  const countByTenant = await queryAllAsync(`
    SELECT tenant_id, COUNT(*) as count
    FROM shopify_orders
    WHERE shopify_order_id LIKE '%test%' OR shopify_order_id LIKE 'ORD_AUTO_%'
    GROUP BY tenant_id
  `);
  console.log('Test rows count by tenant:', countByTenant);

  process.exit(0);
}

checkTestRows().catch(console.error);

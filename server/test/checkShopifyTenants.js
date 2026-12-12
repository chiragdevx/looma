import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function checkShopifyTenants() {
  const rows = await queryAllAsync(`
    SELECT tenant_id, COUNT(*) as count, MIN(date) as min_date, MAX(date) as max_date,
           COUNT(CASE WHEN shopify_order_id LIKE '%test%' THEN 1 END) as test_orders_count
    FROM shopify_orders
    GROUP BY tenant_id
  `);

  console.log('=== shopify_orders grouped by tenant_id ===', rows);

  const testRows = await queryAllAsync(`
    SELECT id, shopify_order_id, tenant_id, date, sku, payment_gateway
    FROM shopify_orders
    WHERE shopify_order_id LIKE '%test%' OR tenant_id IS NULL OR tenant_id != 'buddhaji'
    LIMIT 20
  `);

  console.log('=== Sample non-buddhaji / test rows in shopify_orders ===', testRows);

  process.exit(0);
}

checkShopifyTenants().catch(console.error);

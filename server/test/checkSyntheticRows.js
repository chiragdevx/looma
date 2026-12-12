import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function checkSyntheticRows() {
  const syntheticShopify = await queryAllAsync(`
    SELECT count(*), sku 
    FROM shopify_orders 
    WHERE tenant_id = 'buddhaji' AND (shopify_order_id LIKE '%test%' OR sku LIKE '%test%' OR sku LIKE 'SKU_AUTO%' OR sku LIKE 'SKU_FALL%')
    GROUP BY sku
  `);
  console.log('Synthetic Shopify rows in buddhaji:');
  console.table(syntheticShopify);

  const realShopify = await queryAllAsync(`
    SELECT count(*) 
    FROM shopify_orders 
    WHERE tenant_id = 'buddhaji' AND NOT (shopify_order_id LIKE '%test%' OR sku LIKE '%test%' OR sku LIKE 'SKU_AUTO%' OR sku LIKE 'SKU_FALL%')
  `);
  console.log('Real Shopify rows in buddhaji:', realShopify[0].count);

  process.exit(0);
}

checkSyntheticRows().catch(console.error);

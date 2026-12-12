import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function checkTenants() {
  const shopifyTenants = await queryAllAsync(`
    SELECT DISTINCT tenant_id, count(*) as row_count 
    FROM shopify_orders 
    GROUP BY tenant_id
  `);
  console.log('Shopify tenants in DB:');
  console.table(shopifyTenants);

  const shiprocketTenants = await queryAllAsync(`
    SELECT DISTINCT tenant_id, count(*) as row_count 
    FROM shiprocket_ledger 
    GROUP BY tenant_id
  `);
  console.log('Shiprocket tenants in DB:');
  console.table(shiprocketTenants);

  process.exit(0);
}

checkTenants().catch(console.error);

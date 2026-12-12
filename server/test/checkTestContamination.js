import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function checkAllTablesForTestContamination() {
  console.log('=== Checking all tables for test contamination under buddhaji ===');

  const tables = ['shopify_orders', 'products', 'tracking_rows', 'shiprocket_ledger', 'meta_insights', 'product_cost_history'];

  for (const t of tables) {
    try {
      const res = await queryAllAsync(`
        SELECT COUNT(*) as test_count
        FROM ${t}
        WHERE (tenant_id = 'buddhaji')
          AND (id LIKE '%test%' OR id LIKE '%AUTO_%' OR sku LIKE '%AUTO_%' OR sku LIKE '%test%')
      `);
      console.log(`Table ${t}: test rows = ${res[0]?.test_count}`);
    } catch (e) {
      console.log(`Table ${t} check note:`, e.message);
    }
  }

  process.exit(0);
}

checkAllTablesForTestContamination().catch(console.error);

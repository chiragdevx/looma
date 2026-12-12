import 'dotenv/config';
import { executeAsync, queryAllAsync } from '../db/database.js';

async function cleanupTestFixtures() {
  console.log('=== Cleaning up contaminated test fixtures from buddhaji ===');

  const before = await queryAllAsync(`
    SELECT COUNT(*) as cnt FROM shopify_orders WHERE tenant_id = 'buddhaji'
  `);
  console.log('Total rows before:', before[0].cnt);

  await executeAsync(`
    DELETE FROM shopify_orders
    WHERE tenant_id = 'buddhaji'
      AND (id LIKE '%test_%' OR id LIKE 'shp_ORD_AUTO_%' OR shopify_order_id LIKE 'ORD_AUTO_%' OR id LIKE '%test_truth%')
  `);

  const after = await queryAllAsync(`
    SELECT COUNT(*) as cnt FROM shopify_orders WHERE tenant_id = 'buddhaji'
  `);
  console.log('Total rows after:', after[0].cnt);

  process.exit(0);
}

cleanupTestFixtures().catch(console.error);

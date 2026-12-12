import { queryAllAsync } from '../db/database.js';

async function findVhalamData() {
  const ledgerRows = await queryAllAsync(`
    SELECT COUNT(*) as count, channel_id, channel_name, pickup_location
    FROM shiprocket_ledger
    WHERE channel_id = '10743992' OR channel_name LIKE '%Vhalam%'
    GROUP BY channel_id, channel_name, pickup_location
  `);
  console.log('=== Vhalam rows in shiprocket_ledger ===');
  console.table(ledgerRows);

  const shopifyOrders = await queryAllAsync(`
    SELECT COUNT(*) as count
    FROM shopify_orders
    WHERE shopify_order_id LIKE '%V20202525M%' OR shopify_order_id LIKE '%V2020%'
  `);
  console.log('=== Vhalam orders in shopify_orders ===');
  console.table(shopifyOrders);
}

findVhalamData().catch(console.error);

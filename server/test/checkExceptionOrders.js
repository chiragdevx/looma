import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function checkExceptionOrders() {
  const ids = ['B26376806J', 'B26378006J', 'B26386006J', 'B26385606J'];
  for (const id of ids) {
    const rows = await queryAllAsync(`
      SELECT order_id, channel_order_id, sku, status, raw_status, eventual_outcome, order_date 
      FROM shiprocket_ledger 
      WHERE channel_order_id LIKE $1 OR order_id LIKE $1
    `, [`%${id}%`]);
    console.log(`Order ${id}:`, rows);
  }
  process.exit(0);
}

checkExceptionOrders().catch(console.error);

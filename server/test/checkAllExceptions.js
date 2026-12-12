import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function checkAllExceptions() {
  const rows = await queryAllAsync(`
    SELECT order_id, channel_order_id, sku, status, raw_status, eventual_outcome, order_date 
    FROM shiprocket_ledger 
    WHERE status = 'EXCEPTION' OR raw_status = '15' OR raw_status = '13' OR raw_status = '14'
  `);
  console.log('Exception rows in shiprocket_ledger:', rows);
  process.exit(0);
}

checkAllExceptions().catch(console.error);

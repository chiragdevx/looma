import { queryAllAsync } from '../db/database.js';

async function checkB26355406J() {
  const rows = await queryAllAsync(`
    SELECT awb_code, order_id, channel_order_id, status, raw_status
    FROM shiprocket_ledger
    WHERE channel_order_id LIKE '%B26355406J%' OR order_id LIKE '%B26355406J%'
  `);
  console.table(rows);
}

checkB26355406J().catch(console.error);

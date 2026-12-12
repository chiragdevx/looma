import { queryAllAsync } from '../db/database.js';

async function checkTotalLedgerCount() {
  const [{ count }] = await queryAllAsync(`SELECT COUNT(*) as count FROM shiprocket_ledger WHERE tenant_id = 'buddhaji'`);
  console.log(`Total in-scope rows in shiprocket_ledger for buddhaji: ${count}`);
}

checkTotalLedgerCount().catch(console.error);

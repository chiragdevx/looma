import { queryAllAsync } from '../db/database.js';

async function checkColumns() {
  const cols = await queryAllAsync(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'shiprocket_ledger'
  `);
  console.log('shiprocket_ledger columns:', cols.map(c => c.column_name));
  process.exit(0);
}

checkColumns().catch(console.error);

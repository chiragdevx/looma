import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

async function run() {
  const tables = await queryAllAsync("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
  console.log('Tables in database:', tables.map(t => t.table_name));

  // Check if there are tracking tables
  for (const t of ['tracking_rows', 'shiprocket_tracking', 'mcp_sync_logs', 'shiprocket_ledger']) {
    if (tables.some(row => row.table_name === t)) {
      const count = await queryAllAsync(`SELECT count(*) FROM ${t}`);
      console.log(`Table ${t} count:`, count[0].count);
    }
  }

  process.exit(0);
}

run().catch(e => { console.error(e); process.exit(1); });

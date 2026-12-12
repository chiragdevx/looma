import 'dotenv/config';
import { queryAllAsync, queryOneAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function run() {
  const cols = await queryAllAsync("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'shiprocket_ledger'");
  console.log('Columns in shiprocket_ledger:', cols.map(c => c.column_name));

  const scope = await getLogisticsScope('buddhaji', 'shiprocket');
  console.log('Saved logistics scope for buddhaji:', JSON.stringify(scope, null, 2));

  const totalRows = await queryOneAsync("SELECT count(*) FROM shiprocket_ledger WHERE tenant_id = 'buddhaji' OR tenant_id IS NULL");
  console.log('Total shiprocket_ledger rows:', totalRows.count);

  const hadNdrRows = await queryAllAsync("SELECT count(*), had_ndr, eventual_outcome FROM shiprocket_ledger WHERE tenant_id = 'buddhaji' OR tenant_id IS NULL GROUP BY had_ndr, eventual_outcome");
  console.log('had_ndr grouping:', hadNdrRows);

  const sampleNdr = await queryOneAsync("SELECT awb_code, order_id, status, raw_status, had_ndr, first_ndr_at, latest_ndr_at, ndr_attempt_count, eventual_outcome, eventual_outcome_at, tracking_history, order_date FROM shiprocket_ledger WHERE had_ndr = true LIMIT 1");
  console.log('Sample had_ndr row:', JSON.stringify(sampleNdr, null, 2));

  process.exit(0);
}

run().catch(e => { console.error(e); process.exit(1); });

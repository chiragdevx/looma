import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope } from '../services/logisticsScopeService.js';

async function checkScope() {
  const tenantId = 'buddhaji';
  const conn = await queryAllAsync(`SELECT * FROM logistics_connections WHERE tenant_id = $1`, [tenantId]);
  const channels = await queryAllAsync(`SELECT * FROM logistics_scope_channels WHERE tenant_id = $1`, [tenantId]);
  const pickups = await queryAllAsync(`SELECT * FROM logistics_scope_pickup_locations WHERE tenant_id = $1`, [tenantId]);
  const parsedScope = await getLogisticsScope(tenantId, 'shiprocket');

  console.log('=== DB Connections ===', conn);
  console.log('=== DB Channels ===', channels);
  console.log('=== DB Pickups ===', pickups);
  console.log('=== Parsed Scope ===', JSON.stringify(parsedScope, null, 2));
  process.exit(0);
}

checkScope().catch(console.error);

import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function checkScopeDetails() {
  const tenantId = 'buddhaji';
  const pickups = await queryAllAsync(`SELECT * FROM logistics_scope_pickup_locations WHERE tenant_id = $1`, [tenantId]);
  const channels = await queryAllAsync(`SELECT * FROM logistics_scope_channels WHERE tenant_id = $1`, [tenantId]);
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  console.log('=== Scope Pickups Rows ===', pickups);
  console.log('=== Scope Channels Rows ===', channels);
  console.log('=== Parsed Scope ===', JSON.stringify(scope, null, 2));

  // Test a custom row with pickup = warehouse
  const customRow = {
    channel_id: '6566908',
    channel_name: 'CUSTOM (6566908)',
    pickup_location: 'warehouse',
    pickup_location_id: ''
  };
  console.log('matchesLogisticsScope for customRow:', matchesLogisticsScope(customRow, scope));

  process.exit(0);
}

checkScopeDetails().catch(console.error);

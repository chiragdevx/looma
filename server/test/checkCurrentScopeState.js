import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function checkScope() {
  const channels = await queryAllAsync(`SELECT * FROM logistics_scope_channels WHERE tenant_id = 'buddhaji'`);
  console.log('=== logistics_scope_channels in DB ===');
  console.table(channels);

  const pickups = await queryAllAsync(`SELECT * FROM logistics_scope_pickup_locations WHERE tenant_id = 'buddhaji'`);
  console.log('=== logistics_scope_pickup_locations in DB ===');
  console.table(pickups);

  const scope = await getLogisticsScope('buddhaji', 'shiprocket');
  console.log('\n=== Resolved Scope Object ===');
  console.log(JSON.stringify(scope, null, 2));

  const distinctChannelsInLedger = await queryAllAsync(`
    SELECT channel_id, channel_name, pickup_location, COUNT(*) as count
    FROM shiprocket_ledger
    WHERE tenant_id = 'buddhaji'
    GROUP BY channel_id, channel_name, pickup_location
    ORDER BY count DESC
  `);
  console.log('\n=== Distinct Channel/Pickup in shiprocket_ledger ===');
  console.table(distinctChannelsInLedger);

  // Check how many match vs don't match scope
  const allLedgers = await queryAllAsync(`SELECT * FROM shiprocket_ledger WHERE tenant_id = 'buddhaji'`);
  let matched = 0, excluded = 0;
  const excludedBreakdown = {};
  for (const row of allLedgers) {
    if (matchesLogisticsScope(row, scope)) {
      matched++;
    } else {
      excluded++;
      const k = `channel_id: ${row.channel_id} (${row.channel_name}) | pickup: ${row.pickup_location}`;
      excludedBreakdown[k] = (excludedBreakdown[k] || 0) + 1;
    }
  }
  console.log(`\nTotal rows: ${allLedgers.length} | In-Scope: ${matched} | Excluded: ${excluded}`);
  console.log('=== Excluded Rows Breakdown ===');
  console.table(excludedBreakdown);
}

checkScope().catch(console.error);

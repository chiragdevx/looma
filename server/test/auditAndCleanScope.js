import { queryAllAsync, executeAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function auditAndCleanScope() {
  const scope = await getLogisticsScope('buddhaji', 'shiprocket');
  const allRows = await queryAllAsync(`SELECT * FROM shiprocket_ledger WHERE tenant_id = 'buddhaji'`);

  const outOfScopeIds = [];
  for (const r of allRows) {
    if (!matchesLogisticsScope(r, scope)) {
      outOfScopeIds.push(r.id || r.awb_code);
    }
  }

  console.log(`Total rows for buddhaji: ${allRows.length}`);
  console.log(`Out of scope rows to clean: ${outOfScopeIds.length}`);

  if (outOfScopeIds.length > 0) {
    // Delete out of scope rows
    const res = await executeAsync(`
      DELETE FROM shiprocket_ledger 
      WHERE tenant_id = 'buddhaji'
        AND (
          channel_id = '10743992' 
          OR channel_name LIKE '%Vhalam%'
          OR pickup_location = 'Vhalam WH'
          OR (channel_id = '' AND channel_name = '')
          OR (channel_id = '10743985' AND pickup_location != 'warehouse')
          OR (channel_id = '6566908' AND pickup_location != 'warehouse')
          OR (channel_id = '11788947' AND pickup_location != '7775931' AND pickup_location != 'warehouse')
        )
    `);
    console.log('Cleaned out-of-scope rows.');
  }

  const remainingRows = await queryAllAsync(`SELECT * FROM shiprocket_ledger WHERE tenant_id = 'buddhaji'`);
  console.log(`Remaining in-scope rows for buddhaji: ${remainingRows.length}`);

  const remainingBreakdown = {};
  for (const r of remainingRows) {
    const k = `channel_id: ${r.channel_id} (${r.channel_name}) | pickup: ${r.pickup_location}`;
    remainingBreakdown[k] = (remainingBreakdown[k] || 0) + 1;
  }
  console.table(remainingBreakdown);
}

auditAndCleanScope().catch(console.error);

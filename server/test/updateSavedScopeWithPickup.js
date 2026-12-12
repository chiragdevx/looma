import 'dotenv/config';
import { saveLogisticsScope, getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { queryAllAsync } from '../db/database.js';

async function updateAndVerifyScope() {
  const tenantId = 'buddhaji';

  // Save the canonical scope with warehouse pickup restriction
  await saveLogisticsScope({
    tenantId,
    provider: 'shiprocket',
    channels: [
      {
        channelId: '10743985',
        channelName: 'Shopify_9',
        pickupLocations: [
          { pickupLocationId: 'warehouse', pickupLocationName: 'warehouse' }
        ]
      },
      {
        channelId: '6566908',
        channelName: 'CUSTOM',
        pickupLocations: [
          { pickupLocationId: 'warehouse', pickupLocationName: 'warehouse' }
        ]
      }
    ]
  });

  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  console.log('=== Saved Scope Verification ===', JSON.stringify(scope, null, 2));

  // Test against Shiprocket ledger rows for Last 90 Days
  const rows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
  `, [tenantId]);

  console.log('Total Ledger Rows in DB:', rows.length);

  const inScopeRows = rows.filter(r => matchesLogisticsScope(r, scope));
  console.log('Total in-scope rows across all time:', inScopeRows.length);

  process.exit(0);
}

updateAndVerifyScope().catch(console.error);

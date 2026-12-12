import 'dotenv/config';
import { saveLogisticsScope, getLogisticsScope } from '../services/logisticsScopeService.js';

async function updateScope() {
  const tenantId = 'buddhaji';
  const provider = 'shiprocket';

  const updated = await saveLogisticsScope({
    tenantId,
    provider,
    channels: [
      {
        channelId: '10743985',
        channelName: 'Shopify_9',
        pickupLocations: null // all or warehouse
      },
      {
        channelId: '6566908',
        channelName: 'CUSTOM',
        pickupLocations: null
      }
    ]
  });

  console.log('Updated Logistics Scope:');
  console.log(JSON.stringify(updated, null, 2));

  const fetched = await getLogisticsScope(tenantId, provider);
  console.log('Fetched Logistics Scope:');
  console.log(JSON.stringify(fetched, null, 2));

  process.exit(0);
}

updateScope().catch(console.error);

import { saveLogisticsScope } from '../services/logisticsScopeService.js';

async function restoreScope() {
  const scope = await saveLogisticsScope({
    tenantId: 'buddhaji',
    provider: 'shiprocket',
    channels: [
      {
        channelId: '10743985',
        channelName: 'Shopify_9',
        pickupLocations: ['warehouse']
      },
      {
        channelId: '6566908',
        channelName: 'CUSTOM',
        pickupLocations: ['warehouse']
      }
    ]
  });
  console.log('Restored Buddhaji Scope:', JSON.stringify(scope, null, 2));
  process.exit(0);
}

restoreScope().catch(console.error);

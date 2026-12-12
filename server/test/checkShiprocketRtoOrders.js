import { shiprocketFetch } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function checkShiprocketRtoOrders() {
  console.log('=== QUERYING SHIPROCKET ORDERS WITH RTO STATUS ===\n');
  const logisticsScope = await getLogisticsScope('buddhaji', 'shiprocket');

  // Let's test filter_by or query orders
  let rtoTotalAllChannels = 0;
  let rtoTotalInScope = 0;
  const channelBreakdown = {};

  for (let page = 1; page <= 20; page++) {
    const res = await shiprocketFetch('/orders', {
      filter_by: 'rto',
      page,
      per_page: 100
    });

    const orders = res.data?.data || [];
    if (orders.length === 0) break;

    for (const o of orders) {
      rtoTotalAllChannels++;
      const chName = o.channel_name || o.channel || o.channel_id || 'UNKNOWN';
      channelBreakdown[chName] = (channelBreakdown[chName] || 0) + 1;

      const inScope = matchesLogisticsScope({
        channel_id: String(o.channel_id || ''),
        channel_name: String(o.channel_name || o.channel || ''),
        pickup_location: String(o.pickup_location || o.pickup_location_name || ''),
        pickup_location_id: String(o.pickup_location_id || '')
      }, logisticsScope);

      if (inScope) {
        rtoTotalInScope++;
      }
    }
  }

  console.log(`Shiprocket API RTO orders across all channels: ${rtoTotalAllChannels}`);
  console.log(`Shiprocket API RTO orders in Buddhaji active scope: ${rtoTotalInScope}`);
  console.log('\n--- RTO Orders by Channel in Shiprocket ---');
  console.table(channelBreakdown);
}

checkShiprocketRtoOrders().catch(console.error);

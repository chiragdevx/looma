import { getShiprocketOrders, getShiprocketShipments } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function checkLiveShiprocketRtoCount() {
  console.log('=== CHECKING LIVE SHIPROCKET API FOR RTO COUNTS ===');
  
  const logisticsScope = await getLogisticsScope('buddhaji', 'shiprocket');
  console.log('Active Scope:', logisticsScope);

  // Let's sample shipments from Shiprocket API across pages
  let page = 1;
  let totalSampled = 0;
  let inScopeCount = 0;
  const statusCounts = {};

  while (page <= 10) {
    const res = await getShiprocketShipments({ page, perPage: 100 });
    const shipments = res.data?.data || [];
    if (shipments.length === 0) break;

    totalSampled += shipments.length;
    for (const s of shipments) {
      const channelId = String(s.channel_id || '').trim();
      const channelName = String(s.channel_name || s.channel || '').trim();
      const pickupLocation = String(s.pickup_location || s.pickup_location_name || '').trim();
      const pickupLocationId = String(s.pickup_location_id || '').trim();

      const inScope = matchesLogisticsScope({
        channel_id: channelId,
        channel_name: channelName,
        pickup_location: pickupLocation,
        pickup_location_id: pickupLocationId
      }, logisticsScope);

      if (inScope) {
        inScopeCount++;
        const st = String(s.status || s.current_status || 'UNKNOWN').trim().toUpperCase();
        statusCounts[st] = (statusCounts[st] || 0) + 1;
      }
    }
    page++;
  }

  console.log(`\nSampled ${totalSampled} shipments from API (${inScopeCount} in-scope):`);
  console.table(statusCounts);
}

checkLiveShiprocketRtoCount().catch(console.error);

import { shiprocketFetch } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function testRtoScopeMatching() {
  console.log('=== TESTING RTO SCOPE MATCHING ===\n');
  const logisticsScope = await getLogisticsScope('buddhaji', 'shiprocket');
  console.log('Active Scope Configuration:');
  console.log(JSON.stringify(logisticsScope, null, 2));

  const res = await shiprocketFetch('/orders', { filter_by: 'rto', page: 1, per_page: 100 });
  const orders = res.data?.data || [];

  let inScopeCount = 0;
  let outOfScopeCount = 0;
  const outOfScopeReasons = {};

  for (const o of orders) {
    const channelId = String(o.channel_id || '').trim();
    const channelName = String(o.channel_name || o.channel || '').trim();
    const pickupLocation = String(o.pickup_location || o.pickup_location_name || o.pickup_address_detail?.pickup_code || '').trim();
    const pickupLocationId = String(o.pickup_location_id || o.pickup_address_detail?.id || '').trim();

    const inScope = matchesLogisticsScope({
      channel_id: channelId,
      channel_name: channelName,
      pickup_location: pickupLocation,
      pickup_location_id: pickupLocationId
    }, logisticsScope);

    if (inScope) {
      inScopeCount++;
    } else {
      outOfScopeCount++;
      const reasonKey = `ch:${channelId}(${channelName}) | loc:${pickupLocation}(${pickupLocationId})`;
      outOfScopeReasons[reasonKey] = (outOfScopeReasons[reasonKey] || 0) + 1;
    }
  }

  console.log(`\nPage 1 RTO Orders: In Scope = ${inScopeCount}, Out of Scope = ${outOfScopeCount}`);
  console.log('\n--- Reasons for Out of Scope RTO Orders ---');
  console.table(outOfScopeReasons);
}

testRtoScopeMatching().catch(console.error);

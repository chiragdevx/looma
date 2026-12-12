import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

async function detailedLast30DaysAudit() {
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });
  console.log(`Analyzing Last 30 Days Range: ${cleanStart} to ${cleanEnd}`);

  const scope = await getLogisticsScope('buddhaji', 'shiprocket');

  // Let's also fetch live Shiprocket /orders for Last 30 Days to see Shiprocket's exact status codes & labels
  const token = await getShiprocketAuthToken('buddhaji');
  const baseUrl = 'https://apiv2.shiprocket.in/v1/external';

  let page = 1;
  const liveOrders = [];
  while (page <= 15) {
    const res = await fetch(`${baseUrl}/orders?from=${cleanStart}&to=${cleanEnd}&page=${page}&per_page=100`, {
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) break;
    const json = await res.json();
    const data = json.data || [];
    if (data.length === 0) break;
    liveOrders.push(...data);
    page++;
  }

  console.log(`Fetched ${liveOrders.length} live Shiprocket orders from API`);

  const scopedLive = liveOrders.filter(o => matchesLogisticsScope({
    channel_id: String(o.channel_id || ''),
    channel_name: o.channel_name || '',
    pickup_location: o.pickup_location || '',
    pickup_location_id: ''
  }, scope));

  console.log(`Scoped live Shiprocket orders: ${scopedLive.length}`);

  const statusMap = {};
  const statusDetails = {};

  for (const o of scopedLive) {
    const st = String(o.status || '');
    const code = String(o.status_code || '');
    const key = `status: "${st}" | code: ${code}`;
    statusMap[key] = (statusMap[key] || 0) + 1;
    if (!statusDetails[key]) statusDetails[key] = [];
    if (statusDetails[key].length < 3) {
      statusDetails[key].push({
        id: o.id,
        channel_order_id: o.channel_order_id,
        shipments: (o.shipments || []).map(s => ({
          awb: s.awb,
          status: s.status,
          current_status: s.current_status,
          status_code: s.status_code
        }))
      });
    }
  }

  console.log('\n=== Live Shiprocket Scoped Orders Status Distribution ===');
  console.table(statusMap);

  console.log('\n=== Status Details Sample ===');
  console.log(JSON.stringify(statusDetails, null, 2));
}

detailedLast30DaysAudit().catch(console.error);

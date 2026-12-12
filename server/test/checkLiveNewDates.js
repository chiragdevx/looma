import 'dotenv/config';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

async function checkLiveNewDates() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  const token = await getShiprocketAuthToken(tenantId);

  let page = 1;
  let allLiveNew = [];
  while (page <= 5) {
    const res = await fetch(`https://apiv2.shiprocket.in/v1/external/orders?filter_by=NEW&page=${page}&per_page=50`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) break;
    const data = await res.json();
    const list = data.data || [];
    if (list.length === 0) break;
    allLiveNew.push(...list);
    if (list.length < 50) break;
    page++;
  }

  const inScope = allLiveNew.filter(o => matchesLogisticsScope({
    channel_id: String(o.channel_id),
    channel_name: o.channel_name,
    pickup_location: o.pickup_location,
    pickup_location_id: ''
  }, scope));

  console.log(`Total In-Scope Live New Orders: ${inScope.length}`);

  const byDate = new Map();
  for (const o of inScope) {
    // parse created_at (e.g. "27 Aug 2026, 10:15 PM")
    const dStr = o.created_at || '';
    byDate.set(dStr.slice(0, 11), (byDate.get(dStr.slice(0, 11)) || 0) + 1);
  }
  console.log('In-Scope Live New Orders by date string:', Object.fromEntries(byDate));

  process.exit(0);
}

checkLiveNewDates().catch(console.error);

import 'dotenv/config';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { normalizeRawDateToIso } from '../utils/dateResolver.js';

async function scanAllOrders() {
  const token = await getShiprocketAuthToken('buddhaji');
  const scope = await getLogisticsScope('buddhaji', 'shiprocket');

  const statusMap = new Map();
  let page = 1;
  let totalScoped = 0;

  while (page <= 20) {
    const res = await fetch(`https://apiv2.shiprocket.in/v1/external/orders?page=${page}&per_page=50`, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });
    const json = await res.json();
    const data = json.data || [];
    if (data.length === 0) break;

    for (const o of data) {
      const inScope = matchesLogisticsScope({
        channel_id: String(o.channel_id || ''),
        channel_name: o.channel_name || '',
        pickup_location: o.pickup_location || '',
        pickup_location_id: ''
      }, scope);
      if (!inScope) continue;

      const rawDate = o.order_date || o.created_at || '';
      const isoDate = normalizeRawDateToIso(rawDate);
      if (isoDate < '2026-07-29' || isoDate > '2026-08-28') continue;

      totalScoped++;
      const key = `${o.status} (code ${o.status_code})`;
      statusMap.set(key, (statusMap.get(key) || 0) + 1);
    }

    if (data.length < 50) break;
    page++;
  }

  console.log(`\nTotal Scoped Orders in 30d window: ${totalScoped}`);
  console.log('Status breakdown:');
  for (const [st, count] of statusMap.entries()) {
    console.log(`  ${st}: ${count}`);
  }
  process.exit(0);
}

scanAllOrders().catch(console.error);

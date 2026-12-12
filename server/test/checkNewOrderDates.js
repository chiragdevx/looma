import 'dotenv/config';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { normalizeRawDateToIso } from '../utils/dateResolver.js';

async function checkNewOrderDates() {
  const token = await getShiprocketAuthToken('buddhaji');
  const scope = await getLogisticsScope('buddhaji', 'shiprocket');

  const res = await fetch('https://apiv2.shiprocket.in/v1/external/orders?page=1&per_page=50', {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    }
  });

  const json = await res.json();
  const data = json.data || [];
  console.log(`Page 1 fetched ${data.length} orders`);

  for (const o of data.slice(0, 10)) {
    const inScope = matchesLogisticsScope({
      channel_id: String(o.channel_id || ''),
      channel_name: o.channel_name || '',
      pickup_location: o.pickup_location || '',
      pickup_location_id: ''
    }, scope);
    const rawDate = o.order_date || o.created_at || '';
    const isoDate = normalizeRawDateToIso(rawDate);
    console.log(`Order ${o.id}: status=${o.status}, code=${o.status_code}, inScope=${inScope}, rawDate=${rawDate}, isoDate=${isoDate}`);
  }
  process.exit(0);
}

checkNewOrderDates().catch(console.error);

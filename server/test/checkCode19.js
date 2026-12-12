import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

async function checkCode19() {
  const token = await getShiprocketAuthToken('buddhaji');
  const baseUrl = 'https://apiv2.shiprocket.in/v1/external';
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });

  const res = await fetch(`${baseUrl}/orders?from=${cleanStart}&to=${cleanEnd}&page=1&per_page=100`, {
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
  });
  const json = await res.json();
  const orders = json.data || [];

  const code19Orders = orders.filter(o => o.status_code === 19 || o.status === 'OUT FOR PICKUP');
  console.log(`Found ${code19Orders.length} orders with code 19 / OUT FOR PICKUP on Page 1:`);
  for (const o of code19Orders.slice(0, 5)) {
    console.log({
      id: o.id,
      channel_order_id: o.channel_order_id,
      status: o.status,
      status_code: o.status_code,
      shipments: (o.shipments || []).map(s => ({ status: s.status, current_status: s.current_status, awb: s.awb }))
    });
  }
}

checkCode19().catch(console.error);

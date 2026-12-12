import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
const baseUrl = 'https://apiv2.shiprocket.in/v1/external';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function inspectLiveShiprocketNewOrders() {
  const token = await getShiprocketAuthToken('buddhaji');
  const scope = await getLogisticsScope('buddhaji', 'shiprocket');

  console.log('=== Scope Active for Buddhaji ===');
  console.log(JSON.stringify(scope, null, 2));

  // Fetch page 1 of Shiprocket /orders
  const res = await fetch(`${baseUrl}/orders?page=1&per_page=50`, {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    }
  });
  const json = await res.json();
  const orders = json.data || [];

  console.log(`\nTotal orders fetched on Page 1: ${orders.length}`);

  const newOrders = orders.filter(o => {
    const st = String(o.status || '').trim().toUpperCase();
    const code = Number(o.status_code);
    return st === 'NEW' || code === 1 || st === 'UNASSIGNED';
  });

  console.log(`\nTotal NEW / Unassigned orders on Page 1: ${newOrders.length}`);
  
  for (const o of newOrders) {
    const inScope = matchesLogisticsScope({
      channel_id: String(o.channel_id || ''),
      channel_name: o.channel_name || '',
      pickup_location: o.pickup_location || '',
      pickup_location_id: ''
    }, scope);

    console.log({
      id: o.id,
      channel_order_id: o.channel_order_id,
      channel_id: o.channel_id,
      channel_name: o.channel_name,
      pickup_location: o.pickup_location,
      status: o.status,
      status_code: o.status_code,
      inScope
    });
  }
}

inspectLiveShiprocketNewOrders().catch(console.error);

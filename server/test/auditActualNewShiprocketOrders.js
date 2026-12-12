import 'dotenv/config';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function auditActualNew() {
  const token = await getShiprocketAuthToken('buddhaji');
  const scope = await getLogisticsScope('buddhaji', 'shiprocket');

  console.log('Fetching all pages from /orders and inspecting true status === "NEW"...');

  let page = 1;
  const trulyNewOrders = [];
  const allOrdersFetched = [];

  while (page <= 20) {
    const res = await fetch(`https://apiv2.shiprocket.in/v1/external/orders?page=${page}&per_page=50`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) break;
    const json = await res.json();
    const data = json.data || [];
    if (data.length === 0) break;

    for (const o of data) {
      allOrdersFetched.push(o);
      const isNew = String(o.status || '').toUpperCase() === 'NEW' || Number(o.status_code) === 1;
      if (isNew) {
        trulyNewOrders.push(o);
      }
    }
    if (data.length < 50) break;
    page++;
  }

  console.log(`Total Orders Fetched from Provider across ${page} pages: ${allOrdersFetched.length}`);
  console.log(`Total Orders with status === 'NEW' (status_code === 1): ${trulyNewOrders.length}`);

  // In scope truly new orders
  const inScopeTrulyNew = trulyNewOrders.filter(o => matchesLogisticsScope({
    channel_id: String(o.channel_id),
    channel_name: o.channel_name,
    pickup_location: o.pickup_location,
    pickup_location_id: ''
  }, scope));

  console.log(`Total In-Scope truly NEW Orders: ${inScopeTrulyNew.length}`);

  console.log('\nDate breakdown of In-Scope Truly NEW Orders:');
  const dateCounts = {};
  for (const o of inScopeTrulyNew) {
    const d = (o.created_at || o.order_date || '').substring(0, 11);
    dateCounts[d] = (dateCounts[d] || 0) + 1;
  }
  console.log(JSON.stringify(dateCounts, null, 2));

  console.log('\nFirst 10 In-Scope Truly NEW Orders:');
  console.log(inScopeTrulyNew.slice(0, 10).map(o => ({
    id: o.id,
    channelOrderId: o.channel_order_id,
    channelId: o.channel_id,
    channelName: o.channel_name,
    pickupLocation: o.pickup_location,
    orderDate: o.order_date,
    createdAt: o.created_at,
    status: o.status,
    statusCode: o.status_code
  })));

  process.exit(0);
}

auditActualNew().catch(console.error);

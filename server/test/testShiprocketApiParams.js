import 'dotenv/config';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

async function testShiprocketParameters() {
  const token = await getShiprocketAuthToken('buddhaji');

  // Let's inspect a single raw order returned by GET /orders
  const res = await fetch('https://apiv2.shiprocket.in/v1/external/orders?per_page=5', {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const json = await res.json();
  console.log('Sample Order JSON Keys:', Object.keys(json.data?.[0] || {}));
  console.log('Sample Order JSON:', JSON.stringify(json.data?.[0], null, 2));

  // Let's test different status filtering parameters on Shiprocket API:
  const testParams = [
    { name: 'filter_by=NEW', url: 'https://apiv2.shiprocket.in/v1/external/orders?filter_by=NEW&per_page=10' },
    { name: 'filter_by=processing', url: 'https://apiv2.shiprocket.in/v1/external/orders?filter_by=processing&per_page=10' },
    { name: 'filter_by=unassigned', url: 'https://apiv2.shiprocket.in/v1/external/orders?filter_by=unassigned&per_page=10' },
    { name: 'status=NEW', url: 'https://apiv2.shiprocket.in/v1/external/orders?status=NEW&per_page=10' },
    { name: 'status=1', url: 'https://apiv2.shiprocket.in/v1/external/orders?status=1&per_page=10' },
    { name: 'status_code=1', url: 'https://apiv2.shiprocket.in/v1/external/orders?status_code=1&per_page=10' },
    { name: 'filter_by=1', url: 'https://apiv2.shiprocket.in/v1/external/orders?filter_by=1&per_page=10' },
    { name: 'filter_by=CANCELED', url: 'https://apiv2.shiprocket.in/v1/external/orders?filter_by=CANCELED&per_page=10' }
  ];

  for (const t of testParams) {
    const r = await fetch(t.url, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!r.ok) {
      console.log(`${t.name}: HTTP ${r.status}`);
      continue;
    }
    const j = await r.json();
    const statuses = (j.data || []).map(o => ({ id: o.id, channel_order_id: o.channel_order_id, status: o.status, status_code: o.status_code }));
    console.log(`\n=== Testing Parameter: ${t.name} ===`);
    console.log(`Provider Total in Meta: ${j.meta?.pagination?.total}`);
    console.log(`Rows Returned: ${j.data?.length}`);
    console.log('Sample Statuses in returned rows:', statuses.slice(0, 5));
  }

  process.exit(0);
}

testShiprocketParameters().catch(console.error);

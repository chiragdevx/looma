import 'dotenv/config';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

async function checkChannelDistribution() {
  const token = await getShiprocketAuthToken('buddhaji');

  const res = await fetch('https://apiv2.shiprocket.in/v1/external/orders?page=1&per_page=50', {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    }
  });

  const json = await res.json();
  const data = json.data || [];
  const dist = new Map();
  for (const o of data) {
    const key = `ch_id=${o.channel_id} (ch_name=${o.channel_name}, pk=${o.pickup_location})`;
    dist.set(key, (dist.get(key) || 0) + 1);
  }
  console.log('Page 1 order channel distribution:');
  for (const [k, v] of dist.entries()) {
    console.log(`  ${k}: ${v}`);
  }
  process.exit(0);
}

checkChannelDistribution().catch(console.error);

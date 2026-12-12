import 'dotenv/config';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

async function inspectRawOrder() {
  const token = await getShiprocketAuthToken('buddhaji');
  const res = await fetch('https://apiv2.shiprocket.in/v1/external/orders?page=1&per_page=2', {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    }
  });
  const json = await res.json();
  console.log('Sample order item:', JSON.stringify(json.data?.[0], null, 2));
  process.exit(0);
}

inspectRawOrder().catch(console.error);

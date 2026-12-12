import 'dotenv/config';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

async function inspectRawShipment() {
  const token = await getShiprocketAuthToken('buddhaji');
  const res = await fetch('https://apiv2.shiprocket.in/v1/external/shipments?page=1&per_page=2', {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    }
  });
  const json = await res.json();
  console.log('Sample shipment item:', JSON.stringify(json.data?.[0], null, 2));
  process.exit(0);
}

inspectRawShipment().catch(console.error);

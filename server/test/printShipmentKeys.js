import { shiprocketFetch } from '../services/shiprocketDirectService.js';

async function printShipmentKeys() {
  const res = await shiprocketFetch('/shipments', { status: 'RTO', page: 1, per_page: 1 });
  console.log('Shipment object keys and sample:');
  console.log(JSON.stringify(res.data?.data?.[0], null, 2));
}

printShipmentKeys().catch(console.error);

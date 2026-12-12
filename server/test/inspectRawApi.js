import { getShiprocketOrders, getShiprocketShipments } from '../services/shiprocketDirectService.js';

async function inspectRawApi() {
  const shRes = await getShiprocketShipments({ page: 1, perPage: 2 });
  console.log('--- Raw Shipment from Shiprocket API ---');
  console.log(shRes.data?.data?.[0]);

  const ordRes = await getShiprocketOrders({ page: 1, perPage: 2 });
  console.log('\n--- Raw Order from Shiprocket API ---');
  console.log(ordRes.data?.data?.[0]);
}

inspectRawApi().catch(console.error);

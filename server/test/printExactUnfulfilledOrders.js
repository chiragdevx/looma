import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function printExactUnfulfilledOrders() {
  const res = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'last30d' });
  console.log('Done running getAllProductDeliveryRates.');
}

printExactUnfulfilledOrders().catch(console.error);

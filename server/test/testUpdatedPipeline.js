import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';
import { getShiprocketNewOrders } from '../services/shiprocketDirectService.js';

async function verifyUpdatedPipeline() {
  console.log('=== VERIFYING UPDATED DELIVERY RATE PIPELINE ===\n');

  // Test Last 30 Days
  const res30d = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'last30d' });
  console.log('--- Last 30 Days Portfolio Stats ---');
  console.log({
    totalShopifyOrders: res30d.portfolioStats.totalShopifyOrders,
    totalPipeline: res30d.portfolioStats.totalPipeline,
    unfulfilled: res30d.portfolioStats.unfulfilled,
    pickupPending: res30d.portfolioStats.pickupPending,
    inTransit: res30d.portfolioStats.inTransit,
    ndr: res30d.portfolioStats.ndr,
    delivered: res30d.portfolioStats.delivered,
    rto: res30d.portfolioStats.rto,
    cancelled: res30d.portfolioStats.cancelled,
    deliveryRate: res30d.portfolioStats.blended?.deliveryRate
  });

  // Test This Month
  const resMonth = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'this_month' });
  console.log('\n--- This Month Portfolio Stats ---');
  console.log({
    totalShopifyOrders: resMonth.portfolioStats.totalShopifyOrders,
    totalPipeline: resMonth.portfolioStats.totalPipeline,
    unfulfilled: resMonth.portfolioStats.unfulfilled,
    pickupPending: resMonth.portfolioStats.pickupPending,
    inTransit: resMonth.portfolioStats.inTransit,
    ndr: resMonth.portfolioStats.ndr,
    delivered: resMonth.portfolioStats.delivered,
    rto: resMonth.portfolioStats.rto,
    cancelled: resMonth.portfolioStats.cancelled,
    deliveryRate: resMonth.portfolioStats.blended?.deliveryRate
  });

  // Check live new orders
  const newOrders = await getShiprocketNewOrders({ tenantId: 'buddhaji' });
  console.log(`\n--- Live Shiprocket In-Scope NEW Orders Count: ${newOrders.newOrdersCount} ---`);
}

verifyUpdatedPipeline().catch(console.error);

import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function checkSkuPipelines() {
  const res = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'last30d' });
  console.log('Portfolio stats:');
  console.log({
    unfulfilled: res.portfolioStats.unfulfilled,
    pickupPending: res.portfolioStats.pickupPending,
    inTransit: res.portfolioStats.inTransit,
    ndr: res.portfolioStats.ndr,
    delivered: res.portfolioStats.delivered,
    rto: res.portfolioStats.rto,
    cancelled: res.portfolioStats.cancelled,
    totalPipeline: res.portfolioStats.totalPipeline
  });

  console.log('\nSKU breakdown:');
  let sumUnf = 0;
  for (const p of res.products) {
    const pipe = p.pipelineBreakdown;
    if (pipe.unfulfilled > 0 || pipe.pickupPending > 0) {
      console.log(`- ${p.sku} (${p.title}): Unfulfilled=${pipe.unfulfilled}, Pickup=${pipe.pickupPending}, Transit=${pipe.inTransit}, Del=${pipe.delivered}, RTO=${pipe.rto}`);
      sumUnf += pipe.unfulfilled;
    }
  }
  console.log(`\nTotal sum of unfulfilled across all SKUs: ${sumUnf}`);
}

checkSkuPipelines().catch(console.error);

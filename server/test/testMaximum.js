import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function testMaximum() {
  const res = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'maximum' });
  console.log('--- Maximum Portfolio Stats ---');
  console.log(res.portfolioStats);

  console.log('\n--- SKUs with Unfulfilled > 0 in Maximum ---');
  for (const p of res.products) {
    if (p.pipelineBreakdown.unfulfilled > 0) {
      console.log(`- ${p.sku} (${p.title}): unfulfilled = ${p.pipelineBreakdown.unfulfilled}`);
    }
  }
}

testMaximum().catch(console.error);

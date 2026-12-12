import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function checkApiOutput() {
  const data = await getAllProductDeliveryRates({
    tenantId: 'buddhaji',
    startDate: '2026-08-01',
    endDate: '2026-08-31',
    preset: 'this_month'
  });

  console.log('portfolioStats:', JSON.stringify(data.portfolioStats, null, 2));
  console.log('statusSummary:', JSON.stringify(data.statusSummary, null, 2));
  console.log('ndrRecoveryStats:', JSON.stringify(data.ndrRecoveryStats, null, 2));
  console.log('Number of products:', data.products?.length);

  const s429 = data.products.find(p => p.sku === 'S429');
  console.log('S429 Product:', JSON.stringify(s429, null, 2));
}

checkApiOutput().catch(console.error);

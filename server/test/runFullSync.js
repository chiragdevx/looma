import { syncShiprocketDirectData } from '../services/shiprocketDirectService.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function runFullSync() {
  console.log('=== RUNNING FULL HISTORICAL SHIPROCKET SYNC ===');
  const syncResult = await syncShiprocketDirectData({ tenantId: 'buddhaji', maxPages: 100 });
  console.log('Sync Result:', syncResult);

  const resMax = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'maximum' });
  console.log('\n--- New Maximum Pipeline After Full Sync ---');
  console.log(resMax.portfolioStats);
}

runFullSync().catch(console.error);

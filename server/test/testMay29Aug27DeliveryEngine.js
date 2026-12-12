import 'dotenv/config';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function runTest() {
  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  console.log(`Running getAllProductDeliveryRates for ${startDate} to ${endDate}...`);
  const data = await getAllProductDeliveryRates({
    tenantId,
    startDate,
    endDate
  });

  console.log('\nTop Card 1 (Delivery Rate):', data.portfolioDeliveryRate + '%');
  console.log('Top Card 2 (NDR Recovery):', data.ndrRecoveryStats?.activeRatePct + '%', `(${data.ndrRecoveryStats?.deliveredCases} Rec / ${data.ndrRecoveryStats?.failedAttemptCases} Failed Denom)`);
  console.log('Top Card 3 (Fulfillment Pipeline):', JSON.stringify(data.portfolioPipeline, null, 2));

  process.exit(0);
}

runTest().catch(e => {
  console.error('Error:', e);
  process.exit(1);
});

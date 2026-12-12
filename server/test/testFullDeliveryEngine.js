import 'dotenv/config';
import { getAllProductDeliveryRates, getAutoNdrRecoveryStats } from '../services/productDeliveryRateService.js';

async function testFullDeliveryEngine() {
  const tenantId = 'buddhaji';

  const ranges = [
    { name: 'May 29 – Aug 27', startDate: '2026-05-29', endDate: '2026-08-27' },
    { name: 'Last 7 Days', preset: 'last_7d' },
    { name: 'Last 30 Days', preset: 'last_30d' },
    { name: 'This Month', preset: 'this_month' },
    { name: 'Maximum', preset: 'maximum' }
  ];

  for (const r of ranges) {
    console.log(`\n======================================================`);
    console.log(`TESTING RANGE: ${r.name}`);
    const data = await getAllProductDeliveryRates({
      tenantId,
      preset: r.preset,
      startDate: r.startDate,
      endDate: r.endDate
    });

    console.log('Top Card 1 (Delivery Rate):', data.portfolioDeliveryRate + '%');
    console.log('Top Card 2 (NDR Recovery):', data.ndrRecoveryStats?.activeRatePct + '%', `(${data.ndrRecoveryStats?.deliveredCases} Rec / ${data.ndrRecoveryStats?.failedAttemptCases} Failed Denom)`);
    console.log('Top Card 3 (Fulfillment Pipeline):', JSON.stringify(data.portfolioPipeline, null, 2));
    console.log(`Total Products: ${data.products?.length}`);
  }

  process.exit(0);
}

testFullDeliveryEngine().catch(console.error);

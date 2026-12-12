import 'dotenv/config';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function runTest() {
  const tenantId = 'buddhaji';
  const ranges = [
    { name: 'May 29 – Aug 27', startDate: '2026-05-29', endDate: '2026-08-27' },
    { name: 'Last 7 Days', preset: 'last_7d' },
    { name: 'Last 30 Days', preset: 'last_30d' },
    { name: 'This Month', preset: 'this_month' },
    { name: 'Maximum', preset: 'maximum' }
  ];

  for (const r of ranges) {
    const data = await getAllProductDeliveryRates({
      tenantId,
      preset: r.preset,
      startDate: r.startDate,
      endDate: r.endDate
    });

    console.log(`\n======================================================`);
    console.log(`TESTING RANGE: ${r.name}`);
    console.log('Top Card 1 (Delivery Rate):', data.portfolioStats?.blended?.deliveryRate + '%');
    console.log('Top Card 2 (NDR Recovery):', data.ndrRecoveryStats?.activeRatePct + '%', `(${data.ndrRecoveryStats?.deliveredCases} Rec / ${data.ndrRecoveryStats?.failedAttemptCases} Failed Denom / ${data.ndrRecoveryStats?.totalNdrCases} Total NDR)`);
    console.log('Top Card 3 (Fulfillment Pipeline):', JSON.stringify(data.statusSummary, null, 2));
  }

  process.exit(0);
}

runTest().catch(console.error);

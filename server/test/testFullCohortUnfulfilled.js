import 'dotenv/config';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function testFullCohort() {
  const tenantId = 'buddhaji';

  console.log('================================================================');
  console.log('TESTING FULL COHORT UNFULFILLED RECONCILIATION');
  console.log('================================================================\n');

  const ranges = [
    { label: 'Last 30 Days (Including Today: 2026-07-29 to 2026-08-27)', startDate: '2026-07-29', endDate: '2026-08-27' },
    { label: 'Last 7 Days (Including Today: 2026-08-21 to 2026-08-27)', startDate: '2026-08-21', endDate: '2026-08-27' },
    { label: 'This Month (2026-08-01 to 2026-08-27)', startDate: '2026-08-01', endDate: '2026-08-27' },
    { label: 'Broad (May 29 – Aug 27)', startDate: '2026-05-29', endDate: '2026-08-27' },
    { label: 'Last 30 Days Preset (Excl Today)', preset: 'last_30d' },
    { label: 'Last 7 Days Preset (Excl Today)', preset: 'last_7d' }
  ];

  for (const r of ranges) {
    const res = await getAllProductDeliveryRates({
      tenantId,
      preset: r.preset,
      startDate: r.startDate,
      endDate: r.endDate
    });

    const s = res.portfolioStats;
    const sum = s.unfulfilled + s.inTransit + s.ndr + s.delivered + s.rto + s.exception + s.cancelled + s.unknown;

    console.log(`=== ${r.label} ===`);
    console.log(`  Total Orders: ${s.totalShopifyOrders}`);
    console.log(`  Unfulfilled:  ${s.unfulfilled}`);
    console.log(`  In Transit:   ${s.inTransit}`);
    console.log(`  NDR:          ${s.ndr}`);
    console.log(`  Delivered:    ${s.delivered}`);
    console.log(`  RTO:          ${s.rto}`);
    console.log(`  Cancelled:    ${s.cancelled}`);
    console.log(`  Unknown:      ${s.unknown}`);
    console.log(`  Pipeline Sum: ${sum} === Total: ${s.totalShopifyOrders} (Valid: ${sum === s.totalShopifyOrders})\n`);
  }

  process.exit(0);
}

testFullCohort().catch(console.error);

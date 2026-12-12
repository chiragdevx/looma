import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope } from '../services/logisticsScopeService.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function testUnfulfilledSemantics() {
  const tenantId = 'buddhaji';

  console.log('================================================================');
  console.log('TESTING ACCURATE UNFULFILLED SEMANTICS');
  console.log('================================================================\n');

  const presets = ['last_7d', 'last_30d', 'this_month', 'max'];

  for (const p of presets) {
    const res = await getAllProductDeliveryRates({ tenantId, preset: p });
    const s = res.portfolioStats;
    console.log(`=== Preset: ${p} (${res.meta?.dateRange?.startDate} to ${res.meta?.dateRange?.endDate}) ===`);
    console.log(`  Total Commercial Orders: ${s.totalShopifyOrders}`);
    console.log(`  Unfulfilled:             ${s.unfulfilled}`);
    console.log(`  In Transit:              ${s.inTransit}`);
    console.log(`  NDR:                     ${s.ndr}`);
    console.log(`  Delivered:               ${s.delivered}`);
    console.log(`  RTO:                     ${s.rto}`);
    console.log(`  Exception:               ${s.exception}`);
    console.log(`  Cancelled:               ${s.cancelled}`);
    console.log(`  Unknown:                 ${s.unknown}`);
    const sum = s.unfulfilled + s.inTransit + s.ndr + s.delivered + s.rto + s.exception + s.cancelled + s.unknown;
    console.log(`  Sum: ${sum} === Total: ${s.totalShopifyOrders} (Valid: ${sum === s.totalShopifyOrders})\n`);
  }

  process.exit(0);
}

testUnfulfilledSemantics().catch(console.error);

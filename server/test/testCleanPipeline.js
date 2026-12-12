import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function testCleanPipeline() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  console.log('================================================================');
  console.log('RETESTING DELIVERY RATE ENGINE WITH CLEANED REAL DATA');
  console.log('================================================================\n');

  const rates90 = await getAllProductDeliveryRates({
    tenantId,
    startDate: '2026-05-29',
    endDate: '2026-08-27'
  });

  console.log('=== May 29 – Aug 27 Portfolio Stats ===');
  console.log({
    totalShopifyOrders: rates90.portfolioStats.totalShopifyOrders,
    unfulfilled: rates90.portfolioStats.unfulfilled,
    inTransit: rates90.portfolioStats.inTransit,
    ndr: rates90.portfolioStats.ndr,
    delivered: rates90.portfolioStats.delivered,
    rto: rates90.portfolioStats.rto,
    exception: rates90.portfolioStats.exception,
    cancelled: rates90.portfolioStats.cancelled,
    unknown: rates90.portfolioStats.unknown
  });

  const sum90 = rates90.portfolioStats.unfulfilled + rates90.portfolioStats.inTransit + rates90.portfolioStats.ndr +
                rates90.portfolioStats.delivered + rates90.portfolioStats.rto + rates90.portfolioStats.exception +
                rates90.portfolioStats.cancelled + rates90.portfolioStats.unknown;

  console.log(`Sum: ${sum90} === Total: ${rates90.portfolioStats.totalShopifyOrders} (Valid: ${sum90 === rates90.portfolioStats.totalShopifyOrders})`);

  // Test Last 30 Days (2026-07-28 – 2026-08-26)
  const rates30 = await getAllProductDeliveryRates({
    tenantId,
    preset: 'last_30d'
  });
  console.log('\n=== Last 30 Days Portfolio Stats ===');
  console.log({
    totalShopifyOrders: rates30.portfolioStats.totalShopifyOrders,
    unfulfilled: rates30.portfolioStats.unfulfilled,
    inTransit: rates30.portfolioStats.inTransit,
    ndr: rates30.portfolioStats.ndr,
    delivered: rates30.portfolioStats.delivered,
    rto: rates30.portfolioStats.rto,
    exception: rates30.portfolioStats.exception,
    cancelled: rates30.portfolioStats.cancelled,
    unknown: rates30.portfolioStats.unknown
  });

  // Test Last 7 Days
  const rates7 = await getAllProductDeliveryRates({
    tenantId,
    preset: 'last_7d'
  });
  console.log('\n=== Last 7 Days Portfolio Stats ===');
  console.log({
    totalShopifyOrders: rates7.portfolioStats.totalShopifyOrders,
    unfulfilled: rates7.portfolioStats.unfulfilled,
    inTransit: rates7.portfolioStats.inTransit,
    ndr: rates7.portfolioStats.ndr,
    delivered: rates7.portfolioStats.delivered,
    rto: rates7.portfolioStats.rto,
    exception: rates7.portfolioStats.exception,
    cancelled: rates7.portfolioStats.cancelled,
    unknown: rates7.portfolioStats.unknown
  });

  process.exit(0);
}

testCleanPipeline().catch(console.error);

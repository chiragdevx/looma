import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';
import { getLogisticsScope } from '../services/logisticsScopeService.js';

async function testWithTenant() {
  console.log('Testing with tenantId="buddhaji", preset="this_month"...');
  
  const scope = await getLogisticsScope('buddhaji');
  console.log('Scope for "buddhaji":', JSON.stringify(scope, null, 2));

  const data = await getAllProductDeliveryRates({
    tenantId: 'buddhaji',
    preset: 'this_month'
  });

  console.log('Status Summary with preset="this_month":', data.statusSummary);

  const dataWithDates = await getAllProductDeliveryRates({
    tenantId: 'buddhaji',
    startDate: '2026-08-01',
    endDate: '2026-08-31',
    preset: 'this_month'
  });

  console.log('Status Summary with startDate/endDate + preset="this_month":', dataWithDates.statusSummary);
}

testWithTenant().catch(console.error);

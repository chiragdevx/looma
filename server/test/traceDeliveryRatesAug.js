import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';
import { queryAllAsync } from '../db/database.js';

async function trace() {
  console.log('--- 1. Testing date resolver ---');
  const w1 = resolveCanonicalDateRange({ preset: 'this_month' });
  console.log('preset=this_month:', w1);

  const w2 = resolveCanonicalDateRange({ preset: 'this_month', startDate: '2026-08-01', endDate: '2026-08-31' });
  console.log('with startDate/endDate:', w2);

  console.log('\n--- 2. Checking distinct order dates in shopify_orders vs shiprocket_ledger ---');
  const sDates = await queryAllAsync("SELECT MIN(date) as min_s, MAX(date) as max_s, COUNT(*) FROM shopify_orders WHERE tenant_id = 'buddhaji'");
  const srDates = await queryAllAsync("SELECT MIN(order_date) as min_sr, MAX(order_date) as max_sr, COUNT(*) FROM shiprocket_ledger WHERE tenant_id = 'buddhaji'");
  console.log('Shopify orders dates:', sDates);
  console.log('Shiprocket ledger dates:', srDates);

  console.log('\n--- 3. Running getAllProductDeliveryRates for this_month ---');
  const res = await getAllProductDeliveryRates({
    tenantId: 'buddhaji',
    preset: 'this_month'
  });
  console.log('Total Orders in this_month:', res.totalOrders);
  console.log('Orders Summary:', res.ordersSummary);
  console.log('NDR Stats:', res.ndrStats);
  console.log('Portfolio:', res.portfolio);

  const neb = res.products.find(p => p.sku === 'S429');
  console.log('\nNebulizer S429 details:', {
    name: neb?.name,
    sku: neb?.sku,
    imageUrl: neb?.imageUrl,
    totalOrders: neb?.totalOrders,
    pipeline: neb?.pipeline,
    proof: neb?.calculationProof
  });
}

trace().catch(console.error);

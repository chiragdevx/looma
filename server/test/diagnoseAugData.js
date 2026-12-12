import { queryOneAsync, queryAllAsync } from '../db/database.js';
import { getLogisticsScope } from '../services/logisticsScopeService.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function diagnose() {
  console.log('=== 1. CHECKING LOGISTICS SCOPE FOR TENANT buddhaji ===');
  const scope = await getLogisticsScope('buddhaji');
  console.log('Saved Scope:', JSON.stringify(scope, null, 2));

  console.log('\n=== 2. CHECKING SHOPIFY ORDERS (AUG 2026) ===');
  const shopifyOrders = await queryAllAsync(
    "SELECT COUNT(*) as count, MIN(date) as min_date, MAX(date) as max_date FROM shopify_orders WHERE tenant_id = 'buddhaji' AND date >= '2026-08-01' AND date <= '2026-08-31'"
  );
  console.log('Shopify Orders in Aug:', shopifyOrders);

  const sampleShopify = await queryAllAsync(
    "SELECT id, shopify_order_id, sku, product_name, date, total_gmv, financial_status, fulfillment_status FROM shopify_orders WHERE tenant_id = 'buddhaji' AND date >= '2026-08-01' LIMIT 5"
  );
  console.log('Sample Shopify Orders:', sampleShopify);

  console.log('\n=== 3. CHECKING SHIPROCKET LEDGER (AUG 2026) ===');
  const srRows = await queryAllAsync(
    "SELECT COUNT(*) as count, MIN(order_date) as min_date, MAX(order_date) as max_date FROM shiprocket_ledger WHERE tenant_id = 'buddhaji' AND order_date >= '2026-08-01' AND order_date <= '2026-08-31'"
  );
  console.log('Shiprocket Ledger in Aug:', srRows);

  const totalSr = await queryOneAsync("SELECT COUNT(*) as total FROM shiprocket_ledger WHERE tenant_id = 'buddhaji'");
  console.log('Total Shiprocket Ledger rows in DB:', totalSr);

  const sampleSr = await queryAllAsync(
    "SELECT id, order_id, channel_order_id, channel_id, channel_name, pickup_location, awb_code, status, order_date, sku FROM shiprocket_ledger WHERE tenant_id = 'buddhaji' LIMIT 5"
  );
  console.log('Sample Shiprocket Rows:', sampleSr);

  console.log('\n=== 4. TESTING getAllProductDeliveryRates FOR THIS MONTH ===');
  const result = await getAllProductDeliveryRates({
    tenantId: 'buddhaji',
    preset: 'this_month',
    startDate: '2026-08-01',
    endDate: '2026-08-31'
  });

  console.log('Pipeline Summary:', result.ordersSummary);
  console.log('Portfolio:', result.portfolio);
  console.log('NDR Stats:', result.ndrStats);
  if (result.products && result.products.length > 0) {
    console.log('Sample First Product:', {
      name: result.products[0].name,
      sku: result.products[0].sku,
      imageUrl: result.products[0].imageUrl || result.products[0].image,
      totalOrders: result.products[0].totalOrders,
      pipeline: result.products[0].pipeline,
      proof: result.products[0].calculationProof
    });
  }

  console.log('\n=== 5. CHECKING PRODUCTS TABLE SCHEMA & IMAGES ===');
  const sampleProducts = await queryAllAsync(
    "SELECT id, title, name, sku, shopify_product_id, image_url, thumbnail_url, images FROM products WHERE tenant_id = 'buddhaji' LIMIT 5"
  );
  console.log('Sample Products Table Rows:', sampleProducts);
}

diagnose().catch(console.error);

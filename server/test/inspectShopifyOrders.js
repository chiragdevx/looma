import { queryAllAsync } from '../db/database.js';

async function inspectShopifyOrders() {
  const distinctShopify = await queryAllAsync(`
    SELECT DISTINCT tenant_id, tags, source_name, landing_site, referring_site
    FROM shopify_orders
    LIMIT 50
  `).catch(e => {
    console.log('Error querying source_name:', e.message);
    return queryAllAsync(`SELECT DISTINCT tenant_id, tags FROM shopify_orders LIMIT 50`);
  });
  console.log('=== shopify_orders metadata ===');
  console.table(distinctShopify);

  const totalShopify = await queryAllAsync(`SELECT COUNT(*) as count FROM shopify_orders WHERE tenant_id = 'buddhaji'`);
  console.log('Total Shopify orders for buddhaji:', totalShopify[0].count);

  // Check recent unfulfilled orders in shopify_orders
  const unfulfilledOrders = await queryAllAsync(`
    SELECT shopify_order_id, sku, date, financial_status, fulfillment_status, tags
    FROM shopify_orders
    WHERE tenant_id = 'buddhaji'
      AND (fulfillment_status IS NULL OR fulfillment_status = '' OR fulfillment_status = 'unfulfilled')
      AND date >= '2026-08-01'
    ORDER BY date DESC
    LIMIT 20
  `);
  console.log('=== Recent Unfulfilled in shopify_orders (Aug 2026) ===');
  console.table(unfulfilledOrders);
}

inspectShopifyOrders().catch(console.error);

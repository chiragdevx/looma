import { queryAllAsync, queryOneAsync } from '../db/database.js';

async function run() {
  // 1. Shopify Orders in date range Aug 8 - Sep 6
  const shopifySummary = await queryOneAsync(`
    SELECT 
      COUNT(DISTINCT shopify_order_id) as orders_count,
      SUM(quantity) as units_count,
      SUM(total_gmv) as placed_gmv,
      MIN(date) as min_date,
      MAX(date) as max_date
    FROM shopify_orders 
    WHERE tenant_id = 'buddhaji' AND date >= '2026-08-08' AND date <= '2026-09-06'
  `);
  console.log('--- 1. SHOPIFY ORDERS SUMMARY ---');
  console.log(shopifySummary);

  // 2. Meta spend in date range
  const metaSummary = await queryOneAsync(`
    SELECT 
      COUNT(*) as rows_count,
      SUM(spend_base) as total_meta_spend,
      MIN(date) as min_date,
      MAX(date) as max_date
    FROM meta_insights
    WHERE tenant_id = 'buddhaji' AND date >= '2026-08-08' AND date <= '2026-09-06'
  `);
  console.log('--- 2. META AD SPEND SUMMARY ---');
  console.log(metaSummary);

  // 3. Shiprocket summary in date range
  const srSummary = await queryOneAsync(`
    SELECT 
      COUNT(*) as total_shipments,
      COUNT(CASE WHEN UPPER(status) LIKE '%DELIVERED%' AND UPPER(status) NOT LIKE '%RTO%' THEN 1 END) as delivered_count,
      COUNT(CASE WHEN UPPER(status) LIKE '%RTO%' THEN 1 END) as rto_count,
      COUNT(CASE WHEN UPPER(status) LIKE '%TRANSIT%' OR UPPER(status) LIKE '%SHIPPED%' THEN 1 END) as in_transit_count,
      SUM(total_deductions) as total_charges,
      AVG(total_deductions) as avg_freight
    FROM shiprocket_ledger
    WHERE tenant_id = 'buddhaji' AND order_date >= '2026-08-08' AND order_date <= '2026-09-06'
  `);
  console.log('--- 3. SHIPROCKET SUMMARY ---');
  console.log(srSummary);

  // 4. Products breakdown with landed COGS
  const skuBreakdown = await queryAllAsync(`
    SELECT 
      so.sku,
      COALESCE(p.name, 'Custom SKU') as product_name,
      COALESCE(p.landed_cogs, 0) as landed_cogs,
      COALESCE(p.packaging_cost, 0) as packaging_cost,
      COALESCE(p.product_gst_slab, 0.05) as product_gst_slab,
      COUNT(DISTINCT so.shopify_order_id) as order_count,
      SUM(so.quantity) as units_count,
      SUM(so.total_gmv) as gmv
    FROM shopify_orders so
    LEFT JOIN products p ON UPPER(so.sku) = UPPER(p.sku) AND p.tenant_id = 'buddhaji'
    WHERE so.tenant_id = 'buddhaji' AND so.date >= '2026-08-08' AND so.date <= '2026-09-06'
    GROUP BY so.sku, p.name, p.landed_cogs, p.packaging_cost, p.product_gst_slab
    ORDER BY gmv DESC
  `);
  console.log('--- 4. SKU BREAKDOWN (All Active SKUs) ---');
  console.table(skuBreakdown.slice(0, 20));

  process.exit(0);
}

run().catch(console.error);

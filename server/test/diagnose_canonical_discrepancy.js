import 'dotenv/config';
import { getDb, queryAllAsync, queryOneAsync } from '../db/database.js';
import { computeDualLedger } from '../services/projectionEngine.js';

async function diagnose() {
  await getDb();
  console.log('=== CANONICAL DATA LAYER DIAGNOSTIC (S429 & All SKUs) ===\n');

  // 1. Check products in DB
  const products = await queryAllAsync('SELECT id, name, sku, sourcing_cost, landed_cogs, product_gst_slab FROM products');
  console.log(`▶ Total Products in DB: ${products.length}`);
  const s429 = products.find(p => p.sku === 'S429' || p.id === 'S429');
  console.log('  S429 Record:', s429);

  // 2. Check shopify_orders sample and date ranges
  const orderStats = await queryOneAsync(`
    SELECT 
      COUNT(*) as total_orders, 
      MIN(date) as min_date, 
      MAX(date) as max_date,
      SUM(total_gmv) as total_gmv 
    FROM shopify_orders
  `);
  console.log('\n▶ Shopify Orders Stats:', orderStats);

  const sampleOrders = await queryAllAsync('SELECT id, date, sku, product_id, product_name, payment_gateway, total_gmv FROM shopify_orders LIMIT 10');
  console.log('  Sample Orders:', sampleOrders);

  const s429Orders = await queryAllAsync(`SELECT id, date, sku, product_id, payment_gateway, total_gmv FROM shopify_orders WHERE sku = 'S429' OR product_id = 'S429'`);
  console.log(`  S429 Orders count: ${s429Orders.length}`);
  if (s429Orders.length > 0) {
    console.log('  S429 Orders dates:', s429Orders.map(o => `${o.date} (${o.payment_gateway}): ₹${o.total_gmv}`));
  }

  // 3. Check shiprocket_ledger sample and date ranges
  const shipmentStats = await queryOneAsync(`
    SELECT 
      COUNT(*) as total_shipments,
      MIN(order_date) as min_date,
      MAX(order_date) as max_date,
      SUM(total_deductions) as total_freight
    FROM shiprocket_ledger
  `);
  console.log('\n▶ Shiprocket Ledger Stats:', shipmentStats);

  const s429Shipments = await queryAllAsync(`SELECT awb_code, order_id, sku, payment_mode, order_date, status, total_deductions FROM shiprocket_ledger WHERE sku = 'S429'`);
  console.log(`  S429 Shipments count: ${s429Shipments.length}`);
  if (s429Shipments.length > 0) {
    console.log('  S429 Shipment dates:', s429Shipments.map(s => `${s.order_date} [${s.status}]: ₹${s.total_deductions}`));
  }

  // 4. Check meta_insights sample and date ranges
  const metaStats = await queryOneAsync(`
    SELECT 
      COUNT(*) as total_rows,
      MIN(date) as min_date,
      MAX(date) as max_date,
      SUM(spend_base) as total_spend_base
    FROM meta_insights
  `);
  console.log('\n▶ Meta Insights Stats:', metaStats);

  const sampleMeta = await queryAllAsync('SELECT date, campaign_name, spend_base FROM meta_insights LIMIT 10');
  console.log('  Sample Meta Insights:', sampleMeta);

  // 5. Test computeDualLedger for various date ranges
  console.log('\n▶ Testing computeDualLedger:');
  const allTimeRows = await computeDualLedger();
  console.log(`  All-Time Rows returned: ${allTimeRows.length}`);
  const s429AllTime = allTimeRows.filter(r => r.sku === 'S429');
  console.log('  S429 All-Time in computeDualLedger:', s429AllTime.map(r => ({
    mode: r.paymentMode,
    dispatched: r.ordersDispatched,
    settledDelivered: r.settled?.deliveredOrders,
    grossRev: r.settled?.grossRevenue
  })));

  // Test Last 7 Days (Today vs computed dates)
  const today = new Date();
  const todayStr = today.toISOString().split('T')[0];
  const d7 = new Date();
  d7.setDate(d7.getDate() - 7);
  const d7Str = d7.toISOString().split('T')[0];
  console.log(`\n  Checking 7d range: ${d7Str} to ${todayStr}`);

  const last7dRows = await computeDualLedger({ startDate: d7Str, endDate: todayStr });
  const s429Last7d = last7dRows.filter(r => r.sku === 'S429');
  console.log('  S429 Last 7d in computeDualLedger:', s429Last7d.map(r => ({
    mode: r.paymentMode,
    dispatched: r.ordersDispatched,
    settledDelivered: r.settled?.deliveredOrders,
    grossRev: r.settled?.grossRevenue
  })));

  process.exit(0);
}

diagnose().catch(err => {
  console.error('Diagnostic error:', err);
  process.exit(1);
});

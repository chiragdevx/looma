import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function testMatch() {
  const scope = await getLogisticsScope('buddhaji');
  console.log('Scope:', JSON.stringify(scope, null, 2));

  const sOrders = await queryAllAsync(
    "SELECT shopify_order_id, sku, product_name, date FROM shopify_orders WHERE tenant_id = 'buddhaji' AND date >= '2026-08-01' AND date <= '2026-08-31' LIMIT 10"
  );
  console.log('Sample Shopify Orders:');
  for (const s of sOrders) {
    console.log(`  Shopify Order: id=${s.shopify_order_id}, sku=${s.sku}, date=${s.date}, name=${s.product_name}`);
    const cleanId = s.shopify_order_id.replace(/^#/, '').trim();
    
    // Look up in shiprocket_ledger with raw SQL
    const matchedRows = await queryAllAsync(
      "SELECT id, order_id, channel_order_id, channel_id, channel_name, pickup_location, awb_code, status, raw_status, order_date FROM shiprocket_ledger WHERE tenant_id = 'buddhaji' AND (order_id = ? OR order_id = ? OR channel_order_id = ? OR channel_order_id = ?)",
      [s.shopify_order_id, cleanId, s.shopify_order_id, cleanId]
    );
    console.log(`    Found ${matchedRows.length} rows in shiprocket_ledger:`);
    for (const m of matchedRows) {
      const inScope = matchesLogisticsScope(m, scope);
      console.log(`      SR: order_id=${m.order_id}, ch_order_id=${m.channel_order_id}, ch_id=${m.channel_id}, ch_name=${m.channel_name}, pickup=${m.pickup_location}, status=${m.status}, date=${m.order_date}, inScope=${inScope}`);
    }
  }
}

testMatch().catch(console.error);

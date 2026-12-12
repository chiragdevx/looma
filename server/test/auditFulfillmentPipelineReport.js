import 'dotenv/config';
import { queryAllAsync, queryOneAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

async function runAudit() {
  console.log('============================================================');
  console.log('FULFILLMENT PIPELINE TRUE ORDER-GRAIN RECONCILIATION AUDIT');
  console.log('============================================================\n');

  const tenantId = 'buddhaji';
  const startDate = '2026-05-29';
  const endDate = '2026-08-27';

  // 1. Check Scope Configuration in DB
  const conn = await queryOneAsync(
    `SELECT * FROM logistics_connections WHERE tenant_id = $1 AND provider = 'shiprocket'`,
    [tenantId]
  );
  const channels = await queryAllAsync(
    `SELECT provider_channel_id AS channel_id, provider_channel_name AS channel_name, enabled AS is_active FROM logistics_scope_channels WHERE tenant_id = $1 AND provider = 'shiprocket' AND enabled = true`,
    [tenantId]
  );
  const pickups = await queryAllAsync(
    `SELECT provider_pickup_location_name AS pickup_location, enabled AS is_active FROM logistics_scope_pickup_locations WHERE tenant_id = $1 AND provider = 'shiprocket' AND enabled = true`,
    [tenantId]
  );
  const activeScope = await getLogisticsScope(tenantId, 'shiprocket');

  console.log('--- 1. ACTIVE SAVED LOGISTICS SCOPE ---');
  console.log('Is Configured:', activeScope.isConfigured);
  console.log('Channels:', channels.map(c => `${c.channel_name} (${c.channel_id})`));
  console.log('Pickup Locations:', pickups.map(p => p.pickup_location));
  console.log('');

  // 2. Fetch scoped Shopify orders in range
  const shopifyOrders = await queryAllAsync(`
    SELECT DISTINCT o.shopify_order_id, o.sku, o.payment_gateway, o.date, o.tags
    FROM shopify_orders o
    WHERE (o.tenant_id = $1 OR o.tenant_id IS NULL)
      AND o.date >= $2
      AND o.date <= $3
  `, [tenantId, startDate, endDate]);

  console.log('--- 2. SCOPED COMMERCIAL SHOPIFY ORDERS ---');
  console.log('Total Distinct Shopify Orders in Range:', shopifyOrders.length);
  console.log('');

  // 3. Fetch Shiprocket rows in range
  const srRowsRaw = await queryAllAsync(`
    SELECT l.order_id, l.channel_order_id, l.awb_code, l.status, l.raw_status,
           l.channel_id, l.channel_name, l.pickup_location, l.order_date
    FROM shiprocket_ledger l
    WHERE (l.tenant_id = $1 OR l.tenant_id IS NULL)
      AND l.order_date >= $2
      AND l.order_date <= $3
  `, [tenantId, startDate, endDate]);

  const scopedSrRows = srRowsRaw.filter(r => matchesLogisticsScope(r, activeScope));
  console.log('--- 3. SHIPROCKET ROWS ---');
  console.log('Total Raw SR Rows in Window:', srRowsRaw.length);
  console.log('Scoped SR Rows in Window:', scopedSrRows.length);
  console.log('');

  // 4. Run delivery rate engine
  const engineResult = await getAllProductDeliveryRates({
    tenantId,
    startDate,
    endDate
  });
  const ps = engineResult.portfolioStats;

  console.log('--- 4. LOOMA PORTFOLIO PIPELINE STATS ---');
  console.log('Total Shopify Orders:', ps.totalShopifyOrders);
  console.log('Matched Orders:', ps.totalMatchedOrders);
  console.log('Unmatched Orders:', ps.totalUnmatchedOrders);
  console.log('Total Logistics Records:', ps.totalLogisticsRecords);
  console.log('Pipeline breakdown:');
  console.log('  Unfulfilled:', ps.unfulfilled);
  console.log('  In Transit:', ps.inTransit);
  console.log('  NDR:', ps.ndr);
  console.log('  Delivered:', ps.delivered);
  console.log('  RTO:', ps.rto);
  console.log('  Exception:', ps.exception);
  console.log('  Cancelled:', ps.cancelled);
  console.log('  Unknown:', ps.unknown);

  const exactSum = ps.unfulfilled + ps.inTransit + ps.ndr + ps.delivered + ps.rto + (ps.exception || 0) + (ps.cancelled || 0) + (ps.unknown || 0);
  console.log('Pipeline Sum:', exactSum, 'vs Total Orders:', ps.totalShopifyOrders);
  console.log('Exact 1:1 Invariant Match:', exactSum === ps.totalShopifyOrders);
  console.log('');

  // 5. Audit Unfulfilled
  // Check the 11 known assigned rows: 10 raw_status=8, 1 raw_status=24
  const assignedInScope = scopedSrRows.filter(r => r.raw_status === '8' || r.raw_status === '24' || r.status_code === 8 || r.status_code === 24);
  console.log('--- 5. UNFULFILLED RECLASSIFICATION AUDIT ---');
  console.log('Total raw_status 8/24 assigned shipments in scope:', assignedInScope.length);
  assignedInScope.forEach(r => {
    const canonical = classifyShiprocketShipmentStatus(r.status, r.raw_status, r.status_code);
    console.log(`  Order: ${r.order_id || r.channel_order_id} | AWB: ${r.awb_code} | raw_status: ${r.raw_status} -> Classified as: ${canonical}`);
  });
  console.log('');

  // 6. Audit Exception
  const exceptionRows = scopedSrRows.filter(r => {
    const c = classifyShiprocketShipmentStatus(r.status, r.raw_status, r.status_code);
    return c === CANONICAL_SHIPMENT_STATUS.EXCEPTION;
  });
  const distinctExceptionOrders = new Set(exceptionRows.map(r => String(r.channel_order_id || r.order_id || '').replace(/^#/, '')));
  console.log('--- 6. EXCEPTION ORDER GRAIN AUDIT ---');
  console.log('Exception SR Shipment Rows:', exceptionRows.length);
  console.log('Distinct Commercial Exception Orders:', distinctExceptionOrders.size);
  console.log('Exception Order IDs:', Array.from(distinctExceptionOrders));
  console.log('');

  // 7. Audit Active RTO vs In Transit
  const activeRtoRows = scopedSrRows.filter(r => {
    const c = classifyShiprocketShipmentStatus(r.status, r.raw_status, r.status_code);
    return c === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO;
  });
  const finalRtoRows = scopedSrRows.filter(r => {
    const c = classifyShiprocketShipmentStatus(r.status, r.raw_status, r.status_code);
    return c === CANONICAL_SHIPMENT_STATUS.FINAL_RTO;
  });
  console.log('--- 7. RTO LIFECYCLE AUDIT ---');
  console.log('Active RTO Shipment Rows:', activeRtoRows.length);
  console.log('Final RTO Shipment Rows:', finalRtoRows.length);
  console.log('Combined RTO Rows:', activeRtoRows.length + finalRtoRows.length);
  console.log('Portfolio RTO Order Count:', ps.rto);
  console.log('');

  // 8. Audit Product-Row Invariant
  let productRowFailures = 0;
  for (const p of engineResult.products) {
    if (p.totalOrders > 0) {
      const pb = p.pipelineBreakdown;
      const rowSum = pb.unfulfilled + pb.inTransit + pb.ndr + pb.delivered + pb.rto + (pb.exception || 0) + (pb.cancelled || 0);
      if (rowSum !== p.totalOrders) {
        console.error(`  FAIL on SKU ${p.sku}: rowSum (${rowSum}) !== totalOrders (${p.totalOrders})`);
        productRowFailures++;
      }
    }
  }
  console.log('--- 8. PRODUCT-ROW INVARIANT AUDIT ---');
  console.log(`Product Row Audit Failures: ${productRowFailures} out of ${engineResult.products.length} products`);
  console.log('');

  // 9. Multi-Range Invariant Check
  console.log('--- 9. MULTI-RANGE INVARIANT AUDIT ---');
  const presets = ['last_7d', 'last_30d', 'this_month', 'maximum'];
  for (const preset of presets) {
    const r = await getAllProductDeliveryRates({ tenantId, preset });
    const s = r.portfolioStats;
    const calc = s.unfulfilled + s.inTransit + s.ndr + s.delivered + s.rto + (s.exception || 0) + (s.cancelled || 0) + (s.unknown || 0);
    const ok = calc === s.totalShopifyOrders;
    console.log(`  Preset ${preset.padEnd(12)}: Total=${s.totalShopifyOrders}, CalcSum=${calc}, Invariant=${ok ? 'PASSED ✓' : 'FAILED ✗'}`);
  }

  console.log('\n============================================================');
  console.log('AUDIT COMPLETE');
  console.log('============================================================');
  process.exit(0);
}

runAudit().catch(e => {
  console.error('Audit failed:', e);
  process.exit(1);
});

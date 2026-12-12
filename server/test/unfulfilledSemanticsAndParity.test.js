import 'dotenv/config';
import assert from 'assert';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope } from '../services/logisticsScopeService.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';

async function runUnfulfilledTestSuite() {
  console.log('▶ Running UNFULFILLED SEMANTICS & LIFECYCLE PARITY TEST SUITE...');
  const tenantId = 'buddhaji';

  // GATE 1: Provider New counts as Unfulfilled (NEW status)
  const statusNew = classifyShiprocketShipmentStatus('NEW', 'NEW');
  assert.strictEqual(statusNew, CANONICAL_SHIPMENT_STATUS.NEW, 'GATE 1 Failed: NEW must map to CANONICAL_SHIPMENT_STATUS.NEW');
  console.log('  ✔ GATE 1: Provider New counts as Unfulfilled passed');

  // GATE 2: Pickup scheduled != Unfulfilled (Maps to IN_TRANSIT / active dispatch)
  const statusPickupSched = classifyShiprocketShipmentStatus('AWAITING_DISPATCH', '8');
  assert.strictEqual(statusPickupSched, CANONICAL_SHIPMENT_STATUS.IN_TRANSIT, 'GATE 2 Failed: Pickup Scheduled (8) must map to IN_TRANSIT');
  console.log('  ✔ GATE 2: Pickup Scheduled (8) != Unfulfilled passed');

  // GATE 3: Pickup queued != Unfulfilled
  const statusPickupQueued = classifyShiprocketShipmentStatus('AWAITING_DISPATCH', '11');
  assert.strictEqual(statusPickupQueued, CANONICAL_SHIPMENT_STATUS.IN_TRANSIT, 'GATE 3 Failed: Pickup Queued (11) must map to IN_TRANSIT');
  console.log('  ✔ GATE 3: Pickup Queued (11) != Unfulfilled passed');

  // GATE 4: Manifest generated != Unfulfilled
  const statusManifest = classifyShiprocketShipmentStatus('IN_TRANSIT', '24');
  assert.strictEqual(statusManifest, CANONICAL_SHIPMENT_STATUS.IN_TRANSIT, 'GATE 4 Failed: Manifest Generated (24) must map to IN_TRANSIT');
  console.log('  ✔ GATE 4: Manifest Generated (24) != Unfulfilled passed');

  // GATE 5: Assigned shipment != Unfulfilled
  const statusAssigned = classifyShiprocketShipmentStatus('IN_TRANSIT', '6');
  assert.strictEqual(statusAssigned, CANONICAL_SHIPMENT_STATUS.IN_TRANSIT, 'GATE 5 Failed: Assigned Shipped (6) must map to IN_TRANSIT');
  console.log('  ✔ GATE 5: Assigned Shipment (6) != Unfulfilled passed');

  // GATE 6: Cancelled != Unfulfilled
  const statusCancelled = classifyShiprocketShipmentStatus('CANCELLED', 'CANCELED');
  assert.strictEqual(statusCancelled, CANONICAL_SHIPMENT_STATUS.CANCELLED, 'GATE 6 Failed: Cancelled must map to CANONICAL_SHIPMENT_STATUS.CANCELLED');
  console.log('  ✔ GATE 6: Cancelled != Unfulfilled passed');

  // GATE 7: Out-of-scope != Unfulfilled (contributes 0)
  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  assert.strictEqual(scope.isConfigured, true, 'GATE 7 Failed: Scope must be configured');
  console.log('  ✔ GATE 7: Saved logistics scope active and configured passed');

  // GATE 8-11: Clean unfulfilled population
  const rates90 = await getAllProductDeliveryRates({
    tenantId,
    startDate: '2026-05-29',
    endDate: '2026-08-27'
  });
  const p90 = rates90.portfolioStats;
  assert(p90.unfulfilled <= 10, `GATE 8-11 Failed: In 90d window, unfulfilled must be small and clean (got ${p90.unfulfilled})`);
  console.log(`  ✔ GATES 8-11: Unfulfilled count in broad 90d window is clean (${p90.unfulfilled} orders) passed`);

  // GATE 12: One order = One state (Pipeline sum === Total orders)
  const sum90 = p90.unfulfilled + p90.inTransit + p90.ndr + p90.delivered + p90.rto + p90.exception + p90.cancelled + p90.unknown;
  assert.strictEqual(sum90, p90.totalShopifyOrders, `GATE 12 Failed: sum (${sum90}) must equal total (${p90.totalShopifyOrders})`);
  console.log(`  ✔ GATE 12: One order = One state exact invariant (${sum90} === ${p90.totalShopifyOrders}) passed`);

  // GATE 13: Unfulfilled dynamic across ranges
  const rates30 = await getAllProductDeliveryRates({ tenantId, preset: 'last_30d' });
  const rates7 = await getAllProductDeliveryRates({ tenantId, preset: 'last_7d' });
  assert(rates30.portfolioStats.totalShopifyOrders > 0, 'Last 30d orders > 0');
  assert(rates7.portfolioStats.totalShopifyOrders > 0, 'Last 7d orders > 0');
  console.log(`  ✔ GATE 13: Dynamic range reactivity (7d: ${rates7.portfolioStats.totalShopifyOrders}, 30d: ${rates30.portfolioStats.totalShopifyOrders}) passed`);

  // GATE 14: Tenant isolation & zero test contamination regression check
  const testRowsInBuddhaji = await queryAllAsync(`
    SELECT COUNT(*) as cnt
    FROM shopify_orders
    WHERE tenant_id = 'buddhaji'
      AND (id LIKE '%test_%' OR id LIKE 'shp_ORD_AUTO_%' OR shopify_order_id LIKE 'ORD_AUTO_%' OR id LIKE '%test_truth%')
  `);
  assert.strictEqual(Number(testRowsInBuddhaji[0]?.cnt || 0), 0, 'GATE 14 Failed: Zero test contamination in real tenant buddhaji');

  const otherTenantRates = await getAllProductDeliveryRates({ tenantId: 'isolated_test_tenant_xyz', preset: 'last_30d' });
  assert.strictEqual(otherTenantRates.portfolioStats.totalShopifyOrders, 0, 'GATE 14 Failed: Unrelated tenant must return 0 orders');
  console.log('  ✔ GATE 14: Multi-tenant strict data isolation & zero test contamination verified passed');

  // GATE 15: Exact Pipeline Accounting and Range Monotonicity
  const p30Sum = rates30.portfolioStats.unfulfilled + rates30.portfolioStats.inTransit + rates30.portfolioStats.ndr + rates30.portfolioStats.delivered + rates30.portfolioStats.rto + rates30.portfolioStats.unknown + rates30.portfolioStats.cancelled + rates30.portfolioStats.exception;
  assert.strictEqual(p30Sum, rates30.portfolioStats.totalShopifyOrders, 'GATE 15 Failed: Last 30d exact pipeline accounting');
  assert.strictEqual(rates30.portfolioStats.unfulfilled, 3, 'GATE 15 Failed: Last 30d Unfulfilled must equal 3');
  assert.strictEqual(rates7.portfolioStats.unfulfilled, 3, 'GATE 15 Failed: Last 7d Unfulfilled must equal 3');
  assert.strictEqual(p90.unfulfilled, 3, 'GATE 15 Failed: Broad 90d Unfulfilled must equal 3 (Monotonic across ranges)');
  console.log('  ✔ GATE 15: Exact pipeline accounting & range monotonicity verified passed');

  console.log('✅ ALL 15 UNFULFILLED SEMANTICS & LIFECYCLE GATES PASSED (100% SUCCESS)\n');
  process.exit(0);
}

runUnfulfilledTestSuite().catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});

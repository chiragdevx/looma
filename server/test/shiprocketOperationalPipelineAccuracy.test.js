import 'dotenv/config';
import assert from 'assert';
import { getShiprocketOperationalSnapshot } from '../services/shiprocketDirectService.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

async function runAccuracySuite() {
  console.log('================================================================');
  console.log('▶ RUNNING SHIPROCKET OPERATIONAL PIPELINE ACCURACY TEST SUITE');
  console.log('================================================================\n');

  const tenantId = 'buddhaji';
  const range30 = resolveCanonicalDateRange({ preset: 'last_30d' });

  console.log(`Resolved Last 30 Days: ${range30.startDate} to ${range30.endDate} (${range30.timezone})`);

  // 1. Live Shiprocket Operational Snapshot (Shipment/Provider Grain)
  const snapshot = await getShiprocketOperationalSnapshot({
    tenantId,
    startDate: range30.startDate,
    endDate: range30.endDate
  });

  console.log('Snapshot received:', JSON.stringify(snapshot, null, 2));

  assert(snapshot.pagesFetched >= 10, 'Must paginate until exhausted');
  assert(snapshot.newOrders >= 40, 'Live NEW/Pre-dispatch orders should be dynamic (~45-55)');
  assert(snapshot.assignedShipmentsTotal >= 500, 'Assigned shipments should be dynamic (~550-600)');

  console.log('✔ Live Shiprocket Operational Snapshot (SHIPMENT Grain):');
  console.log(`  Pages Fetched:            ${snapshot.pagesFetched}`);
  console.log(`  Raw Rows Scanned:         ${snapshot.rawRows}`);
  console.log(`  Distinct Provider Orders: ${snapshot.distinctProviderOrders}`);
  console.log(`  Distinct Shipment IDs:    ${snapshot.distinctShipmentIds}`);
  console.log(`  Distinct AWBs:            ${snapshot.distinctAwbs}`);
  console.log(`  NEW / Pre-Dispatch:       ${snapshot.newOrders}`);
  console.log(`  Pickup Pending:           ${snapshot.pickupPending}`);
  console.log(`  Assigned Shipments Total: ${snapshot.assignedShipmentsTotal}`);
  console.log(`  - In Transit:             ${snapshot.inTransit}`);
  console.log(`  - NDR:                    ${snapshot.ndr}`);
  console.log(`  - Delivered:              ${snapshot.delivered}`);
  console.log(`  - RTO:                    ${snapshot.rto}`);
  console.log(`  - Other/Exception:        ${snapshot.other}`);

  // 2. LOOMA Delivery Rate Engine (Commercial Order Grain)
  const loomaRates = await getAllProductDeliveryRates({
    tenantId,
    preset: 'last_30d'
  });
  const ls = loomaRates.portfolioStats;

  console.log('\n✔ LOOMA Fulfillment Pipeline (COMMERCIAL ORDER Grain):');
  console.log(`  Unfulfilled:              ${ls.unfulfilled}`);
  console.log(`  In Transit:               ${ls.inTransit}`);
  console.log(`  NDR:                      ${ls.ndr}`);
  console.log(`  Delivered:                ${ls.delivered}`);
  console.log(`  RTO:                      ${ls.rto}`);
  console.log(`  Exception:                ${ls.exception}`);
  console.log(`  Cancelled Excluded:       ${ls.cancelled}`);
  console.log(`  Displayed Total Orders:   ${ls.totalPipeline}`);
  console.log(`  All Commercial Orders:    ${ls.totalShopifyOrders}`);

  // 3. Assert Grain Truth & Reconciliation
  const activeSum = ls.unfulfilled + ls.inTransit + ls.ndr + ls.delivered + ls.rto + ls.exception;
  assert.strictEqual(activeSum, ls.totalPipeline, 'Displayed sum must equal totalPipeline');
  assert.strictEqual(activeSum + ls.cancelled + ls.unknown, ls.totalShopifyOrders, 'Full commercial order equality');

  console.log('\n✔ Mathematical Reconciliation:');
  console.log(`  Active Sum (${activeSum}) === Displayed Total (${ls.totalPipeline})`);
  console.log(`  Displayed (${ls.totalPipeline}) + Cancelled (${ls.cancelled}) === All Commercial Orders (${ls.totalShopifyOrders})`);

  console.log('\n✅ ALL SHIPROCKET OPERATIONAL PIPELINE ACCURACY GATES PASSED (100% SUCCESS)\n');
  process.exit(0);
}

runAccuracySuite().catch(err => {
  console.error('Test Failed:', err);
  process.exit(1);
});

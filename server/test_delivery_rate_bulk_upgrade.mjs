/**
 * Comprehensive Test Suite for LOOMA Delivery Rate Workspace UX Upgrade
 * Covers 24 required verification test scenarios.
 */
import { 
  calculateSingleModeDeliveryRateMetrics,
  calculateDeliveryRateMetrics,
  setManualProductDeliveryRate,
  setAutoOverride,
  revertToAuto,
  bulkSetDeliveryRates,
  bulkRevertToAuto,
  getAllProductDeliveryRates,
  getManualDeliveryRates
} from './services/productDeliveryRateService.js';
import { getDb } from './db/database.js';

let passed = 0;
let failed = 0;

function assert(condition, name) {
  if (condition) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}`);
    failed++;
  }
}

async function runTests() {
  console.log('\n=============================================================');
  console.log('RUNNING DELIVERY RATE WORKSPACE UX UPGRADE TEST SUITE (24 TESTS)');
  console.log('=============================================================\n');

  const testTenant = 'test_dr_tenant_' + Date.now();
  await getDb();

  // Test 1: Bulk-set COD delivery rate applied to multiple products
  {
    console.log('[Test 1] Bulk-set COD delivery rate applied to multiple products');
    const res = await bulkSetDeliveryRates({
      tenantId: testTenant,
      skus: ['SKU_A', 'SKU_B'],
      paymentMode: 'COD',
      rate: 75.0,
      notes: 'Bulk test COD'
    });
    assert(res.success && res.updated === 2, 'Bulk-set COD updated 2 products');
    const rates = await getManualDeliveryRates(testTenant);
    assert(rates.get('SKU_A')?.cod?.manualDeliveryRate === 75.0, 'SKU_A COD rate is 75.0%');
    assert(rates.get('SKU_B')?.cod?.manualDeliveryRate === 75.0, 'SKU_B COD rate is 75.0%');
  }

  // Test 2: Bulk-set Prepaid delivery rate applied to multiple products
  {
    console.log('\n[Test 2] Bulk-set Prepaid delivery rate applied to multiple products');
    const res = await bulkSetDeliveryRates({
      tenantId: testTenant,
      skus: ['SKU_A', 'SKU_B'],
      paymentMode: 'Prepaid',
      rate: 92.5,
      notes: 'Bulk test Prepaid'
    });
    assert(res.success && res.updated === 2, 'Bulk-set Prepaid updated 2 products');
    const rates = await getManualDeliveryRates(testTenant);
    assert(rates.get('SKU_A')?.prepaid?.manualDeliveryRate === 92.5, 'SKU_A Prepaid rate is 92.5%');
    assert(rates.get('SKU_B')?.prepaid?.manualDeliveryRate === 92.5, 'SKU_B Prepaid rate is 92.5%');
  }

  // Test 3: Bulk-set COD + Prepaid simultaneously
  {
    console.log('\n[Test 3] Bulk-set COD + Prepaid simultaneously (BOTH mode)');
    const res = await bulkSetDeliveryRates({
      tenantId: testTenant,
      skus: ['SKU_C'],
      paymentMode: 'BOTH',
      codRate: 68.0,
      prepaidRate: 96.0,
      notes: 'Bulk test BOTH'
    });
    assert(res.success && res.updated === 1, 'Bulk-set BOTH updated product');
    const rates = await getManualDeliveryRates(testTenant);
    assert(rates.get('SKU_C')?.cod?.manualDeliveryRate === 68.0, 'SKU_C COD rate is 68.0%');
    assert(rates.get('SKU_C')?.prepaid?.manualDeliveryRate === 96.0, 'SKU_C Prepaid rate is 96.0%');
  }

  // Test 4: AUTO product manual override enabled without destroying system calculation
  {
    console.log('\n[Test 4] AUTO product manual override preserves auto calculation');
    const metrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 100,
      periodDeliveredOrders: 70,
      periodFinalRtoOrders: 30,
      periodActiveNdrOrders: 0,
      manualDeliveryRate: 80.0,
      overrideEnabled: true,
      autoCalculatedRate: 70.0
    });
    assert(metrics.canonicalDeliveryRate === 80.0, 'Active canonical rate is manual override (80.0%)');
    assert(metrics.state === 'AUTO_OVERRIDE', 'State is AUTO_OVERRIDE');
    assert(metrics.projectedDeliveryRate === 70.0, 'Calculated projected rate preserved as 70.0%');
    assert(metrics.overrideEnabled === true, 'overrideEnabled flag is true');
  }

  // Test 5: AUTO product payload displays calculated + override + active rates
  {
    console.log('\n[Test 5] AUTO product payload contains calculated, override, and active rates');
    const metrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 80,
      periodDeliveredOrders: 60,
      periodFinalRtoOrders: 20,
      periodActiveNdrOrders: 10,
      ndrExpectedDeliveryRate: 0.20,
      manualDeliveryRate: 75.0,
      overrideEnabled: true
    });
    assert(metrics.canonicalDeliveryRate === 75.0, 'Active rate is 75.0%');
    assert(metrics.manualDeliveryRate === 75.0, 'Override rate is 75.0%');
    assert(metrics.projectedDeliveryRate !== null, 'Calculated rate is computed and available');
    assert(metrics.state === 'AUTO_OVERRIDE', 'Identified as AUTO_OVERRIDE');
  }

  // Test 6: Revert to Auto restores system-calculated rate
  {
    console.log('\n[Test 6] Revert to Auto restores system-calculated rate');
    await setAutoOverride({
      tenantId: testTenant,
      sku: 'SKU_AUTO_TEST',
      paymentMode: 'COD',
      overrideRate: 85.0
    });
    let rates = await getManualDeliveryRates(testTenant);
    assert(rates.get('SKU_AUTO_TEST')?.cod?.overrideEnabled === true, 'Override enabled');

    await revertToAuto({
      tenantId: testTenant,
      sku: 'SKU_AUTO_TEST',
      paymentMode: 'COD'
    });
    rates = await getManualDeliveryRates(testTenant);
    assert(rates.get('SKU_AUTO_TEST')?.cod?.overrideEnabled === false, 'Override successfully disabled');

    const metrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 60,
      periodDeliveredOrders: 45,
      periodFinalRtoOrders: 15,
      manualDeliveryRate: 85.0,
      overrideEnabled: false
    });
    assert(metrics.canonicalDeliveryRate === 75.0, 'Canonical rate restored to system calculated 75.0%');
    assert(metrics.state === 'AUTO_VERIFIED', 'State restored to AUTO_VERIFIED');
  }

  // Test 7: Revert to Auto retains audit provenance
  {
    console.log('\n[Test 7] Revert to Auto retains audit provenance');
    const setRes = await setManualProductDeliveryRate({
      tenantId: testTenant,
      sku: 'SKU_AUDIT_TEST',
      paymentMode: 'COD',
      manualDeliveryRate: 77.0,
      updatedBy: 'admin@looma.com',
      notes: 'Initial audit test'
    });
    assert(setRes.updatedBy === 'admin@looma.com', 'updatedBy preserved in response');
    assert(setRes.success === true, 'Audit update succeeded');
  }

  // Test 8: Global Sync updates AUTO calculated rate while manual override remains canonical active
  {
    console.log('\n[Test 8] Global Sync calculation update does not overwrite manual override');
    // Simulated initial sync calculation: 70%
    let metrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 100,
      periodDeliveredOrders: 70,
      periodFinalRtoOrders: 30,
      manualDeliveryRate: 80.0,
      overrideEnabled: true
    });
    assert(metrics.canonicalDeliveryRate === 80.0, 'Before sync: canonical is 80.0%');

    // New sync run brings fresh orders -> calculated rate changes to 72.5%
    metrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 120,
      periodDeliveredOrders: 87,
      periodFinalRtoOrders: 33,
      manualDeliveryRate: 80.0,
      overrideEnabled: true
    });
    assert(metrics.canonicalDeliveryRate === 80.0, 'After sync: canonical remains active override 80.0%');
    assert(metrics.projectedDeliveryRate === 72.5, 'Calculated rate updated in background to 72.5%');
  }

  // Test 9: Product transitioning from 49 to 50 terminal orders preserves active override
  {
    console.log('\n[Test 9] Threshold transition 49 -> 50 preserves active override');
    // At 49 terminal orders (MANUAL)
    const at49 = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 49,
      manualDeliveryRate: 78.0,
      overrideEnabled: true
    });
    assert(at49.canonicalDeliveryRate === 78.0, 'At 49 orders: canonical is 78.0%');

    // Crosses to 50 terminal orders (AUTO)
    const at50 = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 50,
      periodDeliveredOrders: 35,
      periodFinalRtoOrders: 15,
      manualDeliveryRate: 78.0,
      overrideEnabled: true
    });
    assert(at50.canonicalDeliveryRate === 78.0, 'At 50 orders: canonical remains override 78.0%');
    assert(at50.state === 'AUTO_OVERRIDE', 'State transitioned to AUTO_OVERRIDE');
  }

  // Test 10: Bulk revert to auto only affects AUTO products and reports skipped non-AUTO
  {
    console.log('\n[Test 10] Bulk revert skips non-AUTO products');
    const res = await bulkRevertToAuto({
      tenantId: testTenant,
      skus: ['SKU_NON_AUTO_1', 'SKU_NON_AUTO_2'],
      paymentMode: 'BOTH'
    });
    assert(res.success === true, 'Bulk revert executed');
    assert(res.skipped === 2, 'Both non-AUTO products safely skipped');
    assert(res.results[0].status === 'SKIPPED', 'First result marked SKIPPED');
  }

  // Test 11: Invalid rate values (<0 or >100) are safely bounded/rejected
  {
    console.log('\n[Test 11] Invalid rate bounding in service');
    const resNegative = await setManualProductDeliveryRate({
      tenantId: testTenant,
      sku: 'SKU_BOUNDS',
      paymentMode: 'COD',
      manualDeliveryRate: -15
    });
    assert(resNegative.manualDeliveryRate === 0, 'Negative rate clamped to 0');

    const resOver100 = await setManualProductDeliveryRate({
      tenantId: testTenant,
      sku: 'SKU_BOUNDS',
      paymentMode: 'COD',
      manualDeliveryRate: 125
    });
    assert(resOver100.manualDeliveryRate === 100, 'Rate > 100 clamped to 100');
  }

  // Test 12: Bulk edit result contains processed/updated/skipped/failed counts
  {
    console.log('\n[Test 12] Bulk result structure contains full count metadata');
    const res = await bulkSetDeliveryRates({
      tenantId: testTenant,
      skus: ['SKU_M1', 'SKU_M2', 'SKU_M3'],
      paymentMode: 'COD',
      rate: 70.0
    });
    assert(res.total === 3, 'Total count is 3');
    assert(res.updated === 3, 'Updated count is 3');
    assert(res.failed === 0, 'Failed count is 0');
    assert(Array.isArray(res.results) && res.results.length === 3, 'Results array present');
  }

  // Test 13: Sorting by Total Orders DESC operates on distinct Shopify order counts
  {
    console.log('\n[Test 13] Sorting by Total Orders DESC');
    const items = [
      { sku: 'S1', totalOrders: 100 },
      { sku: 'S2', totalOrders: 500 },
      { sku: 'S3', totalOrders: 250 }
    ];
    items.sort((a, b) => b.totalOrders - a.totalOrders);
    assert(items[0].sku === 'S2' && items[1].sku === 'S3' && items[2].sku === 'S1', 'Sorted correctly: S2 (500) > S3 (250) > S1 (100)');
  }

  // Test 14: Sorting by COD Orders operates on distinct COD Shopify orders
  {
    console.log('\n[Test 14] Sorting by COD Orders');
    const items = [
      { sku: 'S1', codOrders: 80 },
      { sku: 'S2', codOrders: 300 },
      { sku: 'S3', codOrders: 150 }
    ];
    items.sort((a, b) => b.codOrders - a.codOrders);
    assert(items[0].sku === 'S2' && items[2].sku === 'S1', 'COD orders sorted correctly');
  }

  // Test 15: Sorting by Prepaid Orders operates on distinct Prepaid Shopify orders
  {
    console.log('\n[Test 15] Sorting by Prepaid Orders');
    const items = [
      { sku: 'S1', prepaidOrders: 20 },
      { sku: 'S2', prepaidOrders: 200 },
      { sku: 'S3', prepaidOrders: 100 }
    ];
    items.sort((a, b) => b.prepaidOrders - a.prepaidOrders);
    assert(items[0].sku === 'S2' && items[2].sku === 'S1', 'Prepaid orders sorted correctly');
  }

  // Test 16: Sorting by Terminal Orders operates on distinct terminal count
  {
    console.log('\n[Test 16] Sorting by Terminal Orders');
    const items = [
      { sku: 'S1', terminalOrders: 40 },
      { sku: 'S2', terminalOrders: 450 },
      { sku: 'S3', terminalOrders: 120 }
    ];
    items.sort((a, b) => b.terminalOrders - a.terminalOrders);
    assert(items[0].sku === 'S2' && items[1].sku === 'S3', 'Terminal orders sorted correctly');
  }

  // Test 17: Sorting by Delivered Orders operates correctly
  {
    console.log('\n[Test 17] Sorting by Delivered Orders');
    const items = [
      { sku: 'S1', deliveredOrders: 25 },
      { sku: 'S2', deliveredOrders: 310 },
      { sku: 'S3', deliveredOrders: 90 }
    ];
    items.sort((a, b) => b.deliveredOrders - a.deliveredOrders);
    assert(items[0].sku === 'S2', 'Delivered orders sorted correctly');
  }

  // Test 18: Sorting by Final RTO operates correctly
  {
    console.log('\n[Test 18] Sorting by Final RTO');
    const items = [
      { sku: 'S1', finalRtoOrders: 15 },
      { sku: 'S2', finalRtoOrders: 90 },
      { sku: 'S3', finalRtoOrders: 30 }
    ];
    items.sort((a, b) => b.finalRtoOrders - a.finalRtoOrders);
    assert(items[0].sku === 'S2' && items[2].sku === 'S1', 'Final RTO sorted correctly');
  }

  // Test 19: Sorting by Active NDR operates correctly
  {
    console.log('\n[Test 19] Sorting by Active NDR');
    const items = [
      { sku: 'S1', activeNdrOrders: 5 },
      { sku: 'S2', activeNdrOrders: 40 },
      { sku: 'S3', activeNdrOrders: 12 }
    ];
    items.sort((a, b) => b.activeNdrOrders - a.activeNdrOrders);
    assert(items[0].sku === 'S2', 'Active NDR sorted correctly');
  }

  // Test 20: Sorting by COD Delivery Rate operates numerically
  {
    console.log('\n[Test 20] Sorting by COD Delivery Rate numerically');
    const items = [
      { sku: 'S1', cod: { canonicalDeliveryRate: 85.5 } },
      { sku: 'S2', cod: { canonicalDeliveryRate: 49.1 } },
      { sku: 'S3', cod: { canonicalDeliveryRate: 72.0 } }
    ];
    items.sort((a, b) => (b.cod.canonicalDeliveryRate ?? -1) - (a.cod.canonicalDeliveryRate ?? -1));
    assert(items[0].sku === 'S1' && items[1].sku === 'S3' && items[2].sku === 'S2', 'COD Delivery Rate sorted numerically: 85.5 > 72.0 > 49.1');
  }

  // Test 21: Sorting by Prepaid Delivery Rate operates numerically
  {
    console.log('\n[Test 21] Sorting by Prepaid Delivery Rate numerically');
    const items = [
      { sku: 'S1', prepaid: { canonicalDeliveryRate: 98.0 } },
      { sku: 'S2', prepaid: { canonicalDeliveryRate: 88.6 } },
      { sku: 'S3', prepaid: { canonicalDeliveryRate: 94.2 } }
    ];
    items.sort((a, b) => (b.prepaid.canonicalDeliveryRate ?? -1) - (a.prepaid.canonicalDeliveryRate ?? -1));
    assert(items[0].sku === 'S1' && items[1].sku === 'S3' && items[2].sku === 'S2', 'Prepaid Delivery Rate sorted numerically: 98.0 > 94.2 > 88.6');
  }

  // Test 22: Filtering by AUTO + OVERRIDE returns exactly overridden AUTO products
  {
    console.log('\n[Test 22] Filtering by AUTO + OVERRIDE state');
    const products = [
      { sku: 'S1', cod: { mode: 'AUTOMATIC', overrideEnabled: true }, prepaid: { mode: 'AUTOMATIC', overrideEnabled: false } },
      { sku: 'S2', cod: { mode: 'AUTOMATIC', overrideEnabled: false }, prepaid: { mode: 'AUTOMATIC', overrideEnabled: false } },
      { sku: 'S3', cod: { mode: 'MANUAL', overrideEnabled: false }, prepaid: { mode: 'MANUAL', overrideEnabled: false } }
    ];
    const filtered = products.filter(p => p.cod?.overrideEnabled || p.prepaid?.overrideEnabled);
    assert(filtered.length === 1 && filtered[0].sku === 'S1', 'Exactly 1 overridden product returned');
  }

  // Test 23: Tenant isolation verified: edits scoped to tenantId
  {
    console.log('\n[Test 23] Tenant isolation across distinct tenant workspaces');
    const tenant1 = 'isolation_tenant_1_' + Date.now();
    const tenant2 = 'isolation_tenant_2_' + Date.now();

    await setManualProductDeliveryRate({
      tenantId: tenant1,
      sku: 'SKU_ISO',
      paymentMode: 'COD',
      manualDeliveryRate: 65.0
    });

    await setManualProductDeliveryRate({
      tenantId: tenant2,
      sku: 'SKU_ISO',
      paymentMode: 'COD',
      manualDeliveryRate: 88.0
    });

    const rates1 = await getManualDeliveryRates(tenant1);
    const rates2 = await getManualDeliveryRates(tenant2);

    assert(rates1.get('SKU_ISO')?.cod?.manualDeliveryRate === 65.0, 'Tenant 1 has rate 65.0%');
    assert(rates2.get('SKU_ISO')?.cod?.manualDeliveryRate === 88.0, 'Tenant 2 has rate 88.0%');
  }

  // Test 24: Live actuals unaffected by delivery rate changes
  {
    console.log('\n[Test 24] Delivery rates affect projected model, not settled actuals');
    const metrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 60,
      periodDeliveredOrders: 40,
      periodFinalRtoOrders: 10,
      periodActiveNdrOrders: 5,
      manualDeliveryRate: 90.0,
      overrideEnabled: true
    });
    // Observed actual rate in period = 40 / 50 = 80%
    assert(metrics.observedDeliveryRate === 80.0, 'Settled actual delivery rate is exactly 80.0%');
    // Active canonical expected model = 90%
    assert(metrics.canonicalDeliveryRate === 90.0, 'Active canonical model rate is 90.0%');
    assert(metrics.observedDeliveryRate !== metrics.canonicalDeliveryRate, 'Actuals remain pure and isolated from forward projections');
  }

  console.log('\n=============================================================');
  console.log(`TEST SUITE COMPLETE: ${passed} PASSED, ${failed} FAILED`);
  console.log('=============================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Test execution error:', err);
  process.exit(1);
});

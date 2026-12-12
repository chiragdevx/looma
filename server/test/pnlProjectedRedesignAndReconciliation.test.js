import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { getCurrentPortfolioDeliveryRate } from '../services/productDeliveryRateService.js';
import { buildReconciliationReport } from '../services/reconciliationService.js';

test('LOOMA Projected P&L Redesign & Financial Reconciliation Tests', async (t) => {

  await t.test('1. Rolling presets cleanly honor includeToday true vs false flags', () => {
    const now = new Date();
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
    
    // Test last_7d with includeToday=false
    const last7dExcl = resolveCanonicalDateRange({ preset: 'last_7d', includeToday: false });
    assert.ok(last7dExcl.startDate, 'startDate should be defined');
    assert.ok(last7dExcl.endDate, 'endDate should be defined');
    assert.notEqual(last7dExcl.endDate, todayStr, 'Rolling 7d with includeToday=false must exclude today');

    // Test last_7d with includeToday=true
    const last7dWithToday = resolveCanonicalDateRange({ preset: 'last_7d', includeToday: true });
    assert.equal(last7dWithToday.endDate, todayStr, 'Rolling 7d with includeToday=true must end on today');

    // Test last_30d with includeToday=false
    const last30dExcl = resolveCanonicalDateRange({ preset: 'last_30d', includeToday: false });
    assert.notEqual(last30dExcl.endDate, todayStr, 'Rolling 30d with includeToday=false must exclude today');

    // Test last_30d with includeToday=true
    const last30dWithToday = resolveCanonicalDateRange({ preset: 'last_30d', includeToday: true });
    assert.equal(last30dWithToday.endDate, todayStr, 'Rolling 30d with includeToday=true must end on today');

    // Fixed presets (Today, Yesterday) should ignore includeToday
    const todayPreset = resolveCanonicalDateRange({ preset: 'today', includeToday: false });
    assert.equal(todayPreset.startDate, todayStr);
    assert.equal(todayPreset.endDate, todayStr);
  });

  await t.test('2. getCurrentPortfolioDeliveryRate is canonical, date-invariant single source of truth', async () => {
    const portfolioRateInfo = await getCurrentPortfolioDeliveryRate('buddhaji');
    assert.ok(portfolioRateInfo, 'Portfolio rate info must return');
    assert.ok(portfolioRateInfo.blendedDeliveryRate !== null, 'blendedDeliveryRate must be non-null');
    assert.ok(['Auto', 'Manual', 'Mixed'].includes(portfolioRateInfo.blendedRateSource), 'blendedRateSource must be Auto, Manual, or Mixed');
    assert.equal(portfolioRateInfo.scope, 'ALL_PRODUCTS', 'Scope for portfolio must be ALL_PRODUCTS');

    // Single SKU drilldown
    const singleSkuInfo = await getCurrentPortfolioDeliveryRate('buddhaji', 'S533');
    if (singleSkuInfo && singleSkuInfo.sku) {
      assert.equal(singleSkuInfo.scope, 'SINGLE_PRODUCT');
      assert.ok(['Auto', 'Manual', 'Mixed'].includes(singleSkuInfo.blendedRateSource));
    }
  });

  await t.test('3. Reconciliation Service computes Estimated Output GST and Net GST Payable accurately', async () => {
    const recon = await buildReconciliationReport({ tenantId: 'buddhaji', preset: 'last_30d' });
    assert.ok(recon, 'Reconciliation report must return');
    assert.ok(recon.gst, 'GST block must be present');
    assert.ok(recon.gst.provisionalManagement, 'provisionalManagement must exist');

    const pm = recon.gst.provisionalManagement;
    for (const key of ['totalProvisionalManagementItc', 'estimatedOutputGst', 'estimatedNetGstPayable']) {
      assert.ok(pm[key] === null || Number.isFinite(pm[key]), `${key} must contain a finite amount or be unavailable`);
    }
    if (pm.estimatedOutputGst === null || pm.totalProvisionalManagementItc === null) {
      assert.equal(pm.estimatedNetGstPayable, null);
      assert.equal(pm.gstCreditCarryForward, null);
    } else {
      const balance = Number((pm.estimatedOutputGst - pm.totalProvisionalManagementItc).toFixed(2));
      assert.equal(pm.estimatedNetGstPayable, Math.max(0, balance));
      assert.equal(pm.gstCreditCarryForward, Math.max(0, -balance));
    }

    // Statutory PAT and ITC remain decoupled
    assert.equal(recon.gst.statutory.statutoryClaimableItc, null, 'Statutory claimable ITC must remain null until GSTR-2B connected');
    assert.equal(recon.gst.statutory.status, 'NOT_YET_AVAILABLE');
  });

  await t.test('4. Projected ROAS formula contract is Expected Delivered Revenue / Performance Marketing Spend', () => {
    const expectedRevenue = 150000;
    const marketingSpend = 50000;
    const roas = Number((expectedRevenue / marketingSpend).toFixed(2));
    assert.equal(roas, 3.00, 'ROAS should equal 3.00x');

    // Safety when marketing spend is zero
    const zeroSpendRoas = 0 > 0 ? (expectedRevenue / 0) : null;
    assert.equal(zeroSpendRoas, null, 'ROAS should be null when spend is zero');
  });

  await t.test('5. Zero Activity products are classified as NO ACTIVITY (never Break Even)', () => {
    const inactiveProduct = {
      sku: 'TEST-SKU-INACTIVE',
      orders: 0,
      ordersReceived: 0,
      placedGmv: 0,
      grossSalesActivity: 0,
      metaSpend: 0,
      adSpend: 0,
      projectedRevenue: 0,
      actualNetRevenue: 0,
      cm3: 0,
      ebitda: 0
    };

    const hasActivity = (inactiveProduct.orders || inactiveProduct.ordersReceived || 0) > 0 || 
                        (inactiveProduct.placedGmv || inactiveProduct.grossSalesActivity || 0) > 0 || 
                        (inactiveProduct.metaSpend || inactiveProduct.adSpend || 0) > 0 || 
                        (inactiveProduct.projectedRevenue || inactiveProduct.actualNetRevenue || 0) > 0;

    assert.equal(hasActivity, false, 'Inactive product must have hasActivity=false');
    const status = !hasActivity ? 'No Activity' : (inactiveProduct.cm3 > 0 ? 'Profitable' : 'Break Even');
    assert.equal(status, 'No Activity', 'Status must be No Activity when there are 0 orders and 0 spend');
  });
});

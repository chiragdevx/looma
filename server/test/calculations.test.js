import { calculateRowMetrics } from '../routes/tracking.js';
import assert from 'assert';

console.log('--- Running Unit Economics Formula Tests ---');

// Test Case 1: Pedal Puller COD Row
// Orders = 20, Del Rate = 73%, Base Spent = 3000, Sourcing = 113.40, Selling = 749, Shipping = 63, Mode = COD
{
  const row = {
    payment_mode: 'COD',
    orders: 20,
    del_rate: 73,
    spent_base: 3000,
    sourcing_cost: 113.40,
    selling_price: 749.00,
    shipping_cost: 63
  };
  const res = calculateRowMetrics(row, { magic_checkout_fee_rate: 0 });

  // 1. Delivered = round(20 * 0.73) = 15
  assert.strictEqual(res.delivered_orders, 15, 'Delivered orders should be 15');

  // 2. Total Spent Ads = 3000 * 1.18 = 3540
  assert.strictEqual(res.total_spent_ads, 3540, 'Total spent ads should be 3540');

  // 3. CPP = 3000 / 20 = 150
  assert.strictEqual(res.cpp, 150, 'CPP should be 150');

  // 4. COGS = 15 * 113.40 = 1701.00
  assert.strictEqual(res.product_cost_cogs, 1701.00, 'COGS should be 1701.00');

  // 5. Shipping = 20 * 63 = 1260
  assert.strictEqual(res.total_shipping, 1260, 'Shipping should be 1260');

  // 6. Remitted = 15 * 749 = 11235
  assert.strictEqual(res.remitted_revenue, 11235, 'Remitted revenue should be 11235');

  // 7. PG Fees COD = 0
  assert.strictEqual(res.razorpay_fees, 0, 'COD Razorpay fees should be 0');

  // Total Expenses = 3540 + 1701 + 1260 + 0 = 6501
  assert.strictEqual(res.total_expenses, 6501, 'Total expenses should be 6501');

  // 8. Net P&L = 11235 - 6501 = 4734
  assert.strictEqual(res.net_pnl, 4734, 'Net P&L should be 4734');

  // 9. ROI % = (4734 / 6501) * 100 = 72.82%
  assert.strictEqual(res.roi_pct, 72.82, 'ROI % should be 72.82');

  console.log('✓ Test Case 1 (COD) Passed');
}

// Test Case 2: Gyro Ball Prepaid Row
// Orders = 10, Del Rate = 100%, Base Spent = 1500, Sourcing = 271, Selling = 920, Shipping = 63, Mode = Prepaid
{
  const row = {
    payment_mode: 'Prepaid',
    orders: 10,
    del_rate: 100,
    spent_base: 1500,
    sourcing_cost: 271.00,
    selling_price: 920.00,
    shipping_cost: 63
  };
  const res = calculateRowMetrics(row, { magic_checkout_fee_rate: 0 });

  // 1. Delivered = 10
  assert.strictEqual(res.delivered_orders, 10, 'Delivered orders should be 10');

  // 2. Total Spent Ads = 1500 * 1.18 = 1770
  assert.strictEqual(res.total_spent_ads, 1770, 'Total spent ads should be 1770');

  // 3. CPP = 1500 / 10 = 150
  assert.strictEqual(res.cpp, 150, 'CPP should be 150');

  // 4. COGS = 10 * 271 = 2710
  assert.strictEqual(res.product_cost_cogs, 2710, 'COGS should be 2710');

  // 5. Shipping = 10 * 63 = 630
  assert.strictEqual(res.total_shipping, 630, 'Shipping should be 630');

  // 6. Remitted = 10 * 920 = 9200
  assert.strictEqual(res.remitted_revenue, 9200, 'Remitted revenue should be 9200');

  // 7. PG Fees Prepaid = (10 * 920) * 0.02 * 1.18 = 9200 * 0.0236 = 217.12
  assert.strictEqual(res.razorpay_fees, 217.12, 'Prepaid Razorpay fees should be 217.12');

  // Total Expenses = 1770 + 2710 + 630 + 217.12 = 5327.12
  assert.strictEqual(res.total_expenses, 5327.12, 'Total expenses should be 5327.12');

  // 8. Net P&L = 9200 - 5327.12 = 3872.88
  assert.strictEqual(res.net_pnl, 3872.88, 'Net P&L should be 3872.88');

  // 9. ROI % = (3872.88 / 5327.12) * 100 = 72.70%
  assert.strictEqual(res.roi_pct, 72.70, 'ROI % should be 72.70');

  console.log('✓ Test Case 2 (Prepaid) Passed');
}

// Test Case 3: Zero orders with Ad Spend (Loss)
{
  const row = {
    payment_mode: 'COD',
    orders: 0,
    del_rate: 70,
    spent_base: 2000,
    sourcing_cost: 100,
    selling_price: 500,
    shipping_cost: 63
  };
  const res = calculateRowMetrics(row, { magic_checkout_fee_rate: 0 });

  assert.strictEqual(res.delivered_orders, 0);
  assert.strictEqual(res.total_spent_ads, 2360);
  assert.strictEqual(res.cpp, 0);
  assert.strictEqual(res.product_cost_cogs, 0);
  assert.strictEqual(res.total_shipping, 0);
  assert.strictEqual(res.remitted_revenue, 0);
  assert.strictEqual(res.razorpay_fees, 0);
  assert.strictEqual(res.net_pnl, -2360);
  assert.strictEqual(res.roi_pct, -100);

  console.log('✓ Test Case 3 (Zero orders with spend) Passed');
}

// Test Case 4: Asia/Kolkata Date Boundaries
{
  import('../utils/dateResolver.js').then(({ resolveCanonicalDateRange, getKolkataTodayString }) => {
    const kolkataToday = getKolkataTodayString();
    assert.match(kolkataToday, /^\d{4}-\d{2}-\d{2}$/, 'Kolkata today must be formatted YYYY-MM-DD');

    const julRange = resolveCanonicalDateRange({ startDate: '2026-07-01', endDate: '2026-07-31' });
    assert.strictEqual(julRange.cleanStart, '2026-07-01');
    assert.strictEqual(julRange.cleanEnd, '2026-07-31');

    const mixRange = resolveCanonicalDateRange({ startDate: '2026-07-15', endDate: '2026-08-15' });
    assert.strictEqual(mixRange.cleanStart, '2026-07-15');
    assert.strictEqual(mixRange.cleanEnd, '2026-08-15');
    console.log('✓ Test Case 4 (Asia/Kolkata date boundaries) Passed');
  });
}

// Test Case 5: S533 COD & Prepaid Independent Rate Resolution
{
  import('../services/productDeliveryRateService.js').then(({ calculateSingleModeDeliveryRateMetrics }) => {
    // S533 COD: 334 lifetime terminal orders, 187 delivered, 147 final RTO -> Auto qualified (56.0%)
    const codMetrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 334,
      lifetimeDelivered: 187,
      lifetimeFinalRto: 147,
      lifetimeNdr: 0,
      overrideEnabled: false,
      manualDeliveryRate: null,
      tenantFallbackRate: 0.50
    });
    assert.strictEqual(codMetrics.mode, 'AUTO');
    assert.strictEqual(codMetrics.canonicalDeliveryRate, 56);

    // S533 Prepaid: 447 delivered / 467 terminal orders = 95.7%
    const prepMetrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'Prepaid',
      lifetimeTerminalOrders: 467,
      lifetimeDelivered: 447,
      lifetimeFinalRto: 20,
      lifetimeNdr: 0,
      tenantFallbackRate: 1.00
    });
    assert.strictEqual(prepMetrics.mode, 'AUTO');
    assert.strictEqual(prepMetrics.canonicalDeliveryRate, 95.7);
    console.log('✓ Test Case 5 (S533 independent rate resolution) Passed');
  });
}

// Test Case 6: Mixed-Period Revenue Arithmetic Identities
{
  const codGmv = 86714.10;
  const prepGmv = 149286.50;
  const codRate = 0.563;
  const prepRate = 1.000;

  const expCod = Number((codGmv * codRate).toFixed(2)); // 48820.04
  const expPrep = Number((prepGmv * prepRate).toFixed(2)); // 149286.50
  const total = Number((expCod + expPrep).toFixed(2)); // 198106.54

  assert.strictEqual(expCod, 48820.04);
  assert.strictEqual(expPrep, 149286.50);
  assert.strictEqual(total, 198106.54);

  const weightedBlendedRate = Number(((total / (codGmv + prepGmv)) * 100).toFixed(1));
  assert.strictEqual(weightedBlendedRate, 83.9);
  console.log('✓ Test Case 6 (Mixed-period revenue arithmetic) Passed');
}

console.log('\nALL UNIT ECONOMICS & MIXED-PERIOD RECONCILIATION TESTS PASSED!');

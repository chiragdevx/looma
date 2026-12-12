import test from 'node:test';
import assert from 'node:assert/strict';
import { METRIC_HELP_REGISTRY, getMetricHelp } from '../../client/src/domain/MetricHelpRegistry.js';
import fs from 'fs';

test('Metric Calculation Transparency: All Projected P&L metrics must be defined in METRIC_HELP_REGISTRY', async (t) => {
  const requiredMetrics = [
    // Assumptions Strip
    'blendedDeliveryRate',
    'activeNdrRecovery',
    'cogsCoverage',
    'orders',
    'projectedRoas',

    // Top 6 KPI Cards
    'expectedRevenue',
    'profitAfterProductCost',
    'profitAfterShippingAndFees',
    'profitAfterMarketing',
    'finalOperatingProfit',
    'profitMargin',

    // Waterfall Steps
    'productCost',
    'shippingAndRtoCost',
    'paymentAndCheckoutFees',
    'marketingSpend',
    'operatingCosts',

    // Cost Structure Distribution
    'productCost',
    'shippingAndRtoCost',
    'marketingSpend',
    'paymentAndCheckoutFees',
    'operatingCosts',

    // Projection Progress
    'projectionProgress',
    'outcomeProgress',
    'revenueRealization',
    'deliveryPerformance',
    'profitPerformance',
    'tooEarlyToJudge',

    // Product Ledger Table Headers & Status
    'placedUnits',
    'placedGmv',
    'cpp',
    'projectedRevenue',
    'projectedRoi',
    'projectedProfit',
    'productStatusRule',

    // Expanded Product Row Details
    'paymentMix',
    'deliveryModelProvenance',
    'logisticsAndGatewayFees',
    'productUnitEconomics',

    // Portfolio Total & Reconciliation
    'portfolioTotal',
    'totalsMatch',
    'unallocatedMarketingSpend',
    'unallocatedOperatingOverheads',

    // GST & Tax Position
    'estimatedOutputGst',
    'estimatedGstCredit',
    'estimatedNetGstPayable',
    'cashProfitAfterGstOutflow',
    'taxReadiness'
  ];

  const uniqueMetrics = [...new Set(requiredMetrics)];

  for (const metricKey of uniqueMetrics) {
    const entry = getMetricHelp(metricKey);
    assert.ok(entry, `Metric "${metricKey}" must exist in METRIC_HELP_REGISTRY`);
    assert.ok(entry.title && entry.title !== metricKey, `Metric "${metricKey}" must have a valid title`);
    assert.ok(entry.category, `Metric "${metricKey}" must have a category`);
    assert.ok(entry.type, `Metric "${metricKey}" must have a classification type`);
    assert.ok(entry.source, `Metric "${metricKey}" must have a verified source`);
    assert.ok(entry.meaning, `Metric "${metricKey}" must have a detailed meaning`);
    assert.ok(entry.formula, `Metric "${metricKey}" must have an exact mathematical formula`);
  }
});

test('Cost Structure Distribution: Every row must have its own InfoTooltip binding', async (t) => {
  const pnlViewSrc = fs.readFileSync('client/src/components/views/PnLIntelligenceView.jsx', 'utf8');

  // Verify that Cost Structure Distribution contains all 5 required helpKey bindings
  assert.ok(pnlViewSrc.includes("helpKey: 'productCost'"), 'Product Cost row must have helpKey: productCost');
  assert.ok(pnlViewSrc.includes("helpKey: 'shippingAndRtoCost'"), 'Shipping & RTO Cost row must have helpKey: shippingAndRtoCost');
  assert.ok(pnlViewSrc.includes("helpKey: 'marketingSpend'"), 'Marketing Spend row must have helpKey: marketingSpend');
  assert.ok(pnlViewSrc.includes("helpKey: 'paymentAndCheckoutFees'"), 'Payment & Checkout Fees row must have helpKey: paymentAndCheckoutFees');
  assert.ok(pnlViewSrc.includes("helpKey: 'operatingCosts'"), 'Operating Costs row must have helpKey: operatingCosts');

  // Verify that InfoTooltip is actually rendered in the loop
  assert.ok(pnlViewSrc.includes('metricKey={c.helpKey}'), 'InfoTooltip must be rendered per cost structure row');
});

test('Waterfall: Every waterfall step must have a valid canonical helpKey', async (t) => {
  const pnlViewSrc = fs.readFileSync('client/src/components/views/PnLIntelligenceView.jsx', 'utf8');

  assert.ok(pnlViewSrc.includes("helpKey: 'expectedRevenue'"), 'Waterfall Expected Revenue must have helpKey');
  assert.ok(pnlViewSrc.includes("helpKey: 'productCost'"), 'Waterfall Product Cost must have helpKey');
  assert.ok(pnlViewSrc.includes("helpKey: 'profitAfterProductCost'"), 'Waterfall CM1 must have helpKey');
  assert.ok(pnlViewSrc.includes("helpKey: 'shippingAndRtoCost'"), 'Waterfall Shipping must have helpKey');
  assert.ok(pnlViewSrc.includes("helpKey: 'paymentAndCheckoutFees'"), 'Waterfall PG Fees must have helpKey');
  assert.ok(pnlViewSrc.includes("helpKey: 'profitAfterShippingAndFees'"), 'Waterfall CM2 must have helpKey');
  assert.ok(pnlViewSrc.includes("helpKey: 'marketingSpend'"), 'Waterfall Marketing Spend must have helpKey');
  assert.ok(pnlViewSrc.includes("helpKey: 'profitAfterMarketing'"), 'Waterfall CM3 must have helpKey');
  assert.ok(pnlViewSrc.includes("helpKey: 'operatingCosts'"), 'Waterfall Operating Costs must have helpKey');
  assert.ok(pnlViewSrc.includes("helpKey: 'finalOperatingProfit'"), 'Waterfall EBITDA must have helpKey');
});

test('Product Ledger & Expanded Rows: MasterSheetGrid must bind canonical tooltips', async (t) => {
  const masterGridSrc = fs.readFileSync('client/src/components/MasterSheetGrid.jsx', 'utf8');

  // Table Headers
  assert.ok(masterGridSrc.includes('metricKey="orders"'), 'Orders column must have metricKey=orders');
  assert.ok(masterGridSrc.includes('metricKey="blendedDeliveryRate"'), 'Blended Del% column must have metricKey=blendedDeliveryRate');
  assert.ok(masterGridSrc.includes('metricKey="productCost"'), 'COGS column must have metricKey=productCost');
  assert.ok(masterGridSrc.includes('metricKey="shippingAndRtoCost"'), 'Logistics column must have metricKey=shippingAndRtoCost');
  assert.ok(masterGridSrc.includes('metricKey="marketingSpend"'), 'Marketing Spend column must have metricKey=marketingSpend');
  assert.ok(masterGridSrc.includes('metricKey="cpp"'), 'Cost/Order column must have metricKey=cpp');
  assert.ok(masterGridSrc.includes('metricKey="projectedRevenue"'), 'Projected Rev column must have metricKey=projectedRevenue');
  assert.ok(masterGridSrc.includes('metricKey="projectedRoas"'), 'Proj ROAS column must have metricKey=projectedRoas');
  assert.ok(masterGridSrc.includes('metricKey="projectedRoi"'), 'Proj ROI% column must have metricKey=projectedRoi');
  assert.ok(masterGridSrc.includes('metricKey="projectedProfit"'), 'Projected Profit column must have metricKey=projectedProfit');
  assert.ok(masterGridSrc.includes('metricKey="productStatusRule"'), 'Status column must have metricKey=productStatusRule');

  // Expanded Row Drawer
  assert.ok(masterGridSrc.includes('metricKey="paymentMix"'), 'Expanded drawer must have paymentMix');
  assert.ok(masterGridSrc.includes('metricKey="deliveryModelProvenance"'), 'Expanded drawer must have deliveryModelProvenance');
  assert.ok(masterGridSrc.includes('metricKey="logisticsAndGatewayFees"'), 'Expanded drawer must have logisticsAndGatewayFees');
  assert.ok(masterGridSrc.includes('metricKey="productUnitEconomics"'), 'Expanded drawer must have productUnitEconomics');

  // Totals & Reconciliation
  assert.ok(masterGridSrc.includes('metricKey="portfolioTotal"'), 'Portfolio Total must have metricKey=portfolioTotal');
  assert.ok(masterGridSrc.includes('metricKey="totalsMatch"'), 'Totals Match must have metricKey=totalsMatch');
});

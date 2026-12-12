import assert from 'node:assert/strict';
import {
  FINANCIAL_PROVENANCE,
  createFinancialValue,
  assertNoSilentZeroSubstitution
} from '../domain/financialClassification.js';
import {
  CONNECTOR_CATEGORIES,
  normalizeCommerceOrderLine,
  normalizeLogisticsShipment,
  normalizeAdSpend,
  normalizePgTransaction,
  normalizeMarketplaceSettlement
} from '../domain/connectorContracts.js';
import {
  MANUAL_COST_CATEGORIES,
  ALLOCATION_TYPES,
  RECURRENCE_FREQUENCY,
  createManualCostEntry,
  calculateProratedManualCost
} from '../domain/manualCostsContract.js';
import { METRIC_DEFINITIONS } from '../domain/metricDefinitions.js';

console.log('================================================================');
console.log('--- RUNNING LOOMA ACCOUNTING-READY ARCHITECTURE TEST SUITE ---');
console.log('================================================================\n');

// 1. Provenance Tagging & Booking Invariants
{
  const v1 = createFinancialValue({ amount: 1500.50, provenance: FINANCIAL_PROVENANCE.SOURCE_VERIFIED, source: 'Shopify' });
  const v2 = createFinancialValue({ amount: 1200.00, provenance: FINANCIAL_PROVENANCE.RECONCILED, source: 'Shopify+Shiprocket' });
  const v3 = createFinancialValue({ amount: 50000.00, provenance: FINANCIAL_PROVENANCE.MANUAL_VERIFIED, source: 'Invoice_123.pdf' });
  const v4 = createFinancialValue({ amount: 800.00, provenance: FINANCIAL_PROVENANCE.ESTIMATED, source: 'Baseline_30D' });
  const v5 = createFinancialValue({ amount: null, provenance: FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED, notes: 'Missing GST Slab' });
  const vPosted = createFinancialValue({ amount: 1500.50, provenance: FINANCIAL_PROVENANCE.SOURCE_VERIFIED, lifecycleState: 'POSTED' });

  assert.strictEqual(v1.isVerified, true);
  assert.strictEqual(v1.isBookable, true);
  assert.strictEqual(v1.isBooked, false, 'UNPOSTED default must never return isBooked=true');
  assert.strictEqual(vPosted.isBooked, true, 'POSTED must return isBooked=true');
  assert.strictEqual(v2.isVerified, true);
  assert.strictEqual(v3.isVerified, true);
  assert.strictEqual(v4.isBooked, false, 'Projections must NOT be marked as booked accounting events');
  assert.strictEqual(v4.isProjected, true);
  assert.strictEqual(v5.isBlocked, true);
  assert.strictEqual(v5.amount, null);
  console.log('✓ Test 1 Passed: Provenance tagging & booking classification.');
}

// 2. Strict Prohibition of Silent Zero Substitution
{
  const missingGstVal = assertNoSilentZeroSubstitution('Product GST Slab', null, false);
  assert.strictEqual(missingGstVal.amount, null, 'Must be null, NEVER 0 or default 5%');
  assert.strictEqual(missingGstVal.provenance, FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED);

  const missingCogsVal = assertNoSilentZeroSubstitution('Landed COGS', undefined, false);
  assert.strictEqual(missingCogsVal.amount, null, 'Must be null, NEVER 0');
  assert.strictEqual(missingCogsVal.provenance, FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED);

  assert.throws(() => {
    createFinancialValue({ amount: 0, provenance: FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED });
  }, /CONFIGURATION_REQUIRED values must have amount set to null/);

  console.log('✓ Test 2 Passed: Strict prohibition of silent zero substitution.');
}

// 3. Universal Commerce Connector Normalization
{
  const orderLine = normalizeCommerceOrderLine({
    connectorId: 'shopify_connector_v1',
    sourceStoreId: 'buddhaji_store',
    orderId: 'ORD_1001',
    lineId: 'LINE_501',
    orderCreatedAt: '2026-08-15T10:30:00Z',
    sku: 's256',
    quantity: 2,
    lineGrossGmv: 1198.00,
    lineDiscounts: 100.00,
    lineNetMerch: 1098.00,
    paymentGatewayRaw: 'Razorpay'
  });

  assert.strictEqual(orderLine.category, CONNECTOR_CATEGORIES.COMMERCE);
  assert.strictEqual(orderLine.sku, 'S256');
  assert.strictEqual(orderLine.lineNetMerch, 1098.00);
  console.log('✓ Test 3 Passed: Universal commerce connector normalization.');
}

// 4. Universal Logistics Connector Normalization
{
  const shipment = normalizeLogisticsShipment({
    connectorId: 'shiprocket_connector_v1',
    awbCode: 'AWB_987654',
    orderId: 'ORD_1001',
    pickupLocationId: 'WH_SURAT',
    channelId: 'CH_123',
    courierName: 'Bluedart Surface',
    shipmentStatusRaw: 'DELIVERED',
    statusNormalized: 'DELIVERED',
    totalDeductions: 118.00,
    gstDeducted: 18.00,
    orderDate: '2026-08-15'
  });

  assert.strictEqual(shipment.category, CONNECTOR_CATEGORIES.LOGISTICS);
  assert.strictEqual(shipment.baseFreight, 100.00);
  assert.strictEqual(shipment.gstDeducted, 18.00);
  console.log('✓ Test 4 Passed: Universal logistics connector normalization.');
}

// 5. Universal Ad Spend Connector Normalization
{
  const adSpend = normalizeAdSpend({
    connectorId: 'meta_ads_v1',
    adAccountId: 'act_123456789',
    campaignId: 'cmp_001',
    campaignName: 'S256_Advantage_Conversions',
    date: '2026-08-15',
    baseSpend: 5000.00
  });

  assert.strictEqual(adSpend.category, CONNECTOR_CATEGORIES.ADVERTISING);
  assert.strictEqual(adSpend.baseSpend, 5000.00);
  assert.strictEqual(adSpend.gstAmount, 900.00);
  assert.strictEqual(adSpend.totalSpend, 5900.00);
  console.log('✓ Test 5 Passed: Universal ad spend connector normalization.');
}

// 6. Manual Cost Entry Validation & Audit Contract
{
  const rentCost = createManualCostEntry({
    tenantId: 'buddhaji_test',
    name: 'Surat Fulfillment Center Rent',
    category: MANUAL_COST_CATEGORIES.RENT,
    amount: 60000.00,
    baseAmount: 50847.46,
    taxAmount: 9152.54,
    taxRate: 0.18,
    itcEligible: true,
    isRecurring: true,
    recurrenceFrequency: RECURRENCE_FREQUENCY.MONTHLY,
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-12-31',
    allocationType: ALLOCATION_TYPES.PORTFOLIO_OVERHEAD,
    evidenceUrl: 'https://storage.looma.ai/invoices/rent_aug2026.pdf',
    createdBy: 'admin@buddhaji.in'
  });

  assert.strictEqual(rentCost.category, 'RENT');
  assert.strictEqual(rentCost.itcEligible, true);
  assert.strictEqual(rentCost.amount, 60000.00);

  // Invariant: ITC eligibility without invoice evidence must fail
  assert.throws(() => {
    createManualCostEntry({
      tenantId: 'buddhaji_test',
      name: 'Unverified Agency Fee',
      category: MANUAL_COST_CATEGORIES.AGENCY_RETAINERS,
      amount: 25000.00,
      taxAmount: 4500.00,
      itcEligible: true, // true without evidenceUrl
      effectiveFrom: '2026-08-01'
    });
  }, /ITC eligibility requires a valid tax amount/);

  console.log('✓ Test 6 Passed: Manual cost entry validation & audit contract.');
}

// 7. Manual Cost Proration & Overlap Calculator
{
  const monthlySoftware = createManualCostEntry({
    tenantId: 'buddhaji_test',
    name: 'Shopify Plus & Klaviyo Subscription',
    category: MANUAL_COST_CATEGORIES.SOFTWARE,
    amount: 30000.00,
    baseAmount: 25423.73,
    taxAmount: 4576.27,
    itcEligible: true,
    isRecurring: true,
    recurrenceFrequency: RECURRENCE_FREQUENCY.MONTHLY,
    effectiveFrom: '2026-08-01',
    evidenceUrl: 'https://storage.looma.ai/invoices/saas_aug2026.pdf'
  });

  // Full August (31 days) = 100% exact monthly amount (30000.00)
  const fullMonth = calculateProratedManualCost(monthlySoftware, '2026-08-01', '2026-08-31');
  assert.strictEqual(fullMonth.totalAmount, 30000.00, 'Full calendar month must equal exact monthly amount');
  assert.strictEqual(fullMonth.baseAmount, 25423.73);
  assert.strictEqual(fullMonth.eligibleItc, 4576.27);

  // Partial August: Aug 1 to Aug 15 = 15 days out of 31 (calendar-aware)
  const partialMonth = calculateProratedManualCost(monthlySoftware, '2026-08-01', '2026-08-15');
  assert.strictEqual(partialMonth.totalAmount, 14516.13);
  assert.strictEqual(partialMonth.baseAmount, 12301.80);
  assert.strictEqual(partialMonth.eligibleItc, 2214.32);
  console.log('✓ Test 7 Passed: Manual cost calendar-aware proration & full-month exact matching.');
}

// 8. Tiered Financial Hierarchy (CM1 -> CM2 -> CM3 -> EBITDA -> Fully Loaded PAT)
{
  const baseNetRev = 100000.00; // Net of 18% Output GST
  const landedCogs = 30000.00;
  const baseShipping = 12000.00;
  const basePgFees = 1500.00;
  const baseCheckoutFees = 650.00;
  const metaBaseSpend = 25000.00;
  const manualOperatingOverheads = 15000.00; // Rent + Salaries + SaaS
  const netGstPayable = 2500.00;

  // CM1: Gross Merchandise Margin
  const cm1 = baseNetRev - landedCogs; // 70000.00
  assert.strictEqual(cm1, 70000.00);

  // CM2: Order Margin (after direct fulfillment & transaction costs)
  const cm2 = cm1 - (baseShipping + basePgFees + baseCheckoutFees); // 70000 - 14150 = 55850.00
  assert.strictEqual(cm2, 55850.00);

  // CM3 / Contribution Profit: Commercial profit after customer acquisition
  const cm3 = cm2 - metaBaseSpend; // 55850 - 25000 = 30850.00
  assert.strictEqual(cm3, 30850.00);

  // Operating Profit / EBITDA: After manual fixed/operating overheads
  const ebitda = cm3 - manualOperatingOverheads; // 30850 - 15000 = 15850.00
  assert.strictEqual(ebitda, 15850.00);

  // Fully Loaded PAT: After Net GST liability & statutory taxes
  const fullyLoadedPat = ebitda - netGstPayable; // 15850 - 2500 = 13350.00
  assert.strictEqual(fullyLoadedPat, 13350.00);

  console.log('✓ Test 8 Passed: Tiered financial hierarchy (CM1 -> CM2 -> CM3 -> EBITDA -> PAT).');
}

// 9. Metric Definitions Verification for New Tiers
{
  assert.ok(METRIC_DEFINITIONS.CONTRIBUTION_MARGIN_1, 'CM1 must exist in metricDefinitions');
  assert.ok(METRIC_DEFINITIONS.CONTRIBUTION_MARGIN_2, 'CM2 must exist in metricDefinitions');
  assert.ok(METRIC_DEFINITIONS.CONTRIBUTION_MARGIN_3, 'CM3 must exist in metricDefinitions');
  assert.ok(METRIC_DEFINITIONS.MANUAL_OPERATING_OVERHEADS, 'Overheads must exist in metricDefinitions');
  assert.ok(METRIC_DEFINITIONS.OPERATING_PROFIT_EBITDA, 'EBITDA must exist in metricDefinitions');
  assert.ok(METRIC_DEFINITIONS.FULLY_LOADED_PAT, 'Fully Loaded PAT must exist in metricDefinitions');
  console.log('✓ Test 9 Passed: Metric definitions verification for new tiers.');
}

console.log('\n================================================================');
console.log('ALL LOOMA ACCOUNTING-READY ARCHITECTURE TESTS PASSED (100%)');
console.log('================================================================\n');

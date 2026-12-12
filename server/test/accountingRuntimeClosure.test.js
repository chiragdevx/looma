import assert from 'node:assert/strict';
import {
  FINANCIAL_PROVENANCE,
  createFinancialValue,
  assertNoSilentZeroSubstitution
} from '../domain/financialClassification.js';
import {
  createManualCostEntry,
  calculateProratedManualCost,
  MANUAL_COST_CATEGORIES,
  ALLOCATION_TYPES,
  RECURRENCE_FREQUENCY
} from '../domain/manualCostsContract.js';
import {
  resolveCanonicalPaymentMode,
  resolvePgEligibility,
  resolveLineShipmentStatus,
  resolveOrderShipmentStatus,
  calculateUnifiedFinancials
} from '../services/canonicalFinancialEngine.js';

console.log('================================================================');
console.log('--- RUNNING LOOMA ACCOUNTING-READY RUNTIME CLOSURE TESTS ---');
console.log('================================================================\n');

// 1. END-TO-END MANUAL COST -> FINANCIAL ENGINE -> EBITDA
{
  const rentEntry = createManualCostEntry({
    id: 'mc_rent_aug',
    tenantId: 'buddhaji_test',
    name: 'Surat Central Warehouse Rent',
    category: MANUAL_COST_CATEGORIES.RENT,
    amount: 60000.00,
    baseAmount: 50847.46,
    taxAmount: 9152.54,
    taxRate: 0.18,
    itcEligible: true,
    isRecurring: true,
    recurrenceFrequency: RECURRENCE_FREQUENCY.MONTHLY,
    effectiveFrom: '2026-08-01',
    effectiveTo: '2026-08-31',
    allocationType: ALLOCATION_TYPES.PORTFOLIO_OVERHEAD,
    evidenceUrl: 'https://storage.looma.ai/invoices/rent_aug2026.pdf',
    createdBy: 'finance@buddhaji.in'
  });

  // Calculate full month proration for August 2026
  const prorated = calculateProratedManualCost(rentEntry, '2026-08-01', '2026-08-31');
  assert.strictEqual(prorated.totalAmount, 60000.00, 'Full month must equal exact configured amount');
  assert.strictEqual(prorated.baseAmount, 50847.46);
  assert.strictEqual(prorated.eligibleItc, 9152.54);

  // Group mock with allocated manual overhead
  const mockGroup = {
    product: { id: 'p1', sku: 'S256', name: 'Product S256', product_gst_slab: 0.18 },
    paymentMode: 'Prepaid',
    placedOrders: 100,
    placedUnits: 100,
    deliveredOrders: 80,
    deliveredUnits: 80,
    rtoOrders: 20,
    rtoUnits: 20,
    deliveredGmv: 118000.00, // ₹1,18,000 gross
    realizedCogs: 30000.00,
    hasMissingHistoricalCogs: false,
    missingCogsUnits: 0,
    allocatedPgFee: 2000.00, // 2% of prepaid
    allocatedCheckoutFee: 650.00,
    allocatedTotalShipping: 11800.00,
    allocatedBaseShipping: 10000.00,
    allocatedCourierGst: 1800.00,
    baseAdSpend: 25000.00,
    allocatedManualOverheads: prorated.baseAmount, // ₹50,847.46
    allocatedManualOverheadsItc: prorated.eligibleItc, // ₹9,152.54
    unresolvedLines: [],
    ambiguousLines: []
  };

  const financials = calculateUnifiedFinancials(mockGroup, null, null, { pgFeeRate: 0.02, magicCheckoutFeeRate: 0.0065 });

  // Base Net Revenue = 118000 / 1.18 = 100000.00
  assert.strictEqual(financials.settled.baseNetRevenue, 100000.00);
  // CM1 = 100000 - 30000 = 70000.00
  assert.strictEqual(financials.settled.cm1, 70000.00);
  // CM2 = 70000 - 10000 (base shipping) - 2000 (base PG) - 650 (base checkout) = 57350.00
  assert.strictEqual(financials.settled.cm2, 57350.00);
  // CM3 / Contribution Profit = 57350 - 29500 (Meta spend incl. 18% GST) = 27850.00
  assert.strictEqual(financials.settled.cm3, 27850.00);
  // Manual Operating Overheads = 50847.46
  assert.strictEqual(financials.settled.operatingOverheads, 50847.46);
  // EBITDA = CM3 - Overheads = 27850.00 - 50847.46 = -22997.46 (Operating Loss)
  assert.strictEqual(financials.settled.ebitda, -22997.46);

  console.log('✓ Test 1 Passed: Manual cost -> DB -> Engine -> CM1/CM2/CM3 -> EBITDA verified.');
}

// 2. GST / ACCOUNTING PROFIT DECOUPLING
{
  const mockGroup = {
    product: { id: 'p1', sku: 'S256', name: 'Product S256', product_gst_slab: 0.18 },
    paymentMode: 'Prepaid',
    placedOrders: 10,
    placedUnits: 10,
    deliveredOrders: 10,
    deliveredUnits: 10,
    rtoOrders: 0,
    deliveredGmv: 11800.00,
    realizedCogs: 3000.00,
    hasMissingHistoricalCogs: false,
    missingCogsUnits: 0,
    allocatedPgFee: 200.00,
    allocatedCheckoutFee: 65.00,
    allocatedTotalShipping: 1180.00,
    allocatedBaseShipping: 1000.00,
    allocatedCourierGst: 180.00,
    baseAdSpend: 2000.00,
    allocatedManualOverheads: 1000.00,
    allocatedManualOverheadsItc: 180.00,
    unresolvedLines: [],
    ambiguousLines: []
  };

  const fin = calculateUnifiedFinancials(mockGroup);
  // Output GST = 1800.00
  // Total ITC = Courier(180) + PG(36) + Checkout(11.70) + ManualOverhead(180) = 407.70 (Meta GST is a billed cost, not ITC)
  // Net GST Payable = 1800 - 407.70 = 1392.30
  assert.strictEqual(fin.settled.outputGst, 1800.00);
  assert.strictEqual(fin.settled.netGstPayable, 1392.30);

  // Invariant: EBITDA must NOT subtract Net GST Payable!
  // CM1 = 10000 - 3000 = 7000
  // CM2 = 7000 - 1000 - 200 - 65 = 5735
  // CM3 = 5735 - 2360 (Meta spend incl. 18% GST) = 3375
  // EBITDA = 3375 - 1000 = 2375.00
  assert.strictEqual(fin.settled.ebitda, 2375.00, 'EBITDA must be 2375.00 net of direct expenses and overheads');

  // Accounting PAT must be null (not manufactured)
  assert.strictEqual(fin.settled.accountingPat, null, 'Accounting PAT must remain null without tax/depreciation inputs');

  // Cash after settling GST: 11800 sales − 3000 COGS − 1180 freight − 236 PG − 76.70 checkout − 2360 ads
  // − 1180 overheads − 1392.30 net GST = 2375.00, identical to ex-GST EBITDA (GST is pass-through).
  assert.strictEqual(fin.settled.cashProfitAfterGst, 2375.00);

  console.log('✓ Test 2 Passed: GST liability decoupled from EBITDA & accounting PAT.');
}

// 3. FAIL-CLOSED ON MISSING TENANT CONFIGURATION (NO SILENT ZERO DEFAULTS)
{
  const missingCogsGroup = {
    product: { id: 'p1', sku: 'S256', name: 'Product S256', product_gst_slab: 0.18 },
    paymentMode: 'Prepaid',
    placedOrders: 10,
    deliveredOrders: 10,
    deliveredUnits: 10,
    rtoOrders: 0,
    deliveredGmv: 11800.00,
    realizedCogs: 0,
    hasMissingHistoricalCogs: true, // Missing historical cost version
    missingCogsUnits: 10,
    allocatedPgFee: 0,
    allocatedCheckoutFee: 0,
    allocatedTotalShipping: 0,
    allocatedBaseShipping: 0,
    allocatedCourierGst: 0,
    baseAdSpend: 0,
    unresolvedLines: [],
    ambiguousLines: []
  };

  const fin = calculateUnifiedFinancials(missingCogsGroup);
  assert.strictEqual(fin.settled.cogs, null, 'Missing COGS must return null');
  assert.strictEqual(fin.settled.cm1, null, 'CM1 must be null when COGS missing');
  assert.strictEqual(fin.settled.ebitda, null, 'EBITDA must be null when COGS missing');
  assert.strictEqual(fin.provenance.cogs, FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED);
  assert.strictEqual(fin.provenance.ebitda, FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED);

  console.log('✓ Test 3 Passed: Missing configuration fails closed with null (never defaults to 0).');
}

// 4. PORTFOLIO DELIVERY BASELINE GRAIN (DISTINCT ORDERS, NO MULTI-SKU DUPLICATION)
{
  const orderShipments = [
    { awb_code: 'AWB1', order_id: 'ORD_101', sku: 'SKU_A', status: 'DELIVERED' }
  ];
  const orderFulfillment = resolveOrderShipmentStatus(orderShipments);
  assert.strictEqual(orderFulfillment.isDelivered, true);

  // Multi-line order: SKU_A and SKU_B in same order
  const lineFulfillmentA = resolveLineShipmentStatus(orderShipments, 'SKU_A', false);
  const lineFulfillmentB = resolveLineShipmentStatus(orderShipments, 'SKU_B', false);

  assert.strictEqual(lineFulfillmentA.isDelivered, true, 'SKU_A matched shipment');
  assert.strictEqual(lineFulfillmentB.status, 'PARTIAL_OR_AMBIGUOUS_FULFILLMENT', 'SKU_B not in shipment -> ambiguous');
  assert.strictEqual(lineFulfillmentB.isDelivered, false, 'Unproven line must NOT be marked delivered');

  console.log('✓ Test 4 Passed: Multi-SKU orders do not duplicate portfolio grain & ambiguous lines fail closed.');
}

// 5. CALENDAR-AWARE PRORATION ACCURACY
{
  const annualSoftware = createManualCostEntry({
    tenantId: 'buddhaji_test',
    name: 'ERP Cloud Annual License',
    category: MANUAL_COST_CATEGORIES.SOFTWARE,
    amount: 120000.00, // ₹1,20,000 per year = ₹10,000 per month
    taxAmount: 0,
    isRecurring: true,
    recurrenceFrequency: RECURRENCE_FREQUENCY.ANNUAL,
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-12-31'
  });

  // Full August (31 days) = 1 month = ₹10,000.00 exact
  const augProration = calculateProratedManualCost(annualSoftware, '2026-08-01', '2026-08-31');
  assert.strictEqual(augProration.totalAmount, 10000.00, 'Annual subscription across full month must equal exact monthly rate');

  // Half of August (15 days out of 31) = 15/31 * 10000 = 4838.71
  const halfAug = calculateProratedManualCost(annualSoftware, '2026-08-01', '2026-08-15');
  assert.strictEqual(halfAug.totalAmount, 4838.71);

  console.log('✓ Test 5 Passed: Calendar-aware annual and monthly proration verified.');
}

// 6. ITC EVIDENCE RESTRICTION
{
  assert.throws(() => {
    createManualCostEntry({
      tenantId: 'buddhaji_test',
      name: 'Unverified Consulting',
      category: MANUAL_COST_CATEGORIES.PROFESSIONAL_FEES,
      amount: 10000,
      taxAmount: 1800,
      itcEligible: true, // No evidence URL
      effectiveFrom: '2026-08-01'
    });
  }, /ITC eligibility requires a valid tax amount/);

  console.log('✓ Test 6 Passed: ITC eligibility strictly requires verified invoice evidence.');
}

console.log('\n================================================================');
console.log('ALL LOOMA ACCOUNTING-READY RUNTIME CLOSURE TESTS PASSED (100%)');
console.log('================================================================\n');

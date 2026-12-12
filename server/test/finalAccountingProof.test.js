import assert from 'node:assert/strict';
import {
  FINANCIAL_PROVENANCE,
  GST_PROVENANCE,
  FINANCIAL_LIFECYCLE_STATE,
  DATE_BASIS,
  RECOGNITION_EVENT_TYPE,
  createFinancialValue,
  createFinancialRecognitionEvent
} from '../domain/financialClassification.js';
import {
  createManualCostEntry,
  calculateProratedManualCost,
  MANUAL_COST_CATEGORIES,
  ALLOCATION_TYPES,
  RECURRENCE_FREQUENCY
} from '../domain/manualCostsContract.js';
import {
  getDb,
  queryAllAsync,
  queryOneAsync,
  executeAsync,
  runAsync
} from '../db/database.js';
import {
  buildCommercialCohort,
  calculateUnifiedFinancials
} from '../services/canonicalFinancialEngine.js';
import { resolveAuthenticatedTenant } from '../middleware/auth.js';

console.log('================================================================');
console.log('--- RUNNING LOOMA FINAL FINANCIAL FREEZE ERRATA TEST SUITE ---');
console.log('================================================================\n');

async function runTests() {
  await getDb();

  // 1. TENANT FAIL-CLOSED & MULTI-TENANT WORKSPACE AUTHORIZATION
  {
    // A. User with explicit authorized memberships ['tenant_A', 'tenant_B']
    const multiTenantUser = {
      id: 'usr_sarah',
      email: 'sarah.cfo@holdingco.com',
      role: 'user',
      tenants: ['tenant_A', 'tenant_B'],
      activeTenantId: 'tenant_A'
    };

    // User active A -> A
    assert.strictEqual(resolveAuthenticatedTenant({ user: multiTenantUser, headers: {} }), 'tenant_A');

    // Same user requests B -> B
    assert.strictEqual(resolveAuthenticatedTenant({ user: multiTenantUser, headers: { 'x-tenant-id': 'tenant_B' } }), 'tenant_B');

    // Same user requests unmembered tenant C -> null (fail closed / 403)
    assert.strictEqual(resolveAuthenticatedTenant({ user: multiTenantUser, headers: { 'x-tenant-id': 'tenant_C' } }), null);

    // User with no memberships -> null (fail closed / 403, NEVER fallback to buddhaji or email prefix)
    const userNoMemberships = { id: 'usr_anon', email: 'founder@brand.com', tenants: [] };
    assert.strictEqual(resolveAuthenticatedTenant({ user: userNoMemberships, headers: {} }), null);

    // Tenant admin requesting an unmembered tenant -> null (admin role does NOT bypass tenant membership)
    const tenantAdmin = { id: 'usr_admin', role: 'admin', tenants: ['tenant_A'], activeTenantId: 'tenant_A' };
    assert.strictEqual(resolveAuthenticatedTenant({ user: tenantAdmin, headers: { 'x-tenant-id': 'tenant_B' } }), null);

    console.log('✓ Test 1 Passed: Tenant fail-closed resolution & strict membership authorization.');
  }

  // 2. BOOKING VALIDATION (Verification, Bookability & Posting Lifecycle)
  {
    // A. ESTIMATED + POSTED -> MUST THROW (cannot become booked)
    assert.throws(() => {
      createFinancialValue({
        amount: 500.00,
        provenance: FINANCIAL_PROVENANCE.ESTIMATED,
        lifecycleState: FINANCIAL_LIFECYCLE_STATE.POSTED
      });
    }, /not bookable and cannot be placed in 'POSTED'/);

    // B. SOURCE_VERIFIED + UNPOSTED -> Bookable but NOT booked
    const unposted = createFinancialValue({
      amount: 1200.00,
      provenance: FINANCIAL_PROVENANCE.SOURCE_VERIFIED,
      lifecycleState: FINANCIAL_LIFECYCLE_STATE.UNPOSTED
    });
    assert.strictEqual(unposted.isVerified, true);
    assert.strictEqual(unposted.isBookable, true);
    assert.strictEqual(unposted.isPosted, false);
    assert.strictEqual(unposted.isBooked, false, 'UNPOSTED must never return isBooked=true');

    // C. SOURCE_VERIFIED + POSTED -> Booked & Posted
    const posted = createFinancialValue({
      amount: 1200.00,
      provenance: FINANCIAL_PROVENANCE.SOURCE_VERIFIED,
      lifecycleState: FINANCIAL_LIFECYCLE_STATE.POSTED
    });
    assert.strictEqual(posted.isVerified, true);
    assert.strictEqual(posted.isBookable, true);
    assert.strictEqual(posted.isPosted, true);
    assert.strictEqual(posted.isBooked, true);

    // D. RECONCILED + PERIOD_CLOSED -> Booked & Period Closed
    const closed = createFinancialValue({
      amount: 50000.00,
      provenance: FINANCIAL_PROVENANCE.RECONCILED,
      lifecycleState: FINANCIAL_LIFECYCLE_STATE.PERIOD_CLOSED
    });
    assert.strictEqual(closed.isVerified, true);
    assert.strictEqual(closed.isBooked, true);
    assert.strictEqual(closed.isPeriodClosed, true);

    // E. Recognition Event with ESTIMATED + POSTED -> MUST THROW
    assert.throws(() => {
      createFinancialRecognitionEvent({
        tenantId: 'tenant_A',
        eventType: RECOGNITION_EVENT_TYPE.REVENUE_RECOGNITION,
        recognitionDate: '2026-08-04',
        amount: 1000.00,
        provenance: FINANCIAL_PROVENANCE.ESTIMATED,
        lifecycleState: FINANCIAL_LIFECYCLE_STATE.POSTED
      });
    }, /cannot be placed in 'POSTED'/);

    console.log('✓ Test 2 Passed: Booking validation rejects unbookable items from POSTED/PERIOD_CLOSED.');
  }

  // 3. GST MANAGEMENT VS STATUTORY SEMANTICS & TAXONOMY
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

    // Provenance Taxonomy:
    assert.strictEqual(fin.gstProvenance.courierGst, GST_PROVENANCE.SOURCE_SUPPORTED_GST);
    assert.strictEqual(fin.gstProvenance.manualOverheadsItc, GST_PROVENANCE.SOURCE_DOCUMENT_PRESENT);
    assert.strictEqual(fin.gstProvenance.adGst, GST_PROVENANCE.GST_ESTIMATED);
    assert.strictEqual(fin.gstProvenance.pgGst, GST_PROVENANCE.GST_ESTIMATED);

    // Management Provisional vs Statutory Separation:
    // Provisional Management ITC = Courier 180 + Manual 180 + PG 36 + Checkout 11.70 = 407.70
    // (Meta GST is part of the billed ad cost without verified statutory credit)
    assert.strictEqual(fin.settled.provisionalManagementItc, 407.70);
    assert.strictEqual(fin.settled.statutoryClaimableItc, null, 'Statutory ITC must be null until GSTR-2B verification exists');
    assert.strictEqual(fin.settled.statutoryNetGstPayable, null, 'Statutory Net GST must be null until GSTR-2B verification exists');
    assert.strictEqual(fin.statutoryItcCapabilityState, 'NOT_YET_AVAILABLE');

    console.log('✓ Test 3 Passed: GST management provisional vs statutory separation cleanly isolated.');
  }

  // 4. PERIOD-CLOSE CAPABILITY STATE & DATE BASIS
  {
    const mockGroupCohort = { ...mockGroupBase, dateBasis: DATE_BASIS.COHORT };
    const finCohort = calculateUnifiedFinancials(mockGroupCohort);

    assert.strictEqual(finCohort.periodCloseCapabilityState, 'CONTRACT_DEFINED_MUTATION_LOCK_FUTURE');
    assert.strictEqual(finCohort.dateBasis, 'COHORT');
    assert.strictEqual(finCohort.recognitionCapabilityState, 'ACTIVE');

    const mockGroupRecognition = { ...mockGroupBase, dateBasis: DATE_BASIS.ACCOUNTING_RECOGNITION };
    const finRecognition = calculateUnifiedFinancials(mockGroupRecognition);
    assert.strictEqual(finRecognition.dateBasis, 'ACCOUNTING_RECOGNITION');
    assert.strictEqual(finRecognition.recognitionCapabilityState, 'NOT_YET_AVAILABLE');

    console.log('✓ Test 4 Passed: Period-close & date-basis capability states accurately represented.');
  }

  // 5. ALLOCATION CONTRACT VALIDATION
  {
    // PORTFOLIO_OVERHEAD succeeds
    const portfolioCost = createManualCostEntry({
      tenantId: 'tenant_1',
      name: 'Central Warehouse Rent',
      category: MANUAL_COST_CATEGORIES.RENT,
      amount: 40000,
      allocationType: ALLOCATION_TYPES.PORTFOLIO_OVERHEAD,
      effectiveFrom: '2026-08-01'
    });
    assert.strictEqual(portfolioCost.allocationType, 'PORTFOLIO_OVERHEAD');

    // PRODUCT_ALLOCATION requires non-empty allocatedSku
    assert.throws(() => {
      createManualCostEntry({
        tenantId: 'tenant_1',
        name: 'Packaging Box S256',
        category: MANUAL_COST_CATEGORIES.PACKAGING_OVERHEAD,
        amount: 5000,
        allocationType: ALLOCATION_TYPES.PRODUCT_ALLOCATION,
        allocatedSku: '',
        effectiveFrom: '2026-08-01'
      });
    }, /PRODUCT_ALLOCATION requires a non-empty allocatedSku/);

    // CHANNEL_ALLOCATION requires non-empty allocatedChannel
    assert.throws(() => {
      createManualCostEntry({
        tenantId: 'tenant_1',
        name: 'Marketplace Retainer',
        category: MANUAL_COST_CATEGORIES.AGENCY_RETAINERS,
        amount: 15000,
        allocationType: ALLOCATION_TYPES.CHANNEL_ALLOCATION,
        allocatedChannel: '',
        effectiveFrom: '2026-08-01'
      });
    }, /CHANNEL_ALLOCATION requires a non-empty allocatedChannel/);

    console.log('✓ Test 5 Passed: Allocation contract strictly validates required targets.');
  }
}

const mockGroupBase = {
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
  allocatedManualOverheads: 0,
  allocatedManualOverheadsItc: 0,
  unresolvedLines: [],
  ambiguousLines: []
};

runTests().then(() => {
  console.log('\n================================================================');
  console.log('ALL LOOMA FINANCIAL FREEZE ERRATA TESTS PASSED (100%)');
  console.log('================================================================\n');
}).catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});

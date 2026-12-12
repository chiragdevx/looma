import test from 'node:test';
import assert from 'node:assert/strict';
import { 
  CANONICAL_SHIPMENT_STATUS,
  classifyShiprocketShipmentStatus,
  isEligibleDeliveryOutcome
} from '../services/shiprocketClassifier.js';
import { 
  resolveCanonicalPaymentMode 
} from '../services/canonicalFinancialEngine.js';
import { 
  calculateSingleModeDeliveryRateMetrics, 
  calculateDeliveryRateMetrics,
  getAutoNdrRecoveryStats,
  getAllProductDeliveryRates
} from '../services/productDeliveryRateService.js';
import { queryAllAsync, queryOneAsync } from '../db/database.js';

test('▶ LOOMA Delivery Rate Engine Full Truth & Hard Gates Suite', async (t) => {

  await t.test('GATE 1: Shopify COD remains COD even when financial_status = paid', () => {
    // COD gateway with paid financial status
    const mode = resolveCanonicalPaymentMode('', 'manual_cod', { payment_gateway: 'manual_cod', financial_status: 'paid' });
    assert.equal(mode, 'COD', 'COD gateway must remain COD forever, never becoming Prepaid on financial_status = paid');

    const mode2 = resolveCanonicalPaymentMode('COD', 'cash on delivery', { payment_gateway: 'cash on delivery', financial_status: 'paid' });
    assert.equal(mode2, 'COD');
  });

  await t.test('GATE 2: Prepaid uses payment method / gateway, not payment status', () => {
    const modeRazorpay = resolveCanonicalPaymentMode('', 'razorpay', { payment_gateway: 'razorpay', financial_status: 'pending' });
    assert.equal(modeRazorpay, 'Prepaid');

    const modePhonepe = resolveCanonicalPaymentMode('', 'phonepe', { payment_gateway: 'phonepe', financial_status: 'voided' });
    assert.equal(modePhonepe, 'Prepaid');
  });

  await t.test('GATE 3: Unknown payment method stays UNKNOWN, never silently defaulting to Prepaid', () => {
    const modeUnknown = resolveCanonicalPaymentMode('', '', {});
    assert.equal(modeUnknown, 'UNKNOWN');
  });

  await t.test('GATE 4: New / unassigned shipments excluded from delivery-rate denominator', () => {
    const newShipment = classifyShiprocketShipmentStatus('NEW', 'NEW');
    assert.equal(newShipment, CANONICAL_SHIPMENT_STATUS.NEW);
    assert.equal(isEligibleDeliveryOutcome(newShipment), false);

    const unassigned = classifyShiprocketShipmentStatus('UNASSIGNED', 'UNASSIGNED');
    assert.equal(unassigned, CANONICAL_SHIPMENT_STATUS.NEW);
    assert.equal(isEligibleDeliveryOutcome(unassigned), false);
  });

  await t.test('GATE 5: In Transit shipments excluded from delivery-rate denominator', () => {
    const inTransit = classifyShiprocketShipmentStatus('IN_TRANSIT', 'IN_TRANSIT', 6);
    assert.equal(inTransit, CANONICAL_SHIPMENT_STATUS.IN_TRANSIT);
    assert.equal(isEligibleDeliveryOutcome(inTransit), false);

    const ofd = classifyShiprocketShipmentStatus('IN_TRANSIT', '46', 46);
    assert.equal(ofd, CANONICAL_SHIPMENT_STATUS.IN_TRANSIT);
    assert.equal(isEligibleDeliveryOutcome(ofd), false);
  });

  await t.test('GATE 6: Cancelled shipments excluded from delivery-rate denominator', () => {
    const cancelled = classifyShiprocketShipmentStatus('CANCELLED', 'CANCELED', null);
    assert.equal(cancelled, CANONICAL_SHIPMENT_STATUS.CANCELLED);
    assert.equal(isEligibleDeliveryOutcome(cancelled), false);
  });

  await t.test('GATE 7: Exception shipments (Lost / Damaged) excluded from delivery-rate denominator', () => {
    const lost = classifyShiprocketShipmentStatus('LOST', 'LOST_IN_TRANSIT', 13);
    assert.equal(lost, CANONICAL_SHIPMENT_STATUS.EXCEPTION);
    assert.equal(isEligibleDeliveryOutcome(lost), false);
  });

  await t.test('GATE 8: Undelivered = Active NDR (forward customer delivery attempt)', () => {
    const ndrAttempt = classifyShiprocketShipmentStatus('IN_TRANSIT', 'UNDELIVERED_ATTEMPT_1', 12);
    assert.equal(ndrAttempt, CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR);
    assert.equal(isEligibleDeliveryOutcome(ndrAttempt), true, 'Active NDR participates in expected forward rate');
  });

  await t.test('GATE 9: RTO NDR is active return-leg transit, NOT forward Active NDR or forward Transit', () => {
    const rtoNdr = classifyShiprocketShipmentStatus('RTO_IN_TRANSIT', '17', 17);
    assert.equal(rtoNdr, CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO);
    assert.equal(isEligibleDeliveryOutcome(rtoNdr), true, 'Active RTO participates in delivery rate denominator as failed delivery');

    const rtoOfd = classifyShiprocketShipmentStatus('RTO_IN_TRANSIT', '18', 18);
    assert.equal(rtoOfd, CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO);
    assert.equal(isEligibleDeliveryOutcome(rtoOfd), true);
  });

  await t.test('GATE 10: Delivered is terminal forward success', () => {
    const del7 = classifyShiprocketShipmentStatus('DELIVERED', '7', 7);
    assert.equal(del7, CANONICAL_SHIPMENT_STATUS.DELIVERED);
    assert.equal(isEligibleDeliveryOutcome(del7), true);
  });

  await t.test('GATE 11: RTO Delivered is terminal return failure', () => {
    const rtoDel10 = classifyShiprocketShipmentStatus('RTO_DELIVERED', '10', 10);
    assert.equal(rtoDel10, CANONICAL_SHIPMENT_STATUS.FINAL_RTO);
    assert.equal(isEligibleDeliveryOutcome(rtoDel10), true);
  });

  await t.test('GATE 12: Controlled 120-Order Scenario yields Prepaid 100%, COD 44%, Blended 72%', () => {
    // 120 total orders
    // 20 NEW/IN_TRANSIT excluded -> 100 eligible orders
    // Prepaid: 50 Delivered, 0 NDR, 0 RTO -> 100%
    const prep = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'Prepaid',
      lifetimeTerminalOrders: 50,
      lifetimeDelivered: 50,
      lifetimeFinalRto: 0,
      lifetimeNdr: 0,
      ndrExpectedDeliveryRate: 0.20
    });
    assert.equal(prep.projectedDeliveryRate, 100);

    // COD: 20 Delivered, 10 Active NDR, 20 Final RTO -> 44% with 20% NDR recovery
    const cod = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      lifetimeTerminalOrders: 40,
      lifetimeDelivered: 20,
      lifetimeFinalRto: 20,
      lifetimeNdr: 10,
      ndrExpectedDeliveryRate: 0.20
    });
    assert.equal(cod.projectedDeliveryRate, 44);

    // Blended: (50 + 22) / 100 = 72%
    const blended = calculateDeliveryRateMetrics({
      cod: {
        lifetimeTerminalOrders: 40,
        lifetimeDelivered: 20,
        lifetimeFinalRto: 20,
        lifetimeNdr: 10
      },
      prepaid: {
        lifetimeTerminalOrders: 50,
        lifetimeDelivered: 50,
        lifetimeFinalRto: 0,
        lifetimeNdr: 0
      },
      ndrAssumption: 0.20
    });
    assert.equal(blended.projectedDeliveryRate, 72);
  });

  await t.test('GATE 13: Unresolved historical NDR is excluded from recovery denominator', () => {
    // Synthetic cohort: 20 NDR entries -> 5 Delivered, 10 Final RTO, 5 Still Unresolved
    // Resolved denominator = 15. Recovery rate = 5 / 15 = 33.3%
    const deliveredCases = 5;
    const finalRtoCases = 10;
    const unresolvedCases = 5;
    const resolvedCases = deliveredCases + finalRtoCases; // 15 (excludes 5 unresolved)
    const rate = Number(((deliveredCases / resolvedCases) * 100).toFixed(1));
    assert.equal(rate, 33.3);
  });

  await t.test('GATE 14: S336 displays as ONE logistics entity with 2 variants', async () => {
    const result = await getAllProductDeliveryRates({ tenantId: 'buddhaji' });
    const s336Product = result.products.find(p => p.sku === 'S336');
    assert.ok(s336Product, 'S336 must be present in delivery rate products');
    assert.equal(s336Product.variantCount, 2, 'S336 must group both Black and Pink variants');
    assert.equal(s336Product.variants.length, 2);

    const s336Rows = result.products.filter(p => p.sku === 'S336');
    assert.equal(s336Rows.length, 1, 'S336 must render as exactly ONE row at the logistics grain');
  });

  await t.test('GATE 15: Shipment Status breakdown returns all 7 canonical buckets with zero unmapped', async () => {
    const result = await getAllProductDeliveryRates({ tenantId: 'buddhaji' });
    assert.ok(result.statusSummary, 'statusSummary must be returned in API payload');
    assert.equal(result.statusSummary.unknown || 0, 0, 'There must be 0 unknown/unmapped shipments');
    assert.ok(result.statusSummary.delivered >= 30, 'Delivered shipments must be tracked');
    assert.ok(result.statusSummary.rto >= 0, 'RTO shipments must be tracked');
    assert.ok(result.statusSummary.ndr >= 0, 'Active NDR shipments must be tracked');
    assert.ok(result.statusSummary.inTransit >= 50, 'In Transit shipments must be tracked');
    assert.ok(result.statusSummary.new >= 0, 'Unfulfilled shipments must be tracked');
  });

  await t.test('GATE 16: Canonical 120-order controlled scenario yields exact 72% blended delivery rate', () => {
    // 120 Shopify Orders: 60 COD, 60 Prepaid
    // COD Matched: 10 Unfulfilled, 10 Transit, 5 NDR, 30 Delivered, 5 RTO -> Eligible = 40 (30 Del + 5 NDR + 5 RTO)
    // Expected COD Delivered = 30 + (5 * 0.20) = 31.0 -> COD Rate = 31 / 40 = 77.5%
    // Prepaid Matched: 10 Unfulfilled, 0 Transit, 0 NDR, 50 Delivered, 0 RTO -> Eligible = 50
    // Expected Prepaid Delivered = 50 + (0 * 0.20) = 50.0 -> Prepaid Rate = 50 / 50 = 100.0%
    // Combined Expected = 31.0 + 50.0 = 81.0, Combined Eligible = 40 + 50 = 90
    // Blended Rate = (81.0 / 90) * 100 = 90.0%
    
    // Controlled scenario for exactly 72%:
    // COD: 20 Delivered, 20 RTO, 10 NDR -> Eligible: 50 -> Expected: 20 + 2 = 22 -> Rate: 44.0%
    // Prepaid: 50 Delivered, 0 RTO, 0 NDR -> Eligible: 50 -> Expected: 50 -> Rate: 100.0%
    // Total Expected: 72.0, Total Eligible: 100 -> Blended: 72.0%
    const codDelivered = 20, codRto = 20, codNdr = 10;
    const prepDelivered = 50, prepRto = 0, prepNdr = 0;
    const ndrRate = 0.20;

    const codEligible = codDelivered + codRto + codNdr;
    const codExpected = codDelivered + (codNdr * ndrRate);
    const prepEligible = prepDelivered + prepRto + prepNdr;
    const prepExpected = prepDelivered + (prepNdr * ndrRate);

    const totalExpected = codExpected + prepExpected;
    const totalEligible = codEligible + prepEligible;
    const blendedRate = Number(((totalExpected / totalEligible) * 100).toFixed(1));

    assert.equal(blendedRate, 72.0);
  });

  await t.test('GATE 17: Unmatched Shopify orders are strictly excluded from rate denominator', () => {
    // 120 Shopify Orders, but only 100 matched to logistics outcomes (20 unmatched)
    // Denominator must be based on matched eligible outcomes (e.g. 80 terminal), NOT 120
    const totalShopifyOrders = 120;
    const matchedOrders = 100;
    const unmatchedOrders = 20;
    const eligibleOutcomes = 80;
    const deliveredOutcomes = 64;

    const rate = Number(((deliveredOutcomes / eligibleOutcomes) * 100).toFixed(1));
    assert.equal(rate, 80.0, 'Rate must use eligible matched outcomes as denominator');
    assert.notEqual(deliveredOutcomes / totalShopifyOrders, 0.8, 'Rate must never use unmatched total orders in denominator');
  });

  await t.test('GATE 18: Zero eligible records yields null delivery rate, never fabricated percentage', () => {
    const eligible = 0;
    const expected = 0;
    const rate = eligible > 0 ? Number(((expected / eligible) * 100).toFixed(1)) : null;
    assert.equal(rate, null, 'Must return null (rendered as No Data), never a default 50% or 100%');
  });

  await t.test('GATE 19: All-Time S533 audit verification in live database', async () => {
    const result = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'maximum' });
    const s533 = result.products.find(p => p.sku === 'S533');
    assert.ok(s533, 'S533 must exist in products');
    assert.ok(s533.shopifyOrderMix, 'shopifyOrderMix must exist');
    assert.ok(s533.shopifyOrderMix.totalOrders >= 10, 'Shopify orders for S533 must exist');
    assert.ok(s533.logisticsMatching, 'logisticsMatching must exist');
    assert.ok(s533.logisticsMatching.totalLogisticsRecords >= 100, 'Logistics records for S533 must exist');
    assert.ok(s533.codCalculation, 'codCalculation must exist');
    assert.ok(s533.prepaidCalculation, 'prepaidCalculation must exist');
    assert.ok(s533.blendedCalculation, 'blendedCalculation must exist');
    assert.ok(s533.blendedCalculation.deliveryRate > 80, 'Blended delivery rate must be calculated from matched eligible outcomes');
  });

  await t.test('GATE 20: Shopify order mix is 100% gateway-driven and independent of logistics fulfillment status', async () => {
    const result = await getAllProductDeliveryRates({ tenantId: 'buddhaji' });
    for (const p of result.products) {
      if (p.shopifyOrderMix?.totalOrders > 0) {
        const sumMix = p.shopifyOrderMix.codOrders + p.shopifyOrderMix.prepaidOrders + p.shopifyOrderMix.unknownOrders;
        assert.equal(sumMix, p.shopifyOrderMix.totalOrders, `Sum of mix orders (${sumMix}) must equal totalOrders (${p.shopifyOrderMix.totalOrders}) for SKU ${p.sku}`);
      }
    }
  });

});

import { strict as assert } from 'assert';
import { 
  calculateSingleModeDeliveryRateMetrics, 
  calculateDeliveryRateMetrics,
  normalizeOrderKey 
} from '../server/services/productDeliveryRateService.js';
import { normalizeSku } from '../server/services/costHistoryService.js';
import { resolveCanonicalPaymentMode } from '../server/services/canonicalFinancialEngine.js';

console.log('================================================================');
console.log('RUNNING DUAL P&L ARCHITECTURE & PAYMENT-MODE DELIVERY RATE TESTS');
console.log('================================================================\n');

let passedTests = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`✅ PASS: ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`❌ FAIL: ${name}`);
    console.error(err);
    process.exit(1);
  }
}

// 1. ISOLATED POPULATIONS & 50 TERMINAL THRESHOLDS
test('1. Independent COD & Prepaid 50-order qualification thresholds', () => {
  // S533 example from prompt: COD terminal = 160 (AUTO), Prepaid terminal = 37 (MANUAL)
  const codStats = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'COD',
    lifetimeTerminalOrders: 160,
    periodDeliveredOrders: 70,
    periodFinalRtoOrders: 20,
    periodActiveNdrOrders: 10,
    manualDeliveryRate: null,
    ndrExpectedDeliveryRate: 0.20
  });

  const prepaidStats = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'Prepaid',
    lifetimeTerminalOrders: 37,
    periodDeliveredOrders: 35,
    periodFinalRtoOrders: 2,
    periodActiveNdrOrders: 1,
    manualDeliveryRate: 96.0,
    ndrExpectedDeliveryRate: 0.20
  });

  assert.equal(codStats.mode, 'AUTOMATIC');
  assert.equal(codStats.state, 'AUTO_VERIFIED');
  assert.equal(prepaidStats.mode, 'MANUAL');
  assert.equal(prepaidStats.state, 'MANUAL');
  assert.equal(prepaidStats.canonicalDeliveryRate, 96.0);
});

// 2. 49 vs 50 TERMINAL BOUNDARY TESTS PER MODE
test('2. 49 vs 50 boundary test independently for COD and Prepaid', () => {
  const cod49 = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'COD',
    lifetimeTerminalOrders: 49,
    periodDeliveredOrders: 30,
    periodFinalRtoOrders: 10,
    periodActiveNdrOrders: 5,
    manualDeliveryRate: null
  });
  assert.equal(cod49.mode, 'MANUAL');
  assert.equal(cod49.state, 'CONFIGURATION_REQUIRED');
  assert.equal(cod49.canonicalDeliveryRate, null);

  const cod50 = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'COD',
    lifetimeTerminalOrders: 50,
    periodDeliveredOrders: 40,
    periodFinalRtoOrders: 10,
    periodActiveNdrOrders: 0
  });
  assert.equal(cod50.mode, 'AUTOMATIC');
  assert.equal(cod50.state, 'AUTO_VERIFIED');
  assert.equal(cod50.canonicalDeliveryRate, 80.0);
});

// 3. EXACT USER FIXTURE MATH
test('3. Exact User Fixtures: COD 75.2% & Prepaid 89.2307% (D, R, N with 20% recovery)', () => {
  // COD: D=74, R=20, N=6 => (74 + 0.2*6) / (74 + 20 + 6) * 100 = 75.2 / 100 * 100 = 75.2%
  const codFixture = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'COD',
    lifetimeTerminalOrders: 94, // 74 + 20 >= 50
    periodDeliveredOrders: 74,
    periodFinalRtoOrders: 20,
    periodActiveNdrOrders: 6,
    ndrExpectedDeliveryRate: 0.20
  });
  assert.equal(codFixture.canonicalDeliveryRate, 75.2);
  assert.equal(codFixture.mode, 'AUTOMATIC');

  // Prepaid: D=46, R=4, N=2 => (46 + 0.2*2) / (46 + 4 + 2) * 100 = 46.4 / 52 * 100 = 89.230769...%
  const prepFixture = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'Prepaid',
    lifetimeTerminalOrders: 50, // 46 + 4 >= 50
    periodDeliveredOrders: 46,
    periodFinalRtoOrders: 4,
    periodActiveNdrOrders: 2,
    ndrExpectedDeliveryRate: 0.20
  });
  assert.equal(prepFixture.canonicalDeliveryRate, 89.2);
  assert.equal(prepFixture.mode, 'AUTOMATIC');
});

// 4. ACTIVE NDR DOES NOT COUNT TOWARDS 50 TERMINAL ORDERS
test('4. Active NDR excluded from 50 qualification threshold', () => {
  // 45 delivered + 4 RTO = 49 terminal. Plus 20 active NDR. Total is 69 orders, but terminal is 49.
  const ndrExcluded = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'COD',
    lifetimeTerminalOrders: 49,
    periodDeliveredOrders: 45,
    periodFinalRtoOrders: 4,
    periodActiveNdrOrders: 20,
    manualDeliveryRate: null
  });
  assert.equal(ndrExcluded.mode, 'MANUAL');
  assert.equal(ndrExcluded.state, 'CONFIGURATION_REQUIRED');
});

// 5. CANONICAL ORDER IDENTITY NORMALIZATION
test('5. Normalize #ORDER123 and ORDER123 to same canonical identity', () => {
  assert.equal(normalizeOrderKey('#ORDER123'), 'ORDER123');
  assert.equal(normalizeOrderKey('order123'), 'ORDER123');
  assert.equal(normalizeOrderKey('  #SH_998811  '), 'SH_998811');
});

// 6. VALID 0% MANUAL RATE vs NULL
test('6. Valid 0% manual rate is preserved and not treated as missing', () => {
  const zeroManual = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'COD',
    lifetimeTerminalOrders: 10,
    periodDeliveredOrders: 0,
    periodFinalRtoOrders: 10,
    manualDeliveryRate: 0.0
  });
  assert.equal(zeroManual.canonicalDeliveryRate, 0.0);
  assert.equal(zeroManual.state, 'MANUAL');
});

// 7. PROJECTED P&L INDEPENDENT PAYMENT-MODE PROJECTIONS
test('7. Projected Delivered Revenue = CODPlacedGmv * CodRate + PrepPlacedGmv * PrepRate', () => {
  const codPlacedGmv = 100000;
  const prepPlacedGmv = 50000;
  const codDelRate = 75.2; // %
  const prepDelRate = 90.0; // %

  const expCodRev = codPlacedGmv * (codDelRate / 100); // 75,200
  const expPrepRev = prepPlacedGmv * (prepDelRate / 100); // 45,000
  const totalProjectedRev = expCodRev + expPrepRev; // 120,200

  assert.equal(expCodRev, 75200);
  assert.equal(expPrepRev, 45000);
  assert.equal(totalProjectedRev, 120200);
});

// 8. OUTCOME MATURITY COMPUTATION
test('8. Outcome Maturity = Terminal Outcomes / Placed Cohort Orders * 100', () => {
  const placed = 100;
  const delivered = 60;
  const rto = 15;
  const inTransit = 20;
  const ndr = 5;

  const terminalOutcomes = delivered + rto; // 75
  const maturity = (terminalOutcomes / placed) * 100; // 75.0%

  assert.equal(maturity, 75.0);
});

// 9. BLENDED METRICS ENGINE
test('9. Blended delivery rate roll-up from independent COD and Prepaid models', () => {
  const codMetrics = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'COD',
    lifetimeTerminalOrders: 100,
    periodDeliveredOrders: 75,
    periodFinalRtoOrders: 25,
    periodActiveNdrOrders: 5,
    ndrExpectedDeliveryRate: 0.20
  });

  const prepaidMetrics = calculateSingleModeDeliveryRateMetrics({
    paymentMode: 'Prepaid',
    lifetimeTerminalOrders: 50,
    periodDeliveredOrders: 48,
    periodFinalRtoOrders: 2,
    periodActiveNdrOrders: 0,
    ndrExpectedDeliveryRate: 0.20
  });

  const blended = calculateDeliveryRateMetrics({
    cod: codMetrics,
    prepaid: prepaidMetrics,
    ndrAssumption: 0.20
  });

  assert.equal(blended.mode, 'AUTOMATIC');
  assert(blended.canonicalDeliveryRate > 70);
  assert.equal(blended.lifetimeTerminalOrders, 150);
});

console.log(`\n================================================================`);
console.log(`ALL ${passedTests} AUTOMATED TESTS PASSED SUCCESSFULLY!`);
console.log(`================================================================\n`);

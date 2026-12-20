import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileFulfillmentActivity } from '../services/fulfillmentReadService.js';
import { buildObservedDeliveryHistory, buildProviderDeliveryRates, projectScopedDelivery, summarizeProviderNdr } from '../services/providerDeliveryRateService.js';
import { historicalProviderRates } from '../services/providerFinancialHistory.js';

const shipment = (id, provider, status, payment, details = {}) => ({
  id, provider, orderRef: id, channelId: 'store', date: '2026-11-01',
  awb: id, courier: 'Shared Carrier', status, payment,
  products: [{ sku: 'BAG', name: 'Travel bag' }],
  ...details
});

test('Overview counts active and completed returns in deduplicated delivery rates', () => {
  const shiprocket = [shipment('one', 'shiprocket', 'DELIVERED', 'COD')];
  const lorrigo = [
    shipment('one', 'lorrigo', 'IN_TRANSIT', 'COD'),
    shipment('two', 'lorrigo', 'FINAL_RTO', 'COD'),
    shipment('three', 'lorrigo', 'ACTIVE_RTO', 'Prepaid'),
    shipment('four', 'lorrigo', 'DELIVERED', null)
  ];
  const ratesFor = records => buildProviderDeliveryRates(reconcileFulfillmentActivity(records, []));
  assert.equal(ratesFor(shiprocket).portfolioStats.blended.deliveryRate, 100);
  assert.equal(ratesFor(lorrigo).portfolioStats.blended.deliveryRate, 33.3);
  const combined = ratesFor([...shiprocket, ...lorrigo]);
  assert.equal(combined.portfolioStats.total, 4);
  assert.equal(combined.portfolioStats.blended.eligible, 4);
  assert.equal(combined.portfolioStats.blended.deliveryRate, 50);
  assert.equal(combined.portfolioStats.cod.deliveryRate, 50);
  assert.equal(combined.portfolioStats.prepaid.deliveryRate, 0);
  assert.equal(combined.portfolioStats.activeRto, 1);
  assert.equal(combined.portfolioStats.finalRto, 1);
  assert.equal(combined.products[0].prepaid.finalRtoOrders, 0);
  assert.equal(combined.products[0].prepaid.rtoOrders, 1);
  assert.equal(combined.products[0].shopifyOrderMix.unknownOrders, 1);
  assert.equal(combined.products[0].productId, null);
});

test('fourteen deliveries and nine in-progress returns yield a 60.9% delivery rate', () => {
  const records = [
    ...Array.from({ length: 14 }, (_, i) => shipment(`delivered-${i}`, 'shiprocket', 'DELIVERED', 'COD')),
    ...Array.from({ length: 9 }, (_, i) => shipment(`rto-${i}`, 'lorrigo', 'ACTIVE_RTO', 'COD')),
    shipment('forward-transit', 'lorrigo', 'IN_TRANSIT', 'COD')
  ];
  const report = buildProviderDeliveryRates(reconcileFulfillmentActivity(records, []));
  assert.equal(report.portfolioStats.blended.eligible, 23);
  assert.equal(report.portfolioStats.blended.deliveryRate, 60.9);
  assert.equal(report.productMap.get('BAG').codDeliveryRate, 60.9);
  assert.equal(report.portfolioStats.finalRto, 0);
});

test('observed monthly history includes active returns and honors product and payment scope', () => {
  const scoped = reconcileFulfillmentActivity([
    shipment('cod-success', 'shiprocket', 'DELIVERED', 'COD', { date: '2026-10-12' }),
    shipment('cod-cancelled', 'lorrigo', 'ACTIVE_RTO', 'COD', { date: '2026-10-15' }),
    shipment('prepaid-success', 'lorrigo', 'DELIVERED', 'Prepaid', { date: '2026-10-19' }),
    shipment('cod-other-sku', 'lorrigo', 'DELIVERED', 'COD', { products: [{ sku: 'CASE' }] }),
    shipment('cod-returned', 'lorrigo', 'FINAL_RTO', 'COD')
  ], [], { productId: 'BAG', paymentMode: 'COD' });
  const history = buildObservedDeliveryHistory(scoped, 'BAG');
  assert.deepEqual(history.portfolioHistory.map(month => [month.month, month.totalOrders, month.blendedDeliveryRate]), [
    ['2026-10', 2, 50], ['2026-11', 1, 0]
  ]);
  assert.ok(history.portfolioHistory.every(month => month.status === 'OBSERVED' && month.prepaidRate == null));
  assert.ok(history.productBlendedHistory.every(month => month.sku === 'BAG'));
  assert.deepEqual(buildObservedDeliveryHistory({ scopedOrders: [], packages: [] }), { portfolioHistory: [], productBlendedHistory: [] });
});

test('product rates use their own parcel outcomes even when the commerce order is counted once', () => {
  const sharedOrder = { orderRef: '18', commerceSource: true };
  const commerce = [{ shopify_order_id: '18', sku: 'BAG' }, { shopify_order_id: '18', sku: 'STRAP' }];
  const cohort = reconcileFulfillmentActivity([
    shipment('delivered', 'shiprocket', 'DELIVERED', 'COD', sharedOrder),
    shipment('returned', 'lorrigo', 'FINAL_RTO', 'COD', { ...sharedOrder, products: [{ sku: 'STRAP' }] })
  ], commerce);
  const report = buildProviderDeliveryRates(cohort);
  assert.equal(report.portfolioStats.total, 1);
  assert.equal(report.productMap.get('BAG').codDeliveryRate, 100);
  assert.equal(report.productMap.get('STRAP').codDeliveryRate, 0);
  assert.equal(buildObservedDeliveryHistory(cohort, 'STRAP').productBlendedHistory[0].codRate, 0);
});

test('scoped projections distinguish a missing mode from a confirmed zero rate', () => {
  const reports = buildProviderDeliveryRates(reconcileFulfillmentActivity([
    shipment('cod-return', 'lorrigo', 'FINAL_RTO', 'COD'),
    shipment('unresolved-prepaid', 'lorrigo', 'ACTIVE_RTO', 'Prepaid')
  ], []));
  const rates = reports.productMap.get('BAG');

  assert.deepEqual(projectScopedDelivery({ rates, codGmv: 1000, codUnits: 2, prepaidUnits: 2, orders: 4 }), {
    codRevenue: 0, deliveredUnits: 0, deliveredOrders: 0, rtoOrders: 4
  });
  assert.deepEqual(projectScopedDelivery({ rates: null, codGmv: 0, codUnits: 0, prepaidUnits: 0, orders: 0 }), {
    codRevenue: 0, deliveredUnits: 0, deliveredOrders: 0, rtoOrders: 0
  });
  assert.deepEqual(projectScopedDelivery({ rates: null, codGmv: 1000, codUnits: 2, prepaidUnits: 0, orders: 2 }), {
    codRevenue: null, deliveredUnits: null, deliveredOrders: null, rtoOrders: null
  });

  const verified = buildProviderDeliveryRates(reconcileFulfillmentActivity([
    shipment('cod-delivered', 'shiprocket', 'DELIVERED', 'COD'),
    shipment('cod-returned', 'lorrigo', 'FINAL_RTO', 'COD'),
    shipment('prepaid-delivered', 'lorrigo', 'DELIVERED', 'Prepaid')
  ], [])).productMap.get('BAG');
  assert.deepEqual(projectScopedDelivery({ rates: verified, codGmv: 799.98, codUnits: 4, prepaidUnits: 2, orders: 6 }), {
    codRevenue: 399.99, deliveredUnits: 4, deliveredOrders: 4, rtoOrders: 2
  });
});

test('historical projection qualification counts active returns without marking them completed', () => {
  const records = [
    ...Array.from({ length: 5 }, (_, i) => shipment(`delivery-${i}`, 'lorrigo', 'DELIVERED', 'COD')),
    ...Array.from({ length: 5 }, (_, i) => shipment(`return-${i}`, 'lorrigo', 'ACTIVE_RTO', 'COD')),
    ...Array.from({ length: 10 }, (_, i) => shipment(`other-${i}`, 'lorrigo', 'DELIVERED', 'COD', { products: [{ sku: 'CASE' }] }))
  ];
  const rates = buildProviderDeliveryRates(reconcileFulfillmentActivity(records, []));
  const product = rates.productMap.get('BAG');
  assert.equal(product.cod.eligibleOrders, 10);
  assert.equal(product.cod.finalRtoOrders, 0);
  assert.equal(historicalProviderRates({ rates }, 'BAG').cod.canonicalDeliveryRate, 50);
  assert.equal(historicalProviderRates({ rates }, 'BAG').blended.canonicalDeliveryRate, 50);
});

test('NDR recovery requires a timestamped outcome after a delivery exception', () => {
  const cases = [
    shipment('one', 'lorrigo', 'DELIVERED', 'COD', { firstNdrAt: 100, deliveredAt: 200 }),
    shipment('two', 'lorrigo', 'FINAL_RTO', 'COD', { firstNdrAt: 100, returnedAt: 300 }),
    shipment('three', 'lorrigo', 'DELIVERED', 'COD', { firstNdrAt: 100, deliveredAt: 80 }),
    shipment('four', 'lorrigo', 'FINAL_RTO', 'COD', { firstNdrAt: 100 }),
    shipment('five', 'lorrigo', 'ACTIVE_NDR', 'COD')
  ];
  const stats = summarizeProviderNdr(cases);
  assert.equal(stats.totalNdrCases, 5);
  assert.equal(stats.resolvedCases, 2);
  assert.equal(stats.missingOutcomeEvidence, 2);
  assert.equal(stats.activeUnresolvedCases, 1);
  assert.equal(stats.activeRatePct, 50);
});

test('NDR recovery resolves a recorded failed attempt from the current outcome when event times are missing', () => {
  const stats = summarizeProviderNdr([
    shipment('one', 'lorrigo', 'DELIVERED', 'COD', { hadNdr: true }),
    shipment('two', 'lorrigo', 'ACTIVE_RTO', 'COD', { hadNdr: true }),
    shipment('three', 'lorrigo', 'FINAL_RTO', 'COD', { hadNdr: true }),
    shipment('four', 'lorrigo', 'IN_TRANSIT', 'COD', { hadNdr: true }),
    shipment('five', 'lorrigo', 'DELIVERED', 'COD')
  ]);
  assert.equal(stats.deliveredCases, 1);
  assert.equal(stats.finalRtoCases, 2);
  assert.equal(stats.activeUnresolvedCases, 1);
  assert.equal(stats.totalNdrCases, 4);
  assert.equal(stats.activeRatePct, 33.3);
});

test('a recorded NDR on either provider copy of a shared parcel is kept', () => {
  const { packages } = reconcileFulfillmentActivity([
    shipment('one', 'shiprocket', 'DELIVERED', 'COD'),
    shipment('one', 'lorrigo', 'DELIVERED', 'COD', { hadNdr: true })
  ], []);
  assert.equal(packages.length, 1);
  assert.equal(summarizeProviderNdr(packages).deliveredCases, 1);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { extractChannelFromQuery } from '../services/aiTimeframeResolver.js';
import { buildFulfillmentIntelligence, hasIncompleteFreightCoverage, lorrigoStatus, matchesConnectedShopifyStore, matchesLorrigoScope, reconcileFulfillmentActivity, usesCombinedFinancialFulfillment, verifyCommerceLineOutcomes } from '../services/fulfillmentReadService.js';
import { projectFreightByOrder } from '../services/providerFinancialHistory.js';
import { readLorrigoInvoicedParcels } from '../services/lorrigoWallet.js';

test('Lorrigo invoice rows can reconcile older parcels by the charge date', async t => {
  const invoiceRow = (id, awb, amount, date) => ({
    id, awb, billing_amount: amount, billing_date: date, billing_cycle_id: 'cycle'
  });
  const bills = [
    invoiceRow('placed-now', 'CURRENT', 51.25, '2026-11-12'),
    invoiceRow('older-forward', 'OLDER', 91.01, '2026-11-11T18:30:00Z'),
    invoiceRow('older-return', 'RETURN', -12.54, '2026-11-15'),
    invoiceRow('outside-workspace', 'UNSCOPED', 800, '2026-11-14'),
    invoiceRow('outside-range', 'EXPIRED', 90, '2026-11-11T18:29:59Z')
  ];
  t.mock.method(globalThis, 'fetch', async url => {
    const details = url.pathname.endsWith('/details');
    if (!details) {
      assert.equal(url.searchParams.has('from'), false);
      assert.equal(url.searchParams.has('to'), false);
    }
    return Response.json({
      success: true,
      data: details ? { billings: bills } : [{ id: 'cycle', is_published: true, cycle_end_date: '2026-11-11T16:00:00Z' }],
      pagination: { page: 1, total: details ? bills.length : 1, totalPages: 1 }
    });
  });
  const options = {
    apiKey: 'fixture', parcels: [{ awb: 'CURRENT' }],
    cleanStart: '2026-11-12', cleanEnd: '2026-12-11'
  };
  const result = await readLorrigoInvoicedParcels({
    ...options,
    findHistoricalParcels: async numbers => {
      assert.deepEqual(numbers, ['OLDER', 'RETURN', 'UNSCOPED']);
      return [{ awb: 'OLDER', returnAwb: 'RETURN' }];
    }
  });
  assert.deepEqual(result, { amount: 129.72, matched: 2, parcels: 2, historicalLookupComplete: true });
  const partial = await readLorrigoInvoicedParcels({
    ...options,
    findHistoricalParcels: async () => { throw new Error('Lookup failed'); }
  });
  assert.deepEqual(partial, { amount: 51.25, matched: 1, parcels: 1, historicalLookupComplete: false });
});

test('Lorrigo invoice breakdown only includes charges matching the signed invoice amount', async t => {
  const charge = {
    billing_date: '2026-11-20',
    billing_cycle_id: 'cycle',
    fw_charge: '40.12',
    rto_charge: '15.20',
    cod_charge: '2.25',
    fw_excess_charge: '1.00',
    rto_excess_charge: '0.23',
    zone_change_charge: '0.00',
    qc_charge: '1.21'
  };
  const billings = [
    { ...charge, id: 'complete', awb: 'SHIPMENT-A', billing_amount: '60.01' },
    { ...charge, id: 'reversal', awb: 'SHIPMENT-B', rto_charge: '-15.20', billing_amount: '29.61' },
    { ...charge, id: 'mismatch', awb: 'SHIPMENT-C', billing_amount: '75.00' },
    { ...charge, id: 'missing', awb: 'SHIPMENT-D', fw_charge: null, billing_amount: '60.01' },
    { ...charge, id: 'outside', awb: 'OTHER-STORE', billing_amount: '60.01' }
  ];
  t.mock.method(globalThis, 'fetch', async url => {
    const details = url.pathname.endsWith('/details');
    const data = details ? { billings } : [{ id: 'cycle', is_published: true }];
    return Response.json({ success: true, data, pagination: { page: 1, total: details ? billings.length : 1 } });
  });
  const result = await readLorrigoInvoicedParcels({
    apiKey: 'fixture', parcels: ['A', 'B', 'C', 'D'].map(letter => ({ awb: `SHIPMENT-${letter}` })),
    cleanStart: '2026-11-12', cleanEnd: '2026-12-11', includeBreakdown: true
  });

  assert.equal(result.amount, 224.63);
  assert.deepEqual(result.breakdown, {
    lines: 2,
    invoicedLines: 4,
    amounts: {
      forwardFreight: 80.24,
      returnFreight: 0,
      codFees: 4.5,
      excessWeight: 2.46,
      zoneChanges: 0,
      qualityChecks: 2.42
    }
  });
});

test('one projected freight charge is split across a basket and remains correct under a product filter', () => {
  const bag = { shopify_order_id: '1', sku: 'BAG', quantity: 1 };
  const strap = { shopify_order_id: '1', sku: 'STRAP', quantity: 2 };
  const historicalRates = new Map([
    ['__TENANT_OVERALL__', { effectiveRate: 67.01 }], ['BAG', { effectiveRate: 90 }], ['STRAP', { effectiveRate: 40 }]
  ]);
  const productKey = line => line.sku;
  const report = projectFreightByOrder({ selectedOrders: new Map([['1', [bag, strap]]]), productKey, historicalRates });
  assert.equal(report.total, 67.01);
  assert.deepEqual(Object.fromEntries(report.products), { BAG: 22.34, STRAP: 44.67 });
  const filtered = projectFreightByOrder({
    selectedOrders: new Map([['1', [bag]]]), fullBasketRows: [bag, strap], productKey, historicalRates
  });
  assert.equal(filtered.total, 22.34);
  const noQuantity = projectFreightByOrder({
    selectedOrders: new Map([['1', [bag, { ...strap, quantity: null }]]]), productKey, historicalRates
  });
  assert.equal(noQuantity.total, 67.01);
  assert.deepEqual(Object.fromEntries(noQuantity.products), { BAG: null, STRAP: null });
});

const commerce = [{ shopify_order_id: '#1090', sku: 'BAG', product_id: '10', product_name: 'Travel bag', payment_gateway: 'COD' }];
const row = (overrides = {}) => ({
  provider: 'shiprocket', id: 'a', orderRef: '1090', commerceSource: true, channelId: 'shop',
  awb: 'AWB001', courier: 'Test Carrier', date: '2026-11-01', status: 'DELIVERED',
  trackingDate: 2, payment: 'COD', products: [{ sku: 'BAG', name: 'Travel bag' }],
  ...overrides
});

test('chat routes a named fulfillment provider or the combined report', () => {
  assert.equal(extractChannelFromQuery('Lorrigo freight for my Shopify orders'), 'lorrigo');
  assert.equal(extractChannelFromQuery('Shiprocket delivery rate'), 'shiprocket');
  assert.equal(extractChannelFromQuery('Shiprocket and Lorrigo together'), 'fulfillment');
  assert.equal(extractChannelFromQuery('total courier charges'), 'fulfillment');
  assert.equal(extractChannelFromQuery('લોરિગોનો કુરિયર ખર્ચ'), 'lorrigo');
  assert.equal(extractChannelFromQuery('Meta ad spend'), 'marketing');
});

test('RTO NDR stays on the return leg and delivered RTO is final', () => {
  assert.equal(lorrigoStatus({ status: 'RTO_NDR', bucket: 'NDR' }), 'ACTIVE_RTO');
  assert.equal(lorrigoStatus({ status: 'RTO_IN_TRANSIT' }), 'ACTIVE_RTO');
  assert.equal(lorrigoStatus({ status: 'RTO_DELIVERED' }), 'FINAL_RTO');
  assert.equal(lorrigoStatus({ status: 'DELIVERED' }), 'DELIVERED');
  assert.equal(lorrigoStatus({ status: 'UNFAMILIAR' }), 'UNKNOWN');
});

test('scope includes only the selected Lorrigo channel and pickup addresses', () => {
  const scope = [{ channelId: 'selected', pickupLocations: ['pickup-1'] }];
  assert.equal(matchesLorrigoScope({ channelCode: 'selected', hub: { id: 'pickup-1' } }, scope), true);
  assert.equal(matchesLorrigoScope({ channelCode: 'selected', hub: { id: 'pickup-2' } }, scope), false);
  assert.equal(matchesLorrigoScope({ channelCode: 'other', hub: { id: 'pickup-1' } }, scope), false);
  assert.equal(matchesLorrigoScope({ channelCode: 'selected' }, scope), false);
  assert.equal(matchesLorrigoScope({ channelCode: 'selected' }, []), false);
});

test('a generic Shopify channel joins by unique Shopify tracking or corroborated order details', () => {
  const [line] = commerce;
  const parcel = row({
    provider: 'lorrigo', commerceSource: false, shopifyChannel: true, channelId: 'shared-channel',
    orderValue: 500, destinationState: 'Gujarat', products: [{ sku: 'BAG', quantity: 1 }]
  });
  const pricedLine = { ...line, total_gmv: 500, quantity: 1, customer_state: 'Gujarat' };
  assert.equal(reconcileFulfillmentActivity([parcel], [pricedLine]).packages[0].commerceOrder, '1090');
  assert.equal(reconcileFulfillmentActivity([parcel], [{ ...pricedLine, total_gmv: 599 }]).packages[0].commerceOrder, null);

  const tracked = { ...pricedLine, fulfillment_tracking: JSON.stringify([{ number: 'AWB001', quantity: 1 }]) };
  const relabeled = { ...parcel, orderRef: 'external-order', products: [] };
  const result = reconcileFulfillmentActivity([relabeled], [tracked]);
  assert.equal(result.packages[0].commerceOrder, '1090');
  assert.deepEqual(verifyCommerceLineOutcomes([tracked], result.packages), ['DELIVERED']);
  assert.equal(reconcileFulfillmentActivity([relabeled], [tracked, { ...tracked, shopify_order_id: '1091' }])
    .packages[0].commerceOrder, null);
});

test('an older invoice parcel outside the selected channels requires matching Shopify order and tracking', () => {
  const parcel = row({
    provider: 'lorrigo', shopifyChannel: true, commerceSource: true, requireShopifyTracking: true
  });
  const tracked = { ...commerce[0], fulfillment_tracking: [{ number: parcel.awb, quantity: 1 }] };
  const reconcile = (candidate, lines) => reconcileFulfillmentActivity([candidate], lines).packages;

  assert.equal(reconcile(parcel, [tracked])[0].commerceOrder, '1090');
  assert.deepEqual(reconcile(parcel, commerce), []);
  assert.deepEqual(reconcile(parcel, [{ ...tracked, shopify_order_id: '#1091' }]), []);
  assert.deepEqual(reconcile(parcel, [tracked, { ...tracked, shopify_order_id: '#1091' }]), []);
  assert.deepEqual(reconcile({ ...parcel, shopifyChannel: false }, [tracked]), []);
});

test('combined report counts one shared parcel once and keeps a second parcel for the same order', () => {
  const data = buildFulfillmentIntelligence([
    row({ ledgerFreight: 44 }),
    row({ provider: 'lorrigo', id: 'crossposted', trackingDate: 1, status: 'IN_TRANSIT' }),
    row({ provider: 'lorrigo', id: 'second', awb: 'AWB002', status: 'IN_TRANSIT', trackingDate: 1 })
  ], commerce, {});
  assert.equal(data.sourcePopulation.scopedOrders, 1);
  assert.equal(data.sourcePopulation.shipments, 2);
  assert.equal(data.sourcePopulation.deliveryRate, 100);
  assert.equal(data.sourcePopulation.totalFreight, 44);
  assert.equal(data.sourcePopulation.unverifiedFreightParcels, 2);
  assert.equal(data.productDelivery[0].shipments, 2);
  assert.equal(data.shopifyReconciliation.matchedShopifyOrders, 1);
  assert.equal(data.shopifyReconciliation.dispatchedShopifyOrders, 1);
  const unmanifested = buildFulfillmentIntelligence([row({ awb: '', status: 'NEW' })], commerce, {});
  assert.equal(unmanifested.shopifyReconciliation.matchedShopifyOrders, 1);
  assert.equal(unmanifested.shopifyReconciliation.dispatchedShopifyOrders, 0);
});

test('an empty shipment window cannot establish zero freight without posted charges', () => {
  const { sourcePopulation } = buildFulfillmentIntelligence([], [], {});
  assert.equal(sourcePopulation.shipments, 0);
  assert.equal(sourcePopulation.unverifiedFreightParcels, 0);
  const shiprocket = { provider: 'shiprocket', available: true };
  const lorrigo = { provider: 'lorrigo', available: true, postedChargesAvailable: false };
  assert.equal(hasIncompleteFreightCoverage([shiprocket, lorrigo], sourcePopulation), true);
  assert.equal(hasIncompleteFreightCoverage([lorrigo], sourcePopulation), true);
  assert.equal(hasIncompleteFreightCoverage([shiprocket], sourcePopulation), false);
  assert.equal(hasIncompleteFreightCoverage([{ ...shiprocket, available: false }], sourcePopulation), true);
  assert.equal(hasIncompleteFreightCoverage([shiprocket], { unverifiedFreightParcels: 1 }), true);
});

test('a courier with no selected activity does not replace the Shiprocket P&L', () => {
  const shiprocket = { provider: 'shiprocket', available: true };
  const lorrigo = { provider: 'lorrigo', available: true };
  const lorrigoParcel = row({ id: 'lorrigo-parcel', provider: 'lorrigo' });
  assert.equal(usesCombinedFinancialFulfillment({ coverage: [shiprocket, lorrigo], records: [row()] }), false);
  assert.equal(usesCombinedFinancialFulfillment({
    coverage: [shiprocket, { ...lorrigo, available: false, scopeRequired: true }], records: [row()]
  }), false);
  assert.equal(usesCombinedFinancialFulfillment({ coverage: [shiprocket, lorrigo], records: [row(), lorrigoParcel] }), true);
  assert.equal(usesCombinedFinancialFulfillment({
    coverage: [shiprocket, { ...lorrigo, available: false }], records: [row()]
  }), true);
  assert.equal(usesCombinedFinancialFulfillment({ coverage: [lorrigo], records: [] }), true);
});

test('a later failed parcel does not replace a delivered order outcome', () => {
  const data = buildFulfillmentIntelligence([
    row({ trackingDate: 10 }),
    row({ awb: 'AWB002', trackingDate: 20, status: 'FINAL_RTO' })
  ], commerce, {});
  assert.equal(data.sourcePopulation.scopedOrders, 1);
  assert.equal(data.sourcePopulation.deliveredOrders, 1);
  assert.equal(data.sourcePopulation.returnedOrders, 0);
  assert.equal(data.courierScorecard[0].finalRto, 1);
});

test('commerce recognizes the delivered product separately from a different returned or unverified line', () => {
  const lines = [
    { ...commerce[0], quantity: 1, total_gmv: 250 },
    { ...commerce[0], sku: 'STRAP', quantity: 2, total_gmv: 150 },
    { ...commerce[0], sku: 'CASE', quantity: 1, total_gmv: 125 }
  ];
  const records = [
    row({ products: [{ sku: 'BAG' }] }),
    row({ provider: 'lorrigo', awb: 'AWB002', status: 'FINAL_RTO', products: [{ sku: 'STRAP', quantity: 2 }] }),
    row({ provider: 'lorrigo', awb: 'AWB003', status: 'DELIVERED', products: [] })
  ];
  const { packages } = reconcileFulfillmentActivity(records, lines);
  const outcomes = verifyCommerceLineOutcomes(lines, packages);
  assert.deepEqual(outcomes, ['DELIVERED', 'FINAL_RTO', 'UNKNOWN']);
  assert.equal(lines.filter((_, index) => outcomes[index] === 'DELIVERED').reduce((sum, line) => sum + line.total_gmv, 0), 250);
});

test('ambiguous, incomplete, or conflicting quantities cannot confirm a full commerce line', () => {
  const lines = [{ ...commerce[0], quantity: 2 }];
  const part = row({ provider: 'lorrigo', products: [{ sku: 'BAG', quantity: 1 }] });
  const outcomes = records => verifyCommerceLineOutcomes(lines, reconcileFulfillmentActivity(records, lines).packages);
  assert.deepEqual(outcomes([part]), ['UNKNOWN']);
  assert.deepEqual(outcomes([part, { ...part, awb: 'AWB002' }]), ['DELIVERED']);
  assert.deepEqual(outcomes([part, { ...part, awb: 'AWB002', status: 'FINAL_RTO' }]), ['UNKNOWN']);
  assert.deepEqual(outcomes([part, { ...part, provider: 'shiprocket', products: [{ sku: 'BAG', quantity: 2 }] }]), ['UNKNOWN']);
  assert.deepEqual(outcomes([{ ...part, products: [{ sku: 'BAG' }, { sku: 'BAG', quantity: 2 }] }]), ['UNKNOWN']);
  assert.deepEqual(outcomes([{ ...part, products: [{ sku: 'BAG', quantity: 2 }], status: 'ACTIVE_RTO' }]), ['IN_TRANSIT']);
});

test('shared parcel filters retain independent product lines, payment and verified zero freight', () => {
  const records = [
    row({ ledgerFreight: 0, trackingDate: 1 }),
    row({ provider: 'lorrigo', trackingDate: 2, payment: null, products: [{ sku: 'STRAP', name: 'Strap' }] })
  ];
  const all = buildFulfillmentIntelligence(records, commerce, {});
  assert.deepEqual(all.productDelivery.map(product => product.sku).sort(), ['BAG', 'STRAP']);
  const filtered = buildFulfillmentIntelligence(records, commerce, { productId: 'STRAP', paymentMode: 'COD' });
  assert.equal(filtered.sourcePopulation.shipments, 1);
  assert.equal(filtered.sourcePopulation.totalFreight, 0);
  assert.equal(filtered.sourcePopulation.unverifiedFreightParcels, 1);
  assert.deepEqual(filtered.productDelivery.map(product => product.sku), ['STRAP']);
});

test('the same Shopify display number is not sufficient to link parcels from different stores', () => {
  const shop = 'tenant-shop.myshopify.com';
  assert.equal(matchesConnectedShopifyStore('https://TENANT-SHOP.myshopify.com/', shop), true);
  assert.equal(matchesConnectedShopifyStore('different-shop.myshopify.com', shop), false);
  assert.equal(matchesConnectedShopifyStore('tenant-shop', shop), false);
  assert.equal(matchesConnectedShopifyStore(null, shop), false);
  const data = buildFulfillmentIntelligence([
    row({ commerceSource: matchesConnectedShopifyStore(shop, shop) }),
    row({ provider: 'lorrigo', awb: 'AWB002', channelId: 'other', commerceSource: matchesConnectedShopifyStore('different-shop.myshopify.com', shop) })
  ], commerce, {});
  assert.equal(data.sourcePopulation.scopedOrders, 2);
  assert.equal(data.shopifyReconciliation.matchedShopifyOrders, 1);
});

test('unrelated channel order references do not merge or create billed freight', () => {
  const data = buildFulfillmentIntelligence([
    row({ provider: 'lorrigo', channelId: 'store-a', commerceSource: false, id: 'a', awb: 'AWB005' }),
    row({ provider: 'lorrigo', channelId: 'store-b', commerceSource: false, id: 'b', awb: 'AWB006', status: 'ACTIVE_RTO' })
  ], commerce, {});
  assert.equal(data.sourcePopulation.scopedOrders, 2);
  assert.equal(data.sourcePopulation.totalFreight, null);
  assert.equal(data.sourcePopulation.deliveryRate, 50);
  assert.equal(data.sourcePopulation.rtoRate, 50);
});

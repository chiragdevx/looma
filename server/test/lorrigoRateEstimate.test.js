import test from 'node:test';
import assert from 'node:assert/strict';
import { rateRequestForOrder, matchRate, estimateLorrigoParcels } from '../services/lorrigoRateEstimate.js';

const order = {
  courier: 'Service 500 g', customer: { pincode: '400001' }, hub: { pincode: '110001' },
  packageDetails: { deadWeight: 0.5, length: 15, breadth: 12, height: 5 },
  paymentType: 'COD', amountToCollect: 450
};
const request = rateRequestForOrder(order);
const rates = [
  { name: 'Service 500 g', nickname: 'S', total_price: 48.25, rto_charges: 11.75 },
  { name: 'Service 2 kg', nickname: 'S', total_price: 88, rto_charges: 0 }
];
test('uses recorded inputs and requires known weight, pincodes and COD amount', () => {
  assert.equal(request.collectableAmount, 450);
  for (const invalid of [{ packageDetails: {} }, { amountToCollect: null }, { hub: {} }, { is_reverse_order: true }]) {
    assert.equal(rateRequestForOrder({ ...order, ...invalid }), null);
  }
});
test('matches the booked service exactly and includes a return quote only for completed returns', () => {
  const parcel = { courier: order.courier, status: 'ACTIVE_RTO' };
  assert.equal(matchRate(rates, parcel), 4825);
  assert.equal(matchRate(rates, { ...parcel, status: 'FINAL_RTO' }), 6000);
  assert.equal(matchRate([rates[0], rates[0]], parcel), null);
  assert.equal(matchRate(rates, { ...parcel, courier: 'S' }), null);
  assert.equal(matchRate([{ ...rates[0], rto_charges: null }], { ...parcel, status: 'FINAL_RTO' }), null);
});
test('partial estimates retain the priced subtotal, coverage and tenant isolation', async () => {
  const parcel = { awb: 'a', courier: order.courier, status: 'DELIVERED', rateRequest: request };
  const parcels = [parcel, { ...parcel, awb: 'b', courier: 'missing' },
    { ...parcel, awb: 'c', status: 'CANCELLED' }, { ...parcel, awb: 'd', rateRequest: null }];
  let calls = 0;
  const fetchRates = async () => { calls++; return Response.json({ rates }); };
  const params = { tenantId: 'test-1', apiKey: 'fixture', parcels, fetchRates };
  assert.deepEqual(await estimateLorrigoParcels(params), { eligible: 3, priced: 1, subtotal: 48.25,
    unpriced: { missingDetails: 1, rateLookupFailed: 0, bookedRateUnavailable: 1 } });
  assert.equal(calls, 1);
  const zero = await estimateLorrigoParcels({ ...params, tenantId: 'test-2',
    fetchRates: async () => Response.json({ rates: [{ ...rates[0], total_price: 0 }] }) });
  assert.equal(zero.subtotal, 0);
  assert.deepEqual(zero.unpriced, { missingDetails: 1, rateLookupFailed: 0, bookedRateUnavailable: 1 });
  const unavailable = await estimateLorrigoParcels({ ...params, tenantId: 'test-3',
    fetchRates: async () => new Response(null, { status: 429 }) });
  assert.equal(unavailable.subtotal, null);
  assert.equal(unavailable.priced, 0);
  assert.deepEqual(unavailable.unpriced, { missingDetails: 1, rateLookupFailed: 2, bookedRateUnavailable: 0 });
});

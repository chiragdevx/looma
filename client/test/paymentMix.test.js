import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPaymentMix } from '../src/utils/paymentMix.js';

const trend = [
  { date: '2026-11-30', codOrders: 3, prepaidOrders: 1, codGmv: 2400, prepGmv: 700.5 },
  { date: '2026-12-02', codOrders: 0, prepaidOrders: 4, codGmv: 0, prepGmv: 3000 }
];

test('daily orders split into COD and prepaid, with quiet days shown as zero', () => {
  const mix = buildPaymentMix(trend, 'orders');
  assert.deepEqual(mix.days.map(day => [day.date, day.cod, day.prepaid, day.total, day.codShare]), [
    ['2026-11-30', 3, 1, 4, 75], ['2026-12-01', 0, 0, 0, null], ['2026-12-02', 0, 4, 4, 0]
  ]);
  assert.deepEqual([mix.total, mix.codShare, mix.prepaidShare], [8, 37.5, 62.5]);
});

test('value uses rupees for the same split', () => {
  const mix = buildPaymentMix(trend, 'value');
  assert.deepEqual([mix.cod, mix.prepaid, mix.total], [2400, 3700.5, 6100.5]);
});

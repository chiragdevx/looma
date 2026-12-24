import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDailyPnl, createDailyBuckets, settleDailyAmounts } from '../domain/dailyPnl.js';

test('daily buckets use inclusive ISO calendar dates and reject ranges over one year', () => {
  assert.deepEqual(createDailyBuckets('2024-02-28', '2024-03-01'), ['2024-02-28', '2024-02-29', '2024-03-01']);
  assert.throws(() => createDailyBuckets('2024-02-30', '2024-03-01'), /valid startDate and endDate/);
  assert.throws(() => createDailyBuckets('2024-99-99', '2025-01-01'), /valid startDate and endDate/);
  assert.throws(() => createDailyBuckets('2024-01-01', '2025-01-02'), /up to 366 days/);
});

test('days keep their own amounts and only absorb rounding', () => {
  assert.deepEqual(settleDailyAmounts(10, [3.333, 3.333, 3.334]), [3.34, 3.33, 3.33]);
  assert.deepEqual(settleDailyAmounts(-50, [100, -150]), [100, -150]);
  // Activity without a day is not spread over the others.
  assert.deepEqual(settleDailyAmounts(500, [100, 150]), [null, null]);
  assert.deepEqual(settleDailyAmounts(null, [1, 2]), [null, null]);
  assert.deepEqual(settleDailyAmounts(3, [1, NaN]), [null, null]);
});

const dates = ['2026-12-01', '2026-12-02'];
const winning = { sales: 1000, revenue: 900, cogs: 200, packaging: 10, freight: 80, fees: 10, adSpend: 100, marketing: 50, overheads: 20 };
const losing = { sales: 300, revenue: 270, cogs: 200, packaging: 10, freight: 80, fees: 5, adSpend: 400, marketing: 15, overheads: 20 };
const driver = ledger => ({ placedOrders: 1, placedGmv: 1, deliveredRevenue: 1, metaSpend: 1, projected: ledger, liveActuals: ledger });
const totals = Object.fromEntries(Object.keys(winning).map(key => [key, winning[key] + losing[key]]));

test('a losing day stays a loss and the days add up to the period profit', () => {
  const period = { ...totals, profitWithoutFixed: 10, profitWithFixed: -30 };
  const { rows } = buildDailyPnl({ dates, drivers: [driver(winning), driver(losing)], projected: period, liveActuals: period });
  assert.deepEqual(rows.map(row => row.projected.ebitda), [430, -460]);
  assert.deepEqual(rows.map(row => row.projected.cumulativeProfit), [430, -30]);
  assert.deepEqual(rows.map(row => row.liveActuals.cm3), [450, -440]);
});

test('missing period evidence withholds daily profit instead of counting it as zero', () => {
  const noFreight = { ...totals, freight: null, profitWithoutFixed: null, profitWithFixed: null };
  const [day] = buildDailyPnl({ dates, drivers: [driver(winning), driver(losing)], projected: noFreight, liveActuals: noFreight }).rows;
  assert.equal(day.projected.ebitda, null);
  assert.deepEqual(day.projected.reasons, ['Freight evidence is incomplete']);

  const withheld = { ...totals, profitWithoutFixed: null, profitWithFixed: null };
  const [hidden] = buildDailyPnl({ dates, drivers: [driver(winning), driver(losing)], projected: withheld, liveActuals: withheld }).rows;
  assert.equal(hidden.projected.available, false);
  assert.ok(hidden.projected.reasons.includes('Period profit is unavailable'));
});

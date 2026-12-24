import assert from 'node:assert/strict';
import test from 'node:test';
import { allocatePeriodAmount, buildDailyPnl, createDailyBuckets } from '../domain/dailyPnl.js';

test('daily buckets use inclusive ISO calendar dates and reject ranges over one year', () => {
  assert.deepEqual(createDailyBuckets('2024-02-28', '2024-03-01'), ['2024-02-28', '2024-02-29', '2024-03-01']);
  assert.throws(() => createDailyBuckets('2024-01-01', '2025-01-02'), /366 days/);
  assert.throws(() => createDailyBuckets('2024-02-30', '2024-03-01'), /valid startDate and endDate/);
  assert.throws(() => createDailyBuckets('2024-99-99', '2025-01-01'), /valid startDate and endDate/);
});

test('period amounts allocate in whole paise and reconcile for positive and negative values', () => {
  const dates = ['2026-12-01', '2026-12-02', '2026-12-03'];
  const weights = new Map([['2026-12-01', 1], ['2026-12-02', 2], ['2026-12-03', 3]]);
  const split = allocatePeriodAmount(10.01, dates, weights);
  const negative = allocatePeriodAmount(-1.01, dates, weights);

  assert.deepEqual(split, [1.67, 3.34, 5]);
  assert.deepEqual(negative, [-0.17, -0.34, -0.5]);
  assert.equal(Number(split.reduce((sum, value) => sum + value, 0).toFixed(2)), 10.01);
  assert.equal(Number(negative.reduce((sum, value) => sum + value, 0).toFixed(2)), -1.01);
  assert.deepEqual(allocatePeriodAmount(null, dates, weights), [null, null, null]);
  assert.deepEqual(allocatePeriodAmount(0, dates, new Map()), [0, 0, 0]);
  assert.deepEqual(allocatePeriodAmount(2, dates, new Map()), [null, null, null]);
});

test('daily P&L profit reconciles to both period ledgers with and without fixed costs', () => {
  const dates = ['2026-12-01', '2026-12-02'];
  const drivers = dates.map((date, index) => ({
    date, placedGmv: index ? 200 : 100, placedUnits: index ? 2 : 1,
    placedOrders: index ? 2 : 1, netSalesWeight: index ? 180 : 90,
    cogsWeight: index ? 20 : 10, freightWeight: index ? 12 : 8,
    deliveredRevenue: index ? 120 : 60, metaSpend: index ? 30 : 20,
    overheadWeight: 1
  }));
  const totals = {
    sales: 270, revenue: 250, cogs: 30, packaging: 6, freight: 20,
    fees: 9, adSpend: 50, marketing: 18, overheads: 10,
    profitWithoutFixed: 117, profitWithFixed: 107
  };
  const daily = buildDailyPnl({ dates, drivers, projected: totals, liveActuals: totals });

  for (const ledger of ['projected', 'liveActuals']) {
    const rows = daily.rows.map(row => row[ledger]);
    assert.equal(Number(rows.reduce((sum, row) => sum + row.cm3, 0).toFixed(2)), totals.profitWithoutFixed);
    assert.equal(Number(rows.reduce((sum, row) => sum + row.ebitda, 0).toFixed(2)), totals.profitWithFixed);
    for (const [field, totalField] of [
      ['sales', 'sales'], ['revenue', 'revenue'], ['cogs', 'cogs'], ['packaging', 'packaging'],
      ['freight', 'freight'], ['fees', 'fees'], ['adSpend', 'adSpend'],
      ['marketing', 'marketing'], ['overheads', 'overheads']
    ]) {
      assert.equal(Number(rows.reduce((sum, row) => sum + row[field], 0).toFixed(2)), totals[totalField]);
    }
    assert.ok(rows.every(row => row.available && row.availableWithoutFixed));
  }
  assert.equal(daily.rows[0].projected.sales, 90);
});

test('daily P&L preserves missing period evidence instead of presenting it as zero profit', () => {
  const dates = ['2026-12-01'];
  const drivers = [{
    date: dates[0], placedGmv: 100, placedUnits: 1, placedOrders: 1,
    netSalesWeight: 100, cogsWeight: 0, freightWeight: 0, deliveredRevenue: 0,
    metaSpend: 0, overheadWeight: 0
  }];
  const unavailable = {
    sales: 100, revenue: null, cogs: null, packaging: 0, freight: 0,
    fees: null, adSpend: 0, marketing: 0, overheads: 0,
    profitWithoutFixed: null, profitWithFixed: null
  };
  const daily = buildDailyPnl({ dates, drivers, projected: unavailable, liveActuals: unavailable });

  assert.equal(daily.rows[0].projected.revenue, null);
  assert.equal(daily.rows[0].projected.cogs, null);
  assert.equal(daily.rows[0].projected.ebitda, null);
  assert.equal(daily.rows[0].projected.available, false);
  assert.ok(daily.rows[0].projected.reasons.includes('Revenue / GST inputs are unavailable'));
  assert.ok(daily.rows[0].projected.reasons.includes('Payment fees are unavailable'));
});

test('daily profit remains unavailable when the period profit is withheld despite known components', () => {
  const dates = ['2026-12-01'];
  const drivers = [{ placedGmv: 100, placedUnits: 1, placedOrders: 1, netSalesWeight: 100,
    cogsWeight: 20, freightWeight: 5, deliveredRevenue: 100, metaSpend: 0, overheadWeight: 0 }];
  const totals = { sales: 100, revenue: 100, cogs: 20, packaging: 1, freight: 5, fees: 1,
    adSpend: 0, marketing: 0, overheads: 0, profitWithoutFixed: null, profitWithFixed: null };
  const result = buildDailyPnl({ dates, drivers, projected: totals, liveActuals: totals });
  for (const ledger of ['projected', 'liveActuals']) {
    assert.equal(result.rows[0][ledger].cm3, null);
    assert.equal(result.rows[0][ledger].ebitda, null);
    assert.equal(result.rows[0][ledger].available, false);
    assert.ok(result.rows[0][ledger].reasons.includes('Period profit is unavailable'));
  }
});

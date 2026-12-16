import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPnlCalculations } from '../../client/src/components/pnl/pnlCalculations.js';

test('profit and overhead explanations itemize only included fixed costs', () => {
  const portfolio = {
    operatingOverheads: 100.8,
    overheadsBreakdown: [
      { name: 'Rent', category: 'RENT', proratedBase: 60, nonCreditableTax: 10.8, profitCost: 70.8 },
      { name: 'Software', category: 'SOFTWARE', proratedBase: 30, nonCreditableTax: 0, profitCost: 30 }
    ],
    projectedEbitda: 100,
    projectedCm3: 190,
    marketingCosts: 50,
    marketingCostsBreakdown: [{ id: 'r1', name: 'Marketing commission', ratePercent: 5, basisAmount: 1000, amount: 50 }]
  };
  const calculate = includeFixedExpenses => buildPnlCalculations({
    portfolio, isProjected: true, includeFixedExpenses
  });
  const included = calculate(true);
  assert.deepEqual(included.overheads.rows.map(row => row.label), ['Rent', 'Software', 'Overheads for this period']);
  assert.ok(included.profit.rows.some(row => row.label === 'Rent' && row.value === 70.8 && row.op === '-'));
  for (const calc of [included.profit, included.steps[5]]) {
    assert.ok(!calc.rows.some(row => row.label === 'Fixed overheads'));
  }
  assert.ok(included.totalCosts.rows.some(row => row.label === 'Software' && row.op === '+'));
  for (const calc of [included.profit, included.steps[4], included.totalCosts]) {
    assert.ok(calc.rows.some(row => row.label === 'Marketing commission' && row.value === 50));
  }
  assert.match(included.overheads.rows[0].note, /₹10\.80 GST not claimable/);
  assert.ok(included.profit.notes.some(note => note.includes('Cost & Fee Rules')));

  const excluded = calculate(false);
  assert.ok(!excluded.profit.rows.some(row => row.label === 'Rent'));
  assert.ok(excluded.profit.notes.some(note => note.includes('excluded')));
  assert.ok(excluded.overheads.notes.some(note => note.includes('toggle is off')));
});

test('missing overhead inputs are not presented as zero', () => {
  const calculations = buildPnlCalculations({ portfolio: {}, isProjected: true, includeFixedExpenses: true });
  assert.equal(calculations.overheads.rows.at(-1).value, null);
  assert.equal(calculations.overheads.status, 'setup');
  assert.ok(calculations.overheads.notes.some(note => note.includes('unavailable')));
});

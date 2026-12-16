import assert from 'node:assert/strict';
import test from 'node:test';
import { applyMarketingRules, resolveMarketingRules } from '../domain/marketingCostRules.js';

const rule = overrides => ({
  id: 'r1', name: 'Marketing commission', category: 'MARKETING', rule_type: 'PERCENTAGE',
  calculation_basis: 'DELIVERED_SALES', rate_percent: 5, filters_json: '[]',
  effective_from: '2026-11-01', effective_until: null, is_active: true, ...overrides
});

test('percentage of delivered value is applied per rule', () => {
  const resolved = resolveMarketingRules([rule(), rule({ id: 'r2', name: 'Influencer', rate_percent: 2 })], '2026-12-01', '2026-12-16');
  const result = applyMarketingRules(resolved, 10000);
  assert.equal(result.total, 700);
  assert.deepEqual(result.items.map(item => [item.name, item.amount]), [['Marketing commission', 500], ['Influencer', 200]]);
  assert.deepEqual(applyMarketingRules(resolveMarketingRules([], '2026-12-01', '2026-12-16'), 10000), { total: 0, items: [] });
});

test('rules that cannot be evaluated exactly make the cost unavailable', () => {
  for (const unsupported of [
    rule({ filters_json: JSON.stringify([{ field: 'tags', operator: 'contains', value: 'COD' }]) }),
    rule({ calculation_basis: 'SALES_AMOUNT' }),
    rule({ effective_from: '2026-12-10' })
  ]) {
    const resolved = resolveMarketingRules([unsupported], '2026-12-01', '2026-12-16');
    assert.deepEqual(resolved.unsupported, ['Marketing commission']);
    assert.equal(applyMarketingRules(resolved, 10000).total, null);
  }
  const outside = resolveMarketingRules([rule({ effective_until: '2026-11-30' })], '2026-12-01', '2026-12-16');
  assert.equal(applyMarketingRules(outside, 10000).total, 0);
  assert.equal(applyMarketingRules(resolveMarketingRules([rule()], '2026-12-01', '2026-12-16'), NaN).total, null);
});

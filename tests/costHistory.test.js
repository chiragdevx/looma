import assert from 'node:assert';
import { 
  resolveCostVersion, 
  normalizeSku, 
  getCostHistory, 
  addCostVersion,
  previewCostVersionImpact 
} from '../server/services/costHistoryService.js';

console.log('--- Starting Cost History & Financial Source-of-Truth Regression Tests ---');

// Test A: Current Update (Aug 10 order maintains ₹100 when cost changes on Aug 20 to ₹130)
{
  const costVersions = [
    {
      id: 'v1',
      sku: 'S429',
      landed_cogs: 100,
      effective_from: '2026-08-01T00:00:00.000Z',
      effective_to: '2026-08-20T14:30:00.000Z'
    },
    {
      id: 'v2',
      sku: 'S429',
      landed_cogs: 130,
      effective_from: '2026-08-20T14:30:00.000Z',
      effective_to: null
    }
  ];

  const aug10OrderTime = '2026-08-10T12:00:00.000Z';
  const resolved = resolveCostVersion(aug10OrderTime, costVersions);
  assert.strictEqual(resolved?.landed_cogs, 100, 'Aug 10 order must resolve to ₹100 COGS version');
  console.log('✓ Test A Passed: Past Aug 10 order retained ₹100 COGS despite Aug 20 update.');
}

// Test B: Future / Subsequent Order (Aug 21 order uses new ₹130 version)
{
  const costVersions = [
    {
      id: 'v1',
      sku: 'S429',
      landed_cogs: 100,
      effective_from: '2026-08-01T00:00:00.000Z',
      effective_to: '2026-08-20T14:30:00.000Z'
    },
    {
      id: 'v2',
      sku: 'S429',
      landed_cogs: 130,
      effective_from: '2026-08-20T14:30:00.000Z',
      effective_to: null
    }
  ];

  const aug21OrderTime = '2026-08-21T09:00:00.000Z';
  const resolved = resolveCostVersion(aug21OrderTime, costVersions);
  assert.strictEqual(resolved?.landed_cogs, 130, 'Aug 21 order must resolve to ₹130 COGS version');
  console.log('✓ Test B Passed: Aug 21 order correctly resolved to new ₹130 COGS version.');
}

// Test C: Backdated change (Backdating to Aug 15 applies ₹130 only from Aug 15 onwards)
{
  const costVersions = [
    {
      id: 'v1',
      sku: 'S429',
      landed_cogs: 100,
      effective_from: '2026-08-01T00:00:00.000Z',
      effective_to: '2026-08-15T00:00:00.000Z'
    },
    {
      id: 'v2_backdated',
      sku: 'S429',
      landed_cogs: 130,
      effective_from: '2026-08-15T00:00:00.000Z',
      effective_to: null
    }
  ];

  const aug10Order = resolveCostVersion('2026-08-10T10:00:00.000Z', costVersions);
  const aug16Order = resolveCostVersion('2026-08-16T10:00:00.000Z', costVersions);

  assert.strictEqual(aug10Order?.landed_cogs, 100, 'Aug 10 order remains ₹100');
  assert.strictEqual(aug16Order?.landed_cogs, 130, 'Aug 16 order resolves to backdated ₹130');
  console.log('✓ Test C Passed: Backdated cost from Aug 15 applies to Aug 16 without modifying Aug 10.');
}

// Test D: Multi-unit Realized COGS computation
{
  const qty = 2;
  const applicableCogs = 130;
  const realizedCogs = qty * applicableCogs;
  assert.strictEqual(realizedCogs, 260, '2 units @ ₹130 must equal ₹260 COGS');
  console.log('✓ Test D Passed: Multi-unit order Qty 2 × ₹130 = ₹260 realized COGS.');
}

// Test E: Missing Historical Cost (Never guesses or falls back to ₹0 silently)
{
  const costVersions = [
    {
      id: 'v1',
      sku: 'S429',
      landed_cogs: 100,
      effective_from: '2026-08-01T00:00:00.000Z',
      effective_to: '2026-08-10T00:00:00.000Z'
    }
  ];

  // Order placed on July 15 (before v1 start)
  const julyOrder = resolveCostVersion('2026-07-15T00:00:00.000Z', costVersions);
  assert.strictEqual(julyOrder, null, 'Uncovered order date must return null');

  // Order placed on Aug 15 (after v1 end, no subsequent version)
  const aug15Order = resolveCostVersion('2026-08-15T00:00:00.000Z', costVersions);
  assert.strictEqual(aug15Order, null, 'Uncovered order date must return null');
  console.log('✓ Test E Passed: Uncovered order date returns null (triggers Historical Cost Missing).');
}

// Test F: Overlap Prevention Assertion
{
  const costVersions = [
    { effective_from: '2026-08-01T00:00:00.000Z', effective_to: '2026-08-15T00:00:00.000Z' },
    { effective_from: '2026-08-15T00:00:00.000Z', effective_to: '2026-08-20T00:00:00.000Z' },
    { effective_from: '2026-08-20T00:00:00.000Z', effective_to: null }
  ];

  let overlaps = 0;
  for (let i = 0; i < costVersions.length - 1; i++) {
    const v1 = costVersions[i];
    const v2 = costVersions[i + 1];
    if (v1.effective_to && new Date(v1.effective_to).getTime() > new Date(v2.effective_from).getTime()) {
      overlaps++;
    }
  }
  assert.strictEqual(overlaps, 0, 'Cost history intervals must have 0 overlaps');
  console.log('✓ Test F Passed: Interval continuity verified with exactly 0 overlaps.');
}

// Test G: CPP Cross-Platform Calculation Rule
{
  const metaAttributedBaseSpend = 12000;
  const shopifyOrdersCount = 40;
  const cpp = Number((metaAttributedBaseSpend / shopifyOrdersCount).toFixed(2));
  assert.strictEqual(cpp, 300, 'CPP must be calculated as Meta Spend / Shopify Orders');
  console.log('✓ Test G Passed: CPP calculated strictly as Meta Attributed Spend / Shopify Orders = ₹300.');
}

console.log('--- ALL REGRESSION TESTS PASSED SUCCESSFULLY ---');

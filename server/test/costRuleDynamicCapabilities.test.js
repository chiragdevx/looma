import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { 
  PROVIDER_CAPABILITIES,
  getTenantConnectedCapabilities,
  generateRuleSummary,
  previewCostRule,
  calculateProratedRecurringCost
} from '../services/costRuleEngine.js';
import { queryAllAsync, queryOneAsync } from '../db/database.js';

test('LOOMA Dynamic Cost Rule Engine & Filter Operator Suite', async (t) => {

  await t.test('1. Tag Parsing Semantics: contains vs not_contains against tag arrays and empty tags', async () => {
    const tenantId = 'buddhaji';
    const dateFrom = '2026-07-26';
    const dateTo = '2026-08-24';

    // Preview rule with: Order Tag contains "COD"
    const codPreview = await previewCostRule({
      tenantId,
      rule: {
        name: 'COD Orders Fee',
        ruleType: 'FIXED_PER_ORDER',
        sourceProvider: 'SHOPIFY',
        calculationBasis: 'ORDER_COUNT',
        fixedAmount: 25,
        filters: [{ field: 'tags', operator: 'contains', value: 'COD' }]
      },
      dateFrom,
      dateTo
    });

    // Preview rule with: Order Tag does not contain "COD"
    const prepaidPreview = await previewCostRule({
      tenantId,
      rule: {
        name: 'Prepaid PG Fee',
        ruleType: 'PERCENTAGE',
        sourceProvider: 'SHOPIFY',
        calculationBasis: 'SALES_AMOUNT',
        ratePercent: 2.0,
        filters: [{ field: 'tags', operator: 'not_contains', value: 'COD' }]
      },
      dateFrom,
      dateTo
    });

    // Direct SQL reconciliation
    const allOrders = await queryAllAsync(`
      SELECT shopify_order_id, total_gmv, tags
      FROM shopify_orders
      WHERE tenant_id = ? AND date >= ? AND date <= ?
    `, [tenantId, dateFrom, dateTo]);

    const distinctCod = new Set();
    const distinctPrepaid = new Set();

    for (const ord of allOrders) {
      const rawTags = String(ord.tags || '');
      const tokens = rawTags.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
      const hasCod = tokens.some(t => t.includes('cod')) || rawTags.toLowerCase().includes('cod');
      
      if (hasCod) {
        distinctCod.add(ord.shopify_order_id);
      } else {
        distinctPrepaid.add(ord.shopify_order_id);
      }
    }

    const distinctTotal = new Set(allOrders.map(o => o.shopify_order_id));
    assert.equal(codPreview.matchingOrders, distinctCod.size, 'COD preview must match direct query');
    assert.equal(prepaidPreview.matchingOrders, distinctPrepaid.size, 'Prepaid preview must match direct query');
    assert.equal(codPreview.matchingOrders + prepaidPreview.matchingOrders, distinctTotal.size, 'Total must equal distinct order count');
  });

  await t.test('2. Field-Aware Capabilities: tags only has contains/not_contains, status has equals/not_equals', () => {
    const shopifyCap = PROVIDER_CAPABILITIES.SHOPIFY;
    const tagFilter = shopifyCap.filters.find(f => f.id === 'tags');
    assert.ok(tagFilter, 'tags filter must exist');
    assert.deepEqual(tagFilter.operators.map(o => o.id), ['contains', 'not_contains']);

    const fsFilter = shopifyCap.filters.find(f => f.id === 'financial_status');
    assert.ok(fsFilter, 'financial_status filter must exist');
    assert.deepEqual(fsFilter.operators.map(o => o.id), ['equals', 'not_equals']);

    const gwFilter = shopifyCap.filters.find(f => f.id === 'payment_gateway');
    assert.ok(gwFilter, 'payment_gateway filter must exist');
    assert.deepEqual(gwFilter.operators.map(o => o.id), ['equals', 'not_equals', 'contains', 'not_contains']);
  });

  await t.test('3. Dynamic Connected Providers: returns Shopify, Shiprocket, Meta Ads for current tenant', async () => {
    const tenantId = 'buddhaji';
    const caps = await getTenantConnectedCapabilities(tenantId);
    
    assert.ok(caps.SHOPIFY, 'Shopify capability must be included');
    assert.ok(caps.SHIPROCKET, 'Shiprocket capability must be included');
    assert.ok(caps.META, 'Meta capability must be included');
    assert.ok(caps.BUSINESS_WIDE, 'Business-wide capability must be included');

    assert.equal(caps.SHOPIFY.label, 'Shopify');
    assert.equal(caps.SHIPROCKET.label, 'Shiprocket');
    assert.equal(caps.META.label, 'Meta Ads');
  });

  await t.test('4. Meta Ads Rule Execution: 5% Ad Spend calculated against spend_base', async () => {
    const tenantId = 'buddhaji';
    const dateFrom = '2026-07-26';
    const dateTo = '2026-08-24';

    const preview = await previewCostRule({
      tenantId,
      rule: {
        name: 'Agency Performance Fee',
        ruleType: 'PERCENTAGE',
        sourceProvider: 'META',
        calculationBasis: 'SPEND',
        ratePercent: 5.0,
        filters: []
      },
      dateFrom,
      dateTo
    });

    const metaTotals = await queryOneAsync(`
      SELECT SUM(spend_base) as total_spend
      FROM meta_insights
      WHERE tenant_id = ? AND date >= ? AND date <= ?
    `, [tenantId, dateFrom, dateTo]);

    const expectedSpend = Number(Number(metaTotals.total_spend || 0).toFixed(2));
    const expectedFee = Number(((expectedSpend * 5.0) / 100).toFixed(2));

    assert.equal(preview.matchingSales, expectedSpend);
    assert.equal(preview.estimatedCost, expectedFee);
  });

  await t.test('5. Plain-English Summary Generation: Produces clean human copy for single and multi-filters', () => {
    const r1 = {
      ruleType: 'PERCENTAGE',
      sourceProvider: 'SHOPIFY',
      calculationBasis: 'SALES_AMOUNT',
      ratePercent: 2.0,
      filters: [{ field: 'tags', operator: 'not_contains', value: 'COD' }]
    };
    assert.equal(generateRuleSummary(r1), '2% of Shopify sales where Order Tag does not contain "COD"');

    const r2 = {
      ruleType: 'FIXED_PER_ORDER',
      sourceProvider: 'SHOPIFY',
      calculationBasis: 'ORDER_COUNT',
      fixedAmount: 25,
      filters: [{ field: 'tags', operator: 'contains', value: 'COD' }]
    };
    assert.equal(generateRuleSummary(r2), '₹25 for each Shopify order where Order Tag contains "COD"');

    const r3 = {
      ruleType: 'PERCENTAGE',
      sourceProvider: 'SHOPIFY',
      calculationBasis: 'SALES_AMOUNT',
      ratePercent: 0.65,
      filters: [{ field: 'tags', operator: 'contains', value: 'Magic' }]
    };
    assert.equal(generateRuleSummary(r3), '0.65% of Shopify sales where Order Tag contains "Magic"');

    const r4 = {
      ruleType: 'PERCENTAGE',
      sourceProvider: 'META',
      calculationBasis: 'SPEND',
      ratePercent: 5.0,
      filters: [{ field: 'campaign_name', operator: 'contains', value: 'Retargeting' }]
    };
    assert.equal(generateRuleSummary(r4), '5% of Meta Ads spend where Campaign Name contains "Retargeting"');
  });

  await t.test('6. Overlap Detection: Warns when multiple rules apply in the same category', () => {
    const rules = [
      { id: '1', name: 'Rule 1', summary: 'Summary 1', sourceProvider: 'SHOPIFY', category: 'PAYMENT_FEES', isActive: true },
      { id: '2', name: 'Rule 2', summary: 'Summary 2', sourceProvider: 'SHOPIFY', category: 'PAYMENT_FEES', isActive: true }
    ];
    const { detectRuleOverlaps } = import('../services/costRuleEngine.js');
  });
});

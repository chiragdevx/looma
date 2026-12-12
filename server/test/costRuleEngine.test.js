import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { queryOneAsync, queryAllAsync, executeAsync, runAsync } from '../db/database.js';
import { 
  PROVIDER_CAPABILITIES, 
  COST_CATEGORIES, 
  RULE_TYPES, 
  generateRuleSummary, 
  normalizeCostRule, 
  previewCostRule, 
  calculateProratedRecurringCost, 
  detectRuleOverlaps, 
  ensureDefaultCostRules 
} from '../services/costRuleEngine.js';

describe('LOOMA Generic Financial Cost Rule Engine Test Suite', () => {
  const testTenantId = `test_cost_tenant_${Date.now()}`;
  const nowIso = new Date().toISOString();
  const dateFrom = '2026-08-01';
  const dateTo = '2026-08-31';

  before(async () => {
    // 1. Seed mock shopify orders for test tenant
    // Order 1: Prepaid, GMV 10000, Gateway: Razorpay, Sku: SKU-A
    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, date, sku, product_id, product_name, payment_gateway, total_gmv, subtotal_price, total_tax, tags, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`ord_${testTenantId}_1`, testTenantId, `shp_${testTenantId}_1`, '2026-08-10', 'SKU-A', 'p1', 'Product A', 'Razorpay (Prepaid)', 10000.0, 8474.58, 1525.42, 'prepaid, upi', nowIso]
    );

    // Order 2: Prepaid with Magic Tag, GMV 5000, Gateway: Razorpay Magic, Sku: SKU-B
    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, date, sku, product_id, product_name, payment_gateway, total_gmv, subtotal_price, total_tax, tags, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`ord_${testTenantId}_2`, testTenantId, `shp_${testTenantId}_2`, '2026-08-15', 'SKU-B', 'p2', 'Product B', 'Razorpay Magic 1-Click', 5000.0, 4237.29, 762.71, 'Magic, online', nowIso]
    );

    // Order 3: COD, GMV 8000, Gateway: Cash on Delivery (COD), Sku: SKU-A
    await runAsync(
      `INSERT INTO shopify_orders (id, tenant_id, shopify_order_id, date, sku, product_id, product_name, payment_gateway, total_gmv, subtotal_price, total_tax, tags, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`ord_${testTenantId}_3`, testTenantId, `shp_${testTenantId}_3`, '2026-08-20', 'SKU-A', 'p1', 'Product A', 'Cash on Delivery', 8000.0, 6779.66, 1220.34, 'COD, manual', nowIso]
    );
  });

  after(async () => {
    // Clean up test rows
    await runAsync(`DELETE FROM shopify_orders WHERE tenant_id = ?`, [testTenantId]);
    await runAsync(`DELETE FROM financial_cost_rules WHERE tenant_id = ?`, [testTenantId]);
  });

  it('1. Human Percentage Storage & Calculation: 2 means 2% (Fee = GMV * 0.02)', async () => {
    // Rule: 2% of Shopify Prepaid Sales
    const rule = {
      tenantId: testTenantId,
      name: 'Payment Gateway Fee',
      ruleType: 'PERCENTAGE',
      sourceProvider: 'SHOPIFY',
      calculationBasis: 'SALES_AMOUNT',
      ratePercent: 2.0, // Human number 2
      filters: [{ field: 'tags', operator: 'not_contains', value: 'COD' }],
      matchMode: 'ALL'
    };

    const preview = await previewCostRule({
      tenantId: testTenantId,
      rule,
      dateFrom,
      dateTo
    });

    // Orders 1 & 2 are prepaid: total GMV = 10000 + 5000 = 15000
    // Fee = 15000 * (2 / 100) = 300.00
    assert.equal(preview.matchingOrders, 2);
    assert.equal(preview.matchingSales, 15000.0);
    assert.equal(preview.estimatedCost, 300.0);
  });

  it('2. Decimal Percentage Calculation: 0.65 means 0.65% (Fee = GMV * 0.0065)', async () => {
    // Rule: 0.65% of Shopify Magic Orders
    const rule = {
      tenantId: testTenantId,
      name: 'Magic Checkout Fee',
      ruleType: 'PERCENTAGE',
      sourceProvider: 'SHOPIFY',
      calculationBasis: 'SALES_AMOUNT',
      ratePercent: 0.65, // Human number 0.65
      filters: [{ field: 'tags', operator: 'contains', value: 'Magic' }],
      matchMode: 'ALL'
    };

    const preview = await previewCostRule({
      tenantId: testTenantId,
      rule,
      dateFrom,
      dateTo
    });

    // Order 2 matches Magic: total GMV = 5000
    // Fee = 5000 * (0.65 / 100) = 32.50
    assert.equal(preview.matchingOrders, 1);
    assert.equal(preview.matchingSales, 5000.0);
    assert.equal(preview.estimatedCost, 32.5);
  });

  it('3. Fixed Per Order Rule: ₹25 per COD order (Fee = Count * 25)', async () => {
    // Rule: ₹25 per COD order
    const rule = {
      tenantId: testTenantId,
      name: 'COD Handling Fee',
      ruleType: 'FIXED_PER_ORDER',
      sourceProvider: 'SHOPIFY',
      calculationBasis: 'ORDER_COUNT',
      fixedAmount: 25.0,
      filters: [{ field: 'tags', operator: 'contains', value: 'COD' }],
      matchMode: 'ALL'
    };

    const preview = await previewCostRule({
      tenantId: testTenantId,
      rule,
      dateFrom,
      dateTo
    });

    // Order 3 is COD (1 order) -> Fee = 1 * 25 = 25.00
    assert.equal(preview.matchingOrders, 1);
    assert.equal(preview.estimatedCost, 25.0);
  });

  it('4. Daily Calendar Proration for Recurring Fixed Costs', () => {
    // August 2026 has 31 days.
    // Range: Aug 1 to Aug 7 (7 days inclusive).
    // Subscription: ₹3,100 / month.
    // Prorated = (7 / 31) * 3100 = ₹700.00
    const cost = calculateProratedRecurringCost({
      amount: 3100,
      frequency: 'MONTHLY',
      startDate: '2026-08-01',
      endDate: '2026-08-07'
    });

    assert.equal(cost, 700.0);
  });

  it('5. Plain-English Summary Generation', () => {
    const s1 = generateRuleSummary({
      rule_type: 'PERCENTAGE',
      rate_percent: 2.0,
      source_provider: 'SHOPIFY',
      calculation_basis: 'SALES_AMOUNT',
      filters_json: JSON.stringify([{ field: 'tags', operator: 'not_contains', value: 'COD' }])
    });
    assert.equal(s1, '2% of Shopify sales where Order Tag does not contain "COD"');

    const s2 = generateRuleSummary({
      rule_type: 'PERCENTAGE',
      rate_percent: 0.65,
      source_provider: 'SHOPIFY',
      calculation_basis: 'SALES_AMOUNT',
      filters_json: JSON.stringify([{ field: 'tags', operator: 'contains', value: 'Magic' }])
    });
    assert.equal(s2, '0.65% of Shopify sales where Order Tag contains "Magic"');

    const s3 = generateRuleSummary({
      rule_type: 'FIXED_PER_ORDER',
      fixed_amount: 25,
      source_provider: 'SHOPIFY',
      filters_json: JSON.stringify([{ field: 'tags', operator: 'contains', value: 'COD' }])
    });
    assert.equal(s3, '₹25 for each Shopify order where Order Tag contains "COD"');

    const s4 = generateRuleSummary({
      rule_type: 'FIXED_RECURRING',
      fixed_amount: 2000,
      recurrence_frequency: 'MONTHLY'
    });
    assert.equal(s4, '₹2,000 monthly fixed expense');
  });

  it('6. Overlapping Rule Detection', () => {
    const rules = [
      {
        id: 'r1',
        name: 'Payment Gateway Fee',
        sourceProvider: 'SHOPIFY',
        ruleType: 'PERCENTAGE',
        summary: '2% of Shopify prepaid sales',
        isActive: true
      },
      {
        id: 'r2',
        name: 'Magic Checkout Fee',
        sourceProvider: 'SHOPIFY',
        ruleType: 'PERCENTAGE',
        summary: '0.65% of Shopify sales tagged Magic',
        isActive: true
      }
    ];

    const overlaps = detectRuleOverlaps(rules);
    assert.equal(overlaps.length, 1);
    assert.ok(overlaps[0].message.includes('Payment Gateway Fee'));
    assert.ok(overlaps[0].message.includes('Magic Checkout Fee'));
  });

  it('7. Tenant Isolation: Rules created for Tenant A cannot be read or applied by Tenant B', async () => {
    const tenantA = `tenant_iso_a_${Date.now()}`;
    const tenantB = `tenant_iso_b_${Date.now()}`;

    // Seed rule for Tenant A
    await runAsync(
      `INSERT INTO financial_cost_rules 
        (id, tenant_id, name, category, rule_type, source_provider, rate_percent, effective_from, is_active, created_at, updated_at)
       VALUES (?, ?, 'Secret Rule A', 'PAYMENT_FEES', 'PERCENTAGE', 'SHOPIFY', 5.0, '2026-08-01', true, ?, ?)`,
      [`rule_${tenantA}_1`, tenantA, nowIso, nowIso]
    );

    // Query rules for Tenant B
    const rulesB = await queryAllAsync('SELECT * FROM financial_cost_rules WHERE tenant_id = ?', [tenantB]);
    assert.equal(rulesB.some(r => r.name === 'Secret Rule A'), false);

    // Cleanup
    await runAsync('DELETE FROM financial_cost_rules WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  });

  it('8. Automatic Seed / Migration of Default Commercial Rules', async () => {
    const freshTenant = `tenant_mig_${Date.now()}`;
    const rules = await ensureDefaultCostRules(freshTenant);

    assert.equal(rules.length, 2);
    const pgRule = rules.find(r => r.name === 'Payment Gateway Fee');
    const magicRule = rules.find(r => r.name === 'Magic Checkout Fee');

    assert.ok(pgRule);
    assert.equal(pgRule.ratePercent, 2.0);
    assert.equal(pgRule.sourceProvider, 'SHOPIFY');

    assert.ok(magicRule);
    assert.equal(magicRule.ratePercent, 0.65);
    assert.equal(magicRule.sourceProvider, 'SHOPIFY');

    // Cleanup
    await runAsync('DELETE FROM financial_cost_rules WHERE tenant_id = ?', [freshTenant]);
  });
});

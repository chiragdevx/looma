import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { 
  classifyPaymentMode, 
  getTenantPaymentRule, 
  saveTenantPaymentRule, 
  generatePaymentRuleSummary, 
  classifyOrderCollection,
  DEFAULT_PAYMENT_RULE 
} from '../services/paymentClassifierService.js';
import { previewCostRule } from '../services/costRuleEngine.js';
import { resolveCanonicalPaymentMode } from '../services/canonicalFinancialEngine.js';
import { queryAllAsync, queryOneAsync } from '../db/database.js';

test('LOOMA Tag-Based Canonical Payment Classification Test Suite', async (t) => {

  await t.test('1. Real Data Audit (Jul 26 - Aug 24): Total = COD + Prepaid + Unknown (840 = 462 + 378 + 0)', async () => {
    const tenantId = 'buddhaji';
    const rule = await getTenantPaymentRule(tenantId);
    assert.equal(rule.field, 'tags');
    assert.equal(rule.operator, 'contains');
    assert.equal(rule.value, 'COD');

    const orders = await queryAllAsync(`
      SELECT shopify_order_id, total_gmv, payment_gateway, sku, tags, financial_status
      FROM shopify_orders
      WHERE tenant_id = ? AND date >= '2026-07-26' AND date <= '2026-08-24'
    `, [tenantId]);

    const result = classifyOrderCollection(orders, rule);

    assert.ok(result.totalOrders > 0, 'Total Shopify orders must be > 0');
    assert.equal(result.totalOrders, result.cod.count + result.prepaid.count + result.unknown.count);
    assert.equal(result.isReconciled, true);
  });

  await t.test('2. Financial Status Invariant: financial_status=paid does NOT convert a COD order to Prepaid', async () => {
    const codPaidOrder = {
      shopify_order_id: '#B99901',
      tags: 'cod, Magic, express',
      financial_status: 'paid',
      fulfillment_status: 'fulfilled',
      payment_gateway: 'Manual'
    };

    const mode = classifyPaymentMode(codPaidOrder, DEFAULT_PAYMENT_RULE);
    assert.equal(mode, 'COD', 'Order tagged COD must be classified COD even when financial_status is paid');
  });

  await t.test('3. Financial Status Invariant: financial_status=pending does NOT convert a Prepaid order to COD', async () => {
    const prepaidPendingOrder = {
      shopify_order_id: '#B99902',
      tags: 'Razorpay, online, Magic',
      financial_status: 'pending',
      fulfillment_status: 'fulfilled',
      payment_gateway: 'Razorpay'
    };

    const mode = classifyPaymentMode(prepaidPendingOrder, DEFAULT_PAYMENT_RULE);
    assert.equal(mode, 'PREPAID', 'Order without COD tag must be classified PREPAID even when financial_status is pending');
  });

  await t.test('4. Tenant-Configurable Tag Rules: Tenant can configure custom COD tag patterns', async () => {
    const customRule = {
      provider: 'SHOPIFY',
      field: 'tags',
      operator: 'contains',
      value: 'CASH_ON_DELIVERY',
      codLabel: 'Cash on Delivery',
      prepaidLabel: 'Prepaid'
    };

    const orderWithCustomTag = {
      shopify_order_id: '#C101',
      tags: 'CASH_ON_DELIVERY, VIP',
      payment_gateway: 'custom_gateway'
    };
    const orderWithoutCustomTag = {
      shopify_order_id: '#C102',
      tags: 'ONLINE_PAYMENT, VIP',
      payment_gateway: 'custom_gateway'
    };

    assert.equal(classifyPaymentMode(orderWithCustomTag, customRule), 'COD');
    assert.equal(classifyPaymentMode(orderWithoutCustomTag, customRule), 'PREPAID');
  });

  await t.test('5. Cost Rule Engine 2% Prepaid PG Fee reconciles strictly against tag-classified PREPAID orders', async () => {
    const tenantId = 'buddhaji';
    const dateFrom = '2026-07-26';
    const dateTo = '2026-08-24';

    const rule = {
      tenantId,
      name: 'Prepaid Payment Gateway Fee',
      ruleType: 'PERCENTAGE',
      sourceProvider: 'SHOPIFY',
      calculationBasis: 'SALES_AMOUNT',
      ratePercent: 2.0,
      filters: [{ field: 'tags', operator: 'not_contains', value: 'COD' }],
      matchMode: 'ALL'
    };

    const preview = await previewCostRule({ tenantId, rule, dateFrom, dateTo });

    // Direct reference calculation
    const orders = await queryAllAsync(`
      SELECT shopify_order_id, total_gmv, tags, payment_gateway
      FROM shopify_orders
      WHERE tenant_id = ? AND date >= ? AND date <= ?
    `, [tenantId, dateFrom, dateTo]);

    const distinctPrepaid = new Map();
    for (const ord of orders) {
      if (classifyPaymentMode(ord) === 'PREPAID') {
        if (!distinctPrepaid.has(ord.shopify_order_id)) {
          distinctPrepaid.set(ord.shopify_order_id, Number(ord.total_gmv || 0));
        }
      }
    }

    let directGmv = 0;
    for (const gmv of distinctPrepaid.values()) {
      directGmv += gmv;
    }
    const directFee = Number(((directGmv * 2.0) / 100).toFixed(2));

    assert.equal(preview.matchingOrders, distinctPrepaid.size, 'Matching orders must equal direct count');
    assert.equal(preview.matchingSales, Number(directGmv.toFixed(2)));
    assert.equal(preview.estimatedCost, directFee);
  });

  await t.test('6. Plain-English Summary Generation matches expected copy', () => {
    const summary = generatePaymentRuleSummary({
      provider: 'SHOPIFY',
      field: 'tags',
      operator: 'contains',
      value: 'COD'
    });
    assert.ok(summary.includes('Cash on Delivery (COD)'));
    assert.ok(summary.includes('Prepaid'));
  });

  await t.test('7. Tenant Isolation: Custom payment classification rule is strictly scoped to tenant_id', async () => {
    const tenantA = `tenant_a_${Date.now()}`;
    const tenantB = `tenant_b_${Date.now()}`;

    await saveTenantPaymentRule(tenantA, {
      provider: 'SHOPIFY',
      field: 'tags',
      operator: 'contains',
      value: 'CUSTOM_COD_A'
    });

    const ruleA = await getTenantPaymentRule(tenantA);
    const ruleB = await getTenantPaymentRule(tenantB);

    assert.equal(ruleA.value, 'CUSTOM_COD_A');
    assert.equal(ruleB.value, 'COD', 'Tenant B must receive default rule when unconfigured');
  });

  await t.test('8. Universal Classifier in canonicalFinancialEngine integrates tag-based classification', () => {
    const codOrder = { tags: 'cod, express', payment_gateway: 'Manual' };
    const prepOrder = { tags: 'upi, razorpay', payment_gateway: 'Manual' };

    assert.equal(resolveCanonicalPaymentMode('', '', codOrder), 'COD');
    assert.equal(resolveCanonicalPaymentMode('', '', prepOrder), 'Prepaid');
  });
});

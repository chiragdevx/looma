import { queryAllAsync, queryOneAsync, runAsync } from '../db/database.js';

export const DEFAULT_PAYMENT_RULE = {
  provider: 'SHOPIFY',
  field: 'tags',
  operator: 'contains',
  value: 'COD',
  codLabel: 'Cash on Delivery',
  prepaidLabel: 'Prepaid'
};

/**
 * Retrieves the tenant's configured payment classification rule from settings
 */
export async function getTenantPaymentRule(tenantId) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    return { ...DEFAULT_PAYMENT_RULE };
  }
  const cleanTenant = tenantId.trim();

  try {
    const key = `${cleanTenant}:payment_classification_rule`;
    const row = await queryOneAsync(
      'SELECT value FROM settings WHERE key = ? OR key = ? ORDER BY CASE WHEN key = ? THEN 1 ELSE 2 END LIMIT 1',
      [key, 'payment_classification_rule', key]
    );

    if (row && row.value) {
      const parsed = JSON.parse(row.value);
      return {
        provider: parsed.provider || DEFAULT_PAYMENT_RULE.provider,
        field: parsed.field || DEFAULT_PAYMENT_RULE.field,
        operator: parsed.operator || DEFAULT_PAYMENT_RULE.operator,
        value: parsed.value !== undefined ? parsed.value : DEFAULT_PAYMENT_RULE.value,
        codLabel: parsed.codLabel || DEFAULT_PAYMENT_RULE.codLabel,
        prepaidLabel: parsed.prepaidLabel || DEFAULT_PAYMENT_RULE.prepaidLabel
      };
    }
  } catch (err) {
    console.warn(`[PaymentClassifier] Could not load rule for tenant ${cleanTenant}:`, err.message);
  }

  return { ...DEFAULT_PAYMENT_RULE };
}

/**
 * Saves tenant-specific payment classification rule into settings
 */
export async function saveTenantPaymentRule(tenantId, rule) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID is required to save payment classification rule');
  }
  const cleanTenant = tenantId.trim();
  const normalized = {
    provider: (rule.provider || 'SHOPIFY').toUpperCase(),
    field: (rule.field || 'tags').toLowerCase(),
    operator: (rule.operator || 'contains').toLowerCase(),
    value: String(rule.value !== undefined ? rule.value : 'COD').trim(),
    codLabel: rule.codLabel || 'Cash on Delivery',
    prepaidLabel: rule.prepaidLabel || 'Prepaid'
  };

  const key = `${cleanTenant}:payment_classification_rule`;
  const valStr = JSON.stringify(normalized);

  await runAsync(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, valStr]
  );

  return normalized;
}

/**
 * Generates human-friendly plain-English summary of the payment rule
 */
export function generatePaymentRuleSummary(rule = DEFAULT_PAYMENT_RULE) {
  const fieldName = rule.field === 'tags' ? 'Order Tag' : rule.field;
  const op = rule.operator === 'contains' ? 'contains' : (rule.operator === 'equals' ? 'is' : rule.operator);
  return `Orders where ${fieldName} ${op} "${rule.value}" will be treated as Cash on Delivery (COD). All other valid Shopify orders will be treated as Prepaid.`;
}

/**
 * Canonical Payment Mode Classifier
 * 
 * Strict Business Invariants:
 * - Uses configured order tags
 * - NEVER infers payment mode from financial_status, paid/unpaid status, or fulfillment status
 * - Resolves to: 'COD' | 'PREPAID' | 'UNKNOWN'
 */
export function classifyPaymentMode(order, tenantPaymentRule = DEFAULT_PAYMENT_RULE) {
  if (!order) return 'UNKNOWN';

  // Handle primitive string input (e.g. from Shiprocket immutable ledger)
  if (typeof order === 'string') {
    const s = order.trim().toUpperCase();
    if (s === 'COD' || s === 'CASH ON DELIVERY') return 'COD';
    if (s === 'PREPAID' || s === 'PAID' || s === 'ONLINE') return 'PREPAID';
    return 'UNKNOWN';
  }

  const rule = tenantPaymentRule || DEFAULT_PAYMENT_RULE;
  const targetVal = String(rule.value || 'COD').toLowerCase().trim();
  const op = (rule.operator || 'contains').toLowerCase();

  // Extract raw tags string
  let tagsStr = '';
  if (typeof order.tags === 'string') {
    tagsStr = order.tags.trim();
  } else if (Array.isArray(order.tags)) {
    tagsStr = order.tags.join(', ').trim();
  }

  // 1. Tag-based classification (Primary Canonical Rule)
  if (tagsStr) {
    const lowerTags = tagsStr.toLowerCase();
    const tagList = lowerTags.split(',').map(t => t.trim());

    let isCodMatch = false;
    if (op === 'contains') {
      isCodMatch = lowerTags.includes(targetVal);
    } else if (op === 'equals') {
      isCodMatch = tagList.includes(targetVal);
    } else if (op === 'not_contains') {
      isCodMatch = !lowerTags.includes(targetVal);
    }

    if (isCodMatch) {
      return 'COD';
    }

    // Valid tags present and does NOT match COD rule -> PREPAID
    return 'PREPAID';
  }

  // 2. Gateway string fallback if tags are absent (Never financial_status)
  const gatewayNames = Array.isArray(order.payment_gateway_names) ? order.payment_gateway_names.join(' ') : '';
  const gw = String(order.payment_gateway || order.gateway || gatewayNames).toLowerCase().trim();
  if (gw) {
    if (gw.includes('cod') || gw.includes('cash on delivery') || gw.includes('manual_cod')) {
      return 'COD';
    }
    return 'PREPAID';
  }

  if (order.shopify_order_id || order.id) {
    return 'PREPAID';
  }

  return 'UNKNOWN';
}

/**
 * Classifies an entire collection of Shopify orders and returns summary totals
 */
export function classifyOrderCollection(orders = [], tenantPaymentRule = DEFAULT_PAYMENT_RULE) {
  let codCount = 0;
  let prepaidCount = 0;
  let unknownCount = 0;
  let codGmv = 0;
  let prepaidGmv = 0;
  let unknownGmv = 0;

  const distinctOrders = new Map();

  for (const row of orders) {
    const orderId = row.shopify_order_id || row.id;
    const gmv = Number(row.total_gmv || row.orderGmv || 0);

    if (!distinctOrders.has(orderId)) {
      const mode = classifyPaymentMode(row, tenantPaymentRule);
      distinctOrders.set(orderId, { mode, gmv });

      if (mode === 'COD') {
        codCount++;
        codGmv += gmv;
      } else if (mode === 'PREPAID') {
        prepaidCount++;
        prepaidGmv += gmv;
      } else {
        unknownCount++;
        unknownGmv += gmv;
      }
    }
  }

  const totalOrders = codCount + prepaidCount + unknownCount;
  const totalGmv = Number((codGmv + prepaidGmv + unknownGmv).toFixed(2));

  return {
    totalOrders,
    totalGmv,
    cod: {
      count: codCount,
      gmv: Number(codGmv.toFixed(2)),
      sharePct: totalOrders > 0 ? Number(((codCount / totalOrders) * 100).toFixed(1)) : 0
    },
    prepaid: {
      count: prepaidCount,
      gmv: Number(prepaidGmv.toFixed(2)),
      sharePct: totalOrders > 0 ? Number(((prepaidCount / totalOrders) * 100).toFixed(1)) : 0
    },
    unknown: {
      count: unknownCount,
      gmv: Number(unknownGmv.toFixed(2)),
      sharePct: totalOrders > 0 ? Number(((unknownCount / totalOrders) * 100).toFixed(1)) : 0
    },
    isReconciled: totalOrders === distinctOrders.size
  };
}

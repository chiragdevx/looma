import { queryAllAsync, queryOneAsync, executeAsync, runAsync } from '../db/database.js';
import { hasIncompleteFreightCoverage, readFulfillmentActivity, reconcileFulfillmentActivity } from './fulfillmentReadService.js';

function createFulfillmentCapabilities(id, label, fulfillmentProvider) {
  const equality = [{ id: 'equals', label: 'Equals' }, { id: 'not_equals', label: 'Does not equal' }];
  return {
    id, label, fulfillmentProvider,
    metrics: [
      { id: 'FREIGHT_AMOUNT', label: 'Total Freight Deductions', type: 'CURRENCY' },
      { id: 'SHIPMENT_COUNT', label: 'Shipment Count (AWBs)', type: 'COUNT' }
    ],
    filters: [
      {
        id: 'courier_name', label: 'Courier Partner', type: 'STRING',
        operators: [...equality, { id: 'contains', label: 'Contains' }, { id: 'not_contains', label: 'Does not contain' }]
      },
      {
        id: 'status', label: 'Shipment Status', type: 'ENUM',
        options: ['DELIVERED', 'ACTIVE_RTO', 'FINAL_RTO', 'IN_TRANSIT', 'ACTIVE_NDR'],
        operators: equality
      },
      { id: 'payment_mode', label: 'Payment Mode', type: 'ENUM', options: ['Prepaid', 'COD'], operators: equality }
    ]
  };
}

/**
 * Provider Capability Registry
 * Defines canonical metrics, data sources, and field-aware filterable operators.
 */
export const PROVIDER_CAPABILITIES = {
  SHOPIFY: {
    id: 'SHOPIFY',
    label: 'Shopify',
    table: 'shopify_orders',
    dateField: 'date',
    metrics: [
      { id: 'SALES_AMOUNT', label: 'Sales Amount (GMV)', field: 'total_gmv', type: 'CURRENCY' },
      { id: 'ORDER_COUNT', label: 'Order Count', field: 'shopify_order_id', type: 'COUNT' },
      { id: 'SUBTOTAL_AMOUNT', label: 'Subtotal Amount (Net of Tax)', field: 'subtotal_price', type: 'CURRENCY' },
      { id: 'DELIVERED_SALES', label: 'Delivered Order Value (Marketing Costs only)', field: 'total_gmv', type: 'CURRENCY' }
    ],
    filters: [
      {
        id: 'tags',
        label: 'Order Tag',
        type: 'STRING_LIST',
        operators: [
          { id: 'contains', label: 'Contains' },
          { id: 'not_contains', label: 'Does not contain' }
        ]
      },
      {
        id: 'financial_status',
        label: 'Financial Status',
        type: 'ENUM',
        options: ['paid', 'pending', 'refunded', 'partially_refunded'],
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' }
        ]
      },
      {
        id: 'fulfillment_status',
        label: 'Fulfillment Status',
        type: 'ENUM',
        options: ['fulfilled', 'unfulfilled', 'partial'],
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' }
        ]
      },
      {
        id: 'payment_gateway',
        label: 'Payment Gateway',
        type: 'STRING',
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' },
          { id: 'contains', label: 'Contains' },
          { id: 'not_contains', label: 'Does not contain' }
        ]
      },
      {
        id: 'sku',
        label: 'Product SKU',
        type: 'STRING',
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' },
          { id: 'contains', label: 'Contains' },
          { id: 'not_contains', label: 'Does not contain' }
        ]
      }
    ]
  },
  SHIPROCKET: {
    id: 'SHIPROCKET',
    label: 'Shiprocket',
    table: 'shiprocket_ledger',
    dateField: 'order_date',
    metrics: [
      { id: 'FREIGHT_AMOUNT', label: 'Total Freight Deductions', field: 'total_deductions', type: 'CURRENCY' },
      { id: 'SHIPMENT_COUNT', label: 'Shipment Count (AWBs)', field: 'awb_code', type: 'COUNT' }
    ],
    filters: [
      {
        id: 'courier_name',
        label: 'Courier Partner',
        type: 'STRING',
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' },
          { id: 'contains', label: 'Contains' },
          { id: 'not_contains', label: 'Does not contain' }
        ]
      },
      {
        id: 'status',
        label: 'Shipment Status',
        type: 'ENUM',
        options: ['DELIVERED', 'RTO', 'IN_TRANSIT', 'NDR'],
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' }
        ]
      },
      {
        id: 'payment_mode',
        label: 'Payment Mode',
        type: 'ENUM',
        options: ['Prepaid', 'COD'],
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' }
        ]
      },
      {
        id: 'pickup_location',
        label: 'Pickup Warehouse',
        type: 'STRING',
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' },
          { id: 'contains', label: 'Contains' },
          { id: 'not_contains', label: 'Does not contain' }
        ]
      }
    ]
  },
  LORRIGO: createFulfillmentCapabilities('LORRIGO', 'Lorrigo', 'lorrigo'),
  FULFILLMENT: createFulfillmentCapabilities('FULFILLMENT', 'Fulfillment Overview', 'all'),
  META: {
    id: 'META',
    label: 'Meta Ads',
    table: 'meta_insights',
    dateField: 'date',
    metrics: [
      { id: 'SPEND', label: 'Ad Spend (₹)', field: 'spend_base', type: 'CURRENCY' },
      { id: 'IMPRESSIONS', label: 'Impressions', field: 'impressions', type: 'COUNT' },
      { id: 'CLICKS', label: 'Link Clicks', field: 'clicks', type: 'COUNT' },
      { id: 'PURCHASES', label: 'Purchases', field: 'purchases', type: 'COUNT' }
    ],
    filters: [
      {
        id: 'campaign_name',
        label: 'Campaign Name',
        type: 'STRING',
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' },
          { id: 'contains', label: 'Contains' },
          { id: 'not_contains', label: 'Does not contain' }
        ]
      },
      {
        id: 'adset_name',
        label: 'Ad Set Name',
        type: 'STRING',
        operators: [
          { id: 'equals', label: 'Equals' },
          { id: 'not_equals', label: 'Does not equal' },
          { id: 'contains', label: 'Contains' },
          { id: 'not_contains', label: 'Does not contain' }
        ]
      }
    ]
  },
  BUSINESS_WIDE: {
    id: 'BUSINESS_WIDE',
    label: 'Business-wide',
    metrics: [
      { id: 'FIXED', label: 'Fixed Business Expense', type: 'CURRENCY' }
    ],
    filters: []
  }
};

export const COST_CATEGORIES = {
  PAYMENT_FEES: 'Payment & Checkout Fees',
  MARKETPLACE_FEES: 'Marketplace Fees',
  SHIPPING_ADDONS: 'Shipping Add-ons',
  SOFTWARE_PLATFORM: 'Software & Platforms',
  OPERATING_COSTS: 'Operating Costs',
  MARKETING: 'Marketing Costs',
  OTHER: 'Other Commercial Costs'
};

export const RULE_TYPES = {
  PERCENTAGE: 'Percentage',
  FIXED_PER_ORDER: 'Fixed Per Order',
  FIXED_RECURRING: 'Fixed Recurring',
  ONE_TIME: 'One-Time Cost'
};

/**
 * Returns dynamic list of connected provider capabilities for a tenant
 */
export async function getTenantConnectedCapabilities(tenantId) {
  const cleanTenantId = typeof tenantId === 'string' ? tenantId.trim() : '';
  if (!cleanTenantId) throw new Error('Tenant ID required');

  // Check tenant connections table & actual table data
  const connRows = await queryAllAsync(
    'SELECT provider, status, enabled FROM tenant_connections WHERE tenant_id = ?',
    [cleanTenantId]
  ).catch(() => []);

  const connectedProviders = new Set();

  for (const c of connRows) {
    const p = String(c.provider || '').toLowerCase();
    if (p === 'shopify') connectedProviders.add('SHOPIFY');
    if (p === 'shiprocket') connectedProviders.add('SHIPROCKET');
    if (p === 'lorrigo' && (['CONNECTED', 'STALE', 'SYNCING'].includes(c.status) || (c.enabled && c.status === 'ERROR'))) {
      connectedProviders.add('LORRIGO');
    }
    if (p === 'meta' || p === 'meta_ads' || p === 'facebook') connectedProviders.add('META');
  }

  // Also check if data exists in underlying tables
  if (!connectedProviders.has('SHOPIFY')) {
    const r = await queryOneAsync('SELECT 1 FROM shopify_orders WHERE tenant_id = ? LIMIT 1', [cleanTenantId]).catch(() => null);
    if (r) connectedProviders.add('SHOPIFY');
  }
  if (!connectedProviders.has('SHIPROCKET')) {
    const r = await queryOneAsync('SELECT 1 FROM shiprocket_ledger WHERE tenant_id = ? LIMIT 1', [cleanTenantId]).catch(() => null);
    if (r) connectedProviders.add('SHIPROCKET');
  }
  if (!connectedProviders.has('META')) {
    const r = await queryOneAsync('SELECT 1 FROM meta_insights WHERE tenant_id = ? LIMIT 1', [cleanTenantId]).catch(() => null);
    if (r) connectedProviders.add('META');
  }

  if (connectedProviders.has('SHIPROCKET') || connectedProviders.has('LORRIGO')) connectedProviders.add('FULFILLMENT');

  // Business-wide is always available
  connectedProviders.add('BUSINESS_WIDE');

  // Filter PROVIDER_CAPABILITIES to only connected
  const result = {};
  for (const [key, cap] of Object.entries(PROVIDER_CAPABILITIES)) {
    if (connectedProviders.has(key)) {
      result[key] = cap;
    }
  }

  return result;
}

/**
 * Generates clean, plain-English summary of what a cost rule does
 */
export function generateRuleSummary(rule) {
  if (!rule) return '';
  const ruleType = String(rule.rule_type || rule.ruleType || '').toUpperCase();
  const ratePercent = rule.ratePercent !== undefined ? rule.ratePercent : rule.rate_percent;
  const fixedAmount = rule.fixedAmount !== undefined ? rule.fixedAmount : rule.fixed_amount;
  const source = (rule.sourceProvider || rule.source_provider || 'SHOPIFY').toUpperCase();
  const basis = rule.calculationBasis || rule.calculation_basis || (ruleType === 'PERCENTAGE' ? 'SALES_AMOUNT' : 'ORDER_COUNT');
  const filters = parseFilters(rule.filters || rule.filters_json);
  const freq = rule.recurrenceFrequency || rule.recurrence_frequency || 'MONTHLY';

  if (ruleType === 'FIXED_RECURRING') {
    return `₹${Number(fixedAmount || 0).toLocaleString('en-IN')} ${freq.toLowerCase()} fixed expense`;
  }
  if (ruleType === 'ONE_TIME') {
    return `₹${Number(fixedAmount || 0).toLocaleString('en-IN')} one-time expense`;
  }

  const sourceName = source === 'BUSINESS_WIDE' ? 'Business' : PROVIDER_CAPABILITIES[source]?.label ?? 'Shopify';

  let basisName = 'sales';
  if (basis === 'ORDER_COUNT') basisName = 'orders';
  if (basis === 'SUBTOTAL_AMOUNT') basisName = 'subtotal (net of tax)';
  if (basis === 'DELIVERED_SALES') basisName = 'delivered order value';
  if (basis === 'FREIGHT_AMOUNT') basisName = 'freight';
  if (basis === 'SHIPMENT_COUNT') basisName = 'shipments';
  if (basis === 'SPEND') basisName = 'spend';
  if (basis === 'IMPRESSIONS') basisName = 'impressions';
  if (basis === 'CLICKS') basisName = 'clicks';
  if (basis === 'PURCHASES') basisName = 'purchases';

  let feeStr = '';
  if (ruleType === 'PERCENTAGE') {
    feeStr = `${ratePercent}% of ${sourceName} ${basisName}`;
  } else if (ruleType === 'FIXED_PER_ORDER') {
    const unitName = basis === 'SHIPMENT_COUNT' ? 'shipment' : (source === 'META' ? 'unit' : 'order');
    feeStr = `₹${Number(fixedAmount || 0).toLocaleString('en-IN')} for each ${sourceName} ${unitName}`;
  }

  if (!filters || filters.length === 0) {
    return feeStr;
  }

  const filterPhrases = filters.map(f => {
    let fieldLabel = f.field;
    if (f.field === 'tags') fieldLabel = 'Order Tag';
    else if (f.field === 'payment_gateway') fieldLabel = 'Payment Gateway';
    else if (f.field === 'financial_status') fieldLabel = 'Financial Status';
    else if (f.field === 'fulfillment_status') fieldLabel = 'Fulfillment Status';
    else if (f.field === 'sku') fieldLabel = 'Product SKU';
    else if (f.field === 'courier_name') fieldLabel = 'Courier Partner';
    else if (f.field === 'status') fieldLabel = 'Shipment Status';
    else if (f.field === 'payment_mode') fieldLabel = 'Payment Mode';
    else if (f.field === 'pickup_location') fieldLabel = 'Pickup Warehouse';
    else if (f.field === 'campaign_name') fieldLabel = 'Campaign Name';
    else if (f.field === 'adset_name') fieldLabel = 'Ad Set Name';

    let opLabel = 'equals';
    if (f.operator === 'not_equals') opLabel = 'does not equal';
    else if (f.operator === 'contains') opLabel = 'contains';
    else if (f.operator === 'not_contains') opLabel = 'does not contain';

    return `${fieldLabel} ${opLabel} "${f.value}"`;
  });

  const joiner = rule.matchMode === 'ANY' ? ' or ' : ' where ';
  return `${feeStr} where ${filterPhrases.join(rule.matchMode === 'ANY' ? ' or ' : ' and ')}`;
}

function parseFilters(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  try {
    return JSON.parse(input);
  } catch (e) {
    return [];
  }
}

/**
 * Normalizes rule database row into clean camelCase format
 */
export function normalizeCostRule(row) {
  if (!row) return null;
  const filters = parseFilters(row.filters_json);
  const ruleType = row.rule_type || 'PERCENTAGE';
  const category = row.category || 'PAYMENT_FEES';

  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    description: row.description || '',
    category,
    categoryLabel: COST_CATEGORIES[category] || category,
    ruleType,
    ruleTypeLabel: RULE_TYPES[ruleType] || ruleType,
    sourceProvider: row.source_provider || 'SHOPIFY',
    calculationBasis: row.calculation_basis || (ruleType === 'PERCENTAGE' ? 'SALES_AMOUNT' : 'ORDER_COUNT'),
    ratePercent: row.rate_percent !== null && row.rate_percent !== undefined ? Number(row.rate_percent) : null,
    fixedAmount: row.fixed_amount !== null && row.fixed_amount !== undefined ? Number(row.fixed_amount) : null,
    recurrenceFrequency: row.recurrence_frequency || null,
    filters,
    matchMode: row.match_mode || 'ALL',
    effectiveFrom: row.effective_from || '2024-01-01',
    effectiveUntil: row.effective_until || null,
    isActive: Boolean(row.is_active === 1 || row.is_active === true),
    summary: generateRuleSummary(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * Evaluates calendar-aware daily proration for recurring fixed costs
 */
export function calculateProratedRecurringCost({ amount, frequency = 'MONTHLY', startDate, endDate }) {
  if (!amount || amount <= 0 || !startDate || !endDate) return 0;

  const start = new Date(startDate);
  const end = new Date(endDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return 0;

  if (frequency.toUpperCase() === 'MONTHLY') {
    let totalProrated = 0;
    let curr = new Date(start);

    while (curr <= end) {
      const year = curr.getFullYear();
      const month = curr.getMonth();
      const daysInMonth = new Date(year, month + 1, 0).getDate();

      const monthStart = new Date(year, month, 1);
      const monthEnd = new Date(year, month, daysInMonth);

      const periodStartInMonth = curr > monthStart ? curr : monthStart;
      const periodEndInMonth = end < monthEnd ? end : monthEnd;

      const daysCovered = Math.round((periodEndInMonth - periodStartInMonth) / 86400000) + 1;
      const portion = (daysCovered / daysInMonth) * amount;
      totalProrated += portion;

      curr = new Date(year, month + 1, 1);
    }

    return Number(totalProrated.toFixed(2));
  }

  const days = Math.round((end - start) / 86400000) + 1;
  if (frequency.toUpperCase() === 'WEEKLY') {
    return Number(((amount / 7) * days).toFixed(2));
  }
  if (frequency.toUpperCase() === 'YEARLY') {
    return Number(((amount / 365) * days).toFixed(2));
  }

  return Number(amount.toFixed(2));
}

/**
 * Live preview evaluator for a proposed or existing cost rule against local database
 */
export async function previewCostRule({ tenantId, rule, dateFrom, dateTo }) {
  const cleanTenantId = typeof tenantId === 'string' ? tenantId.trim() : '';
  if (!cleanTenantId) throw new Error('Tenant ID required');
  const source = (rule.sourceProvider || rule.source_provider || 'SHOPIFY').toUpperCase();
  const ruleType = (rule.ruleType || rule.rule_type || 'PERCENTAGE').toUpperCase();
  const basis = rule.calculationBasis || rule.calculation_basis || (ruleType === 'PERCENTAGE' ? 'SALES_AMOUNT' : 'ORDER_COUNT');
  const ratePercent = parseFloat(rule.ratePercent !== undefined ? rule.ratePercent : rule.rate_percent) || 0;
  const fixedAmount = parseFloat(rule.fixedAmount !== undefined ? rule.fixedAmount : rule.fixed_amount) || 0;
  const rawFilters = parseFilters(rule.filters || rule.filters_json);
  const matchMode = (rule.matchMode || rule.match_mode || 'ALL').toUpperCase();

  // Resolve 30-day default window if not provided
  let startStr = dateFrom;
  let endStr = dateTo;
  if (!startStr || !endStr) {
    const now = new Date();
    endStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
    const startObj = new Date(now.getTime() - 29 * 86400000);
    startStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(startObj);
  }

  if (basis === 'DELIVERED_SALES') {
    return {
      success: true,
      ruleType,
      dateRange: { start: startStr, end: endStr },
      rateDisplay: `${ratePercent}%`,
      estimatedCost: null,
      summary: generateRuleSummary(rule),
      note: 'Delivered order value depends on delivery outcomes, so this cost is calculated in the P&L (Projected and Live Actuals) rather than previewed here. It applies only with category Marketing Costs and no filters.'
    };
  }

  // Case 1: Fixed Recurring Cost
  if (ruleType === 'FIXED_RECURRING') {
    const proratedCost = calculateProratedRecurringCost({
      amount: fixedAmount,
      frequency: rule.recurrenceFrequency || rule.recurrence_frequency || 'MONTHLY',
      startDate: startStr,
      endDate: endStr
    });

    return {
      success: true,
      ruleType,
      dateRange: { start: startStr, end: endStr },
      matchingOrders: 0,
      matchingSales: 0,
      rateDisplay: `₹${fixedAmount.toLocaleString('en-IN')}/month`,
      estimatedCost: proratedCost,
      summary: generateRuleSummary(rule),
      note: `Prorated across ${startStr} to ${endStr}`
    };
  }

  // Case 2: One-Time Cost
  if (ruleType === 'ONE_TIME') {
    const effDate = rule.effectiveFrom || rule.effective_from || startStr;
    const inRange = effDate >= startStr && effDate <= endStr;
    const cost = inRange ? fixedAmount : 0;

    return {
      success: true,
      ruleType,
      dateRange: { start: startStr, end: endStr },
      matchingOrders: inRange ? 1 : 0,
      matchingSales: 0,
      rateDisplay: `₹${fixedAmount.toLocaleString('en-IN')} one-time`,
      estimatedCost: cost,
      summary: generateRuleSummary(rule),
      note: inRange ? `Applies on ${effDate}` : `Outside selected date range (${effDate})`
    };
  }

  // Case 3: Shopify Orders
  if (source === 'SHOPIFY') {
    const sql = `SELECT shopify_order_id, date, total_gmv, subtotal_price, payment_gateway, sku, tags, financial_status, fulfillment_status FROM shopify_orders WHERE tenant_id = ? AND date >= ? AND date <= ?`;
    const params = [cleanTenantId, startStr, endStr];

    const rows = await queryAllAsync(sql, params).catch(() => []);
    
    // Evaluate filters directly against source fields
    const matchingRows = rows.filter(row => evaluateShopifyOrderFilters(row, rawFilters, matchMode));

    // Aggregate distinct orders and GMV
    const distinctOrderIds = new Set();
    let matchingSales = 0;
    let matchingSubtotal = 0;

    for (const r of matchingRows) {
      if (!distinctOrderIds.has(r.shopify_order_id)) {
        distinctOrderIds.add(r.shopify_order_id);
        matchingSales += Number(r.total_gmv || 0);
        matchingSubtotal += Number(r.subtotal_price || 0);
      }
    }

    const matchingOrdersCount = distinctOrderIds.size;
    let estimatedCost = 0;

    if (ruleType === 'PERCENTAGE') {
      const monetaryBasis = basis === 'SUBTOTAL_AMOUNT' ? matchingSubtotal : matchingSales;
      estimatedCost = Number(((ratePercent / 100) * monetaryBasis).toFixed(2));
    } else if (ruleType === 'FIXED_PER_ORDER') {
      estimatedCost = Number((matchingOrdersCount * fixedAmount).toFixed(2));
    }

    return {
      success: true,
      ruleType,
      dateRange: { start: startStr, end: endStr },
      matchingOrders: matchingOrdersCount,
      matchingSales: Number(matchingSales.toFixed(2)),
      matchingSubtotal: Number(matchingSubtotal.toFixed(2)),
      rateDisplay: ruleType === 'PERCENTAGE' ? `${ratePercent}%` : `₹${fixedAmount}/order`,
      estimatedCost,
      summary: generateRuleSummary(rule),
      sampleCount: matchingRows.length
    };
  }

  const scopedFulfillment = PROVIDER_CAPABILITIES[source]?.fulfillmentProvider;
  if (scopedFulfillment) {
    return previewScopedFulfillmentRule({
      tenantId: cleanTenantId, capability: PROVIDER_CAPABILITIES[source], rule, ruleType, basis,
      fixedAmount, ratePercent, filters: rawFilters, matchMode, startStr, endStr
    });
  }

  // Case 4: Shiprocket Shipments
  if (source === 'SHIPROCKET') {
    const sql = `SELECT awb_code, order_id, order_date, payment_mode, courier_name, status, pickup_location, total_deductions FROM shiprocket_ledger WHERE tenant_id = ? AND order_date >= ? AND order_date <= ?`;
    const params = [cleanTenantId, startStr, endStr];

    const rows = await queryAllAsync(sql, params).catch(() => []);
    const matchingRows = rows.filter(row => evaluateShiprocketFilters(row, rawFilters, matchMode));

    const distinctAwbs = new Set(matchingRows.map(r => r.awb_code));
    const matchingShipmentCount = distinctAwbs.size;
    let totalFreight = 0;
    for (const r of matchingRows) {
      totalFreight += Number(r.total_deductions || 0);
    }

    let estimatedCost = 0;
    if (ruleType === 'PERCENTAGE') {
      estimatedCost = Number(((ratePercent / 100) * totalFreight).toFixed(2));
    } else if (ruleType === 'FIXED_PER_ORDER') {
      estimatedCost = Number((matchingShipmentCount * fixedAmount).toFixed(2));
    }

    return {
      success: true,
      ruleType,
      dateRange: { start: startStr, end: endStr },
      matchingOrders: matchingShipmentCount,
      matchingSales: Number(totalFreight.toFixed(2)),
      rateDisplay: ruleType === 'PERCENTAGE' ? `${ratePercent}%` : `₹${fixedAmount}/shipment`,
      estimatedCost,
      summary: generateRuleSummary(rule)
    };
  }

  // Case 5: Meta Ads
  if (source === 'META') {
    const sql = `SELECT id, date, campaign_name, adset_name, spend_base, impressions, clicks, purchases FROM meta_insights WHERE tenant_id = ? AND date >= ? AND date <= ?`;
    const params = [cleanTenantId, startStr, endStr];

    const rows = await queryAllAsync(sql, params).catch(() => []);
    const matchingRows = rows.filter(row => evaluateMetaFilters(row, rawFilters, matchMode));

    let totalSpend = 0;
    let totalImpressions = 0;
    let totalClicks = 0;
    let totalPurchases = 0;

    for (const r of matchingRows) {
      totalSpend += Number(r.spend_base || 0);
      totalImpressions += Number(r.impressions || 0);
      totalClicks += Number(r.clicks || 0);
      totalPurchases += Number(r.purchases || 0);
    }

    let estimatedCost = 0;
    let matchingBasisValue = totalSpend;

    if (basis === 'IMPRESSIONS') matchingBasisValue = totalImpressions;
    else if (basis === 'CLICKS') matchingBasisValue = totalClicks;
    else if (basis === 'PURCHASES') matchingBasisValue = totalPurchases;

    if (ruleType === 'PERCENTAGE') {
      estimatedCost = Number(((ratePercent / 100) * matchingBasisValue).toFixed(2));
    } else if (ruleType === 'FIXED_PER_ORDER') {
      estimatedCost = Number((matchingBasisValue * fixedAmount).toFixed(2));
    }

    return {
      success: true,
      ruleType,
      dateRange: { start: startStr, end: endStr },
      matchingOrders: matchingRows.length,
      matchingSales: Number(totalSpend.toFixed(2)),
      impressions: totalImpressions,
      clicks: totalClicks,
      purchases: totalPurchases,
      rateDisplay: ruleType === 'PERCENTAGE' ? `${ratePercent}%` : `₹${fixedAmount}/unit`,
      estimatedCost,
      summary: generateRuleSummary(rule)
    };
  }

  return {
    success: true,
    matchingOrders: 0,
    matchingSales: 0,
    estimatedCost: 0,
    summary: generateRuleSummary(rule)
  };
}

async function previewScopedFulfillmentRule({
  tenantId, capability, rule, ruleType, basis, fixedAmount, ratePercent, filters, matchMode, startStr, endStr
}) {
  const perShipment = ruleType === 'FIXED_PER_ORDER' && basis === 'SHIPMENT_COUNT';
  const percentFreight = ruleType === 'PERCENTAGE' && basis === 'FREIGHT_AMOUNT';
  const validFilters = Array.isArray(filters) && filters.every(filter => {
    const spec = capability.filters.find(item => item.id === filter?.field);
    return spec?.operators.some(operator => operator.id === filter.operator)
      && String(filter.value ?? '').trim() !== '';
  });
  const preview = {
    success: true,
    ruleType,
    dateRange: { start: startStr, end: endStr },
    matchingOrders: null,
    matchingSales: null,
    estimatedCost: null,
    rateDisplay: perShipment ? `₹${fixedAmount}/shipment` : `${ratePercent}%`,
    summary: generateRuleSummary(rule)
  };
  if ((!perShipment && !percentFreight) || !validFilters) return { ...preview, note: 'Choose a supported rule basis and filter values.' };

  const activity = await readFulfillmentActivity({
    tenantId, provider: capability.fulfillmentProvider, startDate: startStr, endDate: endStr
  });
  if (!activity.coverage.length || activity.coverage.some(source => !source.available)) {
    return { ...preview, note: 'Fulfillment data is unavailable or incomplete for this period.' };
  }

  const { packages } = reconcileFulfillmentActivity(activity.records, activity.commerceRows, activity.filters);
  const matches = [];
  for (const parcel of packages) {
    if (!parcel.awb) continue;
    const match = matchFulfillmentRuleFilters(parcel, filters, matchMode);
    if (match === null) return { ...preview, note: 'Some parcels lack the fields required by this filter.' };
    if (match) matches.push(parcel);
  }
  const matchingOrders = matches.length;
  const freightKnown = !hasIncompleteFreightCoverage(activity.coverage)
    && matches.every(parcel => !parcel.needsProviderFreight && Number.isFinite(parcel.ledgerFreight));
  const matchingSales = freightKnown ? Number(matches.reduce((sum, parcel) => sum + parcel.ledgerFreight, 0).toFixed(2)) : null;
  const amount = perShipment ? matchingOrders * fixedAmount : matchingSales == null ? null : matchingSales * ratePercent / 100;
  return {
    ...preview,
    matchingOrders,
    matchingSales,
    estimatedCost: amount == null ? null : Number(amount.toFixed(2)),
    note: !perShipment && !freightKnown ? 'Verified courier charges are unavailable for this period.' : null
  };
}

function matchFulfillmentRuleFilters(parcel, filters, matchMode) {
  if (!filters.length) return true;
  const row = {
    courier_name: parcel.courier,
    status: parcel.status === 'UNKNOWN' ? null : parcel.status,
    payment_mode: parcel.payment
  };
  const decisions = filters.map(filter => row[filter.field] ? evaluateShiprocketFilters(row, [filter]) : null);
  if (matchMode === 'ANY') return decisions.includes(true) ? true : decisions.includes(null) ? null : false;
  return decisions.includes(false) ? false : decisions.includes(null) ? null : true;
}

/**
 * Filter evaluation for Shopify orders
 */
function evaluateShopifyOrderFilters(order, filters, matchMode = 'ALL') {
  if (!filters || filters.length === 0) return true;

  const results = filters.map(f => {
    const field = f.field;
    const op = (f.operator || 'contains').toLowerCase();
    const targetVal = String(f.value || '').toLowerCase().trim();

    if (field === 'tags' || field === 'tag') {
      const rawTags = String(order.tags || '');
      const tagTokens = rawTags.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);

      if (op === 'contains') {
        return tagTokens.some(t => t.includes(targetVal)) || rawTags.toLowerCase().includes(targetVal);
      }
      if (op === 'not_contains') {
        return !tagTokens.some(t => t.includes(targetVal)) && !rawTags.toLowerCase().includes(targetVal);
      }
      if (op === 'equals') {
        return tagTokens.includes(targetVal);
      }
      if (op === 'not_equals') {
        return !tagTokens.includes(targetVal);
      }
      return false;
    }

    if (field === 'payment_gateway') {
      const gw = String(order.payment_gateway || '').toLowerCase();
      if (op === 'equals') return gw === targetVal;
      if (op === 'not_equals') return gw !== targetVal;
      if (op === 'contains') return gw.includes(targetVal);
      if (op === 'not_contains') return !gw.includes(targetVal);
      return false;
    }

    if (field === 'financial_status') {
      const fs = String(order.financial_status || '').toLowerCase();
      if (op === 'equals') return fs === targetVal;
      if (op === 'not_equals') return fs !== targetVal;
      return false;
    }

    if (field === 'fulfillment_status') {
      const ffs = String(order.fulfillment_status || '').toLowerCase();
      if (op === 'equals') return ffs === targetVal;
      if (op === 'not_equals') return ffs !== targetVal;
      return false;
    }

    if (field === 'sku') {
      const sku = String(order.sku || '').toLowerCase();
      if (op === 'equals') return sku === targetVal;
      if (op === 'not_equals') return sku !== targetVal;
      if (op === 'contains') return sku.includes(targetVal);
      if (op === 'not_contains') return !sku.includes(targetVal);
      return false;
    }

    return true;
  });

  return matchMode === 'ANY' ? results.some(Boolean) : results.every(Boolean);
}

/**
 * Filter evaluation for Shiprocket shipments
 */
function evaluateShiprocketFilters(row, filters, matchMode = 'ALL') {
  if (!filters || filters.length === 0) return true;

  const results = filters.map(f => {
    const field = f.field;
    const op = (f.operator || 'equals').toLowerCase();
    const targetVal = String(f.value || '').toLowerCase().trim();

    if (field === 'courier_name') {
      const val = String(row.courier_name || '').toLowerCase();
      if (op === 'equals') return val === targetVal;
      if (op === 'not_equals') return val !== targetVal;
      if (op === 'contains') return val.includes(targetVal);
      if (op === 'not_contains') return !val.includes(targetVal);
      return false;
    }

    if (field === 'status') {
      const val = String(row.status || '').toLowerCase();
      if (op === 'equals') return val === targetVal;
      if (op === 'not_equals') return val !== targetVal;
      return false;
    }

    if (field === 'payment_mode') {
      const val = String(row.payment_mode || '').toLowerCase();
      if (op === 'equals') return val === targetVal;
      if (op === 'not_equals') return val !== targetVal;
      return false;
    }

    if (field === 'pickup_location') {
      const val = String(row.pickup_location || '').toLowerCase();
      if (op === 'equals') return val === targetVal;
      if (op === 'not_equals') return val !== targetVal;
      if (op === 'contains') return val.includes(targetVal);
      if (op === 'not_contains') return !val.includes(targetVal);
      return false;
    }

    return true;
  });

  return matchMode === 'ANY' ? results.some(Boolean) : results.every(Boolean);
}

/**
 * Filter evaluation for Meta Ads insights
 */
function evaluateMetaFilters(row, filters, matchMode = 'ALL') {
  if (!filters || filters.length === 0) return true;

  const results = filters.map(f => {
    const field = f.field;
    const op = (f.operator || 'contains').toLowerCase();
    const targetVal = String(f.value || '').toLowerCase().trim();

    if (field === 'campaign_name') {
      const val = String(row.campaign_name || '').toLowerCase();
      if (op === 'equals') return val === targetVal;
      if (op === 'not_equals') return val !== targetVal;
      if (op === 'contains') return val.includes(targetVal);
      if (op === 'not_contains') return !val.includes(targetVal);
      return false;
    }

    if (field === 'adset_name') {
      const val = String(row.adset_name || '').toLowerCase();
      if (op === 'equals') return val === targetVal;
      if (op === 'not_equals') return val !== targetVal;
      if (op === 'contains') return val.includes(targetVal);
      if (op === 'not_contains') return !val.includes(targetVal);
      return false;
    }

    return true;
  });

  return matchMode === 'ANY' ? results.some(Boolean) : results.every(Boolean);
}

/**
 * Evaluates whether two active rules could apply to the same orders
 */
export function detectRuleOverlaps(rules = []) {
  const activeRules = rules.filter(r => r.isActive);
  const warnings = [];

  for (let i = 0; i < activeRules.length; i++) {
    for (let j = i + 1; j < activeRules.length; j++) {
      const r1 = activeRules[i];
      const r2 = activeRules[j];

      if (r1.sourceProvider === r2.sourceProvider && r1.category === r2.category) {
        warnings.push({
          ruleIdA: r1.id,
          ruleNameA: r1.name,
          ruleIdB: r2.id,
          ruleNameB: r2.name,
          message: `Orders matching "${r1.name}" (${r1.summary}) may also be charged by "${r2.name}" (${r2.summary}). Both will apply independently.`
        });
      }
    }
  }

  return warnings;
}

/**
 * Ensures default canonical cost rules exist for a tenant and migrates legacy filter formats
 */
export async function ensureDefaultCostRules(tenantId, options = {}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) return [];
  const cleanTenantId = tenantId.trim();

  if (options.force) {
    // Force re-seed: remove old rules and clear seeded setting flag
    await runAsync('DELETE FROM financial_cost_rules WHERE tenant_id = ?', [cleanTenantId]).catch(() => {});
  }

  const existing = await queryAllAsync(
    'SELECT * FROM financial_cost_rules WHERE tenant_id = ? ORDER BY created_at ASC',
    [cleanTenantId]
  ).catch(() => []);

  // Check if cost rules have already been initialized/seeded for this tenant
  const seedKey = `${cleanTenantId}:cost_rules_seeded`;
  const seedSetting = await queryOneAsync(
    'SELECT value FROM settings WHERE key = ?',
    [seedKey]
  ).catch(() => null);

  if (!options.force && seedSetting && seedSetting.value === 'true') {
    // Tenant rules have already been initialized; user changes/deletions must be respected
    return existing.map(normalizeCostRule);
  }

  if (!options.force && existing.length > 0) {
    // Existing rules found: mark tenant as seeded so subsequent deletions persist
    await runAsync(
      `INSERT INTO settings (key, value) VALUES (?, 'true')
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [seedKey]
    ).catch(() => {});

    // Check if any rule needs migration from legacy payment_type to direct tag rule
    for (const r of existing) {
      const filters = parseFilters(r.filters_json);
      let needsUpdate = false;
      const updatedFilters = filters.map(f => {
        if (f.field === 'payment_type') {
          needsUpdate = true;
          if (String(f.value).toLowerCase() === 'prepaid') {
            return { field: 'tags', operator: 'not_contains', value: 'COD' };
          }
          if (String(f.value).toLowerCase() === 'cod') {
            return { field: 'tags', operator: 'contains', value: 'COD' };
          }
        }
        return f;
      });

      if (needsUpdate) {
        const nowIso = new Date().toISOString();
        await runAsync(
          'UPDATE financial_cost_rules SET filters_json = ?, updated_at = ? WHERE id = ?',
          [JSON.stringify(updatedFilters), nowIso, r.id]
        );
      }
    }

    const reloaded = await queryAllAsync(
      'SELECT * FROM financial_cost_rules WHERE tenant_id = ? ORDER BY created_at ASC',
      [cleanTenantId]
    ).catch(() => []);
    return reloaded.map(normalizeCostRule);
  }

  console.log(`[CostRuleEngine] Seeding initial standard cost rules for tenant: ${cleanTenantId}...`);
  const nowIso = new Date().toISOString();

  // Rule 1: Payment Gateway Fee (2% on Shopify orders where tag does not contain COD)
  const rule1Id = `rule_${cleanTenantId}_pg_prepaid`;
  const rule1Filters = JSON.stringify([{ field: 'tags', operator: 'not_contains', value: 'COD' }]);
  await runAsync(
    `INSERT INTO financial_cost_rules 
      (id, tenant_id, name, description, category, rule_type, source_provider, calculation_basis, rate_percent, fixed_amount, recurrence_frequency, filters_json, match_mode, effective_from, is_active, created_at, updated_at)
     VALUES (?, ?, 'Payment Gateway Fee', 'Standard payment processing fee on prepaid orders', 'PAYMENT_FEES', 'PERCENTAGE', 'SHOPIFY', 'SALES_AMOUNT', 2.0, NULL, NULL, ?, 'ALL', '2024-01-01', TRUE, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
    [rule1Id, cleanTenantId, rule1Filters, nowIso, nowIso]
  ).catch(err => console.warn('Rule 1 seed error:', err.message));

  // Rule 2: Magic Checkout Fee (0.65% on Shopify orders where tag contains Magic)
  const rule2Id = `rule_${cleanTenantId}_magic_checkout`;
  const rule2Filters = JSON.stringify([{ field: 'tags', operator: 'contains', value: 'Magic' }]);
  await runAsync(
    `INSERT INTO financial_cost_rules 
      (id, tenant_id, name, description, category, rule_type, source_provider, calculation_basis, rate_percent, fixed_amount, recurrence_frequency, filters_json, match_mode, effective_from, is_active, created_at, updated_at)
     VALUES (?, ?, 'Magic Checkout Fee', 'Fast checkout facilitation fee on Magic tagged orders', 'PAYMENT_FEES', 'PERCENTAGE', 'SHOPIFY', 'SALES_AMOUNT', 0.65, NULL, NULL, ?, 'ALL', '2024-01-01', TRUE, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
    [rule2Id, cleanTenantId, rule2Filters, nowIso, nowIso]
  ).catch(err => console.warn('Rule 2 seed error:', err.message));

  // Mark tenant as seeded in settings
  await runAsync(
    `INSERT INTO settings (key, value) VALUES (?, 'true')
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [seedKey]
  ).catch(() => {});

  const seeded = await queryAllAsync(
    'SELECT * FROM financial_cost_rules WHERE tenant_id = ? ORDER BY created_at ASC',
    [cleanTenantId]
  ).catch(() => []);

  return seeded.map(normalizeCostRule);
}

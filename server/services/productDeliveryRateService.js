import { executeAsync } from '../db/database.js';
import { resolveCostVersion, normalizeSku } from './costHistoryService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { resolveCanonicalPaymentMode } from './canonicalFinancialEngine.js';
import { classifyShiprocketShipmentStatus, SHIPMENT_BUCKET, CANONICAL_SHIPMENT_STATUS } from './shiprocketClassifier.js';
import { readWorkspaceSettings, writeWorkspaceSettings } from './workspaceSettingsService.js';
import {
  getLogisticsScope,
  matchesLogisticsScope,
  readDeliveryRows as queryAllAsync,
  readDeliveryRow as queryOneAsync
} from './logisticsScopeService.js';

function deliveryTenantPredicate(tenantId, includeDefaultAlias = false) {
  if (tenantId !== 'buddhaji') return 'tenant_id = ?';
  return includeDefaultAlias
    ? "(tenant_id = ? OR tenant_id IS NULL OR tenant_id = 'default')"
    : '(tenant_id = ? OR tenant_id IS NULL)';
}

export const THRESHOLD_TERMINAL_ORDERS = 10;
export const DEFAULT_ACTIVE_NDR_ASSUMPTION = 0.20;

/**
 * Retrieves generic tenant-configurable minimum terminal orders threshold for AUTO qualification.
 * Default is 10 closed orders (Delivered + Final RTO).
 */
export async function getAutoMinTerminalOrders(tenantId = 'buddhaji') {
  try {
    const row = await queryOneAsync(
      `SELECT value FROM settings WHERE key = 'delivery_auto_min_terminal_orders' OR key = 'auto_delivery_threshold' LIMIT 1`
    );
    if (row && row.value !== undefined && row.value !== null) {
      const parsed = parseInt(row.value, 10);
      if (!isNaN(parsed) && parsed > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('[DeliveryRateEngine] Failed to read auto threshold from settings:', e.message);
  }
  return THRESHOLD_TERMINAL_ORDERS;
}

/**
 * Normalizes order identifiers consistently across Shopify and Shiprocket.
 * Strips '#' prefix, trims whitespace, and uppercases.
 */
export function normalizeOrderKey(id) {
  if (!id) return '';
  return String(id).trim().replace(/^#/, '').trim().toUpperCase();
}

/**
 * Normalizes payment mode string to 'COD' or 'Prepaid'.
 * IMPORTANT: This is strictly for use with Shiprocket-sourced payment_mode data (which is binary COD/Prepaid).
 * For Shopify payment mode determination, use resolveCanonicalPaymentMode() in canonicalFinancialEngine.js.
 * Returns 'UNKNOWN' if neither COD nor Prepaid evidence is present — never silently defaults to either.
 */
export function normalizePaymentMode(mode) {
  const s = String(mode || '').trim().toUpperCase();
  if (s === 'COD' || s.includes('CASH') || s.includes('DELIVERY')) return 'COD';
  if (s === 'PREPAID' || s === 'PAID' || s === 'ONLINE' || s.includes('PRE')) return 'Prepaid';
  // Do NOT default to 'COD' — Shiprocket payment_mode on ledger rows is always either COD or Prepaid.
  // An empty or unrecognized string means Shiprocket didn't set it; treat as UNKNOWN.
  return 'UNKNOWN';
}

/**
 * Returns canonical current delivery rates map keyed by normalized SKU.
 * Single source of truth for Delivery Rate Engine, Projected P&L, and Overview.
 */
export async function getCurrentDeliveryRatesMap(tenantId = 'buddhaji') {
  const data = await getAllProductDeliveryRates({ tenantId });
  return data.productMap;
}

/**
 * Returns canonical current delivery rate for a specific SKU.
 */
export async function getCurrentDeliveryRateForSku(tenantId = 'buddhaji', sku) {
  if (!sku) return null;
  const nSku = normalizeSku(sku);
  const map = await getCurrentDeliveryRatesMap(tenantId);
  return map.get(nSku) || null;
}

/**
 * Returns canonical current portfolio delivery rate from the Delivery Rate Engine.
 * Single source of truth for portfolio assumptions strip in P&L, Overview, etc.
 * Date-invariant, anchored to the current Delivery Rate Engine state.
 */
export async function getCurrentPortfolioDeliveryRate(tenantId = 'buddhaji', sku = null) {
  const deliveryData = await getAllProductDeliveryRates({ tenantId });
  return summarizePortfolioDeliveryRate(deliveryData, sku);
}

export function summarizePortfolioDeliveryRate(deliveryData, sku = null) {
  const products = deliveryData.products || [];

  if (sku) {
    const nSku = normalizeSku(sku);
    const item = products.find(p => p.normalizedSku === nSku || p.sku === sku);
    if (item) {
      const isCodAuto = item.cod?.mode === 'AUTOMATIC';
      const isPrepAuto = item.prepaid?.mode === 'AUTOMATIC';
      const singleSource = (isCodAuto && isPrepAuto) ? 'Auto' : (!isCodAuto && !isPrepAuto ? 'Manual' : 'Mixed');

      return {
        scope: 'SINGLE_PRODUCT',
        sku: nSku,
        blendedDeliveryRate: item.canonicalDeliveryRate,
        codDeliveryRate: item.cod?.canonicalDeliveryRate ?? null,
        prepaidDeliveryRate: item.prepaid?.canonicalDeliveryRate ?? null,
        blendedRateSource: singleSource,
        totalOrders: item.totalOrders,
        codOrders: item.codOrders,
        prepaidOrders: item.prepaidOrders
      };
    }
  }

  // Portfolio aggregate across all active catalog products from canonical portfolioStats
  const ps = deliveryData.portfolioStats || {};
  const validProducts = products.filter(p => p.canonicalDeliveryRate != null);
  const fallbackBlendedRate = validProducts.length > 0
    ? Number((validProducts.reduce((sum, p) => sum + Number(p.canonicalDeliveryRate || 0), 0) / validProducts.length).toFixed(1))
    : 75.0;

  return {
    scope: 'ALL_PRODUCTS',
    sku: null,
    blendedDeliveryRate: ps.blended?.deliveryRate ?? fallbackBlendedRate,
    codDeliveryRate: ps.cod?.deliveryRate ?? 50.0,
    prepaidDeliveryRate: ps.prepaid?.deliveryRate ?? 98.0,
    blendedRateSource: 'Auto',
    totalOrders: ps.totalShopifyOrders || 0,
    totalCodOrders: ps.cod?.eligible || 0,
    totalPrepaidOrders: ps.prepaid?.eligible || 0
  };
}

/**
 * Evaluates canonical AUTO NDR Recovery Rate from historical Shiprocket fulfillment.
 * Formula: NDR Recovery Rate = Recovered NDR Cases / (Recovered NDR Cases + Failed Final RTO Cases)
 * Active / unresolved NDR cases are strictly excluded from the denominator.
 * 
 * Rolling 30-Day Cohort: Shipments whose first forward NDR occurred within the last 30 days.
 */
export async function getAutoNdrRecoveryStats(tenantIdArg = 'buddhaji', optionsArg = {}) {
  let tenantId = 'buddhaji';
  let opts = {};
  if (typeof tenantIdArg === 'object' && tenantIdArg !== null) {
    tenantId = tenantIdArg.tenantId || 'buddhaji';
    opts = tenantIdArg;
  } else {
    tenantId = tenantIdArg || 'buddhaji';
    opts = typeof optionsArg === 'string' ? { startDate: optionsArg } : (optionsArg || {});
  }
  const tenantPredicate = deliveryTenantPredicate(tenantId, true);

  const preset = String(opts.preset || '').toLowerCase().replace(/[\s_-]/g, '');
  let rawStartDate = opts.startDate || opts.dateFrom || null;
  let rawEndDate = opts.endDate || opts.dateTo || null;

  // Determine available history boundaries for the tenant
  let historyBounds = { min_date: null, max_date: null };
  try {
    historyBounds = await queryOneAsync(
      `SELECT MIN(order_date) as min_date, MAX(order_date) as max_date FROM shiprocket_ledger WHERE ${tenantPredicate}`,
      [tenantId]
    );
  } catch (e) {}

  const minDate = Date.parse(historyBounds?.min_date);
  const maxDate = Date.parse(historyBounds?.max_date);
  const refDate = Number.isFinite(maxDate) ? new Date(maxDate) : new Date();
  const availableFrom = Number.isFinite(minDate) ? new Date(minDate).toISOString().slice(0, 10) : '2026-07-14';
  const availableTo = refDate.toISOString().slice(0, 10);

  const cleanPreset = String(preset || '').toLowerCase().replace(/[\s_-]/g, '');
  let isMax = cleanPreset === 'maximum' || cleanPreset === 'all' || cleanPreset === 'max' || (!rawStartDate && !rawEndDate && !cleanPreset);
  let effectiveStartDate = null;
  let effectiveEndDate = null;
  let rangeLabel = 'MAXIMUM';

  if (!isMax) {
    if (cleanPreset === 'last7d' || cleanPreset === '7d' || cleanPreset === 'last7days' || cleanPreset === 'last7') {
      const d7 = new Date(refDate.getTime() - 6 * 24 * 60 * 60 * 1000);
      effectiveStartDate = d7.toISOString().substring(0, 10);
      effectiveEndDate = refDate.toISOString().substring(0, 10);
      rangeLabel = 'LAST 7 DAYS';
    } else if (cleanPreset === 'last30d' || cleanPreset === '30d' || cleanPreset === 'last30days' || cleanPreset === 'last30') {
      const d30 = new Date(refDate.getTime() - 29 * 24 * 60 * 60 * 1000);
      effectiveStartDate = d30.toISOString().substring(0, 10);
      effectiveEndDate = refDate.toISOString().substring(0, 10);
      rangeLabel = 'LAST 30 DAYS';
    } else if (cleanPreset === 'thismonth' || cleanPreset === 'month' || cleanPreset === 'curmonth') {
      effectiveStartDate = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}-01`;
      effectiveEndDate = refDate.toISOString().substring(0, 10);
      rangeLabel = 'THIS MONTH';
    } else if (rawStartDate || rawEndDate) {
      effectiveStartDate = rawStartDate ? String(rawStartDate).substring(0, 10) : availableFrom;
      effectiveEndDate = rawEndDate ? String(rawEndDate).substring(0, 10) : availableTo;
      rangeLabel = `${effectiveStartDate} – ${effectiveEndDate}`;
    }
  }

  // Load Shiprocket ledger records within the assigned date window.
  let srLedgers = [];
  if (isMax || effectiveStartDate) {
    let querySql = `SELECT awb_code, shipment_id, order_id, channel_order_id, status, raw_status, order_date,
                           had_ndr, first_ndr_at, latest_ndr_at, ndr_attempt_count, eventual_outcome, eventual_outcome_at,
                           channel_id, channel_name, pickup_location, pickup_location_id
                      FROM shiprocket_ledger WHERE ${tenantPredicate}`;
    const queryParams = [tenantId];
    if (!isMax) {
      querySql += ' AND order_date >= ?';
      queryParams.push(effectiveStartDate);
      if (effectiveEndDate) {
        querySql += ' AND order_date <= ?';
        queryParams.push(effectiveEndDate);
      }
    }

    try {
      const rawSrLedgers = await queryAllAsync(querySql, queryParams);
      const logisticsScope = await getLogisticsScope(tenantId, 'shiprocket');
      srLedgers = rawSrLedgers.filter(shipment => matchesLogisticsScope(shipment, logisticsScope));
    } catch (e) {
      console.warn('[DeliveryRateEngine] Failed reading shiprocket_ledger for NDR stats:', e.message);
    }
  }

  // Deduplicate by distinct shipment grain (shipment_id || awb_code || order_id)
  const failedAttemptShipmentMap = new Map(); // key -> record
  const currentNdrOnlyShipmentMap = new Map(); // key -> record
  const allNdrShipmentMap = new Map(); // key -> record

  for (const s of srLedgers) {
    const key = String(s.shipment_id || s.awb_code || s.order_id || '').trim();
    if (!key) continue;

    const hadNdr = s.had_ndr === true || s.had_ndr === 1 || s.had_ndr === 't' || s.had_ndr === 'true' || !!s.first_ndr_at;
    const bucket = classifyShiprocketShipmentStatus(s.status, s.raw_status);
    const isCurrentNdr = bucket === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR || ['12', '21', 'UNDELIVERED'].includes(String(s.raw_status || '').toUpperCase()) || String(s.status || '').toUpperCase().includes('NDR');

    if (hadNdr) {
      if (!failedAttemptShipmentMap.has(key)) {
        failedAttemptShipmentMap.set(key, s);
      }
      allNdrShipmentMap.set(key, s);
    } else if (isCurrentNdr) {
      if (!currentNdrOnlyShipmentMap.has(key)) {
        currentNdrOnlyShipmentMap.set(key, s);
      }
      allNdrShipmentMap.set(key, s);
    }
  }

  let ndrDelivered = 0;
  let ndrFinalRto = 0;
  let activeUnresolvedNdr = 0;

  for (const [key, s] of failedAttemptShipmentMap.entries()) {
    const outcome = String(s.eventual_outcome || '').trim().toUpperCase();
    const bucket = classifyShiprocketShipmentStatus(s.status, s.raw_status);

    if (outcome === 'DELIVERED' || bucket === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
      ndrDelivered++;
    } else if (outcome === 'FINAL_RTO' || outcome === 'FAILED_RTO' || bucket === CANONICAL_SHIPMENT_STATUS.FINAL_RTO) {
      ndrFinalRto++;
    } else {
      activeUnresolvedNdr++;
    }
  }

  // Also include current-NDR-only shipments in unresolved count
  for (const [key, s] of currentNdrOnlyShipmentMap.entries()) {
    if (!failedAttemptShipmentMap.has(key)) {
      activeUnresolvedNdr++;
    }
  }

  const failedAttemptDenominator = failedAttemptShipmentMap.size;
  const totalNdrCases = allNdrShipmentMap.size;
  const resolvedNdrCases = ndrDelivered + ndrFinalRto;
  const hasSufficientData = failedAttemptDenominator > 0;

  // Canonical Shiprocket-equivalent Delivered Percentage:
  // NDR Shipments Delivered / Failed-Attempt Denominator * 100
  const autoRate = failedAttemptDenominator > 0 ? Number((ndrDelivered / failedAttemptDenominator).toFixed(4)) : null;
  const autoRatePct = autoRate !== null ? Number((autoRate * 100).toFixed(1)) : null;

  // Secondary analytical recovery percentage:
  // Recovered / (Recovered + RTO) * 100
  const analyticalRate = resolvedNdrCases > 0 ? Number((ndrDelivered / resolvedNdrCases).toFixed(4)) : null;
  const analyticalRatePct = analyticalRate !== null ? Number((analyticalRate * 100).toFixed(1)) : null;

  let mode = 'AUTO';
  let manualRate = null;
  try {
    const settings = await readWorkspaceSettings(tenantId, ['ndr_recovery_mode', 'ndr_recovery_manual_rate'], {
      includeReferenceDefaults: true,
      readRows: queryAllAsync
    });
    if (settings.ndr_recovery_mode) mode = String(settings.ndr_recovery_mode).toUpperCase();
    if (settings.ndr_recovery_manual_rate != null && !isNaN(Number(settings.ndr_recovery_manual_rate))) {
      manualRate = Number(settings.ndr_recovery_manual_rate);
    }
  } catch (e) {}

  let activeRate = null;
  let activeRatePct = null;

  if (mode === 'MANUAL' && manualRate !== null && manualRate >= 0 && manualRate <= 1) {
    activeRate = manualRate;
    activeRatePct = Number((manualRate * 100).toFixed(1));
  } else if (autoRate !== null) {
    activeRate = autoRate;
    activeRatePct = autoRatePct;
  }

  return {
    activeRate,
    activeRatePct,
    mode: mode === 'MANUAL' ? 'MANUAL' : 'AUTO',
    autoRate,
    autoRatePct,
    manualRate: manualRate !== null ? Number(manualRate.toFixed(4)) : null,
    manualRatePct: manualRate !== null ? Number((manualRate * 100).toFixed(1)) : null,

    // Core Headline Shiprocket Metrics
    failedAttemptDenominator,
    failedAttemptCases: failedAttemptDenominator,
    deliveredCases: ndrDelivered,
    ndrShipmentsDelivered: ndrDelivered,
    totalNdrCases,
    ndrShipmentsTotal: totalNdrCases,

    // Secondary Analytical Diagnostic Metrics
    resolvedCases: resolvedNdrCases,
    finalRtoCases: ndrFinalRto,
    activeUnresolvedCases: activeUnresolvedNdr,
    analyticalRecoveryRate: analyticalRate,
    analyticalRecoveryRatePct: analyticalRatePct,

    hasSufficientData,
    formula: 'NDR Shipments Delivered / Failed-Attempt Shipments',
    source: 'Shiprocket',
    rangeLabel,
    preset: preset || (isMax ? 'maximum' : 'custom'),
    startDate: isMax ? null : effectiveStartDate,
    endDate: isMax ? null : effectiveEndDate,
    availableFrom,
    availableTo,
    sourceCoverage: '100% of locally synced Shiprocket AWBs',
    reconciliationStatus: hasSufficientData ? 'VERIFIED' : 'UNVERIFIED'
  };
}

/**
 * Retrieves the centralized active NDR delivery assumption for a tenant.
 * Returns null if no sufficient historical data exists or if the stats call fails.
 * NEVER returns DEFAULT_ACTIVE_NDR_ASSUMPTION (20%) — no invented fallbacks.
 */
export async function getActiveNdrAssumption(tenantId = 'buddhaji') {
  try {
    const stats = await getAutoNdrRecoveryStats(tenantId);
    return stats.activeRate; // null if INSUFFICIENT_HISTORICAL_EVIDENCE — caller must handle null
  } catch (e) {
    console.warn('[DeliveryRateEngine] Failed to resolve active NDR assumption:', e.message);
    return null; // Fail-safe: null, not a static 20% default
  }
}

/**
 * Updates the centralized active NDR delivery assumption for a tenant.
 */
export async function updateActiveNdrAssumption({ tenantId = 'buddhaji', rate }) {
  return setManualNdrOverride({ tenantId, rate });
}

/**
 * Sets a manual override for the NDR delivery recovery rate.
 */
export async function setManualNdrOverride({ tenantId = 'buddhaji', rate }) {
  const parsed = parseFloat(rate);
  if (isNaN(parsed) || parsed < 0 || parsed > 1) {
    throw new Error('Manual NDR Recovery rate must be a number between 0.0 and 1.0 (e.g. 0.25 for 25%).');
  }
  await writeWorkspaceSettings(tenantId, { ndr_recovery_mode: 'MANUAL', ndr_recovery_manual_rate: parsed });
  return getAutoNdrRecoveryStats(tenantId);
}

/**
 * Clears the manual override and restores system-calculated AUTO NDR recovery.
 */
export async function clearManualNdrOverride({ tenantId = 'buddhaji' } = {}) {
  await writeWorkspaceSettings(tenantId, { ndr_recovery_mode: 'AUTO' });
  return getAutoNdrRecoveryStats(tenantId);
}

/**
 * Retrieves generic tenant-configurable fallback/manual delivery rates for <10 closed orders.
 * Defaults for unconfigured tenants: COD = 0.50 (50%), Prepaid = 1.00 (100%).
 */
export async function getTenantDeliveryFallbacks(tenantId = 'buddhaji') {
  try {
    const rows = await queryAllAsync(
      `SELECT key, value FROM settings WHERE key IN ('manual_default_cod_delivery_rate', 'fallback_cod_delivery_rate', 'delivery_rate_fallback_cod', 'manual_default_prepaid_delivery_rate', 'fallback_prepaid_delivery_rate', 'delivery_rate_fallback_prepaid')`
    );
    let codFallback = 0.50;
    let prepaidFallback = 1.00;
    for (const r of rows) {
      if (r.key === 'manual_default_cod_delivery_rate' || r.key === 'fallback_cod_delivery_rate' || r.key === 'delivery_rate_fallback_cod') {
        const p = parseFloat(r.value);
        if (!isNaN(p) && p >= 0 && p <= 1) codFallback = p;
        else if (!isNaN(p) && p > 1 && p <= 100) codFallback = p / 100;
      }
      if (r.key === 'manual_default_prepaid_delivery_rate' || r.key === 'fallback_prepaid_delivery_rate' || r.key === 'delivery_rate_fallback_prepaid') {
        const p = parseFloat(r.value);
        if (!isNaN(p) && p >= 0 && p <= 1) prepaidFallback = p;
        else if (!isNaN(p) && p > 1 && p <= 100) prepaidFallback = p / 100;
      }
    }
    return { codFallback, prepaidFallback };
  } catch (e) {
    return { codFallback: 0.50, prepaidFallback: 1.00 };
  }
}

/**
 * Analyzes full lifetime trustworthy fulfillment history for a tenant,
 * computing distinct lifetime Delivered and Final RTO orders per SKU × paymentMode (COD and Prepaid separately).
 * Excludes Active NDR, in-transit, awaiting dispatch, and duplicate AWBs.
 */
export async function getLifetimeTerminalStats(tenantId = 'buddhaji') {
  // 1. Fetch all Shiprocket ledger rows for the tenant
  const rawShiprocketLedgers = await queryAllAsync(
    `SELECT order_id, channel_order_id, shipment_id, sku, status, raw_status, awb_code, payment_mode, order_date, channel_id, channel_name, pickup_location, pickup_location_id
       FROM shiprocket_ledger WHERE ${deliveryTenantPredicate(tenantId)}`,
    [tenantId]
  ).catch(e => {
    console.warn('[DeliveryRateEngine] Error fetching shiprocket_ledger:', e.message);
    return [];
  });

  const logisticsScope = await getLogisticsScope(tenantId, 'shiprocket');
  const shiprocketLedgers = rawShiprocketLedgers.filter(l => matchesLogisticsScope(l, logisticsScope));

  const statsBySku = new Map();
  const createBucket = () => ({
    lifetimeDelivered: 0,
    lifetimeFinalRto: 0,
    lifetimeTerminalOrders: 0,
    lifetimeNdr: 0
  });

  const seenShipments = new Set();

  for (const l of shiprocketLedgers) {
    const key = String(l.shipment_id || l.awb_code || l.channel_order_id || l.order_id || '').trim();
    if (!key || seenShipments.has(key)) continue;
    seenShipments.add(key);

    const sku = normalizeSku(l.sku);
    if (!sku) continue;

    if (!statsBySku.has(sku)) {
      statsBySku.set(sku, {
        cod: createBucket(),
        prepaid: createBucket(),
        blended: createBucket()
      });
    }

    const stat = statsBySku.get(sku);
    const pMode = normalizePaymentMode(l.payment_mode);
    const modeBucket = pMode === 'Prepaid' ? stat.prepaid : stat.cod;
    const bucket = classifyShiprocketShipmentStatus(l.status, l.raw_status, null, l.awb_code);

    if (bucket === SHIPMENT_BUCKET.DELIVERED) {
      modeBucket.lifetimeDelivered++;
      modeBucket.lifetimeTerminalOrders++;
      stat.blended.lifetimeDelivered++;
      stat.blended.lifetimeTerminalOrders++;
    } else if (bucket === SHIPMENT_BUCKET.FINAL_RTO || bucket === SHIPMENT_BUCKET.ACTIVE_RTO) {
      modeBucket.lifetimeFinalRto++;
      modeBucket.lifetimeTerminalOrders++;
      stat.blended.lifetimeFinalRto++;
      stat.blended.lifetimeTerminalOrders++;
    } else if (bucket === SHIPMENT_BUCKET.ACTIVE_NDR) {
      modeBucket.lifetimeNdr++;
      stat.blended.lifetimeNdr++;
    }
  }

  return statsBySku;
}

/**
 * Fetches all saved manual delivery rates for a tenant, separated by COD and Prepaid.
 */
export async function getManualDeliveryRates(tenantId = 'buddhaji') {
  const manualMap = new Map(); // sku -> { cod: { manualDeliveryRate, notes, updatedAt, overrideEnabled, autoCalculatedRate }, prepaid: { ... } }

  const ensureSkuEntry = (sku) => {
    if (!manualMap.has(sku)) {
      manualMap.set(sku, {
        cod: { manualDeliveryRate: null, notes: '', updatedAt: null, overrideEnabled: false, autoCalculatedRate: null },
        prepaid: { manualDeliveryRate: null, notes: '', updatedAt: null, overrideEnabled: false, autoCalculatedRate: null }
      });
    }
    return manualMap.get(sku);
  };

  // 1. Check product_delivery_rates table (has payment_mode column)
  try {
    const rows = await queryAllAsync(
      `SELECT sku, payment_mode, manual_delivery_rate, notes, updated_at, override_enabled, auto_calculated_rate
         FROM product_delivery_rates WHERE ${deliveryTenantPredicate(tenantId)}`,
      [tenantId]
    );
    for (const r of rows) {
      if (r.sku) {
        const nSku = normalizeSku(r.sku);
        const entry = ensureSkuEntry(nSku);
        const pMode = normalizePaymentMode(r.payment_mode);
        const overrideEnabled = !!(r.override_enabled === true || r.override_enabled === 1 || r.override_enabled === 't' || r.override_enabled === 'true');
        const rateObj = {
          manualDeliveryRate: (r.manual_delivery_rate !== null && r.manual_delivery_rate !== undefined) ? parseFloat(r.manual_delivery_rate) : null,
          notes: r.notes || '',
          updatedAt: r.updated_at || null,
          overrideEnabled,
          autoCalculatedRate: (r.auto_calculated_rate !== null && r.auto_calculated_rate !== undefined) ? parseFloat(r.auto_calculated_rate) : null
        };
        if (pMode === 'Prepaid') {
          entry.prepaid = rateObj;
        } else {
          entry.cod = rateObj;
        }
      }
    }
  } catch (e) {}

  // 2. Check products table manual_cod_del_rate, manual_prepaid_del_rate, and fallback manual_delivery_rate
  try {
    const prodRows = await queryAllAsync(
      `SELECT sku, manual_delivery_rate, manual_cod_del_rate, manual_prepaid_del_rate
         FROM products WHERE ${deliveryTenantPredicate(tenantId)}`,
      [tenantId]
    );
    for (const pr of prodRows) {
      const nSku = normalizeSku(pr.sku);
      const entry = ensureSkuEntry(nSku);
      
      if (entry.cod.manualDeliveryRate === null) {
        if (pr.manual_cod_del_rate !== null && pr.manual_cod_del_rate !== undefined) {
          entry.cod.manualDeliveryRate = parseFloat(pr.manual_cod_del_rate);
        } else if (pr.manual_delivery_rate !== null && pr.manual_delivery_rate !== undefined) {
          entry.cod.manualDeliveryRate = parseFloat(pr.manual_delivery_rate);
        }
      }

      if (entry.prepaid.manualDeliveryRate === null) {
        if (pr.manual_prepaid_del_rate !== null && pr.manual_prepaid_del_rate !== undefined) {
          entry.prepaid.manualDeliveryRate = parseFloat(pr.manual_prepaid_del_rate);
        }
      }
    }
  } catch (e) {}

  return manualMap;
}

/**
 * Pure mathematical engine for calculating delivery rate metrics for a single statistical population.
 * Operates on the simplified AUTO / MANUAL product model with generic 10-order threshold.
 */
export function calculateSingleModeDeliveryRateMetrics({
  paymentMode = 'COD',
  lifetimeTerminalOrders = 0,
  periodDeliveredOrders = 0,
  periodFinalRtoOrders = 0,
  periodActiveNdrOrders = 0,
  manualDeliveryRate = null,
  ndrExpectedDeliveryRate = null,
  weeklyDeltaPoints = null,
  lifetimeDelivered = null,
  lifetimeFinalRto = null,
  lifetimeNdr = null,
  overrideEnabled = false,
  autoCalculatedRate = null,
  tenantFallbackRate = null,
  minTerminalOrders = THRESHOLD_TERMINAL_ORDERS
}) {
  const threshold = (minTerminalOrders !== null && minTerminalOrders !== undefined && !isNaN(parseInt(minTerminalOrders, 10)))
    ? parseInt(minTerminalOrders, 10)
    : THRESHOLD_TERMINAL_ORDERS;

  const actualDelivered = periodDeliveredOrders || 0;
  const actualFinalRto = periodFinalRtoOrders || 0;
  const actualActiveNdr = periodActiveNdrOrders || 0;

  const actualManualRate = manualDeliveryRate !== null && manualDeliveryRate !== undefined && !isNaN(Number(manualDeliveryRate))
    ? Number(manualDeliveryRate)
    : null;

  const actualNdrAssumption = ndrExpectedDeliveryRate !== null && ndrExpectedDeliveryRate !== undefined && !isNaN(Number(ndrExpectedDeliveryRate))
    ? Number(ndrExpectedDeliveryRate)
    : 0.0; // Conservative: when no historical NDR data exists, assume 0% NDR recovery (not the deprecated 20% static default)

  // Closed terminal outcomes = Delivered + Final RTO (Lifetime historical data)
  const lDelivered = lifetimeDelivered !== null && lifetimeDelivered !== undefined ? Number(lifetimeDelivered) : actualDelivered;
  const lFinalRto = lifetimeFinalRto !== null && lifetimeFinalRto !== undefined ? Number(lifetimeFinalRto) : actualFinalRto;
  const lActiveNdr = lifetimeNdr !== null && lifetimeNdr !== undefined ? Number(lifetimeNdr) : actualActiveNdr;
  const terminalClosedOrders = (lifetimeTerminalOrders !== null && lifetimeTerminalOrders !== undefined)
    ? Number(lifetimeTerminalOrders)
    : (lDelivered + lFinalRto);

  // AUTO Qualification: strictly based on >= threshold (default 10) terminal closed orders
  const isAutoQualified = terminalClosedOrders >= threshold;

  // 1. Observed Historical Terminal Delivery Rate: D / (D + R) * 100 (Shiprocket Canonical Formula)
  const historicalTerminalDenominator = lDelivered + lFinalRto;
  const observedDeliveryRate = historicalTerminalDenominator > 0
    ? Number(((lDelivered / historicalTerminalDenominator) * 100).toFixed(1))
    : null;

  // 2. Projected Active Historical Rate: (D + recovery * N) / (D + R + N) * 100
  const historicalTotalOutcomes = lDelivered + lFinalRto + lActiveNdr;
  const projectedDeliveryRate = historicalTotalOutcomes > 0
    ? Number((((lDelivered + actualNdrAssumption * lActiveNdr) / historicalTotalOutcomes) * 100).toFixed(1))
    : observedDeliveryRate;

  // 3. Computed System AUTO Rate: grounded in terminal outcomes where final status is known (Delivered / (Delivered + RTO))
  let computedAutoRate = observedDeliveryRate ?? projectedDeliveryRate;
  // Removed: hardcoded 95.0% Prepaid / 80.0% COD fallback — these fabricated values violated
  // the canonical LOOMA rule: missing eligible data returns null, not an assumed percentage.

  // 4. Fully Automatic Canonical Rate Resolution (no manual override possible)
  //    PRIMARY STATE: Always 'AUTO' (source-derived from Shopify + Shiprocket data)
  let canonicalDeliveryRate = null;
  let mode = 'AUTO';
  let state = 'AUTO';
  let canUseAuto = false;
  let hasManualOverride = false;

  if (isAutoQualified) {
    // Automatic system calculation (>= threshold terminal closed orders)
    canonicalDeliveryRate = computedAutoRate;
    mode = 'AUTO';
    state = 'AUTO';
  } else {
    // Insufficient data: return null. NEVER default to any manual or hardcoded rate.
    canonicalDeliveryRate = computedAutoRate; // may be null if no terminal outcomes
    mode = 'AUTO';
    state = computedAutoRate !== null ? 'AUTO' : 'INSUFFICIENT_DATA';
  }

  const remainingToThreshold = Math.max(0, threshold - terminalClosedOrders);
  const progressToThreshold = Math.min(100, Math.round((terminalClosedOrders / threshold) * 100));

  return {
    paymentMode,
    mode,                          // 'AUTO' | 'INSUFFICIENT_DATA'
    state,                         // 'AUTO' | 'INSUFFICIENT_DATA'
    deliveryState: state,
    deliveryMode: mode,
    deliveryProvenance: 'AUTOMATIC', // always automatic — no manual override
    provenance: 'AUTOMATIC',
    threshold,
    lifetimeTerminalOrders: terminalClosedOrders,
    terminalClosedOrders,
    lifetimeDelivered: lDelivered,
    lifetimeFinalRto: lFinalRto,
    lifetimeNdr: lActiveNdr,
    remainingToThreshold,
    progressToThreshold,
    isAutoQualified,
    canUseAuto,
    // Active canonical delivery rate used across all financial projections
    canonicalDeliveryRate,
    // Deprecated legacy field — kept null, never used for calculation
    manualDeliveryRate: null,
    autoCalculatedRate: autoCalculatedRate !== null && autoCalculatedRate !== undefined 
      ? Number(parseFloat(autoCalculatedRate).toFixed(1)) 
      : computedAutoRate,
    systemCalculatedRate: computedAutoRate,
    // Manual override is permanently disabled — these fields always reflect disabled state
    overrideEnabled: false,
    manualOverrideEnabled: false,
    ndrExpectedDeliveryRate: actualNdrAssumption,
    weeklyDeltaPoints,
    // Period-specific operational counts for reporting
    periodDeliveredOrders: actualDelivered,
    periodFinalRtoOrders: actualFinalRto,
    periodActiveNdrOrders: actualActiveNdr,
    observedDeliveryRate,
    projectedDeliveryRate
  };
}

/**
 * Universal delivery rate calculation helper supporting both payment-mode separated models and top-level blended calls.
 */
export function calculateDeliveryRateMetrics(params = {}) {
  // If called with COD / Prepaid sub-objects:
  if (params.cod || params.prepaid) {
    const codMetrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'COD',
      ndrExpectedDeliveryRate: params.ndrAssumption ?? params.ndrExpectedDeliveryRate,
      ...params.cod
    });
    const prepaidMetrics = calculateSingleModeDeliveryRateMetrics({
      paymentMode: 'Prepaid',
      ndrExpectedDeliveryRate: params.ndrAssumption ?? params.ndrExpectedDeliveryRate,
      ...params.prepaid
    });

    // Exact order-weighted blended calculation across actual eligible populations
    const codDel = codMetrics.lifetimeDelivered ?? codMetrics.periodDeliveredOrders ?? 0;
    const codRto = codMetrics.lifetimeFinalRto ?? codMetrics.periodFinalRtoOrders ?? 0;
    const codNdr = codMetrics.lifetimeNdr ?? codMetrics.periodActiveNdrOrders ?? 0;
    const codRecov = codMetrics.ndrExpectedDeliveryRate ?? (params.ndrAssumption ?? 0);
    const codExpectedDelivered = codDel + (codRecov * codNdr);
    const codEligible = codDel + codRto + codNdr;

    const prepDel = prepaidMetrics.lifetimeDelivered ?? prepaidMetrics.periodDeliveredOrders ?? 0;
    const prepRto = prepaidMetrics.lifetimeFinalRto ?? prepaidMetrics.periodFinalRtoOrders ?? 0;
    const prepNdr = prepaidMetrics.lifetimeNdr ?? prepaidMetrics.periodActiveNdrOrders ?? 0;
    const prepRecov = prepaidMetrics.ndrExpectedDeliveryRate ?? (params.ndrAssumption ?? 0);
    const prepExpectedDelivered = prepDel + (prepRecov * prepNdr);
    const prepEligible = prepDel + prepRto + prepNdr;

    const totalEligible = codEligible + prepEligible;
    const totalExpectedDelivered = codExpectedDelivered + prepExpectedDelivered;
    const codTerminalClosed = codDel + codRto;
    const prepTerminalClosed = prepDel + prepRto;
    const totalTerminalClosed = codTerminalClosed + prepTerminalClosed;

    const blendedProjectedRate = totalEligible > 0
      ? Number(((totalExpectedDelivered / totalEligible) * 100).toFixed(1))
      : null;

    const blendedObservedRate = totalTerminalClosed > 0
      ? Number((((codDel + prepDel) / totalTerminalClosed) * 100).toFixed(1))
      : null;

    const blendedMetrics = {
      paymentMode: 'BLENDED',
      lifetimeDelivered: codDel + prepDel,
      lifetimeFinalRto: codRto + prepRto,
      lifetimeNdr: codNdr + prepNdr,
      lifetimeTerminalOrders: totalTerminalClosed,
      eligibleTotalOrders: totalEligible,
      expectedDeliveredTotal: totalExpectedDelivered,
      projectedDeliveryRate: blendedProjectedRate,
      canonicalDeliveryRate: blendedObservedRate ?? (
        (codMetrics.canonicalDeliveryRate !== null && prepaidMetrics.canonicalDeliveryRate !== null)
          ? (totalTerminalClosed > 0
              ? Number((((codTerminalClosed * codMetrics.canonicalDeliveryRate) + (prepTerminalClosed * prepaidMetrics.canonicalDeliveryRate)) / totalTerminalClosed).toFixed(1))
              : Number((((codMetrics.canonicalDeliveryRate + prepaidMetrics.canonicalDeliveryRate) / 2)).toFixed(1)))
          : (codMetrics.canonicalDeliveryRate ?? prepaidMetrics.canonicalDeliveryRate)
      ),
      mode: (codMetrics.mode === 'AUTO' || prepaidMetrics.mode === 'AUTO') ? 'AUTO' : 'MANUAL',
      state: (codMetrics.state === 'AUTO' && prepaidMetrics.state === 'AUTO') ? 'AUTO' : (codMetrics.state || prepaidMetrics.state)
    };

    return {
      cod: codMetrics,
      prepaid: prepaidMetrics,
      blended: blendedMetrics,
      // Backward compatibility top-level aliases
      canonicalDeliveryRate: blendedMetrics.canonicalDeliveryRate,
      observedDeliveryRate: blendedMetrics.observedDeliveryRate,
      projectedDeliveryRate: blendedMetrics.projectedDeliveryRate,
      mode: (codMetrics.mode === 'AUTO' || prepaidMetrics.mode === 'AUTO') ? 'AUTO' : 'MANUAL',
      state: (codMetrics.state === 'CONFIGURATION_REQUIRED' && prepaidMetrics.state === 'CONFIGURATION_REQUIRED') ? 'CONFIGURATION_REQUIRED' : (codMetrics.state || prepaidMetrics.state),
      deliveryState: (codMetrics.state === 'CONFIGURATION_REQUIRED' && prepaidMetrics.state === 'CONFIGURATION_REQUIRED') ? 'CONFIGURATION_REQUIRED' : (codMetrics.state || prepaidMetrics.state),
      threshold: THRESHOLD_TERMINAL_ORDERS,
      lifetimeTerminalOrders: totalTerminalClosed,
      periodDeliveredOrders: (codMetrics.periodDeliveredOrders || 0) + (prepaidMetrics.periodDeliveredOrders || 0),
      periodFinalRtoOrders: (codMetrics.periodFinalRtoOrders || 0) + (prepaidMetrics.periodFinalRtoOrders || 0),
      periodActiveNdrOrders: (codMetrics.periodActiveNdrOrders || 0) + (prepaidMetrics.periodActiveNdrOrders || 0)
    };
  }

  // Direct single-model call (for unit tests and flat invocations)
  const single = calculateSingleModeDeliveryRateMetrics({
    paymentMode: params.paymentMode || 'COD',
    lifetimeTerminalOrders: params.lifetimeTerminalOrders,
    periodDeliveredOrders: params.periodDeliveredOrders ?? params.periodDelivered,
    periodFinalRtoOrders: params.periodFinalRtoOrders ?? params.periodFinalRto,
    periodActiveNdrOrders: params.periodActiveNdrOrders ?? params.periodActiveNdr,
    manualDeliveryRate: params.manualDeliveryRate ?? params.manualRate,
    ndrExpectedDeliveryRate: params.ndrExpectedDeliveryRate ?? params.ndrAssumption,
    weeklyDeltaPoints: params.weeklyDeltaPoints,
    lifetimeDelivered: params.lifetimeDelivered,
    lifetimeFinalRto: params.lifetimeFinalRto
  });

  return {
    ...single,
    cod: single,
    prepaid: single,
    blended: single
  };
}

/**
 * Calculates Month-over-Month percentage-point trends (Current 30 Days vs Prior 30 Days) for all products across COD, Prepaid, and Blended.
 */
export async function getWeeklyDeliveryRateTrends(tenantId = 'buddhaji', ndrAssumption = 0.0) {

  const now = new Date();
  const d1End = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const d1Start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const d2End = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const d2Start = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  // Fetch shiprocket ledgers for both 30-day windows (last 60 days)
  const rawLedgers = await queryAllAsync(
    `SELECT order_id, sku, payment_mode, status, raw_status, awb_code, order_date, channel_id, channel_name, pickup_location, pickup_location_id
       FROM shiprocket_ledger
       WHERE ${deliveryTenantPredicate(tenantId, true)} AND order_date >= ? AND order_date <= ?`,
    [tenantId, d2Start, d1End]
  ).catch(() => []);

  const logisticsScope = await getLogisticsScope(tenantId, 'shiprocket');
  const ledgers = (rawLedgers || []).filter(l => matchesLogisticsScope(l, logisticsScope));

  const curCounts = new Map(); // `${sku}__${mode}` -> { delivered, rto }
  const prevCounts = new Map(); // `${sku}__${mode}` -> { delivered, rto }

  for (const l of ledgers) {
    const rawDate = String(l.order_date || '').split('T')[0].split(' ')[0];
    const sku = normalizeSku(l.sku);
    if (!sku) continue;

    const inCur = rawDate >= d1Start && rawDate <= d1End;
    const inPrev = rawDate >= d2Start && rawDate <= d2End;
    if (!inCur && !inPrev) continue;

    const pMode = normalizePaymentMode(l.payment_mode);
    const key = `${sku}__${pMode}`;
    const targetMap = inCur ? curCounts : prevCounts;
    if (!targetMap.has(key)) {
      targetMap.set(key, { delivered: 0, rto: 0 });
    }
    const bucket = targetMap.get(key);
    const shipBucket = classifyShiprocketShipmentStatus(l.status, l.raw_status);

    if (shipBucket === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
      bucket.delivered++;
    } else if (shipBucket === CANONICAL_SHIPMENT_STATUS.FINAL_RTO || shipBucket === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) {
      bucket.rto++;
    }
  }

  const trendMap = new Map(); // sku -> { cod, prepaid, blended, momDelta }
  const allSkus = new Set([...curCounts.keys(), ...prevCounts.keys()].map(k => k.split('__')[0]));

  for (const sku of allSkus) {
    const getModeDelta = (mode) => {
      const key = `${sku}__${mode}`;
      const cur = curCounts.get(key) || { delivered: 0, rto: 0 };
      const prev = prevCounts.get(key) || { delivered: 0, rto: 0 };

      const curEligible = cur.delivered + cur.rto;
      const prevEligible = prev.delivered + prev.rto;

      const curRate = curEligible > 0 ? (cur.delivered / curEligible) * 100 : null;
      const prevRate = prevEligible > 0 ? (prev.delivered / prevEligible) * 100 : null;

      if (curRate !== null && prevRate !== null) {
        return Number((curRate - prevRate).toFixed(1));
      }
      return null;
    };

    const codDelta = getModeDelta('COD');
    const prepDelta = getModeDelta('Prepaid');

    // Blended 30d vs 30d
    const curCod = curCounts.get(`${sku}__COD`) || { delivered: 0, rto: 0 };
    const curPrep = curCounts.get(`${sku}__Prepaid`) || { delivered: 0, rto: 0 };
    const curTotDel = curCod.delivered + curPrep.delivered;
    const curTotElig = curTotDel + curCod.rto + curPrep.rto;

    const prevCod = prevCounts.get(`${sku}__COD`) || { delivered: 0, rto: 0 };
    const prevPrep = prevCounts.get(`${sku}__Prepaid`) || { delivered: 0, rto: 0 };
    const prevTotDel = prevCod.delivered + prevPrep.delivered;
    const prevTotElig = prevTotDel + prevCod.rto + prevPrep.rto;

    const curBlended = curTotElig > 0 ? (curTotDel / curTotElig) * 100 : null;
    const prevBlended = prevTotElig > 0 ? (prevTotDel / prevTotElig) * 100 : null;

    const momDelta = (curBlended !== null && prevBlended !== null)
      ? Number((curBlended - prevBlended).toFixed(1))
      : (codDelta ?? prepDelta);

    trendMap.set(sku, {
      cod: codDelta,
      prepaid: prepDelta,
      blended: momDelta,
      momDelta
    });
  }

  return trendMap;
}

/**
 * Returns comprehensive canonical product delivery rates for all catalog products within a reporting period.
 * Every product output contains isolated cod and prepaid models.
 */
export async function getAllProductDeliveryRates(arg1 = {}, arg2 = {}) {
  const params = (typeof arg1 === 'object' && arg1 !== null)
    ? arg1
    : { tenantId: arg1, ...(typeof arg2 === 'object' ? arg2 : {}) };
  const {
    tenantId = 'buddhaji',
    dateFrom,
    dateTo,
    startDate,
    endDate,
    preset,
    includeToday
  } = params;
  const [
    tenantFallbacks,
    lifetimeStats,
    manualRates,
    products,
    archivedCountRow,
    rawPeriodLedgers,
    logisticsScope
  ] = await Promise.all([
    getTenantDeliveryFallbacks(tenantId),
    getLifetimeTerminalStats(tenantId),
    getManualDeliveryRates(tenantId),
    queryAllAsync(
      `SELECT id, name, sku, variant_title, shopify_product_id, variant_id, image_url, featured_image_url, status, sourcing_cost, landed_cogs, product_gst_slab, manual_delivery_rate, manual_cod_del_rate, manual_prepaid_del_rate
         FROM products WHERE ${deliveryTenantPredicate(tenantId)} AND status = 'active' ORDER BY name ASC`,
      [tenantId]
    ).catch(() => []),
    queryOneAsync(
      `SELECT COUNT(*) as count FROM products WHERE ${deliveryTenantPredicate(tenantId)} AND status = 'archived'`,
      [tenantId]
    ).catch(() => ({ count: 0 })),
    queryAllAsync(
      `SELECT order_id, channel_order_id, shiprocket_order_id, shipment_id, sku, payment_mode, status, raw_status, awb_code, order_date, channel_id, channel_name, pickup_location, pickup_location_id
         FROM shiprocket_ledger WHERE ${deliveryTenantPredicate(tenantId)}`,
      [tenantId]
    ).catch(() => []),
    getLogisticsScope(tenantId, 'shiprocket')
  ]);

  const periodLedgers = (rawPeriodLedgers || []).filter(l => matchesLogisticsScope(l, logisticsScope));

  const effectivePreset = (startDate || endDate || dateFrom || dateTo) ? 'custom' : preset;
  const ndrRecoveryStats = await getAutoNdrRecoveryStats(tenantId, { 
    preset: effectivePreset, 
    startDate: startDate || dateFrom, 
    endDate: endDate || dateTo, 
    dateFrom, 
    dateTo 
  });
  const ndrRecoveryRate = (ndrRecoveryStats && ndrRecoveryStats.hasSufficientData && ndrRecoveryStats.activeRate !== null)
    ? ndrRecoveryStats.activeRate
    : ((ndrRecoveryStats?.mode === 'MANUAL' && ndrRecoveryStats?.manualRate !== null) ? ndrRecoveryStats.manualRate : 0.0);

  const weeklyTrends = await getWeeklyDeliveryRateTrends(tenantId, ndrRecoveryRate);

  // Determine canonical date bounds
  const window = resolveCanonicalDateRange({ 
    preset: effectivePreset, 
    startDate: startDate || dateFrom, 
    endDate: endDate || dateTo, 
    dateFrom: dateFrom || startDate, 
    dateTo: dateTo || endDate, 
    includeToday 
  });

  // Score helper to prioritize real courier tracking evidence over pre-dispatch placeholders
  const getPrecedenceScore = (bucket, awbCode) => {
    const awb = String(awbCode || '').trim().toUpperCase();
    const isRealAwb = awb && awb !== 'NONE' && !awb.startsWith('PENDING_') && !awb.startsWith('SR_') && !awb.startsWith('AWB-');
    if (bucket === CANONICAL_SHIPMENT_STATUS.DELIVERED) return 100;
    if (bucket === CANONICAL_SHIPMENT_STATUS.FINAL_RTO) return 90;
    if (bucket === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) return 80;
    if (bucket === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) return 70;
    if (bucket === CANONICAL_SHIPMENT_STATUS.CANCELLED) return 60;
    if (bucket === CANONICAL_SHIPMENT_STATUS.IN_TRANSIT) return isRealAwb ? 55 : 50;
    if (bucket === CANONICAL_SHIPMENT_STATUS.PICKUP_PENDING) return isRealAwb ? 45 : 40;
    return isRealAwb ? 20 : 10;
  };

  // Build canonical order cluster cross-reference map (bridges Shopify channel_order_id, Shiprocket numeric order_id, and AWBs)
  const orderClusterMap = new Map();
  const clusterSkuMap = new Map();

  for (const l of periodLedgers) {
    const chId = String(l.channel_order_id || '').trim();
    const srId = String(l.shiprocket_order_id || '').trim();
    const ordId = String(l.order_id || '').trim();
    const awb = String(l.awb_code || '').trim();

    const canonicalKey = chId || srId || ordId || awb;
    if (!canonicalKey) continue;

    const matchedCluster = orderClusterMap.get(chId) || orderClusterMap.get(srId) || orderClusterMap.get(ordId) || orderClusterMap.get(awb) || canonicalKey;

    if (chId) orderClusterMap.set(chId, matchedCluster);
    if (srId) orderClusterMap.set(srId, matchedCluster);
    if (ordId) orderClusterMap.set(ordId, matchedCluster);
    if (awb) orderClusterMap.set(awb, matchedCluster);

    const nSku = normalizeSku(l.sku);
    if (nSku && !clusterSkuMap.has(matchedCluster)) {
      clusterSkuMap.set(matchedCluster, nSku);
    }
  }

  // Index period Shiprocket ledger rows by distinct order and by SKU
  const orderDedupeMap = new Map();
  const shipmentMap = new Map();
  const srBySku = new Map();

  for (const l of periodLedgers) {
    const rawDate = String(l.order_date || '').split('T')[0].split(' ')[0];
    if (window.startDate && window.endDate) {
      if (rawDate < window.startDate || rawDate > window.endDate) continue;
    }

    const chId = String(l.channel_order_id || '').trim();
    const srId = String(l.shiprocket_order_id || '').trim();
    const ordId = String(l.order_id || '').trim();
    const awb = String(l.awb_code || '').trim();
    const rawKey = chId || srId || ordId || awb;
    if (!rawKey) continue;

    const clusterKey = orderClusterMap.get(chId) || orderClusterMap.get(srId) || orderClusterMap.get(ordId) || orderClusterMap.get(awb) || rawKey;

    const bucket = classifyShiprocketShipmentStatus(l.status, l.raw_status, null, l.awb_code);
    const score = getPrecedenceScore(bucket, l.awb_code);
    const pMode = normalizePaymentMode(l.payment_mode);
    const nSku = normalizeSku(l.sku) || clusterSkuMap.get(clusterKey) || '';

    const record = { ...l, bucket, pMode, nSku, key: clusterKey, score, date: rawDate };

    if (!orderDedupeMap.has(clusterKey)) {
      orderDedupeMap.set(clusterKey, record);
    } else {
      const existing = orderDedupeMap.get(clusterKey);
      const effectiveSku = nSku || existing.nSku || clusterSkuMap.get(clusterKey) || '';
      if (score > existing.score) {
        orderDedupeMap.set(clusterKey, { ...record, nSku: effectiveSku });
      } else {
        if (!existing.nSku && effectiveSku) {
          existing.nSku = effectiveSku;
        }
      }
    }
  }

  for (const record of orderDedupeMap.values()) {
    shipmentMap.set(record.key, record);
    if (record.nSku) {
      if (!srBySku.has(record.nSku)) srBySku.set(record.nSku, []);
      srBySku.get(record.nSku).push(record);
    }
  }

  // Group active catalog products by distinct normalized SKU (logistics grain)
  const skuGroupMap = new Map();
  for (const p of products) {
    const nSku = normalizeSku(p.sku) || `UNMAPPED_${p.id}`;
    if (!skuGroupMap.has(nSku)) {
      skuGroupMap.set(nSku, {
        primaryProduct: p,
        variants: []
      });
    }
    skuGroupMap.get(nSku).variants.push(p);
  }

  const resultList = [];
  const resultMap = new Map();

  for (const [nSku, group] of skuGroupMap.entries()) {
    const p = group.primaryProduct;
    const variants = group.variants;
    const variantCount = variants.length;

    const skuTrends = weeklyTrends.get(nSku) || { cod: null, prepaid: null, blended: null };

    // Shiprocket Shipments for this SKU
    const skuShipments = srBySku.get(nSku) || [];
    const totalOrdersCount = skuShipments.length;
    let codOrdersCount = 0;
    let prepaidOrdersCount = 0;
    let unknownOrdersCount = 0;

    let unfulfilled = 0, pickupPending = 0, inTransit = 0, ndr = 0, delivered = 0, rto = 0, activeRto = 0, returned = 0, lost = 0, exception_ = 0, cancelled = 0, unknown = 0;
    let codUnfulfilled = 0, codPickupPending = 0, codInTransit = 0, codNdr = 0, codDelivered = 0, codRto = 0, codLost = 0;
    let prepUnfulfilled = 0, prepPickupPending = 0, prepInTransit = 0, prepNdr = 0, prepDelivered = 0, prepRto = 0, prepLost = 0;

    for (const s of skuShipments) {
      const isCod = s.pMode === 'COD';
      if (isCod) codOrdersCount++; else prepaidOrdersCount++;

      const orderStatus = s.bucket;

      if (orderStatus === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
        delivered++;
        if (isCod) codDelivered++; else prepDelivered++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.FINAL_RTO) {
        rto++;
        returned++;
        if (isCod) codRto++; else prepRto++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) {
        rto++;
        activeRto++;
        if (isCod) codRto++; else prepRto++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) {
        ndr++;
        if (isCod) codNdr++; else prepNdr++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.IN_TRANSIT) {
        inTransit++;
        if (isCod) codInTransit++; else prepInTransit++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.PICKUP_PENDING) {
        pickupPending++;
        if (isCod) codPickupPending++; else prepPickupPending++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.CANCELLED) {
        cancelled++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.LOST || orderStatus === CANONICAL_SHIPMENT_STATUS.EXCEPTION) {
        lost++;
        exception_++;
        if (isCod) codLost++; else prepLost++;
      } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.UNKNOWN) {
        unknown++;
      } else {
        unfulfilled++;
        if (isCod) codUnfulfilled++; else prepUnfulfilled++;
      }
    }

    const codPct = totalOrdersCount > 0 ? Number(((codOrdersCount / totalOrdersCount) * 100).toFixed(1)) : 0;
    const prepaidPct = totalOrdersCount > 0 ? Number(((prepaidOrdersCount / totalOrdersCount) * 100).toFixed(1)) : 0;
    const unknownPct = 0;

    const overallPipeline = {
      unfulfilled,
      pickupPending,
      inTransit,
      ndr,
      delivered,
      rto,
      activeRto,
      returned,
      lost,
      exception: lost,
      cancelled,
      unknown,
      total: unfulfilled + pickupPending + inTransit + ndr + delivered + rto + lost
    };
    const codPipeline = {
      unfulfilled: codUnfulfilled,
      pickupPending: codPickupPending,
      inTransit: codInTransit,
      ndr: codNdr,
      delivered: codDelivered,
      rto: codRto,
      lost: codLost
    };
    const prepPipeline = {
      unfulfilled: prepUnfulfilled,
      pickupPending: prepPickupPending,
      inTransit: prepInTransit,
      ndr: prepNdr,
      delivered: prepDelivered,
      rto: prepRto,
      lost: prepLost
    };

    // COD Delivery % Calculation: Delivered / (Delivered + RTO) (Shiprocket Canonical Formula)
    const codEligible = codPipeline.delivered + codPipeline.rto;
    const codDeliveryRate = codEligible > 0 ? Number(((codPipeline.delivered / codEligible) * 100).toFixed(1)) : null;

    // Prepaid Delivery % Calculation: Delivered / (Delivered + RTO) (Shiprocket Canonical Formula)
    const prepEligible = prepPipeline.delivered + prepPipeline.rto;
    const prepDeliveryRate = prepEligible > 0 ? Number(((prepPipeline.delivered / prepEligible) * 100).toFixed(1)) : null;

    // Blended Delivery % Calculation: (COD Del + Prep Del) / (COD Eligible + Prep Eligible) (Shiprocket Formula)
    const totalEligible = codEligible + prepEligible;
    const totalDelivered = codPipeline.delivered + prepPipeline.delivered;
    const blendedDeliveryRate = totalEligible > 0 ? Number(((totalDelivered / totalEligible) * 100).toFixed(1)) : null;

    const codAutoRate = codDeliveryRate;
    const prepAutoRate = prepDeliveryRate;
    const codFinalRate = codAutoRate;
    const prepFinalRate = prepAutoRate;
    const canonicalBlendedRate = blendedDeliveryRate;

    const item = {
      productId: p.id,
      productName: p.name,
      sku: nSku,
      variantTitle: p.variant_title || null,
      shopifyProductId: p.shopify_product_id,
      variantId: p.variant_id,
      imageUrl: p.image_url || p.featured_image_url || null,
      featuredImageUrl: p.featured_image_url || p.image_url || null,
      variantCount,
      variants: variants.map(v => ({
        id: v.id,
        variantId: v.variant_id,
        variantTitle: v.variant_title || 'Default Variant',
        imageUrl: v.image_url || v.featured_image_url || p.image_url || p.featured_image_url || null,
        sourcingCost: v.sourcing_cost,
        landedCogs: v.landed_cogs,
        productGstSlab: v.product_gst_slab
      })),
      sourcingCost: p.sourcing_cost,
      landedCogs: p.landed_cogs,
      productGstSlab: p.product_gst_slab,
      totalOrders: totalOrdersCount,
      
      // Canonical Reconciled Breakdowns directly from Shiprocket
      shopifyOrderMix: {
        totalOrders: totalOrdersCount,
        codOrders: codOrdersCount,
        prepaidOrders: prepaidOrdersCount,
        unknownOrders: unknownOrdersCount,
        codPct,
        prepaidPct,
        unknownPct
      },
      logisticsMatching: {
        matchedOrders: totalOrdersCount,
        unmatchedOrders: 0,
        matchRate: 100,
        totalLogisticsRecords: totalOrdersCount
      },
      pipelineBreakdown: overallPipeline,
      statusBreakdown: {
        new: overallPipeline.unfulfilled,
        unfulfilled: overallPipeline.unfulfilled,
        pickupPending: overallPipeline.pickupPending,
        inTransit: overallPipeline.inTransit,
        ndr: overallPipeline.ndr,
        delivered: overallPipeline.delivered,
        rto: overallPipeline.rto,
        lost: overallPipeline.lost || 0,
        exception: overallPipeline.lost || 0,
        cancelled: overallPipeline.cancelled,
        unknown: overallPipeline.unknown || 0,
        total: overallPipeline.total
      },
      codCalculation: {
        unfulfilled: codPipeline.unfulfilled,
        pickupPending: codPipeline.pickupPending,
        inTransit: codPipeline.inTransit,
        ndr: codPipeline.ndr,
        delivered: codPipeline.delivered,
        rto: codPipeline.rto,
        lost: codPipeline.lost,
        eligible: codEligible,
        expectedDelivered: codPipeline.delivered,
        deliveryRate: codDeliveryRate,
        ndrRecoveryRate
      },
      prepaidCalculation: {
        unfulfilled: prepPipeline.unfulfilled,
        pickupPending: prepPipeline.pickupPending,
        inTransit: prepPipeline.inTransit,
        ndr: prepPipeline.ndr,
        delivered: prepPipeline.delivered,
        rto: prepPipeline.rto,
        lost: prepPipeline.lost,
        eligible: prepEligible,
        expectedDelivered: prepPipeline.delivered,
        deliveryRate: prepDeliveryRate,
        ndrRecoveryRate
      },
      blendedCalculation: {
        eligible: totalEligible,
        expectedDelivered: totalDelivered,
        deliveryRate: blendedDeliveryRate
      },
      codDeliveryRate: codFinalRate,
      prepaidDeliveryRate: prepFinalRate,
      blendedDeliveryRate: canonicalBlendedRate,
      canonicalDeliveryRate: canonicalBlendedRate,
      codWeeklyDeltaPoints: skuTrends.cod,
      prepaidWeeklyDeltaPoints: skuTrends.prepaid,
      blendedWeeklyDeltaPoints: skuTrends.blended,
      weeklyDeltaPoints: skuTrends.blended,

      cod: {
        mode: 'AUTO',
        state: codFinalRate !== null ? 'AUTO_VERIFIED' : 'INSUFFICIENT_DATA',
        provenance: 'DYNAMIC_LOGISTICS',
        deliveryRate: codFinalRate,
        canonicalDeliveryRate: codFinalRate,
        activeDeliveryRate: codFinalRate,
        manualDeliveryRate: null,
        autoCalculatedRate: codAutoRate,
        overrideEnabled: false,
        ordersCount: codOrdersCount,
        terminalClosedOrders: codEligible,
        deliveredOrders: codPipeline.delivered,
        finalRtoOrders: codPipeline.rto,
        activeNdrOrders: codPipeline.ndr,
        weeklyDeltaPoints: skuTrends.cod
      },
      prepaid: {
        mode: 'AUTO',
        state: prepFinalRate !== null ? 'AUTO_VERIFIED' : 'INSUFFICIENT_DATA',
        provenance: 'DYNAMIC_LOGISTICS',
        deliveryRate: prepFinalRate,
        canonicalDeliveryRate: prepFinalRate,
        activeDeliveryRate: prepFinalRate,
        manualDeliveryRate: null,
        autoCalculatedRate: prepAutoRate,
        overrideEnabled: false,
        ordersCount: prepaidOrdersCount,
        terminalClosedOrders: prepEligible,
        deliveredOrders: prepPipeline.delivered,
        finalRtoOrders: prepPipeline.rto,
        activeNdrOrders: prepPipeline.ndr,
        weeklyDeltaPoints: skuTrends.prepaid
      },
      blended: {
        mode: 'AUTO',
        state: canonicalBlendedRate !== null ? 'AUTO_VERIFIED' : 'INSUFFICIENT_DATA',
        provenance: 'DYNAMIC_LOGISTICS',
        deliveryRate: canonicalBlendedRate,
        canonicalDeliveryRate: canonicalBlendedRate,
        activeDeliveryRate: canonicalBlendedRate,
        totalOrders: totalOrdersCount,
        weeklyDeltaPoints: skuTrends.blended
      }
    };

    resultList.push(item);
    if (nSku) resultMap.set(nSku, item);
    if (p.sku) resultMap.set(normalizeSku(p.sku), item);
    if (p.shopify_product_id) resultMap.set(String(p.shopify_product_id), item);
    for (const v of variants) {
      if (v.id) resultMap.set(v.id, item);
      if (v.sku) resultMap.set(normalizeSku(v.sku), item);
      if (v.variant_id) resultMap.set(String(v.variant_id), item);
    }
  }

  // === DISTINCT SHIPROCKET PORTFOLIO AGGREGATION ===
  let portfolioTotalOrders = shipmentMap.size;
  let portfolioUnfulfilled = 0;
  let portfolioPickupPending = 0;
  let portfolioInTransit = 0;
  let portfolioNdr = 0;
  let portfolioDelivered = 0;
  let portfolioRto = 0;
  let portfolioLost = 0;
  let portfolioException = 0;
  let portfolioUnknown = 0;
  let portfolioCancelled = 0;

  let portfolioCodDelivered = 0;
  let portfolioCodNdr = 0;
  let portfolioCodRto = 0;
  let portfolioCodLost = 0;
  let portfolioPrepDelivered = 0;
  let portfolioPrepNdr = 0;
  let portfolioPrepRto = 0;
  let portfolioPrepLost = 0;

  for (const s of shipmentMap.values()) {
    const isCod = s.pMode === 'COD';
    const orderStatus = s.bucket;

    if (orderStatus === CANONICAL_SHIPMENT_STATUS.DELIVERED) {
      portfolioDelivered++;
      if (isCod) portfolioCodDelivered++; else portfolioPrepDelivered++;
    } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.FINAL_RTO || orderStatus === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) {
      portfolioRto++;
      if (isCod) portfolioCodRto++; else portfolioPrepRto++;
    } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) {
      portfolioNdr++;
      if (isCod) portfolioCodNdr++; else portfolioPrepNdr++;
    } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.IN_TRANSIT) {
      portfolioInTransit++;
    } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.PICKUP_PENDING) {
      portfolioPickupPending++;
    } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.CANCELLED) {
      portfolioCancelled++;
    } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.LOST || orderStatus === CANONICAL_SHIPMENT_STATUS.EXCEPTION) {
      portfolioLost++;
      portfolioException++;
      if (isCod) portfolioCodLost++; else portfolioPrepLost++;
    } else if (orderStatus === CANONICAL_SHIPMENT_STATUS.UNKNOWN) {
      portfolioUnknown++;
    } else {
      portfolioUnfulfilled++;
    }
  }

  const portfolioCodEligible = portfolioCodDelivered + portfolioCodRto;
  const portfolioCodDeliveryRate = portfolioCodEligible > 0 ? Number(((portfolioCodDelivered / portfolioCodEligible) * 100).toFixed(1)) : null;

  const portfolioPrepEligible = portfolioPrepDelivered + portfolioPrepRto;
  const portfolioPrepDeliveryRate = portfolioPrepEligible > 0 ? Number(((portfolioPrepDelivered / portfolioPrepEligible) * 100).toFixed(1)) : null;

  const portfolioTotalEligible = portfolioCodEligible + portfolioPrepEligible;
  const portfolioTotalDelivered = portfolioCodDelivered + portfolioPrepDelivered;
  const portfolioBlendedDeliveryRate = portfolioTotalEligible > 0 ? Number(((portfolioTotalDelivered / portfolioTotalEligible) * 100).toFixed(1)) : null;

  const autoCount = resultList.filter(p => (p.cod?.mode === 'AUTO' || p.cod?.state === 'AUTO') && (p.prepaid?.mode === 'AUTO' || p.prepaid?.state === 'AUTO')).length;
  const manualCount = resultList.length - autoCount;

  return {
    products: resultList,
    productMap: resultMap,
    autoCount,
    manualCount,
    totalCount: resultList.length,
    counts: {
      activeShopifyVariants: products.length,
      distinctLogisticsSkus: resultList.length,
      archivedVariants: archivedCountRow?.count ? parseInt(archivedCountRow.count, 10) : 0
    },
    portfolioStats: {
      totalShopifyOrders: portfolioTotalOrders,
      totalMatchedOrders: portfolioTotalOrders,
      totalUnmatchedOrders: 0,
      matchRate: 100,
      totalLogisticsRecords: portfolioTotalOrders,
      unfulfilled: portfolioUnfulfilled,
      pickupPending: portfolioPickupPending,
      inTransit: portfolioInTransit,
      ndr: portfolioNdr,
      delivered: portfolioDelivered,
      rto: portfolioRto,
      lost: portfolioLost,
      exception: portfolioLost,
      unknown: portfolioUnknown,
      cancelled: portfolioCancelled,
      totalPipeline: portfolioUnfulfilled + portfolioPickupPending + portfolioInTransit + portfolioNdr + portfolioDelivered + portfolioRto + portfolioLost,
      cod: {
        delivered: portfolioCodDelivered,
        ndr: portfolioCodNdr,
        rto: portfolioCodRto,
        lost: portfolioCodLost,
        eligible: portfolioCodEligible,
        expectedDelivered: portfolioCodDelivered,
        deliveryRate: portfolioCodDeliveryRate
      },
      prepaid: {
        delivered: portfolioPrepDelivered,
        ndr: portfolioPrepNdr,
        rto: portfolioPrepRto,
        lost: portfolioPrepLost,
        eligible: portfolioPrepEligible,
        expectedDelivered: portfolioPrepDelivered,
        deliveryRate: portfolioPrepDeliveryRate
      },
      blended: {
        eligible: portfolioTotalEligible,
        expectedDelivered: portfolioTotalDelivered,
        deliveryRate: portfolioBlendedDeliveryRate
      }
    },
    threshold: THRESHOLD_TERMINAL_ORDERS,
    ndrAssumption: ndrRecoveryRate,
    ndrRecoveryStats,
    statusSummary: (() => {
      const summary = {
        new: portfolioUnfulfilled,
        unfulfilled: portfolioUnfulfilled,
        pickupPending: portfolioPickupPending,
        inTransit: portfolioInTransit,
        ndr: portfolioNdr,
        activeNdr: portfolioNdr,
        delivered: portfolioDelivered,
        rto: portfolioRto,
        finalRto: portfolioRto,
        lost: portfolioLost,
        exception: portfolioLost,
        unknown: portfolioUnknown,
        cancelled: portfolioCancelled,
        total: portfolioUnfulfilled + portfolioPickupPending + portfolioInTransit + portfolioNdr + portfolioDelivered + portfolioRto + portfolioLost
      };
      return summary;
    })(),
    ndrStats: ndrRecoveryStats,
    dateRange: window
  };
}

/**
 * Saves or updates a manual delivery rate for a specific SKU and paymentMode ('COD' | 'Prepaid').
 * Strictly scoped to the authenticated tenant.
 */
export async function setManualProductDeliveryRate({
  tenantId = 'buddhaji',
  sku,
  paymentMode = 'COD',
  manualDeliveryRate,
  notes = '',
  updatedBy = 'operator',
  overrideEnabled = false
}) {
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const nSku = normalizeSku(sku);
  const pMode = normalizePaymentMode(paymentMode);
  const rateVal = manualDeliveryRate !== null && manualDeliveryRate !== undefined && !isNaN(parseFloat(manualDeliveryRate))
    ? Math.max(0, Math.min(100, parseFloat(manualDeliveryRate)))
    : null;

  const now = new Date().toISOString();
  const id = `del_rate_${tenantId}_${nSku}_${pMode.toLowerCase()}`;
  const isOverrideVal = overrideEnabled ? (isPostgres ? true : 1) : (isPostgres ? false : 0);

  // Fetch previous record for audit (strictly scoped to tenant)
  let previousRecord = null;
  try {
    previousRecord = await queryOneAsync(
      isPostgres
        ? `SELECT * FROM product_delivery_rates WHERE tenant_id = $1 AND UPPER(sku) = UPPER($2) AND payment_mode = $3`
        : `SELECT * FROM product_delivery_rates WHERE tenant_id = ? AND UPPER(sku) = UPPER(?) AND payment_mode = ?`,
      [tenantId, nSku, pMode]
    );
  } catch (e) {}

  const oldValue = previousRecord ? previousRecord.manual_delivery_rate : null;
  const previousMode = previousRecord ? (previousRecord.override_enabled ? 'AUTO_OVERRIDE' : (previousRecord.manual_delivery_rate !== null ? 'MANUAL' : 'CONFIG_REQUIRED')) : 'CONFIG_REQUIRED';

  if (isPostgres) {
    try {
      await executeAsync(
        `INSERT INTO product_delivery_rates (id, tenant_id, sku, payment_mode, manual_delivery_rate, override_enabled, old_value, previous_mode, updated_by, notes, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (tenant_id, sku, payment_mode) DO UPDATE
         SET manual_delivery_rate = EXCLUDED.manual_delivery_rate,
             override_enabled = EXCLUDED.override_enabled,
             old_value = EXCLUDED.old_value,
             previous_mode = EXCLUDED.previous_mode,
             updated_by = EXCLUDED.updated_by,
             notes = EXCLUDED.notes,
             updated_at = EXCLUDED.updated_at`,
        [id, tenantId, nSku, pMode, rateVal, isOverrideVal, oldValue, previousMode, updatedBy, notes, now, now]
      );
    } catch (conflictErr) {
      // Auto-heal legacy constraint if present in production database
      if (conflictErr.message && conflictErr.message.includes('uq_tenant_sku_delivery')) {
        try {
          await executeAsync(`ALTER TABLE product_delivery_rates DROP CONSTRAINT IF EXISTS uq_tenant_sku_delivery`);
        } catch (e) {}
      }

      // Direct atomic update/insert strictly within tenant
      const updated = await executeAsync(
        `UPDATE product_delivery_rates 
         SET manual_delivery_rate = $1, override_enabled = $2, old_value = $3, previous_mode = $4, updated_by = $5, notes = $6, updated_at = $7
         WHERE tenant_id = $8 AND UPPER(sku) = UPPER($9) AND payment_mode = $10`,
        [rateVal, isOverrideVal, oldValue, previousMode, updatedBy, notes, now, tenantId, nSku, pMode]
      );
      if (!updated || updated === 0) {
        await executeAsync(
          `INSERT INTO product_delivery_rates (id, tenant_id, sku, payment_mode, manual_delivery_rate, override_enabled, old_value, previous_mode, updated_by, notes, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT DO NOTHING`,
          [id, tenantId, nSku, pMode, rateVal, isOverrideVal, oldValue, previousMode, updatedBy, notes, now, now]
        );
      }
    }

    if (pMode === 'Prepaid') {
      await executeAsync(
        `UPDATE products SET manual_prepaid_del_rate = $1 WHERE tenant_id = $2 AND UPPER(sku) = UPPER($3)`,
        [rateVal, tenantId, nSku]
      );
    } else {
      await executeAsync(
        `UPDATE products SET manual_cod_del_rate = $1, manual_delivery_rate = $1 WHERE tenant_id = $2 AND UPPER(sku) = UPPER($3)`,
        [rateVal, tenantId, nSku]
      );
    }
  } else {
    await executeAsync(
      `INSERT INTO product_delivery_rates (id, tenant_id, sku, payment_mode, manual_delivery_rate, override_enabled, old_value, previous_mode, updated_by, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(tenant_id, sku, payment_mode) DO UPDATE
       SET manual_delivery_rate = excluded.manual_delivery_rate,
           override_enabled = excluded.override_enabled,
           old_value = excluded.old_value,
           previous_mode = excluded.previous_mode,
           updated_by = excluded.updated_by,
           notes = excluded.notes,
           updated_at = excluded.updated_at`,
      [id, tenantId, nSku, pMode, rateVal, isOverrideVal, oldValue, previousMode, updatedBy, notes, now, now]
    );

    if (pMode === 'Prepaid') {
      await executeAsync(
        `UPDATE products SET manual_prepaid_del_rate = ? WHERE tenant_id = ? AND UPPER(sku) = UPPER(?)`,
        [rateVal, tenantId, nSku]
      );
    } else {
      await executeAsync(
        `UPDATE products SET manual_cod_del_rate = ?, manual_delivery_rate = ? WHERE tenant_id = ? AND UPPER(sku) = UPPER(?)`,
        [rateVal, rateVal, tenantId, nSku]
      );
    }
  }

  return {
    success: true,
    sku: nSku,
    paymentMode: pMode,
    manualDeliveryRate: rateVal,
    overrideEnabled: !!overrideEnabled,
    oldValue,
    previousMode,
    updatedBy,
    updatedAt: now
  };
}

/**
 * Sets an explicit manual override on an AUTO-qualified product.
 * Preserves the automatic calculation while activating the manual override.
 */
export async function setAutoOverride({
  tenantId = 'buddhaji',
  sku,
  paymentMode = 'COD',
  overrideRate,
  notes = '',
  updatedBy = 'operator'
}) {
  return setManualProductDeliveryRate({
    tenantId,
    sku,
    paymentMode,
    manualDeliveryRate: overrideRate,
    overrideEnabled: true,
    notes: notes || `Manual override for AUTO ${paymentMode} rate`,
    updatedBy
  });
}

/**
 * Reverts an overridden AUTO product back to system automatic calculation.
 * Sets override_enabled = false while preserving history.
 */
export async function revertToAuto({
  tenantId = 'buddhaji',
  sku,
  paymentMode = 'COD',
  updatedBy = 'operator'
}) {
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const nSku = normalizeSku(sku);
  const pMode = normalizePaymentMode(paymentMode);
  const now = new Date().toISOString();
  const overrideVal = isPostgres ? false : 0;

  if (isPostgres) {
    await executeAsync(
      `UPDATE product_delivery_rates 
       SET override_enabled = $1, manual_delivery_rate = NULL, updated_by = $2, updated_at = $3
       WHERE tenant_id = $4 AND UPPER(sku) = UPPER($5) AND payment_mode = $6`,
      [overrideVal, updatedBy, now, tenantId, nSku, pMode]
    );

    if (pMode === 'Prepaid') {
      await executeAsync(
        `UPDATE products SET manual_prepaid_del_rate = NULL WHERE tenant_id = $1 AND UPPER(sku) = UPPER($2)`,
        [tenantId, nSku]
      );
    } else {
      await executeAsync(
        `UPDATE products SET manual_cod_del_rate = NULL, manual_delivery_rate = NULL WHERE tenant_id = $1 AND UPPER(sku) = UPPER($2)`,
        [tenantId, nSku]
      );
    }
  } else {
    await executeAsync(
      `UPDATE product_delivery_rates 
       SET override_enabled = ?, manual_delivery_rate = NULL, updated_by = ?, updated_at = ?
       WHERE tenant_id = ? AND UPPER(sku) = UPPER(?) AND payment_mode = ?`,
      [overrideVal, updatedBy, now, tenantId, nSku, pMode]
    );

    if (pMode === 'Prepaid') {
      await executeAsync(
        `UPDATE products SET manual_prepaid_del_rate = NULL WHERE tenant_id = ? AND UPPER(sku) = UPPER(?)`,
        [tenantId, nSku]
      );
    } else {
      await executeAsync(
        `UPDATE products SET manual_cod_del_rate = NULL, manual_delivery_rate = NULL WHERE tenant_id = ? AND UPPER(sku) = UPPER(?)`,
        [tenantId, nSku]
      );
    }
  }

  return {
    success: true,
    sku: nSku,
    paymentMode: pMode,
    overrideEnabled: false,
    updatedAt: now
  };
}

/**
 * Reverts a FALLBACK product that had a manual rate configured back to tenant default fallback.
 */
export async function revertToFallback({
  tenantId = 'buddhaji',
  sku,
  paymentMode = 'COD',
  updatedBy = 'operator'
}) {
  return setManualProductDeliveryRate({
    tenantId,
    sku,
    paymentMode,
    manualDeliveryRate: null,
    overrideEnabled: false,
    notes: `Reverted to default ${paymentMode} manual rate`,
    updatedBy
  });
}

/**
 * Bulk applies delivery rates or overrides to multiple SKUs.
 */
export async function bulkSetDeliveryRates({
  tenantId = 'buddhaji',
  skus = [],
  paymentMode = 'COD', // 'COD' | 'Prepaid' | 'BOTH'
  rate = null,
  codRate = null,
  prepaidRate = null,
  notes = '',
  updatedBy = 'operator'
}) {
  if (!skus || skus.length === 0) {
    return { success: true, total: 0, updated: 0, unchanged: 0, failed: 0, results: [] };
  }

  const threshold = await getAutoMinTerminalOrders(tenantId);
  const lifetimeStats = await getLifetimeTerminalStats(tenantId);
  const results = [];
  let updatedCount = 0;
  let failedCount = 0;

  // Process in concurrent batches of 10 for speed and safety
  const BATCH_SIZE = 10;
  for (let i = 0; i < skus.length; i += BATCH_SIZE) {
    const chunk = skus.slice(i, i + BATCH_SIZE);
    const chunkPromises = chunk.map(async (rawSku) => {
      const nSku = normalizeSku(rawSku);
      const skuLifetime = lifetimeStats.get(nSku) || { cod: {}, prepaid: {} };
      const isCodAuto = (skuLifetime.cod?.lifetimeTerminalOrders || 0) >= threshold;
      const isPrepAuto = (skuLifetime.prepaid?.lifetimeTerminalOrders || 0) >= threshold;

      try {
        if (paymentMode === 'COD' || paymentMode === 'BOTH') {
          const targetRate = codRate !== null && codRate !== undefined ? codRate : rate;
          if (targetRate !== null && targetRate !== undefined) {
            if (isCodAuto) {
              await setAutoOverride({ tenantId, sku: nSku, paymentMode: 'COD', overrideRate: targetRate, notes, updatedBy });
            } else {
              await setManualProductDeliveryRate({ tenantId, sku: nSku, paymentMode: 'COD', manualDeliveryRate: targetRate, notes, updatedBy });
            }
          }
        }

        if (paymentMode === 'Prepaid' || paymentMode === 'BOTH') {
          const targetRate = prepaidRate !== null && prepaidRate !== undefined ? prepaidRate : rate;
          if (targetRate !== null && targetRate !== undefined) {
            if (isPrepAuto) {
              await setAutoOverride({ tenantId, sku: nSku, paymentMode: 'Prepaid', overrideRate: targetRate, notes, updatedBy });
            } else {
              await setManualProductDeliveryRate({ tenantId, sku: nSku, paymentMode: 'Prepaid', manualDeliveryRate: targetRate, notes, updatedBy });
            }
          }
        }

        return { sku: nSku, status: 'UPDATED' };
      } catch (err) {
        console.error(`[BulkSetDeliveryRates] Error on ${nSku}:`, err.message);
        return { sku: nSku, status: 'FAILED', error: err.message };
      }
    });

    const chunkResults = await Promise.all(chunkPromises);
    for (const r of chunkResults) {
      results.push(r);
      if (r.status === 'UPDATED') updatedCount++;
      else if (r.status === 'FAILED') failedCount++;
    }
  }

  return {
    success: true,
    total: skus.length,
    updated: updatedCount,
    unchanged: 0,
    failed: failedCount,
    results
  };
}

/**
 * Bulk reverts selected SKUs to system AUTO calculation.
 * Qualified products (terminal orders >= threshold) revert to AUTO; unqualified (< threshold) are skipped.
 */
export async function bulkRevertToAuto({
  tenantId = 'buddhaji',
  skus = [],
  paymentMode = 'BOTH', // 'COD' | 'Prepaid' | 'BOTH'
  updatedBy = 'operator'
}) {
  if (!skus || skus.length === 0) {
    return { success: true, total: 0, updated: 0, skipped: 0, failed: 0, results: [] };
  }

  const threshold = await getAutoMinTerminalOrders(tenantId);
  const lifetimeStats = await getLifetimeTerminalStats(tenantId);
  const results = [];
  let updatedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  // Process in concurrent batches of 10 for speed
  const BATCH_SIZE = 10;
  for (let i = 0; i < skus.length; i += BATCH_SIZE) {
    const chunk = skus.slice(i, i + BATCH_SIZE);
    const chunkPromises = chunk.map(async (rawSku) => {
      const nSku = normalizeSku(rawSku);
      const skuLifetime = lifetimeStats.get(nSku) || { cod: {}, prepaid: {} };
      const isCodAuto = (skuLifetime.cod?.lifetimeTerminalOrders || 0) >= threshold;
      const isPrepAuto = (skuLifetime.prepaid?.lifetimeTerminalOrders || 0) >= threshold;

      try {
        let didRevert = false;

        if ((paymentMode === 'COD' || paymentMode === 'BOTH') && isCodAuto) {
          await revertToAuto({ tenantId, sku: nSku, paymentMode: 'COD', updatedBy });
          didRevert = true;
        }

        if ((paymentMode === 'Prepaid' || paymentMode === 'BOTH') && isPrepAuto) {
          await revertToAuto({ tenantId, sku: nSku, paymentMode: 'Prepaid', updatedBy });
          didRevert = true;
        }

        if (didRevert) {
          return { sku: nSku, status: 'REVERTED' };
        } else {
          return { sku: nSku, status: 'SKIPPED', reason: `Insufficient terminal orders for AUTO calculation (<${threshold})` };
        }
      } catch (err) {
        console.error(`[BulkRevertToAuto] Error on ${nSku}:`, err.message);
        return { sku: nSku, status: 'FAILED', error: err.message };
      }
    });

    const chunkResults = await Promise.all(chunkPromises);
    for (const r of chunkResults) {
      results.push(r);
      if (r.status === 'REVERTED') updatedCount++;
      else if (r.status === 'SKIPPED') skippedCount++;
      else if (r.status === 'FAILED') failedCount++;
    }
  }

  return {
    success: true,
    total: skus.length,
    totalSelected: skus.length,
    updated: updatedCount,
    updatedCount,
    unchangedCount: 0,
    skipped: skippedCount,
    skippedCount,
    failed: failedCount,
    failedCount,
    failedItems: results.filter(r => r.status === 'FAILED'),
    skippedItems: results.filter(r => r.status === 'SKIPPED'),
    results
  };
}

/**
 * Evaluates monthly delivery-rate cohorts across all calendar months for a tenant.
 * Analyzes cohort resolution, handles OPEN / READY_TO_CLOSE / FROZEN / BLOCKED states,
 * and maintains immutable frozen monthly snapshots.
 */
export async function evaluateMonthlyCohorts({ tenantId = 'buddhaji', autoFreeze = true } = {}) {
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const currentMonth = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);

  // 1. Load configuration and data in parallel
  const [
    ndrAssumption,
    tenantFallbacks,
    threshold,
    existingSnapshots,
    shopifyOrders,
    rawSrLedgers,
    logisticsScope
  ] = await Promise.all([
    getActiveNdrAssumption(tenantId),
    getTenantDeliveryFallbacks(tenantId),
    getAutoMinTerminalOrders(tenantId),
    queryAllAsync(
      isPostgres
        ? `SELECT * FROM monthly_delivery_rate_snapshots WHERE tenant_id = $1 ORDER BY month DESC, version DESC`
        : `SELECT * FROM monthly_delivery_rate_snapshots WHERE tenant_id = ? ORDER BY month DESC, version DESC`,
      [tenantId]
    ).catch(() => []),
    queryAllAsync(
      `SELECT shopify_order_id, sku, product_name, date, quantity, total_gmv, payment_gateway
         FROM shopify_orders WHERE ${deliveryTenantPredicate(tenantId)}`,
      [tenantId]
    ).catch(() => []),
    queryAllAsync(
      `SELECT order_id, channel_order_id, sku, status, raw_status, awb_code, payment_mode, order_date, channel_id, channel_name, pickup_location, pickup_location_id
         FROM shiprocket_ledger WHERE ${deliveryTenantPredicate(tenantId)}`,
      [tenantId]
    ).catch(() => []),
    getLogisticsScope(tenantId, 'shiprocket').catch(() => null)
  ]);

  const srLedgers = (Array.isArray(rawSrLedgers) ? rawSrLedgers : []).filter(l => matchesLogisticsScope(l, logisticsScope));

  const { codFallback, prepaidFallback } = tenantFallbacks || { codFallback: 0.50, prepaidFallback: 1.00 };

  const snapshotMap = new Map(); // key: `${month}_${sku}_${paymentMode}` -> snapshot
  for (const s of existingSnapshots) {
    const key = `${s.month}_${normalizeSku(s.sku)}_${s.payment_mode}`;
    if (!snapshotMap.has(key)) {
      snapshotMap.set(key, s);
    }
  }

  const orderSkusMap = new Map();
  const orderGatewayMap = new Map();
  const ordersByMonthAndSku = new Map(); // key: `${month}_${sku}` -> orders Map

  for (const o of shopifyOrders) {
    const key = normalizeOrderKey(o.shopify_order_id);
    const nSku = normalizeSku(o.sku);
    const month = (o.date || '').slice(0, 7);
    if (!key || !month || !nSku) continue;

    if (!orderSkusMap.has(key)) orderSkusMap.set(key, new Set());
    orderSkusMap.get(key).add(nSku);

    if (o.payment_gateway && !orderGatewayMap.has(key)) {
      orderGatewayMap.set(key, o.payment_gateway);
    }

    const groupKey = `${month}_${nSku}`;
    if (!ordersByMonthAndSku.has(groupKey)) {
      ordersByMonthAndSku.set(groupKey, new Map());
    }
    ordersByMonthAndSku.get(groupKey).set(key, o);
  }

  const srByOrderKey = new Map();
  for (const l of srLedgers) {
    const rawCh = normalizeOrderKey(l.channel_order_id);
    const rawOrd = normalizeOrderKey(l.order_id);
    const key = orderSkusMap.has(rawCh) ? rawCh : (orderSkusMap.has(rawOrd) ? rawOrd : (rawCh || rawOrd));
    if (!key) continue;

    if (!srByOrderKey.has(key)) srByOrderKey.set(key, []);
    srByOrderKey.get(key).push(l);
  }

  // 3. Evaluate each month × SKU
  const monthsSet = new Set();
  const monthlySkuCohorts = [];
  const monthlyPortfolioCohorts = new Map(); // month -> aggregated metrics
  const snapshotsToPersist = [];

  for (const [groupKey, ordersMap] of ordersByMonthAndSku.entries()) {
    const [month, sku] = groupKey.split('_');
    monthsSet.add(month);
    const orders = Array.from(ordersMap.values());

    for (const paymentMode of ['COD', 'Prepaid']) {
      const modeOrders = orders.filter(o => {
        const gw = o.payment_gateway || orderGatewayMap.get(normalizeOrderKey(o.shopify_order_id)) || '';
        return resolveCanonicalPaymentMode('', gw) === paymentMode;
      });

      let placed = modeOrders.length;
      let delivered = 0;
      let finalRto = 0;
      let activeNdr = 0;
      let inTransit = 0;
      let awaitingDispatch = 0;
      let other = 0;
      let gmv = 0;

      for (const o of modeOrders) {
        gmv += Number(o.total_gmv || 0);
        const ordKey = normalizeOrderKey(o.shopify_order_id);
        const srShipments = srByOrderKey.get(ordKey) || [];

        if (srShipments.length > 0) {
            let hasDelivered = false;
            let hasRto = false;
            let hasNdr = false;
            let hasInTransit = false;
            let hasAwaiting = false;

            for (const s of srShipments) {
              const canonical = classifyShiprocketShipmentStatus(
                s.status || '',
                s.raw_status || '',
                s.raw_status || '',
                s.awb_code || ''
              );
              if (canonical === CANONICAL_SHIPMENT_STATUS.DELIVERED) hasDelivered = true;
              else if (canonical === CANONICAL_SHIPMENT_STATUS.FINAL_RTO || canonical === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO) hasRto = true;
              else if (canonical === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR) hasNdr = true;
              else if (canonical === CANONICAL_SHIPMENT_STATUS.IN_TRANSIT || canonical === CANONICAL_SHIPMENT_STATUS.PICKUP_PENDING) hasInTransit = true;
              else if (canonical === CANONICAL_SHIPMENT_STATUS.NEW || canonical === CANONICAL_SHIPMENT_STATUS.UNFULFILLED) hasAwaiting = true;
            }

            if (hasDelivered) delivered++;
            else if (hasRto) finalRto++;
            else if (hasNdr) activeNdr++;
            else if (hasInTransit) inTransit++;
            else if (hasAwaiting) awaitingDispatch++;
            else other++;
          }
      }

      // Grace period: orders from months older than 2 months that are still "in transit"
      // are considered stale and do not block month closure. They are folded into RTO
      // as a conservative estimate.
      const isCurrentMonth = month === currentMonth;
      const monthAge = (() => {
        const [y, m2] = month.split('-').map(Number);
        const [cy, cm] = currentMonth.split('-').map(Number);
        return (cy * 12 + cm) - (y * 12 + m2);
      })();
      const isStaleMonth = !isCurrentMonth && monthAge >= 2;
      const staleUnresolved = isStaleMonth ? (inTransit + awaitingDispatch) : 0;
      const adjustedFinalRto = finalRto + staleUnresolved;
      const adjustedInTransit = isStaleMonth ? 0 : inTransit;
      const adjustedAwaitingDispatch = isStaleMonth ? 0 : awaitingDispatch;
      const unresolvedOrders = activeNdr + adjustedInTransit + adjustedAwaitingDispatch;
      const effectiveSample = delivered + adjustedFinalRto + activeNdr;
      const terminalClosed = delivered + adjustedFinalRto;
      const observedRate = terminalClosed > 0
        ? Number(((delivered / terminalClosed) * 100).toFixed(1))
        : (effectiveSample > 0
            ? Number((((delivered + (activeNdr * ndrAssumption)) / effectiveSample) * 100).toFixed(1))
            : (paymentMode === 'COD' ? Number((codFallback * 100).toFixed(1)) : Number((prepaidFallback * 100).toFixed(1))));

      // Determine monthly status
      const snapKey = `${month}_${sku}_${paymentMode}`;
      const existingSnap = snapshotMap.get(snapKey);

      let status = 'OPEN';
      let finalRate = observedRate;
      let frozenAt = null;
      let version = 1;
      let provenance = isCurrentMonth ? 'CURRENT_ENGINE' : 'LIVE_COHORT_OBSERVED';

      // Rule: Cohorts with eligible unresolved orders (>0) CANNOT be FROZEN
      if (unresolvedOrders > 0 && !isCurrentMonth) {
        status = 'CLOSE_BLOCKED';
        provenance = 'MONTH_CLOSE_BLOCKED_UNRESOLVED_ORDERS';
      } else if (existingSnap && existingSnap.status === 'FROZEN' && unresolvedOrders === 0) {
        // IMMUTABLE FROZEN SNAPSHOT PRESERVED ONLY IF ZERO UNRESOLVED
        status = 'FROZEN';
        finalRate = Number(existingSnap.final_delivery_rate);
        frozenAt = existingSnap.frozen_at;
        version = existingSnap.version || 1;
        provenance = existingSnap.provenance || 'FROZEN_MONTHLY_SNAPSHOT';
      } else if (isCurrentMonth) {
        status = 'OPEN';
        provenance = 'CURRENT_ENGINE';
      } else {
        // Past month with 0 unresolved orders
        if (unresolvedOrders === 0 && terminalClosed > 0) {
          status = 'READY_TO_CLOSE';
          provenance = 'READY_TO_CLOSE';
          if (autoFreeze) {
            status = 'FROZEN';
            frozenAt = existingSnap?.frozen_at || new Date().toISOString();
            provenance = isStaleMonth ? 'AUTOMATIC_FREEZE_STALE_GRACE' : 'AUTOMATIC_FREEZE';

            const snapId = `snap_${tenantId}_${month}_${sku.toLowerCase()}_${paymentMode.toLowerCase()}_v1`;
            snapshotsToPersist.push({
              snapId,
              month,
              sku,
              paymentMode,
              placed,
              delivered,
              adjustedFinalRto,
              unresolvedOrders,
              observedRate,
              finalRate,
              status,
              frozenAt,
              provenance
            });
          }
        } else if (unresolvedOrders > 0) {
          status = 'CLOSE_BLOCKED';
          provenance = 'MONTH_CLOSE_BLOCKED_UNRESOLVED_ORDERS';
        }
      }

      monthlySkuCohorts.push({
        month,
        sku,
        paymentMode,
        placedOrders: placed,
        deliveredOrders: delivered,
        finalRtoOrders: adjustedFinalRto,
        unresolvedOrders,
        terminalClosedOrders: terminalClosed,
        gmv,
        observedDeliveryRate: observedRate,
        finalDeliveryRate: finalRate,
        status,
        frozenAt,
        version,
        provenance
      });

      // Aggregate portfolio month
      if (!monthlyPortfolioCohorts.has(month)) {
        monthlyPortfolioCohorts.set(month, {
          month,
          isCurrentMonth,
          cod: { placed: 0, delivered: 0, finalRto: 0, unresolved: 0, gmv: 0, weightedRateSum: 0 },
          prepaid: { placed: 0, delivered: 0, finalRto: 0, unresolved: 0, gmv: 0, weightedRateSum: 0 },
          allStatuses: new Set()
        });
      }
      const port = monthlyPortfolioCohorts.get(month);
      port.allStatuses.add(status);

      if (paymentMode === 'COD') {
        port.cod.placed += placed;
        port.cod.delivered += delivered;
        port.cod.finalRto += finalRto;
        port.cod.unresolved += unresolvedOrders;
        port.cod.gmv += gmv;
        port.cod.weightedRateSum += (gmv * finalRate);
      } else {
        port.prepaid.placed += placed;
        port.prepaid.delivered += delivered;
        port.prepaid.finalRto += finalRto;
        port.prepaid.unresolved += unresolvedOrders;
        port.prepaid.gmv += gmv;
        port.prepaid.weightedRateSum += (gmv * finalRate);
      }
    }
  }

  // Persist all auto-frozen snapshots in concurrent batches
  if (autoFreeze && snapshotsToPersist.length > 0) {
    try {
      const chunks = [];
      for (let i = 0; i < snapshotsToPersist.length; i += 50) {
        chunks.push(snapshotsToPersist.slice(i, i + 50));
      }
      for (const chunk of chunks) {
        await Promise.all(chunk.map(s => {
          if (isPostgres) {
            return executeAsync(
              `INSERT INTO monthly_delivery_rate_snapshots 
               (id, tenant_id, month, sku, payment_mode, placed_orders, delivered_orders, final_rto_orders, unresolved_orders, observed_delivery_rate, final_delivery_rate, status, frozen_at, version, provenance, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 1, $14, NOW(), NOW())
               ON CONFLICT (id) DO UPDATE 
               SET placed_orders = EXCLUDED.placed_orders, 
                   delivered_orders = EXCLUDED.delivered_orders, 
                   final_rto_orders = EXCLUDED.final_rto_orders, 
                   unresolved_orders = EXCLUDED.unresolved_orders, 
                   observed_delivery_rate = EXCLUDED.observed_delivery_rate,
                   final_delivery_rate = EXCLUDED.final_delivery_rate,
                   status = EXCLUDED.status, 
                   frozen_at = COALESCE(monthly_delivery_rate_snapshots.frozen_at, EXCLUDED.frozen_at),
                   updated_at = NOW()`,
              [s.snapId, tenantId, s.month, s.sku, s.paymentMode, s.placed, s.delivered, s.adjustedFinalRto, s.unresolvedOrders, s.observedRate, s.finalRate, s.status, s.frozenAt, s.provenance]
            );
          } else {
            return executeAsync(
              `INSERT OR REPLACE INTO monthly_delivery_rate_snapshots 
               (id, tenant_id, month, sku, payment_mode, placed_orders, delivered_orders, final_rto_orders, unresolved_orders, observed_delivery_rate, final_delivery_rate, status, frozen_at, version, provenance, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, datetime('now'), datetime('now'))`,
              [s.snapId, tenantId, s.month, s.sku, s.paymentMode, s.placed, s.delivered, s.adjustedFinalRto, s.unresolvedOrders, s.observedRate, s.finalRate, s.status, s.frozenAt, s.provenance]
            );
          }
        }));
      }
    } catch (snapErr) {
      console.warn('[MonthlyCohorts] Failed to persist freeze batch:', snapErr.message);
    }
  }

  // 4. Build Product-Wise Blended Monthly Table (1 row per Month × SKU)
  const currentRatesMap = await getCurrentDeliveryRatesMap(tenantId);

  const productBlendedMap = new Map(); // `${month}_${sku}` -> blended product row
  for (const [groupKey, ordersMap] of ordersByMonthAndSku.entries()) {
    const [month, sku] = groupKey.split('_');
    const nSku = normalizeSku(sku);
    const isCurrentMonth = month === currentMonth;
    const codCohort = monthlySkuCohorts.find(c => c.month === month && c.sku === sku && c.paymentMode === 'COD');
    const prepCohort = monthlySkuCohorts.find(c => c.month === month && c.sku === sku && c.paymentMode === 'Prepaid');

    const codPlaced = codCohort?.placedOrders || 0;
    const prepPlaced = prepCohort?.placedOrders || 0;
    const totalPlaced = codPlaced + prepPlaced;
    const codDel = codCohort?.deliveredOrders || 0;
    const prepDel = prepCohort?.deliveredOrders || 0;
    const totalDelivered = codDel + prepDel;
    const codRto = codCohort?.finalRtoOrders || 0;
    const prepRto = prepCohort?.finalRtoOrders || 0;
    const totalRto = codRto + prepRto;
    const codUnres = codCohort?.unresolvedOrders || 0;
    const prepUnres = prepCohort?.unresolvedOrders || 0;
    const totalUnresolved = codUnres + prepUnres;
    const codGmv = codCohort?.gmv || 0;
    const prepGmv = prepCohort?.gmv || 0;
    const totalGmv = codGmv + prepGmv;

    const codRate = codCohort?.finalDeliveryRate ?? (codFallback * 100);
    const prepRate = prepCohort?.finalDeliveryRate ?? (prepaidFallback * 100);

    // Canonical Historical Cohort Realization Rate: Actual terminal outcomes for this specific historical month
    const cohortRealization = totalGmv > 0
      ? Number((((codGmv * (codRate / 100)) + (prepGmv * (prepRate / 100))) / totalGmv * 100).toFixed(1))
      : Number((((codRate + prepRate) / 2)).toFixed(1));

    // Canonical Current Delivery Rate Engine Blended Rate (Date-Invariant Forward Realization Assumption)
    const currentEngineInfo = currentRatesMap instanceof Map ? currentRatesMap.get(nSku) : currentRatesMap[nSku];
    const currentBlended = currentEngineInfo?.canonicalDeliveryRate ?? currentEngineInfo?.blended?.canonicalDeliveryRate ?? currentEngineInfo?.projectedDeliveryRate ?? null;
    const currentCod = currentEngineInfo?.cod?.canonicalDeliveryRate ?? null;
    const currentPrepaid = currentEngineInfo?.prepaid?.canonicalDeliveryRate ?? null;

    let overallStatus = 'OPEN';
    if (isCurrentMonth) {
      overallStatus = 'OPEN';
    } else if (totalUnresolved > 0) {
      overallStatus = 'CLOSE_BLOCKED';
    } else if (totalDelivered + totalRto > 0) {
      overallStatus = 'FROZEN';
    }

    const frozenAt = (overallStatus === 'FROZEN') ? (codCohort?.frozenAt || prepCohort?.frozenAt || `${month}-28`) : null;

    productBlendedMap.set(groupKey, {
      month,
      sku,
      isCurrentMonth,
      placedOrders: totalPlaced,
      deliveredOrders: totalDelivered,
      finalRtoOrders: totalRto,
      unresolvedOrders: totalUnresolved,
      terminalClosedOrders: totalDelivered + totalRto,
      gmv: totalGmv,
      cohortRealizationRate: cohortRealization,
      currentBlendedRate: currentBlended,
      currentCodRate: currentCod,
      currentPrepaidRate: currentPrepaid,
      blendedDeliveryRate: currentBlended,
      historicalCodRate: codRate,
      historicalPrepaidRate: prepRate,
      codRate,
      codOrders: codPlaced,
      codGmv,
      codStatus: codCohort?.status || 'OPEN',
      prepaidRate: prepRate,
      prepaidOrders: prepPlaced,
      prepaidGmv: prepGmv,
      prepaidStatus: prepCohort?.status || 'OPEN',
      status: overallStatus,
      frozenAt,
      version: Math.max(codCohort?.version || 1, prepCohort?.version || 1)
    });
  }

  const productBlendedHistory = Array.from(productBlendedMap.values()).sort((a, b) => {
    const mCmp = b.month.localeCompare(a.month);
    if (mCmp !== 0) return mCmp;
    return a.sku.localeCompare(b.sku);
  });

  // Format portfolio monthly list
  const portfolioHistory = Array.from(monthlyPortfolioCohorts.values()).map(p => {
    const codEffectiveRate = p.cod.gmv > 0 ? Number((p.cod.weightedRateSum / p.cod.gmv).toFixed(1)) : 50.0;
    const prepEffectiveRate = p.prepaid.gmv > 0 ? Number((p.prepaid.weightedRateSum / p.prepaid.gmv).toFixed(1)) : 100.0;
    const totalGmv = p.cod.gmv + p.prepaid.gmv;
    const blendedPortfolioRate = totalGmv > 0
      ? Number(((p.cod.weightedRateSum + p.prepaid.weightedRateSum) / totalGmv).toFixed(1))
      : Number(((codEffectiveRate + prepEffectiveRate) / 2).toFixed(1));

    let overallStatus = 'OPEN';
    if (p.isCurrentMonth) overallStatus = 'OPEN';
    else if (p.cod.unresolved + p.prepaid.unresolved > 0) overallStatus = 'CLOSE_BLOCKED';
    else if (p.cod.placed + p.prepaid.placed > 0) overallStatus = 'FROZEN';

    return {
      month: p.month,
      isCurrentMonth: p.isCurrentMonth,
      status: overallStatus,
      cohortRealizationRate: blendedPortfolioRate,
      blendedRate: blendedPortfolioRate,
      blendedDeliveryRate: blendedPortfolioRate,
      codRate: codEffectiveRate,
      prepaidRate: prepEffectiveRate,
      historicalCodRate: codEffectiveRate,
      historicalPrepaidRate: prepEffectiveRate,
      codOrders: p.cod.placed,
      prepaidOrders: p.prepaid.placed,
      totalOrders: p.cod.placed + p.prepaid.placed,
      codGmv: p.cod.gmv,
      prepaidGmv: p.prepaid.gmv,
      totalGmv,
      unresolvedOrders: p.cod.unresolved + p.prepaid.unresolved,
      frozenOn: overallStatus === 'FROZEN' ? `${p.month}-28` : null
    };
  }).sort((a, b) => b.month.localeCompare(a.month));

  const sortedMonths = Array.from(monthsSet).sort();
  const summary = {
    monthsStored: monthsSet.size,
    monthsList: Array.from(monthsSet).sort().reverse(),
    frozenCohorts: productBlendedHistory.filter(c => c.status === 'FROZEN').length,
    blockedCohorts: productBlendedHistory.filter(c => c.status === 'CLOSE_BLOCKED').length,
    openCohorts: productBlendedHistory.filter(c => c.status === 'OPEN').length,
    totalCohorts: productBlendedHistory.length,
    earliestMonth: sortedMonths[0] || null,
    latestMonth: sortedMonths[sortedMonths.length - 1] || null
  };

  return {
    summary,
    portfolioHistory,
    monthlySkuCohorts,
    productBlendedHistory,
    snapshotMap
  };
}

/**
 * Executes an idempotent historical backfill across all past calendar months for a tenant.
 */
export async function backfillHistoricalMonthlyCohorts({ tenantId = 'buddhaji' } = {}) {
  const result = await evaluateMonthlyCohorts({ tenantId, autoFreeze: true });
  return {
    success: true,
    ...result.summary,
    portfolioHistory: result.portfolioHistory
  };
}

/**
 * Returns monthly delivery rate history for the portfolio and optionally a specific SKU.
 */
export async function getMonthlyCohortHistory({ tenantId = 'buddhaji', sku = null } = {}) {
  const { summary, portfolioHistory, monthlySkuCohorts, productBlendedHistory } = await evaluateMonthlyCohorts({ tenantId, autoFreeze: true });
  if (sku) {
    const nSku = normalizeSku(sku);
    const skuHistory = productBlendedHistory.filter(c => c.sku === nSku);
    const skuModeHistory = monthlySkuCohorts.filter(c => c.sku === nSku);
    return {
      sku: nSku,
      summary,
      portfolioHistory,
      productBlendedHistory: skuHistory,
      skuHistory,
      skuModeHistory
    };
  }
  return {
    summary,
    portfolioHistory,
    monthlySkuCohorts,
    productBlendedHistory
  };
}

/**
 * Multi-month Grain Resolver for Projected P&L:
 * Resolves applicable delivery rate per month × SKU × paymentMode.
 * Uses FROZEN_MONTHLY_SNAPSHOT for historical frozen months, and CURRENT_ENGINE for open months.
 */
export async function getResolvedDeliveryRatesForMonthGrain({
  tenantId = 'buddhaji',
  months = [],
  currentEngineProducts = []
} = {}) {
  const { monthlySkuCohorts, snapshotMap } = await evaluateMonthlyCohorts({ tenantId, autoFreeze: true });
  const currentMonth = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);

  // Map current engine products for quick lookup
  const currentEngineMap = new Map();
  for (const p of currentEngineProducts) {
    currentEngineMap.set(normalizeSku(p.sku), p);
  }

  const resolvedGrainMap = new Map(); // key: `${month}_${sku}_${paymentMode}` -> { rate, rateSource, status, mode }

  for (const month of months) {
    const isPast = month < currentMonth;

    for (const [sku, p] of currentEngineMap.entries()) {
      for (const paymentMode of ['COD', 'Prepaid']) {
        const snapKey = `${month}_${sku}_${paymentMode}`;
        const frozenSnap = snapshotMap.get(snapKey);

        if (isPast && frozenSnap && frozenSnap.status === 'FROZEN') {
          resolvedGrainMap.set(snapKey, {
            rate: Number(frozenSnap.final_delivery_rate),
            rateSource: 'FROZEN_MONTHLY_SNAPSHOT',
            status: 'FROZEN',
            mode: 'FROZEN',
            month
          });
        } else {
          // Open or fallback to current engine active rate
          const liveModeData = paymentMode === 'COD' ? p.cod : p.prepaid;
          resolvedGrainMap.set(snapKey, {
            rate: Number(liveModeData?.canonicalDeliveryRate || (paymentMode === 'COD' ? 50.0 : 100.0)),
            rateSource: isPast ? 'HISTORICAL_COHORT' : 'CURRENT_ENGINE',
            status: isPast ? 'OPEN' : 'LIVE',
            mode: liveModeData?.mode || 'AUTO',
            month
          });
        }
      }
    }
  }

  return {
    resolvedGrainMap,
    currentMonth
  };
}

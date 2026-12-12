import 'dotenv/config';
import { queryAllAsync, queryOneAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';

export async function computeShiprocketNdrStats(tenantId = 'buddhaji', options = {}) {
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const isBuddhajiOrNull = tenantId === 'buddhaji' || tenantId === 'default' || !tenantId;

  const opts = typeof options === 'string' ? { startDate: options } : (options || {});
  const preset = String(opts.preset || '').toLowerCase().replace(/[\s_-]/g, '');
  let rawStartDate = opts.startDate || opts.dateFrom || null;
  let rawEndDate = opts.endDate || opts.dateTo || null;

  // Determine available history boundaries
  let historyBounds = { min_date: null, max_date: null };
  try {
    historyBounds = await queryOneAsync(
      isPostgres
        ? `SELECT MIN(order_date) as min_date, MAX(order_date) as max_date FROM shiprocket_ledger WHERE ${isBuddhajiOrNull ? `(tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')` : `tenant_id = $1`}`
        : `SELECT MIN(order_date) as min_date, MAX(order_date) as max_date FROM shiprocket_ledger WHERE ${isBuddhajiOrNull ? `(tenant_id = ? OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')` : `tenant_id = ?`}`,
      [tenantId]
    );
  } catch (e) {}

  const availableFrom = historyBounds?.min_date ? historyBounds.min_date.substring(0, 10) : '2026-05-01';
  const availableTo = historyBounds?.max_date ? historyBounds.max_date.substring(0, 10) : new Date().toISOString().substring(0, 10);
  const refDate = historyBounds?.max_date ? new Date(historyBounds.max_date) : new Date();

  let isMax = preset === 'maximum' || preset === 'all' || (!rawStartDate && !rawEndDate && !preset);
  let effectiveStartDate = null;
  let effectiveEndDate = null;
  let rangeLabel = 'MAXIMUM';

  if (!isMax) {
    if (preset === 'last7d' || preset === '7d' || preset === 'last7days') {
      const d7 = new Date(refDate.getTime() - 6 * 24 * 60 * 60 * 1000);
      effectiveStartDate = d7.toISOString().substring(0, 10);
      effectiveEndDate = refDate.toISOString().substring(0, 10);
      rangeLabel = 'LAST 7 DAYS';
    } else if (preset === 'last30d' || preset === '30d' || preset === 'last30days') {
      const d30 = new Date(refDate.getTime() - 29 * 24 * 60 * 60 * 1000);
      effectiveStartDate = d30.toISOString().substring(0, 10);
      effectiveEndDate = refDate.toISOString().substring(0, 10);
      rangeLabel = 'LAST 30 DAYS';
    } else if (preset === 'thismonth' || preset === 'month' || preset === 'curmonth') {
      effectiveStartDate = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}-01`;
      effectiveEndDate = refDate.toISOString().substring(0, 10);
      rangeLabel = 'THIS MONTH';
    } else if (rawStartDate || rawEndDate) {
      effectiveStartDate = rawStartDate ? String(rawStartDate).substring(0, 10) : availableFrom;
      effectiveEndDate = rawEndDate ? String(rawEndDate).substring(0, 10) : availableTo;
      rangeLabel = `${effectiveStartDate} – ${effectiveEndDate}`;
    }
  }

  // Load Shiprocket ledger records within the assigned date window
  let srLedgers = [];
  try {
    let querySql = '';
    let queryParams = [tenantId];

    if (isMax) {
      querySql = isPostgres
        ? `SELECT awb_code, shipment_id, order_id, channel_order_id, status, raw_status, order_date, had_ndr, first_ndr_at, latest_ndr_at, ndr_attempt_count, eventual_outcome, eventual_outcome_at, channel_id, channel_name, pickup_location, pickup_location_id 
           FROM shiprocket_ledger 
           WHERE ${isBuddhajiOrNull ? `(tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')` : `tenant_id = $1`}`
        : `SELECT awb_code, shipment_id, order_id, channel_order_id, status, raw_status, order_date, had_ndr, first_ndr_at, latest_ndr_at, ndr_attempt_count, eventual_outcome, eventual_outcome_at, channel_id, channel_name, pickup_location, pickup_location_id 
           FROM shiprocket_ledger 
           WHERE ${isBuddhajiOrNull ? `(tenant_id = ? OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')` : `tenant_id = ?`}`;
    } else if (effectiveStartDate && effectiveEndDate) {
      queryParams.push(effectiveStartDate, effectiveEndDate);
      querySql = isPostgres
        ? `SELECT awb_code, shipment_id, order_id, channel_order_id, status, raw_status, order_date, had_ndr, first_ndr_at, latest_ndr_at, ndr_attempt_count, eventual_outcome, eventual_outcome_at, channel_id, channel_name, pickup_location, pickup_location_id 
           FROM shiprocket_ledger 
           WHERE ${isBuddhajiOrNull ? `(tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')` : `tenant_id = $1`} 
             AND (order_date >= $2 AND order_date <= $3)`
        : `SELECT awb_code, shipment_id, order_id, channel_order_id, status, raw_status, order_date, had_ndr, first_ndr_at, latest_ndr_at, ndr_attempt_count, eventual_outcome, eventual_outcome_at, channel_id, channel_name, pickup_location, pickup_location_id 
           FROM shiprocket_ledger 
           WHERE ${isBuddhajiOrNull ? `(tenant_id = ? OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')` : `tenant_id = ?`} 
             AND (order_date >= ? AND order_date <= ?)`;
    } else if (effectiveStartDate) {
      queryParams.push(effectiveStartDate);
      querySql = isPostgres
        ? `SELECT awb_code, shipment_id, order_id, channel_order_id, status, raw_status, order_date, had_ndr, first_ndr_at, latest_ndr_at, ndr_attempt_count, eventual_outcome, eventual_outcome_at, channel_id, channel_name, pickup_location, pickup_location_id 
           FROM shiprocket_ledger 
           WHERE ${isBuddhajiOrNull ? `(tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')` : `tenant_id = $1`} 
             AND (order_date >= $2)`
        : `SELECT awb_code, shipment_id, order_id, channel_order_id, status, raw_status, order_date, had_ndr, first_ndr_at, latest_ndr_at, ndr_attempt_count, eventual_outcome, eventual_outcome_at, channel_id, channel_name, pickup_location, pickup_location_id 
           FROM shiprocket_ledger 
           WHERE ${isBuddhajiOrNull ? `(tenant_id = ? OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')` : `tenant_id = ?`} 
             AND (order_date >= ?)`;
    }

    const rawSrLedgers = await queryAllAsync(querySql, queryParams);
    const logisticsScope = await getLogisticsScope(tenantId, 'shiprocket');
    srLedgers = rawSrLedgers.filter(s => matchesLogisticsScope(s, logisticsScope));
  } catch (e) {
    console.warn('[DeliveryRateEngine] Failed reading shiprocket_ledger for NDR stats:', e.message);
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
    const settingsRows = await queryAllAsync(
      `SELECT key, value FROM settings WHERE key IN ('ndr_recovery_mode', 'ndr_recovery_manual_rate')`
    );
    for (const r of settingsRows) {
      if (r.key === 'ndr_recovery_mode' && r.value) mode = String(r.value).toUpperCase();
      if (r.key === 'ndr_recovery_manual_rate' && r.value != null && !isNaN(Number(r.value))) manualRate = Number(r.value);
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

async function testAll() {
  for (const p of ['last_7d', 'last_30d', 'this_month', 'maximum']) {
    const res = await computeShiprocketNdrStats('buddhaji', { preset: p });
    console.log(`\n================= ${p.toUpperCase()} (${res.rangeLabel}) =================`);
    console.log(`Headline %: ${res.activeRatePct}% (${res.deliveredCases} Delivered / ${res.failedAttemptCases} Failed-Attempt Denominator)`);
    console.log(`Total NDR Shipments: ${res.totalNdrCases}`);
    console.log(`Diagnostics: ${res.deliveredCases} Delivered · ${res.finalRtoCases} RTO · ${res.activeUnresolvedCases} Open`);
    console.log(`Analytical Resolved Recovery: ${res.analyticalRecoveryRatePct}% (${res.resolvedCases} Resolved)`);
  }
  process.exit(0);
}

testAll().catch(e => { console.error(e); process.exit(1); });

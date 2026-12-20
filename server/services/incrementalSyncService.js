import { queryOneAsync, queryAllAsync, executeAsync } from '../db/database.js';
import { countShopifyOrders, getShopifyCredentials, getKolkataDateString, normalizeShopifyDates, resolveLineItemProduct, syncLiveShopifyOrders, syncShopifyCatalog } from './shopifyService.js';
import { getConnectorDecryptedCredentials } from './connectionManager.js';
import { getMetaCredentials, resolveInsightAttribution, syncLiveMetaInsights } from './metaAdsService.js';
import { getShiprocketAuthToken, getShiprocketShipments, getShiprocketOrders, getShiprocketStoreScope, isShipmentInStoreScope, normalizeShiprocketStatus, backfillShiprocketNdrEventHistory, saveShiprocketOrderGeography } from './shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from './logisticsScopeService.js';
import { classifyShiprocketShipmentStatus } from './shiprocketClassifier.js';
import { getKolkataTodayString, normalizeRawDateToIso, resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { readShipmentCharges } from './shiprocketFreight.js';
import { readScopedLorrigoOrders } from './fulfillmentReadService.js';

const syncProviders = ['shopify', 'meta', 'shiprocket', 'lorrigo'];
const syncEligibleStatuses = new Set(['CONNECTED', 'ERROR', 'STALE', 'SYNCING']);

async function getSyncConnectionStatuses(tenantId) {
  const rows = await queryAllAsync(`SELECT provider, status, enabled, credentials_encrypted IS NOT NULL AS has_credentials
                                   FROM tenant_connections WHERE tenant_id = ?`, [tenantId]);
  const stored = new Map(rows.map(row => [row.provider, row]));
  const legacy = tenantId === 'buddhaji' ? {
    shopify: getShopifyCredentials().isConfigured,
    meta: getMetaCredentials().isConfigured,
    shiprocket: Boolean(process.env.SHIPROCKET_API_EMAIL && process.env.SHIPROCKET_API_PASSWORD)
  } : {};
  return Object.fromEntries(syncProviders.map(provider => {
    const row = stored.get(provider);
    if (row?.status === 'DISCONNECTED' || row?.enabled === false) return [provider, 'DISCONNECTED'];
    if (syncEligibleStatuses.has(row?.status)) return [provider, row.status];
    return [provider, row?.has_credentials || legacy[provider] ? 'CONNECTED' : 'NEEDS_CONFIGURATION'];
  }));
}

/**
 * Helper to get/set tenant connector state in settings table
 */
function parseConnectorState(value) {
  const empty = {
    lastSyncStartedAt: null, lastSyncCompletedAt: null, lastSuccessAt: null,
    lastFailureAt: null, lastSourceCursor: null, freshnessStatus: 'STALE', recordsSynced: 0
  };
  try {
    return { ...empty, ...JSON.parse(value ?? 'null') };
  } catch {
    return empty;
  }
}

const connectorStateKey = (tenantId, provider) => `sync_state_${provider}_${tenantId}`;

async function getConnectorState(tenantId, provider) {
  const row = await queryOneAsync('SELECT value FROM settings WHERE key = ?', [connectorStateKey(tenantId, provider)]);
  return parseConnectorState(row?.value);
}

async function setConnectorState(tenantId, provider, state) {
  const key = connectorStateKey(tenantId, provider);
  const val = JSON.stringify(state);
  await executeAsync(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, val]
  );
}

/**
 * Calculates provider freshness status based on lastSuccessAt
 */
// Compares what a sync read with the provider's own total and with what Looma stores for the range.
export function verifySyncCounts({ unit, providerTotal = null, read, stored = null, expectedStored = read, problems = [] }) {
  const issues = [...problems];
  if (providerTotal != null && read !== providerTotal) issues.push(`read ${read} of ${providerTotal} ${unit}`);
  if (stored != null && stored !== expectedStored) issues.push(`Looma stores ${stored} ${unit} for this range, expected ${expectedStored}`);
  const counted = providerTotal != null ? `${read} of ${providerTotal}` : `${read}`;
  return {
    unit, providerTotal, read, stored, matched: issues.length === 0,
    message: issues.length ? issues.join('; ') : `${counted} ${unit} verified`
  };
}

function withVerification(result, verification) {
  return verification.matched
    ? { ...result, verification }
    : { ...result, success: false, verification, error: `Verification failed: ${verification.message}.` };
}

export function calculateFreshnessStatus(lastSuccessAt) {
  if (!lastSuccessAt) return 'STALE';
  const ageMs = Date.now() - new Date(lastSuccessAt).getTime();
  const minutes = ageMs / (1000 * 60);

  if (minutes <= 15) return 'LIVE';
  if (minutes <= 120) return 'FRESH';
  if (minutes <= 720) return 'AGING';
  return 'STALE';
}

/**
 * Returns complete freshness contract for all providers
 */
export async function getConnectorFreshnessContract(tenantId, rangeContext = {}) {
  const cleanTenantId = (tenantId || 'buddhaji').trim();
  const stateKeys = syncProviders.map(provider => connectorStateKey(cleanTenantId, provider));
  const [statuses, rows] = await Promise.all([
    getSyncConnectionStatuses(cleanTenantId),
    queryAllAsync('SELECT key, value FROM settings WHERE key IN (?, ?, ?, ?)', stateKeys)
  ]);
  const statesByKey = new Map(rows.map(row => [row.key, row.value]));
  const states = stateKeys.map(key => parseConnectorState(statesByKey.get(key)));

  const todayStr = getKolkataTodayString();
  const isMutableWindow = !rangeContext.cleanEnd || rangeContext.cleanEnd >= todayStr;

  return {
    dataAsOf: new Date().toISOString(),
    isMutableWindow,
    overallFreshness: calculateFreshnessStatus(states[0].lastSuccessAt),
    providers: Object.fromEntries(syncProviders.map((provider, index) => {
      const { lastSyncStartedAt, lastSyncCompletedAt, lastSuccessAt, lastFailureAt, lastSourceCursor } = states[index];
      return [provider, {
        connectionStatus: statuses[provider], dataFreshness: calculateFreshnessStatus(lastSuccessAt),
        lastSyncStartedAt, lastSyncCompletedAt, lastSuccessAt, lastFailureAt, lastSourceCursor
      }];
    }))
  };
}

/**
 * Incremental Shopify Sync: Synchronizes active date window and recent updates with multi-tenant credentials
 */
export async function syncShopifyIncremental(tenantId, options = {}) {
  const cleanTenantId = (tenantId || 'buddhaji').trim();
  let creds = await getConnectorDecryptedCredentials({ tenantId: cleanTenantId, provider: 'shopify' }).catch(() => null);
  if (!creds && cleanTenantId === 'buddhaji') {
    creds = getShopifyCredentials();
  }
  if (!creds || !creds.storeDomain || !creds.accessToken) {
    return { success: false, error: 'Shopify credentials not configured' };
  }

  const startTime = new Date().toISOString();
  const state = await getConnectorState(cleanTenantId, 'shopify');
  state.lastSyncStartedAt = startTime;
  await setConnectorState(cleanTenantId, 'shopify', state);

  try {
    let dateFrom = options.dateFrom || options.startDate;
    let dateTo = options.dateTo || options.endDate;

    if (options.scope === 'recent' || options.isQuick) {
      const days = options.days || 3;
      const today = getKolkataTodayString();
      const [y, m, d] = today.split('-').map(Number);
      dateFrom = new Date(Date.UTC(y, m - 1, d) - (days * 24 * 3600 * 1000)).toISOString().split('T')[0];
      dateTo = today;
    } else if (options.preset || (!dateFrom && !dateTo && !options.updatedSince)) {
      const { cleanStart, cleanEnd } = resolveCanonicalDateRange({
        preset: options.preset || 'last30d',
        startDate: dateFrom,
        endDate: dateTo
      });
      dateFrom = cleanStart;
      dateTo = cleanEnd;
    }

    let updatedSince = options.updatedSince;
    if (options.verify) {
      // A full-range read returns the current state of every order created in the range.
      updatedSince = null;
    } else if (!updatedSince && (options.scope === 'recent' || options.isQuick)) {
      const days = options.days || 3;
      updatedSince = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
    } else if (!updatedSince && state.lastSuccessAt) {
      // 15-minute lookback buffer for safety
      updatedSince = new Date(new Date(state.lastSuccessAt).getTime() - 15 * 60 * 1000).toISOString();
    }

    const result = await syncLiveShopifyOrders({
      tenantId: cleanTenantId,
      creds,
      dateFrom,
      dateTo,
      updatedSince,
      onlyUpdatedSince: Boolean((options.isQuick || options.scope === 'recent') && updatedSince)
    });

    const completedTime = new Date().toISOString();
    state.lastSyncCompletedAt = completedTime;
    if (result.success !== false) {
      state.lastSuccessAt = completedTime;
      state.lastFailureAt = null;
      state.lastSourceCursor = completedTime;
      state.freshnessStatus = 'LIVE';
      state.recordsSynced = result.linesUpserted || result.ordersIngested || 0;
    } else {
      state.lastFailureAt = completedTime;
    }
    await setConnectorState(cleanTenantId, 'shopify', state);

    const outcome = {
      success: result.success !== false,
      ordersFetched: result.ordersFetched || 0,
      linesUpserted: result.linesUpserted || 0,
      ordersIngested: result.ordersIngested || 0,
      syncedCount: result.linesUpserted || result.ordersIngested || 0,
      lastSuccessAt: completedTime,
      error: result.error || null
    };
    if (!options.verify || !outcome.success) return outcome;

    const [providerTotal, storedRow] = await Promise.all([
      countShopifyOrders({ tenantId: cleanTenantId, creds, dateFrom, dateTo }),
      queryOneAsync('SELECT COUNT(DISTINCT shopify_order_id) AS count FROM shopify_orders WHERE tenant_id = ? AND date >= ? AND date <= ?',
        [cleanTenantId, dateFrom, dateTo])
    ]);
    return withVerification(outcome, verifySyncCounts({
      unit: 'orders', providerTotal, read: result.createdRangeOrders,
      stored: Number(storedRow?.count ?? 0), expectedStored: result.createdRangeOrders - result.createdRangeTestOrders
    }));
  } catch (err) {
    state.lastFailureAt = new Date().toISOString();
    await setConnectorState(cleanTenantId, 'shopify', state);
    return { success: false, error: err.message };
  }
}

/**
 * Incremental Meta Sync: Refreshes active current reporting day and mutable recent lookback
 */
export async function syncMetaIncremental(tenantId, options = {}) {
  const cleanTenantId = (tenantId || 'buddhaji').trim();
  const startTime = new Date().toISOString();
  const state = await getConnectorState(cleanTenantId, 'meta');
  state.lastSyncStartedAt = startTime;
  await setConnectorState(cleanTenantId, 'meta', state);

  try {
    const today = getKolkataTodayString();
    
    // Lookback 2-3 days for active incremental ad spend
    const [y, m, d] = today.split('-').map(Number);
    const lookbackDays = (options.isQuick || options.scope === 'recent') ? (options.days || 3) : 2;
    const lookbackDate = new Date(Date.UTC(y, m - 1, d) - (lookbackDays * 24 * 3600 * 1000));
    const sinceDate = (options.isQuick || options.scope === 'recent') ? lookbackDate.toISOString().split('T')[0] : (options.startDate || lookbackDate.toISOString().split('T')[0]);
    const untilDate = options.endDate || today;

    const result = await syncLiveMetaInsights({
      tenantId: cleanTenantId,
      dateFrom: sinceDate,
      dateTo: untilDate,
      preset: (options.isQuick || options.scope === 'recent') ? undefined : options.preset
    });

    if (!result.success && result.error) {
      state.lastFailureAt = new Date().toISOString();
      state.lastError = result.error;
      await setConnectorState(cleanTenantId, 'meta', state);
      return result;
    }

    const completedTime = new Date().toISOString();
    state.lastSyncCompletedAt = completedTime;
    state.lastSuccessAt = completedTime;
    state.lastFailureAt = null;
    state.lastSourceCursor = untilDate;
    state.freshnessStatus = 'LIVE';
    state.recordsSynced = result.insightsIngested || result.insightsFetched || 0;
    await setConnectorState(cleanTenantId, 'meta', state);

    const outcome = {
      success: true,
      insightsUpserted: result.liveInsightsCount ?? result.insightsIngested ?? result.insightsFetched ?? 0,
      insightsFetched: result.liveInsightsCount ?? result.insightsFetched ?? 0,
      lastSuccessAt: completedTime
    };
    if (!options.verify) return outcome;

    const accounts = result.syncedAccountIds ?? [];
    const storedRow = accounts.length
      ? await queryOneAsync(`SELECT COUNT(*) AS count FROM meta_insights WHERE tenant_id = ? AND date >= ? AND date <= ?
          AND ad_account_id IN (${accounts.map(() => '?').join(', ')})`, [cleanTenantId, sinceDate, untilDate, ...accounts])
      : { count: 0 };
    return withVerification(outcome, verifySyncCounts({
      unit: 'ad insight rows', read: outcome.insightsFetched, stored: Number(storedRow?.count ?? 0),
      problems: [
        ...(result.failedAccounts ?? []).map(account => `ad account ${account} failed: ${result.lastError || 'Meta returned an error'}`),
        ...(result.truncatedAccounts ?? []).map(account => `ad account ${account} stopped at 10,000 rows`)
      ]
    }));
  } catch (err) {
    state.lastFailureAt = new Date().toISOString();
    state.lastError = err.message;
    await setConnectorState(cleanTenantId, 'meta', state);
    return { success: false, error: err.message };
  }
}

/**
 * Incremental Shiprocket Sync: Refreshes active current shipment snapshot
 */
/**
 * Incremental Shiprocket Sync: Refreshes active current shipment snapshot and scans open AWBs
 */
export async function syncShiprocketCurrentSnapshot(tenantId, options = {}) {
  const cleanTenantId = (tenantId || 'buddhaji').trim();
  const startTime = new Date().toISOString();
  const state = await getConnectorState(cleanTenantId, 'shiprocket');
  state.lastSyncStartedAt = startTime;
  await setConnectorState(cleanTenantId, 'shiprocket', state);

  try {
    const token = await getShiprocketAuthToken({ tenantId: cleanTenantId }).catch(err => {
      console.warn(`[Shiprocket Sync] Auth notice for ${cleanTenantId}:`, err.message);
      return null;
    });

    if (!token) {
      state.lastFailureAt = new Date().toISOString();
      state.lastError = `Shiprocket not configured for workspace "${cleanTenantId}"`;
      await setConnectorState(cleanTenantId, 'shiprocket', state);
      return { success: false, error: state.lastError, upsertedCount: 0 };
    }

    const logisticsScope = await getLogisticsScope(cleanTenantId, 'shiprocket');
    const today = getKolkataTodayString();
    
    // Lookback window: 3 days for fast active mutable sync, 35 days for deep historical sync
    const [y, m, d] = today.split('-').map(Number);
    const lookbackDays = (options.isQuick || options.scope === 'recent') ? (options.days || 3) : 35;
    const fromDate = options.startDate || options.fromDate || new Date(Date.UTC(y, m - 1, d) - (lookbackDays * 24 * 3600 * 1000)).toISOString().split('T')[0];

    const upsertItems = [];
    const ordersWithRealAwbs = new Set();
    let upsertedCount = 0;

    const maxPages = options.maxPages || ((options.isQuick || options.scope === 'recent') ? 1 : 10);

    // 1. Fetch Page 1 of both Shiprocket /orders and /shipments in parallel for ultra-fast response
    const [ordPage1Res, shipPage1Res] = await Promise.all([
      getShiprocketOrders({ from: fromDate, to: today, page: 1, perPage: 100, token, tenantId: cleanTenantId }),
      getShiprocketShipments({ from: fromDate, to: today, page: 1, perPage: 100, token, tenantId: cleanTenantId })
    ]);
    const ordPage1Orders = ordPage1Res.data?.data || (Array.isArray(ordPage1Res.data) ? ordPage1Res.data : []);
    const ordPagination = ordPage1Res.data?.meta?.pagination || {};
    const totalOrdPages = Math.min(ordPagination.total_pages || Math.ceil((ordPagination.total || 0) / 100) || 1, maxPages);

    const allOrderPages = [ordPage1Orders];
    if (totalOrdPages > 1) {
      const remainingOrdPages = Array.from({ length: totalOrdPages - 1 }, (_, i) => i + 2);
      const ordResults = await Promise.allSettled(remainingOrdPages.map(p => getShiprocketOrders({ from: fromDate, to: today, page: p, perPage: 100, token, tenantId: cleanTenantId })));
      for (const r of ordResults) {
        if (r.status === 'fulfilled') {
          allOrderPages.push(r.value.data?.data || (Array.isArray(r.value.data) ? r.value.data : []));
        }
      }
    }

    const allOrders = allOrderPages.flat();

    for (const o of allOrders) {
      const channelId = String(o.channel_id || '').trim();
      const channelName = String(o.channel_name || '').trim();
      const pickupLocation = String(o.pickup_location || '').trim();
      const pickupLocationId = String(o.pickup_location_id || '').trim();

      const inScope = matchesLogisticsScope({
        channel_id: channelId,
        channel_name: channelName,
        pickup_location: pickupLocation,
        pickup_location_id: pickupLocationId
      }, logisticsScope);

      if (!inScope) continue;

      const chId = String(o.channel_order_id || o.id || '').trim();
      const shiprocketOrderId = String(o.id || '').trim();
      const pickupAddress = String(o.pickup_address || o.pickup_address_line1 || '').trim();
      const paymentMode = String(o.payment_method || (o.is_cod ? 'COD' : 'Prepaid') || 'Prepaid').toUpperCase().includes('COD') ? 'COD' : 'Prepaid';
      const sku = String((o.products && o.products[0]?.sku) || o.sku || '').trim();
      const rawDate = o.created_at || o.order_date || today;
      const orderDate = normalizeRawDateToIso(rawDate).substring(0, 10);

      const shipments = Array.isArray(o.shipments) && o.shipments.length > 0 ? o.shipments : [null];

      for (const s of shipments) {
        const rawStatus = String((s && (s.current_status || s.status)) || o.status || '').trim();
        const statusCode = (s && s.status_code) || o.status_code;
        const status = normalizeShiprocketStatus(rawStatus, statusCode);
        const hasRealAwb = Boolean(s && (s.awb || s.awb_code));
        const courierName = s && (s.courier_name || s.courier) ? String(s.courier_name || s.courier).trim() : '';
        const shipmentId = s && s.id ? String(s.id).trim() : '';

        const { forwardFreight, rtoFreight, weightDiscrepancy, codCharges, gstDeducted, totalDeductions } =
          readShipmentCharges(s, status, o.payment_method || o.payment_mode);
        const isNdrStatus = Boolean(status === 'NDR' || String(rawStatus || '').toUpperCase().includes('UNDELIVERED'));

        if (hasRealAwb) {
          const awbCode = String(s.awb || s.awb_code).trim();
          ordersWithRealAwbs.add(chId);
          ordersWithRealAwbs.add(shiprocketOrderId);

          const rawAwbAssignDate = s?.awb_assign_date || s?.pickup_scheduled_date || null;
          const awbAssignDate = rawAwbAssignDate ? normalizeRawDateToIso(rawAwbAssignDate).substring(0, 10) : null;
          const rawPickupScheduled = s?.pickup_scheduled_date || null;
          const pickupScheduledDate = rawPickupScheduled ? normalizeRawDateToIso(rawPickupScheduled).substring(0, 10) : null;

          upsertItems.push({
            id: `sr_${awbCode}`,
            awbCode,
            orderId: chId,
            channelOrderId: chId,
            shipmentId,
            shiprocketOrderId,
            sku,
            paymentMode,
            status,
            rawStatus: String(statusCode || rawStatus),
            courierName,
            channelName,
            channelId,
            pickupLocation,
            pickupLocationId,
            pickupAddress,
            orderDate,
            awbAssignDate,
            pickupScheduledDate,
            forwardFreight,
            rtoFreight,
            weightDiscrepancy,
            codCharges,
            gstDeducted,
            totalDeductions,
            hadNdr: isNdrStatus,
            tenantId: cleanTenantId
          });
        } else {
          const stUpper = String(o.status || 'NEW').toUpperCase();
          const isNewOrder = stUpper === 'NEW' || String(statusCode) === '1' || stUpper.includes('NEW') || stUpper.includes('UNASSIGNED');

          if (isNewOrder) {
            const awbCode = `PENDING_${shiprocketOrderId}`;
            upsertItems.push({
              id: `sr_${awbCode}`,
              awbCode,
              orderId: chId,
              channelOrderId: chId,
              shipmentId: '',
              shiprocketOrderId,
              sku,
              paymentMode,
              status: 'NEW',
              rawStatus: String(statusCode || '1'),
              courierName: '',
              channelName,
              channelId,
              pickupLocation,
              pickupLocationId,
              pickupAddress,
              orderDate,
              forwardFreight: 0,
              rtoFreight: 0,
              weightDiscrepancy: 0,
              codCharges: 0,
              gstDeducted: 0,
              totalDeductions: 0,
              hadNdr: false,
              tenantId: cleanTenantId
            });
          }
        }
      }
    }

    // 2. Process Shiprocket /shipments (fetched in parallel above)
    const shipPage1Data = shipPage1Res.data?.data || (Array.isArray(shipPage1Res.data) ? shipPage1Res.data : []);
    const shipPagination = shipPage1Res.data?.meta?.pagination || {};
    const totalShipPages = Math.min(shipPagination.total_pages || Math.ceil((shipPagination.total || 0) / 100) || 1, maxPages);

    const allShipPages = [shipPage1Data];
    if (totalShipPages > 1) {
      const remainingShipPages = Array.from({ length: totalShipPages - 1 }, (_, i) => i + 2);
      const shipResults = await Promise.allSettled(remainingShipPages.map(p => getShiprocketShipments({ from: fromDate, to: today, page: p, perPage: 100, token, tenantId: cleanTenantId })));
      for (const r of shipResults) {
        if (r.status === 'fulfilled') {
          allShipPages.push(r.value.data?.data || (Array.isArray(r.value.data) ? r.value.data : []));
        }
      }
    }

    const allShipments = allShipPages.flat();

    for (const s of allShipments) {
      const awb = String(s.awb || s.awb_code || s.tracking_number || s.awb_number || '').trim();
      if (!awb || awb === 'NONE' || awb.startsWith('PENDING_')) continue;

      const channelId = String(s.channel_id || '').trim();
      const channelName = String(s.channel_name || s.channel || '').trim();
      const pickupLocation = String(s.pickup_location || s.pickup_location_name || '').trim();
      const pickupLocationId = String(s.pickup_location_id || '').trim();

      const inScope = matchesLogisticsScope({
        channel_id: channelId,
        channel_name: channelName,
        pickup_location: pickupLocation,
        pickup_location_id: pickupLocationId
      }, logisticsScope);

      if (!inScope) continue;

      const shipmentId = String(s.id || s.shipment_id || '').trim();
      const orderId = String(s.channel_order_id || s.order_id || shipmentId).trim();
      const channelOrderId = String(s.channel_order_id || '').trim();
      const shiprocketOrderId = String(s.order_id || '').trim();
      const courierName = String(s.courier_name || s.courier || '').trim();
      const pickupAddress = String(s.pickup_address || s.pickup_address_line1 || '').trim();
      const orderDate = String(s.order_date || s.created_at || today).split(' ')[0];

      const rawStatus = String(s.status || s.current_status || '').trim();
      const status = normalizeShiprocketStatus(rawStatus, s.status_code);
      const paymentMode = String(s.payment_method || s.payment_mode || (s.is_cod ? 'COD' : 'Prepaid') || 'Prepaid').trim();
      const { forwardFreight, rtoFreight, weightDiscrepancy, codCharges, gstDeducted, totalDeductions } =
        readShipmentCharges(s, status);
      const sku = String(s.sku || (s.products && s.products[0]?.sku) || (s.shipment_items && s.shipment_items[0]?.sku) || '').trim();
      const isNdrStatus = Boolean(status === 'NDR' || String(rawStatus || '').toUpperCase().includes('UNDELIVERED'));

      if (channelOrderId) ordersWithRealAwbs.add(channelOrderId);
      if (shiprocketOrderId) ordersWithRealAwbs.add(shiprocketOrderId);
      if (orderId) ordersWithRealAwbs.add(orderId);

      const rawAwbAssignDate = s.awb_assign_date || s.pickup_scheduled_date || s.created_at || null;
      const awbAssignDate = rawAwbAssignDate ? normalizeRawDateToIso(rawAwbAssignDate).substring(0, 10) : null;
      const rawPickupScheduled = s.pickup_scheduled_date || null;
      const pickupScheduledDate = rawPickupScheduled ? normalizeRawDateToIso(rawPickupScheduled).substring(0, 10) : null;

      upsertItems.push({
        id: `sr_${awb}`,
        awbCode: awb,
        orderId,
        channelOrderId: channelOrderId || orderId,
        shipmentId,
        shiprocketOrderId,
        sku,
        paymentMode,
        status,
        rawStatus: String(s.status_code || rawStatus),
        courierName,
        channelName,
        channelId,
        pickupLocation,
        pickupLocationId,
        pickupAddress,
        orderDate,
        awbAssignDate,
        pickupScheduledDate,
        forwardFreight,
        rtoFreight,
        weightDiscrepancy,
        codCharges,
        gstDeducted,
        totalDeductions,
        hadNdr: isNdrStatus,
        tenantId: cleanTenantId
      });
    }

    // 3. Filter out pending placeholders for orders that have a real AWB
    const finalItems = upsertItems.filter(item => {
      if (item.awbCode.startsWith('PENDING_') || item.awbCode.startsWith('SR_')) {
        return !ordersWithRealAwbs.has(item.channelOrderId) && !ordersWithRealAwbs.has(item.shiprocketOrderId) && !ordersWithRealAwbs.has(item.orderId);
      }
      return true;
    });

    // 4. Batch upsert in chunks of 50 using ON CONFLICT (id)
    const CHUNK_SIZE = 50;
    for (let i = 0; i < finalItems.length; i += CHUNK_SIZE) {
      const chunk = finalItems.slice(i, i + CHUNK_SIZE);
      await Promise.all(chunk.map(item => executeAsync(
        `INSERT INTO shiprocket_ledger (
           id, awb_code, order_id, channel_order_id, shipment_id, shiprocket_order_id, sku, payment_mode,
           status, raw_status, courier_name, channel_name, channel_id, pickup_location, 
           pickup_location_id, pickup_address, order_date, awb_assign_date, pickup_scheduled_date, forward_freight, rto_freight, 
           weight_discrepancy, cod_charges, gst_deducted, total_deductions, had_ndr, tenant_id, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
         ON CONFLICT (id) DO UPDATE SET
           awb_code = EXCLUDED.awb_code,
           order_id = EXCLUDED.order_id,
           channel_order_id = EXCLUDED.channel_order_id,
           shipment_id = EXCLUDED.shipment_id,
           shiprocket_order_id = EXCLUDED.shiprocket_order_id,
           sku = COALESCE(NULLIF(EXCLUDED.sku, ''), shiprocket_ledger.sku),
           payment_mode = COALESCE(NULLIF(EXCLUDED.payment_mode, ''), shiprocket_ledger.payment_mode),
           status = EXCLUDED.status,
           raw_status = EXCLUDED.raw_status,
           courier_name = COALESCE(NULLIF(EXCLUDED.courier_name, ''), shiprocket_ledger.courier_name),
           channel_name = COALESCE(NULLIF(EXCLUDED.channel_name, ''), shiprocket_ledger.channel_name),
           channel_id = COALESCE(NULLIF(EXCLUDED.channel_id, ''), shiprocket_ledger.channel_id),
           pickup_location = COALESCE(NULLIF(EXCLUDED.pickup_location, ''), shiprocket_ledger.pickup_location),
           pickup_location_id = COALESCE(NULLIF(EXCLUDED.pickup_location_id, ''), shiprocket_ledger.pickup_location_id),
           pickup_address = COALESCE(NULLIF(EXCLUDED.pickup_address, ''), shiprocket_ledger.pickup_address),
           order_date = EXCLUDED.order_date,
           awb_assign_date = COALESCE(EXCLUDED.awb_assign_date, shiprocket_ledger.awb_assign_date),
           pickup_scheduled_date = COALESCE(EXCLUDED.pickup_scheduled_date, shiprocket_ledger.pickup_scheduled_date),
           forward_freight = COALESCE(EXCLUDED.forward_freight, shiprocket_ledger.forward_freight),
           rto_freight = COALESCE(EXCLUDED.rto_freight, shiprocket_ledger.rto_freight),
           weight_discrepancy = COALESCE(EXCLUDED.weight_discrepancy, shiprocket_ledger.weight_discrepancy),
           cod_charges = COALESCE(EXCLUDED.cod_charges, shiprocket_ledger.cod_charges),
           gst_deducted = COALESCE(EXCLUDED.gst_deducted, shiprocket_ledger.gst_deducted),
           total_deductions = COALESCE(EXCLUDED.total_deductions, shiprocket_ledger.total_deductions),
           had_ndr = (COALESCE(shiprocket_ledger.had_ndr, FALSE) OR EXCLUDED.had_ndr),
           tenant_id = EXCLUDED.tenant_id,
           updated_at = NOW()`,
        [
          item.id,
          item.awbCode,
          item.orderId,
          item.channelOrderId,
          item.shipmentId,
          item.shiprocketOrderId,
          item.sku,
          item.paymentMode,
          item.status,
          item.rawStatus,
          item.courierName,
          item.channelName,
          item.channelId,
          item.pickupLocation,
          item.pickupLocationId,
          item.pickupAddress,
          item.orderDate,
          item.awbAssignDate,
          item.pickupScheduledDate,
          item.forwardFreight,
          item.rtoFreight,
          item.weightDiscrepancy,
          item.codCharges,
          item.gstDeducted,
          item.totalDeductions,
          item.hadNdr,
          item.tenantId
        ]
      )));
      upsertedCount += chunk.length;
    }

    await saveShiprocketOrderGeography(cleanTenantId, allOrders).catch(error => {
      console.warn('Shiprocket destination refresh:', error.message);
    });

    // 5. Purge any stale/orphan placeholder rows for orders that have real AWBs
    try {
      await executeAsync(
        `DELETE FROM shiprocket_ledger 
         WHERE (awb_code LIKE 'PENDING_%' OR awb_code LIKE 'SR_%')
           AND (tenant_id = $1 OR tenant_id IS NULL)
           AND (
             channel_order_id IN (SELECT channel_order_id FROM shiprocket_ledger WHERE awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND (tenant_id = $1 OR tenant_id IS NULL) AND channel_order_id IS NOT NULL AND channel_order_id != '')
             OR order_id IN (SELECT order_id FROM shiprocket_ledger WHERE awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND (tenant_id = $1 OR tenant_id IS NULL) AND order_id IS NOT NULL AND order_id != '')
             OR shiprocket_order_id IN (SELECT shiprocket_order_id FROM shiprocket_ledger WHERE awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND (tenant_id = $1 OR tenant_id IS NULL) AND shiprocket_order_id IS NOT NULL AND shiprocket_order_id != '')
           )`,
        [cleanTenantId]
      );
    } catch (purgeErr) {
      console.warn('Placeholder purge notice:', purgeErr.message);
    }

    // Refresh tracking and NDR chronology for active/open AWBs across the ledger
    const isQuickSnapshot = Boolean(options.isQuick || options.scope === 'recent');
    if (!isQuickSnapshot) {
      try {
        await backfillShiprocketNdrEventHistory({ tenantId: cleanTenantId, maxAwbs: options.maxAwbs || 5 });
      } catch (ndrErr) {
        console.warn('Open AWB tracking refresh notice:', ndrErr.message);
      }
    } else {
      // In fast quick sync mode, run tracking backfill asynchronously so it doesn't add 3-5s of latency
      backfillShiprocketNdrEventHistory({ tenantId: cleanTenantId, maxAwbs: 2 }).catch(err => {
        console.warn('Async NDR tracking notice:', err.message);
      });
    }

    const completedTime = new Date().toISOString();
    state.lastSyncCompletedAt = completedTime;
    state.lastSuccessAt = completedTime;
    state.lastFailureAt = null;
    state.lastSourceCursor = today;
    state.freshnessStatus = 'LIVE';
    state.recordsSynced = upsertedCount;
    await setConnectorState(cleanTenantId, 'shiprocket', state);

    const outcome = {
      success: true,
      shipmentsUpserted: upsertedCount,
      lastSuccessAt: completedTime
    };
    if (!options.verify) return outcome;

    const reportedTotal = pagination => Number.isSafeInteger(Number(pagination.total)) ? Number(pagination.total) : null;
    const orderCheck = verifySyncCounts({ unit: 'orders', providerTotal: reportedTotal(ordPagination), read: allOrders.length });
    const shipmentCheck = verifySyncCounts({ unit: 'shipments', providerTotal: reportedTotal(shipPagination), read: allShipments.length });
    return withVerification(outcome, {
      ...orderCheck,
      matched: orderCheck.matched && shipmentCheck.matched,
      message: `${orderCheck.message}; ${shipmentCheck.message}`
    });
  } catch (err) {
    state.lastFailureAt = new Date().toISOString();
    await setConnectorState(cleanTenantId, 'shiprocket', state);
    return { success: false, error: err.message };
  }
}

export async function refreshLorrigo(tenantId, { recent = true, days = 3, startDate, endDate, preset, verify = false } = {}) {
  const todayStr = getKolkataTodayString();
  const since = new Date(`${todayStr}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - Math.min(30, Math.max(1, Number(days) || 3)));
  const { cleanStart, cleanEnd } = recent
    ? { cleanStart: since.toISOString().slice(0, 10), cleanEnd: todayStr }
    : resolveCanonicalDateRange({ startDate, endDate, preset, includeToday: true });
  const startedAt = new Date().toISOString();
  const orders = await readScopedLorrigoOrders(tenantId, { startDate: cleanStart, endDate: cleanEnd });
  const completedAt = new Date().toISOString();
  await setConnectorState(tenantId, 'lorrigo', {
    lastSyncStartedAt: startedAt, lastSyncCompletedAt: completedAt, lastSuccessAt: completedAt,
    lastFailureAt: null, lastSourceCursor: cleanEnd, freshnessStatus: 'LIVE', recordsSynced: orders.length
  });
  const outcome = { success: true, ordersRead: orders.length, lastSuccessAt: completedAt };
  if (!verify) return outcome;
  const verification = verifySyncCounts({ unit: 'orders', providerTotal: orders.providerTotal, read: orders.providerRead });
  return withVerification(outcome, { ...verification, inScope: orders.length, message: `${verification.message} (${orders.length} in scope)` });
}

/**
 * Decides whether to refresh mutable windows or serve instant historical records
 */
export async function syncActiveWindowIfNeeded(tenantId, { startDate, endDate, preset, includeToday, forceSync, syncCatalog, scope = 'recent', days = 3, isQuick = true, manual = false } = {}) {
  if (manual) return syncSelectedRange(tenantId, { startDate, endDate, preset, includeToday, syncCatalog });
  const cleanTenantId = (tenantId || 'buddhaji').trim();
  const todayStr = getKolkataTodayString();
  
  const cleanPreset = String(preset || '').toLowerCase().replace(/[\s_-]/g, '');
  const isMutable = forceSync || !endDate || endDate >= todayStr || 
    ['today', 'yesterday', 'todayyesterday', 'last7d', 'last14d', 'last28d', 'last30d', 'last90d', 'thismonth', 'lastmonth', 'thisweek', 'lastweek', 'all', 'max', 'maximum', 'last365d'].includes(cleanPreset);

  if (!isMutable) {
    return {
      refreshed: false,
      reason: 'HISTORICAL_CLOSED_PERIOD',
      message: 'Closed historical period served directly from immutable stored records'
    };
  }

  const statuses = await getSyncConnectionStatuses(cleanTenantId);
  const active = provider => syncEligibleStatuses.has(statuses[provider]);
  const run = providerRunner(12000);

  const recent = isQuick || scope === 'recent';

  const [shopify, meta, shiprocket, lorrigo, catalog] = await Promise.all([
    active('shopify') ? run('Shopify', () => syncShopifyIncremental(cleanTenantId, { startDate, endDate, preset, forceWindow: true, scope, days, isQuick })) : null,
    active('meta') ? run('Meta Ads', () => syncMetaIncremental(cleanTenantId, { startDate, endDate, preset, scope, days, isQuick })) : null,
    active('shiprocket') ? run('Shiprocket', () => syncShiprocketCurrentSnapshot(cleanTenantId, {
      maxPages: recent ? 1 : 3, maxAwbs: recent ? 1 : 2, scope, days, isQuick
    })) : null,
    active('lorrigo') ? run('Lorrigo', () => refreshLorrigo(cleanTenantId, { recent, days, startDate, endDate, preset })) : null,
    active('shopify') && syncCatalog && !isQuick ? run('Shopify catalog', () => syncShopifyCatalog({ tenantId: cleanTenantId })) : null
  ]);

  return {
    refreshed: true,
    reason: 'ACTIVE_WINDOW_INCREMENTAL_REFRESH',
    shopify, meta, shiprocket, lorrigo, catalog
  };
}

function providerRunner(timeoutMs) {
  return async (label, task) => {
    const startedAt = Date.now();
    let timeout;
    try {
      const result = await Promise.race([
        task(),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error(`${label} refresh timed out.`)), timeoutMs); })
      ]);
      console.log(`[SYNC_PROVIDER] ${label} completed in ${Date.now() - startedAt}ms`);
      return result;
    } catch (error) {
      if (error.scopeRequired) return { success: false, scopeRequired: true, error: error.message };
      console.error(`[SYNC_PROVIDER] ${label} error after ${Date.now() - startedAt}ms:`, error.message);
      return { success: false, error: error.message };
    } finally {
      clearTimeout(timeout);
    }
  };
}

// Manual Sync: re-reads the whole selected range from every connected provider and verifies the counts.
async function syncSelectedRange(tenantId, { startDate, endDate, preset, includeToday, syncCatalog }) {
  const cleanTenantId = String(tenantId).trim();
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset, startDate, endDate, includeToday });
  const statuses = await getSyncConnectionStatuses(cleanTenantId);
  const active = provider => syncEligibleStatuses.has(statuses[provider]);
  // Providers run in parallel inside the 60-second hosted request limit.
  const run = providerRunner(45000);
  const range = { startDate: cleanStart, endDate: cleanEnd, scope: 'range', isQuick: false, verify: true };

  const [shopify, meta, shiprocket, lorrigo, catalog] = await Promise.all([
    active('shopify') ? run('Shopify', () => syncShopifyIncremental(cleanTenantId, range)) : null,
    active('meta') ? run('Meta Ads', () => syncMetaIncremental(cleanTenantId, range)) : null,
    active('shiprocket') ? run('Shiprocket', () => syncShiprocketCurrentSnapshot(cleanTenantId, { ...range, maxPages: 100, maxAwbs: 2 })) : null,
    active('lorrigo') ? run('Lorrigo', () => refreshLorrigo(cleanTenantId, { recent: false, startDate: cleanStart, endDate: cleanEnd, verify: true })) : null,
    active('shopify') && syncCatalog ? run('Shopify catalog', () => syncShopifyCatalog({ tenantId: cleanTenantId })) : null
  ]);

  return {
    refreshed: true,
    reason: 'MANUAL_SELECTED_RANGE_REFRESH',
    range: { startDate: cleanStart, endDate: cleanEnd },
    shopify, meta, shiprocket, lorrigo, catalog
  };
}

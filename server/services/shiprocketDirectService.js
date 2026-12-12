import { executeAsync, queryAllAsync, queryOneAsync, batchUpsertAsync } from '../db/database.js';
import { normalizeRawDateToIso } from '../utils/dateResolver.js';
import { classifyShiprocketTransaction, classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS, SHIPMENT_BUCKET } from './shiprocketClassifier.js';
import { getLogisticsScope, matchesLogisticsScope } from './logisticsScopeService.js';
import { readShipmentCharges } from './shiprocketFreight.js';
import { getConnectorDecryptedCredentials } from './connectionManager.js';

const tokenCache = new Map(); // key: `${tenantId || 'global'}:${email}` -> { token, expiresAt }

/**
 * Resolves Shiprocket API Base URL
 */
function getBaseUrl() {
  const envUrl = (process.env.SHIPROCKET_API_BASE_URL || '').replace(/^["']|["']$/g, '').trim();
  if (!envUrl || !envUrl.startsWith('http')) {
    return 'https://apiv2.shiprocket.in/v1/external';
  }
  return envUrl;
}

/**
 * Authenticate with Shiprocket REST API and retrieve Bearer token
 * Dynamic multi-tenant: resolves decrypted credentials from tenant_connections
 */
export async function getShiprocketAuthToken(arg = {}) {
  let tenantId = null;
  let customEmail = null;
  let customPassword = null;

  if (typeof arg === 'string') {
    tenantId = arg.trim();
  } else if (arg && typeof arg === 'object') {
    tenantId = arg.tenantId ? String(arg.tenantId).trim() : null;
    customEmail = arg.email;
    customPassword = arg.password;
  }

  let email = String(customEmail || '').replace(/^["']|["']$/g, '').trim();
  let password = String(customPassword || '').replace(/^["']|["']$/g, '').trim();

  // If credentials not passed directly, look up tenant_connections
  if ((!email || !password) && tenantId) {
    try {
      const creds = await getConnectorDecryptedCredentials({ tenantId, provider: 'shiprocket' });
      if (creds && creds.email && creds.password) {
        email = String(creds.email).replace(/^["']|["']$/g, '').trim();
        password = String(creds.password).replace(/^["']|["']$/g, '').trim();
      }
    } catch (e) {
      console.warn(`[Shiprocket Auth] Decrypt lookup notice for ${tenantId}:`, e.message);
    }
  }

  // Graceful fallback to environment variables ONLY for reference tenant buddhaji or when no tenant is set
  if (!email || !password) {
    if (!tenantId || tenantId === 'buddhaji') {
      email = String(process.env.SHIPROCKET_API_EMAIL || '').replace(/^["']|["']$/g, '').trim();
      password = String(process.env.SHIPROCKET_API_PASSWORD || '').replace(/^["']|["']$/g, '').trim();
    }
  }

  if (!email || !password) {
    const tenantMsg = tenantId ? ` for workspace "${tenantId}"` : '';
    throw new Error(`Shiprocket API credentials are not configured${tenantMsg}. Please connect Shiprocket in Settings.`);
  }

  const cacheKey = `${tenantId || 'global'}:${email}`;
  const now = Date.now();
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > now + 3600000) {
    return cached.token;
  }

  const url = `${getBaseUrl()}/auth/login`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });

  const data = await response.json();
  if (!response.ok || !data.token) {
    throw new Error(`Shiprocket Authentication Failed: ${data.message || response.statusText}`);
  }

  tokenCache.set(cacheKey, {
    token: data.token,
    expiresAt: now + (9 * 24 * 3600 * 1000)
  });

  return data.token;
}

/**
 * Authenticated GET helper for Shiprocket REST API
 */
export async function shiprocketFetch(endpoint, params = {}, options = {}) {
  const token = options.token || await getShiprocketAuthToken(options.creds || { tenantId: options.tenantId, email: options.email, password: options.password });
  const url = new URL(`${getBaseUrl()}${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.append(k, v);
    }
  }

  const response = await fetch(url.toString(), {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    signal: AbortSignal.timeout(10000)
  });

  const json = await response.json();
  return { status: response.status, ok: response.ok, data: json };
}

/**
 * Test Direct Shiprocket API Connection with optional custom credentials
 */
export async function testDirectShiprocketConnection({ email, password } = {}) {
  try {
    const token = await getShiprocketAuthToken({ email, password });
    const profileRes = await shiprocketFetch('/account/details', {}, { token });
    const companyName = profileRes.data?.data?.company_name || profileRes.data?.company_name || 'Shiprocket Account';

    return {
      connected: true,
      source: 'shiprocket_direct',
      status: 'CONNECTED',
      accountName: companyName,
      email: email || process.env.SHIPROCKET_API_EMAIL || null,
      error: null
    };
  } catch (err) {
    const isAuthError = err.message && (err.message.includes('Authentication Failed') || err.message.includes('401') || err.message.includes('credentials'));
    return {
      connected: false,
      source: 'shiprocket_direct',
      status: isAuthError ? 'Authentication Failed' : 'Connection Error',
      accountName: null,
      error: isAuthError ? 'Authentication Failed: Invalid Shiprocket email or password' : (err.message || 'Connection Error')
    };
  }
}

/**
 * Normalizes raw Shiprocket status string or status code into canonical status
 */
export function normalizeShiprocketStatus(rawStatus, statusCode) {
  const s = String(rawStatus || '').trim().toUpperCase();
  const code = !isNaN(Number(statusCode)) ? Number(statusCode) : (!isNaN(Number(rawStatus)) ? Number(rawStatus) : null);

  const bucket = classifyShiprocketShipmentStatus(s, rawStatus, code);

  if (bucket === SHIPMENT_BUCKET.DELIVERED) {
    return 'DELIVERED';
  }
  if (bucket === SHIPMENT_BUCKET.FINAL_RTO) {
    return 'RTO_DELIVERED';
  }
  if (bucket === SHIPMENT_BUCKET.ACTIVE_RTO) {
    return 'RTO_IN_TRANSIT';
  }
  if (bucket === SHIPMENT_BUCKET.ACTIVE_NDR) {
    return 'NDR';
  }
  if (bucket === SHIPMENT_BUCKET.CANCELLED) {
    return 'CANCELLED';
  }
  if (bucket === SHIPMENT_BUCKET.PICKUP_PENDING) {
    return 'PICKUP_PENDING';
  }
  if (bucket === SHIPMENT_BUCKET.NEW) {
    return 'NEW';
  }
  if (bucket === SHIPMENT_BUCKET.EXCEPTION) {
    return 'EXCEPTION';
  }

  return 'IN_TRANSIT';
}

/**
 * Fetch Channels list live from Shiprocket REST API
 */
export async function getShiprocketChannelsLive(options = {}) {
  const tenantId = typeof options === 'string' ? options : options?.tenantId;
  if (options?.forceRefresh) {
    if (tenantId) tokenCache.delete(`${tenantId}:*`);
    else tokenCache.clear();
  }
  const res = await shiprocketFetch('/channels', {}, { tenantId, token: options?.token });
  if (!res.ok) {
    throw new Error(`Shiprocket Channel Discovery Failed (HTTP ${res.status}): ${res.data?.message || 'Unable to fetch sales channels from Shiprocket'}`);
  }
  return res.data?.data || res.data || [];
}

/**
 * Fetch Pickup Locations live from Shiprocket REST API
 */
export async function getShiprocketPickupLocationsLive(options = {}) {
  const tenantId = typeof options === 'string' ? options : options?.tenantId;
  if (options?.forceRefresh) {
    if (tenantId) tokenCache.delete(`${tenantId}:*`);
    else tokenCache.clear();
  }
  const res = await shiprocketFetch('/settings/company/pickup', {}, { tenantId, token: options?.token });
  if (!res.ok) {
    throw new Error(`Shiprocket Pickup Location Discovery Failed (HTTP ${res.status}): ${res.data?.message || 'Unable to fetch pickup locations from Shiprocket'}`);
  }
  const addrs = res.data?.data?.shipping_address || res.data?.shipping_address || [];
  return addrs;
}

/**
 * Retrieves the saved Shiprocket Store Scope from logisticsScopeService
 */
export async function getShiprocketStoreScope(tenantId) {
  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  // Return unified scope with backward-compatibility aliases
  return {
    ...scope,
    channelRules: scope.channels.map(c => ({
      channelId: c.channelId,
      channelName: c.channelName,
      matchRequirement: (c.pickupLocations && c.pickupLocations.length > 0) ? 'CHANNEL_AND_PICKUP' : 'CHANNEL_ONLY',
      pickupLocations: c.pickupLocations
    })),
    channels: scope.channels,
    channelIds: scope.channels.map(c => c.channelId),
    pickupLocations: scope.channels.flatMap(c => c.pickupLocations || []).filter(Boolean),
    matchMode: 'AND',
    excludedChannels: [],
    excludedPickupLocations: [],
    allowPickupOnlyFallback: false,
    isConfigured: scope.isConfigured,
    updatedAt: scope.updatedAt
  };
}

/**
 * Evaluates whether a shipment/order record matches the active store data scope.
 * Pure Canonical Delegation to matchesLogisticsScope
 */
export function isShipmentInStoreScope(shipment, scope) {
  if (!scope) return false;
  return matchesLogisticsScope(shipment, scope);
}

/**
 * Dynamically discovers all available Channel and Pickup Location dimensions
 * by combining stored database records with live Shiprocket API endpoints
 */
export async function getAvailableScopeOptions(tenantId) {
  if (!tenantId) throw new Error('Tenant context required to discover Shiprocket scope.');
  // 1. Query distinct channels from database
  const dbChannels = await queryAllAsync(`
    SELECT 
      channel_id, 
      COALESCE(channel_name, channel_id) as channel_name, 
      COUNT(*) as count,
      COUNT(DISTINCT order_id) as unique_orders
    FROM shiprocket_ledger 
    WHERE tenant_id = ? AND (channel_id != '' OR channel_name != '')
    GROUP BY channel_id, channel_name
    ORDER BY count DESC
  `, [tenantId]);

  // 2. Query distinct pickup locations from database
  const dbPickups = await queryAllAsync(`
    SELECT 
      pickup_location, 
      COALESCE(pickup_location_id, '') as pickup_location_id, 
      COUNT(*) as count,
      COUNT(DISTINCT order_id) as unique_orders
    FROM shiprocket_ledger 
    WHERE tenant_id = ? AND pickup_location != ''
    GROUP BY pickup_location, pickup_location_id
    ORDER BY count DESC
  `, [tenantId]);

  // 3. Live API queries (optional enrichment)
  const liveChannels = await getShiprocketChannelsLive({ tenantId });
  const livePickups = await getShiprocketPickupLocationsLive({ tenantId });

  // Merge Channel Options
  const channelMap = new Map();
  for (const c of dbChannels) {
    const id = String(c.channel_id || c.channel_name).trim();
    channelMap.set(id, {
      id: String(c.channel_id || id),
      name: c.channel_name || id,
      shipmentCount: Number(c.count) || 0,
      orderCount: Number(c.unique_orders) || 0,
      source: 'database'
    });
  }

  for (const lc of liveChannels) {
    const id = String(lc.id || lc.channel_id || lc.name).trim();
    if (!channelMap.has(id)) {
      channelMap.set(id, {
        id: String(lc.id || id),
        name: lc.name || lc.channel_name || id,
        shipmentCount: 0,
        orderCount: 0,
        source: 'live_api'
      });
    }
  }

  // Merge Pickup Location Options
  const pickupMap = new Map();
  for (const p of dbPickups) {
    const name = String(p.pickup_location).trim();
    pickupMap.set(name.toLowerCase(), {
      name: p.pickup_location,
      id: String(p.pickup_location_id || ''),
      shipmentCount: Number(p.count) || 0,
      orderCount: Number(p.unique_orders) || 0,
      source: 'database'
    });
  }

  for (const lp of livePickups) {
    const name = String(lp.pickup_location || lp.name || '').trim();
    if (name && !pickupMap.has(name.toLowerCase())) {
      pickupMap.set(name.toLowerCase(), {
        name,
        id: String(lp.id || ''),
        address: `${lp.address || ''}, ${lp.city || ''} ${lp.pin_code || ''}`.trim(),
        shipmentCount: 0,
        orderCount: 0,
        source: 'live_api'
      });
    }
  }

  const activeScope = await getShiprocketStoreScope();

  return {
    channels: Array.from(channelMap.values()),
    pickupLocations: Array.from(pickupMap.values()),
    activeScope,
    totalLedgerRows: (await queryOneAsync('SELECT COUNT(*) as count FROM shiprocket_ledger'))?.count || 0
  };
}

/**
 * Previews scope criteria against current database records without saving
 */
export async function previewShiprocketStoreScope(scopeCriteria = {}, { tenantId, dateFrom, dateTo } = {}) {
  if (!tenantId) throw new Error('Workspace required to preview Shiprocket scope.');
  const allShipments = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE tenant_id = ?
    ${dateFrom ? 'AND order_date >= ?' : ''} 
    ${dateTo ? 'AND order_date <= ?' : ''}
    ORDER BY order_date DESC
  `, [tenantId, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]);

  const shopifyOrders = await queryAllAsync(`
    SELECT shopify_order_id, id, total_gmv FROM shopify_orders
    WHERE tenant_id = ?
    ${dateFrom ? 'AND date >= ?' : ''}
    ${dateTo ? 'AND date <= ?' : ''}
  `, [tenantId, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]);

  const shopifyIdSet = new Set();
  for (const o of shopifyOrders) {
    const raw = String(o.shopify_order_id || o.id || '').trim();
    if (raw) {
      shopifyIdSet.add(raw);
      shopifyIdSet.add(raw.replace(/^#/, ''));
      shopifyIdSet.add('#' + raw.replace(/^#/, ''));
    }
  }

  const matchedShipments = [];
  const scopedOrderIds = new Set();
  const rawOrderIds = new Set();

  let deliveredCount = 0;
  let inTransitCount = 0;
  let ndrCount = 0;
  let rtoCount = 0;
  let awaitingCount = 0;
  let cancelledCount = 0;

  // Inclusion & Cross-Tab analytics
  let countChannelOnly = 0;
  let countChannelAndPickup = 0;
  let countExcludedChannel = 0;
  let countExcludedWrongPickup = 0;
  let countExcludedOtherStore = 0;

  const crossTabMap = new Map();

  for (const s of allShipments) {
    const ordId = String(s.shiprocket_order_id || s.order_id || s.channel_order_id || '').trim();
    if (ordId) rawOrderIds.add(ordId);

    const sChannelId = String(s.channel_id || '').trim();
    const sChannelName = String(s.channel_name || sChannelId || 'Unknown Channel').trim();
    const sPickup = String(s.pickup_location || 'Unknown Pickup').trim();

    const isIncluded = isShipmentInStoreScope(s, scopeCriteria);
    const key = `${sChannelName}___${sPickup}`;

    if (!crossTabMap.has(key)) {
      crossTabMap.set(key, {
        channelId: sChannelId,
        channelName: sChannelName,
        pickupLocation: sPickup,
        orderIds: new Set(),
        shipmentCount: 0,
        isIncluded: isIncluded,
        reason: 'UNKNOWN'
      });
    }
    const crossEntry = crossTabMap.get(key);
    if (ordId) crossEntry.orderIds.add(ordId);
    crossEntry.shipmentCount++;

    if (isIncluded) {
      matchedShipments.push(s);
      if (ordId) scopedOrderIds.add(ordId);

      // Determine reason
      const matchingRule = (scopeCriteria.channelRules || []).find(r => String(r.channelId || '') === sChannelId || String(r.channelName || '').toLowerCase() === sChannelName.toLowerCase());
      if (matchingRule && matchingRule.matchRequirement === 'CHANNEL_ONLY') {
        countChannelOnly++;
        crossEntry.reason = 'CHANNEL_ONLY';
      } else {
        countChannelAndPickup++;
        crossEntry.reason = 'CHANNEL_AND_PICKUP';
      }

      const st = String(s.status || '').toUpperCase();
      if (st === 'DELIVERED') deliveredCount++;
      else if (st === 'RTO') rtoCount++;
      else if (st === 'NDR') ndrCount++;
      else if (st === 'AWAITING_DISPATCH') awaitingCount++;
      else if (st === 'CANCELLED') cancelledCount++;
      else inTransitCount++;
    } else {
      // Excluded reasons
      if ((scopeCriteria.excludedChannels || []).includes(sChannelId)) {
        countExcludedChannel++;
        crossEntry.reason = 'EXCLUDED_CHANNEL';
      } else if (sChannelName.toLowerCase().includes('custom') || sChannelName.toLowerCase().includes('whatsapp')) {
        countExcludedWrongPickup++;
        crossEntry.reason = 'WRONG_PICKUP_LOCATION';
      } else {
        countExcludedOtherStore++;
        crossEntry.reason = 'EXCLUDED_OTHER_STORE';
      }
    }
  }

  // Shopify reconciliation matching (immune to leading #)
  let matchedShopifyOrders = 0;
  for (const ordId of scopedOrderIds) {
    if (shopifyIdSet.has(ordId) || shopifyIdSet.has(ordId.replace(/^#/, '')) || shopifyIdSet.has('#' + ordId.replace(/^#/, ''))) {
      matchedShopifyOrders++;
    }
  }

  const distinctShopifyOrdersCount = shopifyOrders.length;
  const unmatchedShopifyOrders = Math.max(0, distinctShopifyOrdersCount - matchedShopifyOrders);
  const shiprocketOnlyOrders = Math.max(0, scopedOrderIds.size - matchedShopifyOrders);

  const crossTabList = Array.from(crossTabMap.values()).map(e => ({
    channelId: e.channelId,
    channelName: e.channelName,
    pickupLocation: e.pickupLocation,
    uniqueOrders: e.orderIds.size,
    shipmentCount: e.shipmentCount,
    isIncluded: e.isIncluded,
    reason: e.reason
  }));

  return {
    scope: scopeCriteria,
    totalRawShipments: allShipments.length,
    totalRawOrders: rawOrderIds.size,
    matchedShipments: matchedShipments.length,
    matchedOrders: scopedOrderIds.size,
    inclusionReasons: {
      channelOnly: countChannelOnly,
      channelAndPickup: countChannelAndPickup,
      excludedChannel: countExcludedChannel,
      excludedWrongPickup: countExcludedWrongPickup,
      excludedOtherStore: countExcludedOtherStore
    },
    crossTabBreakdown: crossTabList,
    statusBreakdown: {
      delivered: deliveredCount,
      inTransit: inTransitCount,
      ndr: ndrCount,
      rto: rtoCount,
      awaitingDispatch: awaitingCount,
      cancelled: cancelledCount
    },
    reconciliation: {
      totalShopifyOrdersInPeriod: distinctShopifyOrdersCount,
      matchedShopifyOrders,
      unmatchedShopifyOrders,
      shiprocketOnlyOrders,
      matchRatePct: distinctShopifyOrdersCount > 0 ? Number(((matchedShopifyOrders / distinctShopifyOrdersCount) * 100).toFixed(1)) : 0
    }
  };
}

/**
 * Saves Store Data Scope to settings table
 */
export async function saveShiprocketStoreScope(tenantId, scopeConfig = {}) {
  if (!tenantId) throw new Error('Workspace required to save Shiprocket scope.');
  const payload = {
    channelRules: Array.isArray(scopeConfig.channelRules) ? scopeConfig.channelRules : [],
    channels: Array.isArray(scopeConfig.channels) ? scopeConfig.channels : [],
    pickupLocations: Array.isArray(scopeConfig.pickupLocations) ? scopeConfig.pickupLocations : [],
    matchMode: scopeConfig.matchMode === 'AND' ? 'AND' : 'OR',
    excludedChannels: Array.isArray(scopeConfig.excludedChannels) ? scopeConfig.excludedChannels : [],
    excludedPickupLocations: Array.isArray(scopeConfig.excludedPickupLocations) ? scopeConfig.excludedPickupLocations : [],
    allowPickupOnlyFallback: Boolean(scopeConfig.allowPickupOnlyFallback),
    updatedAt: new Date().toISOString()
  };

  await executeAsync(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [`shiprocket_store_scope_${tenantId}`, JSON.stringify(payload)]
  );

  return {
    success: true,
    savedScope: payload
  };
}

/**
 * Fetch Shipments from Shiprocket
 */
export async function getShiprocketShipments({ from, to, page = 1, perPage = 100, token, tenantId } = {}) {
  const params = { page, per_page: perPage };
  if (from) params.from = from;
  if (to) params.to = to;
  return await shiprocketFetch('/shipments', params, { token, tenantId });
}

/**
 * Fetch Orders from Shiprocket
 */
export async function getShiprocketOrders({ from, to, page = 1, perPage = 100, token, tenantId } = {}) {
  const params = { page, per_page: perPage };
  if (from) params.from = from;
  if (to) params.to = to;
  return await shiprocketFetch('/orders', params, { token, tenantId });
}

export async function saveShiprocketOrderGeography(tenantId, orders) {
  if (!tenantId) throw new Error('Tenant context required for Shiprocket geography.');
  const ordersById = new Map();
  for (const order of orders) {
    const id = String(order.id ?? '').trim();
    const state = [order.shipping_state, order.shipping_address?.state, order.customer_state]
      .find(value => typeof value === 'string' && value.trim());
    if (!/^\d+$/.test(id) || !state || !/[\p{L}]/u.test(state) || /^(?:unknown|n\/?a|null|none|not available|-)$/i.test(state.trim())) continue;
    const total = String(order.total ?? '').trim();
    const orderValue = /^\d+(?:\.\d{1,2})?$/.test(total) && Number.isSafeInteger(Math.round(Number(total) * 100)) ? Number(total) : null;
    ordersById.set(id, [tenantId, id, state.trim().replace(/\s+/g, ' '), orderValue]);
  }
  const ids = [...ordersById.keys()];
  let written = 0;
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100);
    const existing = await queryAllAsync(
      `SELECT DISTINCT shiprocket_order_id FROM shiprocket_ledger WHERE tenant_id = ? AND shiprocket_order_id IN (${batch.map(() => '?').join(', ')})`,
      [tenantId, ...batch]
    );
    const rows = existing.map(row => ordersById.get(row.shiprocket_order_id));
    if (!rows.length) continue;
    await executeAsync(
      `INSERT INTO shiprocket_order_geography (tenant_id, shiprocket_order_id, destination_state, order_value)
       VALUES ${rows.map(() => '(?, ?, ?, ?)').join(', ')}
       ON CONFLICT (tenant_id, shiprocket_order_id) DO UPDATE SET
         destination_state = EXCLUDED.destination_state,
         order_value = COALESCE(EXCLUDED.order_value, shiprocket_order_geography.order_value)`,
      rows.flat()
    );
    written += rows.length;
  }
  return written;
}

export async function syncShiprocketOrderGeography({ tenantId, from, to }) {
  const day = 86400000;
  const parseDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value + 'T00:00:00Z') : NaN;
  const first = parseDay(from);
  const last = parseDay(to);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last - first < 0 || last - first > 27 * day ||
      new Date(first).toISOString().slice(0, 10) !== from || new Date(last).toISOString().slice(0, 10) !== to) {
    throw new Error('Choose a valid Shiprocket date window of up to 28 days.');
  }
  const token = await getShiprocketAuthToken({ tenantId });
  let written = 0;
  for (let page = 1; page <= 50; page++) {
    const response = await getShiprocketOrders({ from, to, page, token, tenantId });
    const orders = response.data?.data;
    if (!response.ok || !Array.isArray(orders)) throw new Error(`Shiprocket destination lookup failed (HTTP ${response.status}).`);
    const pagination = response.data?.meta?.pagination;
    written += await saveShiprocketOrderGeography(tenantId, orders);
    if (!pagination?.links?.next && page >= (pagination?.total_pages ?? (Math.ceil((pagination?.total ?? 0) / 100) || 1))) {
      return { written };
    }
    if (!orders.length) throw new Error('Shiprocket destination pagination returned an incomplete page.');
  }
  throw new Error('Shiprocket destination lookup exceeded its page limit.');
}

/**
 * Full Historical & Real-Time Sync Service
 * Paginates through account-wide Shiprocket history, preserving all source metadata
 */
export async function syncShiprocketDirectData({ tenantId, from, to, maxPages = 50 } = {}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID is required for syncShiprocketDirectData (fail closed)');
  }
  const cleanTenantId = tenantId.trim();
  const token = await getShiprocketAuthToken({ tenantId: cleanTenantId }).catch(err => {
    console.warn(`[Shiprocket Sync] Auth notice for ${cleanTenantId}:`, err.message);
    return null;
  });

  if (!token) {
    return {
      success: false,
      error: `Shiprocket is not connected for workspace "${cleanTenantId}". Please connect Shiprocket in Settings.`,
      shipmentsUpserted: 0,
      ordersFetched: 0
    };
  }

  // Shiprocket API rejects date ranges > 30 days with HTTP 400.
  // Split any range > 28 days into 28-day windows; if no explicit range is passed (or '2024-01-01' default), cap to 90 days for fast single-call sync.
  const toDateStr = to || new Date().toISOString().split('T')[0];
  const isUnboundedDefault = !from || from === '2024-01-01';
  const rawFromStr = isUnboundedDefault ? new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0] : from;
  const toMs = new Date(`${toDateStr}T00:00:00Z`).getTime();
  const fromMs = isUnboundedDefault
    ? Math.max(new Date(`${rawFromStr}T00:00:00Z`).getTime(), toMs - 90 * 24 * 60 * 60 * 1000)
    : new Date(`${rawFromStr}T00:00:00Z`).getTime();
  const windows = [];
  const DAY_MS = 24 * 60 * 60 * 1000;
  let cursorEnd = toMs;
  while (cursorEnd >= fromMs) {
    const cursorStart = Math.max(fromMs, cursorEnd - 27 * DAY_MS);
    windows.push({
      from: new Date(cursorStart).toISOString().split('T')[0],
      to: new Date(cursorEnd).toISOString().split('T')[0]
    });
    cursorEnd = cursorStart - DAY_MS;
  }

  const logisticsScope = await getLogisticsScope(cleanTenantId, 'shiprocket');
  const syncLogId = 'sync_sr_' + Date.now();
  let totalShipmentsUpserted = 0;
  let totalOrdersFetched = 0;
  let totalShipmentPagesProcessed = 0;

  try {
    // 1. Ingest shipments pagination across 28-day windows
    for (const win of windows) {
      let currentPage = 1;
      let hasMorePages = true;

      while (hasMorePages && currentPage <= maxPages) {
        totalShipmentPagesProcessed++;
        const shipmentsRes = await getShiprocketShipments({
          from: win.from,
          to: win.to,
          page: currentPage,
          perPage: 100,
          token,
          tenantId: cleanTenantId
        });

      if (!shipmentsRes.ok || !Array.isArray(shipmentsRes.data?.data)) {
        throw new Error(`Shiprocket shipments could not be loaded (HTTP ${shipmentsRes.status}).`);
      }
      const shipments = shipmentsRes.data.data;
      const pagination = shipmentsRes.data?.meta?.pagination || {};
      totalOrdersFetched += shipments.length;

      if (shipments.length === 0) {
        break;
      }

      const shipmentBatchRows = [];
      const pageNowIso = new Date().toISOString();
      for (const s of shipments) {
        if (!s.awb && !s.awb_code && !s.id) continue;

        const awbCode = String(s.awb || s.awb_code || `PENDING_${s.id}`).trim();
        const orderId = String(s.channel_order_id || s.order_id || '').trim();
        const channelOrderId = String(s.channel_order_id || '').trim();
        const shiprocketOrderId = String(s.order_id || '').trim();
        const shipmentId = String(s.id || s.shipment_id || '').trim();
        const channelId = String(s.channel_id || '').trim();
        const channelName = String(s.channel_name || s.channel || '').trim();
        const pickupLocation = String(s.pickup_location || s.pickup_location_name || '').trim();
        const pickupLocationId = String(s.pickup_location_id || '').trim();
        const pickupAddress = String(s.pickup_address || s.pickup_address_line1 || '').trim();
        const courierName = String(s.courier_name || s.courier || '').trim();

        // Fail-closed tenant logistics scope check
        const inScope = matchesLogisticsScope({
          channel_id: channelId,
          channel_name: channelName,
          pickup_location: pickupLocation,
          pickup_location_id: pickupLocationId
        }, logisticsScope);

        if (!inScope) {
          continue; // Exclude out-of-scope shipment from tenant ingestion
        }

        const sku = s.products?.[0]?.sku || s.sku || '';
        const paymentMode = (s.payment_method || '').toUpperCase().includes('COD') ? 'COD' : 'Prepaid';
        const rawDate = s.created_at || s.order_date || s.channel_created_at;
        const orderDate = normalizeRawDateToIso(rawDate);
        const rawAwbAssignDate = s.awb_assign_date || s.pickup_scheduled_date || s.created_at || null;
        const awbAssignDate = rawAwbAssignDate ? normalizeRawDateToIso(rawAwbAssignDate).substring(0, 10) : null;
        const rawPickupScheduled = s.pickup_scheduled_date || null;
        const pickupScheduledDate = rawPickupScheduled ? normalizeRawDateToIso(rawPickupScheduled).substring(0, 10) : null;
        
        // Canonical status normalization with preservation of raw status
        const rawStatus = String(s.status || s.current_status || '').trim();
        const status = normalizeShiprocketStatus(rawStatus, s.status_code);

        // Import only amounts supplied by Shiprocket.
        const { forwardFreight, rtoFreight, weightDiscrepancy, codCharges, gstDeducted, totalDeductions } =
          readShipmentCharges(s, status);

        const isNdrStatus = Boolean(status === 'NDR' || String(rawStatus || '').toUpperCase().includes('UNDELIVERED') || String(status || '').toUpperCase().includes('UNDELIVERED'));

        shipmentBatchRows.push([
          `sr_${awbCode}`,
          awbCode,
          orderId,
          sku,
          paymentMode,
          orderDate,
          awbAssignDate,
          pickupScheduledDate,
          status,
          rawStatus,
          channelId,
          channelName,
          pickupLocation,
          pickupLocationId,
          pickupAddress,
          shiprocketOrderId,
          channelOrderId,
          shipmentId,
          courierName,
          forwardFreight,
          rtoFreight,
          weightDiscrepancy,
          codCharges,
          gstDeducted,
          totalDeductions,
          isNdrStatus,
          cleanTenantId,
          pageNowIso
        ]);
      }

      if (shipmentBatchRows.length > 0) {
        await batchUpsertAsync({
          table: 'shiprocket_ledger',
          columns: [
            'id', 'awb_code', 'order_id', 'sku', 'payment_mode', 'order_date', 'awb_assign_date', 'pickup_scheduled_date',
            'status', 'raw_status', 'channel_id', 'channel_name', 'pickup_location', 'pickup_location_id', 'pickup_address',
            'shiprocket_order_id', 'channel_order_id', 'shipment_id', 'courier_name', 'forward_freight', 'rto_freight',
            'weight_discrepancy', 'cod_charges', 'gst_deducted', 'total_deductions', 'had_ndr', 'tenant_id', 'updated_at'
          ],
          rows: shipmentBatchRows,
          conflictTarget: 'id',
          updateClauses: [
            'order_id = EXCLUDED.order_id',
            "sku = COALESCE(NULLIF(EXCLUDED.sku, ''), shiprocket_ledger.sku)",
            "payment_mode = COALESCE(NULLIF(EXCLUDED.payment_mode, ''), shiprocket_ledger.payment_mode)",
            'order_date = EXCLUDED.order_date',
            'awb_assign_date = COALESCE(EXCLUDED.awb_assign_date, shiprocket_ledger.awb_assign_date)',
            'pickup_scheduled_date = COALESCE(EXCLUDED.pickup_scheduled_date, shiprocket_ledger.pickup_scheduled_date)',
            'status = EXCLUDED.status',
            'raw_status = EXCLUDED.raw_status',
            'channel_id = EXCLUDED.channel_id',
            'channel_name = EXCLUDED.channel_name',
            'pickup_location = EXCLUDED.pickup_location',
            'pickup_location_id = EXCLUDED.pickup_location_id',
            'pickup_address = EXCLUDED.pickup_address',
            'shiprocket_order_id = EXCLUDED.shiprocket_order_id',
            'channel_order_id = EXCLUDED.channel_order_id',
            'shipment_id = EXCLUDED.shipment_id',
            'courier_name = EXCLUDED.courier_name',
            'forward_freight = COALESCE(EXCLUDED.forward_freight, shiprocket_ledger.forward_freight)',
            'rto_freight = COALESCE(EXCLUDED.rto_freight, shiprocket_ledger.rto_freight)',
            'weight_discrepancy = COALESCE(EXCLUDED.weight_discrepancy, shiprocket_ledger.weight_discrepancy)',
            'cod_charges = COALESCE(EXCLUDED.cod_charges, shiprocket_ledger.cod_charges)',
            'gst_deducted = COALESCE(EXCLUDED.gst_deducted, shiprocket_ledger.gst_deducted)',
            'total_deductions = COALESCE(EXCLUDED.total_deductions, shiprocket_ledger.total_deductions)',
            'had_ndr = (COALESCE(shiprocket_ledger.had_ndr, FALSE) OR EXCLUDED.had_ndr)',
            'tenant_id = EXCLUDED.tenant_id',
            'updated_at = NOW()'
          ],
          chunkSize: 200
        });
        totalShipmentsUpserted += shipmentBatchRows.length;
      }

        const hasNextLink = Boolean(pagination?.links?.next);
        const totalPages = pagination.total_pages || (hasNextLink ? currentPage + 1 : currentPage);
        if (!hasNextLink && currentPage >= totalPages) {
          hasMorePages = false;
        } else {
          currentPage++;
        }
      }
      if (hasMorePages && currentPage > maxPages) throw new Error('Shiprocket shipment page limit reached. Select a shorter date range.');
    }

    // 2. Ingest historical Orders only if shipments pagination returned 0 rows (avoids redundant 60s timeout)
    let totalOrderPagesProcessed = 0;
    if (totalShipmentsUpserted === 0) {
      const statusFilters = [undefined, 'rto', 'delivered', 'undelivered', 'in_transit', 'canceled'];
      for (const win of windows) {
        for (const filterBy of statusFilters) {
          let ordPage = 1;
          let ordMore = true;
          while (ordMore && ordPage <= maxPages) {
            const fetchParams = {
              from: win.from,
              to: win.to,
              page: ordPage,
          per_page: 100
        };
        if (filterBy) fetchParams.filter_by = filterBy;

        const ordRes = await shiprocketFetch('/orders', fetchParams, { token, tenantId: cleanTenantId });
        if (!ordRes.ok || !Array.isArray(ordRes.data?.data)) {
          throw new Error(`Shiprocket orders could not be loaded (HTTP ${ordRes.status}).`);
        }
        const orders = ordRes.data.data;
        const ordPagination = ordRes.data?.meta?.pagination || {};
        totalOrdersFetched += orders.length;
        totalOrderPagesProcessed++;

        if (orders.length === 0) {
          break;
        }

        const orderBatchRows = [];
        const orderPageNowIso = new Date().toISOString();
        for (const o of orders) {
          const orderId = String(o.channel_order_id || o.id || '').trim();
          const channelOrderId = String(o.channel_order_id || '').trim();
          const shiprocketOrderId = String(o.id || '').trim();
          const channelId = String(o.channel_id || '').trim();
          const channelName = String(o.channel_name || o.channel || '').trim();
          const pickupLocation = String(o.pickup_location || o.pickup_location_name || '').trim();
          const pickupLocationId = String(o.pickup_location_id || '').trim();
          const pickupAddress = String(o.pickup_address || o.pickup_address_line1 || '').trim();

          // Fail-closed tenant logistics scope check
          const inScope = matchesLogisticsScope({
            channel_id: channelId,
            channel_name: channelName,
            pickup_location: pickupLocation,
            pickup_location_id: pickupLocationId
          }, logisticsScope);

          if (!inScope) {
            continue; // Exclude out-of-scope order from tenant ingestion
          }

          const paymentMode = (o.payment_method || '').toUpperCase().includes('COD') ? 'COD' : 'Prepaid';
          const rawDate = o.created_at || o.order_date || o.channel_created_at;
          const orderDate = normalizeRawDateToIso(rawDate);
          const sku = o.products?.[0]?.sku || o.sku || '';

          const shipments = Array.isArray(o.shipments) && o.shipments.length > 0 ? o.shipments : [null];
          const shipmentBatchRows = [];
      const pageNowIso = new Date().toISOString();
      for (const s of shipments) {
            const awbCode = s && (s.awb || s.awb_code) ? String(s.awb || s.awb_code).trim() : `PENDING_${o.id}`;
            const shipmentId = s && s.id ? String(s.id).trim() : '';
            const courierName = s && (s.courier_name || s.courier) ? String(s.courier_name || s.courier).trim() : '';
            const rawStatus = String((s && (s.current_status || s.status)) || o.status || '').trim();
            const status = normalizeShiprocketStatus(rawStatus, (s && s.status_code) || o.status_code);

            const { forwardFreight, rtoFreight, weightDiscrepancy, codCharges, gstDeducted, totalDeductions } =
              readShipmentCharges(s, status, o.payment_method || o.payment_mode);

            const isNdrStatus = Boolean(status === 'NDR' || String(rawStatus || '').toUpperCase().includes('UNDELIVERED') || String(status || '').toUpperCase().includes('UNDELIVERED'));

            orderBatchRows.push([
              `sr_${awbCode}`,
              awbCode,
              orderId,
              sku,
              paymentMode,
              orderDate,
              status,
              rawStatus,
              channelId,
              channelName,
              pickupLocation,
              pickupLocationId,
              pickupAddress,
              shiprocketOrderId,
              channelOrderId,
              shipmentId,
              courierName,
              forwardFreight,
              rtoFreight,
              weightDiscrepancy,
              codCharges,
              gstDeducted,
              totalDeductions,
              isNdrStatus,
              cleanTenantId,
              orderPageNowIso
            ]);
          }
        }

        if (orderBatchRows.length > 0) {
          await batchUpsertAsync({
            table: 'shiprocket_ledger',
            columns: [
              'id', 'awb_code', 'order_id', 'sku', 'payment_mode', 'order_date', 'status', 'raw_status',
              'channel_id', 'channel_name', 'pickup_location', 'pickup_location_id', 'pickup_address',
              'shiprocket_order_id', 'channel_order_id', 'shipment_id', 'courier_name', 'forward_freight',
              'rto_freight', 'weight_discrepancy', 'cod_charges', 'gst_deducted', 'total_deductions',
              'had_ndr', 'tenant_id', 'updated_at'
            ],
            rows: orderBatchRows,
            conflictTarget: 'id',
            updateClauses: [
              'order_id = EXCLUDED.order_id',
              "sku = COALESCE(NULLIF(EXCLUDED.sku, ''), shiprocket_ledger.sku)",
              "payment_mode = COALESCE(NULLIF(EXCLUDED.payment_mode, ''), shiprocket_ledger.payment_mode)",
              'order_date = EXCLUDED.order_date',
              'status = EXCLUDED.status',
              'raw_status = EXCLUDED.raw_status',
              'channel_id = EXCLUDED.channel_id',
              'channel_name = EXCLUDED.channel_name',
              'pickup_location = EXCLUDED.pickup_location',
              'pickup_location_id = EXCLUDED.pickup_location_id',
              'pickup_address = EXCLUDED.pickup_address',
              'shiprocket_order_id = EXCLUDED.shiprocket_order_id',
              'channel_order_id = EXCLUDED.channel_order_id',
              'shipment_id = EXCLUDED.shipment_id',
              'courier_name = EXCLUDED.courier_name',
              'forward_freight = COALESCE(EXCLUDED.forward_freight, shiprocket_ledger.forward_freight)',
              'rto_freight = COALESCE(EXCLUDED.rto_freight, shiprocket_ledger.rto_freight)',
              'weight_discrepancy = COALESCE(EXCLUDED.weight_discrepancy, shiprocket_ledger.weight_discrepancy)',
              'cod_charges = COALESCE(EXCLUDED.cod_charges, shiprocket_ledger.cod_charges)',
              'gst_deducted = COALESCE(EXCLUDED.gst_deducted, shiprocket_ledger.gst_deducted)',
              'total_deductions = COALESCE(EXCLUDED.total_deductions, shiprocket_ledger.total_deductions)',
              'had_ndr = (COALESCE(shiprocket_ledger.had_ndr, FALSE) OR EXCLUDED.had_ndr)',
              'tenant_id = EXCLUDED.tenant_id',
              'updated_at = NOW()'
            ],
            chunkSize: 200
          });
          totalShipmentsUpserted += orderBatchRows.length;
        }

            const ordTotalPages = ordPagination.total_pages || Math.ceil((ordPagination.total || 0) / 100) || 1;
            if (!ordPagination.links?.next && ordPage >= ordTotalPages) {
              ordMore = false;
            } else {
              ordPage++;
            }
          }
          if (ordMore && ordPage > maxPages) throw new Error('Shiprocket order page limit reached. Select a shorter date range.');
        }
      }
    }

    // Purge any stale/orphan placeholder rows for orders that have real AWBs
    try {
      await executeAsync(
        `DELETE FROM shiprocket_ledger 
         WHERE (awb_code LIKE 'PENDING_%' OR awb_code LIKE 'SR_%')
           AND (tenant_id = ? OR tenant_id IS NULL)
           AND (
             channel_order_id IN (SELECT channel_order_id FROM shiprocket_ledger WHERE awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND (tenant_id = ? OR tenant_id IS NULL) AND channel_order_id IS NOT NULL AND channel_order_id != '')
             OR order_id IN (SELECT order_id FROM shiprocket_ledger WHERE awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND (tenant_id = ? OR tenant_id IS NULL) AND order_id IS NOT NULL AND order_id != '')
             OR shiprocket_order_id IN (SELECT shiprocket_order_id FROM shiprocket_ledger WHERE awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND (tenant_id = ? OR tenant_id IS NULL) AND shiprocket_order_id IS NOT NULL AND shiprocket_order_id != '')
           )`,
        [cleanTenantId, cleanTenantId, cleanTenantId, cleanTenantId]
      );
    } catch (purgeErr) {
      console.warn('Placeholder purge notice:', purgeErr.message);
    }

    const nowIso = new Date().toISOString();
    await executeAsync(
      `INSERT INTO settings (key, value) VALUES ('last_sync_shiprocket', ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [nowIso]
    );

    return {
      success: true,
      syncLogId,
      recordsSynced: totalShipmentsUpserted,
      shipmentPagesProcessed: totalShipmentPagesProcessed,
      orderPagesProcessed: totalOrderPagesProcessed,
      totalOrdersFetched
    };
  } catch (err) {
    console.error('Shiprocket direct sync error:', err);
    throw err;
  }
}

/**
 * Rehydrates legacy/unpopulated Shiprocket rows by fetching authentic source records from Shiprocket API
 */
export async function rehydrateLegacyShiprocketRows() {
  const legacyRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE channel_id IS NULL OR channel_id = '' OR channel_name IS NULL OR channel_name = ''
    ORDER BY order_date DESC
  `);

  let rehydratedCount = 0;
  let notFoundCount = 0;
  let insufficientIdCount = 0;
  let errorCount = 0;
  let apiNoFieldCount = 0;

  const results = [];

  for (const row of legacyRows) {
    const rawAwb = String(row.awb_code || '').trim();
    const rawOrdId = String(row.shiprocket_order_id || row.order_id || '').trim();
    const rawShipId = String(row.shipment_id || '').trim();

    if (!rawAwb && !rawOrdId && !rawShipId) {
      insufficientIdCount++;
      results.push({ id: row.id, status: 'INSUFFICIENT_IDENTIFIER', orderId: row.order_id });
      continue;
    }

    try {
      let sourceData = null;

      // Strategy 1: Fetch by order ID if it looks numeric (Shiprocket Order ID)
      if (rawOrdId && /^\d+$/.test(rawOrdId)) {
        try {
          const ordRes = await shiprocketFetch(`/orders/show/${rawOrdId}`);
          if (ordRes.ok && ordRes.data?.data) {
            sourceData = ordRes.data.data;
          }
        } catch (e) {
          // ignore and try next strategy
        }
      }

      // Strategy 2: Fetch by shipment ID
      if (!sourceData && rawShipId && /^\d+$/.test(rawShipId)) {
        try {
          const shipRes = await shiprocketFetch(`/shipments/${rawShipId}`);
          if (shipRes.ok && shipRes.data?.data) {
            sourceData = shipRes.data.data;
          }
        } catch (e) {
          // ignore and try next strategy
        }
      }

      // Strategy 3: Search orders by channel_order_id (e.g. #B263...)
      if (!sourceData && row.order_id) {
        try {
          const searchRes = await shiprocketFetch(`/orders`, { search: row.order_id.replace(/^#/, '') });
          if (searchRes.ok && searchRes.data?.data?.length > 0) {
            sourceData = searchRes.data.data[0];
          }
        } catch (e) {
          // ignore
        }
      }

      if (sourceData) {
        const channelId = String(sourceData.channel_id || '').trim();
        const channelName = String(sourceData.channel_name || sourceData.channel || '').trim();
        const pickupLocation = String(sourceData.pickup_location || sourceData.pickup_location_name || '').trim();
        const pickupLocationId = String(sourceData.pickup_location_id || '').trim();
        const pickupAddress = String(sourceData.pickup_address || sourceData.pickup_address_line1 || '').trim();
        const shiprocketOrderId = String(sourceData.id || sourceData.order_id || '').trim();
        const channelOrderId = String(sourceData.channel_order_id || '').trim();
        const courierName = String(sourceData.courier_name || sourceData.courier || row.courier_name || '').trim();
        const rawStatus = String(sourceData.status || sourceData.current_status || row.raw_status || '').trim();

        if (channelId || channelName || pickupLocation) {
          await executeAsync(`
            UPDATE shiprocket_ledger 
            SET channel_id = ?,
                channel_name = ?,
                pickup_location = ?,
                pickup_location_id = ?,
                pickup_address = ?,
                shiprocket_order_id = COALESCE(NULLIF(?, ''), shiprocket_order_id),
                channel_order_id = COALESCE(NULLIF(?, ''), channel_order_id),
                courier_name = COALESCE(NULLIF(?, ''), courier_name),
                raw_status = COALESCE(NULLIF(?, ''), raw_status),
                updated_at = NOW()
            WHERE id = ?
          `, [
            channelId,
            channelName,
            pickupLocation,
            pickupLocationId,
            pickupAddress,
            shiprocketOrderId,
            channelOrderId,
            courierName,
            rawStatus,
            row.id
          ]);
          rehydratedCount++;
          results.push({ id: row.id, status: 'REHYDRATED', channelName, pickupLocation });
        } else {
          apiNoFieldCount++;
          results.push({ id: row.id, status: 'API_DOES_NOT_EXPOSE_FIELD', orderId: row.order_id });
        }
      } else {
        notFoundCount++;
        results.push({ id: row.id, status: 'SOURCE_RECORD_NOT_FOUND', orderId: row.order_id });
      }
    } catch (err) {
      errorCount++;
      results.push({ id: row.id, status: 'ERROR', error: err.message });
    }
  }

  const remainingUnknown = (await queryOneAsync(`
    SELECT COUNT(*) as count FROM shiprocket_ledger 
    WHERE channel_id IS NULL OR channel_id = '' OR channel_name IS NULL OR channel_name = ''
  `))?.count || 0;

  return {
    totalLegacyEvaluated: legacyRows.length,
    rehydratedCount,
    notFoundCount,
    insufficientIdCount,
    apiNoFieldCount,
    errorCount,
    remainingUnknown: parseInt(remainingUnknown, 10),
    sampleResults: results.slice(0, 10)
  };
}

/**
 * Direct Shiprocket Historical Availability Audit
 * Paginates through all pages for each month (no 100-item cap) to find true source counts
 */
export async function auditDirectShiprocketHistory(options = {}) {
  const allMonths = [
    { name: '2026-04', from: '2026-04-01', to: '2026-04-30' },
    { name: '2026-05', from: '2026-05-01', to: '2026-05-31' },
    { name: '2026-06', from: '2026-06-01', to: '2026-06-30' },
    { name: '2026-07', from: '2026-07-01', to: '2026-07-31' },
    { name: '2026-08', from: '2026-08-01', to: '2026-08-21' }
  ];

  const months = options.month ? allMonths.filter(m => m.name === options.month) : allMonths;

  const monthlyReport = [];

  for (const m of months) {
    const uniqueOrders = new Set();
    const uniqueShipments = new Set();
    const uniqueAwbs = new Set();

    let earliestOrderDate = null;
    let latestOrderDate = null;
    let earliestShipDate = null;
    let latestShipDate = null;
    let rawError = null;

    let apiReportedOrdersTotal = null;
    let apiReportedShipmentsTotal = null;
    let orderPagesFetched = 0;
    let shipmentPagesFetched = 0;

    // 1. Fetch Page 1 of Orders & read pagination metadata
    try {
      const page1Res = await getShiprocketOrders({ from: m.from, to: m.to, page: 1, perPage: 100 });
      orderPagesFetched++;
      const page1Orders = page1Res.data?.data || [];
      const pagination = page1Res.data?.meta?.pagination || {};
      apiReportedOrdersTotal = pagination.total !== undefined ? pagination.total : null;
      const totalPages = Math.min(pagination.total_pages || Math.ceil((pagination.total || 0) / 100) || (page1Orders.length >= 100 ? 15 : 1), 15);

      for (const o of page1Orders) {
        const ordId = String(o.id || o.channel_order_id || '').trim();
        if (ordId) uniqueOrders.add(ordId);
        const rawDate = o.created_at || o.order_date;
        if (rawDate) {
          if (!earliestOrderDate || rawDate < earliestOrderDate) earliestOrderDate = rawDate;
          if (!latestOrderDate || rawDate > latestOrderDate) latestOrderDate = rawDate;
        }
      }

      // Fetch remaining pages in parallel
      if (totalPages > 1) {
        const remainingPages = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);
        const pagePromises = remainingPages.map(p => getShiprocketOrders({ from: m.from, to: m.to, page: p, perPage: 100 }));
        const pageResults = await Promise.allSettled(pagePromises);
        for (const pr of pageResults) {
          if (pr.status === 'fulfilled') {
            orderPagesFetched++;
            const pOrders = pr.value.data?.data || [];
            for (const o of pOrders) {
              const ordId = String(o.id || o.channel_order_id || '').trim();
              if (ordId) uniqueOrders.add(ordId);
              const rawDate = o.created_at || o.order_date;
              if (rawDate) {
                if (!earliestOrderDate || rawDate < earliestOrderDate) earliestOrderDate = rawDate;
                if (!latestOrderDate || rawDate > latestOrderDate) latestOrderDate = rawDate;
              }
            }
          }
        }
      }
    } catch (err) {
      rawError = 'Orders error: ' + err.message;
    }

    // 2. Fetch Page 1 of Shipments & read pagination metadata
    try {
      const page1Res = await getShiprocketShipments({ from: m.from, to: m.to, page: 1, perPage: 100 });
      shipmentPagesFetched++;
      const page1Shipments = page1Res.data?.data || [];
      const pagination = page1Res.data?.meta?.pagination || {};
      apiReportedShipmentsTotal = pagination.total !== undefined ? pagination.total : null;
      const totalPages = Math.min(pagination.total_pages || Math.ceil((pagination.total || 0) / 100) || (page1Shipments.length >= 100 ? 15 : 1), 15);

      for (const s of page1Shipments) {
        const sId = String(s.id || s.shipment_id || '').trim();
        const awb = String(s.awb || s.awb_code || '').trim();
        if (sId) uniqueShipments.add(sId);
        if (awb) uniqueAwbs.add(awb);
        const rawDate = s.created_at || s.order_date;
        if (rawDate) {
          if (!earliestShipDate || rawDate < earliestShipDate) earliestShipDate = rawDate;
          if (!latestShipDate || rawDate > latestShipDate) latestShipDate = rawDate;
        }
      }

      // Fetch remaining shipment pages in parallel
      if (totalPages > 1) {
        const remainingPages = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);
        const pagePromises = remainingPages.map(p => getShiprocketShipments({ from: m.from, to: m.to, page: p, perPage: 100 }));
        const pageResults = await Promise.allSettled(pagePromises);
        for (const pr of pageResults) {
          if (pr.status === 'fulfilled') {
            shipmentPagesFetched++;
            const pShipments = pr.value.data?.data || [];
            for (const s of pShipments) {
              const sId = String(s.id || s.shipment_id || '').trim();
              const awb = String(s.awb || s.awb_code || '').trim();
              if (sId) uniqueShipments.add(sId);
              if (awb) uniqueAwbs.add(awb);
              const rawDate = s.created_at || s.order_date;
              if (rawDate) {
                if (!earliestShipDate || rawDate < earliestShipDate) earliestShipDate = rawDate;
                if (!latestShipDate || rawDate > latestShipDate) latestShipDate = rawDate;
              }
            }
          }
        }
      }
    } catch (err) {
      rawError = (rawError ? rawError + ' | ' : '') + 'Shipments error: ' + err.message;
    }

    monthlyReport.push({
      month: m.name,
      from: m.from,
      to: m.to,
      directSourceOrders: uniqueOrders.size,
      directSourceShipments: uniqueShipments.size,
      directSourceAwbs: uniqueAwbs.size,
      apiReportedOrdersTotal,
      apiReportedShipmentsTotal,
      orderPagesFetched,
      shipmentPagesFetched,
      earliestOrderDate,
      latestOrderDate,
      earliestShipDate,
      latestShipDate,
      error: rawError
    });
  }

  return monthlyReport;
}

/**
 * Backfills all historical Shiprocket data month-by-month into Neon PostgreSQL idempotently
 */
export async function backfillAllHistoricalShiprocket() {
  const months = [
    { from: '2026-05-01', to: '2026-05-31' },
    { from: '2026-06-01', to: '2026-06-30' },
    { from: '2026-07-01', to: '2026-07-31' },
    { from: '2026-08-01', to: '2026-08-21' }
  ];

  let totalBackfilled = 0;
  const monthResults = [];

  for (const m of months) {
    try {
      const res = await syncShiprocketDirectData({ from: m.from, to: m.to, maxPages: 50 });
      totalBackfilled += (res.recordsSynced || 0);
      monthResults.push({
        month: m.from.slice(0, 7),
        recordsSynced: res.recordsSynced,
        shipmentPages: res.shipmentPagesProcessed,
        orderPages: res.orderPagesProcessed
      });
    } catch (err) {
      monthResults.push({
        month: m.from.slice(0, 7),
        error: err.message
      });
    }
  }

  // Run normalization migration across all database rows
  await executeAsync(`
    UPDATE shiprocket_ledger 
    SET pickup_location = 'warehouse',
        pickup_location_id = '7775931',
        pickup_address = 'Godown No-4, Kevadiya Farm, Haridarshan No Khado, Dabholi, Surat, Surat 395004'
    WHERE pickup_location ILIKE '%godown%' 
       OR pickup_location ILIKE '%haridarshan%' 
       OR pickup_location_id = '7775931'
       OR (pickup_location = 'warehouse' AND (pickup_location_id IS NULL OR pickup_location_id = ''));

    UPDATE shiprocket_ledger
    SET channel_id = '10743985',
        channel_name = 'Shopify_9'
    WHERE channel_name ILIKE '%Shopify_9%' OR channel_name ILIKE '%Buddhaji%';
  `);

  return {
    totalBackfilled,
    monthResults
  };
}

/**
 * Dynamic Set Arithmetic and Membership Breakdown for Store Data Scope
 */
export async function auditScopeArithmetic() {
  const storeScope = await getShiprocketStoreScope();
  const allShipments = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger ORDER BY order_date DESC
  `);
  const allShopifyOrders = await queryAllAsync(`
    SELECT shopify_order_id, id FROM shopify_orders
  `);

  const shopifyIdSet = new Set();
  for (const o of allShopifyOrders) {
    const raw = String(o.shopify_order_id || o.id || '').trim();
    if (raw) {
      shopifyIdSet.add(raw);
      shopifyIdSet.add(raw.replace(/^#/, ''));
      shopifyIdSet.add('#' + raw.replace(/^#/, ''));
    }
  }

  const setTotal = new Set();
  const setScoped = new Set();
  const setExcluded = new Set();
  const rawRowMap = new Map();

  for (const s of allShipments) {
    const key = String(s.awb_code || s.id).trim();
    setTotal.add(key);
    rawRowMap.set(key, s);

    if (isShipmentInStoreScope(s, storeScope)) {
      setScoped.add(key);
    } else {
      setExcluded.add(key);
    }
  }

  return {
    totalShipments: setTotal.size,
    storeScopedShipments: setScoped.size,
    excludedShipments: setExcluded.size,
    storeScope
  };
}

/**
 * Generates Cross-Tabulation of Channel × Pickup Location with Shopify Match Rates
 */
export async function getChannelPickupCrossTab() {
  const allShipments = await queryAllAsync('SELECT * FROM shiprocket_ledger ORDER BY order_date DESC');
  const allShopifyOrders = await queryAllAsync('SELECT shopify_order_id, id FROM shopify_orders');

  const shopifyIdSet = new Set();
  for (const o of allShopifyOrders) {
    const raw = String(o.shopify_order_id || o.id || '').trim();
    if (raw) {
      shopifyIdSet.add(raw);
      shopifyIdSet.add(raw.replace(/^#/, ''));
      shopifyIdSet.add('#' + raw.replace(/^#/, ''));
    }
  }

  const crossMap = new Map();

  for (const s of allShipments) {
    const chId = String(s.channel_id || '').trim() || 'UNPOPULATED';
    const chName = String(s.channel_name || '').trim() || 'UNPOPULATED';
    const pkName = String(s.pickup_location || '').trim() || 'UNPOPULATED';
    const pkId = String(s.pickup_location_id || '').trim() || 'UNPOPULATED';

    const groupKey = `${chName} (${chId}) __ ${pkName}`;
    if (!crossMap.has(groupKey)) {
      crossMap.set(groupKey, {
        channelId: chId,
        channelName: chName,
        pickupLocation: pkName,
        pickupLocationId: pkId,
        uniqueOrderIds: new Set(),
        shipmentCount: 0,
        matchedShopifyOrderIds: new Set(),
        sampleOrderIds: []
      });
    }

    const group = crossMap.get(groupKey);
    group.shipmentCount++;
    const ordId = String(s.channel_order_id || s.order_id || '').trim();
    if (ordId) {
      group.uniqueOrderIds.add(ordId);
      if (shopifyIdSet.has(ordId) || shopifyIdSet.has(ordId.replace(/^#/, '')) || shopifyIdSet.has('#' + ordId.replace(/^#/, ''))) {
        group.matchedShopifyOrderIds.add(ordId);
      }
      if (group.sampleOrderIds.length < 3) {
        group.sampleOrderIds.push(ordId);
      }
    }
  }

  const crossTab = [];
  for (const [key, val] of crossMap.entries()) {
    const uniqueOrders = val.uniqueOrderIds.size;
    const matchedOrders = val.matchedShopifyOrderIds.size;
    const matchRatePct = uniqueOrders > 0 ? Number(((matchedOrders / uniqueOrders) * 100).toFixed(1)) : 0;
    crossTab.push({
      channel: val.channelName,
      channelId: val.channelId,
      pickupLocation: val.pickupLocation,
      uniqueOrders,
      shipments: val.shipmentCount,
      shopifyMatchedOrders: matchedOrders,
      matchRatePct,
      sampleChannelOrderIds: val.sampleOrderIds.join(', ')
    });
  }

  return crossTab.sort((a, b) => b.shipments - a.shipments);
}

/**
 * Comprehensive Direct Shiprocket Audit for Last 30 Days (2026-07-23 to 2026-08-21)
 * Paginates all orders, computes raw account vs Buddhaji scoped totals, and reconciles with Neon
 */
export async function auditDirectShiprocketLast30Days() {
  const from = '2026-07-23';
  const to = '2026-08-21';

  const rawOrdersMap = new Map();
  const rawShipmentsMap = new Map();
  const rawAwbsSet = new Set();

  const channelMap = {};
  const pickupMap = {};
  const statusMap = {};

  let pagesFetched = 0;
  let apiReportedTotal = null;

  // 1. Fetch Page 1
  const page1Res = await getShiprocketOrders({ from, to, page: 1, perPage: 100 });
  pagesFetched++;
  const page1Orders = page1Res.data?.data || [];
  const pagination = page1Res.data?.meta?.pagination || {};
  apiReportedTotal = pagination.total !== undefined ? pagination.total : null;
  const totalPages = Math.min(pagination.total_pages || Math.ceil((pagination.total || 0) / 100) || 1, 30);

  const allOrderPages = [page1Orders];

  // 2. Fetch remaining pages in parallel batches
  if (totalPages > 1) {
    const remainingPages = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);
    const pagePromises = remainingPages.map(p => getShiprocketOrders({ from, to, page: p, perPage: 100 }));
    const results = await Promise.allSettled(pagePromises);
    for (const r of results) {
      if (r.status === 'fulfilled') {
        pagesFetched++;
        const ords = r.value.data?.data || [];
        allOrderPages.push(ords);
      }
    }
  }

  // 3. Process all fetched orders
  for (const pageOrds of allOrderPages) {
    for (const o of pageOrds) {
      const ordId = String(o.id || o.channel_order_id || '').trim();
      if (ordId && !rawOrdersMap.has(ordId)) {
        rawOrdersMap.set(ordId, o);

        const chName = String(o.channel_name || o.channel || 'Unknown').trim();
        const chId = String(o.channel_id || 'None').trim();
        const chKey = `${chName} (ID: ${chId})`;
        channelMap[chKey] = (channelMap[chKey] || 0) + 1;

        const pickName = String(o.pickup_location || o.pickup_location_name || 'None').trim();
        const pickId = String(o.pickup_location_id || 'None').trim();
        const pickKey = `${pickName} (ID: ${pickId})`;
        pickupMap[pickKey] = (pickupMap[pickKey] || 0) + 1;

        const st = String(o.status || o.current_status || 'UNKNOWN').trim().toUpperCase();
        statusMap[st] = (statusMap[st] || 0) + 1;

        // Shipments
        const shipments = Array.isArray(o.shipments) && o.shipments.length > 0 ? o.shipments : [];
        const shipmentBatchRows = [];
      const pageNowIso = new Date().toISOString();
      for (const s of shipments) {
          const sId = String(s.id || s.shipment_id || '').trim();
          const awb = String(s.awb || s.awb_code || '').trim();
          if (sId) rawShipmentsMap.set(sId, s);
          if (awb) rawAwbsSet.add(awb);
        }
      }
    }
  }

  // 3.5. Upsert all fetched orders and shipments into Neon DB idempotently in parallel chunks
  const upsertItems = [];
  const validOrderIdsWithRealAwb = new Set();

  for (const o of rawOrdersMap.values()) {
    const orderId = String(o.channel_order_id || o.id || '').trim();
    const channelOrderId = String(o.channel_order_id || '').trim();
    const shiprocketOrderId = String(o.id || '').trim();
    const channelId = String(o.channel_id || '').trim();
    const channelName = String(o.channel_name || o.channel || '').trim();
    const pickupLocation = String(o.pickup_location || o.pickup_location_name || '').trim();
    const pickupLocationId = String(o.pickup_location_id || '').trim();
    const pickupAddress = String(o.pickup_address || o.pickup_address_line1 || '').trim();
    const paymentMode = (o.payment_method || '').toUpperCase().includes('COD') ? 'COD' : 'Prepaid';
    const rawDate = o.created_at || o.order_date || o.channel_created_at;
    const orderDate = normalizeRawDateToIso(rawDate).substring(0, 10); // Standardize to YYYY-MM-DD
    const sku = o.products?.[0]?.sku || o.sku || '';

    const shipments = Array.isArray(o.shipments) && o.shipments.length > 0 ? o.shipments : [null];
    for (const s of shipments) {
      const hasRealAwb = Boolean(s && (s.awb || s.awb_code));
      const awbCode = hasRealAwb ? String(s.awb || s.awb_code).trim() : `PENDING_${o.id}`;
      if (hasRealAwb) {
        validOrderIdsWithRealAwb.add(orderId);
        validOrderIdsWithRealAwb.add(shiprocketOrderId);
        if (channelOrderId) validOrderIdsWithRealAwb.add(channelOrderId);
      }

      const shipmentId = s && s.id ? String(s.id).trim() : '';
      const courierName = s && (s.courier_name || s.courier) ? String(s.courier_name || s.courier).trim() : '';
      const rawStatus = String((s && (s.current_status || s.status)) || o.status || '').trim();
      const status = normalizeShiprocketStatus(rawStatus, (s && s.status_code) || o.status_code);

      const { forwardFreight, rtoFreight, weightDiscrepancy, codCharges, gstDeducted, totalDeductions } =
        readShipmentCharges(s, status, o.payment_method || o.payment_mode);

      upsertItems.push([
        `sr_${awbCode}`,
        awbCode,
        orderId,
        sku,
        paymentMode,
        orderDate,
        status,
        rawStatus,
        channelId,
        channelName,
        pickupLocation,
        pickupLocationId,
        pickupAddress,
        shiprocketOrderId,
        channelOrderId,
        shipmentId,
        courierName,
        forwardFreight,
        rtoFreight,
        weightDiscrepancy,
        codCharges,
        gstDeducted,
        totalDeductions,
        new Date().toISOString()
      ]);
    }
  }

  const CHUNK_SIZE = 50;
  for (let i = 0; i < upsertItems.length; i += CHUNK_SIZE) {
    const chunk = upsertItems.slice(i, i + CHUNK_SIZE);
    await Promise.all(chunk.map(params => executeAsync(
      `INSERT INTO shiprocket_ledger 
       (id, awb_code, order_id, sku, payment_mode, order_date, status, raw_status, channel_id, channel_name, pickup_location, pickup_location_id, pickup_address, shiprocket_order_id, channel_order_id, shipment_id, courier_name, forward_freight, rto_freight, weight_discrepancy, cod_charges, gst_deducted, total_deductions, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         awb_code = EXCLUDED.awb_code,
         order_id = EXCLUDED.order_id,
         sku = EXCLUDED.sku,
         payment_mode = EXCLUDED.payment_mode,
         order_date = EXCLUDED.order_date,
         status = EXCLUDED.status,
         raw_status = EXCLUDED.raw_status,
         channel_id = EXCLUDED.channel_id,
         channel_name = EXCLUDED.channel_name,
         pickup_location = EXCLUDED.pickup_location,
         pickup_location_id = EXCLUDED.pickup_location_id,
         pickup_address = EXCLUDED.pickup_address,
         shiprocket_order_id = EXCLUDED.shiprocket_order_id,
         channel_order_id = EXCLUDED.channel_order_id,
         shipment_id = EXCLUDED.shipment_id,
         courier_name = EXCLUDED.courier_name,
         forward_freight = COALESCE(EXCLUDED.forward_freight, shiprocket_ledger.forward_freight),
         rto_freight = COALESCE(EXCLUDED.rto_freight, shiprocket_ledger.rto_freight),
         weight_discrepancy = COALESCE(EXCLUDED.weight_discrepancy, shiprocket_ledger.weight_discrepancy),
         cod_charges = COALESCE(EXCLUDED.cod_charges, shiprocket_ledger.cod_charges),
         gst_deducted = COALESCE(EXCLUDED.gst_deducted, shiprocket_ledger.gst_deducted),
         total_deductions = COALESCE(EXCLUDED.total_deductions, shiprocket_ledger.total_deductions),
         updated_at = NOW()`,
      params
    )));
  }

  // Purge any stale/orphan placeholder rows for orders that now have real AWBs
  try {
    const cleanTenantId = (tenantId || 'buddhaji').trim();
    await executeAsync(
      `DELETE FROM shiprocket_ledger 
       WHERE (awb_code LIKE 'PENDING_%' OR awb_code LIKE 'SR_%')
         AND (tenant_id = ? OR tenant_id IS NULL)
         AND (
           channel_order_id IN (SELECT channel_order_id FROM shiprocket_ledger WHERE awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND (tenant_id = ? OR tenant_id IS NULL) AND channel_order_id IS NOT NULL AND channel_order_id != '')
           OR order_id IN (SELECT order_id FROM shiprocket_ledger WHERE awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND (tenant_id = ? OR tenant_id IS NULL) AND order_id IS NOT NULL AND order_id != '')
           OR shiprocket_order_id IN (SELECT shiprocket_order_id FROM shiprocket_ledger WHERE awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND (tenant_id = ? OR tenant_id IS NULL) AND shiprocket_order_id IS NOT NULL AND shiprocket_order_id != '')
         )`,
      [cleanTenantId, cleanTenantId, cleanTenantId, cleanTenantId]
    );
  } catch (purgeErr) {
    console.warn('Operational snapshot placeholder purge notice:', purgeErr.message);
  }

  // 4. Classify Store Scope vs Excluded Other Stores using active saved scope
  const shiprocketStoreScope = await getShiprocketStoreScope();
  let storeScopedOrders = 0;
  let storeChannelOnly = 0;
  let storeChannelAndPickup = 0;
  let excludedOrders = 0;

  const storeOrderIds = new Set();
  const storeShipmentIds = new Set();
  const storeAwbs = new Set();

  for (const [id, o] of rawOrdersMap.entries()) {
    const isIncluded = isShipmentInStoreScope(o, shiprocketStoreScope);
    const sChannelId = String(o.channel_id || '').trim();
    const sChannelName = String(o.channel_name || o.channel || '').trim().toLowerCase();

    if (isIncluded) {
      storeScopedOrders++;
      storeOrderIds.add(id);

      const matchingRule = (shiprocketStoreScope.channelRules || []).find(r => String(r.channelId || '') === sChannelId || String(r.channelName || '').toLowerCase() === sChannelName);
      if (matchingRule && matchingRule.matchRequirement === 'CHANNEL_ONLY') {
        storeChannelOnly++;
      } else {
        storeChannelAndPickup++;
      }

      const shipments = Array.isArray(o.shipments) && o.shipments.length > 0 ? o.shipments : [];
      const shipmentBatchRows = [];
      const pageNowIso = new Date().toISOString();
      for (const s of shipments) {
        const sId = String(s.id || s.shipment_id || '').trim();
        const awb = String(s.awb || s.awb_code || '').trim();
        if (sId) storeShipmentIds.add(sId);
        if (awb) storeAwbs.add(awb);
      }
    } else {
      excludedOrders++;
    }
  }

  // 5. Compare with Neon DB
  const neonRawRows = await queryAllAsync(
    "SELECT * FROM shiprocket_ledger WHERE order_date >= ? AND order_date <= ?",
    [from, to]
  );
  const neonRawOrderIds = new Set(neonRawRows.map(r => String(r.shiprocket_order_id || r.order_id || '').trim()).filter(Boolean));
  const neonRawAwbs = new Set(neonRawRows.map(r => String(r.awb_code || '').trim()).filter(Boolean));

  // Neon Scoped
  const neonScopedRows = neonRawRows.filter(l => isShipmentInStoreScope(l, shiprocketStoreScope));
  const neonScopedOrderIds = new Set(neonScopedRows.map(r => String(r.shiprocket_order_id || r.order_id || '').trim()).filter(Boolean));
  const neonScopedAwbs = new Set(neonScopedRows.map(r => String(r.awb_code || '').trim()).filter(Boolean));

  // 6. Shopify Match Rate
  const shopifyOrders = await queryAllAsync("SELECT * FROM shopify_orders WHERE date >= ? AND date <= ?", [from, to]);
  const shopifyOrderIdSet = new Set();
  for (const o of shopifyOrders) {
    const raw = String(o.shopify_order_id || o.id || '').trim();
    if (raw) {
      shopifyOrderIdSet.add(raw);
      shopifyOrderIdSet.add(raw.replace(/^#/, ''));
      shopifyOrderIdSet.add('#' + raw.replace(/^#/, ''));
    }
  }

  let matchedShopifyOrders = 0;
  for (const oId of shopifyOrderIdSet) {
    if (storeOrderIds.has(oId) || storeOrderIds.has(oId.replace(/^#/, '')) || storeOrderIds.has('#' + oId.replace(/^#/, ''))) {
      matchedShopifyOrders++;
    }
  }

  return {
    dateRange: { from, to },
    directApi: {
      pagesFetched,
      apiReportedPaginationTotal: apiReportedTotal,
      rawAccountOrders: rawOrdersMap.size,
      rawAccountShipments: rawShipmentsMap.size,
      rawAccountAwbs: rawAwbsSet.size,
      storeScopedOrders,
      storeScopedShipments: storeShipmentIds.size,
      storeScopedAwbs: storeAwbs.size,
      scopeBreakdown: {
        channelMatchOnly: storeChannelOnly,
        channelAndPickupMatch: storeChannelAndPickup,
        excludedOtherStores: excludedOrders
      },
      channelDistribution: channelMap,
      pickupDistribution: pickupMap,
      statusDistribution: statusMap
    },
    neonDatabase: {
      neonRawOrders: neonRawOrderIds.size,
      neonRawShipments: neonRawRows.length,
      neonRawAwbs: neonRawAwbs.size,
      neonStoreScopedOrders: neonScopedOrderIds.size,
      neonStoreScopedShipments: neonScopedRows.length,
      neonStoreScopedAwbs: neonScopedAwbs.size
    },
    reconciliation: {
      shopifyCohortOrders: shopifyOrders.length,
      matchedShopifyOrders,
      unmatchedShopifyOrders: Math.max(0, shopifyOrders.length - matchedShopifyOrders),
      shiprocketOnlyOrders: Math.max(0, storeScopedOrders - matchedShopifyOrders)
    }
  };
}

/**
 * Universal Ingestion of Shiprocket Passbook & Billing Transactions
 * Validates, classifies, and upserts transactions into shiprocket_passbook table.
 */
export async function ingestShiprocketPassbookTransactions({ tenantId, transactions = [] } = {}) {
  if (!tenantId) throw new Error('tenantId is required for ingestShiprocketPassbookTransactions');
  const cleanTenantId = String(tenantId).trim();
  let upsertedCount = 0;

  for (const tx of transactions) {
    const txId = String(tx.transaction_id || tx.id || `tx_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`).trim();
    const rawDate = tx.transaction_date || tx.date || tx.created_at || new Date().toISOString();
    const txDate = normalizeRawDateToIso(rawDate);
    const amount = Math.abs(Number(tx.amount || 0));
    const rawType = String(tx.transaction_type || tx.type || '').trim();
    const description = String(tx.transaction_description || tx.description || '').trim();
    const awb = String(tx.awb_code || tx.awb || '').trim();
    const orderId = String(tx.order_id || '').trim();
    const channelOrderId = String(tx.channel_order_id || '').trim();
    const shipmentId = String(tx.shipment_id || '').trim();
    const courier = String(tx.courier_name || tx.courier || '').trim();
    const service = String(tx.service || '').trim();
    const pickupLocation = String(tx.pickup_location || '').trim();
    const pickupLocationId = String(tx.pickup_location_id || '').trim();
    const walletBalance = Number(tx.wallet_balance || 0);

    const classification = classifyShiprocketTransaction({
      type: rawType,
      description,
      category: tx.category,
      amount,
      awb,
      orderId: orderId || channelOrderId
    });

    const isCredit = classification.direction === 'CREDIT';
    const netAmount = isCredit ? -amount : amount;

    await executeAsync(
      `INSERT OR REPLACE INTO shiprocket_passbook
       (id, tenant_id, transaction_id, transaction_date, transaction_type, transaction_description, category, is_shipment_related, amount, net_amount, order_id, channel_order_id, shipment_id, awb_code, courier_name, service, pickup_location, pickup_location_id, wallet_balance, raw_data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `pb_${cleanTenantId}_${txId}`,
        cleanTenantId,
        txId,
        txDate,
        classification.direction,
        description,
        classification.category,
        classification.isShipmentRelated ? 1 : 0,
        amount,
        netAmount,
        orderId,
        channelOrderId,
        shipmentId,
        awb,
        courier,
        service,
        pickupLocation,
        pickupLocationId,
        walletBalance,
        typeof tx === 'object' ? JSON.stringify(tx) : String(tx),
        new Date().toISOString(),
        new Date().toISOString()
      ]
    );
    upsertedCount++;
  }

  return { success: true, count: upsertedCount };
}

/**
 * Canonical NDR Event Backfill & Scan Service
 * Batches through existing shiprocket_ledger AWBs, fetches full courier tracking activities from Shiprocket API,
 * detects forward NDR attempts (excluding RTO leg), and updates:
 * had_ndr, first_ndr_at, latest_ndr_at, ndr_attempt_count, eventual_outcome, eventual_outcome_at.
 */
export async function backfillShiprocketNdrEventHistory({ tenantId = 'buddhaji', maxAwbs = 2000 } = {}) {
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const token = await getShiprocketAuthToken({ tenantId });
  const baseUrl = getBaseUrl();

  const awbRows = await queryAllAsync(
    isPostgres
      ? `SELECT awb_code, order_id, status, raw_status, order_date FROM shiprocket_ledger WHERE (tenant_id = $1 OR tenant_id IS NULL) AND awb_code IS NOT NULL AND awb_code NOT LIKE 'AWB_%' AND awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND awb_code NOT LIKE '%test%' ORDER BY order_date DESC LIMIT $2`
      : `SELECT awb_code, order_id, status, raw_status, order_date FROM shiprocket_ledger WHERE (tenant_id = ? OR tenant_id IS NULL) AND awb_code IS NOT NULL AND awb_code NOT LIKE 'AWB_%' AND awb_code NOT LIKE 'PENDING_%' AND awb_code NOT LIKE 'SR_%' AND awb_code NOT LIKE '%test%' ORDER BY order_date DESC LIMIT ?`,
    [tenantId, maxAwbs]
  );

  let scannedCount = 0;
  let ndrDetectedCount = 0;
  let recoveredCount = 0;
  let failedCount = 0;
  let unresolvedCount = 0;
  const BATCH_SIZE = 50;

  for (let i = 0; i < awbRows.length; i += BATCH_SIZE) {
    const batch = awbRows.slice(i, i + BATCH_SIZE);
    const awbList = batch.map(b => b.awb_code);

    try {
      const res = await fetch(`${baseUrl}/courier/track/awbs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ awbs: awbList })
      });

      if (!res.ok) continue;

      const json = await res.json();
      for (const [awbCode, trackingObj] of Object.entries(json)) {
        scannedCount++;
        const trackingData = trackingObj?.tracking_data;
        if (!trackingData || !trackingData.shipment_track_activities) continue;

        const shipmentTrack = trackingData.shipment_track?.[0] || {};
        const activities = trackingData.shipment_track_activities || [];
        const rawCurrentStatus = shipmentTrack.current_status || '';
        const currentStatusCode = shipmentTrack.current_status_id;

        // Canonical bucket of current/terminal state
        const currentBucket = classifyShiprocketShipmentStatus(rawCurrentStatus, rawCurrentStatus, currentStatusCode);

        // Find strict forward NDR activities (excluding RTO leg, pre-dispatch pickup exceptions, Delivery Delayed 36, and Exceptions 21/22)
        const forwardNdrActs = [];
        let hasRtoInActivities = false;
        let firstRtoDate = null;

        for (const act of activities) {
          const srStatus = String(act['sr-status'] || '').trim();
          const srLabel = String(act['sr-status-label'] || '').toUpperCase();
          const actStatus = String(act.status || '').toUpperCase();
          const actDesc = String(act.activity || '').toUpperCase();

          const isRto = srLabel.includes('RTO') || actStatus.includes('RTO') || actDesc.includes('RTO') || ['8', '9', '10', '17', '18', '19', '20', '40', '41', '46', '78'].includes(srStatus);
          if (isRto) {
            hasRtoInActivities = true;
            if (!firstRtoDate) firstRtoDate = act.date;
            continue;
          }

          // Pre-dispatch / seller pickup events are NEVER customer delivery failures
          if (srStatus === '19' || srStatus === '20' || srLabel.includes('PICKUP') || actDesc.includes('PICKUP') || actStatus.includes('OFP') || actStatus.includes('PND') || actStatus.includes('PCNO')) {
            continue;
          }

          // Delivery Delayed (Code 36) is in-transit delay, NOT a failed delivery attempt
          if (srStatus === '36' || srLabel.includes('DELAY') || actDesc.includes('DELAY') || actDesc.includes('HEAVY LOAD') || actDesc.includes('HEAVY RAIN') || actDesc.includes('VEHICLE BREAKDOWN')) {
            continue;
          }

          // Exceptions (Code 21/22/76, Lost, Damaged, Untraceable) are NOT forward customer delivery attempts
          if ((srStatus === '21' && (srLabel.includes('LOST') || srLabel.includes('DAMAGE') || actDesc.includes('LOST') || actDesc.includes('DAMAGE'))) || srStatus === '22' || srStatus === '76' || srLabel.includes('UNTRACEABLE')) {
            continue;
          }

          // Forward failed delivery attempts
          const isForwardNdr = (
            (srStatus === '21' && srLabel === 'UNDELIVERED') ||
            srLabel.includes('UNDELIVERED') ||
            actStatus === 'UD' || actStatus.includes('UNDELIVERED') || actStatus.includes('NONDLV') || actStatus === 'REJECTED' ||
            actDesc.includes('DOOR STEP DELIVERY NOT ATTEMPTED') ||
            actDesc.includes('CUSTOMER NOT AVAILABLE') ||
            actDesc.includes('DELIVERYATTEMPTED') ||
            actDesc.includes('CUSTOMER REFUSED') ||
            actDesc.includes('CONSIGNEE UNAVAILABLE') ||
            actDesc.includes('CONSIGNEE NOT AVAILABLE') ||
            actDesc.includes('CUSTOMER NOT CONTACTABLE') ||
            actDesc.includes('CUSTOMER NOT RESPONDING') ||
            actDesc.includes('REQUEST FOR RESCHEDULE') ||
            actDesc.includes('WANTS FUTURE DELIVERY') ||
            actDesc.includes('WANTS DELIVERY ON ANOTHER DATE') ||
            actDesc.includes('OFFICE OR RESIDENCE CLOSED') ||
            actDesc.includes('SECURITY/GATE RESTRICTION') ||
            actDesc.includes('CONSIGNEE REFUSED') ||
            actDesc.includes('ADDRESS INCOMPLETE') ||
            actDesc.includes('WRONG ADDRESS') ||
            actDesc.includes('UNABLE TO DELIVER')
          );

          if (isForwardNdr) {
            forwardNdrActs.push(act);
          }
        }

        if (forwardNdrActs.length > 0) {
          ndrDetectedCount++;
          forwardNdrActs.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
          const firstNdrAt = forwardNdrActs[0].date;
          const latestNdrAt = forwardNdrActs[forwardNdrActs.length - 1].date;
          const attemptCount = forwardNdrActs.length;

          const isCurrentRto = currentBucket === SHIPMENT_BUCKET.FINAL_RTO ||
            String(rawCurrentStatus).toUpperCase().includes('RTO') ||
            ['9', '10', '41', '46'].includes(String(currentStatusCode)) ||
            hasRtoInActivities;

          let eventualOutcome = 'UNRESOLVED';
          let eventualOutcomeAt = null;

          if (currentBucket === SHIPMENT_BUCKET.DELIVERED) {
            eventualOutcome = 'DELIVERED';
            eventualOutcomeAt = shipmentTrack.delivered_date || activities.find(a => String(a['sr-status-label'] || '').includes('DELIVERED') && !String(a['sr-status-label'] || '').includes('RTO'))?.date || null;
            recoveredCount++;
          } else if (isCurrentRto) {
            // For NDR Analytics: Any entered RTO lifecycle is a failed/non-recovered forward delivery attempt
            eventualOutcome = 'FINAL_RTO';
            eventualOutcomeAt = shipmentTrack.rto_delivered_date && shipmentTrack.rto_delivered_date !== 'NA' ? shipmentTrack.rto_delivered_date : (firstRtoDate || latestNdrAt);
            failedCount++;
          } else {
            eventualOutcome = 'UNRESOLVED';
            unresolvedCount++;
          }

          await executeAsync(
            isPostgres
              ? `UPDATE shiprocket_ledger 
                 SET had_ndr = TRUE, 
                     first_ndr_at = $1, 
                     latest_ndr_at = $2, 
                     ndr_attempt_count = $3, 
                     eventual_outcome = $4, 
                     eventual_outcome_at = $5, 
                     updated_at = NOW() 
                 WHERE awb_code = $6 AND (tenant_id = $7 OR tenant_id IS NULL)`
              : `UPDATE shiprocket_ledger 
                 SET had_ndr = 1, 
                     first_ndr_at = ?, 
                     latest_ndr_at = ?, 
                     ndr_attempt_count = ?, 
                     eventual_outcome = ?, 
                     eventual_outcome_at = ?, 
                     updated_at = ? 
                 WHERE awb_code = ? AND (tenant_id = ? OR tenant_id IS NULL)`,
            isPostgres
              ? [firstNdrAt, latestNdrAt, attemptCount, eventualOutcome, eventualOutcomeAt, awbCode, tenantId]
              : [firstNdrAt, latestNdrAt, attemptCount, eventualOutcome, eventualOutcomeAt, new Date().toISOString(), awbCode, tenantId]
          );
        } else {
          // Reset had_ndr if no forward delivery failure occurred
          await executeAsync(
            isPostgres
              ? `UPDATE shiprocket_ledger 
                 SET had_ndr = FALSE, 
                     first_ndr_at = NULL, 
                     latest_ndr_at = NULL, 
                     ndr_attempt_count = 0, 
                     eventual_outcome = NULL, 
                     eventual_outcome_at = NULL, 
                     updated_at = NOW() 
                 WHERE awb_code = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`
              : `UPDATE shiprocket_ledger 
                 SET had_ndr = 0, 
                     first_ndr_at = NULL, 
                     latest_ndr_at = NULL, 
                     ndr_attempt_count = 0, 
                     eventual_outcome = NULL, 
                     eventual_outcome_at = NULL, 
                     updated_at = ? 
                 WHERE awb_code = ? AND (tenant_id = ? OR tenant_id IS NULL)`,
            isPostgres
              ? [awbCode, tenantId]
              : [new Date().toISOString(), awbCode, tenantId]
          );
        }
      }
    } catch (err) {
      console.warn(`[ShiprocketNDR] Error scanning batch:`, err.message);
    }
  }

  return {
    success: true,
    scannedCount,
    ndrDetectedCount,
    recoveredCount,
    failedCount,
    unresolvedCount,
    resolvedCount: recoveredCount + failedCount,
    ndrRecoveryRate: (recoveredCount + failedCount) > 0 ? Number(((recoveredCount / (recoveredCount + failedCount)) * 100).toFixed(1)) : null
  };
}

/**
 * Canonical Provider Function: Fetch and isolate source-native NEW/pre-dispatch orders from Shiprocket
 * Universal & Multi-Tenant Safe.
 * Never relies on provider filter_by query parameters; explicitly filters by source record status_code/status,
 * applies saved tenant channel & pickup scope, date windowing, and deduplication.
 */
export async function getShiprocketNewOrders({
  tenantId = 'default',
  startDate = null,
  endDate = null,
  maxPages = 20,
  perPage = 50
} = {}) {
  const token = await getShiprocketAuthToken(tenantId);
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  const newOrdersMap = new Map();
  let page = 1;
  let totalProviderOrdersScanned = 0;

  while (page <= maxPages) {
    const url = `${getBaseUrl()}/orders?page=${page}&per_page=${perPage}`;
    const res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!res.ok) {
      console.warn(`[ShiprocketNewOrders] Page ${page} failed: ${res.status}`);
      break;
    }

    const json = await res.json();
    const data = json.data || [];
    if (data.length === 0) break;

    totalProviderOrdersScanned += data.length;

    for (const order of data) {
      // 1. Explicitly verify source-native NEW status (status_code === 1 or status === 'NEW')
      const st = String(order.status || '').trim().toUpperCase();
      const code = Number(order.status_code);
      const isSourceNativeNew = st === 'NEW' || code === 1 || st === 'UNASSIGNED';

      if (!isSourceNativeNew) {
        continue;
      }

      // 2. Apply saved tenant channel and pickup location scope
      const inScope = matchesLogisticsScope({
        channel_id: String(order.channel_id || ''),
        channel_name: order.channel_name || '',
        pickup_location: order.pickup_location || '',
        pickup_location_id: ''
      }, scope);

      if (!inScope) {
        continue;
      }

      // 3. Apply canonical order date range if provided
      const rawDate = order.order_date || order.created_at || '';
      const isoDate = normalizeRawDateToIso(rawDate);
      if (startDate && isoDate && isoDate < startDate) {
        continue;
      }
      if (endDate && isoDate && isoDate > endDate) {
        continue;
      }

      // 4. Deduplicate by provider order ID
      const orderKey = String(order.id || order.order_id || '');
      if (orderKey && !newOrdersMap.has(orderKey)) {
        newOrdersMap.set(orderKey, {
          id: order.id,
          orderId: order.id,
          channelOrderId: order.channel_order_id,
          channelId: order.channel_id,
          channelName: order.channel_name,
          pickupLocation: order.pickup_location,
          status: 'NEW',
          statusCode: 1,
          orderDate: isoDate,
          rawDate: rawDate,
          createdAt: order.created_at,
          customerName: order.customer_name || '',
          total: order.total || 0,
          paymentMethod: order.payment_method || ''
        });
      }
    }

    if (data.length < perPage) break;
    page++;
  }

  const newOrders = Array.from(newOrdersMap.values());

  return {
    success: true,
    totalProviderOrdersScanned,
    inScopeNewCount: newOrders.length,
    orders: newOrders
  };
}

/**
 * Canonical Operational Snapshot from Live Shiprocket API
 * Full pagination, saved tenant scope, client-side status verification, deduplication, and date filtering.
 */
export async function getShiprocketOperationalSnapshot({
  tenantId = 'buddhaji',
  startDate = null,
  endDate = null,
  maxPages = 20,
  perPage = 50
} = {}) {
  const token = await getShiprocketAuthToken(tenantId);
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  // Hard Fail-Closed: If scope is not configured, return 0 analytics scope immediately
  if (!scope || !scope.isConfigured || !Array.isArray(scope.channels) || scope.channels.length === 0) {
    return {
      success: true,
      scopeApplied: false,
      isConfigured: false,
      selectedChannelCount: 0,
      selectedPickupCount: 0,
      pagesFetched: 0,
      rawRows: 0,
      rawProviderRows: 0,
      inScopeProviderRows: 0,
      outOfScopeProviderRows: 0,
      outChannelRows: 0,
      outPickupRows: 0,
      unknownChannelRows: 0,
      unknownPickupRows: 0,
      distinctProviderOrders: 0,
      distinctShipmentIds: 0,
      distinctAwbs: 0,
      newOrders: 0,
      readyToShip: 0,
      pickupPending: 0,
      inTransit: 0,
      ndr: 0,
      delivered: 0,
      rto: 0,
      other: 0,
      assignedShipmentsTotal: 0,
      snapshotTimestamp: new Date().toISOString()
    };
  }

  let page = 1;
  let totalProviderOrdersScanned = 0;
  let inScopeRowsCount = 0;
  let outChannelCount = 0;
  let outPickupCount = 0;
  let unknownChannelCount = 0;
  let unknownPickupCount = 0;

  const newOrdersMap = new Map();
  const assignedShipmentsMap = new Map();
  const assignedOrdersMap = new Map();
  const distinctAwbs = new Set();

  const shipmentCounts = {
    pickupPending: 0,
    inTransit: 0,
    ndr: 0,
    delivered: 0,
    rto: 0,
    other: 0,
    assignedShipmentsTotal: 0
  };

  while (page <= maxPages) {
    const url = `${getBaseUrl()}/orders?page=${page}&per_page=${perPage}`;
    const res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!res.ok) {
      console.warn(`[OperationalSnapshot] Page ${page} failed: ${res.status}`);
      break;
    }

    const json = await res.json();
    const data = json.data || [];
    if (data.length === 0) break;

    totalProviderOrdersScanned += data.length;

    for (const order of data) {
      // 1. Audit & apply saved tenant scope
      const chId = String(order.channel_id || '').trim();
      const chName = String(order.channel_name || '').trim();
      const pkLocation = String(order.pickup_location || '').trim();

      const matchingChannel = scope.channels.find(c => {
        const sId = String(c.channelId || c.id || '').trim();
        const sName = String(c.channelName || c.name || '').trim().toLowerCase();
        if (sId && chId && sId === chId) return true;
        if (!chId && sName && chName && sName === chName.toLowerCase()) return true;
        return false;
      });

      if (!chId && !chName) {
        unknownChannelCount++;
        continue;
      }

      if (!matchingChannel) {
        outChannelCount++;
        continue;
      }

      // Check pickup restrictions for this channel
      const allowedPickups = matchingChannel.pickupLocations;
      if (allowedPickups && Array.isArray(allowedPickups) && allowedPickups.length > 0) {
        if (!pkLocation) {
          unknownPickupCount++;
          continue;
        }
        const allowedPickupsNormalized = allowedPickups.map(p => String(p).trim().toLowerCase());
        const matchesPk = allowedPickupsNormalized.includes(pkLocation.toLowerCase());
        if (!matchesPk) {
          outPickupCount++;
          continue;
        }
      }

      inScopeRowsCount++;

      // 2. Date range filter
      const rawDate = order.order_date || order.created_at || '';
      const isoDate = normalizeRawDateToIso(rawDate);
      if (startDate && isoDate && isoDate < startDate) continue;
      if (endDate && isoDate && isoDate > endDate) continue;

      const orderKey = String(order.id || order.order_id || '');
      const channelOrderId = String(order.channel_order_id || '').trim();
      const st = String(order.status || '').trim().toUpperCase();
      const code = Number(order.status_code);

      // Source-native NEW / Pre-dispatch classification
      if (st === 'NEW' || code === 1 || st === 'UNASSIGNED' || st === 'PICKUP SCHEDULED' || code === 4) {
        if (!newOrdersMap.has(orderKey)) {
          newOrdersMap.set(orderKey, {
            id: order.id,
            channelOrderId,
            date: isoDate
          });
        }
        if (code === 4 || st.includes('PICKUP SCHEDULED')) {
          shipmentCounts.pickupPending++;
        }
        continue;
      }

      // Assigned shipment(s)
      const shipments = Array.isArray(order.shipments) && order.shipments.length > 0 
        ? order.shipments 
        : (order.shipment_id ? [{ id: order.shipment_id, awb: order.awb_code, status: order.status, status_code: order.status_code, courier: order.courier_name }] : []);

      const shipmentBatchRows = [];
      const pageNowIso = new Date().toISOString();
      for (const s of shipments) {
        const shipId = String(s.id || s.shipment_id || s.awb || orderKey);
        if (!assignedShipmentsMap.has(shipId)) {
          assignedShipmentsMap.set(shipId, s);
          assignedOrdersMap.set(orderKey, order);
          const shipAwb = String(s.awb || s.awb_code || '').trim();
          if (shipAwb) distinctAwbs.add(shipAwb);

          const shipSt = String(s.status || order.status || '').trim().toUpperCase();
          const shipCode = Number(s.status_code || order.status_code);

          shipmentCounts.assignedShipmentsTotal++;
          if (shipCode === 7 || shipSt === 'DELIVERED') {
            shipmentCounts.delivered++;
          } else if (shipCode === 16 || shipCode === 10 || shipCode === 55 || shipCode === 15 || shipCode === 45 || shipSt.includes('RTO')) {
            shipmentCounts.rto++;
          } else if (shipCode === 36 || shipCode === 12 || shipCode === 21 || shipSt.includes('UNDELIVERED') || shipSt.includes('NDR')) {
            shipmentCounts.ndr++;
          } else if (shipCode === 4 || shipCode === 11 || shipCode === 8 || shipCode === 24 || shipCode === 23 || shipSt.includes('PICKUP') || shipSt.includes('MANIFEST')) {
            shipmentCounts.pickupPending++;
          } else if (shipCode === 35 || shipCode === 44 || shipCode === 13 || shipCode === 14 || shipSt.includes('EXCEPTION') || shipSt.includes('MISROUTED')) {
            shipmentCounts.other++;
          } else {
            shipmentCounts.inTransit++;
          }
        }
      }
    }

    if (data.length < perPage) break;
    page++;
  }

  const selectedPickupCount = scope.channels.flatMap(c => c.pickupLocations || []).filter(Boolean).length;

  return {
    success: true,
    scopeApplied: true,
    isConfigured: true,
    selectedChannelCount: scope.channels.length,
    selectedPickupCount,
    pagesFetched: page,
    rawRows: totalProviderOrdersScanned,
    rawProviderRows: totalProviderOrdersScanned,
    inScopeProviderRows: inScopeRowsCount,
    outOfScopeProviderRows: totalProviderOrdersScanned - inScopeRowsCount,
    outChannelRows: outChannelCount,
    outPickupRows: outPickupCount,
    unknownChannelRows: unknownChannelCount,
    unknownPickupRows: unknownPickupCount,
    distinctProviderOrders: newOrdersMap.size + assignedOrdersMap.size,
    distinctShipmentIds: assignedShipmentsMap.size,
    distinctAwbs: distinctAwbs.size,
    newOrders: newOrdersMap.size,
    readyToShip: shipmentCounts.pickupPending,
    pickupPending: shipmentCounts.pickupPending,
    inTransit: shipmentCounts.inTransit,
    ndr: shipmentCounts.ndr,
    delivered: shipmentCounts.delivered,
    rto: shipmentCounts.rto,
    other: shipmentCounts.other,
    assignedShipmentsTotal: shipmentCounts.assignedShipmentsTotal,
    snapshotTimestamp: new Date().toISOString()
  };
}



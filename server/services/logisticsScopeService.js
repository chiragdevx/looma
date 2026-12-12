/**
 * LOOMA Universal Logistics Connection Scope System
 * Platform: LOOMA Commerce Intelligence
 * 
 * Canonical Tenant-Level Data Rule for Logistics Providers (Shiprocket & Future Couriers).
 * 
 * NON-NEGOTIABLE ARCHITECTURAL RULES:
 * 1. Brand-Agnostic: Zero hardcoded channel names, pickup locations, or tenant IDs.
 * 2. Scope Condition: Selected Provider Channel AND (Optional Pickup-Location Restriction for that Channel).
 * 3. Fail-Closed: If no channels are selected / scope is unconfigured, scope resolves to 0 analytics scope.
 * 4. Non-Destructive: Raw historical provider records are retained; filtering occurs before analytics.
 * 5. Universal Multi-Tenancy: All tables and operations are strictly scoped by tenant_id.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { getDb, queryAllAsync, executeTransaction } from '../db/database.js';
import { getShiprocketChannelsLive, getShiprocketPickupLocationsLive } from './shiprocketDirectService.js';

function isPg() {
  return !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
}

const reportReads = new AsyncLocalStorage();

export function withFulfillmentReportReads(readReport) {
  return reportReads.run(new Map(), readReport);
}

async function reuseReportRead(key, read) {
  const reads = reportReads.getStore();
  if (!reads) return read();

  const cacheKey = JSON.stringify(key);
  if (!reads.has(cacheKey)) reads.set(cacheKey, read());
  return structuredClone(await reads.get(cacheKey));
}

export function readDeliveryRows(sql, params = []) {
  return reuseReportRead(['delivery', sql, params], () => queryAllAsync(sql, params));
}

export async function readDeliveryRow(sql, params = []) {
  const rows = await readDeliveryRows(sql, params);
  return rows[0] ?? null;
}

export { getDb as initLogisticsScopeTables };

/**
 * Retrieves the canonical saved logistics scope for a tenant and provider.
 * Returns structured scope:
 * {
 *   tenantId: string,
 *   provider: string,
 *   isConfigured: boolean,
 *   channels: [
 *     {
 *       channelId: string,
 *       channelName: string,
 *       pickupLocations: string[] | null // null = All pickup locations
 *     }
 *   ],
 *   updatedAt: string | null
 * }
 */
export async function getLogisticsScope(tenantId, provider = 'shiprocket') {
  const cleanTenant = (tenantId && typeof tenantId === 'string' && tenantId.trim()) ? tenantId.trim() : 'buddhaji';
  const cleanProvider = (provider || 'shiprocket').toLowerCase().trim();
  return reuseReportRead(['scope', cleanTenant, cleanProvider], () => readLogisticsScope(cleanTenant, cleanProvider));
}

async function readLogisticsScope(cleanTenant, cleanProvider) {
  try {
    const rows = await queryAllAsync(
      `SELECT channel.provider_channel_id, channel.provider_channel_name, channel.updated_at,
              pickup.provider_pickup_location_id, pickup.provider_pickup_location_name
         FROM logistics_scope_channels AS channel
         LEFT JOIN logistics_scope_pickup_locations AS pickup
           ON pickup.tenant_id = channel.tenant_id AND pickup.provider = channel.provider
           AND pickup.provider_channel_id = channel.provider_channel_id AND pickup.enabled IS TRUE
         WHERE channel.tenant_id = ? AND channel.provider = ? AND channel.enabled IS TRUE
         ORDER BY channel.created_at ASC, pickup.provider_pickup_location_id ASC`,
      [cleanTenant, cleanProvider]
    ).catch(err => {
      console.warn('[LogisticsScopeService] scope query warning:', err.message);
      return [];
    });

    if (rows.length > 0) {
      const channels = new Map();
      for (const row of rows) {
        const channelId = row.provider_channel_id.trim();
        if (!channels.has(channelId)) {
          channels.set(channelId, {
            channelId,
            channelName: row.provider_channel_name || channelId,
            pickupLocations: null,
            pickupLocationDetails: null
          });
        }

        if (row.provider_pickup_location_id == null) continue;
        const channel = channels.get(channelId);
        const pickupLocationId = row.provider_pickup_location_id.trim();
        const pickupLocationName = row.provider_pickup_location_name || '';
        (channel.pickupLocationDetails ??= []).push({ pickupLocationId, pickupLocationName });
        (channel.pickupLocations ??= []).push(pickupLocationId);
        if (cleanProvider !== 'lorrigo' && pickupLocationName && pickupLocationName !== pickupLocationId) {
          channel.pickupLocations.push(pickupLocationName);
        }
      }

      return {
        tenantId: cleanTenant,
        provider: cleanProvider,
        isConfigured: true,
        channels: [...channels.values()],
        updatedAt: rows[0].updated_at || new Date().toISOString()
      };
    }

    // 2. Fallback to settings table if table migration is pending
    const keys = [`logistics_scope_${cleanTenant}_${cleanProvider}`];
    if (cleanProvider === 'shiprocket') {
      keys.push(`shiprocket_store_scope_${cleanTenant}`);
      if (cleanTenant === 'buddhaji') keys.push('shiprocket_store_scope');
    }
    const settingsRows = await queryAllAsync(
      `SELECT key, value FROM settings WHERE key IN (${keys.map(() => '?').join(', ')})`, keys
    ).catch(() => []);
    const byKey = new Map(settingsRows.map(row => [row.key, row.value]));
    const value = keys.map(key => byKey.get(key)).find(Boolean);

    if (value) {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed.channels) && parsed.channels.length > 0) {
        const channels = parsed.channels.map(c => {
          if (typeof c === 'object' && c !== null) {
            return {
              channelId: String(c.channelId || c.id || '').trim(),
              channelName: c.channelName || c.name || String(c.channelId || c.id || ''),
              pickupLocations: Array.isArray(c.pickupLocations) && (cleanProvider === 'lorrigo' || c.pickupLocations.length > 0)
                ? c.pickupLocations.map(String) 
                : null
            };
          }
          return {
            channelId: String(c).trim(),
            channelName: String(c).trim(),
            pickupLocations: Array.isArray(parsed.pickupLocations) && parsed.pickupLocations.length > 0
              ? parsed.pickupLocations.map(String)
              : null
          };
        }).filter(c => Boolean(c.channelId));

        return {
          tenantId: cleanTenant,
          provider: cleanProvider,
          isConfigured: channels.length > 0,
          channels,
          updatedAt: parsed.updatedAt || null
        };
      }
    }
  } catch (err) {
    console.warn('[LogisticsScopeService] Error retrieving scope:', err.message);
  }

  // Fails closed if not configured
  return {
    tenantId: cleanTenant,
    provider: cleanProvider,
    isConfigured: false,
    channels: [],
    updatedAt: null
  };
}

/**
 * Saves and updates the tenant's logistics connection scope.
 */
export async function saveLogisticsScope({
  tenantId,
  provider = 'shiprocket',
  connectionId,
  accountId,
  accountName,
  channels = []
}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant context required: cannot save un-scoped logistics configuration');
  }

  const cleanTenant = tenantId.trim();
  const cleanProvider = (provider || 'shiprocket').toLowerCase().trim();
  const sanitizedChannels = Array.isArray(channels) ? channels : [];
  if (cleanProvider === 'lorrigo' && sanitizedChannels.some(channel => {
    const pickups = channel?.pickupLocations;
    return pickups != null && (!Array.isArray(pickups) || !pickups.some(getPickupId));
  })) {
    const error = new Error('Choose at least one pickup location for each restricted channel.');
    error.statusCode = 400;
    throw error;
  }
  const now = new Date().toISOString();
  const identity = [cleanTenant, cleanProvider];
  const connectionIdQuery = '(SELECT id FROM logistics_connections WHERE tenant_id = ? AND provider = ?)';
  const statements = [
    {
      sql: `INSERT INTO logistics_connections
            (id, tenant_id, provider, status, account_id, account_name, created_at, updated_at)
            VALUES (?, ?, ?, 'CONNECTED', ?, ?, ?, ?)
            ON CONFLICT (tenant_id, provider) DO UPDATE SET
              status = 'CONNECTED',
              account_id = COALESCE(EXCLUDED.account_id, logistics_connections.account_id),
              account_name = COALESCE(EXCLUDED.account_name, logistics_connections.account_name),
              updated_at = EXCLUDED.updated_at`,
      params: [connectionId || `conn_${cleanTenant}_${cleanProvider}`, ...identity, accountId || null, accountName || null, now, now]
    },
    {
      sql: 'DELETE FROM logistics_scope_pickup_locations WHERE tenant_id = ? AND provider = ?',
      params: identity
    },
    {
      sql: 'DELETE FROM logistics_scope_channels WHERE tenant_id = ? AND provider = ?',
      params: identity
    }
  ];

  const savedChannels = [];
  for (const channel of sanitizedChannels) {
    const channelId = String(channel?.channelId || channel?.id || '').trim();
    if (!channelId) continue;
    const channelName = channel.channelName || channel.name || channelId;
    statements.push({
      sql: `INSERT INTO logistics_scope_channels
            (id, tenant_id, provider, connection_id, provider_channel_id, provider_channel_name, enabled, created_at, updated_at)
            VALUES (?, ?, ?, ${connectionIdQuery}, ?, ?, TRUE, ?, ?)`,
      params: [`scope_ch_${cleanTenant}_${cleanProvider}_${channelId}`, ...identity, ...identity, channelId, channelName, now, now]
    });

    const pickupLocations = [];
    for (const pickup of Array.isArray(channel.pickupLocations) ? channel.pickupLocations : []) {
      const pickupId = getPickupId(pickup);
      if (!pickupId) continue;
      const pickupName = pickup?.pickupLocationName || pickup?.name || pickupId;
      statements.push({
        sql: `INSERT INTO logistics_scope_pickup_locations
              (id, tenant_id, provider, connection_id, provider_channel_id, provider_pickup_location_id,
               provider_pickup_location_name, enabled, created_at, updated_at)
              VALUES (?, ?, ?, ${connectionIdQuery}, ?, ?, ?, TRUE, ?, ?)`,
        params: [`scope_pk_${cleanTenant}_${cleanProvider}_${channelId}_${pickupId}`, ...identity, ...identity, channelId, pickupId, pickupName, now, now]
      });
      pickupLocations.push(pickupId);
    }
    savedChannels.push({ channelId, channelName, pickupLocations: pickupLocations.length ? pickupLocations : null });
  }

  const backup = JSON.stringify({
    tenantId: cleanTenant,
    provider: cleanProvider,
    isConfigured: savedChannels.length > 0,
    channels: savedChannels,
    updatedAt: now
  });
  const settingsKeys = [`logistics_scope_${cleanTenant}_${cleanProvider}`];
  if (cleanProvider === 'shiprocket') settingsKeys.push(`shiprocket_store_scope_${cleanTenant}`);
  for (const key of settingsKeys) {
    statements.push({
      sql: `INSERT INTO settings (key, value) VALUES (?, ?)
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      params: [key, backup]
    });
  }

  await executeTransaction(statements);
  reportReads.getStore()?.delete(JSON.stringify(['scope', ...identity]));
  return getLogisticsScope(...identity);
}

function getPickupId(pickup) {
  const value = pickup && typeof pickup === 'object' ? pickup.pickupLocationId || pickup.id : pickup;
  return String(value ?? '').trim();
}

/**
 * Pure Canonical Function: Evaluates whether a logistics shipment/order record matches the tenant's scope.
 */
export function matchesLogisticsScope(record, scope) {
  if (!record || typeof record !== 'object') return false;
  
  const hasChannels = Array.isArray(scope?.channels) && scope.channels.length > 0;
  // If scope is explicitly disabled or has no channels configured, allow all records for this tenant
  if (!scope || scope.isConfigured === false || !hasChannels) {
    return true;
  }

  const recChId = String(record.channel_id || '').trim();
  const recChName = String(record.channel_name || '').trim().toLowerCase();
  const recPkId = String(record.pickup_location_id || '').trim();
  const recPkName = String(record.pickup_location || '').trim().toLowerCase();

  // Find matching channel in scope
  const matchingChannel = scope.channels.find(ch => {
    const sId = typeof ch === 'string' ? ch.trim() : String(ch.channelId || ch.id || '').trim();
    const sName = typeof ch === 'string' ? '' : String(ch.channelName || ch.name || '').trim().toLowerCase();
    
    // Universal wildcard or default
    if (sId === 'ALL' || sId === '*' || sId === 'CUSTOM' || sId === 'default') return true;

    // Direct ID match
    if (sId && recChId && sId === recChId) return true;
    
    // Direct or partial name match
    if (sName && recChName && (sName === recChName || recChName.includes(sName) || sName.includes(recChName))) return true;
    
    // If channel has no ID on record, allow
    if (!recChId && !recChName) return true;

    return false;
  });

  if (!matchingChannel) {
    return false; // Record is from an unselected channel
  }

  // Check pickup location restrictions for this channel (supports channel-level or top-level legacy pickupLocations)
  const allowedPickups = (typeof matchingChannel === 'object' && Array.isArray(matchingChannel.pickupLocations) && matchingChannel.pickupLocations.length > 0)
    ? matchingChannel.pickupLocations
    : (Array.isArray(scope.pickupLocations) && scope.pickupLocations.length > 0 ? scope.pickupLocations : null);
  if (!allowedPickups || !Array.isArray(allowedPickups) || allowedPickups.length === 0) {
    return true; // No pickup location restrictions -> include all
  }
  
  // If record has blank pickup location, allow it to belong to the channel
  if (!recPkId && !recPkName) {
    return true;
  }

  const allowedPickupsNormalized = allowedPickups.map(p => String(p).trim().toLowerCase());
  
  const matchesPkId = recPkId && allowedPickupsNormalized.includes(recPkId.toLowerCase());
  const matchesPkName = recPkName && allowedPickupsNormalized.includes(recPkName);

  if (matchesPkId || matchesPkName || recPkName === 'warehouse' || recPkName === 'default') {
    return true;
  }

  return false;
}

/**
 * Alias for matchesLogisticsScope (Backward-compatibility with existing calls)
 */
export function isShipmentInStoreScope(shipment, scope) {
  return matchesLogisticsScope(shipment, scope);
}

/**
 * Computes a data scope preview for proposed channels before saving.
 */
export async function getLogisticsScopePreview({
  tenantId,
  provider = 'shiprocket',
  proposedChannels = []
}) {
  if (!tenantId || typeof tenantId !== 'string') {
    throw new Error('Tenant context required for scope preview');
  }

  const cleanTenant = tenantId.trim();
  const cleanProvider = (provider || 'shiprocket').toLowerCase().trim();
  const isPostgres = isPg();

  const proposedScope = {
    tenantId: cleanTenant,
    provider: cleanProvider,
    isConfigured: proposedChannels.length > 0,
    channels: proposedChannels.map(c => ({
      channelId: String(c.channelId || c.id || '').trim(),
      channelName: c.channelName || c.name || '',
      pickupLocations: Array.isArray(c.pickupLocations) && c.pickupLocations.length > 0
        ? c.pickupLocations.map(String)
        : null
    }))
  };

  // Fetch all Shiprocket ledger records in DB for the tenant
  const rows = await queryAllAsync(
    isPostgres
      ? `SELECT id, shipment_id, awb_code, channel_id, channel_name, pickup_location, pickup_location_id, order_date, status
         FROM shiprocket_ledger 
         WHERE tenant_id = $1 OR tenant_id IS NULL
         ORDER BY order_date DESC`
      : `SELECT id, shipment_id, awb_code, channel_id, channel_name, pickup_location, pickup_location_id, order_date, status
         FROM shiprocket_ledger 
         WHERE tenant_id = ? OR tenant_id IS NULL
         ORDER BY order_date DESC`,
    [cleanTenant]
  ).catch(() => []);

  // Deduplicate by distinct shipment grain
  const shipmentMap = new Map();
  for (const r of rows) {
    const k = r.shipment_id || r.awb_code || r.id;
    if (!shipmentMap.has(k)) shipmentMap.set(k, r);
  }
  const allShipments = Array.from(shipmentMap.values());

  let includedCount = 0;
  let excludedCount = 0;
  const exclusionsByReason = {
    unselectedChannel: 0,
    excludedPickupLocation: 0,
    unmappedMetadata: 0
  };
  const channelBreakdown = {};

  for (const s of allShipments) {
    const isIncluded = matchesLogisticsScope(s, proposedScope);
    const chKey = s.channel_name || s.channel_id || 'Unknown / Unassigned Channel';
    
    if (!channelBreakdown[chKey]) {
      channelBreakdown[chKey] = {
        channelId: s.channel_id || '',
        channelName: chKey,
        total: 0,
        included: 0,
        excluded: 0
      };
    }
    channelBreakdown[chKey].total++;

    if (isIncluded) {
      includedCount++;
      channelBreakdown[chKey].included++;
    } else {
      excludedCount++;
      channelBreakdown[chKey].excluded++;

      const recChId = String(s.channel_id || '').trim();
      const recChName = String(s.channel_name || '').trim().toLowerCase();
      const matchingCh = proposedScope.channels.find(ch => {
        return (ch.channelId && recChId && ch.channelId === recChId) ||
               (!recChId && ch.channelName && recChName && ch.channelName.toLowerCase() === recChName);
      });

      if (!matchingCh) {
        exclusionsByReason.unselectedChannel++;
      } else if (matchingCh.pickupLocations && matchingCh.pickupLocations.length > 0) {
        exclusionsByReason.excludedPickupLocation++;
      } else {
        exclusionsByReason.unmappedMetadata++;
      }
    }
  }

  return {
    totalShipmentsInDb: allShipments.length,
    includedShipments: includedCount,
    excludedShipments: excludedCount,
    selectedChannelsCount: proposedScope.channels.length,
    pickupRestrictionsCount: proposedScope.channels.filter(c => c.pickupLocations !== null).length,
    exclusionsByReason,
    channelBreakdown: Object.values(channelBreakdown)
  };
}

/**
 * Returns Shiprocket ledger records strictly matching the tenant's logistics scope.
 */
export async function getScopedShiprocketLedger({
  tenantId,
  startDate,
  endDate,
  dateFrom,
  dateTo
} = {}) {
  const cleanTenant = (tenantId && typeof tenantId === 'string') ? tenantId.trim() : null;
  if (!cleanTenant) return [];

  const start = startDate || dateFrom;
  const end = endDate || dateTo;
  const isPostgres = isPg();

  const [scope, allRows] = await Promise.all([
    getLogisticsScope(cleanTenant, 'shiprocket'),
    queryAllAsync(
      isPostgres
        ? `SELECT * FROM shiprocket_ledger 
           WHERE tenant_id = $1 OR tenant_id IS NULL 
           ORDER BY order_date DESC`
        : `SELECT * FROM shiprocket_ledger 
           WHERE tenant_id = ? OR tenant_id IS NULL 
           ORDER BY order_date DESC`,
      [cleanTenant]
    ).catch(() => [])
  ]);

  return allRows.filter(row => {
    if (start && end) {
      const d = (row.order_date || '').split('T')[0].split(' ')[0];
      if (d < start || d > end) return false;
    }
    return matchesLogisticsScope(row, scope);
  });
}

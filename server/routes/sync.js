import express from 'express';
import { syncShiprocketDirectData } from '../services/shiprocketDirectService.js';
import { syncShiprocketViaMcp } from '../services/mcpClient.js';
import { syncLiveMetaInsights } from '../services/metaAdsService.js';
import { syncShopifyCatalog } from '../services/shopifyService.js';
import { executeAsync } from '../db/database.js';

import { syncActiveWindowIfNeeded } from '../services/incrementalSyncService.js';

const router = express.Router();

let isGlobalSyncRunning = false;

function getTenantId(req) {
  const tenantId = req.tenantId || req.user?.activeTenantId || req.user?.tenantId;
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant workspace context could not be resolved from authenticated memberships.');
  }
  return String(tenantId).trim();
}

const activeQuickSyncs = new Map();

// Refresh the linked sources for the authenticated workspace.
// A manual Sync never reuses an automatic run's result: it waits for that run, then reads the selected range again.
router.post('/quick', async (req, res) => {
  const t0 = Date.now();
  let tenantId;
  let syncPromise;
  try {
    tenantId = getTenantId(req);
    const { startDate, endDate, preset, dateFrom, dateTo, includeToday, forceSync, syncCatalog, scope = 'recent', days = 3, isQuick = true, manual = false } = req.body || {};

    const inFlight = activeQuickSyncs.get(tenantId);
    if (inFlight && !manual) {
      console.log(`[SYNC_QUICK] Attaching to existing in-flight sync for tenant=${tenantId}`);
      const joinedResult = await inFlight;
      return res.json({ success: true, data: joinedResult, coalesced: true });
    }
    if (inFlight) await inFlight.catch(() => {});

    console.log(`[SYNC_QUICK] Started for tenant=${tenantId}, scope=${manual ? 'manual range' : scope}, days=${days}`);
    syncPromise = syncActiveWindowIfNeeded(tenantId, {
      startDate: startDate || dateFrom,
      endDate: endDate || dateTo,
      preset: preset || 'last30d',
      includeToday,
      forceSync: !!forceSync,
      syncCatalog: !!syncCatalog,
      scope,
      days,
      isQuick: isQuick !== false,
      manual: !!manual
    });

    activeQuickSyncs.set(tenantId, syncPromise);
    const result = await syncPromise;
    const durationMs = Date.now() - t0;
    console.log(`[SYNC_QUICK] Completed in ${durationMs}ms for tenant=${tenantId}`);
    res.json({ success: true, data: result, durationMs });
  } catch (err) {
    console.error(`[SYNC_QUICK ERROR] after ${Date.now() - t0}ms:`, err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    if (tenantId && syncPromise && activeQuickSyncs.get(tenantId) === syncPromise) {
      activeQuickSyncs.delete(tenantId);
    }
  }
});

// Concurrent Global Sync: Shopify + Meta Marketing + Direct Shiprocket REST API
router.post('/all', async (req, res) => {
  if (isGlobalSyncRunning) {
    return res.status(409).json({
      success: false,
      error: 'A synchronization operation is already in progress. Please wait for it to complete.'
    });
  }

  isGlobalSyncRunning = true;
  const syncStartTime = new Date().toISOString();
  const syncLogId = 'global_sync_' + Date.now();
  const results = {
    timestamp: syncStartTime,
    shopify: null,
    meta: null,
    shiprocket: null
  };

  try {
    const tenantId = getTenantId(req);
    const { dateFrom, dateTo, channelName = 'CUSTOM' } = req.body || {};

    // Normalize date ranges for "All Time"
    const normalizedFrom = (dateFrom && dateFrom !== 'All' && dateFrom !== 'all' && dateFrom !== 'undefined') ? dateFrom : '2024-01-01';
    const normalizedTo = (dateTo && dateTo !== 'All' && dateTo !== 'all' && dateTo !== 'undefined') ? dateTo : new Date().toISOString().split('T')[0];

    // Helper for Shiprocket sync: try Direct REST API first, fallback to MCP
    const runShiprocketSync = async () => {
      if (process.env.SHIPROCKET_API_EMAIL && process.env.SHIPROCKET_API_PASSWORD) {
        try {
          const directRes = await syncShiprocketDirectData({ tenantId, from: normalizedFrom, to: normalizedTo });
          return {
            status: 'SUCCESS',
            engine: 'DIRECT_REST_API',
            ordersProcessed: directRes.shipmentsCount || directRes.recordsSynced || 0,
            ledgerUpserted: directRes.recordsSynced || 0,
            error: null
          };
        } catch (err) {
          console.warn('Direct Shiprocket sync error, falling back to MCP:', err.message);
          return {
            status: 'FAILED',
            engine: 'DIRECT_REST_API',
            ordersProcessed: 0,
            ledgerUpserted: 0,
            error: err.message
          };
        }
      }

      const mcpResult = await syncShiprocketViaMcp({
        tenantId,
        dateFrom: normalizedFrom,
        dateTo: normalizedTo,
        channelName
      }).catch(err => ({ status: 'FAILED', error: err.message, ordersCount: 0, upsertedCount: 0 }));

      return {
        status: mcpResult.status || 'SUCCESS',
        engine: 'MCP_VIASOCKET',
        ordersProcessed: mcpResult.ordersCount || 0,
        ledgerUpserted: mcpResult.upsertedCount || 0,
        error: mcpResult.error || null
      };
    };

    // 1. Strict Pipeline: Fetch -> Normalize -> Persist/Commit -> Verify
    const [shopifyResult, metaResult, shiprocketResult] = await Promise.all([
      syncShopifyCatalog({ tenantId, dateFrom: normalizedFrom, dateTo: normalizedTo }).catch(err => ({
        success: false,
        status: 'FAILED',
        error: err.message,
        fetchedCount: 0,
        insertedCount: 0,
        updatedCount: 0,
        failedCount: 0,
        syncedCount: 0
      })),
      syncLiveMetaInsights({ tenantId, dateFrom: normalizedFrom, dateTo: normalizedTo }).catch(err => ({
        success: false,
        status: 'FAILED',
        error: err.message,
        rawAdSetsCount: 0,
        matchedAdSetsCount: 0,
        unmatchedAdSetsCount: 0,
        rawSpend: 0,
        attributedSpend: 0,
        unmatchedSpend: 0,
        attributedCount: 0
      })),
      runShiprocketSync()
    ]);

    results.shopify = {
      status: shopifyResult.status || (shopifyResult.success ? 'SUCCESS' : 'FAILED'),
      fetchedCount: shopifyResult.fetchedCount || 0,
      insertedCount: shopifyResult.insertedCount || 0,
      updatedCount: shopifyResult.updatedCount || 0,
      failedCount: shopifyResult.failedCount || 0,
      syncedCount: shopifyResult.syncedCount || 0,
      ordersFetched: shopifyResult.ordersFetched || 0,
      ordersIngested: shopifyResult.ordersIngested || 0,
      isLiveApi: shopifyResult.isLiveApi || false,
      storeDomain: shopifyResult.storeDomain,
      error: shopifyResult.error || null
    };

    results.meta = {
      status: metaResult.status || (metaResult.success ? 'SUCCESS' : 'FAILED'),
      rawAdSetsCount: metaResult.rawAdSetsCount || 0,
      matchedAdSetsCount: metaResult.matchedAdSetsCount || 0,
      unmatchedAdSetsCount: metaResult.unmatchedAdSetsCount || 0,
      rawSpend: metaResult.rawSpend || 0,
      attributedSpend: metaResult.attributedSpend || 0,
      unmatchedSpend: metaResult.unmatchedSpend || 0,
      insightsAttributed: metaResult.attributedCount || 0,
      isLiveApi: metaResult.isLiveApi || false,
      adAccountId: metaResult.adAccountId,
      error: metaResult.error || null
    };

    results.shiprocket = shiprocketResult;

    const allSucceeded = results.shopify.status === 'SUCCESS' && results.meta.status === 'SUCCESS' && results.shiprocket.status === 'SUCCESS';
    results.allSucceeded = allSucceeded;

    // Log in mcp_sync_logs
    try {
      await executeAsync(
        `INSERT INTO mcp_sync_logs (id, sync_type, status, date_from, date_to, channel, orders_count, details, started_at, completed_at, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          syncLogId,
          results.shiprocket.engine || 'SHIPROCKET_DIRECT',
          allSucceeded ? 'SUCCESS' : 'FAILED',
          normalizedFrom,
          normalizedTo,
          channelName,
          results.shiprocket.ordersProcessed || 0,
          JSON.stringify(results),
          syncStartTime,
          new Date().toISOString(),
          new Date().toISOString()
        ]
      );
    } catch (logErr) {
      console.warn('Sync log persistence warning:', logErr.message);
    }

    res.json({ success: true, data: results });
  } catch (err) {
    console.error('Global multi-channel sync error:', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    isGlobalSyncRunning = false;
  }
});

export default router;

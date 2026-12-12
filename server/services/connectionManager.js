import { queryAllAsync, queryOneAsync, runAsync } from '../db/database.js';
import { randomUUID } from 'node:crypto';
import { syncLiveShopifyOrders, syncShopifyCatalog } from './shopifyService.js';
import { syncShiprocketDirectData } from './shiprocketDirectService.js';
import { syncShiprocketViaMcp } from './mcpClient.js';
import { syncLiveMetaInsights } from './metaAdsService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { ensureLorrigoCredentials } from './lorrigoAuthRecovery.js';
import { encryptCredentials, decryptCredentials, maskSensitiveString } from '../utils/credentialCrypto.js';

// In-memory mutex map to prevent parallel syncs for the same tenant + provider
const activeSyncMap = new Map();

/**
 * Master List of Supported and Future Connectors
 */
export const CONNECTOR_DEFINITIONS = [
  // 1. Commerce
  {
    provider: 'shopify',
    category: 'COMMERCE',
    displayName: 'Shopify',
    description: 'Commercial sales orders, products, customers, discounts, and payments',
    isImplemented: true,
    icon: 'shopify'
  },
  {
    provider: 'woocommerce',
    category: 'COMMERCE',
    displayName: 'WooCommerce',
    description: 'Self-hosted and WordPress eCommerce store sync',
    isImplemented: false,
    icon: 'woocommerce'
  },

  // 2. Logistics & Fulfillment
  {
    provider: 'shiprocket',
    category: 'LOGISTICS',
    displayName: 'Shiprocket',
    description: 'Multi-courier logistics tracking, weight discrepancies, and freight ledger',
    isImplemented: true,
    icon: 'shiprocket',
    fulfillmentReporting: true
  },
  {
    provider: 'lorrigo',
    category: 'LOGISTICS',
    displayName: 'Lorrigo',
    description: 'Connect a Lorrigo logistics account',
    isImplemented: true,
    supportsSync: true,
    fulfillmentReporting: true,
    icon: 'lorrigo'
  },
  {
    provider: 'delhivery',
    category: 'LOGISTICS',
    displayName: 'Delhivery Direct',
    description: 'Direct courier billing, NDR updates, and reverse logistics tracking',
    isImplemented: false,
    icon: 'delhivery'
  },
  {
    provider: 'clickpost',
    category: 'LOGISTICS',
    displayName: 'ClickPost',
    description: 'Logistics intelligence, NDR management, and courier performance tracking',
    isImplemented: false,
    icon: 'clickpost'
  },
  {
    provider: 'bluedart',
    category: 'LOGISTICS',
    displayName: 'Blue Dart Direct',
    description: 'Express freight tracking and commercial logistics ledger',
    isImplemented: false,
    icon: 'bluedart'
  },

  // 3. Advertising & Performance Marketing
  {
    provider: 'meta',
    category: 'ADVERTISING',
    displayName: 'Meta Ads',
    description: 'Facebook & Instagram campaign performance, ad sets, spend, and attribution',
    isImplemented: true,
    icon: 'meta'
  },
  {
    provider: 'google_ads',
    category: 'ADVERTISING',
    displayName: 'Google Ads',
    description: 'Search, Shopping, Performance Max, and YouTube ad spend sync',
    isImplemented: false,
    icon: 'google'
  },
  {
    provider: 'tiktok_ads',
    category: 'ADVERTISING',
    displayName: 'TikTok Ads',
    description: 'Short-form video advertising spend and conversion tracking',
    isImplemented: false,
    icon: 'tiktok'
  },
  {
    provider: 'amazon_ads',
    category: 'ADVERTISING',
    displayName: 'Amazon Ads',
    description: 'Sponsored Products, Sponsored Brands, and Display ad spend',
    isImplemented: false,
    icon: 'amazon'
  },

  // 4. Payment Gateways & Fast Checkout
  {
    provider: 'razorpay',
    category: 'PAYMENT_GATEWAY',
    displayName: 'Razorpay',
    description: 'Payment gateway fees, settled GMV, GST invoices, and dispute deductions',
    isImplemented: false,
    icon: 'razorpay'
  },
  {
    provider: 'cashfree',
    category: 'PAYMENT_GATEWAY',
    displayName: 'Cashfree Payments',
    description: 'Payment settlements, refund adjustments, and gateway charges',
    isImplemented: false,
    icon: 'cashfree'
  },
  {
    provider: 'phonepe',
    category: 'PAYMENT_GATEWAY',
    displayName: 'PhonePe Payment Gateway',
    description: 'UPI and card transaction settlement sync and MDR charges',
    isImplemented: false,
    icon: 'phonepe'
  },
  {
    provider: 'stripe',
    category: 'PAYMENT_GATEWAY',
    displayName: 'Stripe',
    description: 'International card processing, disputes, and multicurrency settlements',
    isImplemented: false,
    icon: 'stripe'
  },

  // 5. Marketplaces
  {
    provider: 'amazon_in',
    category: 'MARKETPLACE',
    displayName: 'Amazon India',
    description: 'FBA/FBM seller settlements, marketplace commissions, and returns',
    isImplemented: false,
    icon: 'amazon'
  },
  {
    provider: 'flipkart',
    category: 'MARKETPLACE',
    displayName: 'Flipkart',
    description: 'Marketplace orders, commission deductions, and seller settlements',
    isImplemented: false,
    icon: 'flipkart'
  },
  {
    provider: 'quick_commerce',
    category: 'MARKETPLACE',
    displayName: 'Blinkit / Zepto / Instamart',
    description: 'Dark store distribution, listing fees, and quick commerce settlements',
    isImplemented: false,
    icon: 'quick_commerce'
  },

  // 6. Bank & Settlements
  {
    provider: 'bank_feeds',
    category: 'BANK_SETTLEMENT',
    displayName: 'Bank Statement Feeds',
    description: 'Automated bank transaction feeds, settlement matching, and cashflow audit',
    isImplemented: false,
    icon: 'bank'
  },

  // 7. Accounting
  {
    provider: 'tally',
    category: 'ACCOUNTING',
    displayName: 'TallyPrime',
    description: 'Voucher sync, journal entries, ledger mapping, and statutory compliance',
    isImplemented: false,
    icon: 'tally'
  },
  {
    provider: 'zoho_books',
    category: 'ACCOUNTING',
    displayName: 'Zoho Books',
    description: 'Double-entry general ledger, automated bill creation, and tax reconciliations',
    isImplemented: false,
    icon: 'zoho'
  }
];

import { getShopifyCredentials } from './shopifyService.js';
import { getMetaCredentials } from './metaAdsService.js';

function isProviderConfigured(provider) {
  if (provider === 'shopify') {
    const creds = getShopifyCredentials();
    return Boolean(creds.storeDomain && creds.accessToken);
  }
  if (provider === 'shiprocket') {
    return Boolean((process.env.SHIPROCKET_API_EMAIL && process.env.SHIPROCKET_API_PASSWORD) || process.env.MCP_ENDPOINT);
  }
  if (provider === 'meta') {
    const creds = getMetaCredentials();
    return Boolean(creds.accessToken && creds.adAccountId);
  }
  return false;
}

/**
 * Sanitizes errors to ensure no tokens, passwords, or secrets are ever exposed
 */
function sanitizeErrorMessage(rawError) {
  if (!rawError) return null;
  const str = typeof rawError === 'string' ? rawError : (rawError.message || String(rawError));
  return str
    .replace(/(bearer\s+)[a-zA-Z0-9_\-\.]+/gi, '$1[REDACTED]')
    .replace(/(token=)[a-zA-Z0-9_\-\.]+/gi, '$1[REDACTED]')
    .replace(/(password=)[^&]+/gi, '$1[REDACTED]')
    .replace(/(secret=)[^&]+/gi, '$1[REDACTED]')
    .replace(/["'][a-zA-Z0-9_\-\.]{30,}["']/g, '"[REDACTED]"')
    .slice(0, 500);
}

/**
 * Returns tenant connection registry with live status and sync metadata
 */
export async function getTenantConnections(tenantId) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID required');
  }

  const cleanTenantId = tenantId.trim();

  // Inspect existing database records strictly scoped to tenant
  const [storedRows, shopifyCount, shiprocketCount, metaCount] = await Promise.all([
    queryAllAsync('SELECT * FROM tenant_connections WHERE tenant_id = ?', [cleanTenantId]).catch(() => []),
    queryOneAsync('SELECT COUNT(*) as count FROM shopify_orders WHERE tenant_id = ?', [cleanTenantId]).catch(() => null),
    queryOneAsync('SELECT COUNT(*) as count FROM shiprocket_ledger WHERE tenant_id = ?', [cleanTenantId]).catch(() => null),
    queryOneAsync('SELECT COUNT(*) as count FROM meta_insights WHERE tenant_id = ?', [cleanTenantId]).catch(() => null)
  ]);
  const storedMap = new Map(storedRows.map(r => [r.provider, r]));

  const recordCounts = {
    shopify: Number(shopifyCount?.count) || 0,
    shiprocket: Number(shiprocketCount?.count) || 0,
    meta: Number(metaCount?.count) || 0
  };

  return CONNECTOR_DEFINITIONS.map(def => {
    const stored = storedMap.get(def.provider);

    if (!def.isImplemented) {
      return {
        ...def,
        status: 'COMING_SOON',
        enabled: false,
        authType: 'direct_api',
        accountIdentifier: null,
        accountName: null,
        lastAttemptAt: null,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastErrorCode: null,
        lastErrorSummary: null,
        recordsProcessed: 0,
        dataStartAt: null,
        dataEndAt: null
      };
    }

    // Determine connection status strictly based on credentials, sync records, and real provider health
    const isExplicitlyDisconnected = stored && (stored.status === 'DISCONNECTED' || stored.enabled === false || stored.enabled === 0);
    const recCount = recordCounts[def.provider] || 0;
    const isCurrentlySyncing = activeSyncMap.has(`${cleanTenantId}:${def.provider}`);

    let syncFreshness = 'UNKNOWN';
    if (stored?.last_success_at) {
      const hoursSinceSync = (Date.now() - new Date(stored.last_success_at).getTime()) / (1000 * 60 * 60);
      if (hoursSinceSync > 48) {
        syncFreshness = 'STALE';
      } else if (hoursSinceSync > 24) {
        syncFreshness = 'AGING';
      } else {
        syncFreshness = 'FRESH';
      }
    }

    let status = 'NEEDS_CONFIGURATION';
    if (isExplicitlyDisconnected) {
      status = 'DISCONNECTED';
    } else if (isCurrentlySyncing) {
      status = 'SYNCING';
    } else if (stored?.status === 'ERROR') {
      status = 'ERROR';
    } else if (stored?.status === 'CONNECTED' || stored?.credentials_encrypted) {
      status = syncFreshness === 'STALE' ? 'STALE' : 'CONNECTED';
    } else if (stored?.last_success_at || (stored && recCount > 0)) {
      status = 'CONNECTED';
    } else {
      status = 'NEEDS_CONFIGURATION';
    }

    let accountIdentifier = null;
    let accountName = stored?.account_name || null;
    if (stored?.account_identifier) {
      accountIdentifier = maskSensitiveString(stored.account_identifier);
    }

    const authType = stored?.auth_type || (def.provider === 'shopify' ? 'oauth' : 'direct_api');

    return {
      ...def,
      status,
      syncFreshness,
      enabled: !isExplicitlyDisconnected,
      authType,
      accountIdentifier,
      accountName,
      lastAttemptAt: stored?.last_attempt_at || null,
      lastSuccessAt: stored?.last_success_at || null,
      lastFailureAt: stored?.last_failure_at || null,
      lastErrorCode: stored?.last_error_code || null,
      lastErrorSummary: sanitizeErrorMessage(stored?.last_error_summary),
      recordsProcessed: recCount,
      dataStartAt: stored?.data_start_at || null,
      dataEndAt: stored?.data_end_at || null
    };
  });
}

/**
 * Disconnects a provider for a tenant
 */
export async function disconnectConnector({ tenantId, provider }) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID required');
  }
  if (!provider) throw new Error('Provider required');

  const cleanTenantId = tenantId.trim();
  const def = CONNECTOR_DEFINITIONS.find(d => d.provider === provider);
  const displayName = def?.displayName || provider;
  const category = def?.category || 'INTEGRATION';

  const lockKey = `${cleanTenantId}:${provider}`;
  activeSyncMap.delete(lockKey);

  const connId = `conn_${cleanTenantId}_${provider}`;
  const nowIso = new Date().toISOString();

  await runAsync(
    `INSERT INTO tenant_connections (id, tenant_id, provider, category, display_name, status, enabled, updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, 'DISCONNECTED', FALSE, ?, ?)
     ON CONFLICT(tenant_id, provider) DO UPDATE SET
       status = 'DISCONNECTED',
       enabled = FALSE,
       updated_at = EXCLUDED.updated_at`,
    [connId, cleanTenantId, provider, category, displayName, nowIso, nowIso]
  );

  if (provider === 'shiprocket') {
    await runAsync(
      `UPDATE logistics_connections SET status = 'DISCONNECTED', updated_at = ? WHERE tenant_id = ? AND provider = 'shiprocket'`,
      [nowIso, cleanTenantId]
    ).catch(() => {});
  }

  return {
    success: true,
    provider,
    status: 'DISCONNECTED',
    message: `${displayName} disconnected successfully.`
  };
}

/**
 * Saves and encrypts connector credentials for a tenant
 */
export async function saveConnectorCredentials({
  tenantId,
  provider,
  authType = 'direct_api',
  credentials = {},
  accountIdentifier = null,
  accountName = null,
  config = {}
} = {}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID required');
  }
  if (!provider) throw new Error('Provider required');

  const cleanTenantId = tenantId.trim();
  const def = CONNECTOR_DEFINITIONS.find(d => d.provider === provider);
  const displayName = def?.displayName || provider;
  const category = def?.category || 'INTEGRATION';

  const encrypted = encryptCredentials(credentials);
  const configStr = typeof config === 'object' ? JSON.stringify(config) : String(config || '{}');
  const connId = `conn_${cleanTenantId}_${provider}`;
  const nowIso = new Date().toISOString();

  await runAsync(
    `INSERT INTO tenant_connections (
       id, tenant_id, provider, category, display_name, status, enabled,
       auth_type, account_identifier, account_name, credentials_encrypted, config_json,
       last_attempt_at, updated_at, created_at
     )
     VALUES (?, ?, ?, ?, ?, 'CONNECTED', TRUE, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(tenant_id, provider) DO UPDATE SET
       status = 'CONNECTED',
       enabled = TRUE,
       auth_type = EXCLUDED.auth_type,
       account_identifier = EXCLUDED.account_identifier,
       account_name = EXCLUDED.account_name,
       credentials_encrypted = EXCLUDED.credentials_encrypted,
       config_json = EXCLUDED.config_json,
       last_attempt_at = EXCLUDED.last_attempt_at,
       last_error_summary = NULL,
       last_error_code = NULL,
       updated_at = EXCLUDED.updated_at`,
    [
      connId, cleanTenantId, provider, category, displayName,
      authType, accountIdentifier, accountName, encrypted, configStr,
      nowIso, nowIso, nowIso
    ]
  );

  if (provider === 'shiprocket') {
    const logConnId = `log_${cleanTenantId}_${provider}`;
    await runAsync(
      `INSERT INTO logistics_connections (id, tenant_id, provider, status, account_id, account_name, updated_at, created_at)
       VALUES (?, ?, 'shiprocket', 'CONNECTED', ?, ?, ?, ?)
       ON CONFLICT(tenant_id, provider) DO UPDATE SET
         status = 'CONNECTED',
         account_id = COALESCE(EXCLUDED.account_id, logistics_connections.account_id),
         account_name = COALESCE(EXCLUDED.account_name, logistics_connections.account_name),
         updated_at = EXCLUDED.updated_at`,
      [logConnId, cleanTenantId, accountIdentifier, accountName, nowIso, nowIso]
    ).catch(() => {});
  }

  return {
    success: true,
    provider,
    status: 'CONNECTED',
    accountIdentifier: maskSensitiveString(accountIdentifier),
    accountName: accountName || displayName,
    authType
  };
}

/**
 * Retrieves and securely decrypts credentials for a provider and tenant
 */
export async function getConnectorDecryptedCredentials({ tenantId, provider } = {}) {
  if (!tenantId || !provider) return null;
  const cleanTenantId = String(tenantId).trim();

  const row = await queryOneAsync(
    'SELECT * FROM tenant_connections WHERE tenant_id = ? AND provider = ?',
    [cleanTenantId, provider]
  ).catch(() => null);

  // If explicitly disconnected, return null
  if (row && (row.status === 'DISCONNECTED' || row.enabled === false || row.enabled === 0)) {
    return null;
  }

  // If encrypted credentials stored, decrypt them
  if (row?.credentials_encrypted) {
    let decrypted = decryptCredentials(row.credentials_encrypted);
    if (provider === 'lorrigo' && decrypted && typeof decrypted === 'object') {
      decrypted = await ensureLorrigoCredentials(cleanTenantId, decrypted);
    }
    if (decrypted && typeof decrypted === 'object') {
      let config = {};
      try { config = JSON.parse(row.config_json || '{}'); } catch (e) {}
      return {
        ...decrypted,
        config,
        selected_ad_accounts: config.selected_ad_accounts || decrypted.selectedAdAccounts || decrypted.selected_ad_accounts || []
      };
    }
  }

  return null;
}

/**
 * Returns recent sync runs for a provider strictly scoped to tenant
 */
export async function getConnectorSyncRuns(tenantId, provider = null) {
  if (!tenantId) throw new Error('Tenant ID required');

  let sql = 'SELECT * FROM connector_sync_runs WHERE tenant_id = ? ';
  const params = [tenantId];

  if (provider) {
    sql += 'AND provider = ? ';
    params.push(provider);
  }

  sql += 'ORDER BY started_at DESC LIMIT 50';

  const rows = await queryAllAsync(sql, params).catch(() => []);
  return rows.map(r => ({
    id: r.id,
    tenantId: r.tenant_id,
    provider: r.provider,
    status: r.status === 'IN_PROGRESS' && Date.now() - Date.parse(r.started_at) > 120000 ? 'INTERRUPTED' : r.status,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    recordsFetched: r.records_fetched,
    recordsWritten: r.records_written,
    recordsSkipped: r.records_skipped,
    sanitizedErrorSummary: sanitizeErrorMessage(r.sanitized_error_summary),
    createdAt: r.created_at
  }));
}

/**
 * Executes a sync for a specific connector wrapped in observability and error tracking
 */
export async function triggerConnectorSync({ tenantId, provider, options = {} } = {}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID required');
  }
  if (!provider) throw new Error('Provider required');

  const cleanTenantId = tenantId.trim();
  const windowKey = provider !== 'lorrigo' && options?.dateFrom ? `${options.dateFrom}_${options.dateTo || ''}` : 'default';
  const lockKey = `${cleanTenantId}:${provider}:${windowKey}`;
  const existingLockTime = activeSyncMap.get(lockKey);
  if (existingLockTime && (Date.now() - existingLockTime < 2 * 60 * 1000)) {
    throw new Error(`Sync already in progress for ${provider}. Please wait for it to finish.`);
  }

  const def = CONNECTOR_DEFINITIONS.find(d => d.provider === provider);
  if (!def || !def.isImplemented) {
    throw new Error(`Connector '${provider}' is coming soon and cannot be synced directly.`);
  }

  if (def.supportsSync === false) {
    throw new Error(`Data sync is not available for ${def.displayName} yet.`);
  }

  // Check if provider was explicitly disconnected
  const existingConn = await queryOneAsync(
    'SELECT status, enabled, credentials_encrypted FROM tenant_connections WHERE tenant_id = ? AND provider = ?',
    [cleanTenantId, provider]
  ).catch(() => null);

  if (existingConn && (existingConn.status === 'DISCONNECTED' || existingConn.enabled === false || existingConn.enabled === 0)) {
    throw new Error(`Cannot sync: ${def.displayName} is disconnected. Please connect the integration first.`);
  }

  const creds = await getConnectorDecryptedCredentials({ tenantId: cleanTenantId, provider });
  if (!creds) {
    throw new Error(`Cannot sync: ${def.displayName} credentials are not configured. Please connect the integration first.`);
  }

  activeSyncMap.set(lockKey, Date.now());
  const syncRunId = `run_${provider}_${randomUUID()}`;
  const startTime = new Date().toISOString();

  // 1. Record Sync Run as IN_PROGRESS
  await runAsync(
    `INSERT INTO connector_sync_runs (id, tenant_id, provider, status, started_at, records_fetched, records_written, records_skipped, created_at)
     VALUES (?, ?, ?, 'IN_PROGRESS', ?, 0, 0, 0, ?)`,
    [syncRunId, cleanTenantId, provider, startTime, startTime]
  ).catch(err => console.warn('Sync run start log failed:', err.message));

  // Update connection status to SYNCING
  const connId = `conn_${cleanTenantId}_${provider}`;
  await runAsync(
    `INSERT INTO tenant_connections (id, tenant_id, provider, category, display_name, status, last_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'SYNCING', ?, ?, ?)
     ON CONFLICT(tenant_id, provider) DO UPDATE SET status = 'SYNCING', last_attempt_at = ?`,
    [connId, cleanTenantId, provider, def.category, def.displayName, startTime, startTime, startTime, startTime]
  ).catch(() => {});

  let syncResult = null;
  let syncError = null;

  try {
    let dateFrom = options.dateFrom;
    let dateTo = options.dateTo;
    if (options.preset || options.startDate || options.endDate) {
      const { cleanStart, cleanEnd } = resolveCanonicalDateRange({
        preset: options.preset,
        startDate: options.startDate || options.dateFrom,
        endDate: options.endDate || options.dateTo,
        includeToday: options.includeToday
      });
      dateFrom = cleanStart || dateFrom;
      dateTo = cleanEnd || dateTo;
    }
    if (provider === 'shopify') {
      const ordersOnly = options.ordersOnly === true && dateFrom && dateTo;
      dateFrom = dateFrom || '2024-01-01';
      dateTo = dateTo || new Date().toISOString().split('T')[0];
      syncResult = ordersOnly
        ? await syncLiveShopifyOrders({ tenantId: cleanTenantId, creds, dateFrom, dateTo })
        : await syncShopifyCatalog({
            tenantId: cleanTenantId,
            dateFrom,
            dateTo
          });
    } else if (provider === 'shiprocket') {
      dateFrom = dateFrom || '2024-01-01';
      dateTo = dateTo || new Date().toISOString().split('T')[0];
      if (creds?.email && creds?.password) {
        syncResult = await syncShiprocketDirectData({ 
          tenantId: cleanTenantId, 
          from: dateFrom, 
          to: dateTo,
          creds: { email: creds.email, password: creds.password }
        });
      } else if (process.env.SHIPROCKET_API_EMAIL && process.env.SHIPROCKET_API_PASSWORD) {
        syncResult = await syncShiprocketDirectData({ tenantId: cleanTenantId, from: dateFrom, to: dateTo });
      } else {
        syncResult = await syncShiprocketViaMcp({ tenantId: cleanTenantId, dateFrom, dateTo, channelName: options.channelName || 'CUSTOM' });
      }
    } else if (provider === 'lorrigo') {
      const { refreshLorrigo } = await import('./incrementalSyncService.js');
      const result = await refreshLorrigo(cleanTenantId);
      syncResult = { success: result.success, fetchedCount: result.ordersRead };
    } else if (provider === 'meta') {
      const defaultMetaStart = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      dateFrom = (dateFrom && dateFrom !== '2024-01-01') ? dateFrom : defaultMetaStart;
      dateTo = dateTo || new Date().toISOString().split('T')[0];
      syncResult = await syncLiveMetaInsights({ 
        tenantId: cleanTenantId, 
        adAccountId: creds?.adAccountId,
        accessToken: creds?.accessToken,
        adAccounts: creds?.selected_ad_accounts,
        dateFrom, 
        dateTo 
      });
    } else {
      throw new Error(`Unsupported provider sync: ${provider}`);
    }
  } catch (err) {
    syncError = err;
  } finally {
    activeSyncMap.delete(lockKey);
  }

  const finishTime = new Date().toISOString();
  const isSuccess = !syncError && (syncResult?.success !== false) && (syncResult?.status !== 'FAILED');
  const sanitizedErr = syncError ? sanitizeErrorMessage(syncError.message) : (syncResult?.error ? sanitizeErrorMessage(syncResult.error) : null);

  const recordsFetched = syncResult?.totalOrdersFetched ?? (
    syncResult?.ordersFetched || syncResult?.fetchedCount || syncResult?.recordsSynced || syncResult?.ordersCount || syncResult?.rawAdSetsCount || syncResult?.liveInsightsCount || 0
  );
  const recordsWritten = syncResult?.ordersIngested || syncResult?.linesUpserted || syncResult?.insertedCount || syncResult?.recordsSynced || syncResult?.upsertedCount || syncResult?.attributedCount || syncResult?.liveInsightsCount || 0;

  // 2. Finalize Sync Run record
  await runAsync(
    `UPDATE connector_sync_runs 
     SET status = ?, finished_at = ?, records_fetched = ?, records_written = ?, sanitized_error_summary = ? 
     WHERE id = ?`,
    [isSuccess ? 'SUCCESS' : 'FAILED', finishTime, recordsFetched, recordsWritten, sanitizedErr, syncRunId]
  ).catch(err => console.warn('Sync run finalize log failed:', err.message));

  // 3. Update Tenant Connection Registry
  const finalStatus = isSuccess ? 'CONNECTED' : 'ERROR';
  if (isSuccess) {
    await runAsync(
      `INSERT INTO tenant_connections (id, tenant_id, provider, category, display_name, status, last_success_at, last_attempt_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'CONNECTED', ?, ?, ?, ?)
       ON CONFLICT(tenant_id, provider) DO UPDATE SET 
         status = 'CONNECTED', 
         last_success_at = EXCLUDED.last_success_at, 
         last_attempt_at = EXCLUDED.last_attempt_at,
         last_error_summary = NULL, 
         last_error_code = NULL, 
         updated_at = EXCLUDED.updated_at`,
      [connId, cleanTenantId, provider, def.category, def.displayName, finishTime, finishTime, startTime, finishTime]
    ).catch(() => {});
  } else {
    await runAsync(
      `INSERT INTO tenant_connections (id, tenant_id, provider, category, display_name, status, last_failure_at, last_attempt_at, last_error_code, last_error_summary, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'ERROR', ?, ?, 'SYNC_FAILED', ?, ?, ?)
       ON CONFLICT(tenant_id, provider) DO UPDATE SET 
         status = 'ERROR', 
         last_failure_at = EXCLUDED.last_failure_at, 
         last_attempt_at = EXCLUDED.last_attempt_at,
         last_error_code = 'SYNC_FAILED', 
         last_error_summary = EXCLUDED.last_error_summary, 
         updated_at = EXCLUDED.updated_at`,
      [connId, cleanTenantId, provider, def.category, def.displayName, finishTime, finishTime, sanitizedErr, startTime, finishTime]
    ).catch(() => {});
  }

  return {
    success: isSuccess,
    provider,
    status: isSuccess ? 'SUCCESS' : 'FAILED',
    recordsFetched,
    recordsWritten,
    startedAt: startTime,
    finishedAt: finishTime,
    error: sanitizedErr
  };
}

const BASE_URL = '/api';

// In-flight request deduplication map
const inFlightRequests = new Map();

// In-memory SWR (Stale-While-Revalidate) cache
const memoryCache = new Map();
const DEFAULT_CACHE_TTL = 30000; // 30 seconds
const sessionEndpoints = new Set([
  '/auth/google',
  '/auth/register',
  '/auth/login',
  '/auth/dev-login',
  '/auth/invite-join',
  '/auth/logout',
  '/auth/workspaces',
  '/auth/switch-workspace'
]);
let sessionGeneration = 0;

function clearReadCache() {
  memoryCache.clear();
  inFlightRequests.clear();
}

/**
 * Universal fetch wrapper ensuring cookies are automatically sent with every request,
 * deduplicating concurrent in-flight requests, and providing instant SWR client memory caching.
 */
export async function fetchJson(endpoint, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const url = `${BASE_URL}${endpoint}`;
  const isGet = method === 'GET';
  const cacheKey = `${method}::${endpoint}`;
  const changesSession = !isGet && sessionEndpoints.has(endpoint);
  const requestGeneration = sessionGeneration;

  const checkSession = () => {
    if (!changesSession && requestGeneration !== sessionGeneration) {
      throw new DOMException('The active workspace changed while the request was running.', 'AbortError');
    }
  };

  // 1. Return cached response for GET requests if valid and not explicitly bypassed
  if (isGet && !options.noCache) {
    const cached = memoryCache.get(cacheKey);
    const ttl = options.cacheTtl || DEFAULT_CACHE_TTL;
    if (cached && (Date.now() - cached.timestamp < ttl)) {
      return cached.data;
    }
  }

  // 2. In-flight request deduplication for concurrent GET requests
  if (isGet && inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  // 3. Execute network request
  const fetchPromise = (async () => {
    let response;
    try {
      response = await fetch(url, {
        credentials: 'include', // Automatically sends HttpOnly looma_session cookie
        headers: {
          'Content-Type': 'application/json',
          ...options.headers
        },
        ...options
      });
    } catch (networkErr) {
      checkSession();
      const error = new Error(`Network connection error: ${networkErr.message}`);
      error.status = 0;
      throw error;
    }

    let json;
    try {
      json = await response.json();
    } catch (parseErr) {
      checkSession();
      if (!response.ok) {
        const error = new Error(`Server returned HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      return {};
    }

    checkSession();
    if (!response.ok || json.success === false) {
      const errorMsg = json.error || (response.ok ? 'Operation encountered an issue' : `Server error (HTTP ${response.status})`);
      const error = new Error(errorMsg);
      error.status = response.status;
      error.data = json.data;
      throw error;
    }

    // Preserve full response if it contains metadata alongside data (e.g., summary, overlaps, capabilities)
    const hasMetadata = Boolean(
      json.summary || 
      json.overlaps || 
      json.capabilities || 
      json.pagination || 
      json.enums || 
      json.meta
    );
    const resultData = (json.data !== undefined && !hasMetadata) ? json.data : json;

    // Save to memory cache for GET requests
    if (isGet && !options.noCache && inFlightRequests.get(cacheKey) === fetchPromise) {
      memoryCache.set(cacheKey, {
        data: resultData,
        timestamp: Date.now(),
        ttl: options.cacheTtl || DEFAULT_CACHE_TTL
      });
    }

    // Invalidate relevant caches on mutations (POST, PUT, DELETE)
    if (changesSession) {
      sessionGeneration += 1;
      clearReadCache();
    } else if (!isGet) {
      invalidateMutationCaches(endpoint);
    }

    return resultData;
  })();

  if (isGet) {
    inFlightRequests.set(cacheKey, fetchPromise);
  }

  try {
    return await fetchPromise;
  } finally {
    if (isGet && inFlightRequests.get(cacheKey) === fetchPromise) {
      inFlightRequests.delete(cacheKey);
    }
  }
}

function invalidateMutationCaches(endpoint) {
  const norm = endpoint.toLowerCase();
  if (['/sync', '/purge', '/shopify', '/attribution', '/connections'].some(path => norm.includes(path))) {
    clearReadCache();
    return;
  }
  const costPaths = ['/manual-costs', '/cost-rules'];
  const invalidatedPaths = costPaths.some(path => norm.includes(path))
    ? [...costPaths, '/ledger', '/intelligence', '/pnl', '/data-health']
    : ['/products', '/settings'].filter(path => norm.includes(path));

  for (const path of invalidatedPaths) {
    invalidateReadsMatching(path);
  }
}

function invalidateReadsMatching(pattern) {
  for (const cache of [memoryCache, inFlightRequests]) {
    for (const key of cache.keys()) {
      if (key.includes(pattern)) cache.delete(key);
    }
  }
}

function buildQueryString(params = {}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === 'undefined' || value === 'null') continue;
    if (key !== 'provider' && (value === 'ALL' || value === 'all')) continue;
    qs.set(key, key === 'provider' && value === 'ALL' ? 'all' : String(value));
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const api = {
  // Cache Management
  clearCache: clearReadCache,
  waitForCurrentReads: () => Promise.allSettled(inFlightRequests.values()),
  invalidateCache: (pattern = '') => {
    if (pattern) invalidateReadsMatching(pattern);
    else clearReadCache();
  },

  // Authentication & Workspaces
  getAuthConfig: () => fetchJson('/auth/config'),
  loginWithGoogle: (credential) => fetchJson('/auth/google', { 
    method: 'POST', 
    body: JSON.stringify({ credential }) 
  }),
  registerWithEmail: ({ name, email, password, workspaceName }) => fetchJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password, workspaceName })
  }),
  loginWithEmail: ({ email, password }) => fetchJson('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  }),
  loginWithDev: (data = {}) => fetchJson('/auth/dev-login', { 
    method: 'POST', 
    body: JSON.stringify(data) 
  }),
  joinInvitation: ({ token, mode, name, password }) => fetchJson('/auth/invite-join', {
    method: 'POST',
    body: JSON.stringify({ token, mode, name, password })
  }),
  changePassword: ({ currentPassword, newPassword }) => fetchJson('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
    noCache: true
  }),
  getMe: () => fetchJson('/auth/me', { noCache: true }),
  getWorkspaces: () => fetchJson('/auth/workspaces', { noCache: true }),
  createWorkspace: ({ name }) => fetchJson('/auth/workspaces', {
    method: 'POST',
    body: JSON.stringify({ name })
  }),
  switchWorkspace: ({ tenantId }) => fetchJson('/auth/switch-workspace', {
    method: 'POST',
    body: JSON.stringify({ tenantId })
  }),
  logout: () => fetchJson('/auth/logout', { method: 'POST' }),

  // Dual Ledger (Settled vs Projected vs Split)
  getLedgerRows: (params = {}) => fetchJson(`/ledger${buildQueryString(params)}`),
  getLedgerSummary: (params = {}) => fetchJson(`/ledger/summary${buildQueryString(params)}`),

  // Products & Black Box Catalog
  getProducts: async () => {
    const res = await fetchJson('/products');
    const list = Array.isArray(res) ? res : (res?.data || []);
    if (res?.meta) {
      list.meta = res.meta;
    }
    return list;
  },
  createProduct: (data) => fetchJson('/products', { method: 'POST', body: JSON.stringify(data) }),
  updateProduct: (id, data) => fetchJson(`/products/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteProduct: (id) => fetchJson(`/products/${id}`, { method: 'DELETE' }),
  getProductCostHistory: (id) => fetchJson(`/products/${id}/cost-history`),
  previewCostVersionImpact: (data) => fetchJson('/products/cost-version/preview', { method: 'POST', body: JSON.stringify(data) }),
  saveProductCostVersion: (id, data) => fetchJson(`/products/${id}/cost-version`, { method: 'POST', body: JSON.stringify(data) }),
  bulkSaveCostVersions: (data) => fetchJson('/products/bulk-cost-version', { method: 'POST', body: JSON.stringify(data) }),
  getProductDeliveryRates: (params = {}) => fetchJson(`/products/delivery-rates${buildQueryString(params)}`, { noCache: true }),
  setManualDeliveryRate: (data) => fetchJson('/products/delivery-rates/manual', { method: 'POST', body: JSON.stringify(data) }),
  setDeliveryRateOverride: (data) => fetchJson('/products/delivery-rates/override', { method: 'POST', body: JSON.stringify(data) }),
  revertDeliveryRateToAuto: (data) => fetchJson('/products/delivery-rates/revert-auto', { method: 'POST', body: JSON.stringify(data) }),
  revertDeliveryRateToFallback: (data) => fetchJson('/products/delivery-rates/revert-fallback', { method: 'POST', body: JSON.stringify(data) }),
  bulkSetDeliveryRates: (data) => fetchJson('/products/delivery-rates/bulk-manual', { method: 'POST', body: JSON.stringify(data) }),
  bulkRevertDeliveryRatesToAuto: (data) => fetchJson('/products/delivery-rates/bulk-revert-auto', { method: 'POST', body: JSON.stringify(data) }),
  updateNdrAssumption: (data) => fetchJson('/products/delivery-rates/ndr-assumption', { method: 'POST', body: JSON.stringify(data) }),
  getNdrRecoveryStats: (params = {}) => fetchJson(`/products/delivery-rates/ndr-recovery${buildQueryString(params)}`, { noCache: true }),
  setManualNdrOverride: (rate) => fetchJson('/products/delivery-rates/ndr-recovery/override', { method: 'POST', body: JSON.stringify({ rate }) }),
  useAutoNdrRecovery: () => fetchJson('/products/delivery-rates/ndr-recovery/use-auto', { method: 'POST', noCache: true }),
  clearManualNdrOverride: () => fetchJson('/products/delivery-rates/ndr-recovery/use-auto', { method: 'POST', noCache: true }),
  backfillMonthlyCohorts: () => fetchJson('/products/delivery-rates/backfill-monthly', { method: 'POST', noCache: true }),
  getMonthlyDeliveryHistory: (params = {}) => fetchJson(`/products/delivery-rates/monthly-history${buildQueryString(params)}`, { noCache: true }),
  getMonthlyCohortHistory: (params = {}) => fetchJson(`/products/delivery-rates/monthly-history${buildQueryString(params)}`, { noCache: true }),
  freezeMonthlyCohorts: () => fetchJson('/products/delivery-rates/freeze-cohorts', { method: 'POST', noCache: true }),

  // Shopify Ingestion & Connection
  getShopifyStatus: () => fetchJson('/shopify/status'),
  testShopifyConnection: () => fetchJson('/shopify/test-connection', { method: 'POST', body: JSON.stringify({}) }),
  syncShopifyCatalog: (payload = {}) => fetchJson('/shopify/sync-catalog', { method: 'POST', body: JSON.stringify(payload) }),
  getShopifySummary: (params = {}) => fetchJson(`/shopify/summary${buildQueryString(params)}`),
  purgeAllData: () => fetchJson('/shopify/purge', { method: 'POST' }),

  // Meta Marketing API & Attribution Engine
  testMetaConnection: () => fetchJson('/attribution/test-connection', { method: 'POST', body: JSON.stringify({}) }),
  syncMetaInsights: (payload = {}) => fetchJson('/attribution/sync-insights', { method: 'POST', body: JSON.stringify(payload) }),
  getAttributionRules: () => fetchJson('/attribution/rules'),
  getAttributionEntities: () => fetchJson('/attribution/entities'),
  getAttributionSummary: (params) => {
    const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([_, v]) => v != null)).toString() : '';
    return fetchJson(`/attribution/summary${qs}`);
  },
  addAttributionRule: (payload) => fetchJson('/attribution/rules', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),
  deleteAttributionRule: (productId, ruleIndex) => fetchJson(`/attribution/rules/${productId}/${ruleIndex}`, {
    method: 'DELETE'
  }),
  resetAttributionRules: () => fetchJson('/attribution/reset', { method: 'POST' }),
  updateAttributionRules: (productId, rules) => fetchJson(`/attribution/rules/${productId}`, {
    method: 'PUT',
    body: JSON.stringify({ rules })
  }),
  getMetaCampaigns: () => fetchJson('/attribution/campaigns'),
  getMetaAdsets: () => fetchJson('/attribution/adsets'),
  reRunAttribution: () => fetchJson('/attribution/re-run', { method: 'POST' }),

  // Intelligence OS Aggregation APIs
  getIntelligenceOverview: (params = {}) => fetchJson(`/intelligence/overview${buildQueryString(params)}`),
  getDailyPnl: (params = {}) => fetchJson(`/intelligence/pnl/daily${buildQueryString(params)}`, { noCache: true }),
  getIntelligenceLogistics: (params = {}, options) => fetchJson(`/intelligence/logistics${buildQueryString(params)}`, options),
  getLorrigoRateEstimate: (params = {}) => fetchJson(`/intelligence/logistics/lorrigo/rate-estimate${buildQueryString(params)}`, { noCache: true }),
  getLorrigoWalletActivity: (params = {}) => fetchJson(`/intelligence/logistics/lorrigo/wallet-activity${buildQueryString(params)}`, { noCache: true }),
  getIntelligenceCommerce: (params = {}) => fetchJson(`/intelligence/commerce${buildQueryString(params)}`),
  getIntelligenceMarketing: (params = {}) => fetchJson(`/intelligence/marketing${buildQueryString(params)}`),
  getAdCreativePreview: (params = {}) => fetchJson(`/intelligence/ad-preview${buildQueryString(params)}`),
  getAdGroups: (sku = '') => fetchJson(`/intelligence/ad-groups${sku ? `?sku=${encodeURIComponent(sku)}` : ''}`),
  saveAdGroup: (groupData) => fetchJson('/intelligence/ad-groups', { method: 'POST', body: JSON.stringify(groupData) }),
  deleteAdGroup: (id) => fetchJson(`/intelligence/ad-groups/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getIntelligencePnl: (params = {}) => fetchJson(`/intelligence/pnl${buildQueryString(params)}`),
  getProduct360: (sku, params = {}) => {
    const qs = buildQueryString(params);
    return fetchJson(`/intelligence/product-360/${encodeURIComponent(sku)}${qs}`);
  },

  // Global Multi-Channel Sync
  triggerGlobalSync: (payload) => fetchJson('/sync/all', { method: 'POST', body: JSON.stringify(payload) }),

  // MCP Shiprocket Sync
  triggerMcpSync: (payload) => fetchJson('/mcp/sync', { method: 'POST', body: JSON.stringify(payload) }),
  testMcpConnection: () => fetchJson('/mcp/test-connection', { method: 'POST', body: JSON.stringify({}) }),
  getMcpTools: () => fetchJson('/mcp/tools'),
  getMcpLogs: () => fetchJson('/mcp/logs'),

  // Settings & Integrations
  getSettings: () => fetchJson('/settings'),
  getIntegrationsStatus: () => fetchJson('/settings/status'),
  updateSettings: (data) => fetchJson('/settings', { method: 'PUT', body: JSON.stringify(data) }),

  // Shiprocket Store Data Scope & Multi-Store Configuration
  getShiprocketScopeOptions: () => fetchJson('/settings/shiprocket-scope'),
  previewShiprocketScope: (payload) => fetchJson('/settings/shiprocket-scope-preview', { method: 'POST', body: JSON.stringify(payload) }),
  saveShiprocketScope: (payload) => fetchJson('/settings/shiprocket-scope', { method: 'POST', body: JSON.stringify(payload) }),
  triggerShiprocketBackfill: (payload = {}) => fetchJson('/settings/shiprocket-backfill', { method: 'POST', body: JSON.stringify(payload) }),

  // Manual Costs & Operating Overheads Ledger
  getManualCosts: (params = {}) => fetchJson(`/manual-costs${buildQueryString(params)}`, { noCache: true }),
  createManualCost: (data) => fetchJson('/manual-costs', { method: 'POST', body: JSON.stringify(data) }),
  updateManualCost: (id, data) => fetchJson(`/manual-costs/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteManualCost: (id) => fetchJson(`/manual-costs/${id}`, { method: 'DELETE' }),

  // Connections Hub & Sync Observability
  getConnections: options => fetchJson('/connections', options),
  getConnectionsHealth: () => fetchJson('/connections'),
  verifyProviderCredentials: (provider, payload = {}) => fetchJson(`/connections/${provider}/verify`, { method: 'POST', body: JSON.stringify(payload) }),
  connectProvider: (provider, payload = {}) => fetchJson(`/connections/${provider}/connect`, { method: 'POST', body: JSON.stringify(payload) }),
  disconnectProvider: (provider) => fetchJson(`/connections/${provider}/disconnect`, { method: 'POST' }),
  getShopifyOAuthUrl: (shop) => `/api/connections/shopify/oauth-init?shop=${encodeURIComponent(shop)}`,
  syncQuick: (payload = {}) => fetchJson('/sync/quick', { method: 'POST', body: JSON.stringify(payload) }),
  syncConnector: (provider, payload = {}) => fetchJson(`/connections/${provider}/sync`, { method: 'POST', body: JSON.stringify(payload) }),
  syncShiprocketReport: async ({ startDate, endDate, preset, includeToday }) => {
    const lastDay = Date.parse(endDate);
    const firstDay = Date.parse(startDate);
    if (!Number.isFinite(firstDay) || !Number.isFinite(lastDay)) {
      return api.syncConnector('shiprocket', { preset, includeToday });
    }
    const day = 86400000;
    const format = timestamp => new Date(timestamp).toISOString().slice(0, 10);
    for (let end = lastDay; end >= firstDay;) {
      const start = Math.max(firstDay, end - 6 * day);
      const dates = { dateFrom: format(start), dateTo: format(end) };
      await api.syncConnector('shiprocket', dates);
      await fetchJson('/connections/shiprocket/destinations/sync', { method: 'POST', body: JSON.stringify(dates) });
      end = start - day;
    }
  },
  syncShopify: (payload = {}) => fetchJson('/connections/shopify/sync', { method: 'POST', body: JSON.stringify(payload) }),
  syncShiprocket: (payload = {}) => fetchJson('/connections/shiprocket/sync', { method: 'POST', body: JSON.stringify(payload) }),
  testShiprocketConnection: () => fetchJson('/connections/logistics/shiprocket/connect', { method: 'POST', body: JSON.stringify({}) }),
  syncMeta: (payload = {}) => fetchJson('/connections/meta/sync', { method: 'POST', body: JSON.stringify(payload) }),
  discoverMetaAccounts: (payload = {}) => fetchJson('/connections/meta/discover-accounts', { method: 'POST', body: JSON.stringify(payload) }),
  getMetaAccounts: (options = {}) => fetchJson(`/connections/meta/accounts${options?.discover ? '?discover=true' : ''}`, { noCache: true }),
  updateMetaSelectedAccounts: (selectedAdAccounts) => fetchJson('/connections/meta/accounts', { method: 'PUT', body: JSON.stringify({ selectedAdAccounts }) }),
  getMetaOAuthUrlConfig: (appId = null) => fetchJson(`/connections/meta/oauth-url${appId ? `?app_id=${encodeURIComponent(appId)}` : ''}`),
  getMetaOAuthUrl: (appId = null) => `/api/connections/meta/oauth-init${appId ? `?app_id=${encodeURIComponent(appId)}` : ''}`,
  getConnectorSyncRuns: (provider = null) => fetchJson(provider ? `/connections/${provider}/sync-runs` : '/connections/sync-runs'),

  // Universal Logistics Connection Scope System
  getLogisticsChannels: (provider = 'shiprocket', options = {}) => fetchJson(`/connections/logistics/${provider}/channels${options?.refresh ? '?refresh=true' : ''}`, { noCache: true }),
  getLogisticsPickupLocations: (provider = 'shiprocket', options = {}) => fetchJson(`/connections/logistics/${provider}/pickup-locations${options?.refresh ? '?refresh=true' : ''}`, { noCache: true }),
  getLogisticsScope: (provider = 'shiprocket') => fetchJson(`/connections/logistics/${provider}/scope`, { noCache: true }),
  saveLogisticsScope: (provider = 'shiprocket', payload = {}) => fetchJson(`/connections/logistics/${provider}/scope`, { method: 'PUT', body: JSON.stringify(payload) }),
  previewLogisticsScope: (provider = 'shiprocket', payload = {}) => fetchJson(`/connections/logistics/${provider}/scope/preview`, { method: 'POST', body: JSON.stringify(payload), noCache: true }),
  connectLogisticsProvider: (provider = 'shiprocket', payload = {}) => fetchJson(`/connections/logistics/${provider}/connect`, { method: 'POST', body: JSON.stringify(payload) }),

  // Financial Data Health & Reconciliation
  getDataHealth: (params = {}) => fetchJson(`/data-health${buildQueryString(params)}`),
  getDataHealthSection: (section, params = {}) => fetchJson(`/data-health/${section}${buildQueryString(params)}`),
  getReconciliationOverview: (params = {}) => fetchJson(`/reconciliation/overview${buildQueryString(params)}`).catch(() => null),

  // Financial Cost Rules & Commercial Fees Engine
  getCostRules: (params = {}) => fetchJson(`/cost-rules${buildQueryString(params)}`, { noCache: true }),
  createCostRule: (data) => fetchJson('/cost-rules', { method: 'POST', body: JSON.stringify(data) }),
  updateCostRule: (id, data) => fetchJson(`/cost-rules/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  previewCostRule: (data) => fetchJson('/cost-rules/preview', { method: 'POST', body: JSON.stringify(data), noCache: true }),
  duplicateCostRule: (id) => fetchJson(`/cost-rules/${id}/duplicate`, { method: 'POST' }),
  toggleCostRule: (id) => fetchJson(`/cost-rules/${id}/toggle`, { method: 'PATCH' }),
  deleteCostRule: (id) => fetchJson(`/cost-rules/${id}`, { method: 'DELETE' }),
  resetDefaultCostRules: () => fetchJson('/cost-rules/reset-defaults', { method: 'POST', noCache: true }),
  getCostRuleCapabilities: () => fetchJson('/cost-rules/capabilities'),

  // Team & Role-Based Access Control (RBAC)
  getTeamMembers: () => fetchJson('/team/members', { noCache: true }),
  getTeamInvitations: () => fetchJson('/team/invitations', { noCache: true }),
  createTeamInvitation: (data) => fetchJson('/team/invitations', { method: 'POST', body: JSON.stringify(data) }),
  addTeamMember: (data) => fetchJson('/team/members', { method: 'POST', body: JSON.stringify(data) }),
  revokeTeamInvitation: (id) => fetchJson(`/team/invitations/${id}`, { method: 'DELETE' }),
  updateMemberRole: (userId, role) => fetchJson(`/team/members/${userId}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  removeTeamMember: (userId) => fetchJson(`/team/members/${userId}`, { method: 'DELETE' }),
  verifyInviteToken: (token) => fetchJson(`/team/invitations/verify/${token}`, { noCache: true }),
  acceptTeamInvitation: (token) => fetchJson('/team/invitations/accept', { method: 'POST', body: JSON.stringify({ token }) }),

  // LOOMA AI Intelligence & OpenRouter Chat
  sendAiChatMessage: (payload) => fetchJson('/ai/chat', { method: 'POST', body: JSON.stringify(payload), noCache: true }),
  getAiStatus: () => fetchJson('/ai/status', { noCache: true }),
  getAiModels: () => fetchJson('/ai/models', { noCache: true }),
  getAiChatSessions: () => fetchJson('/ai/sessions', { noCache: true }),
  getAiChatSession: (id) => fetchJson(`/ai/sessions/${id}`, { noCache: true }),
  saveAiChatSession: (payload) => fetchJson('/ai/sessions', { method: 'POST', body: JSON.stringify(payload), noCache: true }),
  deleteAiChatSession: (id) => fetchJson(`/ai/sessions/${id}`, { method: 'DELETE' }),

  // Meta Ads Marketing Channel Attribution Engine
  getAttributionRules: () => fetchJson('/attribution/rules', { noCache: true }),
  getAttributionEntities: () => fetchJson('/attribution/entities', { noCache: true }),
  getAttributionSummary: (params) => {
    const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([_, v]) => v != null)).toString() : '';
    return fetchJson(`/attribution/summary${qs}`, { noCache: true });
  },
  addAttributionRule: (payload) => fetchJson('/attribution/rules', { method: 'POST', body: JSON.stringify(payload) }),
  deleteAttributionRule: (productId, ruleIndex) => fetchJson(`/attribution/rules/${productId}/${ruleIndex}`, { method: 'DELETE' }),
  resetAttributionRules: () => fetchJson('/attribution/reset', { method: 'POST' }),
  rerunAttribution: () => fetchJson('/attribution/re-run', { method: 'POST' })
};


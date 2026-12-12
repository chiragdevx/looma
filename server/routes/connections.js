import express from 'express';
import crypto from 'crypto';
import {
  getTenantConnections,
  getConnectorSyncRuns,
  triggerConnectorSync,
  saveConnectorCredentials,
  disconnectConnector,
  getConnectorDecryptedCredentials
} from '../services/connectionManager.js';
import { normalizeShopifyStoreDomain, SHOPIFY_STORE_DOMAIN_ERROR, testShopifyConnection } from '../services/shopifyService.js';
import { issueShopifyClientToken, SHOPIFY_CLIENT_CREDENTIALS } from '../services/shopifyTokenService.js';
import { listLorrigoPickupAddresses, loginLorrigo, mintLorrigoApiKey, testLorrigoConnection } from '../services/lorrigoService.js';
import { lorrigoChannelId, matchesLorrigoScope, readLorrigoOrders } from '../services/fulfillmentReadService.js';
import { testMetaConnection, fetchAccessibleAdAccounts } from '../services/metaAdsService.js';
import { queryOneAsync, runAsync } from '../db/database.js';
import { requireTenantAdmin, requireWorkspaceEditor } from '../middleware/auth.js';
import {
  getLogisticsScope,
  saveLogisticsScope,
  getLogisticsScopePreview
} from '../services/logisticsScopeService.js';
import {
  getShiprocketChannelsLive,
  getShiprocketPickupLocationsLive,
  syncShiprocketOrderGeography,
  testDirectShiprocketConnection
} from '../services/shiprocketDirectService.js';

const router = express.Router();

function getTenantId(req) {
  const tenantId = req.tenantId || req.user?.activeTenantId || req.user?.tenantId;
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant context missing: cannot execute tenant-isolated operation');
  }
  return tenantId.trim();
}

/**
 * GET /api/connections
 * Returns tenant connection registry with live health and sync status
 */
router.get('/', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const connections = await getTenantConnections(tenantId);
    const lorrigo = connections.find(connection => connection.provider === 'lorrigo'
      && ['CONNECTED', 'STALE', 'SYNCING', 'ERROR'].includes(connection.status));
    if (lorrigo) {
      const scope = await getLogisticsScope(tenantId, lorrigo.provider);
      lorrigo.scopeConfigured = scope.isConfigured;
    }
    res.json({ success: true, tenantId, data: connections });
  } catch (err) {
    console.error('Failed to get connections:', err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/connections/sync-runs
 * Returns all recent sync runs for the authenticated tenant
 */
router.get('/sync-runs', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const runs = await getConnectorSyncRuns(tenantId);
    res.json({ success: true, tenantId, data: runs });
  } catch (err) {
    console.error('Failed to get sync runs:', err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/connections/:provider/sync-runs
 * Returns recent sync runs for a specific provider
 */
router.get('/:provider/sync-runs', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.params;
    const runs = await getConnectorSyncRuns(tenantId, provider);
    res.json({ success: true, tenantId, provider, data: runs });
  } catch (err) {
    console.error(`Failed to get sync runs for ${req.params.provider}:`, err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/connections/logistics/:provider/channels
 * Dynamically discovers live channels available in the provider account
 */
router.get('/logistics/:provider/channels', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.params;
    const forceRefresh = req.query.refresh === 'true';
    
    if (provider.toLowerCase() === 'shiprocket') {
      const rawChannels = await getShiprocketChannelsLive({ tenantId, forceRefresh });
      const channels = rawChannels.map(c => {
        const id = String(c.id || c.channel_id || '').trim();
        const rawName = c.name || c.store_name || c.brand_name || id;
        const storeName = c.store_name || c.brand_name || c.name || '';
        const baseCh = typeof c.base_channel === 'object' && c.base_channel !== null
          ? (c.base_channel.name || c.base_channel.code || 'Store')
          : (c.base_channel || c.base_channel_code || c.type || 'Store');
        const status = c.status || (c.status_code === 1 ? 'Active' : 'Inactive');

        return {
          channelId: id,
          channelName: rawName,
          storeName: storeName,
          baseChannel: baseCh,
          status: status
        };
      }).filter(c => Boolean(c.channelId));

      return res.json({ success: true, tenantId, provider, data: channels });
    }

    if (provider === 'lorrigo') {
      const orders = await readLorrigoOrders(tenantId);
      const byId = new Map();
      for (const order of orders) {
        const channelId = lorrigoChannelId(order);
        if (!channelId || byId.has(channelId)) continue;
        const channelName = String(order.channel || channelId);
        byId.set(channelId, { channelId, channelName, storeName: channelId, baseChannel: channelName });
      }
      return res.json({ success: true, data: [...byId.values()] });
    }

    res.json({ success: true, tenantId, provider, data: [] });
  } catch (err) {
    console.error(`Failed to fetch channels for ${req.params.provider}:`, err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/connections/logistics/:provider/pickup-locations
 * Dynamically discovers live pickup locations available in the provider account
 */
router.get('/logistics/:provider/pickup-locations', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.params;
    const forceRefresh = req.query.refresh === 'true';

    if (provider.toLowerCase() === 'shiprocket') {
      const rawPickups = await getShiprocketPickupLocationsLive({ tenantId, forceRefresh });
      const pickupLocations = rawPickups.map(p => {
        const id = String(p.id || p.pickup_location_id || '').trim();
        const name = p.pickup_location || p.name || id;
        const status = p.status === 1 || p.status === 2 || p.status === 'Active' || p.status === 'ACTIVE' 
          ? 'Active' 
          : (p.status || 'Active');

        return {
          pickupLocationId: id,
          pickupLocationName: name,
          address: p.address || p.address_2 || '',
          city: p.city || '',
          state: p.state || '',
          pinCode: String(p.pin_code || p.pincode || ''),
          status: status
        };
      }).filter(p => Boolean(p.pickupLocationId || p.pickupLocationName));

      return res.json({ success: true, tenantId, provider, data: pickupLocations });
    }

    if (provider === 'lorrigo') {
      const credentials = await getConnectorDecryptedCredentials({ tenantId, provider });
      const hubs = await listLorrigoPickupAddresses(credentials?.apiKey);
      return res.json({ success: true, data: hubs.map(hub => ({
        pickupLocationId: String(hub.id || hub.lorrigoPickupId),
        pickupLocationName: hub.name || hub.pickupLocationName || String(hub.id || hub.lorrigoPickupId),
        address: hub.address || '',
        city: hub.city || '',
        state: hub.state || '',
        pinCode: String(hub.pincode || hub.pinCode || '')
      })) });
    }

    res.json({ success: true, tenantId, provider, data: [] });
  } catch (err) {
    console.error(`Failed to fetch pickup locations for ${req.params.provider}:`, err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/connections/logistics/:provider/scope
 * Returns the tenant's current saved logistics scope
 */
router.get('/logistics/:provider/scope', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.params;
    const scope = await getLogisticsScope(tenantId, provider);
    res.json({ success: true, tenantId, provider, data: scope });
  } catch (err) {
    console.error(`Failed to get scope for ${req.params.provider}:`, err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * PUT /api/connections/logistics/:provider/scope
 * Saves or updates the tenant's logistics connection scope
 */
router.put('/logistics/:provider/scope', (req, res, next) => (
  req.params.provider === 'lorrigo' ? requireTenantAdmin(req, res, next) : next()
), async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.params;
    const { channels, accountId, accountName } = req.body || {};

    const updatedScope = await saveLogisticsScope({
      tenantId,
      provider,
      channels,
      accountId,
      accountName
    });

    res.json({ success: true, tenantId, provider, data: updatedScope });
  } catch (err) {
    console.error(`Failed to save scope for ${req.params.provider}:`, err);
    res.status(err.statusCode || (err.message.includes('Tenant') ? 403 : 500)).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * POST /api/connections/logistics/:provider/scope/preview
 * Previews data inclusion / exclusion for a proposed scope before saving
 */
router.post('/logistics/:provider/scope/preview', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.params;
    const { channels } = req.body || {};

    if (provider === 'lorrigo') {
      const proposedChannels = Array.isArray(channels) ? channels : [];
      const orders = await readLorrigoOrders(tenantId);
      const byShipment = new Map();
      for (const order of orders) {
        const id = order.shipmentId || order.id || order.awb;
        if (id && !byShipment.has(id)) byShipment.set(id, order);
      }
      const breakdown = new Map();
      let includedShipments = 0;
      let unselectedChannel = 0;
      let excludedPickupLocation = 0;
      for (const order of byShipment.values()) {
        const channelId = lorrigoChannelId(order);
        const channelName = String(order.channel || 'Unknown channel');
        if (!breakdown.has(channelId)) breakdown.set(channelId, { channelId, channelName, total: 0, included: 0, excluded: 0 });
        const group = breakdown.get(channelId);
        group.total++;
        if (matchesLorrigoScope(order, proposedChannels)) {
          group.included++;
          includedShipments++;
        } else {
          group.excluded++;
          if (proposedChannels.some(channel => channel.channelId === channelId)) excludedPickupLocation++;
          else unselectedChannel++;
        }
      }
      return res.json({ success: true, data: {
        totalShipmentsInDb: byShipment.size, includedShipments,
        excludedShipments: byShipment.size - includedShipments,
        selectedChannelsCount: proposedChannels.length,
        pickupRestrictionsCount: proposedChannels.filter(channel => Array.isArray(channel.pickupLocations)).length,
        exclusionsByReason: { unselectedChannel, excludedPickupLocation, unmappedMetadata: 0 },
        channelBreakdown: [...breakdown.values()]
      } });
    }

    const preview = await getLogisticsScopePreview({
      tenantId,
      provider,
      proposedChannels: channels || []
    });

    res.json({ success: true, tenantId, provider, data: preview });
  } catch (err) {
    console.error(`Failed to preview scope for ${req.params.provider}:`, err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * POST /api/connections/meta/discover-accounts
 * Discovers accessible ad accounts grouped by Business Manager for the provided or stored token
 */
router.post('/meta/discover-accounts', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const body = req.body || {};
    let token = body.accessToken;

    if (!token) {
      const creds = await getConnectorDecryptedCredentials({ tenantId, provider: 'meta' });
      token = creds?.accessToken;
    }

    if (!token) {
      return res.status(400).json({
        success: false,
        error: 'Meta Access Token is required to discover ad accounts.'
      });
    }

    const result = await fetchAccessibleAdAccounts({ accessToken: token });
    if (!result.success) {
      return res.status(400).json({ success: false, error: result.error });
    }

    return res.json({
      success: true,
      tenantId,
      user: result.user,
      businessManagers: result.businessManagers,
      totalAccounts: result.totalAccounts
    });
  } catch (err) {
    console.error('Discover Meta Accounts error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/connections/meta/accounts
 * Returns tenant's configured ad accounts and optionally discovers available accounts
 */
router.get('/meta/accounts', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const connRow = await queryOneAsync(
      'SELECT status, enabled, config_json, credentials_encrypted FROM tenant_connections WHERE tenant_id = ? AND provider = ?',
      [tenantId, 'meta']
    ).catch(() => null);

    const isConnected = !!connRow && connRow.status === 'CONNECTED' && connRow.enabled !== false && connRow.enabled !== 0;
    let config = {};
    try { config = JSON.parse(connRow?.config_json || '{}'); } catch (e) {}

    const selectedAdAccounts = config.selected_ad_accounts || [];
    const fbUser = config.fbUser || null;

    let availableBusinessManagers = [];
    if (req.query.discover === 'true' && isConnected) {
      const creds = await getConnectorDecryptedCredentials({ tenantId, provider: 'meta' });
      if (creds?.accessToken) {
        const disc = await fetchAccessibleAdAccounts({ accessToken: creds.accessToken });
        if (disc.success) {
          availableBusinessManagers = disc.businessManagers;
        }
      }
    }

    res.json({
      success: true,
      tenantId,
      isConnected,
      selectedAdAccounts,
      fbUser,
      availableBusinessManagers
    });
  } catch (err) {
    console.error('Get Meta accounts error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/connections/meta/accounts
 * Updates the selected ad accounts for the active Meta Ads connection (Admin only)
 */
router.put('/meta/accounts', requireTenantAdmin, async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { selectedAdAccounts } = req.body || {};

    if (!Array.isArray(selectedAdAccounts) || selectedAdAccounts.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'At least one ad account must be selected.'
      });
    }

    const connRow = await queryOneAsync(
      'SELECT * FROM tenant_connections WHERE tenant_id = ? AND provider = ?',
      [tenantId, 'meta']
    ).catch(() => null);

    if (!connRow || connRow.status === 'DISCONNECTED') {
      return res.status(400).json({
        success: false,
        error: 'Meta Ads is not connected. Please connect the integration first.'
      });
    }

    let existingConfig = {};
    try { existingConfig = JSON.parse(connRow.config_json || '{}'); } catch (e) {}

    const updatedConfig = {
      ...existingConfig,
      selected_ad_accounts: selectedAdAccounts
    };

    const count = selectedAdAccounts.length;
    let accountIdentifier = count === 1 
      ? (selectedAdAccounts[0].name || selectedAdAccounts[0].id) 
      : `${count} Ad Accounts`;
    if (count > 1) {
      const previewNames = selectedAdAccounts.slice(0, 2).map(a => a.name || a.id).join(', ');
      accountIdentifier = `${count} Ad Accounts (${previewNames}${count > 2 ? '...' : ''})`;
    }

    const nowIso = new Date().toISOString();
    await runAsync(
      `UPDATE tenant_connections 
       SET config_json = ?, account_identifier = ?, updated_at = ? 
       WHERE tenant_id = ? AND provider = ?`,
      [JSON.stringify(updatedConfig), accountIdentifier, nowIso, tenantId, 'meta']
    );

    res.json({
      success: true,
      tenantId,
      message: `Successfully updated Meta ad account scope to ${count} account${count > 1 ? 's' : ''}.`,
      selectedAdAccounts,
      accountIdentifier
    });
  } catch (err) {
    console.error('Update Meta accounts error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/lorrigo/verify', requireTenantAdmin, async (req, res) => {
  const result = await testLorrigoConnection(req.body?.apiKey);
  res.json({ success: true, data: result });
});

function readAutoLogin(body) {
  const email = typeof body?.autoLogin?.email === 'string' ? body.autoLogin.email.trim() : '';
  const password = typeof body?.autoLogin?.password === 'string' ? body.autoLogin.password : '';
  return email && password ? { email, password } : null;
}

/**
 * POST /api/connections/:provider/verify
 * Live-tests provider credentials without saving them
 */
async function verifyShopifyCredentials(body) {
  let credentials;
  try {
    credentials = body.authType === SHOPIFY_CLIENT_CREDENTIALS
      ? await issueShopifyClientToken(body)
      : { storeDomain: body.storeDomain, accessToken: typeof body.accessToken === 'string' ? body.accessToken.trim() : '' };
  } catch (error) {
    return { verification: { connected: false, error: error.message } };
  }
  const verification = await testShopifyConnection(credentials);
  return { verification, credentials };
}

router.post('/:provider/verify', (req, res, next) => (
  req.params.provider === 'shopify' && req.body?.authType === SHOPIFY_CLIENT_CREDENTIALS
    ? requireTenantAdmin(req, res, next) : next()
), async (req, res) => {
  try {
    const { provider } = req.params;
    const body = req.body || {};

    if (provider === 'shopify') {
      const { verification } = await verifyShopifyCredentials(body);
      return res.json({ success: true, data: verification });
    }

    if (provider === 'shiprocket') {
      const { email, password } = body;
      const result = await testDirectShiprocketConnection({ email, password });
      return res.json({ success: true, data: result });
    }

    if (provider === 'meta') {
      const { adAccountId, accessToken } = body;
      const result = await testMetaConnection({ adAccountId, accessToken });
      return res.json({ success: true, data: result });
    }

    return res.status(400).json({ success: false, error: `Verification not supported for provider '${provider}'` });
  } catch (err) {
    console.error(`Verification error for ${req.params.provider}:`, err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/connections/:provider/connect
 * Verifies credentials, encrypts and stores them in tenant_connections (Admin only)
 */
router.post('/:provider/connect', requireTenantAdmin, async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.params;
    const body = req.body || {};

    if (provider === 'shopify') {
      const { verification: verifyRes, credentials } = await verifyShopifyCredentials(body);
      if (!verifyRes.connected) {
        return res.status(400).json({ success: false, error: verifyRes.error });
      }

      const saveRes = await saveConnectorCredentials({
        tenantId,
        provider: 'shopify',
        authType: credentials.renewalMode ?? 'direct_api',
        credentials: { ...credentials, storeDomain: verifyRes.storeDomain },
        accountIdentifier: verifyRes.storeDomain,
        accountName: verifyRes.shopName
      });

      return res.json({ success: true, data: saveRes });
    }

    if (provider === 'shiprocket') {
      const { email, password, forceConnect = false } = body;
      if (!email || !password) {
        return res.status(400).json({ success: false, error: 'Shiprocket Email and Password are required.' });
      }

      // Verify credentials first
      const verifyRes = await testDirectShiprocketConnection({ email, password });
      if (!verifyRes.connected && !forceConnect) {
        return res.status(400).json({ 
          success: false, 
          error: verifyRes.error || 'Failed to authenticate with Shiprocket API.',
          canForceConnect: true 
        });
      }

      const saveRes = await saveConnectorCredentials({
        tenantId,
        provider: 'shiprocket',
        authType: 'direct_api',
        credentials: { email, password },
        accountIdentifier: email,
        accountName: verifyRes.accountName || 'Shiprocket Account'
      });

      return res.json({ success: true, data: saveRes, warning: !verifyRes.connected ? verifyRes.error : null });
    }

    if (provider === 'lorrigo') {
      let apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      const autoLogin = readAutoLogin(body);
      let keyId;
      if (!apiKey && autoLogin) {
        const minted = await mintLorrigoApiKey(autoLogin);
        if (!minted.ok) return res.status(400).json({ success: false, error: minted.error });
        ({ apiKey, keyId } = minted);
      } else if (autoLogin) {
        const login = await loginLorrigo(autoLogin.email, autoLogin.password);
        if (!login.ok) return res.status(400).json({ success: false, error: login.error });
      }
      const verification = await testLorrigoConnection(apiKey);
      if (!verification.connected) {
        return res.status(400).json({ success: false, error: verification.error });
      }

      const connection = await saveConnectorCredentials({
        tenantId,
        provider,
        authType: 'direct_api',
        credentials: { apiKey, ...(keyId && { keyId }), ...(autoLogin && { autoLogin }) },
        accountName: 'Lorrigo Account'
      });
      return res.json({ success: true, data: connection });
    }

    if (provider === 'meta') {
      const { 
        adAccountId, 
        accessToken, 
        selectedAdAccounts, 
        fbUser, 
        authType = 'direct_api', 
        forceConnect = false 
      } = body;

      if (!accessToken) {
        return res.status(400).json({ success: false, error: 'Meta Access Token is required.' });
      }

      // Resolve selected accounts list (backwards compatible with single adAccountId)
      let chosenAccounts = Array.isArray(selectedAdAccounts) ? [...selectedAdAccounts] : [];
      if (chosenAccounts.length === 0 && adAccountId) {
        chosenAccounts = [{ id: adAccountId, name: `Ad Account ${adAccountId}` }];
      }

      if (chosenAccounts.length === 0 && !forceConnect) {
        return res.status(400).json({ 
          success: false, 
          error: 'Please select at least one ad account to connect.',
          canForceConnect: true
        });
      }

      // Verify credentials with first account or test ID
      const testAccountId = chosenAccounts[0]?.id || adAccountId || 'act_test';
      const verifyRes = await testMetaConnection({ adAccountId: testAccountId, accessToken });
      if (!verifyRes.connected && !forceConnect) {
        return res.status(400).json({ 
          success: false, 
          error: verifyRes.error || 'Failed to authenticate with Meta Marketing API.',
          canForceConnect: true 
        });
      }

      const count = chosenAccounts.length;
      let accountIdentifier = count === 1 
        ? (chosenAccounts[0].name || chosenAccounts[0].id)
        : `${count} Ad Accounts`;
      if (count > 1) {
        const previewNames = chosenAccounts.slice(0, 2).map(a => a.name || a.id).join(', ');
        accountIdentifier = `${count} Ad Accounts (${previewNames}${count > 2 ? '...' : ''})`;
      }

      const accountName = fbUser?.name || verifyRes.accountName || 'Meta Ads Integration';

      const saveRes = await saveConnectorCredentials({
        tenantId,
        provider: 'meta',
        authType,
        credentials: { accessToken, selectedAdAccounts: chosenAccounts, fbUser },
        accountIdentifier,
        accountName,
        config: { selected_ad_accounts: chosenAccounts, fbUser }
      });

      return res.json({ success: true, data: saveRes, warning: !verifyRes.connected ? verifyRes.error : null });
    }

    return res.status(400).json({ success: false, error: `Connect is not supported for provider '${provider}'` });
  } catch (err) {
    console.error(`Connect error for ${req.params.provider}:`, err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/connections/:provider/disconnect
 * Disconnects provider for the authenticated workspace (Admin only)
 */
router.post('/:provider/disconnect', requireTenantAdmin, async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.params;

    const result = await disconnectConnector({ tenantId, provider });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error(`Disconnect error for ${req.params.provider}:`, err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/connections/shopify/oauth-init
 * Initiates Shopify OAuth flow if client ID is configured
 */
router.get('/shopify/oauth-init', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const shop = normalizeShopifyStoreDomain(req.query.shop);
    if (!shop) {
      return res.redirect('/connections?error=' + encodeURIComponent(SHOPIFY_STORE_DOMAIN_ERROR));
    }

    const clientId = process.env.SHOPIFY_CLIENT_ID || process.env.SHOPIFY_API_KEY;
    if (!clientId) {
      return res.redirect('/connections?error=' + encodeURIComponent('Shopify OAuth App Client ID is not configured on server. Please use Custom App Admin API Token.'));
    }

    let baseUrl = process.env.APP_URL;
    if (!baseUrl && req.headers['x-forwarded-host']) {
      const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
      baseUrl = `${proto}://${req.headers['x-forwarded-host']}`;
    }
    if (!baseUrl && req.headers.referer) {
      try {
        baseUrl = new URL(req.headers.referer).origin;
      } catch (_) {}
    }
    if (!baseUrl) {
      baseUrl = `${req.protocol}://${req.get('host')}`;
    }
    const redirectUri = `${baseUrl}/api/connections/shopify/oauth-callback`;
    const scopes = 'read_orders,read_products,read_inventory,read_fulfillments';
    const state = crypto.randomBytes(16).toString('hex') + ':' + tenantId;

    const authUrl = `https://${shop}/admin/oauth/authorize?client_id=${clientId}&scope=${scopes}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`;
    res.redirect(authUrl);
  } catch (err) {
    console.error('Shopify OAuth Init Error:', err);
    res.redirect('/connections?error=' + encodeURIComponent(err.message));
  }
});

/**
 * GET /api/connections/shopify/oauth-callback
 * Handles OAuth callback from Shopify
 */
router.get('/shopify/oauth-callback', async (req, res) => {
  try {
    const { shop, code, state, hmac } = req.query;
    if (!shop || !code) {
      return res.redirect('/connections?error=' + encodeURIComponent('Missing authorization code or shop domain from Shopify'));
    }

    const stateParts = String(state || '').split(':');
    const tenantId = stateParts[1] ? stateParts[1].trim() : null;
    if (!tenantId) {
      return res.redirect('/connections?error=' + encodeURIComponent('Invalid OAuth state: missing workspace context'));
    }

    const clientId = process.env.SHOPIFY_CLIENT_ID || process.env.SHOPIFY_API_KEY;
    const clientSecret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_API_SECRET;

    if (!clientId || !clientSecret) {
      return res.redirect('/connections?error=' + encodeURIComponent('Shopify OAuth App credentials not configured on server'));
    }

    if (hmac) {
      const sortedParams = Object.keys(req.query)
        .filter((k) => k !== 'hmac' && k !== 'signature')
        .sort()
        .map((k) => `${k}=${Array.isArray(req.query[k]) ? req.query[k].join(',') : req.query[k]}`)
        .join('&');
      const computedHmac = crypto.createHmac('sha256', clientSecret).update(sortedParams).digest('hex');
      if (computedHmac !== String(hmac)) {
        return res.redirect('/connections?error=' + encodeURIComponent('Shopify OAuth HMAC signature verification failed'));
      }
    }

    const tokenResponse = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code
      })
    });

    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) {
      return res.redirect('/connections?error=' + encodeURIComponent(tokenData.error_description || 'Failed to obtain access token from Shopify'));
    }

    const accessToken = tokenData.access_token;
    await saveConnectorCredentials({
      tenantId,
      provider: 'shopify',
      authType: 'oauth',
      credentials: { storeDomain: shop, accessToken },
      accountIdentifier: shop,
      accountName: shop
    });

    res.redirect('/connections?connected=shopify');
  } catch (err) {
    console.error('Shopify OAuth Callback Error:', err);
    res.redirect('/connections?error=' + encodeURIComponent(err.message));
  }
});

/**
 * GET /api/connections/meta/oauth-url
 * Returns Facebook Login authorization URL configured with client redirect and scopes
 */
router.get('/meta/oauth-url', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const appId = req.query.app_id || process.env.META_APP_ID || process.env.FACEBOOK_APP_ID || '';
    const appSecret = process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET || '';

    if (!appId) {
      return res.status(400).json({
        success: false,
        error: 'Meta App ID is not configured on server. Add META_APP_ID in .env or enter your Meta App ID.'
      });
    }

    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const clientBaseUrl = process.env.CLIENT_URL || process.env.APP_URL || (req.headers.referer ? new URL(req.headers.referer).origin : (process.env.NODE_ENV === 'production' ? `${req.protocol}://${req.get('host')}` : 'http://localhost:3000'));
    const useCodeFlow = Boolean(appSecret && !req.query.app_id);
    const redirectUri = useCodeFlow ? `${baseUrl}/api/connections/meta/oauth-callback` : `${clientBaseUrl}/connections`;
    const responseType = useCodeFlow ? 'code' : 'token';
    const scopes = 'ads_read,business_management';
    const state = crypto.randomBytes(16).toString('hex') + ':' + tenantId;

    const authUrl = `https://www.facebook.com/v20.0/dialog/oauth?client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=${responseType}&scope=${encodeURIComponent(scopes)}&state=${encodeURIComponent(state)}`;

    res.json({
      success: true,
      authUrl,
      appId,
      redirectUri,
      flow: responseType,
      hasServerAppId: Boolean(process.env.META_APP_ID || process.env.FACEBOOK_APP_ID)
    });
  } catch (err) {
    console.error('Meta OAuth URL Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/connections/meta/oauth-init
 * Initiates Facebook Login OAuth flow
 */
router.get('/meta/oauth-init', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const appId = req.query.app_id || process.env.META_APP_ID || process.env.FACEBOOK_APP_ID || '';
    const appSecret = process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET || '';

    if (!appId) {
      return res.redirect('/connections?error=' + encodeURIComponent('Facebook OAuth App ID is not configured on server.'));
    }

    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const clientBaseUrl = process.env.CLIENT_URL || process.env.APP_URL || (req.headers.referer ? new URL(req.headers.referer).origin : (process.env.NODE_ENV === 'production' ? `${req.protocol}://${req.get('host')}` : 'http://localhost:3000'));
    const useCodeFlow = Boolean(appSecret && !req.query.app_id);
    const redirectUri = useCodeFlow ? `${baseUrl}/api/connections/meta/oauth-callback` : `${clientBaseUrl}/connections`;
    const responseType = useCodeFlow ? 'code' : 'token';
    const scopes = 'ads_read,business_management';
    const state = crypto.randomBytes(16).toString('hex') + ':' + tenantId;

    const authUrl = `https://www.facebook.com/v20.0/dialog/oauth?client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=${responseType}&scope=${encodeURIComponent(scopes)}&state=${encodeURIComponent(state)}`;
    res.redirect(authUrl);
  } catch (err) {
    console.error('Meta OAuth Init Error:', err);
    res.redirect('/connections?error=' + encodeURIComponent(err.message));
  }
});

/**
 * GET /api/connections/meta/oauth-callback
 * Handles OAuth callback from Facebook and exchanges for a 60-day long-lived token
 */
router.get('/meta/oauth-callback', async (req, res) => {
  try {
    const { code, error, error_description } = req.query;
    const clientBaseUrl = process.env.CLIENT_URL || process.env.APP_URL || 'http://localhost:3000';

    if (error || !code) {
      return res.redirect(`${clientBaseUrl}/connections?error=` + encodeURIComponent(error_description || error || 'Facebook authorization was cancelled or failed.'));
    }

    const appId = process.env.META_APP_ID || process.env.FACEBOOK_APP_ID;
    const appSecret = process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET;

    if (!appId || !appSecret) {
      return res.redirect(`${clientBaseUrl}/connections?error=` + encodeURIComponent('Missing Meta App ID or Secret for server-side token exchange.'));
    }

    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const redirectUri = `${baseUrl}/api/connections/meta/oauth-callback`;

    const tokenUrl = `https://graph.facebook.com/v20.0/oauth/access_token?client_id=${appId}&client_secret=${appSecret}&redirect_uri=${encodeURIComponent(redirectUri)}&code=${code}`;
    const tokenRes = await fetch(tokenUrl);
    const tokenData = await tokenRes.json();

    if (!tokenRes.ok || tokenData.error) {
      return res.redirect(`${clientBaseUrl}/connections?error=` + encodeURIComponent(tokenData.error?.message || 'Failed to exchange OAuth code for access token.'));
    }

    let accessToken = tokenData.access_token;

    // Upgrade short-lived user token to 60-day long-lived token
    try {
      const longLivedUrl = `https://graph.facebook.com/v20.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${appSecret}&fb_exchange_token=${encodeURIComponent(accessToken)}`;
      const longRes = await fetch(longLivedUrl);
      const longData = await longRes.json();
      if (longRes.ok && longData.access_token) {
        accessToken = longData.access_token;
      }
    } catch (_) {}

    res.redirect(`${clientBaseUrl}/connections?meta_oauth=success&token=${encodeURIComponent(accessToken)}`);
  } catch (err) {
    console.error('Meta OAuth Callback Error:', err);
    res.redirect('/connections?error=' + encodeURIComponent(err.message));
  }
});

/**
 * POST /api/connections/:provider/sync
 * Triggers sync for a specific connector with observability and error tracking
 */
router.post('/shiprocket/destinations/sync', requireTenantAdmin, async (req, res) => {
  try {
    const data = await syncShiprocketOrderGeography({
      tenantId: getTenantId(req), from: req.body?.dateFrom, to: req.body?.dateTo
    });
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }
});

router.post('/:provider/sync', (req, res, next) => (
  req.params.provider === 'lorrigo' ? requireWorkspaceEditor(req, res, next) : next()
), async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.params;
    if (provider === 'lorrigo') {
      const scope = await getLogisticsScope(tenantId, provider);
      if (!scope.isConfigured) {
        return res.status(409).json({
          success: false,
          error: 'Choose the Lorrigo channels and pickup addresses to include.'
        });
      }
    }
    const result = await triggerConnectorSync({
      tenantId,
      provider,
      options: req.body || {}
    });
    res.json({ success: result.success, data: result, ...(result.error ? { error: result.error } : {}) });
  } catch (err) {
    console.error(`Sync error for ${req.params.provider}:`, err);
    const isConflict = err.message.includes('already in progress');
    res.status(isConflict ? 409 : (err.message.includes('Tenant') ? 403 : 500)).json({
      success: false,
      error: err.message
    });
  }
});

export default router;


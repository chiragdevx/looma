import express from 'express';
import { queryAllAsync, queryOneAsync } from '../db/database.js';
import { requireTenantAdmin, requireWorkspaceEditor } from '../middleware/auth.js';
import { normalizeShopifyStoreDomain } from '../services/shopifyService.js';
import { getTenantConnections } from '../services/connectionManager.js';
import { readWorkspaceSettings, writeWorkspaceSettings } from '../services/workspaceSettingsService.js';

const router = express.Router();

const EDITABLE_KEYS = [
  'pg_fee_rate',
  'magic_checkout_fee_rate',
  'ndr_recovery_rate',
  'default_gst_slab',
  'default_sourcing_cost',
  'target_net_roi',
  'target_roas'
];
const BUSINESS_KEYS = [
  ...EDITABLE_KEYS,
  'default_pg_fee_rate',
  'default_magic_checkout_rate',
  'ndr_recovery_mode',
  'ndr_recovery_manual_rate',
  'last_sync_shopify',
  'last_sync_meta',
  'last_sync_shiprocket'
];

async function readBusinessSettings(tenantId) {
  const [values, shopify] = await Promise.all([
    readWorkspaceSettings(tenantId, BUSINESS_KEYS, { includeReferenceDefaults: true }),
    queryOneAsync(`SELECT account_identifier FROM tenant_connections
                    WHERE tenant_id = ? AND provider = 'shopify' AND enabled IS TRUE AND status <> 'DISCONNECTED'`, [tenantId])
  ]);
  const { ndr_recovery_mode, ndr_recovery_manual_rate, default_pg_fee_rate, default_magic_checkout_rate, ...business } = values;
  const manualRate = Number(ndr_recovery_manual_rate);
  return {
    target_net_roi: 0.15,
    ...Object.fromEntries(Object.entries(business).map(([key, value]) => [key, isNaN(Number(value)) ? value : Number(value)])),
    pg_fee_rate: business.pg_fee_rate != null || default_pg_fee_rate != null ? Number(business.pg_fee_rate ?? default_pg_fee_rate) : null,
    magic_checkout_fee_rate: business.magic_checkout_fee_rate != null || default_magic_checkout_rate != null ? Number(business.magic_checkout_fee_rate ?? default_magic_checkout_rate) : null,
    ndr_recovery_rate: ndr_recovery_mode === 'MANUAL' && Number.isFinite(manualRate) ? manualRate : null,
    shopify_store: normalizeShopifyStoreDomain(shopify?.account_identifier)
      ?? (tenantId === 'buddhaji' ? normalizeShopifyStoreDomain(process.env.SHOPIFY_SHOP_DOMAIN) : null)
  };
}

// GET business settings (strictly non-secret parameters)
router.get('/', async (req, res) => {
  try {
    res.json({ success: true, data: await readBusinessSettings(req.tenantId) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET integration connection statuses (booleans & metadata only, zero secrets)
router.get('/status', async (req, res) => {
  try {
    const tenantId = req.tenantId;
    const stateKeys = ['shopify', 'meta', 'shiprocket'].map(provider => `sync_state_${provider}_${tenantId}`);
    const [connections, stateRows] = await Promise.all([
      getTenantConnections(tenantId).catch(() => []),
      queryAllAsync('SELECT key, value FROM settings WHERE key IN (?, ?, ?)', stateKeys).catch(() => [])
    ]);
    const connMap = new Map((connections || []).map(c => [c.provider, c]));
    const states = new Map(stateRows.map(row => [row.key, row.value]));

    const shopifyConn = connMap.get('shopify');
    const metaConn = connMap.get('meta');
    const shiprocketConn = connMap.get('shiprocket');

    const lastSync = (provider, connection) => {
      if (connection?.lastSuccessAt) return connection.lastSuccessAt;
      try {
        return JSON.parse(states.get(`sync_state_${provider}_${tenantId}`) ?? 'null')?.lastSuccessAt || null;
      } catch {
        return null;
      }
    };

    const isConnected = (conn) => ['CONNECTED', 'STALE', 'HEALTHY', 'SUCCESS'].includes(String(conn?.status || '').toUpperCase());

    res.json({
      success: true,
      tenantId,
      data: {
        shopify: {
          configured: isConnected(shopifyConn),
          status: shopifyConn?.status || 'NEEDS_CONFIGURATION',
          domain: shopifyConn?.accountIdentifier || (shopifyConn?.accountName) || (tenantId === 'buddhaji' ? (process.env.SHOPIFY_SHOP_DOMAIN || null) : null),
          accountName: shopifyConn?.accountName || null,
          lastSync: lastSync('shopify', shopifyConn)
        },
        meta: {
          configured: isConnected(metaConn),
          status: metaConn?.status || 'NEEDS_CONFIGURATION',
          adAccountId: metaConn?.accountIdentifier || (tenantId === 'buddhaji' ? (process.env.META_AD_ACCOUNT_ID || null) : null),
          accountName: metaConn?.accountName || null,
          lastSync: lastSync('meta', metaConn)
        },
        shiprocket: {
          configured: isConnected(shiprocketConn),
          status: shiprocketConn?.status || 'NEEDS_CONFIGURATION',
          engine: 'DIRECT_REST_API',
          accountIdentifier: shiprocketConn?.accountIdentifier || (tenantId === 'buddhaji' ? (process.env.SHIPROCKET_API_EMAIL || null) : null),
          accountName: shiprocketConn?.accountName || null,
          endpoint: 'https://apiv2.shiprocket.in/v1/external',
          lastSync: lastSync('shiprocket', shiprocketConn)
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// UPDATE business settings
router.put('/', requireWorkspaceEditor, async (req, res) => {
  try {
    const updates = Object.entries(req.body || {}).filter(([key]) => EDITABLE_KEYS.includes(key));
    if (updates.some(([key, value]) => !(key === 'ndr_recovery_rate' && value === null)
      && (!['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isFinite(Number(value))))) {
      return res.status(400).json({ success: false, error: 'Enter valid numbers for the settings you want to save.' });
    }
    const { ndr_recovery_rate: ndrRate, ...values } = Object.fromEntries(updates.map(([key, value]) => [key, value === null ? null : Number(value)]));
    if (ndrRate !== undefined) {
      if (ndrRate !== null && (ndrRate < 0 || ndrRate > 1)) {
        return res.status(400).json({ success: false, error: 'NDR recovery must be between 0% and 100%.' });
      }
      values.ndr_recovery_mode = ndrRate === null ? 'AUTO' : 'MANUAL';
      if (ndrRate !== null) values.ndr_recovery_manual_rate = ndrRate;
    }
    await writeWorkspaceSettings(req.tenantId, values);
    res.json({ success: true, data: await readBusinessSettings(req.tenantId) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Shiprocket Store Scope configuration and dynamic options
router.get('/shiprocket-scope', async (req, res) => {
  try {
    const { getAvailableScopeOptions } = await import('../services/shiprocketDirectService.js');
    const options = await getAvailableScopeOptions(req.tenantId);
    res.json({ success: true, data: options });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Preview Shiprocket Store Scope matching
router.post('/shiprocket-scope-preview', async (req, res) => {
  try {
    const { previewShiprocketStoreScope } = await import('../services/shiprocketDirectService.js');
    const { scopeCriteria, dateFrom, dateTo } = req.body || {};
    const preview = await previewShiprocketStoreScope(scopeCriteria, { tenantId: req.tenantId, dateFrom, dateTo });
    res.json({ success: true, data: preview });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Save Shiprocket Store Scope
router.post('/shiprocket-scope', requireTenantAdmin, async (req, res) => {
  try {
    const { saveShiprocketStoreScope } = await import('../services/shiprocketDirectService.js');
    const result = await saveShiprocketStoreScope(req.tenantId, req.body);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Trigger Historical Shiprocket Backfill
router.post('/shiprocket-backfill', requireWorkspaceEditor, async (req, res) => {
  try {
    const { syncShiprocketDirectData } = await import('../services/shiprocketDirectService.js');
    const { from, to, maxPages } = req.body || {};
    const result = await syncShiprocketDirectData({ tenantId: req.tenantId, from, to, maxPages });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

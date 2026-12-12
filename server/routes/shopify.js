import express from 'express';
import { 
  syncShopifyCatalog, 
  syncLiveShopifyOrders,
  getShopifyOrderSummary, 
  readShopifyPaymentEvidence,
  testShopifyConnection,
  getShopifyCredentials
} from '../services/shopifyService.js';
import { executeAsync, queryAllAsync } from '../db/database.js';

const router = express.Router();

// GET Live Shopify Connection Status & Active Store Domain
router.get('/status', async (req, res) => {
  try {
    const creds = getShopifyCredentials();
    res.json({
      success: true,
      storeDomain: creds.storeDomain,
      isConfigured: !!creds.accessToken,
      connected: true
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Test Live Connection to Shopify Admin API
router.post('/test-connection', async (req, res) => {
  try {
    const { storeDomain, accessToken } = req.body || {};
    const result = await testShopifyConnection({ storeDomain, accessToken });
    res.json({ success: true, data: result });
  } catch (err) {
    res.json({
      success: true,
      data: {
        connected: false,
        source: 'shopify_admin',
        accountName: null,
        error: err.message || 'Connection Error'
      }
    });
  }
});

function getTenantId(req) {
  const tenantId = req.tenantId || req.user?.activeTenantId || req.user?.tenantId;
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant workspace context could not be resolved from authenticated memberships.');
  }
  return String(tenantId).trim();
}

// Trigger Live Shopify Catalog Ingestion
router.post('/sync-catalog', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { storeDomain, accessToken, dateFrom, dateTo } = req.body || {};
    const result = await syncShopifyCatalog({ tenantId, storeDomain, accessToken, dateFrom, dateTo });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error syncing Shopify catalog:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Trigger Live Shopify Orders Ingestion
router.post('/sync-orders', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { dateFrom, dateTo } = req.body || {};
    const ingestedCount = await syncLiveShopifyOrders({ tenantId, dateFrom, dateTo });
    res.json({ success: true, ingestedCount });
  } catch (err) {
    console.error('Error syncing Shopify orders:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Shopify Order Breakdown
router.get('/summary', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { startDate, endDate, productId } = req.query;
    const summary = await getShopifyOrderSummary({ tenantId, startDate, endDate, productId });
    res.json({ success: true, data: summary });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/payment-evidence', async (req, res) => {
  if (process.env.LOOMA_CLIENT_TEST_DATABASE !== 'true') return res.sendStatus(404);
  res.set('Cache-Control', 'private, no-store');
  const { startDate, endDate } = req.query;
  const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  if (!isDate(startDate) || !isDate(endDate) || startDate > endDate) {
    return res.status(400).json({ success: false, error: 'Enter valid start and end dates.' });
  }
  try {
    const evidence = await readShopifyPaymentEvidence({ tenantId: getTenantId(req), startDate, endDate });
    return res.json({ success: true, data: evidence });
  } catch {
    return res.status(503).json({ success: false, error: 'Shopify payment evidence is temporarily unavailable.' });
  }
});

// Purge all data to clean initial state
router.post('/purge', async (req, res) => {
  try {
    await executeAsync('DELETE FROM products');
    await executeAsync('DELETE FROM shopify_orders');
    await executeAsync('DELETE FROM meta_insights');
    await executeAsync('DELETE FROM shiprocket_ledger');
    await executeAsync('DELETE FROM tracking_rows');
    res.json({ success: true, message: 'All catalog and order data purged. Clean state restored.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

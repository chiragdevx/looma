import express from 'express';
import { requireAuth, requireLocalAuditOperator, requireWorkspaceEditor } from '../middleware/auth.js';
import { runCompleteSourceParityAudit, discoverProviderTimezones, auditYesterday36Orders, auditShiprocketCurrentSnapshot, auditNormalizedReconciliation, traceSingleOrderEndToEnd } from '../services/sourceParityService.js';
import { getConnectorFreshnessContract, syncActiveWindowIfNeeded } from '../services/incrementalSyncService.js';

const router = express.Router();
router.use(requireAuth);

function requireAuditEditor(req, res, next) {
  return req.isAuditOperator ? requireLocalAuditOperator(req, res, next) : requireWorkspaceEditor(req, res, next);
}

/**
 * GET /api/audit/source-parity
 * Executes live source parity audit across Shopify, Shiprocket, Meta, and Neon DB
 */
router.get('/source-parity', requireLocalAuditOperator, async (req, res) => {
  try {
    const tenantId = req.tenantId || req.user?.activeTenantId || 'buddhaji';
    const { preset, provider } = req.query;
    const auditReport = await runCompleteSourceParityAudit(tenantId, { preset, provider });
    res.json({
      success: true,
      data: auditReport
    });
  } catch (err) {
    console.error('Source parity audit error:', err);
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/audit/36-order-test
 * Specifically executes Step 11: The 36 Order Yesterday Validation Test
 */
router.get('/36-order-test', requireLocalAuditOperator, async (req, res) => {
  try {
    const tenantId = req.tenantId || req.user?.activeTenantId || 'buddhaji';
    const result = await auditYesterday36Orders(tenantId);
    res.json({
      success: true,
      data: result
    });
  } catch (err) {
    console.error('36 order test error:', err);
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/audit/normalized-reconciliation
 * Compares RAW source records against NORMALIZED intelligence layer across canonical presets
 */
router.get('/normalized-reconciliation', requireLocalAuditOperator, async (req, res) => {
  try {
    const tenantId = req.tenantId || req.user?.activeTenantId || 'buddhaji';
    const result = await auditNormalizedReconciliation(tenantId);
    res.json({
      success: true,
      data: result
    });
  } catch (err) {
    console.error('Normalized reconciliation error:', err);
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/audit/trace-single-order
 * End-to-end trace of a real order from raw source to final ledger row
 */
router.get('/trace-single-order', requireLocalAuditOperator, async (req, res) => {
  try {
    const tenantId = req.tenantId || req.user?.activeTenantId || 'buddhaji';
    const result = await traceSingleOrderEndToEnd(tenantId);
    res.json({
      success: true,
      data: result
    });
  } catch (err) {
    console.error('Trace single order error:', err);
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/audit/timezones
 * Returns discovered provider timezones and reporting timezone
 */
router.get('/timezones', requireLocalAuditOperator, async (req, res) => {
  try {
    const tenantId = req.tenantId || req.user?.activeTenantId || 'buddhaji';
    const timezones = await discoverProviderTimezones(tenantId);
    res.json({
      success: true,
      data: timezones
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/audit/shiprocket-snapshot
 * Specifically executes Step 3: Shiprocket Current Snapshot Parity
 */
router.get('/shiprocket-snapshot', requireLocalAuditOperator, async (req, res) => {
  try {
    const tenantId = req.tenantId || req.user?.activeTenantId || 'buddhaji';
    const result = await auditShiprocketCurrentSnapshot(tenantId);
    res.json({
      success: true,
      data: result
    });
  } catch (err) {
    console.error('Shiprocket snapshot audit error:', err);
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/audit/freshness
 * Returns complete provider freshness contract
 */
router.get('/freshness', async (req, res) => {
  try {
    const freshness = await getConnectorFreshnessContract(req.tenantId);
    res.json({
      success: true,
      data: freshness
    });
  } catch (err) {
    console.error('Freshness check error:', err);
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * POST /api/audit/refresh-now
 * Refreshes linked sources in the current workspace.
 */
router.post('/refresh-now', requireAuditEditor, async (req, res) => {
  try {
    const result = await syncActiveWindowIfNeeded(req.tenantId, { forceSync: true });
    const freshness = await getConnectorFreshnessContract(req.tenantId);
    res.json({
      success: true,
      data: {
        refreshedAt: new Date().toISOString(),
        ...result,
        freshness
      }
    });
  } catch (err) {
    console.error('Manual refresh error:', err);
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/audit/delivery-rates-forensics
 * Deep forensic audit across Neon Postgres database for delivery rates, S5000 trace, and table health.
 */
router.get('/delivery-rates-forensics', requireLocalAuditOperator, async (req, res) => {
  try {
    const { queryAllAsync, queryOneAsync } = await import('../db/database.js');
    const { normalizeSku } = await import('../services/costHistoryService.js');
    const { normalizeOrderKey } = await import('../services/productDeliveryRateService.js');
    const { resolveCanonicalPaymentMode } = await import('../services/canonicalFinancialEngine.js');

    const tenantId = req.tenantId || req.user?.activeTenantId || 'buddhaji';
    const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

    // 1. Table Integrity & Null Audit
    const nullTenantRow = await queryOneAsync(
      `SELECT 
        COUNT(*) as total_rows,
        SUM(CASE WHEN tenant_id IS NULL OR tenant_id = '' THEN 1 ELSE 0 END) as null_empty_tenant_count,
        SUM(CASE WHEN payment_mode IS NULL OR payment_mode = '' THEN 1 ELSE 0 END) as null_empty_mode_count
       FROM product_delivery_rates`
    ).catch(() => ({ total_rows: 0, null_empty_tenant_count: 0, null_empty_mode_count: 0 }));

    // 2. Duplicate Check in product_delivery_rates
    const duplicates = await queryAllAsync(
      `SELECT tenant_id, UPPER(sku) as sku, payment_mode, COUNT(*) as cnt
       FROM product_delivery_rates
       GROUP BY tenant_id, UPPER(sku), payment_mode
       HAVING COUNT(*) > 1`
    ).catch(() => []);

    // 3. Load authoritative product identities from products table, cost history, and Shopify orders
    const productsDb = await queryAllAsync(
      isPostgres
        ? `SELECT id, sku, name, landed_cogs, sourcing_cost, packaging_cost, product_gst_slab, meta_rules FROM products WHERE tenant_id = $1 OR tenant_id IS NULL`
        : `SELECT id, sku, name, landed_cogs, sourcing_cost, packaging_cost, product_gst_slab, meta_rules FROM products WHERE tenant_id = ? OR tenant_id IS NULL`,
      [tenantId]
    ).catch(() => []);

    const productMap = new Map();
    for (const p of productsDb) {
      const nSku = normalizeSku(p.sku);
      if (nSku) productMap.set(nSku, p);
    }

    const costHistDb = await queryAllAsync(
      isPostgres
        ? `SELECT id, sku, landed_cogs, sourcing_cost, packaging_cost, product_gst_slab, effective_from, note FROM product_cost_history WHERE tenant_id = $1 OR tenant_id IS NULL ORDER BY effective_from DESC`
        : `SELECT id, sku, landed_cogs, sourcing_cost, packaging_cost, product_gst_slab, effective_from, note FROM product_cost_history WHERE tenant_id = ? OR tenant_id IS NULL ORDER BY effective_from DESC`,
      [tenantId]
    ).catch(() => []);

    const shopifyOrders = await queryAllAsync(
      isPostgres
        ? `SELECT shopify_order_id, sku, product_name, date, quantity, total_gmv, payment_gateway, financial_status, fulfillment_status FROM shopify_orders WHERE tenant_id = $1 OR tenant_id IS NULL`
        : `SELECT shopify_order_id, sku, product_name, date, quantity, total_gmv, payment_gateway, financial_status, fulfillment_status FROM shopify_orders WHERE tenant_id = ? OR tenant_id IS NULL`,
      [tenantId]
    ).catch(err => {
      console.error('Audit shopify_orders query error:', err.message);
      return [];
    });

    const srLedgers = await queryAllAsync(
      isPostgres
        ? `SELECT order_id, channel_order_id, sku, status, raw_status, awb_code, payment_mode, order_date FROM shiprocket_ledger WHERE tenant_id = $1 OR tenant_id IS NULL`
        : `SELECT order_id, channel_order_id, sku, status, raw_status, awb_code, payment_mode, order_date FROM shiprocket_ledger WHERE tenant_id = ? OR tenant_id IS NULL`,
      [tenantId]
    ).catch(() => []);

    const orderSkusMap = new Map();
    const orderGatewayMap = new Map();
    const shopifyBySku = new Map();
    const shopifyTitlesBySku = new Map();

    for (const o of shopifyOrders) {
      const key = normalizeOrderKey(o.shopify_order_id);
      const nSku = normalizeSku(o.sku);
      if (!key) continue;

      if (!orderSkusMap.has(key)) orderSkusMap.set(key, new Set());
      if (nSku) orderSkusMap.get(key).add(nSku);

      if (o.payment_gateway && !orderGatewayMap.has(key)) {
        orderGatewayMap.set(key, o.payment_gateway);
      }

      if (nSku) {
        if (!shopifyBySku.has(nSku)) shopifyBySku.set(nSku, new Map());
        shopifyBySku.get(nSku).set(key, o);

        if (!shopifyTitlesBySku.has(nSku)) shopifyTitlesBySku.set(nSku, new Map());
        const tMap = shopifyTitlesBySku.get(nSku);
        const title = o.product_name || 'Unknown';
        tMap.set(title, (tMap.get(title) || 0) + 1);
      }
    }

    // Shiprocket order matching
    const srByOrderKey = new Map();
    for (const l of srLedgers) {
      const rawCh = normalizeOrderKey(l.channel_order_id);
      const rawOrd = normalizeOrderKey(l.order_id);
      const key = orderSkusMap.has(rawCh) ? rawCh : (orderSkusMap.has(rawOrd) ? rawOrd : (rawCh || rawOrd));
      if (!key) continue;

      if (!srByOrderKey.has(key)) srByOrderKey.set(key, []);
      srByOrderKey.get(key).push(l);
    }

    const targetSkus = ['S533', 'S256', 'S336', 'S429', 'S5000', 'S561'];
    const canonicalIdentities = {};
    const productForensics = {};

    for (const sku of targetSkus) {
      const dbProd = productMap.get(sku) || {};
      const tMap = shopifyTitlesBySku.get(sku) || new Map();
      const shopifyTitlesList = Array.from(tMap.entries()).map(([title, count]) => ({ title, count }));
      const primaryShopifyTitle = shopifyTitlesList.sort((a, b) => b.count - a.count)[0]?.title || dbProd.name || sku;

      canonicalIdentities[sku] = {
        sku,
        canonicalTitle: dbProd.name || primaryShopifyTitle,
        shopifyPrimaryTitle: primaryShopifyTitle,
        shopifyTitlesDistribution: shopifyTitlesList,
        landedCogs: dbProd.landed_cogs ?? null,
        sourcingCost: dbProd.sourcing_cost ?? null,
        packagingCost: dbProd.packaging_cost ?? 0,
        gstSlabPct: dbProd.product_gst_slab ? (dbProd.product_gst_slab * 100) : 5.0,
        metaRules: dbProd.meta_rules ? (typeof dbProd.meta_rules === 'string' ? JSON.parse(dbProd.meta_rules) : dbProd.meta_rules) : [],
        costHistoryVersions: costHistDb.filter(c => normalizeSku(c.sku) === sku)
      };

      const orderMap = shopifyBySku.get(sku) || new Map();
      const distinctOrders = Array.from(orderMap.values());

      let codPlaced = 0, prepPlaced = 0, unknownPlaced = 0;
      let matchedCount = 0;
      let codDelivered = 0, codRto = 0, codNdr = 0, codInTransit = 0, codAwaiting = 0, codOther = 0;
      let prepDelivered = 0, prepRto = 0, prepNdr = 0, prepInTransit = 0, prepAwaiting = 0, prepOther = 0;

      for (const o of distinctOrders) {
        const ordKey = normalizeOrderKey(o.shopify_order_id);
        const gw = o.payment_gateway || orderGatewayMap.get(ordKey) || '';
        const mode = resolveCanonicalPaymentMode('', gw);

        if (mode === 'Prepaid') prepPlaced++;
        else if (mode === 'COD') codPlaced++;
        else unknownPlaced++;

        const srShipments = srByOrderKey.get(ordKey) || [];
        if (srShipments.length > 0) {
          matchedCount++;
          let hasDelivered = false;
          let hasRto = false;
          let hasNdr = false;
          let hasInTransit = false;
          let hasAwaiting = false;

          for (const s of srShipments) {
            const st = String(s.status || s.raw_status || '').toUpperCase();
            if (st.includes('DELIVERED') && !st.includes('RTO')) hasDelivered = true;
            else if (st.includes('RTO') || st.includes('RETURN')) hasRto = true;
            else if (st.includes('NDR') || st.includes('UNDELIVERED')) hasNdr = true;
            else if (st.includes('TRANSIT') || st.includes('SHIPPED') || st.includes('PICK') || st.includes('MANIFEST')) hasInTransit = true;
            else if (st.includes('AWAITING') || st.includes('NEW')) hasAwaiting = true;
          }

          if (mode === 'Prepaid') {
            if (hasDelivered) prepDelivered++;
            else if (hasRto) prepRto++;
            else if (hasNdr) prepNdr++;
            else if (hasInTransit) prepInTransit++;
            else if (hasAwaiting) prepAwaiting++;
            else prepOther++;
          } else {
            if (hasDelivered) codDelivered++;
            else if (hasRto) codRto++;
            else if (hasNdr) codNdr++;
            else if (hasInTransit) codInTransit++;
            else if (hasAwaiting) codAwaiting++;
            else codOther++;
          }
        }
      }

      productForensics[sku] = {
        sku,
        productName: dbProd.name || primaryShopifyTitle,
        totalShopifyOrders: distinctOrders.length,
        matchedLogisticsOrders: matchedCount,
        unmatchedLogisticsOrders: distinctOrders.length - matchedCount,
        fulfillmentCoveragePct: distinctOrders.length > 0 ? Number(((matchedCount / distinctOrders.length) * 100).toFixed(1)) : 0,
        cod: {
          placed: codPlaced,
          delivered: codDelivered,
          finalRto: codRto,
          activeNdr: codNdr,
          inTransit: codInTransit,
          awaitingDispatch: codAwaiting,
          other: codOther,
          terminalClosed: codDelivered + codRto,
          mode: (codDelivered + codRto) >= 10 ? 'AUTO' : 'MANUAL',
          activeRate: (codDelivered + codRto) >= 10 
            ? Number((((codDelivered + (codNdr * 0.20)) / (codDelivered + codRto + codNdr)) * 100).toFixed(1))
            : 50.0
        },
        prepaid: {
          placed: prepPlaced,
          delivered: prepDelivered,
          finalRto: prepRto,
          activeNdr: prepNdr,
          inTransit: prepInTransit,
          awaitingDispatch: prepAwaiting,
          other: prepOther,
          terminalClosed: prepDelivered + prepRto,
          mode: (prepDelivered + prepRto) >= 10 ? 'AUTO' : 'MANUAL',
          activeRate: (prepDelivered + prepRto) >= 10 
            ? Number((((prepDelivered + (prepNdr * 0.20)) / (prepDelivered + prepRto + prepNdr)) * 100).toFixed(1))
            : 100.0
        },
        unknown: {
          placed: unknownPlaced
        }
      };
    }

    // 5. Deep forensic breakdown of S5000 (154 Shopify orders vs 40 Shiprocket matched)
    const s5000Orders = Array.from((shopifyBySku.get('S5000') || new Map()).values());
    const s5000Matched = [];
    const s5000Unmatched = [];

    for (const o of s5000Orders) {
      const ordKey = normalizeOrderKey(o.shopify_order_id);
      const srMatches = srByOrderKey.get(ordKey) || [];
      const item = {
        shopifyOrderId: o.shopify_order_id,
        date: o.date,
        paymentGateway: o.payment_gateway,
        financialStatus: o.financial_status || 'paid',
        fulfillmentStatus: o.fulfillment_status || 'unfulfilled',
        cancelReason: o.cancel_reason || null,
        totalGmv: o.total_gmv,
        matchedCount: srMatches.length,
        shiprocketStatuses: srMatches.map(s => s.status || s.raw_status)
      };
      if (srMatches.length > 0) s5000Matched.push(item);
      else s5000Unmatched.push(item);
    }

    // Categorize the 114 unmatched orders
    const s5000UnmatchedBreakdown = {
      cancelledOrRefunded: s5000Unmatched.filter(o => o.cancelReason || o.financialStatus === 'voided' || o.financialStatus === 'refunded').length,
      unfulfilledPendingFulfillment: s5000Unmatched.filter(o => !o.cancelReason && (!o.fulfillmentStatus || o.fulfillmentStatus === 'unfulfilled' || o.fulfillmentStatus === 'null')).length,
      fulfilledOutsideShiprocket: s5000Unmatched.filter(o => !o.cancelReason && o.fulfillmentStatus === 'fulfilled').length,
      other: s5000Unmatched.filter(o => !o.cancelReason && o.fulfillmentStatus !== 'fulfilled' && o.fulfillmentStatus !== 'unfulfilled' && o.financialStatus !== 'voided' && o.financialStatus !== 'refunded').length
    };

    // 6. Deep forensic trace of S429 Prepaid 37 closed orders (5 Delivered, 32 Final RTO)
    const s429Orders = Array.from((shopifyBySku.get('S429') || new Map()).values());
    const s429PrepaidClosedOrders = [];

    for (const o of s429Orders) {
      const ordKey = normalizeOrderKey(o.shopify_order_id);
      const gw = o.payment_gateway || orderGatewayMap.get(ordKey) || '';
      const mode = resolveCanonicalPaymentMode('', gw);
      if (mode !== 'Prepaid') continue;

      const srMatches = srByOrderKey.get(ordKey) || [];
      if (srMatches.length === 0) continue;

      let hasDelivered = false;
      let hasRto = false;
      let matchedAwbs = [];

      for (const s of srMatches) {
        const st = String(s.status || s.raw_status || '').toUpperCase();
        if (s.awb_code) matchedAwbs.push(s.awb_code);
        if (st.includes('DELIVERED') && !st.includes('RTO')) hasDelivered = true;
        else if (st.includes('RTO') || st.includes('RETURN')) hasRto = true;
      }

      if (hasDelivered || hasRto) {
        s429PrepaidClosedOrders.push({
          shopifyOrderId: o.shopify_order_id,
          date: o.date,
          totalGmv: o.total_gmv,
          paymentGateway: gw,
          terminalOutcome: hasDelivered ? 'DELIVERED' : 'FINAL_RTO',
          awbCodes: matchedAwbs,
          srStatuses: srMatches.map(s => s.status || s.raw_status)
        });
      }
    }

    res.json({
      success: true,
      data: {
        tableIntegrity: {
          nullTenantRow,
          duplicatesCount: duplicates.length,
          duplicates
        },
        canonicalIdentities,
        productForensics,
        s5000Trace: {
          totalShopifyOrders: s5000Orders.length,
          matchedShiprocketCount: s5000Matched.length,
          unmatchedCount: s5000Unmatched.length,
          unmatchedBreakdown: {
            ...s5000UnmatchedBreakdown,
            totalSum: s5000UnmatchedBreakdown.cancelledOrRefunded + s5000UnmatchedBreakdown.unfulfilledPendingFulfillment + s5000UnmatchedBreakdown.fulfilledOutsideShiprocket + s5000UnmatchedBreakdown.other
          },
          sampleUnmatched: s5000Unmatched.slice(0, 10)
        },
        s429PrepaidTrace: {
          totalPrepaidClosedOrders: s429PrepaidClosedOrders.length,
          deliveredCount: s429PrepaidClosedOrders.filter(o => o.terminalOutcome === 'DELIVERED').length,
          finalRtoCount: s429PrepaidClosedOrders.filter(o => o.terminalOutcome === 'FINAL_RTO').length,
          deliveryRatePct: s429PrepaidClosedOrders.length > 0 
            ? Number(((s429PrepaidClosedOrders.filter(o => o.terminalOutcome === 'DELIVERED').length / s429PrepaidClosedOrders.length) * 100).toFixed(1))
            : 0,
          orders: s429PrepaidClosedOrders
        }
      }
    });
  } catch (err) {
    console.error('Forensics audit error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/audit/shiprocket-forensics
 * Deep forensic audit across Shiprocket ledger records, charge categories, and candidate metrics.
 */
router.get('/shiprocket-forensics', requireLocalAuditOperator, async (req, res) => {
  try {
    const { queryAllAsync } = await import('../db/database.js');
    const tenantId = req.tenantId || req.user?.activeTenantId || 'buddhaji';
    const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

    const rows = await queryAllAsync(
      isPostgres
        ? `SELECT * FROM shiprocket_ledger WHERE tenant_id = $1 OR tenant_id IS NULL ORDER BY order_date ASC`
        : `SELECT * FROM shiprocket_ledger WHERE tenant_id = ? OR tenant_id IS NULL ORDER BY order_date ASC`,
      [tenantId]
    );

    const shopifyRows = await queryAllAsync(
      isPostgres
        ? `SELECT * FROM shopify_orders WHERE tenant_id = $1 OR tenant_id IS NULL`
        : `SELECT * FROM shopify_orders WHERE tenant_id = ? OR tenant_id IS NULL`,
      [tenantId]
    );

    let totalForward = 0;
    let totalRto = 0;
    let totalCod = 0;
    let totalGst = 0;
    let totalWeight = 0;
    let totalDeductions = 0;

    const distinctAwbs = new Set();
    const distinctOrderIds = new Set();
    const distinctSkus = new Set();
    const distinctCouriers = new Set();

    const statusCounts = {};
    const statusCharges = {};
    const dateCounts = {};
    const dateCharges = {};

    for (const r of rows) {
      const fwd = Number(r.forward_freight || 0);
      const rto = Number(r.rto_freight || 0);
      const cod = Number(r.cod_charges || 0);
      const gst = Number(r.gst_deducted || 0);
      const weight = Number(r.weight_discrepancy || 0);
      const tot = Number(r.total_deductions || 0);

      totalForward += fwd;
      totalRto += rto;
      totalCod += cod;
      totalGst += gst;
      totalWeight += weight;
      totalDeductions += tot;

      if (r.awb_code) distinctAwbs.add(r.awb_code);
      if (r.order_id) distinctOrderIds.add(r.order_id);
      if (r.sku) distinctSkus.add(r.sku);
      if (r.courier_name) distinctCouriers.add(r.courier_name);

      const st = (r.status || 'UNKNOWN').toUpperCase();
      statusCounts[st] = (statusCounts[st] || 0) + 1;
      if (!statusCharges[st]) statusCharges[st] = { forward: 0, rto: 0, cod: 0, gst: 0, weight: 0, total: 0 };
      statusCharges[st].forward += fwd;
      statusCharges[st].rto += rto;
      statusCharges[st].cod += cod;
      statusCharges[st].gst += gst;
      statusCharges[st].weight += weight;
      statusCharges[st].total += tot;

      const d = r.order_date || 'UNKNOWN';
      dateCounts[d] = (dateCounts[d] || 0) + 1;
      dateCharges[d] = (dateCharges[d] || 0) + tot;
    }

    const nAwbs = distinctAwbs.size || rows.length;
    const nRows = rows.length;
    const nShopify = shopifyRows.length;
    const nOrders = distinctOrderIds.size;

    const candidates = {
      forward_only_per_awb: Number((totalForward / nAwbs).toFixed(2)),
      forward_cod_per_awb: Number(((totalForward + totalCod) / nAwbs).toFixed(2)),
      pre_tax_base_per_awb: Number(((totalForward + totalCod + totalRto + totalWeight) / nAwbs).toFixed(2)),
      forward_cod_rto_per_awb: Number(((totalForward + totalCod + totalRto) / nAwbs).toFixed(2)),
      forward_gst_per_awb: Number(((totalForward + (totalForward * 0.18)) / nAwbs).toFixed(2)),
      full_total_deductions_per_awb: Number((totalDeductions / nAwbs).toFixed(2)),
      total_deductions_excl_weight_per_awb: Number(((totalDeductions - totalWeight) / nAwbs).toFixed(2)),
      full_total_deductions_per_row: Number((totalDeductions / nRows).toFixed(2)),
      full_total_deductions_per_order_id: Number((totalDeductions / nOrders).toFixed(2)),
      full_total_deductions_per_shopify_order: nShopify > 0 ? Number((totalDeductions / nShopify).toFixed(2)) : null,
      forward_only_per_row: Number((totalForward / nRows).toFixed(2)),
      total_minus_gst_per_awb: Number(((totalDeductions - totalGst) / nAwbs).toFixed(2)),
      total_minus_gst_per_row: Number(((totalDeductions - totalGst) / nRows).toFixed(2))
    };

    res.json({
      success: true,
      database: isPostgres ? 'PostgreSQL (Neon)' : 'SQLite',
      counts: {
        totalRows: nRows,
        distinctAwbs: nAwbs,
        distinctOrderIds: nOrders,
        distinctSkus: distinctSkus.size,
        distinctCouriers: distinctCouriers.size,
        shopifyOrders: nShopify
      },
      sums: {
        totalForward: Number(totalForward.toFixed(2)),
        totalRto: Number(totalRto.toFixed(2)),
        totalCod: Number(totalCod.toFixed(2)),
        totalGst: Number(totalGst.toFixed(2)),
        totalWeight: Number(totalWeight.toFixed(2)),
        totalDeductions: Number(totalDeductions.toFixed(2)),
        courierGstRatio: totalDeductions > 0 ? Number((totalGst / totalDeductions).toFixed(4)) : 0.1525
      },
      candidateAverages: candidates,
      statusBreakdown: {
        counts: statusCounts,
        charges: statusCharges
      },
      dateBreakdown: {
        counts: dateCounts,
        charges: dateCharges
      }
    });
  } catch (err) {
    console.error('Shiprocket forensics error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;


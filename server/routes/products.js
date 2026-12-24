import express from 'express';
import { requireWorkspaceEditor } from '../middleware/auth.js';
import { isFulfillmentReport } from '../services/fulfillmentReadService.js';
import { getProviderDeliveryRates, getProviderDeliveryHistory } from '../services/providerDeliveryRateService.js';
import { queryAllAsync, queryOneAsync, executeAsync } from '../db/database.js';
import { getCostHistory, addCostVersion, previewCostVersionImpact, getAllCostHistoryGrouped, withCurrentCosts } from '../services/costHistoryService.js';
import { 
  getAllProductDeliveryRates, 
  setManualProductDeliveryRate,
  updateActiveNdrAssumption,
  getAutoNdrRecoveryStats,
  setManualNdrOverride,
  clearManualNdrOverride,
  backfillHistoricalMonthlyCohorts,
  setAutoOverride,
  revertToAuto,
  revertToFallback,
  bulkSetDeliveryRates,
  bulkRevertToAuto,
  getMonthlyCohortHistory,
  evaluateMonthlyCohorts
} from '../services/productDeliveryRateService.js';

const router = express.Router();

function getTenantId(req) {
  const tenantId = req.tenantId || req.user?.activeTenantId || req.user?.tenantId;
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant workspace context could not be resolved from authenticated memberships.');
  }
  return String(tenantId).trim();
}

function getUpdatedBy(req) {
  return req.user?.email || req.user?.name || req.user?.id || 'operator';
}

// GET all product delivery rates (Canonical Product Delivery Rate Engine)
router.get('/delivery-rates', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { dateFrom, dateTo, startDate, endDate, preset, includeToday, provider, productId, paymentMode } = req.query;
    if (provider && !isFulfillmentReport(provider)) return res.status(400).json({ success: false, error: 'Unsupported delivery source.' });
    if (provider) {
      const scoped = await getProviderDeliveryRates({ tenantId, provider, dateFrom, dateTo, startDate, endDate, preset, includeToday, productId, paymentMode });
      if (!scoped.legacy) return res.json({ success: true, data: scoped });
    }
    const data = await getAllProductDeliveryRates({ 
      tenantId, 
      dateFrom: dateFrom || startDate, 
      dateTo: dateTo || endDate, 
      startDate: startDate || dateFrom, 
      endDate: endDate || dateTo, 
      preset, 
      includeToday 
    });
    res.json({ success: true, data });
  } catch (err) {
    console.error('Error fetching product delivery rates:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST update manual delivery rate for a SKU and paymentMode
router.post('/delivery-rates/manual', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const updatedBy = getUpdatedBy(req);
    const { sku, paymentMode = 'COD', manualDeliveryRate, notes, overrideEnabled = false } = req.body;
    if (!sku) {
      return res.status(400).json({ success: false, error: 'Product SKU is required' });
    }
    const result = await setManualProductDeliveryRate({
      tenantId,
      sku,
      paymentMode,
      manualDeliveryRate,
      notes,
      updatedBy,
      overrideEnabled
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error setting manual delivery rate:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST set manual override on an AUTO-qualified product
router.post('/delivery-rates/override', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const updatedBy = getUpdatedBy(req);
    const { sku, paymentMode = 'COD', overrideRate, notes } = req.body;
    if (!sku) {
      return res.status(400).json({ success: false, error: 'Product SKU is required' });
    }
    if (overrideRate === undefined || overrideRate === null || isNaN(parseFloat(overrideRate))) {
      return res.status(400).json({ success: false, error: 'Valid overrideRate between 0 and 100 is required' });
    }
    const result = await setAutoOverride({
      tenantId,
      sku,
      paymentMode,
      overrideRate: parseFloat(overrideRate),
      notes,
      updatedBy
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error setting auto override:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST revert an overridden AUTO product back to system automatic calculation
router.post('/delivery-rates/revert-auto', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const updatedBy = getUpdatedBy(req);
    const { sku, paymentMode = 'COD' } = req.body;
    if (!sku) {
      return res.status(400).json({ success: false, error: 'Product SKU is required' });
    }
    const result = await revertToAuto({
      tenantId,
      sku,
      paymentMode,
      updatedBy
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error reverting to auto:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST revert a configured manual rate on a FALLBACK product back to default tenant fallback
router.post('/delivery-rates/revert-fallback', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const updatedBy = getUpdatedBy(req);
    const { sku, paymentMode = 'COD' } = req.body;
    if (!sku) {
      return res.status(400).json({ success: false, error: 'Product SKU is required' });
    }
    const result = await revertToFallback({
      tenantId,
      sku,
      paymentMode,
      updatedBy
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error reverting to fallback:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST bulk apply manual rates or overrides to multiple SKUs
router.post('/delivery-rates/bulk-manual', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const updatedBy = getUpdatedBy(req);
    const { skus = [], paymentMode = 'COD', rate, codRate, prepaidRate, notes } = req.body;
    if (!Array.isArray(skus) || skus.length === 0) {
      return res.status(400).json({ success: false, error: 'skus array is required' });
    }
    const result = await bulkSetDeliveryRates({
      tenantId,
      skus,
      paymentMode,
      rate,
      codRate,
      prepaidRate,
      notes,
      updatedBy
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error in bulk delivery rates:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST bulk revert selected SKUs to system AUTO calculation
router.post('/delivery-rates/bulk-revert-auto', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const updatedBy = getUpdatedBy(req);
    const { skus = [], paymentMode = 'BOTH' } = req.body;
    if (!Array.isArray(skus) || skus.length === 0) {
      return res.status(400).json({ success: false, error: 'skus array is required' });
    }
    const result = await bulkRevertToAuto({
      tenantId,
      skus,
      paymentMode,
      updatedBy
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error in bulk revert to auto:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST update centralized Active NDR recovery assumption
router.post('/delivery-rates/ndr-assumption', requireWorkspaceEditor, async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { rate } = req.body;
    if (rate === undefined || rate === null) {
      return res.status(400).json({ success: false, error: 'Active NDR recovery rate is required' });
    }
    const result = await updateActiveNdrAssumption({ tenantId, rate });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error updating NDR assumption:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET monthly delivery rate history (Portfolio & SKU level cohorts)
router.get('/delivery-rates/monthly-history', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { sku, provider, productId, paymentMode } = req.query;
    if (provider && !isFulfillmentReport(provider)) return res.status(400).json({ success: false, error: 'Unsupported delivery source.' });
    if (provider) {
      const scoped = await getProviderDeliveryHistory({ tenantId, provider, sku, productId, paymentMode });
      if (!scoped.legacy) return res.json({ success: true, data: scoped });
    }
    const data = await getMonthlyCohortHistory({ tenantId, sku });
    res.json({ success: true, data });
  } catch (err) {
    console.error('Error fetching monthly delivery rate history:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET active NDR recovery statistics and configuration
router.get('/delivery-rates/ndr-recovery', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { provider } = req.query;
    if (provider && !isFulfillmentReport(provider)) return res.status(400).json({ success: false, error: 'Unsupported delivery source.' });
    if (provider) {
      const scoped = await getProviderDeliveryRates({ ...req.query, tenantId, provider });
      if (!scoped.legacy) return res.json({ success: true, data: { ...scoped.ndrStats, coverage: scoped.coverage } });
    }
    const data = await getAutoNdrRecoveryStats(tenantId, req.query);
    res.json({ success: true, data });
  } catch (err) {
    console.error('Error fetching NDR recovery stats:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST set manual NDR recovery override
router.post('/delivery-rates/ndr-recovery/override', requireWorkspaceEditor, async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { rate } = req.body;
    const data = await setManualNdrOverride({ tenantId, rate });
    res.json({ success: true, data });
  } catch (err) {
    console.error('Error setting manual NDR recovery override:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST reset to system-calculated AUTO NDR recovery
router.post('/delivery-rates/ndr-recovery/use-auto', requireWorkspaceEditor, async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const data = await clearManualNdrOverride({ tenantId });
    res.json({ success: true, data });
  } catch (err) {
    console.error('Error resetting NDR recovery to AUTO:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST trigger historical monthly cohorts backfill
router.post('/delivery-rates/backfill-monthly', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const data = await backfillHistoricalMonthlyCohorts({ tenantId });
    res.json({ success: true, data });
  } catch (err) {
    console.error('Error backfilling monthly cohorts:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST manually trigger monthly cohort freeze / evaluation
router.post('/delivery-rates/freeze-cohorts', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const data = await evaluateMonthlyCohorts({ tenantId, autoFreeze: true });
    res.json({ success: true, data });
  } catch (err) {
    console.error('Error evaluating monthly cohorts:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// gst_percent is always a percentage, so 1 means 1%. The older slab field also accepts a fraction such as 0.05.
const gstFraction = (value, isPercent) => isPercent || value > 1 ? Number((value / 100).toFixed(4)) : value;

// GET all products — supports ?status=active|archived|all (default: all for backward compat)
router.get('/', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { status } = req.query;

    let products;
    if (status && status !== 'all') {
      // Filter by explicit status
      products = await queryAllAsync(
        'SELECT * FROM products WHERE tenant_id = ? AND status = ? ORDER BY name ASC',
        [tenantId, status]
      );
    } else {
      // Return all (legacy behavior) — frontend handles filtering
      products = await queryAllAsync(
        'SELECT * FROM products WHERE tenant_id = ? ORDER BY name ASC',
        [tenantId]
      );
    }

    const costHistory = await getAllCostHistoryGrouped(tenantId);
    products = products.map(product => withCurrentCosts(product, costHistory));

    // Compute catalog metadata for accurate UI metrics
    // Active = status is 'active' OR status column doesn't exist yet (migrating rows)
    const activeProducts = products.filter(p => !p.status || p.status === 'active');
    // Count distinct Shopify products vs variants/SKUs
    const distinctShopifyProducts = new Set(activeProducts.map(p => p.shopify_product_id).filter(Boolean));
    const activeProductCount = distinctShopifyProducts.size || activeProducts.length;
    const activeSkuCount = activeProducts.length;

    const configuredCount = activeProducts.filter(p => p.landed_cogs !== null && p.product_gst_slab !== null).length;

    res.json({
      success: true,
      data: products,
      meta: {
        totalRows: products.length,
        activeProductCount,
        activeSkuCount,
        configuredCount,
        requiresAttentionCount: activeSkuCount - configuredCount
      }
    });
  } catch (err) {
    console.error('Error fetching products:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// CREATE new product
router.post('/', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { name, sku, sourcing_cost, cod_price, prepaid_price, cod_del_rate, prepaid_del_rate } = req.body;
    if (!name || !sku) {
      return res.status(400).json({ success: false, error: 'Product name and SKU are required' });
    }

    const id = 'prod_' + sku.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const existing = await queryOneAsync('SELECT id FROM products WHERE sku = ? AND tenant_id = ?', [sku, tenantId]);
    if (existing) {
      return res.status(400).json({ success: false, error: 'Product with this SKU already exists' });
    }

    await executeAsync(
      `INSERT INTO products (id, name, sku, sourcing_cost, cod_price, prepaid_price, cod_del_rate, prepaid_del_rate, tenant_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        name,
        sku.toUpperCase(),
        Number(sourcing_cost) || 0,
        Number(cod_price) || 0,
        Number(prepaid_price) || 0,
        Number(cod_del_rate) || 70,
        Number(prepaid_del_rate) || 100,
        tenantId,
        new Date().toISOString()
      ]
    );

    const created = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    res.json({ success: true, data: created });
  } catch (err) {
    console.error('Error creating product:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// UPDATE product
router.put('/:id', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;
    const { 
      name, 
      sku, 
      sourcing_cost, 
      packaging_cost,
      landed_cogs,
      cod_price, 
      prepaid_price, 
      cod_del_rate, 
      prepaid_del_rate,
      product_gst_slab,
      pg_fee_rate,
      magic_checkout_fee_rate,
      meta_rules
    } = req.body;

    const existing = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }

    const updatedName = name !== undefined ? name : existing.name;
    const updatedSku = sku !== undefined ? sku.toUpperCase() : existing.sku;
    const updatedSourcingCost = sourcing_cost !== undefined ? (sourcing_cost === null ? null : Number(sourcing_cost)) : existing.sourcing_cost;
    const updatedPackagingCost = packaging_cost !== undefined ? (packaging_cost === null ? null : Number(packaging_cost)) : existing.packaging_cost;
    const updatedLandedCogs = landed_cogs !== undefined ? (landed_cogs === null ? null : Number(landed_cogs)) : existing.landed_cogs;
    const updatedCodPrice = cod_price !== undefined ? Number(cod_price) : existing.cod_price;
    const updatedPrepaidPrice = prepaid_price !== undefined ? Number(prepaid_price) : existing.prepaid_price;
    const updatedCodDelRate = cod_del_rate !== undefined ? Number(cod_del_rate) : existing.cod_del_rate;
    const updatedPrepaidDelRate = prepaid_del_rate !== undefined ? Number(prepaid_del_rate) : existing.prepaid_del_rate;
    const updatedProductGstSlab = product_gst_slab !== undefined ? (product_gst_slab === null ? null : Number(product_gst_slab)) : existing.product_gst_slab;
    const updatedPgFeeRate = pg_fee_rate !== undefined ? Number(pg_fee_rate) : existing.pg_fee_rate;
    const updatedMagicCheckoutFeeRate = magic_checkout_fee_rate !== undefined ? Number(magic_checkout_fee_rate) : existing.magic_checkout_fee_rate;
    const updatedMetaRules = meta_rules !== undefined ? (typeof meta_rules === 'string' ? meta_rules : JSON.stringify(meta_rules)) : existing.meta_rules;

    await executeAsync(
      `UPDATE products 
       SET name = ?, sku = ?, sourcing_cost = ?, packaging_cost = ?, landed_cogs = ?, cod_price = ?, prepaid_price = ?, cod_del_rate = ?, prepaid_del_rate = ?, product_gst_slab = ?, pg_fee_rate = ?, magic_checkout_fee_rate = ?, meta_rules = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        updatedName,
        updatedSku,
        updatedSourcingCost,
        updatedPackagingCost,
        updatedLandedCogs,
        updatedCodPrice,
        updatedPrepaidPrice,
        updatedCodDelRate,
        updatedPrepaidDelRate,
        updatedProductGstSlab,
        updatedPgFeeRate,
        updatedMagicCheckoutFeeRate,
        updatedMetaRules,
        id,
        tenantId
      ]
    );

    const updated = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Error updating product:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET cost history for a product or SKU
router.get('/:id/cost-history', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;
    const history = await getCostHistory(id, tenantId);
    res.json({ success: true, data: history });
  } catch (err) {
    console.error('Error fetching cost history:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST preview cost version impact (e.g. backdated change)
router.post('/cost-version/preview', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { sku, productId, effectiveFrom, effectiveTo } = req.body;
    if (!sku && !productId) {
      return res.status(400).json({ success: false, error: 'SKU or productId is required' });
    }
    if (!effectiveFrom) {
      return res.status(400).json({ success: false, error: 'effectiveFrom is required' });
    }
    const impact = await previewCostVersionImpact({ sku, productId, effectiveFrom, effectiveTo, tenantId });
    res.json({ success: true, data: impact });
  } catch (err) {
    console.error('Error previewing cost version impact:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST add/update cost version and economics for a product
router.post('/:id/cost-version', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;
    const { 
      landed_cogs, 
      landedCogs, 
      sourcing_cost, 
      sourcingCost, 
      product_gst_slab, 
      productGstSlab,
      gst_percent, 
      gstPercent,
      packaging_cost,
      packagingCost,
      effective_from, 
      effectiveFrom: effFromCamel,
      note, 
      source_reference 
    } = req.body;

    let prod = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    if (!prod) {
      prod = await queryOneAsync('SELECT * FROM products WHERE (variant_id = ? OR id = ?) AND tenant_id = ?', [id, `prod_var_${id}`, tenantId]);
    }
    if (!prod) {
      prod = await queryOneAsync('SELECT * FROM products WHERE UPPER(sku) = UPPER(?) AND tenant_id = ?', [id, tenantId]);
    }
    if (!prod) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }

    const rawCogs = landed_cogs !== undefined ? landed_cogs : landedCogs;
    let cogsNum = null;
    if (rawCogs !== undefined && rawCogs !== null && rawCogs !== '') {
      cogsNum = parseFloat(rawCogs);
      if (isNaN(cogsNum) || cogsNum < 0) {
        return res.status(400).json({ success: false, error: 'Landed COGS must be a non-negative number' });
      }
    }

    const rawSrcCost = sourcing_cost !== undefined ? sourcing_cost : sourcingCost;
    let srcCostNum = cogsNum;
    if (rawSrcCost !== undefined && rawSrcCost !== null && rawSrcCost !== '') {
      const parsedSrc = parseFloat(rawSrcCost);
      if (!isNaN(parsedSrc) && parsedSrc >= 0) {
        srcCostNum = parsedSrc;
      }
    }

    // Handle Packaging Cost
    let pkgCostNum = undefined;
    const rawPkgCost = packaging_cost !== undefined ? packaging_cost : packagingCost;
    if (rawPkgCost !== undefined) {
      if (rawPkgCost === null || rawPkgCost === '') {
        pkgCostNum = null;
      } else {
        const parsedPkg = parseFloat(rawPkgCost);
        if (isNaN(parsedPkg) || parsedPkg < 0) {
          return res.status(400).json({ success: false, error: 'Packaging Cost must be a non-negative number' });
        }
        pkgCostNum = parsedPkg;
      }
    }

    // Handle GST input: supports human percent (e.g. 5, 18, 12, 0) or decimal (0.05, 0.18, 0.12, 0.0)
    let gstNum = undefined;
    const rawGst = gst_percent !== undefined ? gst_percent : (
      gstPercent !== undefined ? gstPercent : (
        product_gst_slab !== undefined ? product_gst_slab : productGstSlab
      )
    );

    if (rawGst !== undefined) {
      if (rawGst === null || rawGst === '') {
        gstNum = null;
      } else {
        const parsed = parseFloat(rawGst);
        if (isNaN(parsed) || parsed < 0 || parsed > 100) {
          return res.status(400).json({ success: false, error: 'GST Rate must be between 0% and 100%' });
        }
        // Convert human percentage (e.g. 5 -> 0.05, 18 -> 0.18) or preserve 0/decimal
        gstNum = gstFraction(parsed, gst_percent !== undefined || gstPercent !== undefined);
      }
    }

    const effectiveFrom = effective_from || effFromCamel || new Date().toISOString();

    const costResult = await addCostVersion({
      productId: prod.id,
      sku: prod.sku,
      landedCogs: cogsNum,
      sourcingCost: srcCostNum,
      productGstSlab: gstNum,
      packagingCost: pkgCostNum,
      effectiveFrom,
      note: note || '',
      sourceReference: source_reference || 'MANUAL_BUSINESS_CONFIG',
      tenantId
    });

    const updated = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', [prod.id, tenantId]);
    res.json({ 
      success: true, 
      data: {
        product: updated,
        costVersion: costResult
      } 
    });
  } catch (err) {
    console.error('Error saving cost version:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST bulk add cost versions
router.post('/bulk-cost-version', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { productIds = [], landed_cogs, sourcing_cost, packaging_cost, effective_from, note, product_gst_slab, gst_percent } = req.body;
    if (!productIds || productIds.length === 0) {
      return res.status(400).json({ success: false, error: 'productIds array is required' });
    }

    const effectiveFrom = effective_from || new Date().toISOString();
    const results = [];

    // Parse GST for bulk
    let gstNum = undefined;
    const rawGst = gst_percent !== undefined ? gst_percent : product_gst_slab;
    if (rawGst !== undefined && rawGst !== null && rawGst !== '') {
      const parsed = parseFloat(rawGst);
      if (!isNaN(parsed) && parsed >= 0 && parsed <= 100) {
        gstNum = gstFraction(parsed, gst_percent !== undefined);
      }
    }

    // Parse packaging cost for bulk
    let pkgCostNum = undefined;
    if (packaging_cost !== undefined && packaging_cost !== null && packaging_cost !== '') {
      const parsedPkg = parseFloat(packaging_cost);
      if (!isNaN(parsedPkg) && parsedPkg >= 0) {
        pkgCostNum = parsedPkg;
      }
    }

    for (const pid of productIds) {
      const prod = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', [pid, tenantId]);
      if (!prod) continue;

      const cogsVal = (landed_cogs !== undefined && landed_cogs !== null && landed_cogs !== '') ? parseFloat(landed_cogs) : null;
      const srcVal = (sourcing_cost !== undefined && sourcing_cost !== null && sourcing_cost !== '') ? parseFloat(sourcing_cost) : cogsVal;

      const res = await addCostVersion({
        productId: prod.id,
        sku: prod.sku,
        landedCogs: cogsVal,
        sourcingCost: srcVal,
        productGstSlab: gstNum,
        packagingCost: pkgCostNum,
        effectiveFrom,
        note: note || 'Bulk updated cost version',
        sourceReference: 'BULK_UPDATE',
        tenantId
      });
      results.push(res);
    }

    res.json({ success: true, data: { updatedCount: results.length, details: results } });
  } catch (err) {
    console.error('Error in bulk cost versioning:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE product
router.delete('/:id', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;
    await executeAsync('DELETE FROM products WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    res.json({ success: true, message: 'Product deleted' });
  } catch (err) {
    console.error('Error deleting product:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

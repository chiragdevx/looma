import express from 'express';
import { 
  runAttributionEngine, 
  getAttributedSpend, 
  testMetaConnection,
  syncLiveMetaInsights 
} from '../services/metaAdsService.js';
import { queryAllAsync, queryOneAsync, executeAsync } from '../db/database.js';

const router = express.Router();

// Test Live Connection to Meta Marketing API
router.post('/test-connection', async (req, res) => {
  try {
    const { adAccountId, accessToken } = req.body || {};
    const result = await testMetaConnection({ adAccountId, accessToken });
    res.json({ success: true, data: result });
  } catch (err) {
    res.json({
      success: true,
      data: {
        connected: false,
        source: 'meta_marketing',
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

// Live Synchronize Insights from Meta Marketing API
router.post('/sync-insights', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { adAccountId, accessToken, dateFrom, dateTo, preset } = req.body || {};
    const result = await syncLiveMetaInsights({ tenantId, adAccountId, accessToken, dateFrom, dateTo, preset });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Attribution Rules with comprehensive product details (images, SKU, status, variants)
router.get('/rules', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const products = await queryAllAsync(
      `SELECT id, name, sku, status, image_url, featured_image_url, prepaid_price, cod_price, meta_rules,
              shopify_product_id, shopify_variant_id, variant_title
       FROM products 
       WHERE tenant_id = ? 
       ORDER BY name ASC, variant_title ASC`,
      [tenantId]
    );

    const flattenedRules = [];
    const productList = products.map(p => {
      let pRules = [];
      try {
        pRules = JSON.parse(p.meta_rules || '[]');
      } catch (e) {
        pRules = [];
      }
      pRules.forEach((r, idx) => {
        const ruleScope = r.scope || r.field || 'campaign_name';
        const ruleCondition = r.condition || r.operator || 'CONTAINS';
        const rulePattern = r.pattern || r.value || '';
        flattenedRules.push({
          productId: p.id,
          productTitle: p.name,
          sku: p.sku,
          variant_title: p.variant_title,
          shopify_product_id: p.shopify_product_id,
          shopify_variant_id: p.shopify_variant_id,
          imageUrl: p.featured_image_url || p.image_url || null,
          price: Number(p.prepaid_price || p.cod_price || 0),
          ruleIndex: idx,
          scope: ruleScope,
          field: ruleScope,
          condition: ruleCondition,
          operator: ruleCondition,
          pattern: rulePattern,
          value: rulePattern
        });
      });

      return {
        id: p.id,
        productId: p.id,
        title: p.name,
        name: p.name,
        productName: p.name,
        sku: p.sku,
        variant_title: p.variant_title,
        shopify_product_id: p.shopify_product_id,
        shopify_variant_id: p.shopify_variant_id,
        status: p.status || 'active',
        imageUrl: p.featured_image_url || p.image_url || null,
        featured_image_url: p.featured_image_url || null,
        price: Number(p.prepaid_price || p.cod_price || 0),
        rules: pRules
      };
    });

    res.json({
      success: true,
      count: flattenedRules.length,
      rules: flattenedRules,
      products: productList,
      data: productList
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Distinct Meta Entities (Campaigns, Ad Sets, and Ads) for rule selection & autocomplete
router.get('/entities', async (req, res) => {
  try {
    const tenantId = getTenantId(req);

    const [campaignRows, adsetRows, adRows] = await Promise.all([
      queryAllAsync(`
        SELECT 
          campaign_name as name,
          COALESCE(campaign_id, '') as id,
          SUM(spend_base) as spend,
          SUM(purchases) as purchases,
          COUNT(DISTINCT adset_id) as adset_count,
          COUNT(DISTINCT ad_id) as ad_count
        FROM meta_insights 
        WHERE tenant_id = ? AND campaign_name IS NOT NULL AND TRIM(campaign_name) != '' AND campaign_name != 'Campaign'
        GROUP BY campaign_name, COALESCE(campaign_id, '')
        ORDER BY spend DESC
      `, [tenantId]),

      queryAllAsync(`
        SELECT 
          adset_name as name,
          COALESCE(adset_id, '') as id,
          campaign_name,
          SUM(spend_base) as spend,
          SUM(purchases) as purchases
        FROM meta_insights 
        WHERE tenant_id = ? AND adset_name IS NOT NULL AND TRIM(adset_name) != '' AND adset_name != 'AdSet'
        GROUP BY adset_name, COALESCE(adset_id, ''), campaign_name
        ORDER BY spend DESC
      `, [tenantId]),

      queryAllAsync(`
        SELECT 
          ad_name as name,
          COALESCE(ad_id, '') as id,
          adset_name,
          campaign_name,
          SUM(spend_base) as spend,
          SUM(purchases) as purchases
        FROM meta_insights 
        WHERE tenant_id = ? AND ad_name IS NOT NULL AND TRIM(ad_name) != ''
        GROUP BY ad_name, COALESCE(ad_id, ''), adset_name, campaign_name
        ORDER BY spend DESC
      `, [tenantId])
    ]);

    const campaigns = (campaignRows || []).map(r => ({
      name: r.name,
      id: r.id,
      spend: Number(Number(r.spend || 0).toFixed(2)),
      purchases: Number(r.purchases || 0),
      adsetCount: Number(r.adset_count || 0)
    }));
    const adsets = (adsetRows || []).map(r => ({
      name: r.name,
      id: r.id,
      campaignName: r.campaign_name,
      spend: Number(Number(r.spend || 0).toFixed(2)),
      purchases: Number(r.purchases || 0)
    }));
    const ads = (adRows || []).map(r => ({
      name: r.name,
      id: r.id,
      adsetName: r.adset_name,
      campaignName: r.campaign_name,
      spend: Number(Number(r.spend || 0).toFixed(2)),
      purchases: Number(r.purchases || 0)
    }));

    res.json({
      success: true,
      campaigns,
      adsets,
      ads,
      data: {
        campaigns,
        adsets,
        ads
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Attribution Summary (Total Spend, Attributed, Unallocated, and Equal Share per Active Sold Product)
router.get('/summary', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { startDate, endDate } = req.query;

    let spendSql = `WHERE tenant_id = ? AND campaign_name != 'Campaign' AND (adset_name IS NOT NULL OR adset_id IS NOT NULL)`;
    const spendParams = [tenantId];
    if (startDate) {
      spendSql += ` AND date >= ?`;
      spendParams.push(startDate);
    }
    if (endDate) {
      spendSql += ` AND date <= ?`;
      spendParams.push(endDate);
    }

    let orderDateClause = ``;
    const orderParams = [tenantId, tenantId];
    if (startDate) {
      orderDateClause += ` AND so.date >= ?`;
      orderParams.push(startDate);
    }
    if (endDate) {
      orderDateClause += ` AND so.date <= ?`;
      orderParams.push(endDate);
    }

    const [spendRow, activeSoldProdRows, totalRulesRows, allActiveProdRow] = await Promise.all([
      queryOneAsync(`
        SELECT 
          COALESCE(SUM(spend_base), 0) as raw_spend,
          COALESCE(SUM(CASE WHEN attributed_product_id IS NOT NULL THEN spend_base ELSE 0 END), 0) as attributed_spend
        FROM meta_insights 
        ${spendSql}
      `, spendParams),

      queryAllAsync(`
        SELECT DISTINCT p.id, p.name, p.sku, p.meta_rules
        FROM products p
        WHERE p.tenant_id = ? 
          AND (p.status IS NULL OR LOWER(p.status) = 'active')
          AND UPPER(TRIM(p.sku)) IN (
            SELECT DISTINCT UPPER(TRIM(so.sku))
            FROM shopify_orders so
            WHERE so.tenant_id = ?
              ${orderDateClause}
              AND so.cancelled_at IS NULL
          )
      `, orderParams),

      queryAllAsync(`
        SELECT id, meta_rules 
        FROM products 
        WHERE tenant_id = ? AND meta_rules IS NOT NULL AND meta_rules != '[]'
      `, [tenantId]),

      queryOneAsync(`
        SELECT COUNT(*) as count 
        FROM products 
        WHERE tenant_id = ? AND (status IS NULL OR LOWER(status) = 'active')
      `, [tenantId])
    ]);

    const rawSpend = Number(Number(spendRow?.raw_spend || 0).toFixed(2));
    const attributedSpend = Number(Number(spendRow?.attributed_spend || 0).toFixed(2));
    const unallocatedSpend = Number(Math.max(0, rawSpend - attributedSpend).toFixed(2));
    const activeSoldProductList = activeSoldProdRows || [];
    const activeSoldProductCount = activeSoldProductList.length;
    const allActiveCount = Number(allActiveProdRow?.count || 0);

    // User Directive: Divide unallocated spend across actively sold products for that time period
    const targetProductCount = activeSoldProductCount > 0 ? activeSoldProductCount : allActiveCount;
    const unallocatedPerProduct = targetProductCount > 0 
      ? Number((unallocatedSpend / targetProductCount).toFixed(2)) 
      : 0;

    let totalRulesCount = 0;
    for (const r of totalRulesRows || []) {
      try {
        const parsed = JSON.parse(r.meta_rules || '[]');
        totalRulesCount += parsed.length;
      } catch (e) {}
    }

    const summaryData = {
      rawSpend,
      attributedSpend,
      unallocatedSpend,
      activeProductCount: allActiveCount,
      activeSoldProductCount,
      activeAdProductCount: activeSoldProductCount, // backward compatibility
      targetProductCount,
      unallocatedSpendPerActiveProduct: unallocatedPerProduct,
      unallocatedPerProduct,
      activeSoldProductSkus: activeSoldProductList.map(p => p.sku).filter(Boolean),
      activeAdProductSkus: activeSoldProductList.map(p => p.sku).filter(Boolean),
      totalRulesCount,
      attributionCoveragePct: rawSpend > 0 ? Number(((attributedSpend / rawSpend) * 100).toFixed(1)) : 0,
      coveragePct: rawSpend > 0 ? Number(((attributedSpend / rawSpend) * 100).toFixed(1)) : 0
    };

    res.json({
      success: true,
      ...summaryData,
      data: summaryData
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ADD Attribution Rule connecting an entity to a product (supports single variant or all variants via productIds)
router.post('/rules', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { 
      productId, 
      productIds,
      field, 
      scope, 
      operator = 'CONTAINS', 
      condition, 
      value, 
      pattern 
    } = req.body || {};

    const targetValue = value || pattern;
    const targetField = field || scope || 'campaign_name';
    const targetOp = operator || condition || 'CONTAINS';

    const targetProductIds = Array.isArray(productIds) && productIds.length > 0 
      ? productIds.map(String) 
      : (productId ? [String(productId)] : []);

    if (targetProductIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Product ID is required to connect rule' });
    }
    if (!targetValue || !String(targetValue).trim()) {
      return res.status(400).json({ success: false, error: 'Rule pattern/value cannot be blank' });
    }

    const cleanField = ['campaign_name', 'adset_name', 'ad_name'].includes(targetField) ? targetField : 'campaign_name';
    const cleanOp = ['CONTAINS', 'EQUALS', 'STARTS_WITH', 'NOT_CONTAINS'].includes(targetOp) ? targetOp : 'CONTAINS';
    const cleanVal = String(targetValue).trim();

    let updatedCount = 0;
    for (const pid of targetProductIds) {
      const prod = await queryOneAsync(
        'SELECT id, name, sku, meta_rules FROM products WHERE id = ? AND tenant_id = ?',
        [pid, tenantId]
      );
      if (!prod) continue;

      let existingRules = [];
      try { existingRules = JSON.parse(prod.meta_rules || '[]'); } catch (e) { existingRules = []; }

      // Prevent duplicate exact rule
      const isDup = existingRules.some(r => 
        (r.field === cleanField || r.scope === cleanField) && 
        (r.operator === cleanOp || r.condition === cleanOp) && 
        (r.value || r.pattern || '').toLowerCase() === cleanVal.toLowerCase()
      );

      if (!isDup) {
        existingRules.push({
          field: cleanField,
          scope: cleanField,
          operator: cleanOp,
          condition: cleanOp,
          value: cleanVal,
          pattern: cleanVal
        });
        updatedCount++;
      }

      await executeAsync(
        'UPDATE products SET meta_rules = ? WHERE id = ? AND tenant_id = ?',
        [JSON.stringify(existingRules), pid, tenantId]
      );
    }

    // Re-run attribution engine across tenant insights
    const attributionResult = await runAttributionEngine(tenantId);

    res.json({
      success: true,
      data: {
        productIds: targetProductIds,
        updatedCount,
        attributionResult
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE Attribution Rule at specific index (cascades to sibling variants if product has variants)
router.delete('/rules/:productId/:ruleIndex', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { productId, ruleIndex } = req.params;
    const idx = parseInt(ruleIndex, 10);

    const prod = await queryOneAsync(
      'SELECT id, name, sku, shopify_product_id, meta_rules FROM products WHERE id = ? AND tenant_id = ?',
      [productId, tenantId]
    );
    if (!prod) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }

    let existingRules = [];
    try { existingRules = JSON.parse(prod.meta_rules || '[]'); } catch (e) { existingRules = []; }

    let removedRule = null;
    if (idx >= 0 && idx < existingRules.length) {
      removedRule = existingRules.splice(idx, 1)[0];
    }

    await executeAsync(
      'UPDATE products SET meta_rules = ? WHERE id = ? AND tenant_id = ?',
      [JSON.stringify(existingRules), productId, tenantId]
    );

    // If this rule had pattern/value and the product belongs to a Shopify parent with multiple variants,
    // also remove matching rule from sibling variants so "All Variations" rules stay in sync.
    if (removedRule && prod.shopify_product_id) {
      const remVal = (removedRule.value || removedRule.pattern || '').toLowerCase();
      const remField = removedRule.field || removedRule.scope;
      const remOp = removedRule.operator || removedRule.condition;

      const siblings = await queryAllAsync(
        'SELECT id, meta_rules FROM products WHERE shopify_product_id = ? AND id != ? AND tenant_id = ?',
        [prod.shopify_product_id, productId, tenantId]
      );

      for (const sib of siblings) {
        let sibRules = [];
        try { sibRules = JSON.parse(sib.meta_rules || '[]'); } catch (e) {}
        const filteredSibRules = sibRules.filter(r => {
          const rVal = (r.value || r.pattern || '').toLowerCase();
          const rField = r.field || r.scope;
          const rOp = r.operator || r.condition;
          return !(rVal === remVal && rField === remField && rOp === remOp);
        });

        if (filteredSibRules.length !== sibRules.length) {
          await executeAsync(
            'UPDATE products SET meta_rules = ? WHERE id = ? AND tenant_id = ?',
            [JSON.stringify(filteredSibRules), sib.id, tenantId]
          );
        }
      }
    }

    const attributionResult = await runAttributionEngine(tenantId);

    res.json({
      success: true,
      data: {
        productId,
        rules: existingRules,
        removedRule,
        attributionResult
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// RESET ALL Attribution Rules (Clean slate across all products)
router.post('/reset', async (req, res) => {
  try {
    const tenantId = getTenantId(req);

    // Reset meta_rules to empty array for all tenant products
    await executeAsync(
      "UPDATE products SET meta_rules = '[]' WHERE tenant_id = ?",
      [tenantId]
    );

    // Re-run attribution engine (all spend becomes unallocated pool)
    const attributionResult = await runAttributionEngine(tenantId);

    res.json({
      success: true,
      data: {
        message: 'All product attribution rules have been reset successfully.',
        attributionResult
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// UPDATE Attribution Rules for a specific product (Bulk replace)
router.put('/rules/:productId', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { productId } = req.params;
    const { rules } = req.body;

    await executeAsync(
      'UPDATE products SET meta_rules = ? WHERE id = ? AND tenant_id = ?',
      [JSON.stringify(rules || []), productId, tenantId]
    );

    const attributionResult = await runAttributionEngine(tenantId);

    res.json({
      success: true,
      data: {
        productId,
        rules,
        attributionResult
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET list of unique Meta campaigns & spend (Backward compatibility)
router.get('/campaigns', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const campaigns = await queryAllAsync(`
      SELECT 
        campaign_id, 
        campaign_name, 
        adset_id,
        adset_name,
        ad_id,
        ad_name,
        SUM(spend_base) as spend_base, 
        SUM(purchases) as purchases, 
        attributed_product_id 
      FROM meta_insights 
      WHERE tenant_id = ? AND campaign_name != 'Campaign'
      GROUP BY campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name, attributed_product_id
      ORDER BY spend_base DESC
    `, [tenantId]);
    res.json({ success: true, data: campaigns });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET list of unique Meta AdSets with spend for rule autocomplete (Backward compatibility)
router.get('/adsets', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const adsets = await queryAllAsync(`
      SELECT 
        COALESCE(adset_id, campaign_id) as id,
        COALESCE(adset_name, campaign_name) as name,
        campaign_name,
        SUM(spend_base) as total_spend,
        SUM(purchases) as total_purchases,
        attributed_product_id
      FROM meta_insights
      WHERE tenant_id = ? AND adset_name != 'AdSet'
      GROUP BY COALESCE(adset_id, campaign_id), COALESCE(adset_name, campaign_name), campaign_name, attributed_product_id
      ORDER BY total_spend DESC
    `, [tenantId]);
    res.json({ success: true, data: adsets });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Re-run attribution manually
router.post('/re-run', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const result = await runAttributionEngine(tenantId);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

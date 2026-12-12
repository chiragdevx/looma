import express from 'express';
import { 
  PROVIDER_CAPABILITIES, 
  COST_CATEGORIES, 
  RULE_TYPES, 
  ensureDefaultCostRules, 
  normalizeCostRule, 
  previewCostRule, 
  detectRuleOverlaps,
  getTenantConnectedCapabilities 
} from '../services/costRuleEngine.js';
import { queryAllAsync, queryOneAsync, runAsync } from '../db/database.js';

const router = express.Router();

function getTenantId(req) {
  const tenantId = req.tenantId || req.user?.activeTenantId || req.user?.tenantId;
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant context missing: cannot execute tenant-isolated operation');
  }
  return tenantId.trim();
}

/**
 * GET /api/cost-rules
 * Returns all configured cost rules for the tenant with 30-day preview estimates
 */
router.get('/', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    
    // Ensure default rules exist for this tenant
    const rules = await ensureDefaultCostRules(tenantId);

    // Compute 30-day live estimates for active rules
    const rulesWithEstimates = await Promise.all(
      rules.map(async (rule) => {
        if (!rule.isActive) {
          return { ...rule, estimatedCost30d: 0, matchingOrders30d: 0 };
        }
        try {
          const preview = await previewCostRule({ tenantId, rule });
          return {
            ...rule,
            estimatedCost30d: preview.estimatedCost ?? null,
            matchingOrders30d: preview.matchingOrders ?? null,
            matchingSales30d: preview.matchingSales ?? null
          };
        } catch (err) {
          return { ...rule, estimatedCost30d: null, matchingOrders30d: null };
        }
      })
    );

    const overlaps = detectRuleOverlaps(rules);
    const capabilities = await getTenantConnectedCapabilities(tenantId);

    res.json({
      success: true,
      tenantId,
      data: rulesWithEstimates,
      overlaps,
      capabilities,
      categories: COST_CATEGORIES,
      ruleTypes: RULE_TYPES
    });
  } catch (err) {
    console.error('Failed to get cost rules:', err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/cost-rules/capabilities
 * Returns dynamic provider capabilities based on tenant connected providers
 */
router.get('/capabilities', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const capabilities = await getTenantConnectedCapabilities(tenantId);
    res.json({
      success: true,
      capabilities,
      categories: COST_CATEGORIES,
      ruleTypes: RULE_TYPES
    });
  } catch (err) {
    res.json({
      success: true,
      capabilities: PROVIDER_CAPABILITIES,
      categories: COST_CATEGORIES,
      ruleTypes: RULE_TYPES
    });
  }
});

/**
 * POST /api/cost-rules/preview
 * Evaluates live rule preview against local DB before saving
 */
router.post('/preview', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const rule = req.body || {};
    const preview = await previewCostRule({ 
      tenantId, 
      rule,
      dateFrom: req.body.dateFrom,
      dateTo: req.body.dateTo
    });
    res.json({ success: true, data: preview });
  } catch (err) {
    console.error('Failed to preview cost rule:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/cost-rules
 * Creates a new financial cost rule
 */
router.post('/', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const b = req.body || {};

    if (!b.name || !b.name.trim()) {
      return res.status(400).json({ success: false, error: 'Rule name is required' });
    }
    if (!b.ruleType) {
      return res.status(400).json({ success: false, error: 'Rule type is required' });
    }

    const ruleId = `rule_${tenantId}_${Date.now()}`;
    const nowIso = new Date().toISOString();

    const ruleType = b.ruleType.toUpperCase();
    const sourceProvider = (b.sourceProvider || (ruleType === 'FIXED_RECURRING' || ruleType === 'ONE_TIME' ? 'BUSINESS_WIDE' : 'SHOPIFY')).toUpperCase();
    const calculationBasis = b.calculationBasis || (ruleType === 'PERCENTAGE' ? 'SALES_AMOUNT' : 'ORDER_COUNT');
    
    // Percentages are stored as human numbers (e.g. 2.0 or 0.65)
    const ratePercent = ruleType === 'PERCENTAGE' ? (parseFloat(b.ratePercent) || 0) : null;
    const fixedAmount = (ruleType === 'FIXED_PER_ORDER' || ruleType === 'FIXED_RECURRING' || ruleType === 'ONE_TIME') 
      ? (parseFloat(b.fixedAmount) || 0) 
      : null;
    const recurrenceFrequency = ruleType === 'FIXED_RECURRING' ? (b.recurrenceFrequency || 'MONTHLY').toUpperCase() : null;
    const filtersJson = JSON.stringify(Array.isArray(b.filters) ? b.filters : []);
    const matchMode = (b.matchMode || 'ALL').toUpperCase();
    const effectiveFrom = b.effectiveFrom || nowIso.split('T')[0];
    const effectiveUntil = b.effectiveUntil || null;
    const isActive = Boolean(b.isActive !== false);
    const category = (b.category || 'PAYMENT_FEES').toUpperCase();
    const description = b.description || '';

    await runAsync(
      `INSERT INTO financial_cost_rules
        (id, tenant_id, name, description, category, rule_type, source_provider, calculation_basis, rate_percent, fixed_amount, recurrence_frequency, filters_json, match_mode, effective_from, effective_until, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ruleId,
        tenantId,
        b.name.trim(),
        description,
        category,
        ruleType,
        sourceProvider,
        calculationBasis,
        ratePercent,
        fixedAmount,
        recurrenceFrequency,
        filtersJson,
        matchMode,
        effectiveFrom,
        effectiveUntil,
        isActive,
        nowIso,
        nowIso
      ]
    );

    const inserted = await queryOneAsync('SELECT * FROM financial_cost_rules WHERE id = ?', [ruleId]);
    res.status(201).json({
      success: true,
      message: 'Cost rule created successfully',
      data: normalizeCostRule(inserted)
    });
  } catch (err) {
    console.error('Failed to create cost rule:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/cost-rules/:id
 * Updates an existing cost rule
 */
router.put('/:id', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;
    const b = req.body || {};

    const existing = await queryOneAsync(
      'SELECT * FROM financial_cost_rules WHERE id = ? AND tenant_id = ?',
      [id, tenantId]
    );
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Cost rule not found or unauthorized' });
    }

    const nowIso = new Date().toISOString();
    const ruleType = (b.ruleType || existing.rule_type).toUpperCase();
    const ratePercent = ruleType === 'PERCENTAGE' ? (b.ratePercent !== undefined ? parseFloat(b.ratePercent) : existing.rate_percent) : null;
    const fixedAmount = (ruleType === 'FIXED_PER_ORDER' || ruleType === 'FIXED_RECURRING' || ruleType === 'ONE_TIME')
      ? (b.fixedAmount !== undefined ? parseFloat(b.fixedAmount) : existing.fixed_amount)
      : null;
    const filtersJson = b.filters !== undefined ? JSON.stringify(b.filters) : existing.filters_json;
    const matchMode = b.matchMode ? b.matchMode.toUpperCase() : existing.match_mode;

    await runAsync(
      `UPDATE financial_cost_rules
       SET name = ?,
           description = ?,
           category = ?,
           rule_type = ?,
           source_provider = ?,
           calculation_basis = ?,
           rate_percent = ?,
           fixed_amount = ?,
           recurrence_frequency = ?,
           filters_json = ?,
           match_mode = ?,
           effective_from = ?,
           effective_until = ?,
           is_active = ?,
           updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        b.name !== undefined ? b.name.trim() : existing.name,
        b.description !== undefined ? b.description : existing.description,
        b.category ? b.category.toUpperCase() : existing.category,
        ruleType,
        b.sourceProvider ? b.sourceProvider.toUpperCase() : existing.source_provider,
        b.calculationBasis ? b.calculationBasis.toUpperCase() : existing.calculation_basis,
        ratePercent,
        fixedAmount,
        b.recurrenceFrequency ? b.recurrenceFrequency.toUpperCase() : existing.recurrence_frequency,
        filtersJson,
        matchMode,
        b.effectiveFrom || existing.effective_from,
        b.effectiveUntil !== undefined ? b.effectiveUntil : existing.effective_until,
        b.isActive !== undefined ? Boolean(b.isActive) : Boolean(existing.is_active),
        nowIso,
        id,
        tenantId
      ]
    );

    const updated = await queryOneAsync('SELECT * FROM financial_cost_rules WHERE id = ?', [id]);
    res.json({
      success: true,
      message: 'Cost rule updated successfully',
      data: normalizeCostRule(updated)
    });
  } catch (err) {
    console.error('Failed to update cost rule:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/cost-rules/:id/duplicate
 * Duplicates an existing cost rule
 */
router.post('/:id/duplicate', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;

    const existing = await queryOneAsync(
      'SELECT * FROM financial_cost_rules WHERE id = ? AND tenant_id = ?',
      [id, tenantId]
    );
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Cost rule not found or unauthorized' });
    }

    const newId = `rule_${tenantId}_${Date.now()}`;
    const nowIso = new Date().toISOString();

    await runAsync(
      `INSERT INTO financial_cost_rules
        (id, tenant_id, name, description, category, rule_type, source_provider, calculation_basis, rate_percent, fixed_amount, recurrence_frequency, filters_json, match_mode, effective_from, effective_until, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId,
        tenantId,
        `${existing.name} (Copy)`,
        existing.description,
        existing.category,
        existing.rule_type,
        existing.source_provider,
        existing.calculation_basis,
        existing.rate_percent,
        existing.fixed_amount,
        existing.recurrence_frequency,
        existing.filters_json,
        existing.match_mode,
        existing.effective_from,
        existing.effective_until,
        Boolean(existing.is_active),
        nowIso,
        nowIso
      ]
    );

    const duplicated = await queryOneAsync('SELECT * FROM financial_cost_rules WHERE id = ?', [newId]);
    res.status(201).json({
      success: true,
      message: 'Cost rule duplicated successfully',
      data: normalizeCostRule(duplicated)
    });
  } catch (err) {
    console.error('Failed to duplicate cost rule:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PATCH /api/cost-rules/:id/toggle
 * Enables or disables a cost rule
 */
router.patch('/:id/toggle', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;

    const existing = await queryOneAsync(
      'SELECT * FROM financial_cost_rules WHERE id = ? AND tenant_id = ?',
      [id, tenantId]
    );
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Cost rule not found or unauthorized' });
    }

    const newActiveState = !(existing.is_active === 1 || existing.is_active === true);
    const nowIso = new Date().toISOString();

    await runAsync(
      'UPDATE financial_cost_rules SET is_active = ?, updated_at = ? WHERE id = ? AND tenant_id = ?',
      [newActiveState, nowIso, id, tenantId]
    );

    res.json({
      success: true,
      isActive: Boolean(newActiveState),
      message: `Cost rule ${newActiveState ? 'activated' : 'deactivated'}`
    });
  } catch (err) {
    console.error('Failed to toggle cost rule:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/cost-rules/:id
 * Removes a cost rule
 */
router.delete('/:id', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;

    const existing = await queryOneAsync(
      'SELECT * FROM financial_cost_rules WHERE id = ? AND tenant_id = ?',
      [id, tenantId]
    );
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Cost rule not found or unauthorized' });
    }

    await runAsync('DELETE FROM financial_cost_rules WHERE id = ? AND tenant_id = ?', [id, tenantId]);

    res.json({
      success: true,
      message: 'Cost rule removed successfully'
    });
  } catch (err) {
    console.error('Failed to delete cost rule:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/cost-rules/reset-defaults
 * Restores canonical standard default cost rules for the tenant
 */
router.post('/reset-defaults', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const rules = await ensureDefaultCostRules(tenantId, { force: true });
    res.json({
      success: true,
      message: 'Default cost rules restored successfully',
      data: rules
    });
  } catch (err) {
    console.error('Failed to reset default cost rules:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

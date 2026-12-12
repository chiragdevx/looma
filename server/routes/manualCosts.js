import express from 'express';
import { queryAllAsync, queryOneAsync, runAsync } from '../db/database.js';
import {
  createManualCostEntry,
  calculateProratedManualCost,
  MANUAL_COST_CATEGORIES,
  ALLOCATION_TYPES,
  RECURRENCE_FREQUENCY
} from '../domain/manualCostsContract.js';

const router = express.Router();

function getAuthenticatedTenantId(req) {
  const tenantId = req.tenantId || req.user?.activeTenantId || req.user?.tenantId;
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant context missing: cannot execute tenant-isolated operation');
  }
  return tenantId.trim();
}

/**
 * GET /api/manual-costs
 * Lists active manual costs strictly scoped to the authenticated tenant
 */
router.get('/', async (req, res) => {
  try {
    const tenantId = getAuthenticatedTenantId(req);
    const { startDate, endDate, category, allocationType } = req.query;

    let sql = 'SELECT * FROM manual_costs WHERE tenant_id = ? AND (is_active IS NOT FALSE)';
    const params = [tenantId];

    if (category && category !== 'ALL') {
      sql += ' AND category = ?';
      params.push(category);
    }
    if (allocationType && allocationType !== 'ALL') {
      sql += ' AND allocation_type = ?';
      params.push(allocationType);
    }

    sql += ' ORDER BY effective_from DESC';

    const rows = await queryAllAsync(sql, params);

    const items = rows.map(r => {
      let audit = [];
      try { audit = JSON.parse(r.audit_history || '[]'); } catch (e) {}
      
      const entry = {
        id: r.id,
        tenantId: r.tenant_id,
        name: r.name,
        category: r.category,
        amount: Number(r.amount),
        baseAmount: Number(r.base_amount),
        taxAmount: Number(r.tax_amount || 0),
        taxRate: Number(r.tax_rate || 0),
        itcEligible: Boolean(r.itc_eligible),
        isRecurring: Boolean(r.is_recurring),
        recurrenceFrequency: r.recurrence_frequency || 'ONE_TIME',
        effectiveFrom: r.effective_from,
        effectiveTo: r.effective_to,
        allocationType: r.allocation_type || 'PORTFOLIO_OVERHEAD',
        allocatedSku: r.allocated_sku,
        allocatedChannel: r.allocated_channel,
        notes: r.notes || '',
        evidenceUrl: r.evidence_url || null,
        createdBy: r.created_by || 'admin',
        createdAt: r.created_at,
        isActive: r.is_active !== 0,
        auditHistory: audit
      };

      if (startDate && endDate) {
        const prorated = calculateProratedManualCost(entry, startDate, endDate);
        return {
          ...entry,
          proratedInWindow: prorated,
          proratedBaseAmount: prorated.baseAmount,
          proratedDays: prorated.proratedDays
        };
      }

      return entry;
    });

    let windowSummary = null;
    if (startDate && endDate) {
      let totalBase = 0, totalTax = 0, totalAmount = 0, totalEligibleItc = 0;
      for (const item of items) {
        if (item.proratedInWindow) {
          totalBase += item.proratedInWindow.baseAmount;
          totalTax += item.proratedInWindow.taxAmount;
          totalAmount += item.proratedInWindow.totalAmount;
          totalEligibleItc += item.proratedInWindow.eligibleItc;
        }
      }
      windowSummary = {
        windowStart: startDate,
        windowEnd: endDate,
        totalBaseAmount: Number(totalBase.toFixed(2)),
        totalProratedBaseAmount: Number(totalBase.toFixed(2)),
        totalTaxAmount: Number(totalTax.toFixed(2)),
        totalGrossAmount: Number(totalAmount.toFixed(2)),
        totalEligibleItc: Number(totalEligibleItc.toFixed(2)),
        totalItcAmount: Number(totalEligibleItc.toFixed(2))
      };
    }

    res.json({
      success: true,
      data: items,
      summary: windowSummary,
      enums: {
        categories: Object.values(MANUAL_COST_CATEGORIES),
        allocationTypes: Object.values(ALLOCATION_TYPES),
        recurrenceFrequencies: Object.values(RECURRENCE_FREQUENCY)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/manual-costs/:id
 * Retrieves a single manual cost entry strictly for the authenticated tenant
 */
router.get('/:id', async (req, res) => {
  try {
    const tenantId = getAuthenticatedTenantId(req);
    const { id } = req.params;

    const row = await queryOneAsync(
      'SELECT * FROM manual_costs WHERE id = ? AND tenant_id = ? AND (is_active IS NOT FALSE)',
      [id, tenantId]
    );

    if (!row) {
      return res.status(404).json({ success: false, error: `Manual cost not found: ${id}` });
    }

    let audit = [];
    try { audit = JSON.parse(row.audit_history || '[]'); } catch (e) {}

    res.json({
      success: true,
      data: {
        id: row.id,
        tenantId: row.tenant_id,
        name: row.name,
        category: row.category,
        amount: Number(row.amount),
        baseAmount: Number(row.base_amount),
        taxAmount: Number(row.tax_amount || 0),
        taxRate: Number(row.tax_rate || 0),
        itcEligible: Boolean(row.itc_eligible),
        isRecurring: Boolean(row.is_recurring),
        recurrenceFrequency: row.recurrence_frequency || 'ONE_TIME',
        effectiveFrom: row.effective_from,
        effectiveTo: row.effective_to,
        allocationType: row.allocation_type || 'PORTFOLIO_OVERHEAD',
        allocatedSku: row.allocated_sku,
        allocatedChannel: row.allocated_channel,
        notes: row.notes || '',
        evidenceUrl: row.evidence_url || null,
        createdBy: row.created_by || 'admin',
        createdAt: row.created_at,
        isActive: row.is_active !== false && row.is_active !== 0,
        auditHistory: audit
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/manual-costs
 * Creates a new verified manual operational expense with strict tenant injection
 */
router.post('/', async (req, res) => {
  try {
    const tenantId = getAuthenticatedTenantId(req);
    const userEmail = req.user?.email || 'admin';

    // tenantId is strictly injected server-side (never taken from client payload)
    const costData = createManualCostEntry({
      ...req.body,
      tenantId,
      createdBy: userEmail
    });

    const sql = `
      INSERT INTO manual_costs (
        id, tenant_id, name, category, amount, base_amount, tax_amount, tax_rate,
        itc_eligible, is_recurring, recurrence_frequency, effective_from, effective_to,
        allocation_type, allocated_sku, allocated_channel, notes, evidence_url,
        created_by, created_at, is_active, audit_history
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
      costData.id,
      costData.tenantId,
      costData.name,
      costData.category,
      costData.amount,
      costData.baseAmount,
      costData.taxAmount,
      costData.taxRate,
      Boolean(costData.itcEligible),
      Boolean(costData.isRecurring),
      costData.recurrenceFrequency,
      costData.effectiveFrom,
      costData.effectiveTo,
      costData.allocationType,
      costData.allocatedSku,
      costData.allocatedChannel,
      costData.notes,
      costData.evidenceUrl,
      costData.createdBy,
      costData.createdAt,
      Boolean(costData.isActive),
      JSON.stringify(costData.auditHistory)
    ];

    await runAsync(sql, params);

    res.status(201).json({
      success: true,
      message: 'Manual cost created successfully',
      data: costData
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/manual-costs/:id
 * Updates an existing manual cost with audit history tracking and strict tenant scoping
 */
router.put('/:id', async (req, res) => {
  try {
    const tenantId = getAuthenticatedTenantId(req);
    const { id } = req.params;

    const existing = await queryOneAsync(
      'SELECT * FROM manual_costs WHERE id = ? AND tenant_id = ? AND (is_active IS NOT FALSE)',
      [id, tenantId]
    );

    if (!existing) {
      return res.status(404).json({ success: false, error: `Manual cost not found: ${id}` });
    }

    const userEmail = req.user?.email || 'admin';
    let audit = [];
    try { audit = JSON.parse(existing.audit_history || '[]'); } catch (e) {}
    
    audit.push({
      action: 'UPDATE',
      modifiedBy: userEmail,
      timestamp: new Date().toISOString(),
      previousValues: {
        name: existing.name,
        amount: existing.amount,
        base_amount: existing.base_amount,
        tax_amount: existing.tax_amount,
        effective_from: existing.effective_from,
        effective_to: existing.effective_to
      }
    });

    const updatedData = createManualCostEntry({
      ...req.body,
      id,
      tenantId: existing.tenant_id,
      createdBy: existing.created_by,
      auditHistory: audit
    });

    const sql = `
      UPDATE manual_costs SET
        name = ?, category = ?, amount = ?, base_amount = ?, tax_amount = ?, tax_rate = ?,
        itc_eligible = ?, is_recurring = ?, recurrence_frequency = ?, effective_from = ?, effective_to = ?,
        allocation_type = ?, allocated_sku = ?, allocated_channel = ?, notes = ?, evidence_url = ?,
        audit_history = ?
      WHERE id = ? AND tenant_id = ?
    `;

    const params = [
      updatedData.name,
      updatedData.category,
      updatedData.amount,
      updatedData.baseAmount,
      updatedData.taxAmount,
      updatedData.taxRate,
      Boolean(updatedData.itcEligible),
      Boolean(updatedData.isRecurring),
      updatedData.recurrenceFrequency,
      updatedData.effectiveFrom,
      updatedData.effectiveTo,
      updatedData.allocationType,
      updatedData.allocatedSku,
      updatedData.allocatedChannel,
      updatedData.notes,
      updatedData.evidenceUrl,
      JSON.stringify(updatedData.auditHistory),
      id,
      tenantId
    ];

    await runAsync(sql, params);

    res.json({
      success: true,
      message: 'Manual cost updated successfully',
      data: updatedData
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/manual-costs/:id
 * Performs soft-delete / reversal on a manual cost entry with audit preservation
 */
router.delete('/:id', async (req, res) => {
  try {
    const tenantId = getAuthenticatedTenantId(req);
    const { id } = req.params;

    const existing = await queryOneAsync(
      'SELECT * FROM manual_costs WHERE id = ? AND tenant_id = ? AND (is_active IS NOT FALSE)',
      [id, tenantId]
    );

    if (!existing) {
      return res.status(404).json({ success: false, error: `Manual cost not found: ${id}` });
    }

    const userEmail = req.user?.email || 'admin';
    let audit = [];
    try { audit = JSON.parse(existing.audit_history || '[]'); } catch (e) {}

    const timestamp = new Date().toISOString();
    audit.push({
      action: 'SOFT_DELETE',
      deletedBy: userEmail,
      timestamp,
      reversalReason: req.body?.reason || 'Expense deleted by user'
    });

    const sql = `
      UPDATE manual_costs SET
        is_active = FALSE,
        deleted_at = ?,
        deleted_by = ?,
        audit_history = ?
      WHERE id = ? AND tenant_id = ?
    `;

    await runAsync(sql, [timestamp, userEmail, JSON.stringify(audit), id, tenantId]);

    res.json({
      success: true,
      message: `Manual cost ${id} reversed / soft-deleted successfully`,
      deletedId: id
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

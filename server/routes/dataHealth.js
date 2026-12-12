import express from 'express';
import { buildReconciliationReport } from '../services/reconciliationService.js';

const router = express.Router();

function getTenantId(req) {
  const tenantId = req.tenantId || req.user?.activeTenantId || req.user?.tenantId;
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant context missing: cannot execute tenant-isolated operation');
  }
  return tenantId.trim();
}

/**
 * GET /api/data-health
 * Returns complete cross-source reconciliation and data health report for active tenant & window
 */
router.get('/', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { preset, startDate, endDate, includeToday } = req.query;

    const report = await buildReconciliationReport({
      tenantId,
      preset,
      startDate,
      endDate,
      includeToday
    });

    res.json({ success: true, data: report });
  } catch (err) {
    console.error('Data health generation failed:', err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

/**
 * GET /api/data-health/:section
 * Returns specific section of the reconciliation report
 */
router.get('/:section', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { section } = req.params;
    const { preset, startDate, endDate, includeToday } = req.query;

    const report = await buildReconciliationReport({
      tenantId,
      preset,
      startDate,
      endDate,
      includeToday
    });

    if (section in report) {
      res.json({ success: true, section, data: report[section] });
    } else {
      res.status(404).json({ success: false, error: `Invalid data health section: ${section}` });
    }
  } catch (err) {
    console.error(`Data health section error for ${req.params.section}:`, err);
    res.status(err.message.includes('Tenant') ? 403 : 500).json({
      success: false,
      error: err.message
    });
  }
});

export default router;

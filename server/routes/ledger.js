import express from 'express';
import { computeDualLedger } from '../services/projectionEngine.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

const router = express.Router();

// GET dual-ledger (Settled vs Projected vs Split)
router.get('/', async (req, res) => {
  try {
    const tenantId = req.tenantId;
    if (!tenantId) return res.status(403).json({ success: false, error: 'Workspace access is required.' });
    const { preset, startDate, endDate, includeToday, productId, paymentMode } = req.query;
    const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset, startDate, endDate, includeToday });
    const report = await computeDualLedger({
      tenantId,
      startDate: cleanStart,
      endDate: cleanEnd,
      productId,
      paymentMode,
      includeCoverage: true
    });

    res.json({ success: true, data: report.rows, fulfillment: report.fulfillment });
  } catch (err) {
    console.error('Error fetching dual ledger:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET aggregated summary KPIs across all SKUs
router.get('/summary', async (req, res) => {
  try {
    const tenantId = req.tenantId;
    if (!tenantId) return res.status(403).json({ success: false, error: 'Workspace access is required.' });
    const { preset, startDate, endDate, includeToday, productId, paymentMode, mode = 'settled' } = req.query;
    const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset, startDate, endDate, includeToday });
    const report = await computeDualLedger({
      tenantId, startDate: cleanStart, endDate: cleanEnd, productId, paymentMode, includeCoverage: true
    });
    if (report.fulfillment) return res.json({ success: true, data: scopedLedgerSummary(report, mode) });
    const { rows } = report;

    let totalDispatched = 0;
    let totalDelivered = 0;
    let totalNdr = 0;
    let totalInTransit = 0;
    let totalGrossRev = 0;
    let totalNetBaseRev = 0;
    let totalBaseSpend = 0;
    let totalSpendWithGst = 0;
    let totalCogs = 0;
    let totalShipping = 0;
    let totalPgFees = 0;
    let totalCheckoutFees = 0;
    let totalGrossMargin = 0;
    let totalNetPat = 0;
    let totalExpenses = 0;
    let codOrders = 0;
    let prepOrders = 0;

    for (const r of rows) {
      totalDispatched += r.ordersDispatched;
      totalNdr += r.activeNdr;
      totalInTransit += r.activeInTransit;
      totalBaseSpend += r.baseAdSpend;
      totalSpendWithGst += r.totalAdSpend;

      if (r.paymentMode === 'Prepaid') prepOrders += r.ordersDispatched;
      else codOrders += r.ordersDispatched;

      const block = mode === 'projected' ? r.projected : r.settled;
      totalDelivered += block.deliveredOrders;
      totalGrossRev += block.grossRevenue;
      totalNetBaseRev += block.baseNetRevenue;
      totalCogs += block.cogs;
      totalShipping += block.shipping;
      totalPgFees += block.pgFees;
      totalCheckoutFees += block.checkoutFees;
      totalGrossMargin += block.grossMargin;
      totalNetPat += block.netPat;
      totalExpenses += (r.totalAdSpend + block.cogs + block.shipping + block.pgFees + block.checkoutFees);
    }

    const blendedDelRate = totalDispatched > 0 ? Number(((totalDelivered / totalDispatched) * 100).toFixed(1)) : 0;
    const prepaidRatio = totalDispatched > 0 ? Number(((prepOrders / totalDispatched) * 100).toFixed(1)) : 0;
    const codRatio = totalDispatched > 0 ? Number(((codOrders / totalDispatched) * 100).toFixed(1)) : 0;
    const blendedCpp = totalDispatched > 0 ? Number((totalBaseSpend / totalDispatched).toFixed(2)) : 0;
    const overallRoi = totalExpenses > 0 ? Number(((totalNetPat / totalExpenses) * 100).toFixed(2)) : 0;
    const grossMarginPct = totalGrossRev > 0 ? Number(((totalGrossMargin / totalGrossRev) * 100).toFixed(1)) : 0;
    const netMarginPct = totalGrossRev > 0 ? Number(((totalNetPat / totalGrossRev) * 100).toFixed(1)) : 0;

    res.json({
      success: true,
      data: {
        mode,
        totalDispatched,
        totalDelivered,
        blendedDelRate,
        totalNdr,
        totalInTransit,
        codOrders,
        prepOrders,
        prepaidRatio,
        codRatio,
        totalBaseSpend: Number(totalBaseSpend.toFixed(2)),
        totalSpendWithGst: Number(totalSpendWithGst.toFixed(2)),
        blendedCpp,
        totalGrossRev: Number(totalGrossRev.toFixed(2)),
        totalNetBaseRev: Number(totalNetBaseRev.toFixed(2)),
        totalCogs: Number(totalCogs.toFixed(2)),
        totalShipping: Number(totalShipping.toFixed(2)),
        totalPgFees: Number(totalPgFees.toFixed(2)),
        totalCheckoutFees: Number(totalCheckoutFees.toFixed(2)),
        totalGrossMargin: Number(totalGrossMargin.toFixed(2)),
        grossMarginPct,
        totalNetPat: Number(totalNetPat.toFixed(2)),
        netMarginPct,
        totalExpenses: Number(totalExpenses.toFixed(2)),
        overallRoi
      }
    });
  } catch (err) {
    console.error('Error fetching ledger summary:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

function scopedLedgerSummary({ rows, fulfillment, dataAvailability, counts }, mode) {
  const projected = mode === 'projected';
  const key = projected ? 'projected' : 'settled';
  const relevantRows = rows.filter(row => row.ordersDispatched > 0 || row.totalAdSpend > 0);
  const financialRows = relevantRows.map(row => row[key]);
  const sum = (list, field, known = true) => known && list.every(row => Number.isFinite(row[field]))
    ? Number(list.reduce((total, row) => total + row[field], 0).toFixed(2))
    : null;
  const divide = (value, total, multiplier = 1, digits = 1) => value != null && total > 0
    ? Number((value * multiplier / total).toFixed(digits)) : null;
  const { commerce, advertising } = dataAvailability;
  const allProvidersRead = fulfillment.coverage.every(source => source.available);
  const hasUnverifiedOutcome = !allProvidersRead || relevantRows.some(row => row.coverage.outcomeIncomplete);
  const hasUnverifiedFreight = projected
    ? !allProvidersRead || relevantRows.some(row => row.coverage.projectedFreightIncomplete)
    : fulfillment.freightIncomplete;
  const totalDispatched = commerce ? counts.placed : null;
  const projectedDelivery = totalDispatched === 0 ? 0
    : fulfillment.cohortRate == null ? null : divide(totalDispatched, 100, fulfillment.cohortRate, 0);
  const settledDelivery = allProvidersRead || counts.delivered > 0 ? counts.delivered : null;
  const totalDelivered = commerce ? (projected ? projectedDelivery : settledDelivery) : null;
  const totalBaseSpend = sum(relevantRows, 'baseAdSpend', advertising);
  const totalSpendWithGst = sum(relevantRows, 'totalAdSpend', advertising);
  const totalGrossRev = sum(financialRows, 'grossRevenue', commerce && (projected || !hasUnverifiedOutcome));
  const totalNetBaseRev = sum(financialRows, 'baseNetRevenue', commerce && (projected || !hasUnverifiedOutcome));
  const totalCogs = sum(financialRows, 'cogs', commerce && (projected || !hasUnverifiedOutcome));
  const totalShipping = sum(financialRows, 'shipping', commerce && !hasUnverifiedFreight);
  const totalPgFees = sum(financialRows, 'pgFees', commerce);
  const totalCheckoutFees = sum(financialRows, 'checkoutFees', commerce);
  const totalGrossMargin = sum(financialRows, 'cm1', commerce && (projected || !hasUnverifiedOutcome));
  const totalNetPat = sum(financialRows, 'netPat', commerce && advertising && !hasUnverifiedFreight && (projected || !hasUnverifiedOutcome));
  const expenses = [totalSpendWithGst, totalCogs, totalShipping, totalPgFees, totalCheckoutFees];
  const totalExpenses = expenses.every(Number.isFinite) ? Number(expenses.reduce((total, value) => total + value, 0).toFixed(2)) : null;
  const codOrders = commerce ? counts.cod : null;
  const prepOrders = commerce ? counts.prepaid : null;
  return {
    mode, fulfillment, totalDispatched, totalDelivered,
    blendedDelRate: hasUnverifiedOutcome && !projected ? null : divide(totalDelivered, totalDispatched, 100),
    totalNdr: commerce && allProvidersRead ? counts.ndr : null,
    totalInTransit: commerce && allProvidersRead ? counts.inTransit : null,
    codOrders, prepOrders, prepaidRatio: divide(prepOrders, totalDispatched, 100),
    codRatio: divide(codOrders, totalDispatched, 100),
    totalBaseSpend, totalSpendWithGst, blendedCpp: divide(totalBaseSpend, totalDispatched, 1, 2),
    totalGrossRev, totalNetBaseRev, totalCogs, totalShipping, totalPgFees, totalCheckoutFees, totalGrossMargin,
    grossMarginPct: divide(totalGrossMargin, totalGrossRev, 100),
    totalNetPat, netMarginPct: divide(totalNetPat, totalGrossRev, 100),
    totalExpenses, overallRoi: divide(totalNetPat, totalExpenses, 100, 2)
  };
}

export default router;

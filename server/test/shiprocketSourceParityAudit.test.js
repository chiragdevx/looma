import { describe, it } from 'node:test';
import assert from 'node:assert';
import { getShiprocketSourceParityAudit } from '../services/shiprocketParityAuditService.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

describe('Shiprocket Source-Parity Audit & LOOMA Delivery Engine Reconciliation', () => {
  it('Gate 1: Should successfully execute source-parity audit for Last 30 Days benchmark cohort', async () => {
    const audit = await getShiprocketSourceParityAudit({
      tenantId: 'buddhaji',
      startDate: '2026-07-27',
      endDate: '2026-08-25',
      pickupLocation: 'warehouse'
    });

    assert.ok(audit, 'Audit result must exist');
    assert.strictEqual(audit.dateWindow.startDate, '2026-07-27');
    assert.strictEqual(audit.dateWindow.endDate, '2026-08-25');
    assert.strictEqual(audit.dateWindow.timezone, 'Asia/Kolkata');
    assert.strictEqual(audit.pickupLocationFilter, 'warehouse');
  });

  it('Gate 2: Should reconstruct Shiprocket benchmark operational categories from raw status codes', async () => {
    const audit = await getShiprocketSourceParityAudit({
      tenantId: 'buddhaji',
      startDate: '2026-07-27',
      endDate: '2026-08-25',
      pickupLocation: 'warehouse'
    });

    const sr = audit.shiprocketOperational;
    assert.ok(sr.benchmarkTotal >= 640 && sr.benchmarkTotal <= 660, `Shiprocket warehouse total should be ~642-651 (got ${sr.benchmarkTotal})`);
    assert.strictEqual(sr.readyToShip, 0, 'Ready to ship should be 0');
    assert.ok(sr.pickupPending >= 75 && sr.pickupPending <= 90, `Pickup pending should be ~78-86 (got ${sr.pickupPending})`);
    assert.ok(sr.delivered >= 350 && sr.delivered <= 360, `Delivered should be ~354-357 (got ${sr.delivered})`);
    assert.ok(sr.operationalNdr >= 18 && sr.operationalNdr <= 22, `Operational NDR should be ~19-21 (got ${sr.operationalNdr})`);
    assert.ok(sr.otherStatus >= 1 && sr.otherStatus <= 3, `Other status should be 1-2 (got ${sr.otherStatus})`);
  });

  it('Gate 3: Should prove LOOMA internal order reconciliation with 0 dropped orders', async () => {
    const audit = await getShiprocketSourceParityAudit({
      tenantId: 'buddhaji',
      startDate: '2026-07-27',
      endDate: '2026-08-25'
    });

    const looma = audit.loomaCommercial;
    assert.ok(looma.totalOrders >= 630 && looma.totalOrders <= 645, `LOOMA commercial order total should be ~635-641 (got ${looma.totalOrders})`);
    assert.ok(looma.delivered >= 410 && looma.delivered <= 425, `Delivered should be ~417 (got ${looma.delivered})`);
    assert.ok(looma.inTransit >= 165 && looma.inTransit <= 180, `In Transit should be ~173 (got ${looma.inTransit})`);
    assert.ok(looma.activeNdr >= 5 && looma.activeNdr <= 10, `Active NDR should be ~7 (got ${looma.activeNdr})`);
    assert.ok(looma.rto >= 15 && looma.rto <= 25, `Final RTO should be ~18 (got ${looma.rto})`);
    assert.strictEqual(looma.exception, 2, 'Exception must be 2');

    // Mathematical sum must equal exactly totalOrders
    const sum = looma.unfulfilled + looma.inTransit + looma.activeNdr + looma.delivered + looma.rto + looma.exception + looma.cancelled;
    assert.strictEqual(sum, looma.totalOrders, 'Internal sum must equal exactly totalOrders with 0 dropped orders');
    assert.strictEqual(audit.grainReconciliation.internalReconciliationDiff, 0, 'Internal difference must be 0');
  });

  it('Gate 4: Should document and isolate multi-shipment orders in Shiprocket', async () => {
    const audit = await getShiprocketSourceParityAudit({
      tenantId: 'buddhaji',
      startDate: '2026-07-27',
      endDate: '2026-08-25',
      pickupLocation: 'warehouse'
    });

    assert.ok(audit.grainReconciliation.multiShipmentOrdersCount > 0, 'Multi-shipment orders must be identified');
    const sample = audit.grainReconciliation.multiShipmentOrders;
    assert.ok(sample.some(s => s.shipmentCount >= 2), 'Split shipments must be tracked');
  });

  it('Gate 5: Should preserve pure automatic delivery rate formula without manual fallback contamination', async () => {
    const rates = await getAllProductDeliveryRates({
      tenantId: 'buddhaji',
      startDate: '2026-07-27',
      endDate: '2026-08-25'
    });

    assert.ok(rates.portfolioStats.blended.deliveryRate >= 94.0 && rates.portfolioStats.blended.deliveryRate <= 96.0, `Portfolio Last 30d delivery rate should be ~94.8-95.0% (got ${rates.portfolioStats.blended.deliveryRate}%)`);
    assert.ok(rates.portfolioStats.cod.deliveryRate >= 86.0 && rates.portfolioStats.cod.deliveryRate <= 88.0, `Portfolio Last 30d COD delivery rate should be ~87.0-87.5% (got ${rates.portfolioStats.cod.deliveryRate}%)`);
    assert.ok(rates.portfolioStats.prepaid.deliveryRate >= 98.5 && rates.portfolioStats.prepaid.deliveryRate <= 100.0, `Portfolio Last 30d Prepaid delivery rate should be ~99.3% (got ${rates.portfolioStats.prepaid.deliveryRate}%)`);
  });
});

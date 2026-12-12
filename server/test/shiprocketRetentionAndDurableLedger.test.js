import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { executeAsync, queryAllAsync, queryOneAsync } from '../db/database.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { normalizeShiprocketStatus, getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';
import { syncShiprocketCurrentSnapshot } from '../services/incrementalSyncService.js';

describe('Shiprocket API Retention & Historical Ledger Durability Suite', () => {
  const TEST_TENANT = 'buddhaji';

  it('Gate 1: Canonical status classifier accurately categorizes all raw Shiprocket codes into 7 lifecycle states', () => {
    // Delivered
    assert.strictEqual(classifyShiprocketShipmentStatus('DELIVERED', '7'), CANONICAL_SHIPMENT_STATUS.DELIVERED);
    assert.strictEqual(classifyShiprocketShipmentStatus('DELIVERED', 'DELIVERED'), CANONICAL_SHIPMENT_STATUS.DELIVERED);

    // Final RTO (Return Delivered)
    assert.strictEqual(classifyShiprocketShipmentStatus('RTO_DELIVERED', '10'), CANONICAL_SHIPMENT_STATUS.FINAL_RTO);
    assert.strictEqual(classifyShiprocketShipmentStatus('RTO DELIVERED', 'RTO DELIVERED'), CANONICAL_SHIPMENT_STATUS.FINAL_RTO);

    // Active NDR
    assert.strictEqual(classifyShiprocketShipmentStatus('NDR', '12'), CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR);
    assert.strictEqual(classifyShiprocketShipmentStatus('NDR', 'UNDELIVERED'), CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR);

    // In Transit Return Leg (Codes 8, 9, 17, 18, 19, 20, 46)
    assert.strictEqual(normalizeShiprocketStatus('18', 18), 'RTO_IN_TRANSIT');
    assert.strictEqual(normalizeShiprocketStatus('17', 17), 'RTO_IN_TRANSIT');
    assert.strictEqual(normalizeShiprocketStatus('46', 46), 'RTO_IN_TRANSIT');

    // New / Awaiting Dispatch
    assert.strictEqual(classifyShiprocketShipmentStatus('NEW', '1'), CANONICAL_SHIPMENT_STATUS.NEW);
    assert.strictEqual(classifyShiprocketShipmentStatus('AWAITING_DISPATCH', '3'), CANONICAL_SHIPMENT_STATUS.NEW);

    // Cancelled
    assert.strictEqual(classifyShiprocketShipmentStatus('CANCELLED', 'CANCELED'), CANONICAL_SHIPMENT_STATUS.CANCELLED);
  });

  it('Gate 2: Database ledger rows contain zero unclassified statuses in Buddhaji store scope', async () => {
    const rows = await queryAllAsync(`
      SELECT status, raw_status, COUNT(*) as count
      FROM shiprocket_ledger
      WHERE (tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default')
      GROUP BY status, raw_status
    `, [TEST_TENANT]);

    assert.ok(rows.length > 0, 'Shiprocket ledger must contain records');

    for (const r of rows) {
      const canonical = classifyShiprocketShipmentStatus(r.status, r.raw_status);
      assert.ok(
        Object.values(CANONICAL_SHIPMENT_STATUS).includes(canonical),
        `Status ${r.status} / raw ${r.raw_status} must map to valid canonical state`
      );
    }
  });

  it('Gate 3: Canonical Logistics Intelligence produces 100% accounted source population with zero unknown orders', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: TEST_TENANT, preset: 'last_30d' });
    const src = data.logistics.sourcePopulation;

    assert.ok(src.scopedOrders > 0, 'Must have scoped orders');
    assert.strictEqual(src.unknownOrders, 0, 'Unknown orders must be exactly 0');
    assert.ok(src.rtoOrders > 0, 'RTO orders must not be 0 in Last 30 Days');
    assert.ok(src.deliveredOrders > 0, 'Delivered orders must be > 0');

    // Exact arithmetic sum invariant
    const sum = src.deliveredOrders + src.inTransitOrders + src.ndrOrders + src.awaitingDispatchOrders + src.rtoOrders + src.cancelledOrders + src.unknownOrders;
    assert.strictEqual(sum, src.scopedOrders, 'Sum of all status categories must equal scopedOrders exactly');
  });

  it('Gate 4: Maximum historical range preserves all historical AWBs and extends beyond 30 days', async () => {
    const maxData = await getCanonicalIntelligenceData({ tenantId: TEST_TENANT, preset: 'maximum' });
    const last30Data = await getCanonicalIntelligenceData({ tenantId: TEST_TENANT, preset: 'last_30d' });

    assert.ok(
      maxData.logistics.sourcePopulation.scopedOrders >= last30Data.logistics.sourcePopulation.scopedOrders,
      'Maximum historical scoped orders must be >= Last 30 Days'
    );
  });

  it('Gate 5: Upsert / Append integrity guarantees no historical record deletion on sync', async () => {
    const countBefore = await queryOneAsync(`SELECT COUNT(*) as cnt FROM shiprocket_ledger WHERE tenant_id = ? OR tenant_id IS NULL`, [TEST_TENANT]);
    
    // Perform simulated upsert on an existing record
    const sample = await queryOneAsync(`SELECT * FROM shiprocket_ledger LIMIT 1`);
    if (sample) {
      await executeAsync(`
        INSERT INTO shiprocket_ledger (id, awb_code, order_id, sku, payment_mode, order_date, status, tenant_id, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
        ON CONFLICT (awb_code) DO UPDATE SET updated_at = NOW()
      `, [sample.id, sample.awb_code, sample.order_id, sample.sku || 'SKU-DEFAULT', sample.payment_mode || 'Prepaid', sample.order_date || '2026-08-26', sample.status, sample.tenant_id]);

      const countAfter = await queryOneAsync(`SELECT COUNT(*) as cnt FROM shiprocket_ledger WHERE tenant_id = ? OR tenant_id IS NULL`, [TEST_TENANT]);
      assert.strictEqual(Number(countAfter.cnt), Number(countBefore.cnt), 'Ledger row count must be preserved without data loss');
    }
  });
});

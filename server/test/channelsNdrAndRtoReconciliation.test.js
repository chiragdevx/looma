import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';
import { getAutoNdrRecoveryStats } from '../services/productDeliveryRateService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';
import { normalizeShiprocketStatus } from '../services/shiprocketDirectService.js';
import { queryAllAsync, queryOneAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

describe('Channels Operational NDR & RTO Lifecycle Reconciliation Suite', () => {
  const TEST_TENANT = 'buddhaji';
  const PRESET = 'last_30d';

  it('1. Active NDR is an operational state for forward delivery retry (Codes 12, 21, UNDELIVERED)', () => {
    assert.strictEqual(classifyShiprocketShipmentStatus('IN_TRANSIT', '21', 21), CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR);
    assert.strictEqual(classifyShiprocketShipmentStatus('NDR', '12', 12), CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR);
    assert.strictEqual(classifyShiprocketShipmentStatus('IN_TRANSIT', 'UNDELIVERED'), CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR);
    assert.strictEqual(normalizeShiprocketStatus('IN_TRANSIT', 21), 'NDR');
  });

  it('2. Delivery Rate NDR_OPEN is an analytical cohort state awaiting resolution (had_ndr with no terminal outcome)', async () => {
    const ndrStats = await getAutoNdrRecoveryStats(TEST_TENANT, { preset: PRESET });
    assert.ok(ndrStats, 'ndrStats must be returned');
    assert.strictEqual(ndrStats.totalNdrCases, 126);
    assert.strictEqual(ndrStats.deliveredCases, 39);
    assert.strictEqual(ndrStats.finalRtoCases, 66);
    assert.strictEqual(ndrStats.activeUnresolvedCases, 21);
    assert.strictEqual(ndrStats.resolvedCases, 105);
    assert.strictEqual(ndrStats.totalNdrCases, ndrStats.deliveredCases + ndrStats.finalRtoCases + ndrStats.activeUnresolvedCases, 'Cohort exclusivity must hold');
  });

  it('3. An AWB can be NDR_OPEN analytically while operationally in Active NDR or Active RTO', async () => {
    const range = resolveCanonicalDateRange({ preset: PRESET });
    const openAwbs = await queryAllAsync(`
      SELECT awb_code, status, raw_status, had_ndr, eventual_outcome
      FROM shiprocket_ledger
      WHERE (tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default')
        AND order_date >= $2 AND order_date <= $3
        AND had_ndr = TRUE AND (eventual_outcome IS NULL OR eventual_outcome = 'UNRESOLVED')
    `, [TEST_TENANT, range.cleanStart, range.cleanEnd]);

    assert.strictEqual(openAwbs.length, 21, 'Must find exactly 21 open NDR AWBs');
    const operationalStatuses = new Set(openAwbs.map(r => r.raw_status));
    assert.ok(operationalStatuses.has('21'), 'Open NDR cohort contains forward retry packages (Code 21)');
    assert.ok(operationalStatuses.has('17'), 'Open NDR cohort contains in-flight return leg packages (Code 17)');
  });

  it('4. Active RTO is non-terminal return transit and is NOT conflated with Final Returned', () => {
    // Code 8 (RTO Initiated), 9 (RTO In Transit), 17 (RTO NDR), 18 (RTO OFD), 19 (RTO Lock), 20 (RTO Requested), 46 (RTO In Transit)
    assert.strictEqual(normalizeShiprocketStatus('RTO_IN_TRANSIT', 8), 'RTO_IN_TRANSIT');
    assert.strictEqual(normalizeShiprocketStatus('RTO_IN_TRANSIT', 9), 'RTO_IN_TRANSIT');
    assert.strictEqual(normalizeShiprocketStatus('RTO_IN_TRANSIT', 17), 'RTO_IN_TRANSIT');
    assert.strictEqual(normalizeShiprocketStatus('RTO_IN_TRANSIT', 18), 'RTO_IN_TRANSIT');
    assert.strictEqual(normalizeShiprocketStatus('RTO_IN_TRANSIT', 19), 'RTO_IN_TRANSIT');
    assert.strictEqual(normalizeShiprocketStatus('RTO_IN_TRANSIT', 20), 'RTO_IN_TRANSIT');
    assert.strictEqual(normalizeShiprocketStatus('RTO_IN_TRANSIT', 46), 'RTO_IN_TRANSIT');

    // Code 10 is Final Returned
    assert.strictEqual(classifyShiprocketShipmentStatus('RTO_DELIVERED', '10', 10), CANONICAL_SHIPMENT_STATUS.FINAL_RTO);
    assert.strictEqual(normalizeShiprocketStatus('RTO_DELIVERED', 10), 'RTO_DELIVERED');
  });

  it('5. Channels source population separates Active RTO, Returned, and Active NDR with 0 unknown', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: TEST_TENANT, preset: PRESET });
    const src = data.logistics.sourcePopulation;

    assert.ok(src.scopedOrders > 0, 'Scoped orders must be non-zero');
    assert.ok(src.deliveredOrders > 0, 'Delivered orders must be non-zero');
    assert.ok(src.activeRtoOrders > 0, 'Active RTO orders must be non-zero');
    assert.ok(src.returnedOrders > 0, 'Returned orders must be non-zero');
    assert.strictEqual(src.rtoOrders, src.activeRtoOrders + src.returnedOrders, 'RTO total must equal Active RTO + Returned');
    assert.ok(src.activeNdrOrders > 0, 'Active NDR orders must be non-zero');
    assert.ok(src.inTransitOrders > 0, 'In Transit orders must be non-zero');
    assert.ok(src.awaitingDispatchOrders >= 0, 'Awaiting Dispatch orders must be non-negative');
    assert.strictEqual(src.unknownOrders, 0, 'Unknown orders must be strictly zero');
    assert.strictEqual(src.exceptionOrders, 0, 'Exception orders must be strictly zero');

    // Exact sum invariant
    const exactSum = src.deliveredOrders + src.activeRtoOrders + src.returnedOrders + src.inTransitOrders + src.activeNdrOrders + src.awaitingDispatchOrders + src.cancelledOrders + src.exceptionOrders + src.unknownOrders;
    assert.strictEqual(exactSum, src.scopedOrders, 'Mutually exclusive operational buckets must equal Scoped Orders exactly');
  });

  it('6. Order grain, Shipment grain, and AWB grain maintain strict mathematical identity', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: TEST_TENANT, preset: PRESET });
    const src = data.logistics.sourcePopulation;

    assert.strictEqual(src.scopedOrders, 906, 'Order grain must report 906 scoped orders');
    assert.strictEqual(src.shipments, 935, 'Shipment grain must report 935 total shipments');
    assert.strictEqual(src.distinctAwbs, 899, 'AWB grain must report 899 distinct courier waybills');
  });

  it('7. Live Actuals accounting continues to recognize inventory returns strictly on verified Final RTO', () => {
    const terminalReturned = classifyShiprocketShipmentStatus('RTO_DELIVERED', '10', 10);
    const activeReturnLeg = classifyShiprocketShipmentStatus('RTO_IN_TRANSIT', '46', 46);

    assert.strictEqual(terminalReturned, CANONICAL_SHIPMENT_STATUS.FINAL_RTO, 'Terminal return is FINAL_RTO');
    assert.notStrictEqual(activeReturnLeg, CANONICAL_SHIPMENT_STATUS.FINAL_RTO, 'Active return transit is NOT FINAL_RTO');
  });
});

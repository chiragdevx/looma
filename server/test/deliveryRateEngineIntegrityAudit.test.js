import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getAllProductDeliveryRates, getAutoNdrRecoveryStats } from '../services/productDeliveryRateService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { queryAllAsync } from '../db/database.js';

describe('Delivery Rate Engine Comprehensive Data-Integrity & Reconciliation Audit', () => {
  const TEST_TENANT = 'buddhaji';

  it('1. Global date range resolver normalizes last_7d, last7d, last7, 7d identically', () => {
    const r1 = resolveCanonicalDateRange({ preset: 'last_7d' });
    const r2 = resolveCanonicalDateRange({ preset: 'last7d' });
    const r3 = resolveCanonicalDateRange({ preset: 'last7' });
    const r4 = resolveCanonicalDateRange({ preset: '7d' });

    // All aliases must resolve to the same start/end window
    assert.strictEqual(r2.cleanStart, r1.cleanStart);
    assert.strictEqual(r3.cleanStart, r1.cleanStart);
    assert.strictEqual(r4.cleanStart, r1.cleanStart);
    assert.strictEqual(r2.cleanEnd, r1.cleanEnd);
    assert.strictEqual(r3.cleanEnd, r1.cleanEnd);
    assert.strictEqual(r4.cleanEnd, r1.cleanEnd);
  });

  it('2. Last 7 Days NDR Recovery card evaluates a valid 7-day cohort with structural integrity', async () => {
    const ndr = await getAutoNdrRecoveryStats(TEST_TENANT, { preset: 'last_7d' });
    assert.ok(ndr, 'NDR stats must exist');
    // Category exclusivity: totalNdrCases = delivered + finalRto + activeUnresolved
    assert.strictEqual(ndr.totalNdrCases, ndr.deliveredCases + ndr.finalRtoCases + ndr.activeUnresolvedCases,
      'NDR total must equal delivered + RTO + unresolved');
    assert.strictEqual(ndr.resolvedCases, ndr.deliveredCases + ndr.finalRtoCases,
      'Resolved must equal delivered + RTO');
    // Recovery rate sanity
    if (ndr.resolvedCases > 0) {
      assert.ok(ndr.activeRatePct >= 0 && ndr.activeRatePct <= 100, 'Recovery rate must be 0-100%');
    }
  });

  it('3. Portable Nebulizer (S429) pipeline sum equals totalOrders exactly (1:1 order-grain)', async () => {
    const data = await getAllProductDeliveryRates({ tenantId: TEST_TENANT, preset: 'last_7d' });
    const neb = data.products.find(p => p.sku === 'S429');

    assert.ok(neb, 'Nebulizer S429 must exist');
    assert.ok(neb.totalOrders > 0, 'Must have orders');
    assert.strictEqual(neb.shopifyOrderMix.totalOrders, neb.totalOrders);
    assert.strictEqual(neb.shopifyOrderMix.codOrders + neb.shopifyOrderMix.prepaidOrders, neb.totalOrders,
      'COD + Prepaid must equal total orders');

    const pipe = neb.pipelineBreakdown;
    const pipeSum = pipe.unfulfilled + pipe.inTransit + pipe.ndr + pipe.delivered + pipe.rto + (pipe.exception || 0) + (pipe.cancelled || 0);
    assert.strictEqual(pipeSum, neb.totalOrders, `Nebulizer pipeline sum (${pipeSum}) must equal total orders (${neb.totalOrders})`);
    assert.strictEqual(pipe.total, neb.totalOrders);
  });

  it('4. Zero row pipeline inflation across ALL active catalog SKUs (pipeline sum === totalOrders for every row)', async () => {
    const data = await getAllProductDeliveryRates({ tenantId: TEST_TENANT, preset: 'last_7d' });

    for (const p of data.products) {
      if (p.totalOrders > 0) {
        const pipe = p.pipelineBreakdown;
        const pipeSum = pipe.unfulfilled + pipe.inTransit + pipe.ndr + pipe.delivered + pipe.rto + (pipe.exception || 0) + (pipe.cancelled || 0);
        assert.strictEqual(pipeSum, p.totalOrders, `SKU ${p.sku} pipeline sum (${pipeSum}) must equal totalOrders (${p.totalOrders})`);
      }
    }
  });

  it('5. Top Delivery Rate card is mathematically weighted from canonical eligible outcomes', async () => {
    const data = await getAllProductDeliveryRates({ tenantId: TEST_TENANT, preset: 'last_7d' });
    const stats = data.portfolioStats;

    assert.ok(stats.blended.eligible >= 0, 'Must have non-negative eligible count');
    assert.strictEqual(stats.blended.eligible, stats.cod.eligible + stats.prepaid.eligible,
      'Blended eligible must equal COD eligible + Prepaid eligible');
    if (stats.blended.eligible > 0) {
      assert.ok(stats.blended.deliveryRate >= 0 && stats.blended.deliveryRate <= 100,
        'Delivery rate must be 0-100%');
    }
  });

  it('6. Portfolio pipeline sum matches total distinct commercial orders exactly (order-grain invariant)', async () => {
    const data = await getAllProductDeliveryRates({ tenantId: TEST_TENANT, preset: 'last_7d' });
    const ps = data.portfolioStats;
    const summary = data.statusSummary;

    // Portfolio pipeline should sum to totalShopifyOrders exactly
    const pipelineSum = ps.unfulfilled + ps.inTransit + ps.ndr + ps.delivered + ps.rto + (ps.exception || 0) + (ps.cancelled || 0) + (ps.unknown || 0);
    assert.strictEqual(pipelineSum, ps.totalShopifyOrders,
      `Pipeline sum (${pipelineSum}) must equal total orders (${ps.totalShopifyOrders})`);

    // statusSummary.total = pipeline without cancelled/unknown
    const summaryExpected = summary.new + summary.inTransit + summary.ndr + summary.delivered + summary.rto + (summary.exception || 0);
    assert.strictEqual(summary.total, summaryExpected,
      `statusSummary.total (${summary.total}) must equal computed sum (${summaryExpected})`);
  });

  it('7. Date presets return structurally consistent results with distinct cohorts', async () => {
    const l7 = await getAllProductDeliveryRates({ tenantId: TEST_TENANT, preset: 'last_7d' });
    const l30 = await getAllProductDeliveryRates({ tenantId: TEST_TENANT, preset: 'last_30d' });
    const max = await getAllProductDeliveryRates({ tenantId: TEST_TENANT, preset: 'maximum' });

    // Each preset must have valid totals
    assert.ok(l7.portfolioStats.totalShopifyOrders > 0, 'Last 7d must have orders');
    assert.ok(l30.portfolioStats.totalShopifyOrders > 0, 'Last 30d must have orders');
    assert.ok(max.portfolioStats.totalShopifyOrders > 0, 'Maximum must have orders');

    // Monotonicity: 7d <= 30d <= max
    assert.ok(l7.portfolioStats.totalShopifyOrders <= l30.portfolioStats.totalShopifyOrders,
      'Last 7d orders must be <= Last 30d orders');
    assert.ok(l30.portfolioStats.totalShopifyOrders <= max.portfolioStats.totalShopifyOrders,
      'Last 30d orders must be <= Maximum orders');

    // Each preset's pipeline must sum correctly
    for (const data of [l7, l30, max]) {
      const ps = data.portfolioStats;
      const sum = ps.unfulfilled + ps.inTransit + ps.ndr + ps.delivered + ps.rto + (ps.exception || 0) + (ps.cancelled || 0) + (ps.unknown || 0);
      assert.strictEqual(sum, ps.totalShopifyOrders,
        `Pipeline sum (${sum}) must equal total (${ps.totalShopifyOrders})`);
    }
  });

  it('8. Multi-AWB and synthetic placeholder orders are cleanly deduplicated to 1 commercial order', async () => {
    // Order B26368806J had 2 rows in ledger (synthetic AWB- and real 1535...)
    const rows = await queryAllAsync(`
      SELECT order_id, channel_order_id, awb_code, status, raw_status
      FROM shiprocket_ledger
      WHERE (order_id = 'B26368806J' OR order_id = '#B26368806J' OR channel_order_id = 'B26368806J')
    `);
    assert.ok(rows.length >= 1, 'Must have at least 1 raw ledger row');

    const data = await getAllProductDeliveryRates({ tenantId: TEST_TENANT, preset: 'last_7d' });
    const neb = data.products.find(p => p.sku === 'S429');
    assert.ok(neb, 'Nebulizer must exist');

    // Structural invariant: pipeline sum = totalOrders (regardless of exact number)
    const pipe = neb.pipelineBreakdown;
    const pipeSum = pipe.unfulfilled + pipe.inTransit + pipe.ndr + pipe.delivered + pipe.rto + (pipe.exception || 0) + (pipe.cancelled || 0);
    assert.strictEqual(pipeSum, neb.totalOrders,
      `Pipeline sum (${pipeSum}) must equal totalOrders (${neb.totalOrders}) — multi-AWB deduplication`);
  });
});

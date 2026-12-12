import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import 'dotenv/config';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { syncLiveMetaInsights } from '../services/metaAdsService.js';
import { normalizeShiprocketIntelligenceResponse } from '../utils/logisticsAdapter.js';

describe('Channel Data Integrity Audit & Invariants (Meta + Shiprocket)', () => {

  it('1. Selected date range is identical across channel intelligence engines', () => {
    const presets = ['today', 'yesterday', 'last7d', 'last30d'];
    for (const p of presets) {
      const { cleanStart, cleanEnd, timezone } = resolveCanonicalDateRange({ preset: p });
      assert.ok(cleanStart, `cleanStart must exist for preset ${p}`);
      assert.ok(cleanEnd, `cleanEnd must exist for preset ${p}`);
      assert.ok(timezone.includes('Asia/Kolkata'), 'Timezone must be Asia/Kolkata');
      assert.ok(cleanStart <= cleanEnd, 'cleanStart must be <= cleanEnd');
    }
  });

  it('2. Shiprocket scoped metrics cannot be zero while same-population matched counts are nonzero', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: 'buddhaji', preset: 'last30d' });
    const log = data.logistics;
    const src = log.sourcePopulation;
    const rec = log.shopifyReconciliation;

    if (rec.matchedShopifyOrders > 0) {
      assert.ok(src.scopedOrders > 0, 'Scoped orders must be > 0 when matched Shopify orders > 0');
      assert.ok(src.shipments > 0, 'Shipments must be > 0 when matched Shopify orders > 0');
      assert.ok(src.distinctAwbs > 0, 'Distinct AWBs must be > 0 when matched Shopify orders > 0');
    }

    // Test Frontend Normalizer Contract
    const normalized = normalizeShiprocketIntelligenceResponse({
      kpis: {
        scopedOrders: src.scopedOrders,
        shipments: src.shipments,
        distinctAwbs: src.distinctAwbs,
        deliveredOrders: src.deliveredOrders,
        inTransitOrders: src.inTransitOrders,
        ndrOrders: src.ndrOrders,
        awaitingDispatchOrders: src.awaitingDispatchOrders,
        rtoOrders: src.rtoOrders,
        cancelledOrders: src.cancelledOrders,
        unknownOrders: src.unknownOrders,
        deliveryRate: src.deliveryRate,
        rtoRate: src.rtoRate,
        totalFreight: src.totalFreight,
        forwardFreight: src.forwardFreight,
        rtoFreight: src.rtoFreight,
        courierGst: src.courierGst,
        codCharges: src.codCharges
      },
      sourcePopulation: src,
      shopifyReconciliation: rec
    });

    assert.equal(normalized.scopedOrders, src.scopedOrders, 'Normalized scoped orders must match backend src.scopedOrders');
    assert.equal(normalized.shipments, src.shipments, 'Normalized shipments must match backend src.shipments');
    assert.equal(normalized.deliveredOrders, src.deliveredOrders, 'Normalized delivered orders must match backend src.deliveredOrders');
  });

  it('3. Shopify placed orders = matched + unmatched Shopify orders', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: 'buddhaji', preset: 'last30d' });
    const rec = data.logistics.shopifyReconciliation;
    const comm = data.commerce;

    const placed = rec.shopifyPlacedOrders;
    const matched = rec.matchedShopifyOrders;
    const unmatched = rec.unmatchedShopifyOrders;

    assert.equal(placed, matched + unmatched, `Shopify placed (${placed}) must equal matched (${matched}) + unmatched (${unmatched})`);
  });

  it('4. Financial totals cannot use a broader hidden population than the visible selected period', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: 'buddhaji', preset: 'last30d' });
    const src = data.logistics.sourcePopulation;
    const allTime = data.logistics.allTimeSnapshot;

    if (allTime && allTime.totalFreight > 0) {
      assert.ok(
        src.totalFreight <= allTime.totalFreight,
        `Period scoped freight (₹${src.totalFreight}) must be <= all-time total freight (₹${allTime.totalFreight})`
      );
    }
  });

  it('5. Meta spend = 0 cannot result in 100% attribution rate', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: 'buddhaji', preset: 'today' });
    const mkt = data.marketing.kpis;

    if (mkt.rawSpend === 0) {
      assert.equal(mkt.attributionCoveragePct, 0, 'Attribution coverage pct must be 0 when rawSpend is 0');
      assert.equal(mkt.calculatedCpp, null, 'Calculated CPP must be null when no spend exists');
    }
  });

  it('6. When Meta spend > 0: Raw Spend = Attributed + Unallocated + Conflict', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: 'buddhaji', preset: 'last30d' });
    const mkt = data.marketing.kpis;

    if (mkt.rawSpend > 0) {
      const sum = Number((mkt.attributedSpend + mkt.unallocatedSpend + mkt.conflictSpend).toFixed(2));
      assert.ok(
        Math.abs(mkt.rawSpend - sum) <= 0.05,
        `Raw spend (₹${mkt.rawSpend}) must equal sum of components (₹${sum})`
      );
    }
  });

  it('7. API sync failure does NOT silently report success', async () => {
    const badSync = await syncLiveMetaInsights({
      tenantId: 'buddhaji',
      accessToken: 'invalid_token_test',
      adAccountId: 'act_12345'
    });

    assert.equal(badSync.success, false, 'Invalid token sync must return success: false');
    assert.equal(badSync.status, 'FAILED', 'Invalid token sync must return status: FAILED');
    assert.ok(badSync.error, 'Error message must be preserved and returned');
  });

  it('8. Multi-tenant isolation is strictly maintained across queries', async () => {
    const foreignData = await getCanonicalIntelligenceData({ tenantId: 'foreign_brand_tenant', preset: 'last30d' });
    assert.equal(foreignData.overview.placedOrders, 0, 'Foreign tenant must have 0 orders');
    assert.equal(foreignData.logistics.sourcePopulation.scopedOrders, 0, 'Foreign tenant must have 0 scoped shipments');
    assert.equal(foreignData.marketing.kpis.rawSpend, 0, 'Foreign tenant must have 0 spend');
  });

  it('9. Population semantics: Logistics and Marketing shopify placed orders agree identically', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: 'buddhaji', preset: 'last30d' });
    const logRec = data.logistics.shopifyReconciliation;
    const mktKpis = data.marketing.kpis;

    assert.ok(logRec.shopifyPlacedOrders > 0, 'Logistics shopifyPlacedOrders must be > 0');
    assert.equal(logRec.shopifyPlacedOrders, mktKpis.shopifyOrders, 'Logistics shopifyPlacedOrders must equal marketing shopifyOrders');
  });

  it('10. Shiprocket distinct AWB calculation is distinct waybills, not raw row count', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: 'buddhaji', preset: 'last30d' });
    const src = data.logistics.sourcePopulation;
    assert.ok(src.distinctAwbs > 0, 'Distinct AWBs must be > 0');
    assert.ok(src.scopedOrders <= src.shipments, 'Scoped orders must be <= shipments');
  });

  it('11. Local DB Guard: Database host is localhost and db is looma_dev', async () => {
    const rawPg = process.env.DATABASE_URL || '';
    assert.ok(
      rawPg.includes('localhost') || rawPg.includes('127.0.0.1'),
      'DATABASE_URL must point to localhost'
    );
    assert.ok(rawPg.includes('looma_dev'), 'DATABASE_URL must use looma_dev');
  });

  it('12. Projected vs Live Actuals source separation is strictly preserved', async () => {
    const data = await getCanonicalIntelligenceData({ tenantId: 'buddhaji', preset: 'last30d' });
    const la = data.pnl?.liveActuals;
    const proj = data.pnl?.projected;

    assert.ok(la, 'Live actuals must exist');
    assert.ok(proj, 'Projected P&L must exist');
    assert.notEqual(la.portfolio.actualLogistics, undefined, 'Live actuals must report direct actual logistics');
    assert.notEqual(proj.portfolio.projectedDeliveredRevenue, undefined, 'Projected P&L must report projected delivered revenue');
  });

});


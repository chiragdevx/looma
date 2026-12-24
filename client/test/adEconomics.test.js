import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adThresholds, buildAdMetrics, rateAd, sumAds } from '../src/utils/adEconomics.js';

test('switching GST off never changes whether an ad is profitable', () => {
  const product = { breakEvenRoas: 2, targetRoas: 3, thresholdStatus: 'READY' };
  const ad = { baseSpend: 1000, spendWithGst: 1180, purchases: 4, clicks: 100, impressions: 5000, estimatedGmv: 2242 };
  for (const includeGst of [true, false]) {
    const metrics = buildAdMetrics(ad, { includeGst });
    const rating = rateAd({ roas: metrics.estimatedRoas, spend: metrics.spend, purchases: 4 }, adThresholds(product, includeGst));
    assert.equal(rating.tier, 'LOSS_MAKING', `includeGst ${includeGst}`);
    assert.ok(Math.abs(rating.roi + 5) < 0.2, `includeGst ${includeGst}: ${rating.roi}`);
  }
});

test('an ad with no purchases shows no sales, and unreported figures stay unknown', () => {
  const metrics = buildAdMetrics({ baseSpend: 1000, spendWithGst: 1180, impressions: 5000, clicks: 1000, purchases: 0, estimatedGmv: null }, { deliveryRate: 70 });
  assert.deepEqual([metrics.estimatedSales, metrics.estimatedRoas, metrics.costPerPurchase, metrics.videoViews], [0, 0, null, null]);
  assert.equal(buildAdMetrics({ baseSpend: 10 }).impressions, null);
  assert.equal(buildAdMetrics({ baseSpend: 10, purchases: 1 }).estimatedRoas, null);
});

test('ads are not rated without a break-even', () => {
  const good = { roas: 8, spend: 1000, purchases: 5 };
  assert.deepEqual(rateAd(good, adThresholds({ thresholdStatus: 'COSTS_MISSING' })), { tier: 'INCOMPLETE', roi: null });
  assert.equal(rateAd(good, adThresholds({ thresholdStatus: 'NOT_PROFITABLE' })).tier, 'LOSS_MAKING');
});

test('product totals use only ad results', () => {
  assert.equal(sumAds([{ purchases: 0, estimatedGmv: 0 }, { purchases: 2, estimatedGmv: 1400 }]).estimatedGmv, 1400);
  assert.equal(sumAds([{ purchases: 2, estimatedGmv: null }]).estimatedGmv, null);
});

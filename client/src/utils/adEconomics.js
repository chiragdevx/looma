// Shared rules for rating ads. Server thresholds compare order value with spend including 18% GST,
// so they are scaled when a screen shows spend before GST.
export const AD_GST_FACTOR = 1.18;

const isNum = value => typeof value === 'number' && Number.isFinite(value);
const round2 = value => Number(value.toFixed(2));
const divide = (top, bottom) => (isNum(top) && bottom > 0 ? round2(top / bottom) : null);

export const THRESHOLD_NOTES = {
  NOT_PROFITABLE: 'Loses money before ads',
  COSTS_MISSING: 'Needs product costs',
  NO_ORDERS: 'No orders in this period'
};

export function adThresholds(item = {}, includeGst = true) {
  const scale = value => (isNum(value) ? round2(value * (includeGst ? 1 : AD_GST_FACTOR)) : null);
  return {
    breakEven: scale(item.breakEvenRoas),
    target: scale(item.targetRoas),
    status: item.thresholdStatus ?? (isNum(item.breakEvenRoas) ? 'READY' : 'COSTS_MISSING')
  };
}

export function adSpendOf(item = {}, includeGst = true) {
  const base = item.baseSpend ?? (isNum(item.spendWithGst) ? item.spendWithGst / AD_GST_FACTOR : 0);
  return includeGst ? item.spendWithGst ?? base * AD_GST_FACTOR : base;
}

// roi is profit after ads ÷ ad spend, modelled from break-even; it is not the P&L's return on all costs.
export function rateAd({ roas, spend, purchases }, { breakEven, target, status }) {
  if (spend > 0 && !purchases) return { tier: spend >= 400 ? 'LOSS_MAKING' : 'INCOMPLETE', roi: -100 };
  if (status === 'NOT_PROFITABLE') return { tier: 'LOSS_MAKING', roi: null };
  if (status !== 'READY' || !isNum(roas) || !(spend > 0)) return { tier: 'INCOMPLETE', roi: null };
  const roi = Number(((roas / breakEven - 1) * 100).toFixed(1));
  if (roas < breakEven) return { tier: 'LOSS_MAKING', roi };
  return { tier: target != null && roas >= target ? 'PROFITABLE' : 'AVERAGE', roi };
}

// Only figures Meta reported, plus clearly named estimates. Anything not collected stays null.
export function buildAdMetrics(ad = {}, { includeGst = true, deliveryRate = null } = {}) {
  const spend = adSpendOf(ad, includeGst);
  const observed = value => (value == null ? null : Number(value));
  const impressions = observed(ad.impressions);
  const clicks = observed(ad.clicks);
  const purchases = observed(ad.purchases);
  const videoViews = Number(ad.videoViews) > 0 ? Number(ad.videoViews) : null;
  const estimatedSales = purchases === 0 ? 0 : observed(ad.estimatedGmv);
  const estimatedRoas = divide(estimatedSales, spend);
  return {
    spend,
    impressions,
    clicks,
    purchases,
    videoViews,
    cpm: impressions > 0 ? round2((spend / impressions) * 1000) : null,
    ctr: impressions > 0 && clicks != null ? round2((clicks / impressions) * 100) : null,
    cpc: divide(spend, clicks),
    videoRate: impressions > 0 && videoViews ? Number(((videoViews / impressions) * 100).toFixed(1)) : null,
    costPerPurchase: divide(spend, purchases),
    clickToPurchase: clicks > 0 && purchases != null ? round2((purchases / clicks) * 100) : null,
    estimatedSales,
    orderValue: divide(estimatedSales, purchases),
    estimatedRoas,
    deliveryRate,
    projectedDeliveredRoas: estimatedRoas != null && isNum(deliveryRate) ? round2(estimatedRoas * deliveryRate / 100) : null
  };
}

export function sumAds(ads = []) {
  const sum = field => ads.reduce((total, ad) => total + (Number(ad[field]) || 0), 0);
  const salesKnown = ads.every(ad => ad.estimatedGmv != null || !ad.purchases);
  return {
    baseSpend: round2(sum('baseSpend')),
    spendWithGst: round2(sum('spendWithGst')),
    impressions: sum('impressions'),
    clicks: sum('clicks'),
    videoViews: sum('videoViews'),
    purchases: sum('purchases'),
    estimatedGmv: salesKnown ? round2(sum('estimatedGmv')) : null
  };
}

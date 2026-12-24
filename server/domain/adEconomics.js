// Break-even and target ROAS for ads: placed order value ÷ ad spend including GST.
// Contribution before ads comes from the projected P&L, so both views use the same costs.

const round2 = value => Number(value.toFixed(2));

export function resolveAdThresholds({ placedGmv, projectedSales, contributionBeforeAds, targetNetRoi = 0 }) {
  const none = thresholdStatus => ({ breakEvenRoas: null, targetRoas: null, thresholdStatus });
  if (!(placedGmv > 0)) return none('NO_ORDERS');
  if (!Number.isFinite(contributionBeforeAds) || !Number.isFinite(projectedSales)) return none('COSTS_MISSING');
  if (contributionBeforeAds <= 0) return none('NOT_PROFITABLE');

  const allowableAtTarget = contributionBeforeAds - projectedSales * targetNetRoi;
  return {
    breakEvenRoas: round2(placedGmv / contributionBeforeAds),
    targetRoas: allowableAtTarget > 0 ? round2(placedGmv / allowableAtTarget) : null,
    thresholdStatus: 'READY'
  };
}

export function resolveAdTier({ roas, spend, purchases }, { breakEvenRoas, targetRoas, thresholdStatus }) {
  if (spend >= 400 && purchases === 0) return 'LOSS_MAKING';
  if (thresholdStatus === 'NOT_PROFITABLE') return spend > 0 ? 'LOSS_MAKING' : 'UNRATED';
  if (thresholdStatus !== 'READY' || roas == null) return 'UNRATED';
  if (targetRoas != null && roas >= targetRoas) return 'BEST';
  if (roas < breakEvenRoas) return spend >= 600 ? 'LOSS_MAKING' : 'UNRATED';
  return purchases >= 2 && roas >= breakEvenRoas * 1.25 ? 'BEST' : 'PROFITABLE';
}

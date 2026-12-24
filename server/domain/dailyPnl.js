const round2 = value => value == null ? null : Number(value.toFixed(2));

export function createDailyBuckets(startDate, endDate) {
  if (!startDate || !endDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) {
    throw new Error('A valid startDate and endDate are required for daily P&L');
  }
  for (const date of [startDate, endDate]) {
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new Error('A valid startDate and endDate are required for daily P&L');
    }
  }
  const days = [];
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  while (cursor <= end) {
    days.push(cursor.toISOString().slice(0, 10));
    if (days.length > 366) throw new Error('Daily P&L supports ranges up to 366 days');
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export function allocatePeriodAmount(amount, dates, weights) {
  if (amount == null || !Number.isFinite(Number(amount))) return dates.map(() => null);
  const amountPaise = Math.round(Number(amount) * 100);
  if (!amountPaise) return dates.map(() => 0);

  const cleanWeights = dates.map(date => {
    const weight = Number(weights.get(date) ?? 0);
    return Number.isFinite(weight) && weight > 0 ? weight : 0;
  });
  const totalWeight = cleanWeights.reduce((sum, weight) => sum + weight, 0);
  if (!totalWeight) return dates.map(() => null);

  const sign = Math.sign(amountPaise);
  const shares = cleanWeights.map((weight, index) => {
    const exactPaise = Math.abs(amountPaise) * weight / totalWeight;
    const paise = Math.floor(exactPaise);
    return { index, paise, remainder: exactPaise - paise };
  });
  let remaining = Math.abs(amountPaise) - shares.reduce((sum, share) => sum + share.paise, 0);
  const order = [...shares].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let index = 0; index < remaining; index++) order[index].paise += 1;

  return shares.map(share => sign * share.paise / 100);
}

function buildLedger(dates, drivers, totals, mode) {
  const projected = mode === 'projected';
  const weights = {
    revenue: projected ? 'placedGmv' : 'netSalesWeight',
    cogs: projected ? 'placedUnits' : 'cogsWeight',
    packaging: 'placedUnits',
    freight: projected ? 'placedOrders' : 'freightWeight',
    fees: 'placedGmv',
    adSpend: 'metaSpend',
    marketing: projected ? 'placedGmv' : 'deliveredRevenue',
    overheads: 'overheadWeight',
    sales: projected ? 'placedGmv' : 'netSalesWeight'
  };
  const allocations = {};
  for (const [field, weightField] of Object.entries(weights)) {
    const byDate = new Map(dates.map((date, index) => [date, drivers[index][weightField] || 0]));
    allocations[field] = allocatePeriodAmount(totals[field], dates, byDate);
  }

  return dates.map((date, index) => {
    const row = Object.fromEntries(Object.keys(weights).map(field => [field, allocations[field][index]]));
    const costs = [row.cogs, row.packaging, row.freight, row.fees, row.adSpend, row.marketing];
    const cm3 = Number.isFinite(totals.profitWithoutFixed) && [row.revenue, ...costs].every(Number.isFinite)
      ? round2(row.revenue - costs.reduce((sum, cost) => sum + cost, 0))
      : null;
    const ebitda = cm3 == null || !Number.isFinite(row.overheads) || !Number.isFinite(totals.profitWithFixed)
      ? null : round2(cm3 - row.overheads);
    const reasonsWithoutFixed = [];
    for (const [field, label] of [
      ['revenue', 'Revenue / GST inputs are unavailable'],
      ['cogs', 'COGS data is incomplete'],
      ['packaging', 'Packaging cost data is incomplete'],
      ['freight', 'Freight evidence is incomplete'],
      ['fees', 'Payment fees are unavailable'],
      ['adSpend', 'Advertising data is unavailable'],
      ['marketing', 'Marketing cost rules cannot be evaluated']
    ]) {
      if (row[field] == null) reasonsWithoutFixed.push(label);
    }
    const reasonsWithFixed = [...reasonsWithoutFixed];
    if (row.overheads == null) reasonsWithFixed.push('Operating cost allocation is unavailable');
    if (reasonsWithoutFixed.length === 0 && cm3 == null) reasonsWithoutFixed.push('Period contribution is unavailable');
    if (reasonsWithFixed.length === 0 && ebitda == null) reasonsWithFixed.push('Period profit is unavailable');
    return {
      date,
      sales: row.sales,
      revenue: row.revenue,
      cogs: row.cogs,
      packaging: row.packaging,
      freight: row.freight,
      fees: row.fees,
      adSpend: row.adSpend,
      marketing: row.marketing,
      overheads: row.overheads,
      cm3,
      ebitda,
      available: reasonsWithFixed.length === 0,
      availableWithoutFixed: reasonsWithoutFixed.length === 0,
      reasons: reasonsWithFixed,
      reasonsWithoutFixed
    };
  });
}

export function buildDailyPnl({ dates, drivers, projected, liveActuals }) {
  if (dates.length !== drivers.length) throw new Error('Daily P&L drivers must match the requested calendar range');
  const projectedDays = buildLedger(dates, drivers, projected, 'projected');
  const actualDays = buildLedger(dates, drivers, liveActuals, 'actuals');
  let projectedCumulative = 0;
  let actualCumulative = 0;

  const rows = dates.map((date, index) => {
    const projectedRow = projectedDays[index];
    const actualRow = actualDays[index];
    projectedCumulative = projectedRow.available && projectedCumulative != null ? round2(projectedCumulative + projectedRow.ebitda) : null;
    actualCumulative = actualRow.available && actualCumulative != null ? round2(actualCumulative + actualRow.ebitda) : null;
    return {
      date,
      placedOrders: drivers[index].placedOrders,
      placedGmv: round2(drivers[index].placedGmv),
      deliveredRevenue: round2(drivers[index].deliveredRevenue),
      metaSpend: round2(drivers[index].metaSpend),
      projected: { ...projectedRow, cumulativeProfit: projectedCumulative },
      liveActuals: { ...actualRow, cumulativeProfit: actualCumulative }
    };
  });

  return {
    rows,
    totals: {
      projected: { ...projected, cm3: projected.profitWithoutFixed, ebitda: projected.profitWithFixed },
      liveActuals: { ...liveActuals, cm3: liveActuals.profitWithoutFixed, ebitda: liveActuals.profitWithFixed }
    }
  };
}

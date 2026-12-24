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

const FIELDS = [
  ['sales', null],
  ['revenue', 'Revenue / GST inputs are unavailable'],
  ['cogs', 'COGS data is incomplete'],
  ['packaging', 'Packaging cost data is incomplete'],
  ['freight', 'Freight evidence is incomplete'],
  ['fees', 'Payment fees are unavailable'],
  ['adSpend', 'Some ad spend is unavailable or not matched to this product'],
  ['marketing', 'Marketing cost rules cannot be evaluated'],
  ['overheads', 'Operating cost allocation is unavailable']
];
const COSTS = ['cogs', 'packaging', 'freight', 'fees', 'adSpend', 'marketing'];

const paise = value => Math.round(value * 100);

// Days are calculated from their own facts. Only rounding may differ from the period total; a larger gap
// means some activity has no day, so the days are withheld instead of being stretched to fit.
export function settleDailyAmounts(total, amounts) {
  if (!Number.isFinite(total) || amounts.some(amount => !Number.isFinite(amount))) return amounts.map(() => null);
  const days = amounts.map(paise);
  const gap = paise(total) - days.reduce((sum, day) => sum + day, 0);
  if (Math.abs(gap) > Math.max(100, Math.abs(paise(total)) * 0.001)) return amounts.map(() => null);
  if (gap) {
    const largest = days.reduce((best, day, index) => Math.abs(day) > Math.abs(days[best]) ? index : best, 0);
    days[largest] += gap;
  }
  return days.map(day => day / 100);
}

function buildLedger(days, totals) {
  const settled = Object.fromEntries(FIELDS.map(([field]) => [field, settleDailyAmounts(totals[field], days.map(day => day[field]))]));
  let running = 0;
  return days.map((_, index) => {
    const row = Object.fromEntries(FIELDS.map(([field]) => [field, settled[field][index]]));
    const reasons = FIELDS.filter(([field, reason]) => reason && row[field] == null).map(([, reason]) => reason);
    const reasonsWithoutFixed = reasons.filter(reason => reason !== FIELDS.at(-1)[1]);
    const cm3 = Number.isFinite(totals.profitWithoutFixed) && reasonsWithoutFixed.length === 0
      ? round2(row.revenue - COSTS.reduce((sum, field) => sum + row[field], 0)) : null;
    const ebitda = cm3 == null || row.overheads == null || !Number.isFinite(totals.profitWithFixed) ? null : round2(cm3 - row.overheads);
    if (cm3 == null && reasonsWithoutFixed.length === 0) reasonsWithoutFixed.push('Period contribution is unavailable');
    if (ebitda == null && reasons.length === 0) reasons.push('Period profit is unavailable');
    running = ebitda == null || running == null ? null : round2(running + ebitda);
    return {
      ...row, cm3, ebitda, cumulativeProfit: running,
      available: ebitda != null, availableWithoutFixed: cm3 != null, reasons, reasonsWithoutFixed
    };
  });
}

export function buildDailyPnl({ dates, drivers, projected, liveActuals }) {
  if (dates.length !== drivers.length) throw new Error('Daily P&L drivers must match the requested calendar range');
  const projectedDays = buildLedger(drivers.map(driver => driver.projected), projected);
  const actualDays = buildLedger(drivers.map(driver => driver.liveActuals), liveActuals);
  return {
    rows: dates.map((date, index) => ({
      date,
      placedOrders: drivers[index].placedOrders,
      placedGmv: round2(drivers[index].placedGmv),
      deliveredRevenue: round2(drivers[index].deliveredRevenue),
      metaSpend: round2(drivers[index].metaSpend),
      projected: projectedDays[index],
      liveActuals: actualDays[index]
    })),
    totals: {
      projected: { ...projected, cm3: projected.profitWithoutFixed, ebitda: projected.profitWithFixed },
      liveActuals: { ...liveActuals, cm3: liveActuals.profitWithoutFixed, ebitda: liveActuals.profitWithFixed }
    }
  };
}

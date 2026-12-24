const DAY_MS = 86400000;
const share = (part, total) => total > 0 ? Number(((part / total) * 100).toFixed(1)) : null;

// The report lists only days that had orders, so quiet days in between are added back as real zeros.
export function buildPaymentMix(salesTrend = [], measure = 'orders') {
  const byDate = new Map(salesTrend.map(day => [day.date, day]));
  const dates = [...byDate.keys()].sort();
  const days = [];
  if (dates.length > 0) {
    const last = Date.parse(dates.at(-1));
    for (let time = Date.parse(dates[0]); time <= last; time += DAY_MS) {
      const date = new Date(time).toISOString().slice(0, 10);
      const day = byDate.get(date);
      const cod = Number((measure === 'value' ? day?.codGmv : day?.codOrders) ?? 0);
      const prepaid = Number((measure === 'value' ? day?.prepGmv : day?.prepaidOrders) ?? 0);
      days.push({ date, cod, prepaid, total: cod + prepaid, codShare: share(cod, cod + prepaid) });
    }
  }
  const cod = days.reduce((sum, day) => sum + day.cod, 0);
  const prepaid = days.reduce((sum, day) => sum + day.prepaid, 0);
  return { days, cod, prepaid, total: cod + prepaid, codShare: share(cod, cod + prepaid), prepaidShare: share(prepaid, cod + prepaid) };
}

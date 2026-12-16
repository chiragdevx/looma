// Marketing cost rules that charge a percentage of delivered order value (e.g. a 5% agency commission).
// Rules the P&L cannot evaluate exactly make the marketing cost unavailable rather than guessed.

export const MARKETING_CATEGORY = 'MARKETING';
export const DELIVERED_SALES_BASIS = 'DELIVERED_SALES';

const parseFilters = value => {
  if (Array.isArray(value)) return value;
  try { return JSON.parse(value || '[]'); } catch { return null; }
};

export function resolveMarketingRules(rows, startDate, endDate) {
  const rules = [];
  const unsupported = [];
  for (const row of rows || []) {
    if (String(row.category || '').toUpperCase() !== MARKETING_CATEGORY) continue;
    if (row.is_active === false || row.is_active === 0) continue;
    const from = row.effective_from ? String(row.effective_from).slice(0, 10) : null;
    const until = row.effective_until ? String(row.effective_until).slice(0, 10) : null;
    if ((from && from > endDate) || (until && until < startDate)) continue;

    const filters = parseFilters(row.filters_json);
    const ratePercent = Number(row.rate_percent);
    const supported = String(row.rule_type || '').toUpperCase() === 'PERCENTAGE'
      && String(row.calculation_basis || '').toUpperCase() === DELIVERED_SALES_BASIS
      && Array.isArray(filters) && filters.length === 0
      && Number.isFinite(ratePercent) && ratePercent >= 0
      // The delivered value is not split by date, so a rule must cover the whole period.
      && (!from || from <= startDate) && (!until || until >= endDate);
    if (supported) rules.push({ id: row.id, name: row.name, ratePercent });
    else unsupported.push(row.name);
  }
  return { rules, unsupported, available: unsupported.length === 0 };
}

export function applyMarketingRules(resolved, deliveredValue) {
  if (!resolved.available || !Number.isFinite(deliveredValue)) return { total: null, items: null };
  const items = resolved.rules.map(rule => ({
    id: rule.id,
    name: rule.name,
    ratePercent: rule.ratePercent,
    basisAmount: Number(deliveredValue.toFixed(2)),
    amount: Number((deliveredValue * rule.ratePercent / 100).toFixed(2))
  }));
  const total = Number(items.reduce((sum, item) => sum + item.amount, 0).toFixed(2));
  return { total, items };
}

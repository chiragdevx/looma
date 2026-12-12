/**
 * Checks whether a date preset is a rolling window
 */
export function isRollingPreset(preset) {
  const p = String(preset || '').toLowerCase().replace(/[\s_-]/g, '');
  return ['last7d', '7d', 'last14d', '14d', 'last28d', '28d', 'last30d', '30d', 'thisweek', 'thismonth'].includes(p);
}

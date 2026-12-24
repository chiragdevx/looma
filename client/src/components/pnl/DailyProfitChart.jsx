import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Building2, CalendarDays, ChevronDown, LoaderCircle, SlidersHorizontal, TrendingUp, X } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { api } from '../../utils/api';
import { getKolkataDateString, resolveClientDateRange } from '../../context/GlobalFilterContext';
import { formatIndianCurrency } from '../ui/FinancialValue';

const STORAGE_KEY = 'looma_daily_pnl_options';
const DEFAULT_OPTIONS = { cumulativeLine: true, salesLine: true, summaryStrip: true, clickBreakdown: true };
const PRESETS = [
  { key: 'last_7d', label: '7D' },
  { key: 'last_30d', label: '30D' },
  { key: 'last_90d', label: '90D' },
  { key: 'this_month', label: 'This month' }
];
const SERIES = [
  ['sales', 'Sales'],
  ['revenue', 'Revenue ex GST'],
  ['cogs', 'COGS'],
  ['packaging', 'Packaging'],
  ['freight', 'Freight'],
  ['fees', 'Payment fees'],
  ['adSpend', 'Ad spend'],
  ['marketing', 'Marketing costs'],
  ['overheads', 'Fixed costs']
];

const money = value => formatIndianCurrency(value, { fallback: 'Unavailable' });
const displayDate = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-IN', {
  day: '2-digit', month: 'short', timeZone: 'UTC'
});
const compactMoney = value => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '';
  const absolute = Math.abs(amount);
  if (absolute >= 100000) return `₹${(amount / 100000).toFixed(1)}L`;
  if (absolute >= 1000) return `₹${(amount / 1000).toFixed(0)}k`;
  return `₹${Math.round(amount)}`;
};

const rangeForPreset = preset => resolveClientDateRange(preset, true);

function readStoredValue(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

function readOptions() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return { ...DEFAULT_OPTIONS, ...saved };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

function DailyTooltip({ active, payload, label, showSales, salesLabel }) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  return (
    <div className="min-w-[170px] rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 p-3 text-xs shadow-xl backdrop-blur-xl">
      <div className="mb-2 border-b border-[var(--border)] pb-1 font-mono font-bold text-[var(--text-primary)]">
        {label ? displayDate(label) : ''}
      </div>
      {point?.available ? (
        <div className="space-y-1.5 font-mono">
          <div className="flex justify-between gap-4">
            <span className="text-[var(--text-secondary)]">Profit</span>
            <span className={point.profit >= 0 ? 'font-bold text-emerald-500' : 'font-bold text-rose-500'}>{money(point.profit)}</span>
          </div>
          {showSales && <div className="flex justify-between gap-4"><span className="text-[var(--text-secondary)]">{salesLabel}</span><span className="font-bold text-[var(--text-primary)]">{money(point.sales)}</span></div>}
          <div className="pt-1 text-[10px] text-[var(--text-muted)]">Click bar for full cost breakdown</div>
        </div>
      ) : (
        <p className="max-w-[210px] text-[11px] leading-relaxed text-amber-500">{point?.reasons?.join('. ') || 'Daily profit is unavailable.'}</p>
      )}
    </div>
  );
}

function Toggle({ checked, onChange, children }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text-primary)]">
      <input type="checkbox" checked={checked} onChange={onChange} className="h-3.5 w-3.5 accent-emerald-500" />
      {children}
    </label>
  );
}

export default function DailyProfitChart({ productId }) {
  const initialRange = resolveClientDateRange('last_30d', true);
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);
  const [appliedRange, setAppliedRange] = useState(initialRange);
  const [ledger, setLedger] = useState(() => readStoredValue('looma_daily_pnl_ledger', 'PROJECTED'));
  const [includeFixed, setIncludeFixed] = useState(() => readStoredValue('looma_daily_pnl_fixed', 'true') !== 'false');
  const [options, setOptions] = useState(readOptions);
  const [showOptions, setShowOptions] = useState(false);
  const [report, setReport] = useState(null);
  const [selectedDate, setSelectedDate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api.getDailyPnl({
      startDate: appliedRange.start,
      endDate: appliedRange.end,
      productId
    }).then(data => {
      if (active) {
        setReport(data);
        setSelectedDate(null);
      }
    }).catch(err => {
      if (active && err.name !== 'AbortError') setError(err.message || 'Could not load daily P&L');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [appliedRange.start, appliedRange.end, productId]);

  const currentLedger = ledger === 'PROJECTED' ? 'projected' : 'liveActuals';
  const salesLabel = currentLedger === 'projected' ? 'Projected sales' : 'Net sales';
  const chartData = useMemo(() => {
    let cumulative = 0;
    let cumulativeAvailable = true;
    return (report?.rows || []).map(day => {
      const row = day[currentLedger];
      const available = includeFixed ? row.available : row.availableWithoutFixed;
      const profit = available ? (includeFixed ? row.ebitda : row.cm3) : null;
      if (!available) cumulativeAvailable = false;
      else if (cumulativeAvailable) cumulative = Number((cumulative + profit).toFixed(2));
      return {
        date: day.date,
        profit,
        sales: row.sales,
        cumulative: cumulativeAvailable ? cumulative : null,
        available,
        reasons: includeFixed ? row.reasons : row.reasonsWithoutFixed,
        detail: row
      };
    });
  }, [currentLedger, includeFixed, report]);

  const summary = useMemo(() => {
    const available = chartData.filter(day => day.available && Number.isFinite(day.profit));
    const profitable = available.filter(day => day.profit > 0).length;
    const losing = available.filter(day => day.profit < 0).length;
    return {
      available: available.length,
      unavailable: chartData.length - available.length,
      profitable,
      losing,
      best: available.reduce((best, day) => !best || day.profit > best.profit ? day : best, null),
      worst: available.reduce((worst, day) => !worst || day.profit < worst.profit ? day : worst, null)
    };
  }, [chartData]);

  const selected = chartData.find(day => day.date === selectedDate);
  const unavailableReasons = [...new Set(chartData.filter(day => !day.available).flatMap(day => day.reasons || []))];

  const applyPreset = preset => {
    const range = rangeForPreset(preset);
    setStartDate(range.start);
    setEndDate(range.end);
    setAppliedRange(range);
  };

  const applyCustomRange = () => {
    if (!startDate || !endDate || startDate > endDate) {
      setError('Choose a valid start and end date.');
      return;
    }
    const start = new Date(`${startDate}T00:00:00Z`);
    const end = new Date(`${endDate}T00:00:00Z`);
    if ((end - start) / 86400000 >= 366) {
      setError('Daily charts support ranges up to 366 days.');
      return;
    }
    setAppliedRange({ start: startDate, end: endDate });
  };

  const updateOption = key => event => {
    const next = { ...options, [key]: event.target.checked };
    setOptions(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
  };

  const changeLedger = value => {
    setLedger(value);
    try { localStorage.setItem('looma_daily_pnl_ledger', value); } catch {}
    setSelectedDate(null);
  };

  const toggleFixed = () => {
    setIncludeFixed(value => {
      try { localStorage.setItem('looma_daily_pnl_fixed', String(!value)); } catch {}
      return !value;
    });
  };

  const profitTotal = report?.totals?.[currentLedger]?.[includeFixed ? 'profitWithFixed' : 'profitWithoutFixed'];

  return (
    <section className="overflow-visible rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
      <div className="flex flex-col gap-4 border-b border-[var(--border)] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-emerald-500" />
              <h2 className="font-display text-sm font-extrabold tracking-tight text-[var(--text-primary)]">Daily Profit &amp; Loss</h2>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">Daily allocation for the selected range. Available totals reconcile to the selected period P&amp;L.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
              <button type="button" onClick={() => changeLedger('PROJECTED')} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition active:scale-[0.98] ${ledger === 'PROJECTED' ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs' : 'text-[var(--text-muted)]'}`}>
                <TrendingUp className="h-3.5 w-3.5 text-blue-500" />Projected
              </button>
              <button type="button" onClick={() => changeLedger('LIVE_ACTUALS')} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition active:scale-[0.98] ${ledger === 'LIVE_ACTUALS' ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs' : 'text-[var(--text-muted)]'}`}>
                <Activity className="h-3.5 w-3.5 text-emerald-500" />Live Actuals
              </button>
            </div>
            <button type="button" onClick={toggleFixed} className={`flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11px] font-bold transition active:scale-[0.98] ${includeFixed ? 'bg-[var(--surface-subtle)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`} title={includeFixed ? 'Fixed costs included' : 'Fixed costs excluded'}>
              <Building2 className={`h-3.5 w-3.5 ${includeFixed ? 'text-amber-500' : ''}`} />Fixed costs {includeFixed ? 'On' : 'Off'}
            </button>
            <div className="relative">
              <button type="button" aria-expanded={showOptions} onClick={() => setShowOptions(value => !value)} className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] active:scale-[0.98]">
                <SlidersHorizontal className="h-3.5 w-3.5" />Customize<ChevronDown className={`h-3 w-3 transition-transform ${showOptions ? 'rotate-180' : ''}`} />
              </button>
              {showOptions && (
                <div className="absolute right-0 top-full z-30 mt-2 w-56 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-xl">
                  <Toggle checked={options.cumulativeLine} onChange={updateOption('cumulativeLine')}>Running total line</Toggle>
                  <Toggle checked={options.salesLine} onChange={updateOption('salesLine')}>Daily sales line</Toggle>
                  <Toggle checked={options.summaryStrip} onChange={updateOption('summaryStrip')}>Summary strip</Toggle>
                  <Toggle checked={options.clickBreakdown} onChange={updateOption('clickBreakdown')}>Click for breakdown</Toggle>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESETS.map(preset => (
              <button key={preset.key} type="button" onClick={() => applyPreset(preset.key)} className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[10px] font-mono font-bold text-[var(--text-secondary)] transition hover:border-emerald-500/40 hover:text-[var(--text-primary)] active:scale-[0.98]">
                {preset.label}
              </button>
            ))}
            <span className="hidden px-1 text-[10px] text-[var(--text-muted)] sm:inline">Asia/Kolkata · max 366 days</span>
          </div>
          <form onSubmit={event => { event.preventDefault(); applyCustomRange(); }} className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
              From
              <input aria-label="Daily P&L start date" type="date" value={startDate || ''} max={getKolkataDateString()} onChange={event => setStartDate(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--app-bg)] px-2 py-1.5 font-mono text-[10px] text-[var(--text-primary)]" />
            </label>
            <label className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
              To
              <input aria-label="Daily P&L end date" type="date" value={endDate || ''} max={getKolkataDateString()} onChange={event => setEndDate(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--app-bg)] px-2 py-1.5 font-mono text-[10px] text-[var(--text-primary)]" />
            </label>
            <button type="submit" className="rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-[10px] font-bold text-[var(--brand-on-primary)] transition active:scale-[0.98]">Apply</button>
          </form>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {error && <div role="alert" className="mb-3 rounded-lg border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">{error}</div>}
        {loading ? (
          <div role="status" className="flex h-[280px] items-center justify-center gap-2 text-xs text-[var(--text-muted)]"><LoaderCircle className="h-4 w-4 animate-spin" />Calculating daily P&amp;L…</div>
        ) : error ? null : !report?.rows?.length ? (
          <div className="flex h-[280px] items-center justify-center text-sm text-[var(--text-muted)]">No days in this range.</div>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[10px] font-mono text-[var(--text-muted)]">{displayDate(appliedRange.start)} – {displayDate(appliedRange.end)} <span className="px-1">·</span> Period profit: <span className={`font-bold ${profitTotal == null ? 'text-amber-500' : profitTotal >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>{money(profitTotal)}</span></div>
              {loading && <span className="text-[10px] text-[var(--text-muted)]">Updating…</span>}
            </div>
            <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[9px] font-mono text-[var(--text-muted)]">
              <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-emerald-500" />Profit</span>
              {options.cumulativeLine && <span className="flex items-center gap-1.5"><i className="h-0.5 w-3 bg-violet-500" />Running total</span>}
              {options.salesLine && <span className="flex items-center gap-1.5"><i className="h-0.5 w-3 bg-blue-500" />{salesLabel}</span>}
              <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-rose-500" />Loss</span>
              <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-[var(--border)]" />Unavailable</span>
            </div>
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 8, right: 10, left: 0, bottom: 4 }}>
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} opacity={0.55} />
                  <ReferenceLine y={0} yAxisId="profit" stroke="var(--text-muted)" strokeOpacity={0.55} />
                  <XAxis dataKey="date" tickFormatter={value => new Date(`${value}T00:00:00Z`).getUTCDate() === 1 ? displayDate(value) : new Date(`${value}T00:00:00Z`).getUTCDate() % 5 === 0 ? String(new Date(`${value}T00:00:00Z`).getUTCDate()) : ''} tick={{ fontSize: 10, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} minTickGap={8} />
                  <YAxis yAxisId="profit" tickFormatter={compactMoney} tick={{ fontSize: 9, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} width={54} />
                  {(options.salesLine || options.cumulativeLine) && <YAxis yAxisId="secondary" orientation="right" tickFormatter={compactMoney} tick={{ fontSize: 9, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} width={54} />}
                  <Tooltip content={<DailyTooltip showSales={options.salesLine} salesLabel={salesLabel} />} cursor={{ fill: 'var(--hover)', opacity: 0.45 }} />
                  <Bar yAxisId="profit" dataKey="profit" name="Daily profit" maxBarSize={28} radius={[4, 4, 0, 0]} onClick={entry => {
                    const date = entry?.payload?.date ?? entry?.date;
                    if (options.clickBreakdown && date) setSelectedDate(date);
                  }}>
                    {chartData.map(day => <Cell key={day.date} fill={!day.available ? 'var(--border)' : day.profit >= 0 ? '#10B981' : '#F43F5E'} cursor={options.clickBreakdown ? 'pointer' : 'default'} />)}
                  </Bar>
                  {options.cumulativeLine && <Line yAxisId="secondary" type="monotone" dataKey="cumulative" name="Running total" stroke="#8B5CF6" strokeWidth={2} dot={false} connectNulls={false} />}
                  {options.salesLine && <Line yAxisId="secondary" type="monotone" dataKey="sales" name="Sales" stroke="#3B82F6" strokeWidth={1.5} dot={false} />}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-[var(--text-muted)]">
              {report.notes?.allocation} {currentLedger === 'liveActuals' ? report.notes?.actualFreight : ''}
            </p>

            {summary && options.summaryStrip && (
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Summary label="Profit days" value={summary.profitable} tint="text-emerald-500" />
                <Summary label="Loss days" value={summary.losing} tint="text-rose-500" />
                <Summary label="Unavailable" value={summary.unavailable} tint={summary.unavailable ? 'text-amber-500' : 'text-[var(--text-primary)]'} />
                <Summary label="Best day" value={summary.best ? `${displayDate(summary.best.date)} · ${money(summary.best.profit)}` : '—'} tint="text-emerald-500" />
                <Summary label="Worst day" value={summary.worst ? `${displayDate(summary.worst.date)} · ${money(summary.worst.profit)}` : '—'} tint="text-rose-500" />
              </div>
            )}

            {summary.unavailable > 0 && (
              <p className="mt-3 break-words rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[10px] leading-relaxed text-amber-600 dark:text-amber-400" aria-label="Unavailable day reasons">
                {summary.unavailable} day{summary.unavailable === 1 ? '' : 's'} unavailable: {unavailableReasons.join('. ')}.
              </p>
            )}

            {selected && options.clickBreakdown && (
              <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 sm:p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">Daily breakdown · {displayDate(selected.date)}</h3>
                    <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">{currentLedger === 'projected' ? 'Projected economics' : 'Live Actuals event ledger'} · {includeFixed ? 'fixed costs included' : 'fixed costs excluded'}</p>
                  </div>
                  <button type="button" onClick={() => setSelectedDate(null)} aria-label="Close daily breakdown" className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"><X className="h-4 w-4" /></button>
                </div>
                {!selected.available && <p className="mb-3 text-[11px] text-amber-600 dark:text-amber-400">{selected.reasons?.join('. ') || 'Daily profit is unavailable.'}</p>}
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 lg:grid-cols-5">
                  {SERIES.map(([key, label]) => (
                    <div key={key} className="flex min-w-0 items-center justify-between gap-2 border-b border-[var(--border)] py-1.5">
                      <span className="truncate text-[10px] text-[var(--text-muted)]">{label}</span>
                      <span className="whitespace-nowrap font-mono text-[10px] font-bold text-[var(--text-primary)]">{money(selected.detail[key])}</span>
                    </div>
                  ))}
                  <div className="flex min-w-0 items-center justify-between gap-2 border-b border-[var(--border)] py-1.5">
                    <span className="text-[10px] font-bold text-[var(--text-primary)]">Daily profit</span>
                    <span className={`whitespace-nowrap font-mono text-[10px] font-extrabold ${selected.available ? selected.profit >= 0 ? 'text-emerald-500' : 'text-rose-500' : 'text-amber-500'}`}>{selected.available ? money(selected.profit) : 'Unavailable'}</span>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Summary({ label, value, tint }) {
  return (
    <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
      <div className="text-[9px] font-mono uppercase tracking-wide text-[var(--text-muted)]">{label}</div>
      <div className={`mt-1 break-words text-[10px] font-mono font-extrabold sm:text-[11px] ${tint}`} title={String(value)}>{value}</div>
    </div>
  );
}

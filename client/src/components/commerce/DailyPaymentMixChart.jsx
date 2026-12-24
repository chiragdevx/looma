import React, { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { buildPaymentMix } from '../../utils/paymentMix';

const MEASURES = [['orders', 'Orders'], ['value', 'Value (₹)']];
const COD_COLOR = '#F59E0B';
const PREPAID_COLOR = '#10B981';
const tick = { fontSize: 10, fill: 'var(--text-muted)' };

const shortDate = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const percent = value => value == null ? '' : ` (${value}%)`;

function MixTooltip({ active, payload, format }) {
  const day = active && payload?.[0]?.payload;
  if (!day) return null;
  return (
    <div className="bg-[var(--surface)] text-[var(--text-primary)] p-3 rounded-2xl shadow-xl text-xs font-mono border border-[var(--border)] space-y-1 min-w-[150px]">
      <div className="text-[var(--text-muted)] text-[10px] uppercase font-semibold">{shortDate(day.date)}</div>
      <div className="font-bold text-sm">Total: {format(day.total)}</div>
      <div className="text-amber-700 dark:text-amber-400">COD: {format(day.cod)}{percent(day.codShare)}</div>
      <div className="text-emerald-700 dark:text-emerald-400">Prepaid: {format(day.prepaid)}</div>
    </div>
  );
}

export default function DailyPaymentMixChart({ salesTrend }) {
  const [measure, setMeasure] = useState('orders');
  const mix = useMemo(() => buildPaymentMix(salesTrend, measure), [salesTrend, measure]);
  const format = value => measure === 'value'
    ? `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : Number(value).toLocaleString('en-IN');
  const axis = value => measure === 'value' && value >= 1000 ? `₹${Number((value / 1000).toFixed(1))}k` : format(value);

  return (
    <div className="h-full flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono font-bold whitespace-nowrap">
          <span className="text-[var(--text-primary)]">Total {format(mix.total)}</span>
          {[['COD', mix.cod, mix.codShare, COD_COLOR], ['Prepaid', mix.prepaid, mix.prepaidShare, PREPAID_COLOR]].map(([label, amount, ratio, color]) => (
            <span key={label} className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} />
              {label} {format(amount)}{percent(ratio)}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1 bg-[var(--surface-subtle)] p-0.5 rounded-lg border border-[var(--border)] font-bold" role="group" aria-label="Show bars as">
          {MEASURES.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={measure === key}
              onClick={() => setMeasure(key)}
              className={`px-2.5 py-1 rounded-md cursor-pointer active:scale-[0.98] transition-transform duration-100 ease-out ${
                measure === key ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 min-h-0" role="img" aria-label={`Daily COD and prepaid ${measure === 'value' ? 'order value' : 'orders'}: COD ${format(mix.cod)}, prepaid ${format(mix.prepaid)}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={mix.days} margin={{ top: 6, right: 10, left: -15, bottom: 0 }} maxBarSize={36}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.6} />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={tick} axisLine={false} tickLine={false} minTickGap={12} />
            <YAxis allowDecimals={false} tickFormatter={axis} tick={tick} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: 'var(--surface-subtle)' }} content={<MixTooltip format={format} />} />
            <Bar dataKey="prepaid" name="Prepaid" stackId="payment" fill={PREPAID_COLOR} />
            <Bar dataKey="cod" name="COD" stackId="payment" fill={COD_COLOR} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

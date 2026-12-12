import React from 'react';
import { MapPin } from 'lucide-react';
import InfoTooltip from '../InfoTooltip';

export default function StateGeographicTable({ states = [], totalOrders }) {
  if (!states || states.length === 0) {
    return (
      <div className="p-8 text-center text-[var(--text-muted)] text-xs font-mono">
        No state geographic records found for the selected period.
      </div>
    );
  }

  const mappedOrders = states.reduce((sum, state) => sum + state.volume, 0);
  const volumeTotal = Math.max(totalOrders ?? mappedOrders, mappedOrders, 1);

  return (
    <div className="overflow-x-auto">
      {totalOrders > mappedOrders && (
        <p className="px-3 py-2 text-xs text-[var(--text-muted)]">
          Destination state available for {mappedOrders.toLocaleString('en-IN')} of {totalOrders.toLocaleString('en-IN')} scoped orders
        </p>
      )}
      <table className="w-full text-left text-xs border-collapse">
        <thead>
          <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
            <th className="py-3 px-3">
              <div className="flex items-center gap-1">
                <span>State / Region</span>
                <InfoTooltip text="Customer destination delivery state or union territory" />
              </div>
            </th>
            <th className="py-3 px-3 text-right">
              <div className="flex items-center justify-end gap-1">
                <span>Orders</span>
                <InfoTooltip metricKey="placedOrders" />
              </div>
            </th>
            <th className="py-3 px-3">
              <div className="flex items-center gap-1">
                <span>Volume Share</span>
                <InfoTooltip text="State share of all scoped orders in the selected period" />
              </div>
            </th>
            <th className="py-3 px-3 text-right">
              <div className="flex items-center justify-end gap-1">
                <span>GMV</span>
                <InfoTooltip metricKey="grossPlacedGmv" />
              </div>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)] font-sans">
          {states.map((s, i) => {
            const share = ((s.volume / volumeTotal) * 100).toFixed(1);

            return (
              <tr key={i} className="hover:bg-[var(--hover)] transition-colors">
                <td className="py-3 px-3 font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <span className="text-[var(--text-muted)] font-mono text-[10px] w-4">{i + 1}.</span>
                  <MapPin className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                  <span>{s.state}</span>
                </td>
                <td className="py-3 px-3 text-right font-mono font-bold text-[var(--text-primary)]">
                  {s.volume.toLocaleString('en-IN')}
                </td>
                <td className="py-3 px-3 w-40">
                  <div className="w-full bg-[var(--surface-subtle)] rounded-full h-2 overflow-hidden border border-[var(--border)]" title={`${share}% of scoped orders`} role="img" aria-label={`${share}% of scoped orders`}>
                    <div 
                      className="bg-blue-600 h-2 rounded-full transition-all"
                      style={{ width: `${share}%` }}
                    ></div>
                  </div>
                </td>
                <td className="py-3 px-3 text-right font-mono font-bold text-[var(--text-primary)]">
                  {s.gmv == null ? 'Not Available' : `₹${s.gmv.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

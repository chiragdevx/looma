import React from 'react';
import InfoTooltip from '../InfoTooltip';

export default function DeliveryCohortTable({ cohorts = [] }) {
  if (!cohorts || cohorts.length === 0) {
    return (
      <div className="p-8 text-center text-[var(--text-muted)] text-xs font-mono">
        No delivery cohort records found for the selected period.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs border-collapse">
        <thead>
          <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
            <th className="py-3 px-3">
              <div className="flex items-center gap-1">
                <span>Order Date</span>
                <InfoTooltip text="Customer order placement cohort date" />
              </div>
            </th>
            <th className="py-3 px-3 text-right">
              <div className="flex items-center justify-end gap-1">
                <span>Dispatched</span>
                <InfoTooltip metricKey="scopedOrders" />
              </div>
            </th>
            <th className="py-3 px-3 text-right">
              <div className="flex items-center justify-end gap-1">
                <span>Delivered</span>
                <InfoTooltip metricKey="deliveredOrders" />
              </div>
            </th>
            <th className="py-3 px-3 text-right">
              <div className="flex items-center justify-end gap-1">
                <span>In Transit</span>
                <InfoTooltip metricKey="inTransitAndNdr" />
              </div>
            </th>
            <th className="py-3 px-3 text-right">
              <div className="flex items-center justify-end gap-1">
                <span>RTO</span>
                <InfoTooltip metricKey="rtoOrders" />
              </div>
            </th>
            <th className="py-3 px-3 text-right">
              <div className="flex items-center justify-end gap-1">
                <span>Delivery %</span>
                <InfoTooltip text="Delivered orders divided by delivered orders plus completed returns. In-progress orders stay open." />
              </div>
            </th>
            <th className="py-3 px-3 text-center">
              <div className="flex items-center justify-center gap-1">
                <span>Cohort Health</span>
                <InfoTooltip metricKey="outcomeMaturity" />
              </div>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)] font-sans">
          {cohorts.map((c, i) => {
            const openOrders = c.open ?? c.inTransit;
            const isFresh = openOrders > 0;
            const delRate = c.deliveryRate;
            const isGood = delRate >= 75;
            const isWarning = delRate >= 60 && delRate < 75;

            return (
              <tr key={i} className="hover:bg-[var(--hover)] transition-colors">
                <td className="py-3 px-3 font-mono font-bold text-[var(--text-primary)]">
                  {c.date}
                </td>
                <td className="py-3 px-3 text-right font-mono font-semibold text-[var(--text-primary)]">
                  {c.total}
                </td>
                <td className="py-3 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                  {c.delivered}
                </td>
                <td className="py-3 px-3 text-right font-mono text-blue-600 dark:text-blue-400">
                  {c.inTransit}
                </td>
                <td className="py-3 px-3 text-right font-mono text-rose-600 dark:text-rose-400">
                  {c.rto}
                </td>
                <td className="py-3 px-3 text-right font-mono font-bold">
                  <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] font-mono border ${
                    delRate == null ? 'text-[var(--text-muted)] border-[var(--border)]' :
                    isGood ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25' :
                    isWarning ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25' :
                    'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25'
                  }`}>
                    {delRate == null ? 'Not Available' : `${delRate}%`}
                  </span>
                </td>
                <td className="py-3 px-3 text-center">
                  {isFresh ? (
                    <span className="text-[10px] text-blue-600 dark:text-blue-400 font-mono font-semibold">
                      Fulfilling ({openOrders} open)
                    </span>
                  ) : (
                    <span className="text-[10px] text-[var(--text-muted)] font-mono">
                      Settled
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

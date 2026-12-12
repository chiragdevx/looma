import React from 'react';

/**
 * Basic shimmer block skeleton
 */
export function Skeleton({ className = '', style = {} }) {
  return (
    <div
      className={`animate-pulse bg-[var(--surface-subtle)] dark:bg-white/[0.06] rounded-md ${className}`}
      style={style}
    />
  );
}

/**
 * Shimmer placeholder for single line of text
 */
export function TextSkeleton({ width = 'w-24', height = 'h-4', className = '' }) {
  return <Skeleton className={`${width} ${height} ${className}`} />;
}

/**
 * Sleek shimmer placeholder for KPI Metric Cards
 */
export function KpiSkeleton({ count = 1, className = '' }) {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className={`gp-card p-3.5 sm:p-4 flex flex-col justify-between min-w-0 bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xs ${className}`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-3.5 w-24 rounded" />
              <Skeleton className="h-5 w-5 rounded-lg" />
            </div>
            <div className="mt-3">
              <Skeleton className="h-7 w-32 rounded-lg" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-[var(--border)] flex items-center justify-between">
            <Skeleton className="h-3 w-20 rounded" />
            <Skeleton className="h-3 w-12 rounded" />
          </div>
        </div>
      ))}
    </>
  );
}

/**
 * Shimmer placeholder for Chart Panels
 */
export function ChartSkeleton({ height = 'h-64', className = '' }) {
  return (
    <div className={`p-4 bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xs flex flex-col justify-between ${height} ${className}`}>
      <div className="flex items-center justify-between mb-4">
        <Skeleton className="h-4 w-36 rounded" />
        <div className="flex gap-2">
          <Skeleton className="h-6 w-16 rounded-lg" />
          <Skeleton className="h-6 w-16 rounded-lg" />
        </div>
      </div>
      <div className="flex-1 flex items-end gap-2 pb-2 px-2">
        {Array.from({ length: 12 }).map((_, idx) => {
          const heights = ['35%', '60%', '45%', '80%', '55%', '90%', '70%', '40%', '65%', '85%', '50%', '75%'];
          return (
            <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
              <Skeleton
                className="w-full rounded-t-sm"
                style={{ height: heights[idx % heights.length] }}
              />
              <Skeleton className="h-2 w-full max-w-[20px] rounded" />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Shimmer placeholder for Tabular Data
 */
export function TableSkeleton({ rows = 5, cols = 5, className = '' }) {
  return (
    <div className={`overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] ${className}`}>
      <table className="w-full text-left text-xs border-collapse">
        <thead>
          <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)]/70">
            {Array.from({ length: cols }).map((_, c) => (
              <th key={c} className="py-3 px-4">
                <Skeleton className="h-3 w-20 rounded" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {Array.from({ length: rows }).map((_, r) => (
            <tr key={r}>
              {Array.from({ length: cols }).map((_, c) => (
                <td key={c} className="py-3.5 px-4">
                  <Skeleton
                    className="h-3.5 rounded"
                    style={{ width: `${Math.floor(50 + ((r * 17 + c * 31) % 45))}%` }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Shimmer placeholder for generic Section Cards
 */
export function CardSkeleton({ height = 'h-40', className = '' }) {
  return (
    <div className={`p-4 bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xs space-y-3 ${height} ${className}`}>
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-32 rounded" />
        <Skeleton className="h-4 w-16 rounded" />
      </div>
      <Skeleton className="h-10 w-full rounded-xl" />
      <div className="grid grid-cols-3 gap-2 pt-2">
        <Skeleton className="h-8 rounded-lg" />
        <Skeleton className="h-8 rounded-lg" />
        <Skeleton className="h-8 rounded-lg" />
      </div>
    </div>
  );
}

import React, { useState, useEffect, useMemo } from 'react';
import { X, Calendar, Lock, Loader2, Search, Layers, Box, AlertCircle } from 'lucide-react';
import { api } from '../../utils/api';
import { TrendIndicator } from '../ui/TrendIndicator';

/**
 * Delivery Rate History Modal
 * Shows month-wise COD / Prepaid / Blended delivery rates for:
 * 1. Collective Portfolio (all months)
 * 2. Product-Wise Matrix (SKU × Month breakdown with search)
 * 3. Individual SKU Grain (when launched from a product row)
 * 
 * Historical closed months are automatically locked (FROZEN) once terminal.
 */
export function DeliveryRateHistoryModal({ isOpen, onClose, sku = null, skuName = null, provider, productId, paymentMode }) {
  const [activeTab, setActiveTab] = useState('portfolio'); // 'portfolio' | 'products'
  const [portfolioHistory, setPortfolioHistory] = useState([]);
  const [productHistory, setProductHistory] = useState([]);
  const [coverage, setCoverage] = useState(null);
  const [snapshotMode, setSnapshotMode] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  useEffect(() => {
    if (!isOpen) return;

    let active = true;
    const fetchHistory = async () => {
      setIsLoading(true);
      setHistoryError('');
      setPortfolioHistory([]);
      setProductHistory([]);
      setCoverage(null);
      setSnapshotMode(null);
      try {
        const res = await api.getMonthlyCohortHistory({ sku, provider, productId, paymentMode });
        if (!active) return;
        const data = res?.data || res;
        
        const portList = data?.portfolioHistory || [];
        const prodList = data?.productBlendedHistory || data?.skuHistory || [];
        setCoverage(data?.coverage ?? null);
        setSnapshotMode(data?.snapshotMode ?? null);

        // Sort newest month first
        const sortedPort = [...portList].sort((a, b) => b.month.localeCompare(a.month));
        const withMoMPort = sortedPort.map((item, idx) => {
          const nextItem = sortedPort[idx + 1];
          const [year, month] = item.month.split('-').map(Number);
          const previousMonthCovered = data?.snapshotMode !== 'OBSERVED' || (
            Number.isInteger(year) && month >= 1 && month <= 12
            && nextItem?.month === new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7)
          );
          const rate = item.blendedDeliveryRate ?? item.blendedRate ?? item.cohortRealizationRate ?? item.finalDeliveryRate ?? null;
          const prevRate = nextItem
            ? (nextItem.blendedDeliveryRate ?? nextItem.blendedRate ?? nextItem.cohortRealizationRate ?? nextItem.finalDeliveryRate ?? null)
            : null;
          const momChange = previousMonthCovered && rate !== null && prevRate !== null ? Number((rate - prevRate).toFixed(1)) : null;
          return { ...item, rate, momChange };
        });

        setPortfolioHistory(withMoMPort);
        setProductHistory(prodList);
        if (sku) {
          setActiveTab('products');
        } else {
          setActiveTab('portfolio');
        }
      } catch (err) {
        if (active) setHistoryError(err.message || 'Could not load delivery history.');
      } finally {
        if (active) setIsLoading(false);
      }
    };

    fetchHistory();
    return () => { active = false; };
  }, [isOpen, sku, provider, productId, paymentMode]);

  // Filtered product history
  const filteredProducts = useMemo(() => {
    if (!productHistory || productHistory.length === 0) return [];
    if (!searchTerm.trim()) return productHistory;
    const q = searchTerm.toLowerCase();
    return productHistory.filter(p => 
      (p.sku && p.sku.toLowerCase().includes(q)) || 
      (p.month && p.month.toLowerCase().includes(q))
    );
  }, [productHistory, searchTerm]);

  if (!isOpen) return null;

  const availableSources = coverage?.filter(source => source.available) ?? [];
  const unavailableSources = coverage?.filter(source => !source.available) ?? [];
  const historyUnavailable = Boolean(historyError) || (coverage !== null && availableSources.length === 0);
  const formatOrders = value => value == null ? 'Not Available' : `${Number(value).toLocaleString('en-IN')} orders`;

  const formatMonthName = (monthStr) => {
    if (!monthStr) return '—';
    try {
      const [year, month] = monthStr.split('-');
      const d = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
      return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    } catch {
      return monthStr;
    }
  };

  const formatRate = (val) => {
    if (val == null || isNaN(Number(val))) return 'Not Available';
    return Number(val).toFixed(1) + '%';
  };

  const formatCurrency = (val) => {
    if (val == null) return 'Not Available';
    const num = Number(val);
    if (num >= 100000) return `₹${(num / 100000).toFixed(2)}L`;
    if (num >= 1000) return `₹${(num / 1000).toFixed(1)}k`;
    return `₹${Math.round(num).toLocaleString('en-IN')}`;
  };

  const StatusBadge = ({ status }) => {
    if (status === 'OBSERVED') return <span className="text-xs text-[var(--text-muted)]">Observed</span>;
    if (status === 'FROZEN') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
          <Lock className="h-2.5 w-2.5" /> Locked
        </span>
      );
    }
    if (status === 'OPEN') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
          <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse" /> Live
        </span>
      );
    }
    if (status === 'CLOSE_BLOCKED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
          <AlertCircle className="h-2.5 w-2.5" /> Pending
        </span>
      );
    }
    return null;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {historyError && <p role="alert" className="p-4 text-sm text-rose-600 dark:text-rose-400">{historyError}</p>}

        {/* Modal Header */}
        <div className="p-5 border-b border-[var(--border)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-forest/10 text-forest dark:text-ecru">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  Delivery Rate History
                </h3>
                {sku && (
                  <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]">
                    {sku}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {sku 
                  ? `${skuName || sku} · Month-wise COD / Prepaid / Blended realization rates` 
                  : 'Month-by-month delivery rates for the selected sources'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* View Switcher & Search Bar (Only when viewing portfolio) */}
        {!sku && (
          <div className="px-5 py-3 border-b border-[var(--border)] bg-[var(--surface-subtle)]/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
              <button
                onClick={() => setActiveTab('portfolio')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  activeTab === 'portfolio'
                    ? 'bg-forest text-white shadow-xs dark:bg-ecru dark:text-forest'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Portfolio Collective ({portfolioHistory.length})</span>
              </button>
              <button
                onClick={() => setActiveTab('products')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  activeTab === 'products'
                    ? 'bg-forest text-white shadow-xs dark:bg-ecru dark:text-forest'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Box className="h-3.5 w-3.5" />
                <span>Product SKU Matrix ({productHistory.length})</span>
              </button>
            </div>

            {activeTab === 'products' && (
              <div className="relative flex-1 max-w-xs">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  type="text"
                  placeholder="Filter by SKU or month…"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>
            )}
          </div>
        )}

        {/* Modal Body */}
        <div className="p-5 flex-1 overflow-y-auto">
          {unavailableSources.length > 0 && (
            <p role="status" className="mb-3 text-xs text-[var(--text-secondary)]">
              {availableSources.length > 0 && `Showing ${availableSources.map(source => source.name).join(', ')}. `}
              {unavailableSources.map(source => source.message).filter(Boolean).join(' ')}
            </p>
          )}
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 text-[var(--text-muted)] gap-2">
              <Loader2 className="h-7 w-7 animate-spin text-forest dark:text-ecru" />
              <span className="text-xs font-medium">Computing historical delivery cohorts…</span>
            </div>
          ) : activeTab === 'portfolio' ? (
              <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] uppercase tracking-wider font-mono text-[10px]">
                      <th className="py-3 px-4 font-bold">Month</th>
                      <th className="py-3 px-3 font-bold text-right">Orders / GMV</th>
                      <th className="py-3 px-3 font-bold text-right">COD Delivery</th>
                      <th className="py-3 px-3 font-bold text-right">Prepaid Delivery</th>
                      <th className="py-3 px-3 font-bold text-right">Blended Delivery</th>
                      <th className="py-3 px-3 font-bold text-right">vs Prior Month</th>
                      <th className="py-3 px-3 font-bold text-center">Lock Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)] font-sans">
                    {portfolioHistory.length === 0 && (
                      <tr><td colSpan={7} className="py-12 text-center text-[var(--text-muted)]">
                        {historyUnavailable ? 'Not Available' : 'No monthly portfolio records found.'}
                      </td></tr>
                    )}
                    {portfolioHistory.map((row) => (
                      <tr key={row.month} className="hover:bg-[var(--surface-subtle)]/50 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-[var(--text-primary)]">
                          <div className="flex items-center gap-2">
                            <span>{formatMonthName(row.month)}</span>
                            {row.isCurrentMonth && (
                              <span className="text-[9px] font-bold text-blue-500 bg-blue-500/10 px-1.5 py-0.2 rounded">
                                CURRENT
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="font-mono font-bold text-[var(--text-primary)]">
                            {formatOrders(row.totalOrders)}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)] font-mono">
                            {formatCurrency(row.totalGmv)}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="font-mono font-semibold text-[var(--text-primary)]">
                            {formatRate(row.historicalCodRate ?? row.codRate)}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)] font-mono">
                            {formatOrders(row.codOrders)}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="font-mono font-semibold text-[var(--text-primary)]">
                            {formatRate(row.historicalPrepaidRate ?? row.prepaidRate)}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)] font-mono">
                            {formatOrders(row.prepaidOrders)}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="font-mono font-extrabold text-[var(--text-primary)] text-sm">
                            {formatRate(row.rate)}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          {row.momChange == null ? 'Not Available' : <TrendIndicator value={row.momChange} unit="pp" isGoodWhen="up" />}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <StatusBadge status={row.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
          ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] uppercase tracking-wider font-mono text-[10px]">
                      <th className="py-3 px-4 font-bold">SKU</th>
                      <th className="py-3 px-3 font-bold">Month</th>
                      <th className="py-3 px-3 font-bold text-right">Placed Orders</th>
                      <th className="py-3 px-3 font-bold text-right">COD Rate</th>
                      <th className="py-3 px-3 font-bold text-right">Prepaid Rate</th>
                      <th className="py-3 px-3 font-bold text-right">Blended Rate</th>
                      <th className="py-3 px-3 font-bold text-center">Lock Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)] font-sans">
                    {filteredProducts.length === 0 && (
                      <tr><td colSpan={7} className="py-12 text-center text-[var(--text-muted)]">
                        {historyUnavailable ? 'Not Available' : 'No product-level history matches your search.'}
                      </td></tr>
                    )}
                    {filteredProducts.map((row, idx) => (
                      <tr key={`${row.sku}_${row.month}_${idx}`} className="hover:bg-[var(--surface-subtle)]/50 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-[var(--text-primary)]">
                          {row.sku}
                        </td>
                        <td className="py-3 px-3 text-[var(--text-secondary)] font-medium">
                          {formatMonthName(row.month)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-[var(--text-primary)]">
                          {row.placedOrders ?? 'Not Available'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[var(--text-secondary)]">
                          {formatRate(row.codRate ?? row.historicalCodRate)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[var(--text-secondary)]">
                          {formatRate(row.prepaidRate ?? row.historicalPrepaidRate)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-[var(--text-primary)]">
                          {formatRate(row.cohortRealizationRate ?? row.blendedDeliveryRate ?? row.finalDeliveryRate)}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <StatusBadge status={row.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-[var(--border)] bg-[var(--surface-subtle)]/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--text-muted)] shrink-0">
          <div className="flex items-center gap-2">
            {snapshotMode === 'OBSERVED'
              ? <span>Observed rates use deliveries and RTOs, including returns in progress, reported by the selected sources.</span>
              : <>
                  <Lock className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span><strong>Locked (FROZEN)</strong> covers finalized months with 0 unresolved orders. <strong>Live</strong> tracks the current month.</span>
                </>}
          </div>
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] font-semibold hover:bg-[var(--surface-subtle)] transition-colors shadow-2xs"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
}

export default DeliveryRateHistoryModal;

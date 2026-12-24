import React, { useState, useEffect, useMemo } from 'react';
import { 
  ScatterChart, 
  Scatter, 
  XAxis, 
  YAxis, 
  ZAxis, 
  Tooltip, 
  ResponsiveContainer, 
  ReferenceLine, 
  Cell 
} from 'recharts';
import { 
  Sparkles, 
  TrendingUp, 
  AlertTriangle, 
  XCircle, 
  CheckCircle2, 
  LayoutGrid, 
  Table, 
  ArrowRight, 
  Play, 
  Image as ImageIcon, 
  Layers, 
  Search, 
  Store, 
  ShoppingBag, 
  ExternalLink,
  SlidersHorizontal,
  Eye,
  X,
  Maximize2,
  Minimize2,
  RefreshCw,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown
} from 'lucide-react';
import { THRESHOLD_NOTES } from '../../utils/adEconomics';
import InfoTooltip from '../InfoTooltip';
import { api } from '../../utils/api';
import AdFormatBadge from './AdFormatBadge';
import AdStatusBadge from './AdStatusBadge';

export default function ScalingMatrix({ 
  data = [], 
  onSelectAd = null, 
  onSelectSku = null, 
  includeGst = true 
}) {
  const [viewMode, setViewMode] = useState('matrix'); // 'matrix' | 'scorecard'
  const [selectedTier, setSelectedTier] = useState('ALL'); // 'ALL' | 'PROFITABLE' | 'AVERAGE' | 'LOSS_MAKING'
  const [xAxisMetric, setXAxisMetric] = useState('roi'); // 'roi' | 'spend'
  const [isFullScale, setIsFullScale] = useState(false); // Outlier compression vs full scale
  const [searchQuery, setSearchQuery] = useState('');
  const [tableSortField, setTableSortField] = useState(null);
  const [tableSortDirection, setTableSortDirection] = useState(null); // 'desc' | 'asc' | null
  const [previewItem, setPreviewItem] = useState(null); // Ad / Group item selected for quick preview modal
  const [previewCreativeData, setPreviewCreativeData] = useState(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  // Fetch live ad creative preview from backend whenever previewItem opens
  useEffect(() => {
    if (!previewItem) {
      setPreviewCreativeData(null);
      setIsLoadingPreview(false);
      return;
    }

    let isMounted = true;
    setIsLoadingPreview(true);

    const fetchPreview = async () => {
      try {
        const targetAd = previewItem.isGroup 
          ? (previewItem.childAds?.[0] || previewItem)
          : previewItem;

        const res = await api.getAdCreativePreview({
          adId: targetAd.adId || targetAd.id || previewItem.adId || previewItem.id || '',
          adName: targetAd.adName || previewItem.adName || '',
          sku: previewItem.driverSku || '',
          productName: previewItem.driverProductName || '',
          productPrice: previewItem.aov ?? '',
          productImage: previewItem.driverProductImage || ''
        });

        const preview = (res && res.data !== undefined) ? res.data : res;
        if (isMounted && preview && preview.success !== false) {
          setPreviewCreativeData(preview);
        }
      } catch (err) {
        console.warn('Failed to fetch quick ad creative preview:', err);
      } finally {
        if (isMounted) setIsLoadingPreview(false);
      }
    };

    fetchPreview();
    return () => { isMounted = false; };
  }, [previewItem?.id, previewItem?.adName, previewItem?.driverSku]);

  // Handle ESC key and scroll lock for quick preview modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && previewItem) {
        setPreviewItem(null);
      }
    };
    if (previewItem) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [previewItem]);

  const tierColors = {
    PROFITABLE: '#10B981',   // Emerald
    AVERAGE: '#3B82F6',      // Blue
    LOSS_MAKING: '#EF4444',  // Rose
    INCOMPLETE: '#94A3B8'    // Slate
  };

  // Counts by performance tier
  const countsByTier = useMemo(() => {
    const counts = {
      ALL: data.length,
      PROFITABLE: 0,
      AVERAGE: 0,
      LOSS_MAKING: 0,
      INCOMPLETE: 0
    };
    for (const d of data) {
      const tier = d.tier || 'AVERAGE';
      if (counts[tier] !== undefined) {
        counts[tier]++;
      } else {
        counts.AVERAGE++;
      }
    }
    return counts;
  }, [data]);

  // Max calculations for domains
  const maxSpend = useMemo(() => {
    if (!data.length) return 5000;
    const max = Math.max(...data.map(d => d.spend || 0));
    return Math.ceil(max * 1.1);
  }, [data]);

  const rawMaxRoas = useMemo(() => {
    if (!data.length) return 5;
    return Math.max(...data.map(d => d.roas || 0));
  }, [data]);

  // Statistical outlier threshold (clamping at 6.5x for standard view to prevent 41x squishing)
  const chartMaxRoas = useMemo(() => {
    if (isFullScale) return Math.ceil(rawMaxRoas + 1);
    return Math.min(6.5, Math.ceil(rawMaxRoas + 1));
  }, [rawMaxRoas, isFullScale]);

  // Filtered and clamped data for scatter chart
  const filteredData = useMemo(() => {
    let list = data;
    if (selectedTier !== 'ALL') {
      list = list.filter(d => (d.tier || 'AVERAGE') === selectedTier);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(d => 
        (d.adName && d.adName.toLowerCase().includes(q)) ||
        (d.driverSku && d.driverSku.toLowerCase().includes(q)) ||
        (d.driverProductName && d.driverProductName.toLowerCase().includes(q))
      );
    }

    return list.map(d => {
      const isOutlier = d.roas > chartMaxRoas && !isFullScale;
      return {
        ...d,
        // When in standard view, clamp plot Y coordinate to ceiling so dots remain visible
        plotRoas: isOutlier ? chartMaxRoas : d.roas,
        isOutlier
      };
    });
  }, [data, selectedTier, searchQuery, chartMaxRoas, isFullScale]);

  // Single-product threshold detection: only display horizontal lines if ALL filtered ads belong to a single product
  const singleProductBreakEvenRoas = useMemo(() => {
    const skus = new Set(filteredData.map(d => d.driverSku).filter(Boolean));
    if (skus.size === 1 && filteredData[0]?.breakEvenRoas) {
      return Number(filteredData[0].breakEvenRoas);
    }
    return null;
  }, [filteredData]);

  const singleProductTargetRoas = useMemo(() => {
    const skus = new Set(filteredData.map(d => d.driverSku).filter(Boolean));
    if (skus.size === 1 && filteredData[0]?.targetRoas) {
      return Number(filteredData[0].targetRoas);
    }
    return null;
  }, [filteredData]);

  // 3-State Table Sorting: Descending -> Ascending -> Default
  const handleTableSort = (field) => {
    if (tableSortField !== field) {
      setTableSortField(field);
      setTableSortDirection('desc'); // 1st click: Descending (highest first)
    } else if (tableSortDirection === 'desc') {
      setTableSortDirection('asc');  // 2nd click: Ascending (lowest first)
    } else {
      setTableSortField(null);       // 3rd click: Reset to default order
      setTableSortDirection(null);
    }
  };

  const sortedTableData = useMemo(() => {
    if (!tableSortField || !tableSortDirection) return filteredData;
    return [...filteredData].sort((a, b) => {
      let aVal = a[tableSortField];
      let bVal = b[tableSortField];

      if (tableSortField === 'driverProductName') {
        aVal = a.driverProductName || a.driverSku || '';
        bVal = b.driverProductName || b.driverSku || '';
      }

      if (typeof aVal === 'string' || typeof bVal === 'string') {
        aVal = (aVal || '').toLowerCase();
        bVal = (bVal || '').toLowerCase();
        if (aVal < bVal) return tableSortDirection === 'asc' ? -1 : 1;
        if (aVal > bVal) return tableSortDirection === 'asc' ? 1 : -1;
        return 0;
      }

      aVal = aVal === null || aVal === undefined ? (tableSortDirection === 'asc' ? Infinity : -Infinity) : Number(aVal);
      bVal = bVal === null || bVal === undefined ? (tableSortDirection === 'asc' ? Infinity : -Infinity) : Number(bVal);
      return tableSortDirection === 'asc' ? aVal - bVal : bVal - aVal;
    });
  }, [filteredData, tableSortField, tableSortDirection]);

  // Rich Interactive Tooltip on Scatter Plot Hover
  const CustomTooltip = ({ active, payload }) => {
    if (active && payload && payload.length) {
      const d = payload[0].payload;
      const tier = d.tier || 'AVERAGE';
      const tierColor = tierColors[tier] || '#3B82F6';
      const isVideo = d.mediaType === 'VIDEO';

      return (
        <div className="bg-[var(--surface)] text-[var(--text-primary)] p-3.5 rounded-2xl shadow-2xl border border-[var(--border)] min-w-[280px] max-w-[340px] space-y-3 pointer-events-none z-50 backdrop-blur-xl animate-scaleIn">
          {/* Top Section: Driver Product Identity */}
          <div className="flex items-center gap-2.5 pb-2 border-b border-[var(--border)]">
            <div className="relative w-10 h-10 min-w-[40px] min-h-[40px] rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] overflow-hidden shrink-0 flex items-center justify-center shadow-xs">
              {d.driverProductImage ? (
                <img 
                  src={d.driverProductImage} 
                  alt={d.driverProductName || d.driverSku || 'Product'}
                  className="w-full h-full object-cover"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              ) : (
                <ShoppingBag className="w-4 h-4 text-[var(--text-muted)] opacity-60" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <Store className="w-2.5 h-2.5" />
                  <span className="truncate">{d.driverSku || 'SKU'}</span>
                </span>
                {d.driverDeliveryRate !== null && d.driverDeliveryRate !== undefined && (
                  <span className={`text-[10px] font-mono font-bold ${d.driverDeliveryRate >= 70 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {d.driverDeliveryRate}% Del.
                  </span>
                )}
              </div>
              <h5 className="text-xs font-bold text-[var(--text-primary)] truncate" title={d.driverProductName || d.driverSku}>
                {d.driverProductName || d.driverSku}
              </h5>
            </div>
          </div>

          {/* Middle Section: Ad Creative Preview & Tier */}
          <div className="flex items-start gap-2.5 bg-[var(--surface-subtle)]/70 p-2 rounded-xl border border-[var(--border)]">
            <div className="relative w-14 h-14 min-w-[56px] min-h-[56px] rounded-lg bg-black/40 border border-[var(--border)] overflow-hidden shrink-0 flex items-center justify-center">
              {(d.driverProductImage || d.thumbnailUrl) ? (
                <img 
                  src={d.driverProductImage || d.thumbnailUrl} 
                  alt={d.adName}
                  className="w-full h-full object-cover"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              ) : (
                <ImageIcon className="w-5 h-5 text-[var(--text-muted)] opacity-60" />
              )}
              {/* Media Pill Overlay */}
              <div className="absolute bottom-1 left-1">
                <AdFormatBadge ad={d} />
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 mb-1">
                {d.isGroup ? (
                  <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20 flex items-center gap-1">
                    <Layers className="w-2.5 h-2.5" />
                    <span>Group ({d.adCount} Ads)</span>
                  </span>
                ) : (
                  <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-[var(--surface)] text-[var(--text-secondary)] border border-[var(--border)]">
                    Single Ad
                  </span>
                )}

                <AdStatusBadge status={d.adStatus || d.effectiveStatus || d.status} size="xs" />

                <span 
                  className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold"
                  style={{ 
                    backgroundColor: `${tierColor}18`, 
                    color: tierColor,
                    border: `1px solid ${tierColor}35`
                  }}
                >
                  {tier === 'PROFITABLE' && '🔥 Profitable'}
                  {tier === 'AVERAGE' && '⚡ Average'}
                  {tier === 'LOSS_MAKING' && '🛑 Loss Making'}
                  {tier === 'INCOMPLETE' && '⏳ Not Rated'}
                </span>
              </div>

              <h6 className="text-xs font-extrabold text-[var(--text-primary)] line-clamp-2 leading-snug">
                {d.adName}
              </h6>
            </div>
          </div>

          {/* Bottom Section: Insightful Metrics Grid */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] pt-0.5">
            <div>
              <span className="text-[var(--text-muted)] text-[10px] block">Est. Return on Ad Spend</span>
              <span className={`font-extrabold font-mono text-sm ${d.roi >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                {d.roi !== null && d.roi !== undefined ? `${d.roi > 0 ? '+' : ''}${d.roi}%` : '—'}
              </span>
            </div>

            <div>
              <span className="text-[var(--text-muted)] text-[10px] block">Est. ROAS</span>
              <span className="font-extrabold font-mono text-sm" style={{ color: tierColor }}>
                {d.roas == null ? '—' : `${d.roas}×`} {d.isOutlier && <span className="text-[9px] font-normal text-amber-500">(Outlier)</span>}
              </span>
            </div>

            <div>
              <span className="text-[var(--text-muted)] text-[10px] block">Ad Spend {includeGst ? '(w/ GST)' : ''}</span>
              <span className="font-bold font-mono text-[var(--text-primary)]">
                ₹{Math.round(d.spend || 0).toLocaleString('en-IN')}
              </span>
            </div>

            <div>
              <span className="text-[var(--text-muted)] text-[10px] block">Orders & GMV</span>
              <span className="font-bold font-mono text-[var(--text-primary)]">
                {d.purchases || 0} orders <span className="text-[var(--text-muted)] font-normal text-[10px]">({d.estimatedGmv == null ? '—' : `₹${Math.round(d.estimatedGmv).toLocaleString('en-IN')}`})</span>
              </span>
            </div>

            {d.thumbstopRate !== null && d.thumbstopRate !== undefined && (
              <div>
                <span className="text-[var(--text-muted)] text-[10px] block">Hook / Thumbstop</span>
                <span className={`font-bold font-mono ${d.thumbstopRate >= 35 ? 'text-emerald-600 dark:text-emerald-400' : (d.thumbstopRate >= 25 ? 'text-blue-600 dark:text-blue-400' : 'text-amber-600 dark:text-amber-400')}`}>
                  {d.thumbstopRate}%
                </span>
              </div>
            )}
          </div>

          {/* Footnote */}
          <div className="pt-2 border-t border-[var(--border)] text-[9px] text-[var(--text-muted)] flex items-center justify-between font-mono">
            <span>Breakeven: {d.breakEvenRoas == null ? THRESHOLD_NOTES[d.thresholdStatus] ?? '—' : `${d.breakEvenRoas}×`} • Target: {d.targetRoas == null ? '—' : `${d.targetRoas}×`}</span>
            <span className="text-purple-600 dark:text-purple-400 font-bold">Click dot to preview 👁️</span>
          </div>
        </div>
      );
    }
    return null;
  };

  if (!data || data.length === 0) {
    return (
      <div className="p-10 text-center text-[var(--text-muted)] text-xs font-mono bg-[var(--surface-subtle)] rounded-2xl border border-[var(--border)]">
        No active ads or ad groups found in this period to plot on the Creative Scaling Matrix.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar: View Switcher, Axis Metric Toggle, Outlier Mode, and Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* 1. View Mode Switcher: Scatter Matrix vs. Ad Scorecard */}
        <div className="flex items-center gap-1.5 bg-[var(--surface-subtle)] p-1 rounded-xl border border-[var(--border)] self-start">
          <button
            onClick={() => setViewMode('matrix')}
            className={`btn-tactile flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-lg transition active:scale-[0.98] cursor-pointer ${
              viewMode === 'matrix'
                ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5 text-purple-500" />
            <span>Scatter Matrix</span>
          </button>
          <button
            onClick={() => setViewMode('scorecard')}
            className={`btn-tactile flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-lg transition active:scale-[0.98] cursor-pointer ${
              viewMode === 'scorecard'
                ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Table className="w-3.5 h-3.5 text-blue-500" />
            <span>Ad Scorecard</span>
          </button>
        </div>

        {/* 2. Middle Controls: X-Axis Metric Toggle & Outlier Zoom */}
        <div className="flex items-center flex-wrap gap-2">
          {viewMode === 'matrix' && (
            <>
              {/* X-Axis Metric Toggle */}
              <div className="flex items-center gap-1 bg-[var(--surface-subtle)] p-1 rounded-xl border border-[var(--border)] text-xs">
                <span className="text-[10px] font-mono text-[var(--text-muted)] px-1.5 font-bold uppercase">
                  X-Axis:
                </span>
                <button
                  onClick={() => setXAxisMetric('roi')}
                  className={`btn-tactile px-2 py-0.5 rounded-lg text-xs font-bold transition active:scale-[0.98] cursor-pointer ${
                    xAxisMetric === 'roi'
                      ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Estimated profit after ads as a % of ad spend, from the projected P&L break-even"
                >
                  Est. Return on Ad Spend (%)
                </button>
                <button
                  onClick={() => setXAxisMetric('spend')}
                  className={`btn-tactile px-2 py-0.5 rounded-lg text-xs font-bold transition active:scale-[0.98] cursor-pointer ${
                    xAxisMetric === 'spend'
                      ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Ad Spend (₹)
                </button>
              </div>

              {/* Statistical Outlier Zoom Toggle */}
              {rawMaxRoas > 7 && (
                <button
                  onClick={() => setIsFullScale(!isFullScale)}
                  className={`btn-tactile flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-mono font-bold border transition cursor-pointer active:scale-[0.98] ${
                    isFullScale
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40'
                      : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text-primary)]'
                  }`}
                  title={isFullScale ? "Switch to Standard View (Clamps 41x anomaly to ceiling)" : "Switch to Full Outlier Scale"}
                >
                  {isFullScale ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                  <span>{isFullScale ? 'Full Scale Active (0-45×)' : 'Standard View (0-6.5×)'}</span>
                </button>
              )}
            </>
          )}

          {selectedTier !== 'ALL' && (
            <button
              onClick={() => setSelectedTier('ALL')}
              className="text-[11px] text-purple-600 dark:text-purple-400 hover:underline font-mono font-bold cursor-pointer"
            >
              Reset Filter (Showing {filteredData.length} of {data.length} Ads)
            </button>
          )}
        </div>
      </div>

      {viewMode === 'matrix' ? (
        /* 1. Scatter Matrix View (Realized ROI vs Realized ROAS) */
        <div className="space-y-2.5">
          {/* Plain English Guide Strip & Quadrant Indicators (Non-overlapping) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[var(--surface-subtle)] rounded-xl border border-[var(--border)] text-[10px] font-mono shadow-2xs">
            <div className="flex items-center gap-1.5 text-[var(--text-muted)] font-sans">
              <span className="font-bold text-[var(--text-primary)]">Scatter Matrix Guide:</span>
              <span>Each dot is an Ad or Ad Group. Dot size reflects ad spend volume.</span>
            </div>
            <div className="flex items-center flex-wrap gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20 font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                🛑 Left: Negative Net ROI (Loss-Making)
              </span>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                ⚡ Center: Above Break-Even (Volume Engine)
              </span>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                🔥 Right: High ROAS & Net Profit (Scale)
              </span>
            </div>
          </div>

          <div className="h-[430px] w-full bg-[var(--surface-subtle)] rounded-2xl border border-[var(--border)] p-3 relative flex flex-col justify-between overflow-hidden">
            {/* Y-Axis Plain-English Header */}
            <div className="flex items-center justify-between px-1 pb-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  Ad Return (ROAS)
                </span>
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  Revenue per ₹1 Ad Spend — Higher is Better ↑
                </span>
              </div>
            </div>

            <div className="flex-1 w-full min-h-[340px]">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 30, bottom: 10, left: 5 }}>
                  {xAxisMetric === 'roi' ? (
                    <XAxis 
                      type="number" 
                      dataKey="roi" 
                      name="Est. Return on Ad Spend"
                      domain={[-100, 150]}
                      tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                      stroke="var(--border)"
                      tickLine={false}
                      tickFormatter={(v) => `${v > 0 ? '+' : ''}${v}%`}
                    />
                  ) : (
                    <XAxis 
                      type="number" 
                      dataKey="spend" 
                      name="Ad Spend" 
                      domain={[0, maxSpend]}
                      tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                      stroke="var(--border)"
                      tickLine={false}
                      tickFormatter={(v) => `₹${v >= 1000 ? (v / 1000).toFixed(0) + 'k' : v}`}
                    />
                  )}

                  <YAxis 
                    type="number" 
                    dataKey="plotRoas" 
                    name="Ad Return (ROAS)" 
                    domain={[0, chartMaxRoas]}
                    tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                    stroke="var(--border)"
                    tickLine={false}
                    tickFormatter={(v) => `${v}×`}
                  />
                  <ZAxis type="number" dataKey="spend" range={[80, 500]} />
                  <Tooltip content={<CustomTooltip />} />
                
                {/* Horizontal reference lines: ONLY rendered if viewing a single isolated product */}
                {singleProductTargetRoas && (
                  <ReferenceLine 
                    y={singleProductTargetRoas} 
                    stroke="#10B981" 
                    strokeDasharray="4 4" 
                    opacity={0.8} 
                    label={{ value: `Target ROAS (${singleProductTargetRoas.toFixed(2)}×)`, fill: "#10B981", fontSize: 9, position: "top", fontWeight: 700 }}
                  />
                )}
                {singleProductBreakEvenRoas && (
                  <ReferenceLine 
                    y={singleProductBreakEvenRoas} 
                    stroke="#EF4444" 
                    strokeDasharray="4 4" 
                    opacity={0.8} 
                    label={{ value: `Breakeven ROAS (${singleProductBreakEvenRoas.toFixed(2)}×)`, fill: "#EF4444", fontSize: 9, position: "bottom", fontWeight: 700 }}
                  />
                )}
                {xAxisMetric === 'roi' && (
                  <ReferenceLine 
                    x={0} 
                    stroke="#F59E0B" 
                    strokeDasharray="4 4" 
                    opacity={0.9} 
                    label={{ value: "0% Breakeven", fill: "#F59E0B", fontSize: 9, position: "insideTopLeft", fontWeight: 700 }}
                  />
                )}

                <Scatter 
                  data={filteredData} 
                  onClick={(entry) => setPreviewItem(entry)}
                  className="cursor-pointer"
                >
                  {filteredData.map((entry, index) => {
                    const color = tierColors[entry.tier || 'AVERAGE'] || '#3B82F6';
                    return (
                      <Cell 
                        key={`ad-cell-${index}`} 
                        fill={color} 
                        fillOpacity={0.85}
                        stroke="var(--surface)"
                        strokeWidth={entry.isOutlier ? 2.5 : 1.5}
                      />
                    );
                  })}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>

          {/* X-Axis Plain-English Footer */}
          <div className="flex items-center justify-center gap-2 pt-1.5 border-t border-[var(--border)]/40 text-xs">
            <span className="font-bold text-[var(--text-primary)]">
              {xAxisMetric === 'roi' ? 'Est. Return on Ad Spend (%)' : 'Ad Spend (₹)'}
            </span>
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              {xAxisMetric === 'roi'
                ? '• 0% is Breakeven — Right is Profitable, Left is Loss-Making'
                : '• Higher Spend on Right →'}
            </span>
          </div>
        </div>
      </div>
      ) : (
        /* 2. Ad Scorecard View */
        <div className="bg-[var(--surface-subtle)] rounded-2xl border border-[var(--border)] overflow-hidden shadow-2xs">
          {/* Top Search Toolbar with True OLED Black Box */}
          <div className="p-3 bg-[var(--surface)] border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)] pointer-events-none" />
              <input
                type="text"
                placeholder="Search ad name, SKU, or product..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs font-mono bg-[var(--surface-subtle)] border border-[var(--border)] rounded-xl text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] focus:bg-[var(--surface)] transition shadow-2xs"
              />
            </div>
            <div className="text-xs font-mono font-bold text-[var(--text-muted)]">
              Showing {filteredData.length} of {data.length} Ads
            </div>
          </div>

          <div className="overflow-x-auto max-h-[440px]">
            <table className="w-full text-left border-separate border-spacing-0">
              <thead className="sticky top-0 z-10 bg-[var(--surface)] text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono shadow-xs">
                <tr>
                  <th 
                    onClick={() => handleTableSort('driverProductName')}
                    className="py-2.5 px-3 cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center gap-1">
                      <span className={tableSortField === 'driverProductName' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Driver Product / SKU
                      </span>
                      {tableSortField === 'driverProductName' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('adName')}
                    className="py-2.5 px-3 cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center gap-1">
                      <span className={tableSortField === 'adName' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Ad Creative / Group
                      </span>
                      {tableSortField === 'adName' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('tier')}
                    className="py-2.5 px-2 text-center cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span className={tableSortField === 'tier' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Tier
                      </span>
                      {tableSortField === 'tier' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('spend')}
                    className="py-2.5 px-2 text-right cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span className={tableSortField === 'spend' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Spend {includeGst ? '(w/ GST)' : ''}
                      </span>
                      {tableSortField === 'spend' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('purchases')}
                    className="py-2.5 px-2 text-right cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span className={tableSortField === 'purchases' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Orders
                      </span>
                      {tableSortField === 'purchases' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('estimatedGmv')}
                    className="py-2.5 px-2 text-right cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span className={tableSortField === 'estimatedGmv' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        GMV
                      </span>
                      {tableSortField === 'estimatedGmv' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('roas')}
                    className="py-2.5 px-2 text-right cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span className={tableSortField === 'roas' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        ROAS
                      </span>
                      {tableSortField === 'roas' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('roi')}
                    className="py-2.5 px-2 text-right cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span className={tableSortField === 'roi' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Net ROI
                      </span>
                      {tableSortField === 'roi' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('thumbstopRate')}
                    className="py-2.5 px-2 text-right cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span className={tableSortField === 'thumbstopRate' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Thumbstop
                      </span>
                      {tableSortField === 'thumbstopRate' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('cac')}
                    className="py-2.5 px-2 text-right cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span className={tableSortField === 'cac' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        CAC
                      </span>
                      {tableSortField === 'cac' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleTableSort('driverDeliveryRate')}
                    className="py-2.5 px-2 text-right cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span className={tableSortField === 'driverDeliveryRate' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Del. Rate
                      </span>
                      {tableSortField === 'driverDeliveryRate' ? (
                        tableSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th className="py-2.5 px-3 text-right">Preview</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] font-mono text-[11px] bg-[var(--surface)]/50">
                {sortedTableData.map((d, i) => {
                  const tier = d.tier || 'AVERAGE';
                  const tierColor = tierColors[tier] || '#3B82F6';
                  const isVideo = d.mediaType === 'VIDEO';

                  return (
                    <tr key={i} className="hover:bg-[var(--hover)] transition-colors group/row">
                      {/* Column 1: Driver Product Image Thumbnail + Product Title + SKU Pill */}
                      <td className="py-2.5 px-3 font-sans">
                        <div className="flex items-center gap-2.5 min-w-[170px] max-w-[220px]">
                          <div 
                            onClick={() => onSelectSku && onSelectSku(d.driverSku)}
                            className="relative w-9 h-9 min-w-[36px] min-h-[36px] rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] overflow-hidden shrink-0 flex items-center justify-center cursor-pointer hover:border-[var(--brand-primary)] transition shadow-xs group/thumb"
                            title={`View ${d.driverProductName || d.driverSku} in Product 360`}
                          >
                            {d.driverProductImage ? (
                              <img 
                                src={d.driverProductImage} 
                                alt={d.driverProductName || d.driverSku}
                                className="w-full h-full object-cover"
                                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                              />
                            ) : (
                              <ShoppingBag className="w-4 h-4 text-[var(--text-muted)] opacity-60" />
                            )}
                          </div>
                          
                          <div className="min-w-0 flex-1">
                            <span 
                              onClick={() => onSelectSku && onSelectSku(d.driverSku)}
                              className="font-bold text-[var(--text-primary)] block text-xs truncate cursor-pointer hover:text-[var(--brand-primary)] transition-colors" 
                              title={d.driverProductName || d.driverSku}
                            >
                              {d.driverProductName || d.driverSku}
                            </span>
                            <span className="text-[10px] text-purple-600 dark:text-purple-400 font-mono font-bold block mt-0.5">
                              {d.driverSku}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Column 2: Ad Creative / Group (Clean, No Image Box Needed) with Video / Group Pill */}
                      <td className="py-2.5 px-3 font-sans">
                        <div className="min-w-[160px] max-w-[220px]">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <AdFormatBadge ad={d} />
                            <AdStatusBadge status={d.adStatus || d.effectiveStatus || d.status} size="xs" />

                            {d.isGroup && (
                              <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-mono font-bold flex items-center gap-1">
                                <Layers className="w-2.5 h-2.5" />
                                <span>{d.adCount} Ads Combined</span>
                              </span>
                            )}
                          </div>

                          <span 
                            onClick={() => setPreviewItem(d)}
                            className="font-bold text-[var(--text-primary)] block text-xs truncate cursor-pointer hover:text-[var(--brand-primary)] transition-colors" 
                            title={`Click to preview: ${d.adName}`}
                          >
                            {d.adName}
                          </span>
                        </div>
                      </td>

                      {/* Tier Badge */}
                      <td className="py-2.5 px-2 text-center whitespace-nowrap">
                        <span 
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold font-mono"
                          style={{ 
                            backgroundColor: `${tierColor}18`, 
                            color: tierColor,
                            border: `1px solid ${tierColor}30`
                          }}
                        >
                          {tier === 'PROFITABLE' && '🔥 Profitable'}
                          {tier === 'AVERAGE' && '⚡ Average'}
                          {tier === 'LOSS_MAKING' && '🛑 Loss Making'}
                          {tier === 'INCOMPLETE' && '⏳ Not Rated'}
                        </span>
                      </td>

                      {/* Spend */}
                      <td className="py-2.5 px-2 text-right font-bold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                        ₹{Math.round(d.spend || 0).toLocaleString('en-IN')}
                      </td>

                      {/* Purchases */}
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                        {d.purchases || 0}
                      </td>

                      {/* GMV */}
                      <td className="py-2.5 px-2 text-right text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {d.estimatedGmv == null ? '—' : `₹${Math.round(d.estimatedGmv).toLocaleString('en-IN')}`}
                      </td>

                      {/* ROAS */}
                      <td className="py-2.5 px-2 text-right font-extrabold tabular-nums whitespace-nowrap" style={{ color: tierColor }}>
                        {d.roas == null ? '—' : `${d.roas}×`}
                      </td>

                      {/* Net ROI */}
                      <td className={`py-2.5 px-2 text-right font-extrabold tabular-nums whitespace-nowrap ${d.roi >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {d.roi !== null && d.roi !== undefined ? `${d.roi > 0 ? '+' : ''}${d.roi}%` : '—'}
                      </td>

                      {/* Thumbstop Rate (Hook Rate) */}
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-mono">
                        {d.thumbstopRate !== null && d.thumbstopRate !== undefined ? (
                          <span className={`font-black ${
                            d.thumbstopRate >= 35 
                              ? 'text-emerald-600 dark:text-emerald-400' 
                              : d.thumbstopRate >= 25 
                                ? 'text-blue-600 dark:text-blue-400' 
                                : 'text-amber-600 dark:text-amber-400'
                          }`}>
                            {Number(d.thumbstopRate).toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)] text-[10px]" title="Static image (no video plays)">—</span>
                        )}
                      </td>

                      {/* CAC */}
                      <td className="py-2.5 px-2 text-right tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                        {d.cac ? `₹${Math.round(d.cac)}` : '—'}
                      </td>

                      {/* Delivery Rate */}
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                        {d.driverDeliveryRate !== null && d.driverDeliveryRate !== undefined ? (
                          <span className={`font-bold ${d.driverDeliveryRate >= 70 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                            {d.driverDeliveryRate}%
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)] text-[10px]">Awaiting history</span>
                        )}
                      </td>

                      {/* Action Button: Eye Preview Button Only (Far Right) */}
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => setPreviewItem(d)}
                          className="btn-tactile px-2 py-1 rounded-lg text-[10px] font-bold bg-[var(--surface-subtle)] hover:bg-[var(--brand-primary)] hover:text-white border border-[var(--border)] text-[var(--text-primary)] transition cursor-pointer active:scale-[0.98] inline-flex items-center gap-1 shadow-2xs group/eye"
                          title="Quick Creative Lightbox Preview"
                        >
                          <Eye className="w-3.5 h-3.5 text-purple-500 group-hover/eye:text-white transition-colors" />
                          <span>Preview</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Interactive Category Filter Cards (Profitable, Average, Loss-Making) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Profitable Ads Card */}
        <button
          onClick={() => setSelectedTier(selectedTier === 'PROFITABLE' ? 'ALL' : 'PROFITABLE')}
          className={`btn-tactile p-3.5 rounded-2xl border text-xs space-y-1.5 text-left transition active:scale-[0.98] cursor-pointer ${
            selectedTier === 'PROFITABLE'
              ? 'ring-2 ring-emerald-500 bg-emerald-500/20 border-emerald-500 shadow-sm'
              : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200 hover:border-emerald-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-1 font-bold">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span className="text-sm">🔥 Profitable Ads ({countsByTier.PROFITABLE})</span>
            </div>
            <InfoTooltip text="Estimated ROAS is at or above the product's target, after product, courier and marketing costs." />
          </div>
          <p className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-tight">
            At or above target ROAS. Ready for scaling.
          </p>
        </button>

        {/* Average Ads Card */}
        <button
          onClick={() => setSelectedTier(selectedTier === 'AVERAGE' ? 'ALL' : 'AVERAGE')}
          className={`btn-tactile p-3.5 rounded-2xl border text-xs space-y-1.5 text-left transition active:scale-[0.98] cursor-pointer ${
            selectedTier === 'AVERAGE'
              ? 'ring-2 ring-blue-500 bg-blue-500/20 border-blue-500 shadow-sm'
              : 'border-blue-500/20 bg-blue-500/10 text-blue-950 dark:text-blue-200 hover:border-blue-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-1 font-bold">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <span className="text-sm">⚡ Average Ads ({countsByTier.AVERAGE})</span>
            </div>
            <InfoTooltip text="Sustainable Ads: ROAS ≥ Break-Even & < Target. Covering costs; test new hooks, angles, and creatives." />
          </div>
          <p className="text-[11px] text-blue-700 dark:text-blue-300 leading-tight">
            ROAS ≥ Break-Even. Covering baseline costs; optimize creative angles.
          </p>
        </button>

        {/* Loss-Making Ads Card */}
        <button
          onClick={() => setSelectedTier(selectedTier === 'LOSS_MAKING' ? 'ALL' : 'LOSS_MAKING')}
          className={`btn-tactile p-3.5 rounded-2xl border text-xs space-y-1.5 text-left transition active:scale-[0.98] cursor-pointer ${
            selectedTier === 'LOSS_MAKING'
              ? 'ring-2 ring-rose-500 bg-rose-500/20 border-rose-500 shadow-sm'
              : 'border-rose-500/20 bg-rose-500/10 text-rose-950 dark:text-rose-200 hover:border-rose-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-1 font-bold">
            <div className="flex items-center gap-1.5">
              <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <span className="text-sm">🛑 Loss-Making Ads ({countsByTier.LOSS_MAKING})</span>
            </div>
            <InfoTooltip text="Estimated ROAS is below the product's break-even, or the ad spent ₹400 or more without a purchase." />
          </div>
          <p className="text-[11px] text-rose-700 dark:text-rose-300 leading-tight">
            Below break-even ROAS. Pause or cut.
          </p>
        </button>
      </div>

      {/* 4. Dedicated Quick Creative Preview Lightbox Modal (Triggered by Eye Button) */}
      {previewItem && (() => {
        const p = previewItem;
        const tier = p.tier || 'AVERAGE';
        const tierColor = tierColors[tier] || '#3B82F6';

        // Resolve media from fetched preview data or parent item
        const activeVideo = previewCreativeData?.videoUrl || p.videoUrl || null;
        const activeMedia = previewCreativeData?.mediaUrl || previewCreativeData?.thumbnailUrl || p.thumbnailUrl || p.driverProductImage || null;
        const isVid = previewCreativeData?.format === 'VIDEO' || p.mediaType === 'VIDEO' || !!activeVideo;
        const brandName = previewCreativeData?.brandName || 'Your Brand';
        const storeDomain = previewCreativeData?.storeDomain || 'yourstore.com';
        const headline = previewCreativeData?.headline || p.driverProductName || p.adName;
        const primaryText = previewCreativeData?.primaryText || null;
        const ctaText = previewCreativeData?.ctaText || 'SHOP NOW';

        return (
          <div 
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 animate-fadeIn"
            onClick={() => setPreviewItem(null)}
          >
            <div 
              className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden animate-scaleIn flex flex-col max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Lightbox Header */}
              <div className="p-3.5 sm:p-4 border-b border-[var(--border)] bg-[var(--surface-subtle)]/60 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="relative w-10 h-10 min-w-[40px] min-h-[40px] rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] overflow-hidden shrink-0 flex items-center justify-center shadow-xs">
                    {p.driverProductImage ? (
                      <img 
                        src={p.driverProductImage} 
                        alt={p.driverProductName || p.driverSku || 'Product'}
                        className="w-full h-full object-cover"
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      />
                    ) : (
                      <ShoppingBag className="w-4 h-4 text-[var(--text-muted)] opacity-60" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <span className="text-[9px] font-mono font-bold text-purple-600 dark:text-purple-400">
                        {p.driverSku}
                      </span>
                      {p.driverDeliveryRate !== null && p.driverDeliveryRate !== undefined && (
                        <span className={`text-[9px] font-mono font-bold ${p.driverDeliveryRate >= 70 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                          • {p.driverDeliveryRate}% Del. Rate
                        </span>
                      )}
                    </div>
                    <h4 className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {p.driverProductName || p.driverSku}
                    </h4>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <AdStatusBadge status={p.adStatus || p.effectiveStatus || p.status} size="sm" />
                  <span 
                    className="px-2 py-0.5 rounded-md text-[10px] font-bold font-mono"
                    style={{ 
                      backgroundColor: `${tierColor}18`, 
                      color: tierColor,
                      border: `1px solid ${tierColor}30`
                    }}
                  >
                    {tier === 'PROFITABLE' && '🔥 Profitable'}
                    {tier === 'AVERAGE' && '⚡ Average'}
                    {tier === 'LOSS_MAKING' && '🛑 Loss Making'}
                  </span>
                  
                  <button
                    onClick={() => setPreviewItem(null)}
                    className="btn-tactile p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Lightbox Media Body */}
              <div className="p-4 sm:p-5 flex-1 overflow-y-auto space-y-4">
                <div className="flex flex-col items-center">
                  {isLoadingPreview ? (
                    <div className="w-full max-w-sm aspect-square rounded-2xl bg-black/40 border border-[var(--border)] flex flex-col items-center justify-center space-y-3 shadow-lg">
                      <RefreshCw className="w-8 h-8 text-purple-500 animate-spin" />
                      <span className="text-xs font-mono font-bold text-[var(--text-muted)]">Loading live ad preview…</span>
                    </div>
                  ) : (
                    <div className="relative w-full max-w-sm aspect-square rounded-2xl overflow-hidden bg-black/60 border border-[var(--border)] flex items-center justify-center shadow-lg">
                      {isVid && activeVideo ? (
                        <video 
                          src={activeVideo} 
                          poster={activeMedia || p.driverProductImage || ''} 
                          controls 
                          autoPlay 
                          className="w-full h-full object-contain"
                        />
                      ) : activeMedia ? (
                        <img 
                          src={activeMedia} 
                          alt={p.adName}
                          className="w-full h-full object-contain"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      ) : (
                        <div className="text-center space-y-2 p-6">
                          <ImageIcon className="w-12 h-12 mx-auto text-[var(--text-muted)] opacity-50" />
                          <p className="text-xs text-[var(--text-muted)] font-mono">Creative preview placeholder</p>
                        </div>
                      )}

                      {/* Media Type Badge */}
                      <div className="absolute top-2.5 left-2.5 pointer-events-none">
                        {isVid ? (
                          <span className="px-2 py-0.5 rounded-md text-[9px] font-mono font-bold bg-purple-600 text-white shadow-md flex items-center gap-1">
                            <Play className="w-2.5 h-2.5 fill-white" />
                            <span>VIDEO CREATIVE</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md text-[9px] font-mono font-bold bg-black/70 text-white/90 shadow-md">
                            IMAGE CREATIVE
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <h3 className="text-sm font-extrabold text-[var(--text-primary)] text-center mt-3 max-w-md">
                    {p.adName}
                  </h3>
                  {p.isGroup && (
                    <p className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 font-bold mt-0.5">
                      📁 {p.adCount} Ads Combined in Group
                    </p>
                  )}

                  {/* Simulated Ad Copy & Creative Header Strip */}
                  {primaryText && !isLoadingPreview && (
                    <div className="w-full max-w-sm bg-[var(--surface-subtle)] p-3 rounded-xl border border-[var(--border)] text-left mt-3 space-y-2">
                      <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] font-mono">
                        <div className="flex items-center gap-1.5">
                          <div className="w-4 h-4 rounded-full overflow-hidden bg-white border border-[var(--border)] shrink-0 flex items-center justify-center shadow-2xs">
                            <img 
                              src={previewCreativeData?.pageProfilePictureUrl || '/fb_page_profile.jpg'} 
                              alt={brandName} 
                              className="w-full h-full object-cover"
                              onError={(e) => { e.currentTarget.src = '/fb_page_profile.jpg'; }}
                            />
                          </div>
                          <span className="font-bold text-[var(--text-primary)]">{brandName}</span>
                        </div>
                        <span>Sponsored • {storeDomain}</span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-3">
                        {primaryText}
                      </p>
                      <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-[var(--text-primary)] truncate max-w-[210px]">
                          {headline}
                        </span>
                        <span className="px-2.5 py-0.5 rounded text-[9px] font-bold bg-[var(--brand-primary)] text-white shadow-2xs">
                          {ctaText}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Insightful Metrics Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[var(--surface-subtle)] p-3 rounded-xl border border-[var(--border)]">
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)] font-mono uppercase block">Est. Return on Ad Spend</span>
                    <span className={`text-base font-extrabold font-mono ${p.roi >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {p.roi !== null && p.roi !== undefined ? `${p.roi > 0 ? '+' : ''}${p.roi}%` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)] font-mono uppercase block">Est. ROAS</span>
                    <span className="text-base font-extrabold font-mono" style={{ color: tierColor }}>{p.roas == null ? '—' : `${p.roas}×`}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)] font-mono uppercase block">Ad Spend</span>
                    <span className="text-base font-extrabold font-mono text-[var(--text-primary)]">₹{Math.round(p.spend || 0).toLocaleString('en-IN')}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)] font-mono uppercase block">Purchases / CAC</span>
                    <span className="text-base font-extrabold font-mono text-[var(--text-primary)]">
                      {p.purchases || 0} <span className="text-xs font-normal text-[var(--text-muted)]">({p.cac ? `₹${Math.round(p.cac)}` : '—'})</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Lightbox Footer with Full Inspection Jump */}
              <div className="p-3.5 sm:p-4 border-t border-[var(--border)] bg-[var(--surface-subtle)]/60 flex items-center justify-between gap-3 shrink-0">
                <button
                  onClick={() => setPreviewItem(null)}
                  className="btn-tactile px-3.5 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Close
                </button>

                <button
                  onClick={() => {
                    const item = previewItem;
                    setPreviewItem(null);
                    if (onSelectAd) onSelectAd(item);
                  }}
                  className="btn-tactile px-4 py-1.5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-[0.98]"
                >
                  <span>Open in Full View Ads Modal</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

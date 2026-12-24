import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  ShoppingBag, 
  TrendingUp, 
  CreditCard, 
  Truck, 
  Package, 
  ArrowRight, 
  Layers, 
  DollarSign, 
  ArrowUpDown, 
  GitCompare, 
  X, 
  Check, 
  AlertCircle, 
  RefreshCw,
  MapPin,
  Calendar,
  ShieldCheck,
  Activity,
  Compass,
  Search,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Flame
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  Tooltip, 
  CartesianGrid 
} from 'recharts';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import { api } from '../../utils/api';
import AnalyticsCard from '../common/AnalyticsCard';
import InfoTooltip from '../InfoTooltip';
import DailyPaymentMixChart from '../commerce/DailyPaymentMixChart';

/**
 * Requirement 4: Canonical Frontend Adapter for Sales Truth Intelligence
 */
export function normalizeShopifyIntelligenceResponse(apiData) {
  if (!apiData) return null;
  const kpis = apiData.kpis || {};
  
  const grossPlacedGmv = Number(kpis.grossPlacedGmv ?? kpis.grossSales ?? kpis.revenue ?? 0);
  const merchandiseSubtotal = Number(kpis.merchandiseSubtotal ?? kpis.grossPlacedGmv ?? kpis.grossSales ?? 0);
  const orders = parseInt(kpis.orders ?? kpis.totalOrders ?? kpis.placedOrders ?? 0, 10);
  const units = parseInt(kpis.units ?? kpis.totalUnits ?? orders, 10);
  const aov = Number(kpis.aov ?? (orders > 0 ? (grossPlacedGmv / orders) : 0));
  const codOrders = parseInt(kpis.codOrders ?? 0, 10);
  const codGmv = Number(kpis.codGmv ?? 0);
  const prepaidOrders = parseInt(kpis.prepaidOrders ?? kpis.prepOrders ?? 0, 10);
  const prepaidGmv = Number(kpis.prepaidGmv ?? kpis.prepGmv ?? 0);
  const codRatio = Number(kpis.codRatio ?? (orders > 0 ? ((codOrders / orders) * 100).toFixed(1) : 0));
  const prepRatio = Number(kpis.prepRatio ?? (orders > 0 ? ((prepaidOrders / orders) * 100).toFixed(1) : 0));

  return {
    grossPlacedGmv,
    merchandiseSubtotal,
    orders,
    units,
    aov,
    codOrders,
    codGmv,
    prepaidOrders,
    prepaidGmv,
    codRatio,
    prepRatio,
    liquidityRisk: kpis.liquidityRisk || {
      prepaidCollected: prepaidGmv,
      codAtRisk: codGmv,
      codOrders,
      prepOrders,
      codRatio,
      prepRatio,
      highTicketCodOrders: 0,
      highTicketCodGmv: 0
    },
    basketMetrics: kpis.basketMetrics || {
      singleItemOrders: orders,
      multiItemOrders: 0,
      avgUpt: orders > 0 ? Number((units / orders).toFixed(2)) : 1.0,
      cartExpansionRate: 0
    },
    preDispatchLeakage: kpis.preDispatchLeakage || {
      cancelledOrders: 0,
      cancelledGmv: 0,
      cancellationRate: 0,
      savedCourierFreight: 0,
      reasonBreakdown: {}
    },
    stateBreakdown: Array.isArray(apiData.stateBreakdown) ? apiData.stateBreakdown : [],
    dayOfWeekDistribution: Array.isArray(apiData.dayOfWeekDistribution) ? apiData.dayOfWeekDistribution : [],
    dailySeries: Array.isArray(apiData.salesTrend) ? apiData.salesTrend : (Array.isArray(apiData.dailySeries) ? apiData.dailySeries : []),
    products: Array.isArray(apiData.productRanking) ? apiData.productRanking : (Array.isArray(apiData.products) ? apiData.products : []),
    recentOrders: Array.isArray(apiData.recentOrders) ? apiData.recentOrders : [],
    funnel: Array.isArray(apiData.funnel) ? apiData.funnel : []
  };
}

const DEFAULT_COMMERCE_DATA = {
  grossPlacedGmv: 0,
  merchandiseSubtotal: 0,
  orders: 0,
  units: 0,
  aov: 0,
  codOrders: 0,
  codGmv: 0,
  prepaidOrders: 0,
  prepaidGmv: 0,
  codRatio: 0,
  prepRatio: 0,
  liquidityRisk: { prepaidCollected: 0, codAtRisk: 0, codOrders: 0, prepOrders: 0, codRatio: 0, prepRatio: 0, highTicketCodOrders: 0, highTicketCodGmv: 0 },
  basketMetrics: { singleItemOrders: 0, multiItemOrders: 0, avgUpt: 1.0, cartExpansionRate: 0 },
  preDispatchLeakage: { cancelledOrders: 0, cancelledGmv: 0, cancellationRate: 0, savedCourierFreight: 0, reasonBreakdown: {} },
  stateBreakdown: [],
  dayOfWeekDistribution: [],
  dailySeries: [],
  products: [],
  recentOrders: [],
  funnel: []
};

export default function ShopifyIntelligenceView({ activeProvider = 'Shopify' }) {
  const { filterParams, navigateToProduct360 } = useGlobalFilters();
  const { refreshCounter, isDataRefreshing, startRefreshing, stopRefreshing } = useSyncContext();
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [metricTab, setMetricTab] = useState('revenue'); // 'revenue' | 'orders' | 'aov'
  const [sortField, setSortField] = useState('revenue'); // 'orders', 'revenue', 'aov', 'codRatio'
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedForCompare, setSelectedForCompare] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [showAllStates, setShowAllStates] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null); // 'success' | 'error' | null
  const [pageSize, setPageSize] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);

  const requestSeqRef = useRef(0);

  const loadCommerce = async (isManual = false) => {
    const currentSeq = ++requestSeqRef.current;
    if (!data) {
      setIsLoading(true);
    } else {
      if (startRefreshing) startRefreshing(0);
    }
    setError(null);
    try {
      const res = await api.getIntelligenceCommerce(filterParams);
      if (currentSeq !== requestSeqRef.current) return;
      if (res) {
        setData(normalizeShopifyIntelligenceResponse(res));
      }
    } catch (err) {
      console.error('Failed to load commerce intelligence:', err);
      setError(err.message || 'Failed to load commerce data');
    } finally {
      setIsLoading(false);
      if (stopRefreshing) stopRefreshing();
    }
  };

  useEffect(() => {
    loadCommerce();
  }, [filterParams.preset, filterParams.startDate, filterParams.endDate, filterParams.productId, filterParams.paymentMode, refreshCounter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [productSearch, sortField, sortAsc, pageSize]);

  const handleSyncProvider = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncStatus(null);
    try {
      const providerKey = activeProvider.toLowerCase().includes('woo') ? 'woocommerce' : 'shopify';
      await api.syncConnector(providerKey, { 
        preset: filterParams.preset,
        startDate: filterParams.startDate,
        endDate: filterParams.endDate,
        dateFrom: filterParams.startDate,
        dateTo: filterParams.endDate
      });
      setSyncStatus('success');
      await loadCommerce(true);
      setTimeout(() => setSyncStatus(null), 3000);
    } catch (err) {
      console.error('Commerce sync failed:', err);
      setSyncStatus('error');
      setTimeout(() => setSyncStatus(null), 4000);
    } finally {
      setIsSyncing(false);
    }
  };

  const normalized = data || DEFAULT_COMMERCE_DATA;

  const rawRanking = normalized.products || [];
  const salesTrend = normalized.dailySeries || [];
  const stateList = normalized.stateBreakdown || [];
  const dayOfWeekList = normalized.dayOfWeekDistribution || [];
  const liquidity = normalized.liquidityRisk || DEFAULT_COMMERCE_DATA.liquidityRisk;
  const basket = normalized.basketMetrics || DEFAULT_COMMERCE_DATA.basketMetrics;
  const leakage = normalized.preDispatchLeakage || DEFAULT_COMMERCE_DATA.preDispatchLeakage;

  const handleSort = (field) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  const filteredProducts = rawRanking.filter(p => {
    if (!productSearch) return true;
    const q = productSearch.toLowerCase();
    return (p.productName || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
  });

  const productRanking = [...filteredProducts].sort((a, b) => {
    let valA = a[sortField] || 0;
    let valB = b[sortField] || 0;
    return sortAsc ? valA - valB : valB - valA;
  });

  // Calculate portfolio totals across all filtered products
  const productTotals = useMemo(() => {
    const count = productRanking.length;
    let revenue = 0;
    let orders = 0;
    let units = 0;
    let codOrders = 0;

    for (const p of productRanking) {
      revenue += Number(p.revenue || 0);
      const pOrders = Number(p.orders || 0);
      orders += pOrders;
      units += Number(p.units || pOrders);
      codOrders += Number(p.codOrders ?? (pOrders * ((p.codRatio || 0) / 100)));
    }

    // An order with two products appears in two rows, so the full list uses the store's own order count.
    if (productRanking.length === normalized.products.length && normalized.orders > 0) {
      orders = normalized.orders;
      codOrders = normalized.codOrders;
    }
    const aov = orders > 0 ? Math.round(revenue / orders) : 0;
    const codRatio = orders > 0 ? Number(((codOrders / orders) * 100).toFixed(1)) : 0;

    return {
      count,
      revenue,
      orders,
      units,
      aov,
      codRatio
    };
  }, [productRanking]);

  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(productRanking.length / (typeof pageSize === 'number' ? pageSize : 15)));
  const paginatedProducts = useMemo(() => {
    if (pageSize === 'all') return productRanking;
    const num = typeof pageSize === 'number' ? pageSize : 15;
    const start = (currentPage - 1) * num;
    return productRanking.slice(start, start + num);
  }, [productRanking, currentPage, pageSize]);

  if (isLoading && !data) {
    return (
      <div className="p-6 sm:p-8 space-y-6 animate-pulse">
        <div className="h-8 bg-[var(--surface-subtle)] rounded-xl w-64"></div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-28 bg-[var(--surface-subtle)] rounded-2xl"></div>
          ))}
        </div>
        <div className="h-80 bg-[var(--surface-subtle)] rounded-3xl"></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 sm:p-8 max-w-4xl mx-auto">
        <div className="bg-rose-500/10 border border-rose-500/20 rounded-3xl p-6 text-center space-y-3 shadow-xs">
          <AlertCircle className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto" />
          <h2 className="text-base font-bold text-rose-900 dark:text-rose-200">
            Unable to load {activeProvider} Sales Truth
          </h2>
          <p className="text-xs text-rose-700 dark:text-rose-300 font-mono">{error}</p>
          <button
            onClick={() => loadCommerce(true)}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer active:scale-[0.98] transition-all"
          >
            Retry Request
          </button>
        </div>
      </div>
    );
  }

  const toggleCompare = (sku, e) => {
    e.stopPropagation();
    if (selectedForCompare.includes(sku)) {
      setSelectedForCompare(selectedForCompare.filter(s => s !== sku));
    } else {
      if (selectedForCompare.length >= 5) return;
      setSelectedForCompare([...selectedForCompare, sku]);
    }
  };

  const comparedProducts = rawRanking.filter(p => selectedForCompare.includes(p.sku));

  // Find peak day of week
  const peakDay = dayOfWeekList.length > 0 
    ? [...dayOfWeekList].sort((a, b) => b.orders - a.orders)[0] 
    : null;

  const displayedStates = showAllStates ? stateList : stateList.slice(0, 8);

  return (
    <div 
      className={`space-y-6 ${isSyncing || isDataRefreshing ? 'is-refreshing-data' : ''} ${isSyncing ? 'is-syncing-data' : ''}`}
      data-refreshing={isSyncing || isDataRefreshing ? 'true' : 'false'}
      data-syncing={isSyncing ? 'true' : 'false'}
    >
      
      {/* 1. Tactical Command Header with Connected Provider Branding */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[var(--surface)] p-4 sm:p-5 rounded-2xl border border-[var(--border)] shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)] tracking-tight">
                Sales Truth Command Center
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>{activeProvider} Commerce API Live</span>
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] font-medium">
              Gross placed commercial GMV, customer-paid order volume, basket metrics, and SKU velocity.
            </p>
          </div>
        </div>

        {/* Action Button: Manual Direct Sync */}
        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            onClick={handleSyncProvider}
            disabled={isSyncing}
            className="btn-tactile flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[var(--brand-primary)] hover:opacity-90 text-white shadow-2xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing…' : `Sync ${activeProvider}`}</span>
          </button>

          {syncStatus === 'success' && (
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">✓ Synced</span>
          )}
          {syncStatus === 'error' && (
            <span className="text-xs font-bold text-rose-600 dark:text-rose-400">✗ Failed</span>
          )}
        </div>
      </div>

      {/* Layer 1: The 4 Golden Commercial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        
        {/* KPI 1: Gross Placed GMV */}
        <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-2xs space-y-2 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
              Gross Placed GMV
            </span>
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <ShoppingBag className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight font-mono">
            ₹{(normalized.grossPlacedGmv || 0).toLocaleString('en-IN')}
          </div>
          <div className="text-xs text-[var(--text-muted)] font-medium pt-1 border-t border-[var(--border)] flex items-center justify-between">
            <span>Subtotal: ₹{(normalized.merchandiseSubtotal || 0).toLocaleString('en-IN')}</span>
            <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
              Source: Commerce Truth
            </span>
          </div>
        </div>

        {/* KPI 2: Demand & Order Volume */}
        <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-2xs space-y-2 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
              Orders Placed
            </span>
            <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Package className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight font-mono">
            {(normalized.orders || 0).toLocaleString('en-IN')} <span className="text-xs font-medium text-[var(--text-muted)]">Orders</span>
          </div>
          <div className="text-xs text-[var(--text-muted)] font-medium pt-1 border-t border-[var(--border)] flex items-center justify-between">
            <span>{normalized.units || 0} Units • {basket?.avgUpt || 1.0} UPT</span>
            <span className="text-[10px] font-mono text-[var(--text-muted)] font-semibold">
              AOV: ₹{(normalized.aov || 0).toFixed(0)}
            </span>
          </div>
        </div>

        {/* KPI 3: Gateway Liquidity & Risk Breakdown */}
        <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-2xs space-y-2 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
              Cash Liquidity Split
            </span>
            <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <CreditCard className="w-3.5 h-3.5" />
            </div>
          </div>
          
          <div className="flex items-baseline gap-2 font-mono">
            <span className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight">
              {normalized.codRatio || 0}%
            </span>
            <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
              COD Risk
            </span>
            <span className="text-xs text-[var(--text-muted)] ml-auto font-bold">
              {normalized.prepRatio || 0}% Paid
            </span>
          </div>

          {/* Visual 2-color liquidity bar */}
          <div className="w-full h-2 rounded-full overflow-hidden bg-slate-200 dark:bg-zinc-800 flex">
            <div 
              className="bg-emerald-500 h-full transition-all duration-500" 
              style={{ width: `${Math.min(100, Math.max(0, normalized.prepRatio || 0))}%` }}
              title={`Prepaid Collected: ₹${(liquidity?.prepaidCollected || 0).toLocaleString('en-IN')}`}
            />
            <div 
              className="bg-amber-500 h-full transition-all duration-500" 
              style={{ width: `${Math.min(100, Math.max(0, normalized.codRatio || 0))}%` }}
              title={`COD at Risk: ₹${(liquidity?.codAtRisk || 0).toLocaleString('en-IN')}`}
            />
          </div>

          <div className="text-[11px] text-[var(--text-muted)] font-medium pt-1 flex items-center justify-between">
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold font-mono">
              ₹{(liquidity?.prepaidCollected || 0).toLocaleString('en-IN')} Paid
            </span>
            <span className="text-amber-600 dark:text-amber-400 font-semibold font-mono">
              ₹{(liquidity?.codAtRisk || 0).toLocaleString('en-IN')} Floating
            </span>
          </div>
        </div>

        {/* KPI 4: Pre-Dispatch Leakage Saved */}
        <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-2xs space-y-2 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
              Pre-Dispatch Saved
            </span>
            <div className="w-7 h-7 rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center">
              <ShieldCheck className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight font-mono">
            {(leakage?.cancelledOrders || 0)} <span className="text-xs font-medium text-[var(--text-muted)]">Cancellations</span>
          </div>
          <div className="text-xs text-[var(--text-muted)] font-medium pt-1 border-t border-[var(--border)] flex items-center justify-between">
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
              ₹{(leakage?.cancelledGmv || 0).toLocaleString('en-IN')} Saved
            </span>
            <span className="text-[10px] font-mono text-[var(--text-muted)]">
              ~₹{(leakage?.savedCourierFreight || 0).toLocaleString('en-IN')} Freight Kept
            </span>
          </div>
        </div>

      </div>

      {/* Layer 2: Commercial Sales Velocity & Day-of-Week Rhythm */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
        
        {/* Left (2 Cols): Sales Velocity Trend */}
        <div className="lg:col-span-2 bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-500" />
                <h2 className="text-base font-extrabold text-[var(--text-primary)] tracking-tight">
                  Commercial Demand Velocity
                </h2>
              </div>
              <p className="text-xs text-[var(--text-muted)] font-medium">Daily order intake and payment composition</p>
            </div>

            <div className="flex items-center gap-1 bg-[var(--surface-subtle)] p-1 rounded-xl text-xs font-bold border border-[var(--border)]">
              <button
                onClick={() => setMetricTab('revenue')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer active:scale-[0.98] ${
                  metricTab === 'revenue' 
                    ? 'bg-[var(--surface)] text-[var(--brand-primary)] dark:text-emerald-400 shadow-xs border border-[var(--border)]' 
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Revenue (₹)
              </button>
              <button
                onClick={() => setMetricTab('orders')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer active:scale-[0.98] ${
                  metricTab === 'orders' 
                    ? 'bg-[var(--surface)] text-[var(--brand-primary)] dark:text-emerald-400 shadow-xs border border-[var(--border)]' 
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Orders Placed
              </button>
              <button
                onClick={() => setMetricTab('aov')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer active:scale-[0.98] ${
                  metricTab === 'aov' 
                    ? 'bg-[var(--surface)] text-[var(--brand-primary)] dark:text-emerald-400 shadow-xs border border-[var(--border)]' 
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                AOV (₹)
              </button>
            </div>
          </div>

          <div className="h-[280px] w-full pt-2">
            {salesTrend.length > 0 && metricTab === 'orders' ? (
              <DailyPaymentMixChart salesTrend={salesTrend} />
            ) : salesTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={salesTrend} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorCommerce" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.28}/>
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.6} />
                  <XAxis 
                    dataKey="date" 
                    tick={{ fontSize: 10, fill: 'var(--text-muted)' }} 
                    axisLine={false} 
                    tickLine={false} 
                  />
                  <YAxis 
                    tick={{ fontSize: 10, fill: 'var(--text-muted)' }} 
                    axisLine={false} 
                    tickLine={false}
                    tickFormatter={(val) => `₹${(val >= 1000 ? (val / 1000).toFixed(0) + 'k' : val)}`}
                  />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        const aovCalc = d.orders > 0 ? Math.round((d.revenue || 0) / d.orders) : 0;
                        return (
                          <div className="bg-[var(--surface)] text-[var(--text-primary)] p-3 rounded-2xl shadow-xl text-xs font-mono border border-[var(--border)] space-y-1">
                            <div className="text-[var(--text-muted)] text-[10px] uppercase font-semibold">{label}</div>
                            <div className="font-bold text-sm text-emerald-600 dark:text-emerald-400">
                              ₹{(d.revenue || 0).toLocaleString('en-IN')}
                            </div>
                            <div className="text-[var(--text-secondary)] text-[11px]">
                              {d.orders || 0} Placed Orders • {d.units || d.orders || 0} Units (AOV: ₹{aovCalc})
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)] pt-1 border-t border-[var(--border)] flex items-center justify-between gap-3">
                              <span className="text-amber-600 dark:text-amber-400">COD: {d.codOrders || 0}</span>
                              <span className="text-emerald-600 dark:text-emerald-400">Prepaid: {d.prepaidOrders || 0}</span>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area 
                    type="monotone" 
                    dataKey={metricTab === 'revenue' ? 'revenue' : 'aov'}
                    stroke="#10B981" 
                    strokeWidth={2.5} 
                    fillOpacity={1} 
                    fill="url(#colorCommerce)" 
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)] font-medium">
                No sales velocity data recorded for this period
              </div>
            )}
          </div>
        </div>

        {/* Right (1 Col): Day-of-Week Commercial Rhythm */}
        <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs p-5 sm:p-6 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-teal-500" />
                <h2 className="text-base font-extrabold text-[var(--text-primary)] tracking-tight">
                  Weekly Buying Rhythm
                </h2>
              </div>
              {peakDay && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                  <Flame className="w-3 h-3 text-amber-500" /> Peak: {peakDay.day}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] font-medium mt-1">
              Order volume & COD ratio by day of week
            </p>
          </div>

          <div className="space-y-2.5 pt-1">
            {dayOfWeekList.map((d) => {
              const maxOrders = Math.max(...dayOfWeekList.map(x => x.orders), 1);
              const pct = Math.round((d.orders / maxOrders) * 100);
              const isPeak = peakDay?.day === d.day;

              return (
                <div key={d.day} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className={`font-bold ${isPeak ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--text-primary)]'}`}>
                      {d.day}
                    </span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="font-bold text-[var(--text-primary)]">{d.orders} orders</span>
                      <span className="text-[var(--text-muted)]">₹{(d.gmv || 0).toLocaleString('en-IN')}</span>
                      <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${
                        d.codRatio >= 55 ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
                      }`}>
                        {d.codRatio}% COD
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                    <div 
                      className={`h-full rounded-full transition-all duration-500 ${isPeak ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-zinc-600'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="text-[10px] text-[var(--text-muted)] font-mono text-center pt-2 border-t border-[var(--border)]">
            Use peak conversion days to align Meta & Google ad spend pacing
          </div>
        </div>

      </div>

      {/* Layer 3: State-Wise Geographic Demand & Payment Risk Matrix */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-emerald-500" />
              <h2 className="text-base font-extrabold text-[var(--text-primary)] tracking-tight">
                State-Wise Demand & Gateway Risk Matrix
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)] font-medium">
              Geographic delivery volume, GMV, and COD vs Prepaid risk profile across Indian states
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-[var(--text-secondary)] bg-[var(--surface-subtle)] px-2.5 py-1 rounded-xl border border-[var(--border)] self-start sm:self-auto">
            {stateList.length} Consuming States
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[var(--text-secondary)] font-bold uppercase tracking-wider text-[11px] font-mono">
                <th className="py-3 px-4">State & Region</th>
                <th className="py-3 px-3 text-right">Orders Placed</th>
                <th className="py-3 px-3 text-right">GMV (₹)</th>
                <th className="py-3 px-3 text-right">AOV (₹)</th>
                <th className="py-3 px-4 text-center min-w-[160px]">Payment Mix (Prepaid vs COD)</th>
                <th className="py-3 px-4 text-center">Fulfillment Risk Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] font-mono text-xs">
              {displayedStates.map((s) => {
                const isSafe = s.prepRatio >= 60;
                const isHighCod = s.codRatio >= 60;

                return (
                  <tr key={s.state} className="hover:bg-[var(--hover)] transition-colors">
                    <td className="py-3.5 px-4 font-sans">
                      <div className="font-bold text-[var(--text-primary)]">{s.state}</div>
                      <div className="text-[10px] text-[var(--text-muted)] font-mono">
                        {s.citiesCount} Active {s.citiesCount === 1 ? 'City' : 'Cities'}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right font-bold text-[var(--text-primary)]">
                      {s.orders} <span className="text-[10px] font-normal text-[var(--text-muted)]">({s.units}u)</span>
                    </td>
                    <td className="py-3.5 px-3 text-right font-bold text-[var(--text-primary)]">
                      ₹{(s.gmv || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-3 text-right text-[var(--text-secondary)]">
                      ₹{s.aov || 0}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{s.prepRatio}% Prepaid</span>
                          <span className="text-amber-600 dark:text-amber-400 font-semibold">{s.codRatio}% COD</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full overflow-hidden bg-slate-200 dark:bg-zinc-800 flex">
                          <div className="bg-emerald-500 h-full" style={{ width: `${s.prepRatio}%` }} />
                          <div className="bg-amber-500 h-full" style={{ width: `${s.codRatio}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-center font-sans">
                      {isSafe ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 shadow-2xs">
                          <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          <span>Safe Margin Zone</span>
                        </span>
                      ) : isHighCod ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25 shadow-2xs">
                          <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                          <span>High COD Risk</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20">
                          <span>Balanced Intake</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {stateList.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[var(--text-muted)] font-sans">
                    No geographic order data recorded for the selected window
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {stateList.length > 8 && (
          <div className="p-3 bg-[var(--surface-subtle)] border-t border-[var(--border)] text-center">
            <button
              onClick={() => setShowAllStates(!showAllStates)}
              className="text-xs font-bold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{showAllStates ? 'Show Top 8 States Only' : `View All ${stateList.length} States`}</span>
              {showAllStates ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        )}
      </div>

      {/* Layer 4: Cart Dynamics & Basket Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-[var(--border)] shadow-2xs space-y-1">
          <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider font-mono">
            Single-Item Baskets
          </span>
          <div className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)] font-mono">
            {basket?.singleItemOrders || 0} <span className="text-xs font-normal text-[var(--text-muted)]">({normalized.orders > 0 ? Math.round(((basket?.singleItemOrders || 0) / normalized.orders) * 100) : 0}%)</span>
          </div>
          <span className="text-[10px] text-[var(--text-muted)]">Direct single product purchases</span>
        </div>

        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-[var(--border)] shadow-2xs space-y-1">
          <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider font-mono">
            Multi-Item Baskets
          </span>
          <div className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)] font-mono">
            {basket?.multiItemOrders || 0} <span className="text-xs font-normal text-[var(--text-muted)]">({basket?.cartExpansionRate || 0}%)</span>
          </div>
          <span className="text-[10px] text-[var(--text-muted)]">Cart Expansion Index</span>
        </div>

        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-[var(--border)] shadow-2xs space-y-1">
          <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider font-mono">
            Units Per Order (UPT)
          </span>
          <div className="text-lg sm:text-xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono">
            {basket?.avgUpt || 1.0}
          </div>
          <span className="text-[10px] text-[var(--text-muted)]">Placed units ÷ Placed orders</span>
        </div>

        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-[var(--border)] shadow-2xs space-y-1">
          <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider font-mono">
            Commercial AOV
          </span>
          <div className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)] font-mono">
            ₹{(normalized.aov || 0).toFixed(0)}
          </div>
          <span className="text-[10px] text-[var(--text-muted)]">Average ticket size</span>
        </div>
      </div>

      {/* Product Comparison Tray (if active) */}
      {comparedProducts.length > 0 && (
        <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl p-5 space-y-3 shadow-2xs animate-fade-in">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <GitCompare className="h-4 w-4 text-[var(--brand-primary)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Product Comparison ({comparedProducts.length} of max 5 selected)
              </h3>
            </div>
            <button 
              onClick={() => setSelectedForCompare([])}
              className="text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" /> Clear Comparison
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {comparedProducts.map(p => (
              <div key={p.sku} className="bg-[var(--surface)] rounded-xl p-3.5 border border-[var(--border)] shadow-2xs space-y-2">
                <div className="flex items-start justify-between gap-1">
                  <div className="font-bold text-[var(--text-primary)] text-xs truncate" title={p.productName}>
                    {p.productName || p.sku}
                  </div>
                  <button onClick={(e) => toggleCompare(p.sku, e)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[var(--border)] text-[11px] font-mono">
                  <div>
                    <span className="text-[var(--text-muted)] block text-[10px]">Orders</span>
                    <span className="font-bold text-[var(--text-primary)]">{p.orders}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block text-[10px]">GMV</span>
                    <span className="font-bold text-[var(--text-primary)]">₹{(p.revenue || 0).toLocaleString('en-IN')}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block text-[10px]">AOV</span>
                    <span className="font-semibold text-[var(--text-secondary)]">₹{p.aov || 0}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block text-[10px]">COD %</span>
                    <span className="font-semibold text-[var(--text-secondary)]">{p.codRatio || 0}%</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Layer 5: Product Commercial Contribution Matrix */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[var(--text-primary)] tracking-tight">
              Product Commercial Contribution
            </h2>
            <p className="text-xs text-[var(--text-muted)] font-medium">Catalog intake by revenue, order volume, and payment mix</p>
          </div>
          
          <div className="flex items-center gap-3">
            {/* Instant Filter Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input 
                type="text"
                placeholder="Filter by SKU or name…"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs bg-[var(--surface-subtle)] border border-[var(--border)] rounded-xl text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:ring-1 focus:ring-emerald-500 w-48 sm:w-60 transition-all font-mono"
              />
            </div>
            <span className="text-xs font-mono font-bold text-[var(--text-secondary)] bg-[var(--surface-subtle)] px-2.5 py-1.5 rounded-xl border border-[var(--border)] shrink-0">
              {productRanking.length} SKUs
            </span>
          </div>
        </div>

        <div className="overflow-x-auto overflow-y-auto max-h-[560px] relative">
          <table className="w-full text-left border-separate border-spacing-0">
            <thead className="sticky top-0 z-20 bg-[var(--surface-subtle)] shadow-xs">
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)] font-bold uppercase tracking-wider text-[11px] font-mono">
                <th className="py-3.5 px-4 bg-[var(--surface-subtle)] whitespace-nowrap">Product Name / SKU</th>
                <th className="py-3.5 px-3 cursor-pointer hover:text-[var(--text-primary)] text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none" onClick={() => handleSort('revenue')}>
                  <div className="flex items-center justify-end gap-1.5">
                    <span>GMV (₹)</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="py-3.5 px-3 cursor-pointer hover:text-[var(--text-primary)] text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none" onClick={() => handleSort('orders')}>
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Orders / Units</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="py-3.5 px-3 cursor-pointer hover:text-[var(--text-primary)] text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none" onClick={() => handleSort('aov')}>
                  <div className="flex items-center justify-end gap-1.5">
                    <span>AOV (₹)</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="py-3.5 px-3 cursor-pointer hover:text-[var(--text-primary)] text-center bg-[var(--surface-subtle)] whitespace-nowrap select-none" onClick={() => handleSort('codRatio')}>
                  <div className="flex items-center justify-center gap-1.5">
                    <span>COD %</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="py-3.5 px-4 text-right bg-[var(--surface-subtle)] whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] font-mono text-xs">
              {paginatedProducts.map((p) => {
                const isSelected = selectedForCompare.includes(p.sku);
                return (
                  <tr key={p.sku} className="hover:bg-[var(--hover)] transition-colors group">
                    <td className="py-3 px-4 font-sans border-b border-[var(--border)]">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center shadow-2xs">
                          {(p.imageUrl || p.productImageUrl || p.image_url || p.featured_image_url) ? (
                            <img 
                              src={p.imageUrl || p.productImageUrl || p.image_url || p.featured_image_url} 
                              alt={p.productName || p.sku} 
                              className="w-full h-full object-cover" 
                              onError={(e) => { e.target.style.display = 'none'; }} 
                            />
                          ) : (
                            <Package className="w-4 h-4 text-[var(--text-muted)]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)] transition-colors truncate max-w-[200px] lg:max-w-[280px]" title={p.productName}>
                            {p.productName || p.sku}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)] font-mono">{p.sku}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-bold text-[var(--text-primary)] text-right border-b border-[var(--border)] tabular-nums">
                      ₹{(p.revenue || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-3 text-[var(--text-secondary)] text-right border-b border-[var(--border)] tabular-nums">
                      <span className="font-bold text-[var(--text-primary)]">{p.orders}</span>
                      <span className="text-[var(--text-muted)] ml-1 font-normal">({p.units || p.orders}u)</span>
                    </td>
                    <td className="py-3 px-3 text-[var(--text-secondary)] text-right border-b border-[var(--border)] tabular-nums">
                      ₹{p.aov || 0}
                    </td>
                    <td className="py-3 px-3 text-center border-b border-[var(--border)]">
                      <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] font-mono border ${
                        p.codRatio >= 70 ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25' : 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20'
                      }`}>
                        {p.codRatio || 0}%
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5 font-sans border-b border-[var(--border)]">
                      <button
                        onClick={(e) => toggleCompare(p.sku, e)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer border active:scale-[0.98] ${
                          isSelected 
                            ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]' 
                            : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border)]'
                        }`}
                      >
                        {isSelected ? 'Comparing' : 'Compare'}
                      </button>
                      <button
                        onClick={() => navigateToProduct360(p.sku)}
                        className="px-2.5 py-1 bg-[var(--surface-subtle)] hover:bg-[var(--hover)] rounded-lg text-[10px] font-bold text-[var(--text-primary)] border border-[var(--border)] transition-all inline-flex items-center gap-1 cursor-pointer active:scale-[0.98]"
                      >
                        360° <ArrowRight className="h-2.5 w-2.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {paginatedProducts.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-xs text-[var(--text-muted)] font-sans border-b border-[var(--border)]">
                    No product transactions matching the active search or filters
                  </td>
                </tr>
              )}
            </tbody>
            {/* Frozen Sticky Footer with Grand Totals */}
            {productRanking.length > 0 && (
              <tfoot className="sticky bottom-0 z-20 font-mono text-xs font-bold text-[var(--text-primary)]">
                <tr className="bg-[var(--surface-subtle)] shadow-xs">
                  <td className="sticky bottom-0 z-20 py-4 px-4 bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold uppercase tracking-wide text-xs text-[var(--text-primary)]">
                        Total ({productTotals.count} SKUs)
                      </span>
                    </div>
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-primary)] font-extrabold shadow-xs">
                    ₹{productTotals.revenue.toLocaleString('en-IN')}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-secondary)] shadow-xs">
                    <span className="font-extrabold text-[var(--text-primary)]">{productTotals.orders.toLocaleString('en-IN')}</span>
                    <span className="text-[var(--text-muted)] ml-1 font-normal">({productTotals.units.toLocaleString('en-IN')}u)</span>
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-primary)] font-extrabold shadow-xs">
                    ₹{productTotals.aov.toLocaleString('en-IN')}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-center bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                    <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] font-mono border ${
                      productTotals.codRatio >= 70 
                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25' 
                        : 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20'
                    }`}>
                      {productTotals.codRatio}%
                    </span>
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-4 text-right bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs text-[10px] text-[var(--text-muted)] font-mono">
                    Portfolio Sum
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Tactile Pagination Toolbar */}
        {productRanking.length > 0 && (
          <div className="p-4 border-t border-[var(--border)] bg-[var(--surface-subtle)]/40 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3 text-[var(--text-muted)] font-mono flex-wrap">
              <span>
                Showing {productRanking.length === 0 ? 0 : (pageSize === 'all' ? 1 : (currentPage - 1) * pageSize + 1)} to {pageSize === 'all' ? productRanking.length : Math.min(currentPage * pageSize, productRanking.length)} of {productRanking.length} SKUs
              </span>
              <div className="flex items-center gap-1 ml-1 sm:ml-3">
                <span className="text-[11px] text-[var(--text-secondary)] font-sans">Per page:</span>
                {[10, 15, 25, 50, 'all'].map((size) => (
                  <button
                    key={size}
                    onClick={() => setPageSize(size)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold transition-all cursor-pointer active:scale-[0.98] ${
                      pageSize === size
                        ? 'bg-[var(--brand-primary)] text-white shadow-2xs'
                        : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border)]'
                    }`}
                  >
                    {size === 'all' ? 'All' : size}
                  </button>
                ))}
              </div>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setCurrentPage(p => Math.max(p - 1, 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] disabled:opacity-40 disabled:pointer-events-none transition font-medium cursor-pointer active:scale-[0.98]"
                >
                  Previous
                </button>

                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(totalPages, 5) }).map((_, i) => {
                    let pageNum;
                    if (totalPages <= 5) {
                      pageNum = i + 1;
                    } else if (currentPage <= 3) {
                      pageNum = i + 1;
                    } else if (currentPage >= totalPages - 2) {
                      pageNum = totalPages - 4 + i;
                    } else {
                      pageNum = currentPage - 2 + i;
                    }

                    const isActive = currentPage === pageNum;
                    return (
                      <button
                        key={pageNum}
                        onClick={() => setCurrentPage(pageNum)}
                        className={`w-7 h-7 rounded-xl text-xs font-mono font-bold transition flex items-center justify-center cursor-pointer active:scale-[0.98] ${
                          isActive
                            ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] border border-[var(--border)] bg-[var(--surface)]'
                        }`}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={() => setCurrentPage(p => Math.min(p + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] disabled:opacity-40 disabled:pointer-events-none transition font-medium cursor-pointer active:scale-[0.98]"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>

    </div>
  );
}

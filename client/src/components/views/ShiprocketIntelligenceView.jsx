import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Truck, 
  Package, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  XCircle, 
  DollarSign, 
  Filter, 
  ArrowRight, 
  MapPin, 
  Calendar,
  ArrowUpDown,
  AlertCircle,
  RefreshCw,
  Info,
  Layers,
  Search,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  ShieldCheck,
  BarChart2,
  Table as TableIcon,
  PieChart as PieChartIcon
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  PieChart, 
  Pie, 
  Cell, 
  Tooltip, 
  Legend,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid
} from 'recharts';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import { api } from '../../utils/api';
import AnalyticsCard from '../common/AnalyticsCard';
import { useLorrigoFreightEvidence } from '../common/LorrigoRateEstimate';
import ReportDropdown from '../ReportDropdown';
import DeliveryCohortTable from '../common/DeliveryCohortTable';
import StateGeographicTable from '../common/StateGeographicTable';
import ProviderLogo from '../ui/ProviderLogo';
import InfoTooltip from '../InfoTooltip';
import StatusBadge from '../ui/StatusBadge';
import LogisticsScopeModal from '../LogisticsScopeModal';

const COURIER_PALETTE = [
  '#3B82F6', // Blue
  '#10B981', // Emerald
  '#8B5CF6', // Purple
  '#F59E0B', // Amber
  '#EC4899', // Pink
  '#06B6D4', // Cyan
  '#F97316', // Orange
  '#6366F1', // Indigo
  '#14B8A6', // Teal
  '#84CC16', // Lime
  '#D946EF', // Fuchsia
  '#E11D48', // Rose
];
export function normalizeShiprocketIntelligenceResponse(apiData) {
  if (!apiData) return null;
  const kpis = apiData.kpis || {};
  const src = apiData.sourcePopulation || {};
  const rec = apiData.shopifyReconciliation || {};
  const recBreakdown = rec.breakdown || kpis.reconciliationBreakdown || {};
  
  const scopedOrders = parseInt(src.scopedOrders ?? kpis.scopedOrders ?? 0, 10);
  const shipments = parseInt(src.shipments ?? kpis.shipments ?? kpis.totalShipments ?? 0, 10);
  const distinctAwbs = parseInt(src.distinctAwbs ?? kpis.distinctAwbs ?? 0, 10);
  const deliveredOrders = parseInt(src.deliveredOrders ?? kpis.deliveredOrders ?? kpis.delivered ?? 0, 10);
  const inTransit = parseInt(src.inTransitOrders ?? kpis.inTransitOrders ?? kpis.inTransit ?? 0, 10);
  const ndr = parseInt(src.ndrOrders ?? kpis.ndrOrders ?? kpis.ndr ?? 0, 10);
  const activeNdr = parseInt(src.activeNdrOrders ?? src.ndrOrders ?? kpis.activeNdrOrders ?? kpis.ndrOrders ?? ndr, 10);
  const pickupPending = parseInt(src.pickupPending ?? kpis.pickupPending ?? 0, 10);
  const awaitingDispatch = parseInt(src.awaitingDispatchOrders ?? kpis.awaitingDispatchOrders ?? kpis.awaitingDispatch ?? 0, 10);
  const activeRtoCount = src.activeRtoOrders ?? kpis.activeRtoOrders;
  const returnedCount = src.returnedOrders ?? src.finalRtoOrders ?? kpis.returnedOrders;
  const activeRto = parseInt(activeRtoCount ?? 0, 10);
  const returned = parseInt(returnedCount ?? 0, 10);
  // When both stages are reported, use them as the source of truth for the Returns total.
  const rto = activeRtoCount != null && returnedCount != null
    ? activeRto + returned
    : parseInt(src.rtoOrders ?? kpis.rtoOrders ?? (activeRto + returned), 10);
  const cancelled = parseInt(src.cancelledOrders ?? kpis.cancelledOrders ?? kpis.cancelled ?? 0, 10);
  const exception = parseInt(src.exceptionOrders ?? kpis.exceptionOrders ?? 0, 10);
  const unknown = parseInt(src.unknownOrders ?? kpis.unknownOrders ?? kpis.unknown ?? 0, 10);
  const inTransitAndNdr = inTransit + activeNdr;

  const freightCoverage = apiData.freightCoverage || 'complete';
  const hasCompleteFreight = freightCoverage === 'complete';
  const deliveryRate = src.deliveryRate ?? kpis.deliveryRate ?? null;
  const rtoRate = src.rtoRate ?? kpis.rtoRate ?? null;

  const forwardFreight = src.forwardFreight ?? kpis.forwardFreight ?? null;
  const rtoFreight = src.rtoFreight ?? kpis.rtoFreight ?? null;
  const hasCourierTaxEvidence = hasCompleteFreight && src.courierTaxIncomplete !== true;
  const courierGst = hasCourierTaxEvidence ? (src.courierGst ?? kpis.courierGst ?? kpis.gst ?? null) : null;
  const codCharges = hasCompleteFreight ? Number(src.codCharges ?? kpis.codCharges ?? 0) : null;
  const baseFreight = hasCourierTaxEvidence ? (src.baseFreight ?? kpis.baseFreight ?? null) : null;
  const gst = hasCourierTaxEvidence ? (src.gst ?? kpis.gst ?? courierGst) : null;
  const totalFreight = src.totalFreight ?? kpis.totalFreight ?? null;
  const recordedFreight = src.recordedFreight ?? totalFreight;
  const avgFreightPerDelivered = hasCompleteFreight && totalFreight != null
    ? Number(src.avgFreightPerDelivered ?? kpis.avgFreightPerDelivered ?? (deliveredOrders > 0 ? (totalFreight / deliveredOrders) : 0))
    : null;

  const shopifyPlacedOrders = parseInt(rec.shopifyPlacedOrders ?? src.shopifyTotalPlacedOrders ?? kpis.shopifyPlacedOrders ?? 0, 10);
  const matchedShopifyOrders = parseInt(rec.matchedShopifyOrders ?? src.shopifyMatchedInPeriod ?? kpis.matchedShopifyOrders ?? 0, 10);
  const unmatchedShopifyOrders = parseInt(rec.unmatchedShopifyOrders ?? kpis.unmatchedShopifyOrders ?? 0, 10);
  const scopedSrOrdersWithShopifyMatch = parseInt(rec.scopedSrOrdersWithShopifyMatch ?? kpis.scopedSrOrdersWithShopifyMatch ?? matchedShopifyOrders, 10);
  const scopedSrOrdersWithoutShopifyMatch = parseInt(rec.scopedSrOrdersWithoutShopifyMatch ?? kpis.scopedSrOrdersWithoutShopifyMatch ?? 0, 10);
  const customOrders = parseInt(recBreakdown.customOrders ?? 0, 10);
  const whatsappOrders = parseInt(recBreakdown.whatsappOrders ?? 0, 10);
  const otherUnmatchedOrders = parseInt(recBreakdown.otherUnmatchedOrders ?? 0, 10);

  return {
    freightCoverage, coverage: apiData.coverage || [], scopeRequired: Boolean(apiData.scopeRequired),
    dataUnavailable: Boolean(apiData.dataUnavailable),
    scopedOrders,
    shipments,
    totalShipments: shipments,
    distinctAwbs,
    deliveredOrders,
    delivered: deliveredOrders,
    inTransit,
    inTransitOrders: inTransit,
    ndr: activeNdr,
    ndrOrders: activeNdr,
    activeNdr,
    pickupPending,
    awaitingDispatch,
    awaitingDispatchOrders: awaitingDispatch,
    rto,
    rtoOrders: rto,
    activeRto,
    returned,
    cancelled,
    cancelledOrders: cancelled,
    exception,
    exceptionOrders: exception,
    unknown,
    unknownOrders: unknown,
    inTransitAndNdr,
    deliveryRate,
    rtoRate,
    forwardFreight,
    rtoFreight,
    courierGst,
    codCharges,
    baseFreight,
    gst,
    totalFreight,
    recordedFreight,
    pricedFreightParcels: src.pricedFreightParcels,
    avgFreightPerDelivered,
    shopifyPlacedOrders,
    matchedShopifyOrders,
    unmatchedShopifyOrders,
    scopedSrOrdersWithShopifyMatch,
    scopedSrOrdersWithoutShopifyMatch,
    customOrders,
    whatsappOrders,
    otherUnmatchedOrders,
    statusDistribution: Array.isArray(apiData.statusDistribution) ? apiData.statusDistribution : [],
    productDelivery: Array.isArray(apiData.productDelivery) ? apiData.productDelivery : [],
    cohorts: Array.isArray(apiData.cohorts) ? apiData.cohorts : [],
    stateBreakdown: Array.isArray(apiData.stateBreakdown) ? apiData.stateBreakdown : [],
    geographyScopedOrders: apiData.geographyScopedOrders ?? scopedOrders,
    freightBreakdown: apiData.freightBreakdown || {},
    allTimeSnapshot: apiData.allTimeSnapshot || null,
    courierScorecard: Array.isArray(apiData.courierScorecard) ? apiData.courierScorecard : [],
    courierRankings: apiData.courierRankings || { bestDelivery: [], fastest: [], lowestRto: [] }
  };
}

const DEFAULT_LOGISTICS_DATA = {
  scopedOrders: 0,
  shipments: 0,
  totalShipments: 0,
  distinctAwbs: 0,
  deliveredOrders: 0,
  delivered: 0,
  inTransit: 0,
  inTransitOrders: 0,
  ndr: 0,
  ndrOrders: 0,
  activeNdr: 0,
  pickupPending: 0,
  awaitingDispatch: 0,
  awaitingDispatchOrders: 0,
  rto: 0,
  rtoOrders: 0,
  activeRto: 0,
  returned: 0,
  cancelled: 0,
  cancelledOrders: 0,
  exception: 0,
  exceptionOrders: 0,
  unknown: 0,
  unknownOrders: 0,
  inTransitAndNdr: 0,
  deliveryRate: null,
  rtoRate: null,
  forwardFreight: null,
  rtoFreight: null,
  courierGst: null,
  codCharges: 0,
  baseFreight: 0,
  gst: null,
  totalFreight: 0,
  avgFreightPerDelivered: null,
  shopifyPlacedOrders: 0,
  matchedShopifyOrders: 0,
  unmatchedShopifyOrders: 0,
  scopedSrOrdersWithShopifyMatch: 0,
  scopedSrOrdersWithoutShopifyMatch: 0,
  customOrders: 0,
  whatsappOrders: 0,
  otherUnmatchedOrders: 0,
  statusDistribution: [],
  productDelivery: [],
  cohorts: [],
  stateBreakdown: [],
  freightBreakdown: {},
  allTimeSnapshot: null,
  courierScorecard: [],
  courierRankings: { bestDelivery: [], fastest: [], lowestRto: [] }
};

function CourierBarTooltip({ active, payload, metric }) {
  if (active && payload && payload.length) {
    const d = payload[0].payload;
    return (
      <div className="bg-[var(--surface)] p-3.5 rounded-xl border border-[var(--border)] shadow-xl text-xs space-y-1.5 font-mono min-w-[220px]">
        <div className="font-sans font-extrabold text-[var(--text-primary)] text-sm pb-1 border-b border-[var(--border)] flex items-center justify-between">
          <span className="truncate pr-2">{d.courier}</span>
          <span className="text-[10px] text-[var(--text-muted)] font-mono shrink-0">
            {d.sampleTier?.includes('VERIFIED') ? '≥30 Verified' : '<30 Emerging'}
          </span>
        </div>
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>Avg Freight / Deliv:</span>
          <span className="font-bold text-[var(--text-primary)] tabular-nums">
            {d.avgFreightPerDelivered != null ? `₹${Number(d.avgFreightPerDelivered).toFixed(2)}` : (d.delivered === 0 ? '—' : `₹${Number(d.avgFreight || 0).toFixed(2)}`)}
          </span>
        </div>
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>Delivery Rate:</span>
          <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {d.deliveryRate != null ? `${d.deliveryRate}%` : '—'}
          </span>
        </div>
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>RTO Rate:</span>
          <span className="font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {d.rtoRate != null ? `${d.rtoRate}%` : '—'}
          </span>
        </div>
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>Total Shipments:</span>
          <span className="font-bold text-[var(--text-primary)] tabular-nums">
            {Number(d.shipments || 0).toLocaleString('en-IN')}
          </span>
        </div>
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>Delivered / RTO:</span>
          <span className="font-bold text-[var(--text-primary)] tabular-nums">
            {Number(d.delivered || 0).toLocaleString('en-IN')} / {Number(d.finalRto || 0).toLocaleString('en-IN')}
          </span>
        </div>
        {d.medianDeliveryDays != null && (
          <div className="flex justify-between text-[var(--text-secondary)]">
            <span>Median Velocity:</span>
            <span className="font-bold text-blue-600 dark:text-blue-400 tabular-nums">
              {d.medianDeliveryDays}d
            </span>
          </div>
        )}
      </div>
    );
  }
  return null;
}

function CourierPieTooltip({ active, payload, metric, total }) {
  if (active && payload && payload.length) {
    const d = payload[0];
    const raw = d.payload?.raw || {};
    const pct = total > 0 ? ((d.value / total) * 100).toFixed(1) : 0;
    return (
      <div className="bg-[var(--surface)] p-3.5 rounded-xl border border-[var(--border)] shadow-xl text-xs space-y-1.5 font-mono min-w-[210px]">
        <div className="font-sans font-extrabold text-[var(--text-primary)] text-sm pb-1 border-b border-[var(--border)]">
          {d.name}
        </div>
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>{metric === 'totalFreight' ? 'Logistics Spend:' : metric === 'delivered' ? 'Delivered Volume:' : 'Shipments Volume:'}</span>
          <span className="font-bold text-[var(--text-primary)] tabular-nums">
            {metric === 'totalFreight' ? `₹${Number(d.value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : Number(d.value).toLocaleString('en-IN')}
          </span>
        </div>
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>Share of Total:</span>
          <span className="font-bold text-blue-600 dark:text-blue-400 tabular-nums">{pct}%</span>
        </div>
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>Avg Freight / Deliv:</span>
          <span className="font-bold text-[var(--text-primary)] tabular-nums">
            {raw.avgFreightPerDelivered != null ? `₹${Number(raw.avgFreightPerDelivered).toFixed(2)}` : (raw.delivered === 0 ? '—' : `₹${Number(raw.avgFreight || 0).toFixed(2)}`)}
          </span>
        </div>
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>Delivery Rate:</span>
          <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {raw.deliveryRate != null ? `${raw.deliveryRate}%` : '—'}
          </span>
        </div>
      </div>
    );
  }
  return null;
}

function money(value, decimals = 2) {
  return value == null ? 'Not Available' : `₹${Number(value).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

export default function ShiprocketIntelligenceView({
  activeProvider = 'Shiprocket', provider = 'shiprocket', connectedSources = [],
  courierChoices = [], onSelectCourier, sourceUnavailable = false
}) {
  const { filterParams, navigateToProduct360 } = useGlobalFilters();
  const { refreshCounter, isDataRefreshing, startRefreshing, stopRefreshing } = useSyncContext();
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastSynced, setLastSynced] = useState(null);
  const [sortField, setSortField] = useState('shipments');
  const [sortDirection, setSortDirection] = useState('desc'); // 'desc' | 'asc' | null
  const [courierSortField, setCourierSortField] = useState(null);
  const [courierSortDirection, setCourierSortDirection] = useState(null); // 'desc' | 'asc' | null
  const [productSearch, setProductSearch] = useState('');
  const [activeGeoTab, setActiveGeoTab] = useState('states');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);
  const [isScopeModalOpen, setScopeModalOpen] = useState(false);
  const [deliveryPageSize, setDeliveryPageSize] = useState(15);
  const [deliveryCurrentPage, setDeliveryCurrentPage] = useState(1);
  const [scorecardViewMode, setScorecardViewMode] = useState('table'); // 'table' | 'bar' | 'pie'
  const [barChartMetric, setBarChartMetric] = useState(provider === 'shiprocket' ? 'avgFreightPerDelivered' : 'deliveryRate'); // 'avgFreightPerDelivered' | 'deliveryRate' | 'shipments'
  const [pieChartMetric, setPieChartMetric] = useState('shipments'); // 'shipments' | 'delivered' | 'totalFreight'

  const requestSeqRef = useRef(0);

  const loadLogistics = async (isManual = false) => {
    const currentSeq = ++requestSeqRef.current;
    if (sourceUnavailable) {
      setData(null);
      setIsLoading(false);
      return;
    }
    if (!data) {
      setIsLoading(true);
    } else {
      if (startRefreshing) startRefreshing(0);
    }
    setError(null);
    try {
      const res = await api.getIntelligenceLogistics({ ...filterParams, provider }, { noCache: isManual });
      if (res && currentSeq === requestSeqRef.current) {
        setData(normalizeShiprocketIntelligenceResponse(res));
        setLastSynced(new Date());
      }
    } catch (err) {
      console.error('Failed to load logistics intelligence:', err);
      if (currentSeq === requestSeqRef.current) setError(err.message || 'Failed to load logistics data');
    } finally {
      if (currentSeq === requestSeqRef.current) {
        setIsLoading(false);
        if (stopRefreshing) stopRefreshing();
      }
    }
  };

  useEffect(() => {
    loadLogistics();
  }, [filterParams.preset, filterParams.startDate, filterParams.endDate, filterParams.includeToday, filterParams.productId, filterParams.paymentMode, refreshCounter, provider, sourceUnavailable]);

  useEffect(() => {
    setDeliveryCurrentPage(1);
  }, [productSearch, sortField, sortDirection, deliveryPageSize]);

  const handleRefreshLogistics = async () => {
    if (provider !== 'shiprocket') {
      await loadLogistics(true);
      return;
    }
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncStatus(null);
    try {
      await api.syncShiprocketReport(filterParams);
      setSyncStatus('success');
      await loadLogistics(true);
      setTimeout(() => setSyncStatus(null), 3000);
    } catch (err) {
      console.error('Shiprocket sync failed:', err);
      setSyncStatus('error');
      setTimeout(() => setSyncStatus(null), 4000);
    } finally {
      setIsSyncing(false);
    }
  };

  const normalized = sourceUnavailable || error ? DEFAULT_LOGISTICS_DATA : data || DEFAULT_LOGISTICS_DATA;
  const reportUnavailable = Boolean(sourceUnavailable || error || normalized.dataUnavailable);
  const hasLorrigo = provider !== 'shiprocket' && !reportUnavailable && normalized.coverage?.some(source => source.provider === 'lorrigo' && source.available);
  const { wallet, shippingCharges } = useLorrigoFreightEvidence({ filters: filterParams, revision: lastSynced?.valueOf(), enabled: hasLorrigo });
  const count = value => reportUnavailable || value == null ? 'Not Available' : Number(value).toLocaleString('en-IN');

  const statusDist = normalized.statusDistribution || [];
  const rawProductDelivery = normalized.productDelivery || [];
  const cohorts = normalized.cohorts || [];
  const states = normalized.stateBreakdown || [];

  // 3-State Sorting for Product Logistics Table
  const handleSort = (field) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDirection('desc'); // 1st click: Descending
    } else if (sortDirection === 'desc') {
      setSortDirection('asc');  // 2nd click: Ascending
    } else {
      setSortField(null);       // 3rd click: Reset to default
      setSortDirection(null);
    }
  };

  // 3-State Sorting for Courier Scorecard Table
  const handleCourierSort = (field) => {
    if (courierSortField !== field) {
      setCourierSortField(field);
      setCourierSortDirection('desc'); // 1st click: Descending
    } else if (courierSortDirection === 'desc') {
      setCourierSortDirection('asc');  // 2nd click: Ascending
    } else {
      setCourierSortField(null);       // 3rd click: Reset to default
      setCourierSortDirection(null);
    }
  };

  const filteredProductDelivery = rawProductDelivery.filter(p => {
    if (!productSearch) return true;
    const q = productSearch.toLowerCase();
    return (
      (p.productName || '').toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q)
    );
  });

  const sortedProductDelivery = useMemo(() => {
    const list = [...filteredProductDelivery];
    if (!sortField || !sortDirection) {
      return list.sort((a, b) => (b.shipments || 0) - (a.shipments || 0));
    }
    return list.sort((a, b) => {
      let valA = a[sortField] ?? 0;
      let valB = b[sortField] ?? 0;
      if (typeof valA === 'string' || typeof valB === 'string') {
        valA = (valA || '').toLowerCase();
        bVal = (bVal || '').toLowerCase();
        if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
        if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
        return 0;
      }
      return sortDirection === 'asc' ? valA - valB : valB - valA;
    });
  }, [filteredProductDelivery, sortField, sortDirection]);

  // Sorted Courier Partner Scorecard
  const sortedCourierScorecard = useMemo(() => {
    const list = [...(normalized?.courierScorecard || [])];
    if (!courierSortField || !courierSortDirection) return list;

    return list.sort((a, b) => {
      let aVal = a[courierSortField];
      let bVal = b[courierSortField];

      if (courierSortField === 'courier') {
        aVal = (aVal || '').toLowerCase();
        bVal = (bVal || '').toLowerCase();
        if (aVal < bVal) return courierSortDirection === 'asc' ? -1 : 1;
        if (aVal > bVal) return courierSortDirection === 'asc' ? 1 : -1;
        return 0;
      }

      if (courierSortField === 'avgFreightPerDelivered') {
        aVal = a.avgFreightPerDelivered != null ? Number(a.avgFreightPerDelivered) : Number(a.avgFreight || 0);
        bVal = b.avgFreightPerDelivered != null ? Number(b.avgFreightPerDelivered) : Number(b.avgFreight || 0);
      } else {
        aVal = aVal === null || aVal === undefined ? (courierSortDirection === 'asc' ? Infinity : -Infinity) : Number(aVal);
        bVal = bVal === null || bVal === undefined ? (courierSortDirection === 'asc' ? Infinity : -Infinity) : Number(bVal);
      }

      return courierSortDirection === 'asc' ? aVal - bVal : bVal - aVal;
    });
  }, [normalized?.courierScorecard, courierSortField, courierSortDirection]);

  // Calculate portfolio totals across all filtered products
  const productDeliveryTotals = useMemo(() => {
    const count = sortedProductDelivery.length;
    let shipments = 0;
    let delivered = 0;
    let inTransit = 0;
    let settled = 0;
    let totalFreightSum = 0;

    for (const p of sortedProductDelivery) {
      const s = Number(p.shipments || 0);
      shipments += s;
      delivered += Number(p.delivered || 0);
      inTransit += Number(p.inTransit || 0);
      settled += Number(p.delivered || 0) + Number(p.returned ?? p.rto ?? 0);
      const f = Number(p.freight ?? (Number(p.avgFreight || 0) * s));
      totalFreightSum += f;
    }

    const deliveryRate = settled > 0 ? Number(((delivered / settled) * 100).toFixed(1)) : null;
    const avgFreight = shipments > 0 ? Math.round(totalFreightSum / shipments) : 0;

    return {
      count,
      shipments,
      delivered,
      inTransit,
      deliveryRate,
      avgFreight
    };
  }, [sortedProductDelivery]);

  const totalDeliveryPages = deliveryPageSize === 'all' ? 1 : Math.max(1, Math.ceil(sortedProductDelivery.length / (typeof deliveryPageSize === 'number' ? deliveryPageSize : 15)));
  const paginatedProductDelivery = useMemo(() => {
    if (deliveryPageSize === 'all') return sortedProductDelivery;
    const num = typeof deliveryPageSize === 'number' ? deliveryPageSize : 15;
    const start = (deliveryCurrentPage - 1) * num;
    return sortedProductDelivery.slice(start, start + num);
  }, [sortedProductDelivery, deliveryCurrentPage, deliveryPageSize]);

  // Calculate totals across active couriers in the scorecard
  const courierTotals = useMemo(() => {
    const list = normalized.courierScorecard || [];
    let shipments = 0;
    let delivered = 0;
    let finalRto = 0;
    let activeRto = 0;
    let activeNdr = 0;
    let deliveredFreight = 0;
    let codShipments = 0;

    for (const c of list) {
      const s = Number(c.shipments || 0);
      shipments += s;
      delivered += Number(c.delivered || 0);
      finalRto += Number(c.finalRto || 0);
      activeNdr += Number(c.activeNdr || 0);
      activeRto += Number(c.activeRto || 0);
      if (c.delivered > 0) deliveredFreight += c.avgFreightPerDelivered == null ? NaN : c.avgFreightPerDelivered * c.delivered;
      codShipments += s * (Number(c.codShare || 0) / 100);
    }

    const settled = delivered + activeRto + finalRto;
    const deliveryRate = settled > 0 ? Number(((delivered / settled) * 100).toFixed(1)) : null;
    const rtoRate = settled > 0 ? Number((((activeRto + finalRto) / settled) * 100).toFixed(1)) : null;
    const avgFreight = delivered > 0 && Number.isFinite(deliveredFreight) ? Number((deliveredFreight / delivered).toFixed(2)) : null;
    const codShare = shipments > 0 ? Math.round((codShipments / shipments) * 100) : 0;
    const prepaidShare = 100 - codShare;

    return {
      count: list.length,
      shipments,
      delivered,
      finalRto,
      activeNdr,
      deliveryRate,
      rtoRate,
      avgFreight,
      codShare,
      prepaidShare
    };
  }, [normalized.courierScorecard]);

  // Memoized data for Courier Bar Chart
  const courierBarData = useMemo(() => {
    const list = [...(normalized?.courierScorecard || [])].filter(c => (c.shipments || 0) > 0);
    if (barChartMetric === 'avgFreightPerDelivered') {
      return list.sort((a, b) => (Number(b.avgFreightPerDelivered || b.avgFreight || 0) - Number(a.avgFreightPerDelivered || a.avgFreight || 0)));
    }
    if (barChartMetric === 'deliveryRate') {
      return list.sort((a, b) => (Number(b.deliveryRate || 0) - Number(a.deliveryRate || 0)));
    }
    return list.sort((a, b) => (b.shipments || 0) - (a.shipments || 0));
  }, [normalized?.courierScorecard, barChartMetric]);

  // Memoized data for Courier Pie / Donut Chart
  const courierPieData = useMemo(() => {
    const list = [...(normalized?.courierScorecard || [])].filter(c => (c.shipments || 0) > 0);
    const items = list.map((c, idx) => {
      let val = 0;
      if (pieChartMetric === 'delivered') val = c.delivered || 0;
      else if (pieChartMetric === 'totalFreight') val = c.totalFreight || 0;
      else val = c.shipments || 0;
      return {
        name: c.courier,
        value: Number(val),
        color: COURIER_PALETTE[idx % COURIER_PALETTE.length],
        raw: c
      };
    }).filter(item => item.value > 0);
    return items.sort((a, b) => b.value - a.value);
  }, [normalized?.courierScorecard, pieChartMetric]);

  // Calculate logistics stage percentages
  const hasStageDenominator = !reportUnavailable && normalized.scopedOrders > 0;
  const totalStages = Math.max(Number(normalized.scopedOrders || 0), 1);
  const pAwaiting = (((Number(normalized.awaitingDispatch || 0)) / totalStages) * 100).toFixed(1);
  const pInTransit = (((Number(normalized.inTransit || 0)) / totalStages) * 100).toFixed(1);
  const pNdr = (((Number(normalized.activeNdr || 0)) / totalStages) * 100).toFixed(1);
  const pDelivered = (((Number(normalized.deliveredOrders || 0)) / totalStages) * 100).toFixed(1);
  const pRto = (((Number(normalized.rto || 0)) / totalStages) * 100).toFixed(1);

  if (isLoading && !data && !sourceUnavailable) {
    return (
      <div role="status" className="space-y-6 animate-pulse">
        <p className="text-sm text-[var(--text-secondary)]">Loading Fulfillment Truth…</p>
        <div className="h-16 bg-[var(--surface-subtle)] rounded-2xl w-full"></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-32 bg-[var(--surface-subtle)] rounded-2xl"></div>
          ))}
        </div>
        <div className="h-44 bg-[var(--surface-subtle)] rounded-2xl"></div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 bg-[var(--surface-subtle)] rounded-2xl"></div>
          <div className="h-72 bg-[var(--surface-subtle)] rounded-2xl"></div>
        </div>
      </div>
    );
  }

  const hasCompleteFreight = !reportUnavailable && (!normalized.freightCoverage || normalized.freightCoverage === 'complete');
  const recordedFreight = reportUnavailable ? null : normalized.recordedFreight;
  const hasForwardOnly = recordedFreight == null && !reportUnavailable && normalized.forwardFreight != null;
  const lorrigoFreight = wallet?.movements > 0 ? wallet.netDeducted : null;
  const showsLorrigoFreight = !hasForwardOnly && recordedFreight == null && lorrigoFreight != null;
  const visibleFreight = hasForwardOnly ? normalized.forwardFreight : showsLorrigoFreight ? Math.abs(lorrigoFreight) : recordedFreight;
  const lorrigoLabel = lorrigoFreight < 0 ? 'Lorrigo net wallet credit' : 'Lorrigo net wallet deduction';
  const freightLabel = hasCompleteFreight ? 'Total Scoped Freight' : hasForwardOnly ? 'Recorded Forward Freight'
    : showsLorrigoFreight ? lorrigoLabel : 'Recorded Courier Freight';
  const showsBothFreightSources = provider === 'all' && !showsLorrigoFreight && visibleFreight != null && lorrigoFreight != null;
  const reportSources = normalized.coverage?.length ? normalized.coverage : connectedSources;
  const blendedSourceNames = normalized.coverage?.filter(source => source.available).map(source => source.name) ?? [];
  const scopeProvider = provider === 'all'
    ? reportSources.find(source => source.scopeRequired)?.provider || (reportSources.length === 1 ? reportSources[0].provider : null)
    : sourceUnavailable ? null : provider;
  const scopeModal = (
    <LogisticsScopeModal isOpen={isScopeModalOpen} onClose={() => setScopeModalOpen(false)}
      provider={scopeProvider} onScopeSaved={() => loadLogistics(true)} />
  );
  return (
    <div 
      className={`space-y-6 ${isSyncing || isDataRefreshing ? 'is-refreshing-data' : ''} ${isSyncing ? 'is-syncing-data' : ''}`}
      data-refreshing={isSyncing || isDataRefreshing ? 'true' : 'false'}
      data-syncing={isSyncing ? 'true' : 'false'}
    >
      
      {/* 1. Tactical Command Header with Connected Provider Branding */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[var(--surface)] p-4 sm:p-5 rounded-2xl border border-[var(--border)] shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 flex items-center justify-center shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)] tracking-tight">
                Fulfillment Truth Command Center
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>{activeProvider}</span>
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] font-medium">
              {provider === 'all' && blendedSourceNames.length > 0
                ? `Data from ${blendedSourceNames.join(' + ')}`
                : 'Physical dispatch tracking, carrier velocity, active NDR recovery, and delivered actuals.'}
            </p>
          </div>
        </div>

        {/* Action Buttons: Scope Settings + Direct Connector Sync */}
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {courierChoices.length > 1 && (
            <ReportDropdown title="Courier" choices={courierChoices}
              selected={courierChoices.find(choice => choice.provider === provider)} onSelect={onSelectCourier} />
          )}
          {scopeProvider && <button
            onClick={() => setScopeModalOpen(true)}
            className="btn-tactile flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-primary)] border border-[var(--border)] transition cursor-pointer active:scale-[0.98]"
            title="Configure Logistics Store & Pickup Scope"
          >
            <Filter className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
            <span>Scope Settings</span>
          </button>}

          <button
            onClick={handleRefreshLogistics}
            disabled={isSyncing || sourceUnavailable}
            className="btn-tactile flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--brand-primary)] hover:opacity-90 text-white shadow-2xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing…' : provider === 'shiprocket' ? 'Sync Logistics' : 'Refresh Data'}</span>
          </button>

          {syncStatus === 'success' && (
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">✓ Synced</span>
          )}
          {syncStatus === 'error' && (
            <span className="text-xs font-bold text-rose-600 dark:text-rose-400">✗ Failed</span>
          )}
        </div>
      </div>

      {reportUnavailable && (
        <div role="status" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--text-secondary)]">
          Not Available. {error || normalized.coverage?.map(source => source.message).filter(Boolean).join(' ')}
          {error && <button className="gp-button-secondary ml-3 px-3 py-1.5" onClick={() => loadLogistics(true)}>Retry</button>}
        </div>
      )}
      {!reportUnavailable && normalized.coverage?.some(source => !source.available) && (
        <div role="status" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--text-secondary)]">
          Showing the available sources. {normalized.coverage.filter(source => !source.available).map(source => `${source.name}: ${source.message}`).join(' ')}
        </div>
      )}

      {/* 2. The 4 Golden Logistics KPIs (Frosted Apple HIG Surfaces) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* KPI 1: Delivered Actuals */}
        <AnalyticsCard
          isLoading={isLoading}
          title="Delivered Actuals"
          value={count(normalized.deliveredOrders)}
          subtitle={`${normalized.deliveryRate != null ? `${normalized.deliveryRate}%` : '—'} Cohort Delivery Rate`}
          source={`Fulfillment Truth (${activeProvider})`}
          variant={(normalized.deliveredOrders || 0) > 0 ? 'emerald' : 'default'}
          tooltip={{
            title: "Delivered Actuals",
            description: "Physical orders whose terminal courier status is verified Delivered within the scoped cohort.",
            source: `${activeProvider} Courier Status API`,
            sourceType: "shiprocket",
            formula: "COUNT(DISTINCT awb) where courier_status = 'DELIVERED'"
          }}
        />

        {/* KPI 2: Dispatched Pipeline */}
        <AnalyticsCard
          isLoading={isLoading}
          title="Dispatched Pipeline"
          value={count(normalized.inTransitAndNdr)}
          subtitle={reportUnavailable ? 'Not Available' : `${normalized.inTransit || 0} In Transit • ${normalized.activeNdr || 0} Active NDR`}
          source={`Fulfillment Truth (${activeProvider})`}
          variant={(normalized.inTransitAndNdr || 0) > 0 ? 'blue' : 'default'}
          tooltip={{
            title: "Dispatched Pipeline",
            description: "Packages physically moving through carrier networks, including first-attempt transit and active delivery retry exceptions.",
            source: `${activeProvider} Live Transit Stream`,
            sourceType: "shiprocket",
            formula: "In Transit + Active NDR"
          }}
        />

        {/* KPI 3: NDR Recovery Velocity */}
        <AnalyticsCard
          isLoading={isLoading}
          title="Active NDR Cases"
          value={count(normalized.activeNdr)}
          subtitle={reportUnavailable ? 'Awaiting Dispatch: Not Available' : `Awaiting Dispatch: ${normalized.awaitingDispatch || 0} pkgs`}
          source={`Fulfillment Truth (${activeProvider})`}
          variant={(normalized.activeNdr || 0) > 0 ? 'amber' : 'default'}
          tooltip={{
            title: "Non-Delivery Report (NDR) Queue",
            description: "Shipments that experienced a failed delivery attempt and are currently awaiting customer re-attempt or verification.",
            source: `${activeProvider} NDR Escalations`,
            sourceType: "shiprocket",
            formula: "COUNT(awb) where status = 'NDR'"
          }}
        />

        {/* KPI 4: Courier Freight Liability */}
        <AnalyticsCard
          isLoading={isLoading}
          title="Realized Courier Freight"
          compactValue
          value={money(visibleFreight)}
          subtitle={showsBothFreightSources ? <>
            <span className="block">Shiprocket {hasForwardOnly ? 'forward freight' : 'recorded freight'}</span>
            <span className="block">{lorrigoLabel} {money(Math.abs(lorrigoFreight))}</span>
            <span className="block">Lorrigo deducted {money(wallet.debit)} · Added {money(wallet.credit)}</span>
            <span className="block">Combined billed total pending</span>
          </> : hasCompleteFreight ? `Avg: ${money(normalized.avgFreightPerDelivered)} / Deliv`
            : hasForwardOnly ? 'Shiprocket forward freight · Total incomplete'
            : showsLorrigoFreight ? <>
              <span className="block">Deducted {money(wallet.debit)} · Added {money(wallet.credit)}</span>
              <span className="block">{lorrigoLabel}</span>
            </>
            : visibleFreight != null ? (normalized.pricedFreightParcels != null
              ? `Partial · ${count(normalized.pricedFreightParcels)} of ${count(normalized.distinctAwbs)} tracked parcels`
              : 'Partial · Total billed freight incomplete') : 'Billed freight not verified'}
          source={`Fulfillment Truth (${activeProvider})`}
          variant="default"
          tooltip={{
            title: freightLabel,
            description: hasCompleteFreight
              ? 'Total logistics deductions for the selected parcels.'
              : 'Shows available recorded amounts. Full charges and adjustments for the selected parcels are still incomplete.',
            source: showsBothFreightSources ? 'Shiprocket ledger and Lorrigo wallet' : showsLorrigoFreight ? 'Lorrigo wallet' : 'Shiprocket ledger',
            sourceType: "shiprocket",
            formula: hasCompleteFreight ? 'Posted freight and adjustments, net of recorded credits' : undefined
          }}
        />
      </div>

      {/* 3. Logistics Pipeline Horizontal Stage Flow */}
      <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-blue-500"></div>
            <h3 className="text-sm font-extrabold text-[var(--text-primary)] tracking-tight">
              Logistics Pipeline Velocity & Outcomes
            </h3>
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)]">
            <span className="whitespace-nowrap">
              Orders <strong className="text-[var(--text-primary)]">{count(normalized.scopedOrders)}</strong>
            </span>
            <span className="ml-3 whitespace-nowrap">
              Parcels <strong className="text-[var(--text-primary)]">{count(normalized.shipments)}</strong>
            </span>
          </span>
        </div>

        {/* 5-Stage Visual Progress Bar */}
        <div className="space-y-2">
          <div className="h-3.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden flex shadow-inner border border-[var(--border)]">
            <div style={{ width: `${pAwaiting}%` }} className="bg-slate-400 dark:bg-slate-600 transition-all" title={hasStageDenominator ? `Awaiting Dispatch: ${normalized.awaitingDispatch} (${pAwaiting}%)` : 'Awaiting Dispatch: Not Available'} />
            <div style={{ width: `${pInTransit}%` }} className="bg-blue-500 transition-all" title={hasStageDenominator ? `In Transit: ${normalized.inTransit} (${pInTransit}%)` : 'In Transit: Not Available'} />
            <div style={{ width: `${pNdr}%` }} className="bg-amber-500 transition-all" title={hasStageDenominator ? `Active NDR: ${normalized.activeNdr} (${pNdr}%)` : 'Active NDR: Not Available'} />
            <div style={{ width: `${pDelivered}%` }} className="bg-emerald-500 transition-all" title={hasStageDenominator ? `Delivered: ${normalized.deliveredOrders} (${pDelivered}%)` : 'Delivered: Not Available'} />
            <div style={{ width: `${pRto}%` }} className="bg-rose-500 transition-all" title={hasStageDenominator ? `RTO / Returned: ${normalized.rto} (${pRto}%)` : 'RTO / Returned: Not Available'} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
            <div className="p-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
              <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider block">1. Manifest Queue</span>
              <span className="text-sm font-extrabold font-mono text-[var(--text-primary)] mt-0.5 block">{count(normalized.awaitingDispatch)}</span>
              <span className="text-[10px] text-[var(--text-muted)] font-mono">{hasStageDenominator ? `${pAwaiting}% of cohort` : 'Not Available'}</span>
            </div>

            <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20">
              <span className="text-[10px] font-bold text-blue-700 dark:text-blue-300 uppercase tracking-wider block">2. In Transit</span>
              <span className="text-sm font-extrabold font-mono text-blue-900 dark:text-blue-200 mt-0.5 block">{count(normalized.inTransit)}</span>
              <span className="text-[10px] text-blue-600 dark:text-blue-400 font-mono">{hasStageDenominator ? `${pInTransit}% on road` : 'Not Available'}</span>
            </div>

            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
              <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 uppercase tracking-wider block">3. Active NDR</span>
              <span className="text-sm font-extrabold font-mono text-amber-900 dark:text-amber-200 mt-0.5 block">{count(normalized.activeNdr)}</span>
              <span className="text-[10px] text-amber-600 dark:text-amber-400 font-mono">{hasStageDenominator ? `${pNdr}% retrying` : 'Not Available'}</span>
            </div>

            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider block">4. Delivered</span>
              <span className="text-sm font-extrabold font-mono text-emerald-900 dark:text-emerald-200 mt-0.5 block">{count(normalized.deliveredOrders)}</span>
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono font-bold">{hasStageDenominator ? `${pDelivered}% delivered` : 'Not Available'}</span>
            </div>

            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20">
              <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider block">5. Returns</span>
              <span className="text-sm font-extrabold font-mono text-rose-900 dark:text-rose-200 mt-0.5 block">{count(normalized.rto)}</span>
              <span className="text-[10px] text-rose-600 dark:text-rose-400 font-mono">{reportUnavailable ? 'Not Available' : `${normalized.returned} complete · ${normalized.activeRto} in progress`}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Cross-Platform Reconciliation Strip (Shopify ↔ Shiprocket) */}
      <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-extrabold text-[var(--text-primary)] tracking-tight">
              Commerce ↔ Logistics Cross-Platform Reconciliation
            </h3>
            <InfoTooltip
              title="Cross-Platform Entity Triangulation"
              description="Verifies customer order intake from the commerce store against physical manifests generated in the courier network."
              source={`Commerce records + ${activeProvider}`}
              sourceType="formula"
              formula="Shopify Placed Orders = Matched Orders + Unmatched Orders"
            />
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)]">
            {freightLabel}: <strong className="text-[var(--text-primary)]">{money(visibleFreight)}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] flex flex-col justify-between">
            <span className="text-[11px] font-bold text-[var(--text-muted)]">Shopify Placed Orders</span>
            <div className="text-lg font-black text-[var(--text-primary)] font-mono mt-1">{count(normalized.shopifyPlacedOrders)}</div>
            <div className="text-[10px] text-[var(--text-muted)] mt-1 font-mono">Commerce Inception Cohort</div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex flex-col justify-between">
            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">Matched & Manifested</span>
            <div className="text-lg font-black text-emerald-900 dark:text-emerald-200 font-mono mt-1">{count(normalized.matchedShopifyOrders)}</div>
            <div className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-1 font-mono">Dispatched & Linked to Shopify</div>
          </div>

          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 flex flex-col justify-between">
            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">Awaiting Courier Dispatch</span>
            <div className="text-lg font-black text-amber-900 dark:text-amber-200 font-mono mt-1">{count(normalized.unmatchedShopifyOrders)}</div>
            <div className="text-[10px] text-amber-700 dark:text-amber-400 mt-1 font-mono">Placed on Shopify, Pending AWB</div>
          </div>

          <div className="p-3.5 rounded-xl bg-purple-500/10 border border-purple-500/20 flex flex-col justify-between">
            <span className="text-[11px] font-bold text-purple-700 dark:text-purple-300">Direct Courier Waybills</span>
            <div className="text-lg font-black text-purple-900 dark:text-purple-200 font-mono mt-1">{count(normalized.scopedSrOrdersWithoutShopifyMatch)}</div>
            <div className="text-[10px] text-purple-700 dark:text-purple-400 mt-1 font-mono">Custom / WhatsApp / Manual Orders</div>
          </div>
        </div>
      </div>

      {/* 5. Charts Row: Status Donut + Courier Freight Economics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Status Distribution Donut Chart */}
        <div className="bg-[var(--surface)] p-5 sm:p-6 rounded-2xl border border-[var(--border)] shadow-2xs space-y-4 flex flex-col justify-between">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)] tracking-tight">
                Canonical Status Distribution
              </h3>
              <p className="text-xs text-[var(--text-muted)] font-medium">Terminal state categorization across scoped shipments</p>
            </div>
            <span className="text-xs font-mono font-bold text-[var(--text-primary)]">
              {count(normalized.scopedOrders)} Orders
            </span>
          </div>

          <div className="h-[240px] w-full flex items-center justify-center relative">
            {statusDist.length > 0 && normalized.scopedOrders > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusDist}
                    cx="50%"
                    cy="50%"
                    innerRadius={65}
                    outerRadius={92}
                    paddingAngle={3}
                    dataKey="count"
                  >
                    {statusDist.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color || '#3B82F6'} />
                    ))}
                  </Pie>
                  <Tooltip 
                    formatter={(val, name, props) => [`${val} orders (${props.payload.percentage || 0}%)`, name]}
                    contentStyle={{ 
                      borderRadius: '1rem', 
                      border: '1px solid var(--border)', 
                      background: 'var(--surface)', 
                      color: 'var(--text-primary)', 
                      fontSize: '11px', 
                      fontFamily: 'monospace' 
                    }}
                  />
                  <Legend 
                    verticalAlign="bottom" 
                    height={36} 
                    iconType="circle"
                    formatter={(value, entry) => (
                      <span className="text-xs font-bold text-[var(--text-primary)] mr-2">
                        {value} ({entry.payload.count})
                      </span>
                    )}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="text-xs text-[var(--text-muted)] font-mono text-center">
                {reportUnavailable ? 'Not Available' : 'No delivery distribution records for this period'}
              </div>
            )}
          </div>
        </div>

        {/* Courier Freight Economics */}
        <div className="bg-[var(--surface)] p-5 sm:p-6 rounded-2xl border border-[var(--border)] shadow-2xs space-y-4 flex flex-col justify-between">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)] tracking-tight">
                Courier Deduction Breakdown
              </h3>
              <p className="text-xs text-[var(--text-muted)] font-medium">{provider === 'lorrigo' ? 'Lorrigo Shipping Charges by parcel' : 'Forward, reverse, and statutory 18% courier GST'}</p>
            </div>
            <span className="text-xs font-mono font-bold text-[var(--text-primary)]">
              {freightLabel}: {money(visibleFreight)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
              <span className="text-[10px] uppercase font-bold text-[var(--text-muted)] block tracking-wider">Base Forward Freight</span>
              <span className="text-base font-black text-[var(--text-primary)] font-mono mt-1 block">
                {money(provider === 'lorrigo' ? shippingCharges?.forwardFreight : normalized.forwardFreight)}
              </span>
              <span className="text-[10px] text-[var(--text-muted)] font-mono mt-0.5 block">{hasCompleteFreight ? 'Excl. Tax' : 'Recorded amounts'}</span>
            </div>

            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20">
              <span className="text-[10px] uppercase font-bold text-rose-700 dark:text-rose-300 block tracking-wider">RTO Reverse Freight</span>
              <span className="text-base font-black text-rose-900 dark:text-rose-200 font-mono mt-1 block">
                {money(provider === 'lorrigo' ? shippingCharges?.rtoFreight : normalized.rtoFreight)}
              </span>
              <span className="text-[10px] text-rose-600 dark:text-rose-400 font-mono mt-0.5 block">{hasCompleteFreight ? 'Reverse Surcharges' : 'Recorded amounts'}</span>
            </div>

            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-300 block tracking-wider">{provider === 'lorrigo' ? 'Courier GST' : 'Courier GST (18%)'}</span>
              <span className="text-base font-black text-emerald-900 dark:text-emerald-200 font-mono mt-1 block">
                {money(normalized.gst)}
              </span>
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono mt-0.5 block">{provider === 'lorrigo' ? 'Itemized tax required' : 'Input Tax Credit (ITC)'}</span>
            </div>

            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20">
              <span className="text-[10px] uppercase font-bold text-blue-700 dark:text-blue-300 block tracking-wider">Avg Freight / Deliv</span>
              <span className="text-base font-black text-blue-900 dark:text-blue-200 font-mono mt-1 block">
                {money(provider === 'lorrigo' ? shippingCharges?.avgFreightPerDelivered : normalized.avgFreightPerDelivered)}
              </span>
              <span className="text-[10px] text-blue-600 dark:text-blue-400 font-mono mt-0.5 block">{provider === 'lorrigo' ? 'Reported charges on delivered parcels' : 'Unit Logistics Cost'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 6. Courier Intelligence & Performance Scorecard */}
        <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs overflow-hidden space-y-4 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Truck className="w-4.5 h-4.5 text-blue-500" />
                <h3 className="text-base font-extrabold text-[var(--text-primary)] tracking-tight">
                  Courier Intelligence & Economics Scorecard
                </h3>
              </div>
              <p className="text-xs text-[var(--text-secondary)] font-medium mt-0.5">
                Benchmark delivery velocity, reverse RTO rate, and base freight per delivered package across carrier partners.
              </p>
            </div>

            {/* View Mode Switcher: Table | Bar Chart | Pie Chart */}
            <div className="flex items-center gap-2">
              <div className="flex items-center p-1 bg-[var(--surface-subtle)] rounded-xl border border-[var(--border)] shadow-2xs">
                <button
                  type="button"
                  onClick={() => setScorecardViewMode('table')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
                    scorecardViewMode === 'table'
                      ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <TableIcon className="w-3.5 h-3.5" />
                  <span>Table</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScorecardViewMode('bar')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
                    scorecardViewMode === 'bar'
                      ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <BarChart2 className="w-3.5 h-3.5" />
                  <span>Bar Chart</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScorecardViewMode('pie')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
                    scorecardViewMode === 'pie'
                      ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <PieChartIcon className="w-3.5 h-3.5" />
                  <span>Pie Chart</span>
                </button>
              </div>
              <span className="hidden sm:inline-block text-xs font-mono font-bold text-[var(--text-muted)] pl-1">
                {normalized.courierScorecard.length} Couriers
              </span>
            </div>
          </div>

          {!normalized.courierScorecard.length && (
            <p className="text-sm text-[var(--text-muted)]">{reportUnavailable ? 'Not Available' : 'No courier records for this period'}</p>
          )}

          {/* VIEW 1: TABLE VIEW */}
          {normalized.courierScorecard.length > 0 && scorecardViewMode === 'table' && (
          <div className="overflow-x-auto overflow-y-auto max-h-[480px] relative">
            <table className="w-full text-left border-separate border-spacing-0">
              <thead className="sticky top-0 z-20 bg-[var(--surface-subtle)] shadow-xs">
                <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
                  <th 
                    onClick={() => handleCourierSort('courier')}
                    className="py-3.5 px-3.5 bg-[var(--surface-subtle)] whitespace-nowrap cursor-pointer select-none group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={courierSortField === 'courier' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Courier Partner
                      </span>
                      {courierSortField === 'courier' ? (
                        courierSortDirection === 'desc' ? (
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
                    onClick={() => handleCourierSort('shipments')}
                    className="py-3.5 px-3 text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none cursor-pointer group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={courierSortField === 'shipments' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Shipments
                      </span>
                      {courierSortField === 'shipments' ? (
                        courierSortDirection === 'desc' ? (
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
                    onClick={() => handleCourierSort('delivered')}
                    className="py-3.5 px-3 text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none cursor-pointer group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={courierSortField === 'delivered' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Delivered
                      </span>
                      {courierSortField === 'delivered' ? (
                        courierSortDirection === 'desc' ? (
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
                    onClick={() => handleCourierSort('finalRto')}
                    className="py-3.5 px-3 text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none cursor-pointer group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={courierSortField === 'finalRto' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Final RTO
                      </span>
                      {courierSortField === 'finalRto' ? (
                        courierSortDirection === 'desc' ? (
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
                    onClick={() => handleCourierSort('activeNdr')}
                    className="py-3.5 px-3 text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none cursor-pointer group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={courierSortField === 'activeNdr' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Active NDR
                      </span>
                      {courierSortField === 'activeNdr' ? (
                        courierSortDirection === 'desc' ? (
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
                    onClick={() => handleCourierSort('deliveryRate')}
                    className="py-3.5 px-3 text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none cursor-pointer group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={courierSortField === 'deliveryRate' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Delivery %
                      </span>
                      {courierSortField === 'deliveryRate' ? (
                        courierSortDirection === 'desc' ? (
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
                    onClick={() => handleCourierSort('rtoRate')}
                    className="py-3.5 px-3 text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none cursor-pointer group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={courierSortField === 'rtoRate' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        RTO %
                      </span>
                      {courierSortField === 'rtoRate' ? (
                        courierSortDirection === 'desc' ? (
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
                    onClick={() => handleCourierSort('avgFreightPerDelivered')}
                    className="py-3.5 px-3 text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none cursor-pointer group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={courierSortField === 'avgFreightPerDelivered' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Avg Freight/Deliv
                      </span>
                      {courierSortField === 'avgFreightPerDelivered' ? (
                        courierSortDirection === 'desc' ? (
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
                    onClick={() => handleCourierSort('medianDeliveryDays')}
                    className="py-3.5 px-3 text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none cursor-pointer group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={courierSortField === 'medianDeliveryDays' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        Median Days
                      </span>
                      {courierSortField === 'medianDeliveryDays' ? (
                        courierSortDirection === 'desc' ? (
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
                    onClick={() => handleCourierSort('codShare')}
                    className="py-3.5 px-3 text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none cursor-pointer group hover:text-[var(--text-primary)] transition"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={courierSortField === 'codShare' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>
                        COD / Prepaid
                      </span>
                      {courierSortField === 'codShare' ? (
                        courierSortDirection === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                      )}
                    </div>
                  </th>

                  <th className="py-3.5 px-3.5 text-center bg-[var(--surface-subtle)] whitespace-nowrap">Sample Tier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] font-mono text-[11px]">
                {sortedCourierScorecard.map((c, idx) => (
                  <tr key={idx} className="hover:bg-[var(--hover)] transition-colors">
                    <td className="py-3 px-3.5 font-sans font-bold text-[var(--text-primary)] flex items-center gap-2 border-b border-[var(--border)]">
                      <Truck className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span>{c.courier}</span>
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-[var(--text-primary)] border-b border-[var(--border)] tabular-nums">
                      {(c.shipments || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-3 text-right text-emerald-600 dark:text-emerald-400 font-bold border-b border-[var(--border)] tabular-nums">
                      {(c.delivered || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-3 text-right text-rose-600 dark:text-rose-400 font-bold border-b border-[var(--border)] tabular-nums">
                      {(c.finalRto || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-3 text-right text-amber-600 dark:text-amber-400 border-b border-[var(--border)] tabular-nums">
                      {(c.activeNdr || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-3 text-right border-b border-[var(--border)]">
                      <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                        c.deliveryRate != null && c.deliveryRate >= 70
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                          : c.deliveryRate != null && c.deliveryRate < 50
                          ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                      }`}>
                        {c.deliveryRate != null ? `${c.deliveryRate}%` : '—'}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right text-[var(--text-secondary)] border-b border-[var(--border)]">
                      {c.rtoRate != null ? `${c.rtoRate}%` : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-[var(--text-primary)] border-b border-[var(--border)] tabular-nums">
                      {hasCompleteFreight && c.delivered > 0 ? money(c.avgFreightPerDelivered ?? c.avgFreight) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right text-blue-600 dark:text-blue-400 font-bold border-b border-[var(--border)]">
                      {c.medianDeliveryDays != null ? `${c.medianDeliveryDays}d` : '—'}
                    </td>
                    <td className="py-3 px-3 text-right text-[10px] font-sans border-b border-[var(--border)]">
                      <span className="text-amber-600 dark:text-amber-400 font-bold">{Number(c.codShare || 0)}% COD</span>
                      <span className="text-[var(--text-muted)]"> / </span>
                      <span className="text-blue-600 dark:text-blue-400 font-bold">{Number(c.prepaidShare || 0)}% Pre</span>
                    </td>
                    <td className="py-3 px-3.5 text-center border-b border-[var(--border)]">
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                        c.sampleQualified
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]'
                      }`}>
                        {c.sampleQualified ? '≥30 Verified' : '<30 Emerging'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              {/* Frozen Sticky Footer with Grand Totals */}
              <tfoot className="sticky bottom-0 z-20 font-mono text-xs font-bold text-[var(--text-primary)]">
                <tr className="bg-[var(--surface-subtle)] shadow-xs">
                  <td className="sticky bottom-0 z-20 py-4 px-3.5 bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs font-sans">
                    <span className="font-extrabold uppercase tracking-wide text-xs text-[var(--text-primary)] font-mono">
                      Total ({Number(courierTotals.count || 0)} Couriers)
                    </span>
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-primary)] font-extrabold shadow-xs">
                    {Number(courierTotals.shipments || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-emerald-600 dark:text-emerald-400 font-extrabold shadow-xs">
                    {Number(courierTotals.delivered || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-rose-600 dark:text-rose-400 font-extrabold shadow-xs">
                    {Number(courierTotals.finalRto || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-amber-600 dark:text-amber-400 shadow-xs">
                    {Number(courierTotals.activeNdr || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                    <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                      courierTotals.deliveryRate !== null && courierTotals.deliveryRate >= 70
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]'
                    }`}>
                      {courierTotals.deliveryRate !== null ? `${courierTotals.deliveryRate}%` : '—'}
                    </span>
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right text-[var(--text-secondary)] bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                    {courierTotals.rtoRate !== null ? `${courierTotals.rtoRate}%` : '—'}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right font-bold text-[var(--text-primary)] tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                    {hasCompleteFreight ? money(courierTotals.avgFreight) : '—'}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right text-[var(--text-muted)] bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                    —
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3 text-right text-[10px] font-sans bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                    <span className="text-amber-600 dark:text-amber-400 font-bold">{Number(courierTotals.codShare || 0)}% COD</span>
                    <span className="text-[var(--text-muted)]"> / </span>
                    <span className="text-blue-600 dark:text-blue-400 font-bold">{Number(courierTotals.prepaidShare || 0)}% Pre</span>
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-3.5 text-center bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs text-[10px] text-[var(--text-muted)] font-mono">
                    Portfolio Sum
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          )}

          {/* VIEW 2: BAR CHART VIEW */}
          {normalized.courierScorecard.length > 0 && scorecardViewMode === 'bar' && (
            <div className="space-y-4">
              {/* Sub-metric selector */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 p-1 bg-[var(--surface-subtle)] rounded-xl border border-[var(--border)]">
                  <button
                    type="button"
                    onClick={() => setBarChartMetric('avgFreightPerDelivered')}
                    disabled={!hasCompleteFreight}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
                      barChartMetric === 'avgFreightPerDelivered'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Avg Freight / Deliv (₹)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarChartMetric('deliveryRate')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
                      barChartMetric === 'deliveryRate'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Delivery Rate (%)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarChartMetric('shipments')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
                      barChartMetric === 'shipments'
                        ? 'bg-purple-600 text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Shipment Volume
                  </button>
                </div>

                <span className="text-xs font-mono text-[var(--text-muted)]">
                  Comparing {courierBarData.length} couriers
                </span>
              </div>

              {/* Responsive Bar Chart */}
              <div className="h-[380px] w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={courierBarData}
                    margin={{ top: 10, right: 20, left: 10, bottom: 65 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.6} vertical={false} />
                    <XAxis
                      dataKey="courier"
                      interval={0}
                      angle={-30}
                      textAnchor="end"
                      height={65}
                      tick={{ fontSize: 11, fill: 'var(--text-secondary)', fontFamily: 'sans-serif' }}
                    />
                    <YAxis
                      domain={barChartMetric === 'deliveryRate' ? [0, 100] : ['auto', 'auto']}
                      tickFormatter={(val) => {
                        if (barChartMetric === 'avgFreightPerDelivered') return `₹${val}`;
                        if (barChartMetric === 'deliveryRate') return `${val}%`;
                        return val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val;
                      }}
                      tick={{ fontSize: 11, fill: 'var(--text-secondary)', fontFamily: 'monospace' }}
                    />
                    <Tooltip content={<CourierBarTooltip metric={barChartMetric} />} />
                    <Bar
                      dataKey={
                        barChartMetric === 'avgFreightPerDelivered'
                          ? 'avgFreightPerDelivered'
                          : barChartMetric === 'deliveryRate'
                          ? 'deliveryRate'
                          : 'shipments'
                      }
                      radius={[6, 6, 0, 0]}
                      maxBarSize={48}
                    >
                      {courierBarData.map((entry, index) => (
                        <Cell
                          key={`bar-cell-${index}`}
                          fill={
                            barChartMetric === 'avgFreightPerDelivered'
                              ? '#3B82F6'
                              : barChartMetric === 'deliveryRate'
                              ? '#10B981'
                              : '#8B5CF6'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* VIEW 3: PIE / DONUT CHART VIEW */}
          {normalized.courierScorecard.length > 0 && scorecardViewMode === 'pie' && (
            <div className="space-y-4">
              {/* Sub-metric selector */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 p-1 bg-[var(--surface-subtle)] rounded-xl border border-[var(--border)]">
                  <button
                    type="button"
                    onClick={() => setPieChartMetric('shipments')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
                      pieChartMetric === 'shipments'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Shipment Volume Share
                  </button>
                  <button
                    type="button"
                    onClick={() => setPieChartMetric('delivered')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
                      pieChartMetric === 'delivered'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Delivered Volume Share
                  </button>
                  <button
                    type="button"
                    onClick={() => setPieChartMetric('totalFreight')}
                    disabled={!hasCompleteFreight}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
                      pieChartMetric === 'totalFreight'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Logistics Spend Share (₹)
                  </button>
                </div>

                <span className="text-xs font-mono font-bold text-[var(--text-primary)]">
                  {pieChartMetric === 'totalFreight'
                    ? `Total Spend: ₹${courierPieData.reduce((s, i) => s + i.value, 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
                    : `Total: ${courierPieData.reduce((s, i) => s + i.value, 0).toLocaleString('en-IN')} units`}
                </span>
              </div>

              {/* Donut Chart & Rich Interactive Legend */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center pt-2">
                <div className="lg:col-span-6 h-[340px] w-full flex items-center justify-center relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={courierPieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={75}
                        outerRadius={115}
                        paddingAngle={2}
                        dataKey="value"
                      >
                        {courierPieData.map((entry, index) => (
                          <Cell key={`pie-cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<CourierPieTooltip metric={pieChartMetric} total={courierPieData.reduce((s, i) => s + i.value, 0)} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  {/* Center label inside Donut */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider font-sans">
                      {pieChartMetric === 'totalFreight' ? 'Total Spend' : 'Total Volume'}
                    </span>
                    <span className="text-base sm:text-lg font-black text-[var(--text-primary)] font-mono mt-0.5">
                      {pieChartMetric === 'totalFreight'
                        ? `₹${Math.round(courierPieData.reduce((s, i) => s + i.value, 0) / 1000)}k`
                        : courierPieData.reduce((s, i) => s + i.value, 0).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                {/* Structured Legend Grid */}
                <div className="lg:col-span-6 max-h-[340px] overflow-y-auto pr-2 space-y-2 font-mono text-xs">
                  {courierPieData.map((item, idx) => {
                    const total = courierPieData.reduce((s, i) => s + i.value, 0);
                    const share = total > 0 ? ((item.value / total) * 100).toFixed(1) : 0;
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] hover:border-[var(--text-muted)] transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 pr-2">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="font-sans font-bold text-[var(--text-primary)] text-xs truncate">
                            {item.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 tabular-nums">
                          <span className="text-[var(--text-secondary)] font-medium">
                            {pieChartMetric === 'totalFreight'
                              ? `₹${Number(item.value).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
                              : Number(item.value).toLocaleString('en-IN')}
                          </span>
                          <span className="font-bold text-[var(--text-primary)] w-12 text-right">
                            {share}%
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold w-16 text-center">
                            {item.raw.avgFreightPerDelivered != null ? `₹${Number(item.raw.avgFreightPerDelivered).toFixed(0)}/pkg` : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      {/* 7. Geographic Delivery Heatmap & Cohort Table */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[var(--text-primary)] tracking-tight">
              Geographic & Cohort Delivery Intelligence
            </h3>
            <p className="text-xs text-[var(--text-secondary)] font-medium">
              Destination state distribution and temporal delivery maturity cohorts
            </p>
          </div>

          <div className="flex items-center gap-1.5 bg-[var(--surface-subtle)] p-1 rounded-xl border border-[var(--border)]">
            <button
              onClick={() => setActiveGeoTab('states')}
              className={`btn-tactile px-3 py-1 text-xs font-bold rounded-lg transition active:scale-[0.98] ${
                activeGeoTab === 'states'
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              State Heatmap ({states.length})
            </button>
            <button
              onClick={() => setActiveGeoTab('cohorts')}
              className={`btn-tactile px-3 py-1 text-xs font-bold rounded-lg transition active:scale-[0.98] ${
                activeGeoTab === 'cohorts'
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Delivery Cohorts ({cohorts.length})
            </button>
          </div>
        </div>

        <div>
          {activeGeoTab === 'states' && (
            <StateGeographicTable states={states} totalOrders={normalized.geographyScopedOrders ?? normalized.scopedOrders} />
          )}
          {activeGeoTab === 'cohorts' && (
            <DeliveryCohortTable cohorts={cohorts} />
          )}
        </div>
      </div>

      {/* 8. Product Logistics & NDR Performance Matrix */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[var(--text-primary)] tracking-tight">
              Product Logistics & NDR Performance
            </h3>
            <p className="text-xs text-[var(--text-secondary)] font-medium">SKU-level delivery rates, transit progress, and unit logistics costs</p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="text"
                placeholder="Search SKU or name..."
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-[var(--surface-subtle)] border border-[var(--border)] rounded-xl text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] focus:bg-[var(--surface)] transition min-w-[220px]"
              />
            </div>
            <span className="text-xs font-mono font-bold text-[var(--text-muted)] shrink-0">
              {sortedProductDelivery.length} Products
            </span>
          </div>
        </div>

        <div className="overflow-x-auto overflow-y-auto max-h-[560px] relative">
          <table className="w-full text-left border-separate border-spacing-0">
            <thead className="sticky top-0 z-20 bg-[var(--surface-subtle)] shadow-xs">
              <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
                <th className="py-3.5 px-4 font-sans bg-[var(--surface-subtle)] whitespace-nowrap">Product Name / SKU</th>
                <th className="py-3.5 px-4 cursor-pointer hover:text-[var(--text-primary)] text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none group" onClick={() => handleSort('shipments')}>
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'shipments' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>Shipments</span>
                    {sortField === 'shipments' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>
                <th className="py-3.5 px-4 cursor-pointer hover:text-[var(--text-primary)] text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none group" onClick={() => handleSort('delivered')}>
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'delivered' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>Delivered</span>
                    {sortField === 'delivered' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>
                <th className="py-3.5 px-4 cursor-pointer hover:text-[var(--text-primary)] text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none group" onClick={() => handleSort('inTransit')}>
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'inTransit' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>In Transit</span>
                    {sortField === 'inTransit' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>
                <th className="py-3.5 px-4 cursor-pointer hover:text-[var(--text-primary)] text-center bg-[var(--surface-subtle)] whitespace-nowrap select-none group" onClick={() => handleSort('deliveryRate')}>
                  <div className="flex items-center justify-center gap-1.5">
                    <span className={sortField === 'deliveryRate' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>Delivery %</span>
                    {sortField === 'deliveryRate' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>
                <th className="py-3.5 px-4 cursor-pointer hover:text-[var(--text-primary)] text-right bg-[var(--surface-subtle)] whitespace-nowrap select-none group" onClick={() => handleSort('avgFreight')}>
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === 'avgFreight' ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : ''}>Avg Freight</span>
                    {sortField === 'avgFreight' ? (
                      sortDirection === 'desc' ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )
                    ) : (
                      <ChevronsUpDown className="w-3 h-3 text-[var(--text-muted)] opacity-30 group-hover:opacity-80 transition shrink-0" />
                    )}
                  </div>
                </th>
                <th className="py-3.5 px-4 text-right font-sans bg-[var(--surface-subtle)] whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] font-mono text-[11px]">
              {paginatedProductDelivery.map((p) => (
                <tr key={p.sku} className="hover:bg-[var(--hover)] transition-colors group">
                  <td className="py-3 px-4 font-sans border-b border-[var(--border)]">
                    <div className="font-bold text-[var(--text-primary)] group-hover:text-blue-500 transition-colors">
                      {p.productName || p.sku}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] font-mono">{p.sku}</div>
                  </td>
                  <td className="py-3 px-4 font-bold text-[var(--text-primary)] text-right border-b border-[var(--border)] tabular-nums">
                    {(p.shipments || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-emerald-600 dark:text-emerald-400 font-bold text-right border-b border-[var(--border)] tabular-nums">
                    {(p.delivered || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-blue-600 dark:text-blue-400 text-right border-b border-[var(--border)] tabular-nums">
                    {(p.inTransit || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-center border-b border-[var(--border)]">
                    <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                      p.deliveryRate !== null && p.deliveryRate !== undefined && p.deliveryRate >= 70 
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20' 
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                    }`}>
                      {p.deliveryRate !== null && p.deliveryRate !== undefined ? `${p.deliveryRate}%` : 'In Progress'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-[var(--text-secondary)] text-right border-b border-[var(--border)] tabular-nums">
                    {hasCompleteFreight ? money(p.avgFreight ?? (p.shipments > 0 ? Math.round(p.freight / p.shipments) : 0), 0) : '—'}
                  </td>
                  <td className="py-3 px-4 text-right font-sans border-b border-[var(--border)]">
                    <button
                      onClick={() => navigateToProduct360(p.sku)}
                      className="btn-tactile px-2.5 py-1 bg-[var(--surface-subtle)] hover:bg-[var(--brand-primary)] hover:text-white rounded-lg text-[10px] font-bold text-[var(--text-primary)] border border-[var(--border)] transition-all inline-flex items-center gap-1 cursor-pointer active:scale-[0.98]"
                    >
                      <span>360°</span>
                      <ArrowRight className="h-2.5 w-2.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {paginatedProductDelivery.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-xs text-[var(--text-muted)] font-sans border-b border-[var(--border)]">
                    {reportUnavailable ? 'Not Available' : 'No product logistics records match active search query'}
                  </td>
                </tr>
              )}
            </tbody>
            {/* Frozen Sticky Footer with Grand Totals */}
            {sortedProductDelivery.length > 0 && (
              <tfoot className="sticky bottom-0 z-20 font-mono text-xs font-bold text-[var(--text-primary)]">
                <tr className="bg-[var(--surface-subtle)] shadow-xs">
                  <td className="sticky bottom-0 z-20 py-4 px-4 bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs font-sans">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold uppercase tracking-wide text-xs text-[var(--text-primary)] font-mono">
                        Total ({Number(productDeliveryTotals.count || 0)} Products)
                      </span>
                    </div>
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-primary)] font-extrabold shadow-xs">
                    {Number(productDeliveryTotals.shipments || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-emerald-600 dark:text-emerald-400 font-extrabold shadow-xs">
                    {Number(productDeliveryTotals.delivered || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-blue-600 dark:text-blue-400 font-bold shadow-xs">
                    {Number(productDeliveryTotals.inTransit || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-4 text-center bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] shadow-xs">
                    <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                      productDeliveryTotals.deliveryRate !== null && productDeliveryTotals.deliveryRate >= 70
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]'
                    }`}>
                      {productDeliveryTotals.deliveryRate !== null ? `${productDeliveryTotals.deliveryRate}%` : '—'}
                    </span>
                  </td>
                  <td className="sticky bottom-0 z-20 py-4 px-4 text-right tabular-nums bg-[var(--surface-subtle)] border-t-2 border-[var(--border)] text-[var(--text-secondary)] font-bold shadow-xs">
                    {hasCompleteFreight ? money(productDeliveryTotals.avgFreight, 0) : '—'}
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
        {sortedProductDelivery.length > 0 && (
          <div className="p-4 border-t border-[var(--border)] bg-[var(--surface-subtle)]/40 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3 text-[var(--text-muted)] font-mono flex-wrap">
              <span>
                Showing {sortedProductDelivery.length === 0 ? 0 : (deliveryPageSize === 'all' ? 1 : (deliveryCurrentPage - 1) * deliveryPageSize + 1)} to {deliveryPageSize === 'all' ? sortedProductDelivery.length : Math.min(deliveryCurrentPage * deliveryPageSize, sortedProductDelivery.length)} of {sortedProductDelivery.length} Products
              </span>
              <div className="flex items-center gap-1 ml-1 sm:ml-3">
                <span className="text-[11px] text-[var(--text-secondary)] font-sans">Per page:</span>
                {[10, 15, 25, 50, 'all'].map((size) => (
                  <button
                    key={size}
                    onClick={() => setDeliveryPageSize(size)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold transition-all cursor-pointer active:scale-[0.98] ${
                      deliveryPageSize === size
                        ? 'bg-[var(--brand-primary)] text-white shadow-2xs'
                        : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border)]'
                    }`}
                  >
                    {size === 'all' ? 'All' : size}
                  </button>
                ))}
              </div>
            </div>

            {totalDeliveryPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setDeliveryCurrentPage(p => Math.max(p - 1, 1))}
                  disabled={deliveryCurrentPage === 1}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] disabled:opacity-40 disabled:pointer-events-none transition font-medium cursor-pointer active:scale-[0.98]"
                >
                  Previous
                </button>

                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(totalDeliveryPages, 5) }).map((_, i) => {
                    let pageNum;
                    if (totalDeliveryPages <= 5) {
                      pageNum = i + 1;
                    } else if (deliveryCurrentPage <= 3) {
                      pageNum = i + 1;
                    } else if (deliveryCurrentPage >= totalDeliveryPages - 2) {
                      pageNum = totalDeliveryPages - 4 + i;
                    } else {
                      pageNum = deliveryCurrentPage - 2 + i;
                    }

                    const isActive = deliveryCurrentPage === pageNum;
                    return (
                      <button
                        key={pageNum}
                        onClick={() => setDeliveryCurrentPage(pageNum)}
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
                  onClick={() => setDeliveryCurrentPage(p => Math.min(p + 1, totalDeliveryPages))}
                  disabled={deliveryCurrentPage === totalDeliveryPages}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] disabled:opacity-40 disabled:pointer-events-none transition font-medium cursor-pointer active:scale-[0.98]"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {scopeModal}

    </div>
  );
}

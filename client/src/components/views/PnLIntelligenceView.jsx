import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  TrendingUp, 
  Activity, 
  RotateCw, 
  Download, 
  AlertCircle,
  HelpCircle,
  Building2
} from 'lucide-react';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import { api } from '../../utils/api';
import { exportToExcel } from '../../utils/exportUtils';
import { formatIndianCurrency } from '../ui/FinancialValue';

// Simple, Intuitive, Apple-Grade P&L Components
import SimpleHeroCards from '../pnl/SimpleHeroCards';
import DailyProfitChart from '../pnl/DailyProfitChart';
import { useLorrigoFreightEvidence } from '../common/LorrigoRateEstimate';
import SimpleProfitBar from '../pnl/SimpleProfitBar';
import SimpleProfitSteps from '../pnl/SimpleProfitSteps';
import SimpleProductScoreboard from '../pnl/SimpleProductScoreboard';
import DecoupledGstSection from '../pnl/DecoupledGstSection';
import { buildPnlCalculations } from '../pnl/pnlCalculations';

const lorrigoInvoiceCategories = [
  ['forwardFreight', 'forward shipping'],
  ['returnFreight', 'return shipping'],
  ['codFees', 'cash on delivery fees'],
  ['excessWeight', 'extra weight charges'],
  ['zoneChanges', 'zone adjustments'],
  ['qualityChecks', 'quality check charges']
];

/**
 * PnLIntelligenceView - Crystal-Clear P&L Command Center
 * 
 * Simple enough for a 15-year-old to understand in 5 seconds,
 * while powered by CFO-grade dual-ledger financial truth under the hood.
 */
export default function PnLIntelligenceView({ onOpenSettingsModal }) {
  const { filterParams: globalFilters, activeSection, setActiveSection, setSelectedSku } = useGlobalFilters();
  const { preset, startDate, endDate, includeToday, productId, channel } = globalFilters;
  const filterParams = useMemo(() => ({ preset, startDate, endDate, includeToday, productId, channel }),
    [preset, startDate, endDate, includeToday, productId, channel]);
  const { refreshCounter, isDataRefreshing, startRefreshing, stopRefreshing } = useSyncContext();
  const [financialView, setFinancialViewState] = useState(() => {
    if (activeSection === 'settled-projected') return 'LIVE_ACTUALS';
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const v = params.get('view') || params.get('ledger');
      if (v === 'actuals' || v === 'settled' || v === 'LIVE_ACTUALS') return 'LIVE_ACTUALS';
      try {
        const saved = localStorage.getItem('looma_pnl_view');
        if (saved === 'LIVE_ACTUALS') return 'LIVE_ACTUALS';
      } catch (e) {}
    }
    return 'PROJECTED';
  });

  const setFinancialView = (view) => {
    setFinancialViewState(view);
    try {
      localStorage.setItem('looma_pnl_view', view);
    } catch (e) {}
    if (view === 'LIVE_ACTUALS') {
      if (setActiveSection) setActiveSection('settled-projected');
    } else {
      if (setActiveSection) setActiveSection('pnl');
    }
  };

  useEffect(() => {
    if (activeSection === 'settled-projected' && financialView !== 'LIVE_ACTUALS') {
      setFinancialViewState('LIVE_ACTUALS');
    } else if (activeSection === 'pnl' && financialView !== 'PROJECTED') {
      setFinancialViewState('PROJECTED');
    }
  }, [activeSection]);

  const [pnlData, setPnlData] = useState(null);
  const [reconData, setReconData] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [courierRefreshCounter, setCourierRefreshCounter] = useState(0);
  const [fetchError, setFetchError] = useState(null);
  const requestSequence = useRef(0);

  // Toggle for fixed expenses calculation (Operating Overheads: rent, salaries, software)
  const [includeFixedExpenses, setIncludeFixedExpenses] = useState(() => {
    try {
      const saved = localStorage.getItem('looma_include_fixed_expenses');
      return saved !== null ? saved !== 'false' : true;
    } catch {
      return true;
    }
  });

  const handleToggleFixedExpenses = (enabled) => {
    setIncludeFixedExpenses(enabled);
    try {
      localStorage.setItem('looma_include_fixed_expenses', String(enabled));
    } catch {
      // ignore storage errors
    }
  };

  const fetchDashboardData = async (isManual = false) => {
    const sequence = ++requestSequence.current;
    if (isManual) {
      setIsRefreshing(true);
      setCourierRefreshCounter(count => count + 1);
      if (startRefreshing) startRefreshing(0);
    } else {
      if (!pnlData) setIsLoading(true);
      else if (startRefreshing) startRefreshing(650);
    }
    setFetchError(null);
    setReconData(null);

    api.getDataHealth(filterParams).then(data => {
      if (sequence === requestSequence.current && data) setReconData(data);
    }).catch(() => {});

    try {
      const overview = await api.getIntelligenceOverview(filterParams);
      if (sequence === requestSequence.current) setPnlData(overview);
    } catch (err) {
      if (sequence === requestSequence.current) setFetchError(err.message || 'Failed to load financial data');
    } finally {
      if (sequence === requestSequence.current) {
        setIsLoading(false);
        setIsRefreshing(false);
        if (stopRefreshing) stopRefreshing();
      }
    }
  };

  useEffect(() => {
    fetchDashboardData(false);
    return () => { requestSequence.current++; };
  }, [filterParams, refreshCounter]);

  // Dual-ledger calculations
  const isProjected = financialView === 'PROJECTED';
  const availability = pnlData?.dataAvailability;
  const salesUnavailable = !pnlData || availability?.commerce === false;
  const productAdsUnmatched = Boolean(productId && pnlData?.productAdvertisingIncomplete);
  const adsUnavailable = !pnlData || availability?.advertising === false || productAdsUnmatched;
  const fulfillmentCostsPending = pnlData?.fulfillment?.hasUnverifiedCosts === true;
  const actualFreightPending = availability?.actualFreight === false;
  const projectionAvailability = isProjected ? pnlData?.projected?.availability : null;
  const costAvailability = isProjected ? projectionAvailability : pnlData?.liveActuals?.availability;
  const deliveredRevenueUnavailable = salesUnavailable || projectionAvailability?.revenue === false;
  const cogsUnavailable = salesUnavailable || projectionAvailability?.cogs === false;
  const packagingUnavailable = salesUnavailable || costAvailability?.packaging === false;
  const goodsCostUnavailable = cogsUnavailable || packagingUnavailable;
  const feesUnavailable = salesUnavailable || costAvailability?.fees === false;
  const modeFreightUnavailable = projectionAvailability?.freight == null
    ? (isProjected ? fulfillmentCostsPending : actualFreightPending || fulfillmentCostsPending)
    : projectionAvailability.freight === false;
  const shippingUnavailable = !pnlData || availability?.logistics === false || modeFreightUnavailable;
  const fulfillment = pnlData?.fulfillment;
  const hasLorrigo = fulfillment?.sources?.some(source => source.provider === 'lorrigo' && source.available) === true;
  const observedFulfillment = fulfillment?.sources?.some(source => source.available) ? fulfillment.sourcePopulation : null;
  const { wallet, shippingCharges, invoiceCharges } = useLorrigoFreightEvidence({
    filters: { ...filterParams, includeInvoices: !isProjected },
    revision: `${refreshCounter}:${courierRefreshCounter}`,
    enabled: hasLorrigo
  });
  const verifiedCourierCharges = !isProjected && invoiceCharges?.matched > 0 && Number.isFinite(invoiceCharges.amount)
    ? invoiceCharges.amount : null;
  const invoiceBreakdown = !isProjected ? invoiceCharges?.breakdown : null;
  const invoiceScope = invoiceBreakdown && invoiceBreakdown.lines < invoiceBreakdown.invoicedLines
    ? ` (${invoiceBreakdown.lines} of ${invoiceBreakdown.invoicedLines} billed lines)` : '';
  const recordedShipping = [
    (observedFulfillment?.totalFreight ?? observedFulfillment?.forwardFreight) != null && {
      label: observedFulfillment.totalFreight != null ? 'Shiprocket recorded freight' : 'Shiprocket forward freight',
      amount: observedFulfillment.totalFreight ?? observedFulfillment.forwardFreight
    },
    !isProjected && shippingCharges?.matched > 0 && shippingCharges.freight != null && {
      label: `Lorrigo reported charges (${shippingCharges.matched} of ${shippingCharges.parcels} parcels)`,
      amount: shippingCharges.freight
    },
    verifiedCourierCharges != null && {
      label: `Lorrigo invoiced charges (${invoiceCharges.matched} of ${invoiceCharges.parcels} Shopify-linked parcels)`,
      amount: verifiedCourierCharges
    },
    ...lorrigoInvoiceCategories.flatMap(([category, label]) => {
      const amount = invoiceBreakdown?.amounts?.[category];
      return Number.isFinite(amount) ? [{ label: `Lorrigo billed ${label}${invoiceScope}`, amount }] : [];
    }),
    wallet?.movements > 0 && wallet.netDeducted != null && {
      label: wallet.netDeducted < 0 ? 'Lorrigo net wallet credit' : 'Lorrigo net wallet deduction',
      amount: Math.abs(wallet.netDeducted), debit: wallet.debit, credit: wallet.credit
    }
  ].filter(Boolean);
  const unverifiedOutcomeLines = isProjected ? 0 : pnlData?.fulfillment?.unverifiedCommerceOutcomes?.lines ?? 0;
  const totalsUnavailable = deliveredRevenueUnavailable || goodsCostUnavailable || adsUnavailable || shippingUnavailable || feesUnavailable || unverifiedOutcomeLines > 0;
  const activePortfolio = isProjected 
    ? (pnlData?.projectedPortfolio || pnlData?.projected?.portfolio || {}) 
    : (pnlData?.actualPortfolio || pnlData?.liveActuals?.portfolio || {});
  const activeProducts = isProjected 
    ? (pnlData?.projectedLeaderboard || pnlData?.projected?.products || pnlData?.projected?.leaderboard || [])
    : (pnlData?.actualLeaderboard || pnlData?.liveActuals?.products || pnlData?.liveActuals?.leaderboard || []);

  const assumptions = pnlData?.projected?.assumptions || {};
  const rawOverheads = activePortfolio.operatingOverheads 
    ?? pnlData?.kpiStrip?.[isProjected ? 'projected' : 'actual']?.operatingOverheads 
    ?? reconData?.data?.overheads?.totalProratedBaseOverhead 
    ?? reconData?.overheads?.totalProratedBaseOverhead 
    ?? 0;

  // Evaluated overheads based on toggle state
  const overheads = includeFixedExpenses ? rawOverheads : 0;

  // Categorized overheads breakdown
  const overheadsByCategory = activePortfolio.overheadsByCategory 
    ?? pnlData?.kpiStrip?.[isProjected ? 'projected' : 'actual']?.overheadsByCategory 
    ?? reconData?.data?.overheads?.byCategory 
    ?? reconData?.overheads?.byCategory 
    ?? {};

  const overheadsBreakdown = activePortfolio.overheadsBreakdown 
    ?? pnlData?.kpiStrip?.[isProjected ? 'projected' : 'actual']?.overheadsBreakdown 
    ?? [];

  // Key figures
  const placedGmv = isProjected 
    ? (activePortfolio.grossPlacedGmv || activePortfolio.placedGmv || pnlData?.kpiStrip?.placedGmv?.value || 0) 
    : (activePortfolio.grossSalesActivity || activePortfolio.grossSales || pnlData?.kpiStrip?.actual?.grossSalesActivity || 0);

  const deliveredRevenue = isProjected 
    ? (activePortfolio.projectedDeliveredRevenue ?? pnlData?.kpiStrip?.projected?.projectedDeliveredRevenue ?? 0) 
    : (activePortfolio.deliveredRevenue ?? activePortfolio.actualNetRevenue ?? activePortfolio.netSalesActivity ?? pnlData?.kpiStrip?.actual?.deliveredRevenue ?? 0);

  const inTransitGmv = isProjected
    ? 0
    : (activePortfolio.inTransitGmv ?? activePortfolio.pipelineGmv ?? activePortfolio.orderEventCounts?.unresolvedGmv ?? 0);

  const inTransitOrders = isProjected
    ? 0
    : (activePortfolio.orderEventCounts?.inTransitOrders ?? 0);

  // Ex-GST revenue: output GST collected from customers is remitted, not earned
  const netBaseRevenue = isProjected
    ? (activePortfolio.projectedBaseNetRevenue ?? null)
    : (activePortfolio.netSalesExGst ?? null);
  const salesGst = isProjected
    ? (activePortfolio.projectedOutputGst ?? null)
    : (activePortfolio.outputGstActivity ?? null);
  // Marketing rules on delivered value; an older API without the field means no such rules
  const marketingCosts = activePortfolio.marketingCosts === undefined ? 0 : activePortfolio.marketingCosts;
  const marketingBreakdown = activePortfolio.marketingCostsBreakdown ?? [];
  const profitTotalsUnavailable = totalsUnavailable || salesGst == null || marketingCosts == null;

  const cogs = isProjected 
    ? (activePortfolio.projectedCogs ?? pnlData?.kpiStrip?.projected?.projectedCogs ?? 0) 
    : (activePortfolio.netCogsActivity ?? activePortfolio.actualCogs ?? pnlData?.kpiStrip?.actual?.netCogsActivity ?? 0);

  const packaging = isProjected 
    ? (activePortfolio.portfolioProjectedPackaging ?? activePortfolio.projectedPackagingCost ?? activePortfolio.projectedPackaging ?? 0) 
    : (activePortfolio.grossPackagingActivity ?? activePortfolio.packagingCost ?? 0);

  // Courier GST with a verified split is claimable input credit, so profit uses the ex-GST courier cost
  const shipping = isProjected 
    ? (activePortfolio.projectedShippingNetOfGst ?? activePortfolio.projectedShippingFreight ?? pnlData?.kpiStrip?.projected?.projectedShippingFreight ?? 0) 
    : (activePortfolio.actualLogisticsNetOfGst ?? activePortfolio.actualLogistics ?? activePortfolio.shipping ?? pnlData?.kpiStrip?.actual?.actualLogistics ?? 0);

  const fees = isProjected 
    ? ((activePortfolio.projectedPgFees || 0) + (activePortfolio.projectedCheckoutFees || 0)) 
    : ((activePortfolio.actualPgFees || 0) + (activePortfolio.actualCheckoutFees || 0));

  const adSpend = isProjected 
    ? (activePortfolio.metaSpend ?? activePortfolio.totalSpendWithGst ?? pnlData?.kpiStrip?.projected?.projectedMetaSpend ?? pnlData?.kpiStrip?.metaSpend?.totalSpend ?? (pnlData?.kpiStrip?.metaSpend?.baseSpend ? Number((pnlData.kpiStrip.metaSpend.baseSpend * 1.18).toFixed(2)) : 0)) 
    : (activePortfolio.actualMetaSpend ?? activePortfolio.metaSpend ?? activePortfolio.totalSpendWithGst ?? pnlData?.kpiStrip?.actual?.actualMetaSpend ?? pnlData?.kpiStrip?.metaSpend?.totalSpend ?? 0);

  const totalCosts = cogs + packaging + shipping + fees + adSpend + (marketingCosts ?? 0) + (salesGst ?? 0) + overheads;

  // Profit comes from the server only; a missing figure stays unavailable instead of being rebuilt from partial costs
  const netProfit = isProjected 
    ? (includeFixedExpenses
        ? (activePortfolio.projectedEbitda ?? pnlData?.kpiStrip?.projected?.projectedEbitda ?? null) 
        : (activePortfolio.projectedCm3 ?? null))
    : (includeFixedExpenses
        ? (activePortfolio.liveOperatingEbitda ?? activePortfolio.ebitda ?? null)
        : (activePortfolio.cm3Activity ?? activePortfolio.cm3 ?? null));

  // One basis for every percentage on this page: sales after returns and refunds, including GST
  const netSales = isProjected ? deliveredRevenue : activePortfolio.netSalesActivity ?? null;
  const margin = netProfit != null && netSales > 0 ? Number(((netProfit / netSales) * 100).toFixed(1)) : null;

  const gstCourierCredit = shippingUnavailable || (!isProjected && pnlData?.liveActuals?.freightMetadata?.taxEvidenceIncomplete)
    ? null : hasLorrigo && isProjected ? activePortfolio.expectedFreightMetadata?.courierGst ?? null
    : activePortfolio.courierGst ?? activePortfolio.expectedFreightMetadata?.courierGst ?? 0;
  const calculations = buildPnlCalculations({
    portfolio: activePortfolio,
    assumptions,
    isProjected,
    includeFixedExpenses,
    totalCosts: profitTotalsUnavailable ? null : totalCosts,
    courierGst: gstCourierCredit
  });

  const deliveryRate = isProjected 
    ? (assumptions.blendedDeliveryRate ?? activePortfolio.portfolioProjectedDeliveryRate ?? activePortfolio.blendedDeliveryRate ?? pnlData?.kpiStrip?.deliveryRate?.value ?? null)
    : (activePortfolio.actualClosedDeliveryRate ?? pnlData?.kpiStrip?.deliveryRate?.value ?? null);

  const ordersCount = isProjected
    ? (activePortfolio.placedOrders ?? activePortfolio.projectedOrders ?? pnlData?.kpiStrip?.placedOrders?.value ?? 0)
    : (activePortfolio.orderEventCounts?.placedOrders ?? activePortfolio.orders ?? pnlData?.kpiStrip?.orders?.value ?? 0);

  // Global Excel Export
  const handleExportExcel = () => {
    const data = activeProducts.map(p => {
      const productCogs = isProjected ? p.projectedCogs : p.actualCogs;
      const productPackaging = isProjected ? p.projectedPackagingCost : p.grossPackagingActivity;
      const costsMissing = p.isConfigurationRequired || p.hasMissingCogs || p.hasMissingPackaging;
      const productCost = !salesUnavailable && !costsMissing && productCogs != null && productPackaging != null
        ? productCogs + productPackaging
        : null;
      const productProfit = totalsUnavailable || costsMissing ? null : (includeFixedExpenses ? p.ebitda : p.cm3);
      return {
        'SKU': p.sku || 'UNKNOWN',
        'Product Name': p.productName || p.name || 'Product',
        'Orders': salesUnavailable ? 'Not Available' : p.orders ?? 'Not Available',
        'Delivered Sales (₹)': salesUnavailable ? 'Not Available' : (isProjected ? p.projectedDeliveredRevenue : p.actualNetRevenue) ?? 'Not Available',
        'Product Cost (₹)': productCost ?? 'Not Available',
        'Shipping Freight (₹)': shippingUnavailable ? 'Not Available' : (isProjected ? p.projectedShippingFreight : p.actualLogistics) ?? 'Not Available',
        'Marketing Spend (₹)': adsUnavailable ? 'Not Available' : p.adSpend ?? p.metaSpend ?? 'Not Available',
        ...(pnlData?.productAdvertisingIncomplete ? { 'Matched Ads Before GST (₹)': p.verifiedAdvertisingBase ?? 'Not Available' } : {}),
        'Net Profit (₹)': productProfit ?? 'Not Available',
        'Margin (%)': productProfit != null && p.margin != null ? `${p.margin}%` : 'Not Available',
        'Delivery Rate (%)': p.deliveryRate != null ? `${p.deliveryRate}%` : 'Not Available',
        'Fixed Overheads Mode': includeFixedExpenses ? 'Included in Net Profit' : 'Excluded from Net Profit',
        'Health': costsMissing ? 'Needs Cost Setup' : productProfit == null ? 'Not Available' : p.status
      };
    });

    if (!data.length) {
      data.push({
        'SKU': 'TOTAL',
        'Product Name': 'Portfolio',
        'Orders': salesUnavailable ? 'Not Available' : ordersCount,
        'Delivered Sales (₹)': deliveredRevenueUnavailable ? 'Not Available' : deliveredRevenue,
        'Product Cost (₹)': goodsCostUnavailable ? 'Not Available' : cogs + packaging,
        'Shipping Freight (₹)': shippingUnavailable ? 'Not Available' : shipping,
        'Marketing Spend (₹)': adsUnavailable ? 'Not Available' : adSpend,
        'Net Profit (₹)': profitTotalsUnavailable || netProfit == null ? 'Not Available' : netProfit,
        'Margin (%)': profitTotalsUnavailable || margin == null ? 'Not Available' : `${margin}%`,
        'Delivery Rate (%)': deliveryRate == null ? 'Not Available' : `${deliveryRate}%`,
        'Fixed Overheads Mode': includeFixedExpenses ? 'Included in Net Profit' : 'Excluded from Net Profit',
        'Health': profitTotalsUnavailable || netProfit == null ? 'Not Available' : netProfit > 0 ? 'Profitable' : netProfit < 0 ? 'Losing Money' : 'Break Even'
      });
    }

    exportToExcel(data, `LOOMA_Profit_Loss_${isProjected ? 'Projected' : 'LiveActuals'}_${includeFixedExpenses ? 'WithFixed' : 'ExclFixed'}_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  return (
    <div 
      className={`p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto space-y-7 sm:space-y-8 pb-12 ${isRefreshing || isDataRefreshing ? 'is-refreshing-data' : ''}`}
      data-refreshing={(isRefreshing || isDataRefreshing) ? 'true' : 'false'}
    >
      {/* 1. Clean, Minimal, Executive Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 px-4 sm:px-5 py-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
        <div className="flex items-center gap-2.5 shrink-0">
          <h1 className="text-base sm:text-lg font-display font-extrabold text-[var(--text-primary)] tracking-tight whitespace-nowrap">
            Profit & Loss
          </h1>
          <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            Live
          </span>
        </div>

        {/* Action Bar: View Switcher, Fixed Expenses Toggle, Refresh & Export */}
        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          {/* Segmented Switch */}
          <div className="p-0.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] flex items-center shadow-inner">
            <button
              type="button"
              onClick={() => setFinancialView('PROJECTED')}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all flex items-center gap-1.5 active:scale-[0.98] ${
                financialView === 'PROJECTED'
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Projected forward-looking model based on delivery rates"
            >
              <TrendingUp className="w-3.5 h-3.5 text-blue-500" />
              <span>Projected</span>
            </button>

            <button
              type="button"
              onClick={() => setFinancialView('LIVE_ACTUALS')}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all flex items-center gap-1.5 active:scale-[0.98] ${
                financialView === 'LIVE_ACTUALS'
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Live settled actuals based on shipment event ledger"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-500" />
              <span>Live Actuals</span>
            </button>
          </div>

          {/* Minimal Fixed Costs Toggle */}
          <button
            type="button"
            onClick={() => handleToggleFixedExpenses(!includeFixedExpenses)}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold transition-all duration-150 flex items-center gap-2 active:scale-[0.98] cursor-pointer select-none ${
              includeFixedExpenses
                ? 'bg-[var(--surface-subtle)] border-[var(--border)] hover:border-emerald-500/40 text-[var(--text-primary)] shadow-xs'
                : 'bg-[var(--surface-subtle)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-secondary)] opacity-80'
            }`}
            title={includeFixedExpenses ? "Fixed expenses are included. Click to exclude (showing CM3)." : "Fixed expenses are excluded. Click to include."}
          >
            <Building2 className={`w-3.5 h-3.5 transition-colors ${includeFixedExpenses ? 'text-amber-500' : 'text-[var(--text-muted)]'}`} />
            <span>Fixed Costs</span>

            {/* Apple HIG iOS-style micro-switch */}
            <div className={`w-5 h-3 rounded-full p-0.5 transition-colors duration-200 ease-out flex items-center ${
              includeFixedExpenses ? 'bg-emerald-500' : 'bg-zinc-600/50 dark:bg-zinc-700/60'
            }`}>
              <div className={`w-2 h-2 rounded-full bg-white shadow-xs transform transition-transform duration-200 ease-out ${
                includeFixedExpenses ? 'translate-x-2' : 'translate-x-0'
              }`} />
            </div>
          </button>

          {/* Icon Tools with Smooth Hover Expanding Text */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => fetchDashboardData(true)}
              disabled={isRefreshing}
              className="group h-8 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all flex items-center gap-1.5 active:scale-[0.98]"
              title="Refresh financial data"
            >
              <RotateCw className={`w-3.5 h-3.5 shrink-0 ${isRefreshing ? 'animate-spin text-[var(--brand-primary)]' : ''}`} />
              <span className="text-[11px] font-mono font-medium max-w-0 overflow-hidden whitespace-nowrap opacity-0 group-hover:max-w-[60px] group-hover:opacity-100 transition-all duration-200 ease-out">
                Refresh
              </span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!pnlData}
              className="group h-8 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all flex items-center gap-1.5 active:scale-[0.98]"
              title="Export Report to Excel"
            >
              <Download className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
              <span className="text-[11px] font-mono font-medium max-w-0 overflow-hidden whitespace-nowrap opacity-0 group-hover:max-w-[60px] group-hover:opacity-100 transition-all duration-200 ease-out">
                Export
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Error Message if any */}
      {fetchError && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center gap-3 text-rose-600 dark:text-rose-400 text-xs font-mono">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{fetchError}</span>
        </div>
      )}

      {productId && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-sm text-[var(--text-primary)]">
          <span>
            Showing one product only: <strong>{activeProducts.find(p => [p.sku, p.productId].includes(productId))?.productName ?? productId}</strong>
            {productAdsUnmatched && '. Its profit is unavailable because some ad spend is not matched to any product.'}
          </span>
          <button type="button" onClick={() => setSelectedSku('ALL')} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-bold transition-transform duration-100 ease-out active:scale-[0.98]">Show all products</button>
        </div>
      )}

      {isLoading && !pnlData ? (
        <p role="status" className="text-sm text-[var(--text-secondary)]">Loading financial data…</p>
      ) : <>
      {unverifiedOutcomeLines > 0 && (
        <p className="text-sm text-[var(--text-secondary)]" role="status">
          {unverifiedOutcomeLines.toLocaleString('en-IN')} order lines are awaiting fulfillment verification. Delivered sales show the verified amount.
        </p>
      )}
      {costAvailability?.fees === false && (
        <p className="text-sm text-[var(--text-secondary)]" role="status">
          {isProjected
            ? 'Payment fee rates are missing. Total expenses and final profit need the saved rates.'
            : 'Posted payment fees are unavailable. Total expenses and final profit need the recorded charges.'}
        </p>
      )}
      {/* 2. THE 3 GOLDEN NUMBERS (Sales, Costs, Profit) */}
      <SimpleHeroCards
        deliveredRevenue={deliveredRevenue}
        netSales={netSales}
        netBaseRevenue={unverifiedOutcomeLines > 0 ? null : netBaseRevenue}
        placedGmv={placedGmv}
        inTransitGmv={inTransitGmv}
        inTransitOrders={inTransitOrders}
        ordersCount={ordersCount}
        deliveryRate={deliveryRate}
        observedFulfillment={observedFulfillment}
        historicalDeliveryWindow={isProjected ? pnlData?.projected?.assumptions?.historicalDeliveryWindow : null}
        salesUnavailable={salesUnavailable}
        deliveredRevenueUnavailable={deliveredRevenueUnavailable}
        goodsCostUnavailable={goodsCostUnavailable}
        shippingUnavailable={shippingUnavailable}
        verifiedCourierCharges={verifiedCourierCharges}
        adsUnavailable={adsUnavailable}
        totalCosts={profitTotalsUnavailable ? null : totalCosts}
        netProfit={profitTotalsUnavailable ? null : netProfit}
        margin={profitTotalsUnavailable || netProfit == null ? null : margin}
        salesGst={salesGst}
        cogs={cogs}
        packaging={packaging}
        shipping={shipping}
        adSpend={adSpend}
        fees={feesUnavailable ? null : fees}
        marketingCosts={marketingCosts}
        marketingBreakdown={marketingBreakdown}
        overheads={overheads}
        rawOverheads={rawOverheads}
        overheadsByCategory={overheadsByCategory}
        overheadsBreakdown={overheadsBreakdown}
        includeFixedExpenses={includeFixedExpenses}
        isProjected={isProjected}
        isLoading={isLoading}
        calculations={calculations}
      />

      <DailyProfitChart productId={productId} />

      {/* 3. ACTUAL COST & PROFIT BREAKDOWN (Dynamic Pie Chart with Percentage/Value Toggle) */}
      <SimpleProfitBar
        revenue={(isProjected ? deliveredRevenueUnavailable : salesUnavailable) ? null : netSales}
        cogs={cogsUnavailable ? null : cogs}
        packaging={packagingUnavailable ? null : packaging}
        shipping={shippingUnavailable ? null : shipping}
        recordedShipping={recordedShipping}
        adSpend={adsUnavailable ? null : adSpend}
        fees={feesUnavailable ? null : fees}
        salesGst={salesGst}
        marketingBreakdown={marketingBreakdown}
        overheads={overheads}
        rawOverheads={rawOverheads}
        overheadsByCategory={overheadsByCategory}
        overheadsBreakdown={overheadsBreakdown}
        includeFixedExpenses={includeFixedExpenses}
        profit={profitTotalsUnavailable ? null : netProfit}
        isProjected={isProjected}
        calculations={calculations}
      />

      {/* 4. THE 5 SIMPLE STEPS TO YOUR PROFIT (With Interactive In-Card Charts) */}
      <SimpleProfitSteps
        isProjected={isProjected}
        portfolio={activePortfolio}
        recordedShipping={recordedShipping}
        salesUnavailable={salesUnavailable}
        deliveredRevenueUnavailable={deliveredRevenueUnavailable}
        goodsCostUnavailable={goodsCostUnavailable}
        shippingUnavailable={shippingUnavailable}
        feesUnavailable={feesUnavailable}
        adsUnavailable={adsUnavailable}
        outcomeUnavailable={unverifiedOutcomeLines > 0}
        inTransitGmv={inTransitGmv}
        inTransitOrders={inTransitOrders}
        reconData={reconData}
        overheads={overheads}
        rawOverheads={rawOverheads}
        overheadsByCategory={overheadsByCategory}
        overheadsBreakdown={overheadsBreakdown}
        includeFixedExpenses={includeFixedExpenses}
        calculations={calculations.steps}
      />

      {/* 5. PRODUCT PROFIT SCOREBOARD (Which Products Make vs Lose Money) */}
      {pnlData?.productAdvertisingIncomplete && (
        <p className="text-sm text-[var(--text-secondary)]">
          Matched ads are shown before GST. Any ad spend without a confirmed product match remains in the store total.
        </p>
      )}
      <SimpleProductScoreboard
        products={activeProducts}
        isProjected={isProjected}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        includeFixedExpenses={includeFixedExpenses}
        shippingUnavailable={shippingUnavailable}
        adsUnavailable={adsUnavailable}
        salesUnavailable={salesUnavailable}
        profitUnavailable={totalsUnavailable}
      />

      {/* 6. STATUTORY TAX (GST) NOTE (Isolated at Bottom) */}
      <DecoupledGstSection
        outputGst={deliveredRevenueUnavailable || unverifiedOutcomeLines > 0 ? null : salesGst}
        courierGst={gstCourierCredit}
        calculations={calculations.gst}
        estimatedMarketingGst={isProjected && !adsUnavailable ? activePortfolio.metaGst ?? null : null}
        blendedGstSlab={activePortfolio.blendedGstSlab}
      />
      </>}
    </div>
  );
}

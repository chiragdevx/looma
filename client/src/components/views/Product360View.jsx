import React, { useState, useEffect, useRef } from 'react';
import { 
  Box, 
  ShoppingBag, 
  Megaphone, 
  Truck, 
  TrendingUp, 
  DollarSign, 
  CheckCircle2, 
  Layers, 
  ArrowRight, 
  GitCompare, 
  AlertTriangle,
  ArrowUpDown,
  CreditCard,
  Package
} from 'lucide-react';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import { api } from '../../utils/api';
import AnalyticsCard from '../common/AnalyticsCard';
import PanelSyncButton from '../common/PanelSyncButton';
import InfoTooltip from '../InfoTooltip';
import { formatIndianCurrency } from '../ui/FinancialValue';

const unavailable = 'Not Available';
const money = value => formatIndianCurrency(value, { showDecimals: false, fallback: unavailable });
const count = (value, suffix = '') => value == null ? unavailable : `${Number(value).toLocaleString('en-IN')}${suffix}`;
const percent = value => value == null ? unavailable : `${value}%`;

export default function Product360View() {
  const { filterParams, selectedSku, setSelectedSku } = useGlobalFilters();
  const { refreshCounter } = useSyncContext();
  const [productData, setProductData] = useState(null);
  const [portfolioData, setPortfolioData] = useState(null);
  const [localPaymentMode, setLocalPaymentMode] = useState('ALL'); // 'ALL' | 'COD' | 'Prepaid'
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const reportRequest = useRef(0);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [sortField, setSortField] = useState('revenue');
  const [sortAsc, setSortAsc] = useState(false);

  useEffect(() => {
    if (selectedSku === 'ALL') {
      loadPortfolioOverview();
    } else {
      loadProductDetail(selectedSku);
    }
    return () => { reportRequest.current += 1; };
  }, [selectedSku, localPaymentMode, filterParams.preset, filterParams.startDate, filterParams.endDate, filterParams.includeToday, refreshCounter]);

  const loadPortfolioOverview = async (isManual = false) => {
    const request = ++reportRequest.current;
    if (!isManual) setIsLoading(true);
    setLoadError(null);
    try {
      const res = await api.getIntelligenceOverview(filterParams);
      if (request === reportRequest.current && res) {
        setPortfolioData(res);
        setLastUpdated(new Date());
      }
    } catch (err) {
      if (request === reportRequest.current && err.name !== 'AbortError') setLoadError('The Portfolio 360 report could not be loaded.');
    } finally {
      if (request === reportRequest.current) setIsLoading(false);
    }
  };

  const loadProductDetail = async (sku, isManual = false) => {
    const request = ++reportRequest.current;
    if (!isManual) setIsLoading(true);
    setLoadError(null);
    try {
      const params = {
        ...filterParams,
        paymentMode: localPaymentMode !== 'ALL' ? localPaymentMode : undefined
      };
      const res = await api.getProduct360(sku, params);
      if (request === reportRequest.current && res) {
        setProductData(res);
        setLastUpdated(new Date());
      }
    } catch (err) {
      if (request === reportRequest.current && err.name !== 'AbortError') setLoadError('This Product 360 report could not be loaded.');
    } finally {
      if (request === reportRequest.current) setIsLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="p-6 sm:p-8 space-y-6 animate-pulse">
        <div className="h-8 bg-slate-200 rounded-xl w-64"></div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-28 bg-slate-200 rounded-2xl"></div>
          ))}
        </div>
        <div className="h-80 bg-slate-200 rounded-3xl"></div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="p-6 space-y-3">
        <p role="alert" className="text-sm text-[var(--text-primary)]">{loadError}</p>
        <button type="button" className="gp-button-secondary" onClick={() => selectedSku === 'ALL' ? loadPortfolioOverview() : loadProductDetail(selectedSku)}>
          Retry
        </button>
      </div>
    );
  }

  // ==========================================
  // MODE 1: ALL PRODUCTS PORTFOLIO EXPLORER
  // ==========================================
  if (selectedSku === 'ALL') {
    const kpis = portfolioData?.kpiStrip || {};
    const rawLeaderboard = portfolioData?.settledLeaderboard ?? portfolioData?.leaderboard ?? [];
    const { commerce, advertising, logistics } = portfolioData?.dataAvailability || {};
    const fulfillment = portfolioData?.fulfillment;
    const readyForProfit = commerce === true && advertising === true && logistics === true && !fulfillment?.hasUnverifiedCosts;
    const population = fulfillment?.sources.some(source => source.available) ? fulfillment.sourcePopulation : null;
    const terminalOrders = (population?.deliveredOrders ?? 0) + (population?.returnedOrders ?? 0);
    const portfolioRate = fulfillment
      ? (logistics && terminalOrders > 0 ? Number((100 * population.deliveredOrders / terminalOrders).toFixed(1)) : null)
      : logistics ? kpis.deliveryRate?.value : null;
    const deliveredOrders = fulfillment ? population?.deliveredOrders : logistics ? kpis.deliveredOrders?.value : null;
    const settledPat = readyForProfit ? portfolioData?.settledVsProjected?.settledPat ?? kpis.netPat?.value : null;

    const handleSort = (field) => {
      if (sortField === field) setSortAsc(!sortAsc);
      else {
        setSortField(field);
        setSortAsc(false);
      }
    };

    const sortedProducts = [...rawLeaderboard].sort((a, b) => {
      let valA = a[sortField] ?? 0;
      let valB = b[sortField] ?? 0;
      if (sortField === 'revenue') {
        valA = a.deliveredRevenue ?? 0;
        valB = b.deliveredRevenue ?? 0;
      }
      return sortAsc ? valA - valB : valB - valA;
    });

    return (
      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1600px] mx-auto">
        
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                Portfolio 360° Cross-Channel Explorer
              </h1>
              <span className="text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                All Products ({rawLeaderboard.length})
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Holistic cross-channel performance overview. Click any SKU to drill down into its dedicated 360° deep-dive.
            </p>
          </div>

          <PanelSyncButton
            label="Refresh Portfolio"
            type="refresh"
            onAction={() => loadPortfolioOverview(true)}
            lastUpdated={lastUpdated}
          />
        </div>

        {/* Portfolio Pillar Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-4 gap-3 sm:gap-4">
          <AnalyticsCard
            title="Portfolio Commerce"
            value={count(commerce ? kpis.placedOrders?.value : null, ' Orders')}
            subtitle={`Gross GMV · ${money(commerce ? kpis.placedGmv?.value : null)}`}
            source="Shopify"
            variant="blue"
          />

          <AnalyticsCard
            title="Portfolio Advertising"
            value={money(advertising ? kpis.metaSpend?.value : null)}
            subtitle={`Blended CPP · ${money(commerce && advertising ? kpis.cpp?.value : null)}`}
            source="Meta"
          />

          <AnalyticsCard
            title="Portfolio Logistics"
            value={count(deliveredOrders, ' Del')}
            subtitle={`Delivery Rate · ${percent(portfolioRate)}`}
            source="Fulfillment Truth"
            variant={portfolioRate >= 70 ? 'emerald' : 'amber'}
          />

          <AnalyticsCard
            title="Net Settled Economics"
            value={money(settledPat)}
            subtitle={`Margin · ${percent(readyForProfit ? kpis.patMargin?.value : null)} | Delivered · ${money(commerce && logistics ? kpis.deliveredRevenue?.value : null)}`}
            source="Finance"
            variant={settledPat == null ? 'amber' : settledPat >= 0 ? 'emerald' : 'rose'}
          />
        </div>

        {/* Cross-Channel Comparison Table */}
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                Catalog Cross-Channel Performance Matrix
              </h3>
              <p className="text-xs text-slate-400 font-medium">Click any product row to open its dedicated 360° analysis.</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider font-mono">
                  <th className="py-3 px-3">
                    <div className="flex items-center gap-1">
                      <span>Product / SKU</span>
                      <InfoTooltip text="Qualifying commercial SKU and display title" />
                    </div>
                  </th>
                  <th className="py-3 px-2 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('orders')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Orders</span>
                      <InfoTooltip metricKey="placedOrders" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-3 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('revenue')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Delivered Rev</span>
                      <InfoTooltip metricKey="projectedDeliveredRevenue" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-2 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('deliveryRate')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Delivery %</span>
                      <InfoTooltip metricKey="blendedDeliveryRate" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-3 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('adSpend')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Meta Spend</span>
                      <InfoTooltip metricKey="attributedMetaSpend" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-2 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('cpp')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>CPP</span>
                      <InfoTooltip metricKey="blendedCpp" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-3 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('cogs')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>COGS</span>
                      <InfoTooltip metricKey="projectedCogs" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-2 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('shipping')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Freight</span>
                      <InfoTooltip metricKey="projectedShippingFreight" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-3 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('netPat')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Net PAT</span>
                      <InfoTooltip metricKey="projectedEbitda" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-2 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('patMargin')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Margin</span>
                      <InfoTooltip text="Net PAT Margin % = (Net Operating Profit / Delivered Revenue) × 100" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-2 text-right cursor-pointer hover:text-blue-600" onClick={() => handleSort('roi')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>ROI</span>
                      <InfoTooltip metricKey="projectedRoi" />
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="py-3 px-2 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {sortedProducts.map((p) => {
                  const profit = readyForProfit ? p.netPat : null;
                  const deliveryRate = logistics && (!fulfillment || p.blended?.provenance === 'DYNAMIC_LOGISTICS') ? p.deliveryRate : null;
                  const financeValue = value => formatIndianCurrency(value, { fallback: unavailable });

                  return (
                    <tr 
                      key={p.sku} 
                      onClick={() => setSelectedSku(p.sku)}
                      className="hover:bg-blue-50/50 cursor-pointer transition-colors group"
                    >
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center shadow-2xs">
                            {(p.imageUrl || p.productImageUrl || p.image_url || p.featured_image_url) ? (
                              <img 
                                src={p.imageUrl || p.productImageUrl || p.image_url || p.featured_image_url} 
                                alt={p.productName || p.sku} 
                                className="w-full h-full object-cover" 
                                onError={(e) => { e.target.style.display = 'none'; }}
                              />
                            ) : (
                              <Package className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 group-hover:text-blue-600 flex items-center gap-1.5">
                              <span className="truncate max-w-[200px]">{p.productName || p.sku}</span>
                              <ArrowRight className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 text-blue-600 transition-opacity" />
                            </div>
                            <span className="text-[10px] font-mono text-slate-400 block">{p.sku}</span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-2 text-right font-mono font-semibold text-slate-800">
                        {count(commerce ? p.orders : null)}
                      </td>

                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                        {financeValue(commerce && logistics ? p.deliveredRevenue : null)}
                      </td>

                      <td className="py-3 px-2 text-right font-mono font-semibold">
                        <span className={deliveryRate != null ? (deliveryRate >= 70 ? 'text-emerald-700' : 'text-amber-700') : 'text-slate-500'}>
                          {percent(deliveryRate)}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-right font-mono text-amber-700 font-semibold">
                        {financeValue(advertising ? p.adSpend : null)}
                      </td>

                      <td className="py-3 px-2 text-right font-mono text-slate-600">
                        {money(commerce && advertising ? p.cpp : null)}
                      </td>

                      <td className="py-3 px-3 text-right font-mono text-slate-600">
                        {financeValue(commerce && logistics && p.isFinancialConfigured ? p.cogs : null)}
                      </td>

                      <td className="py-3 px-2 text-right font-mono text-slate-600">
                        {financeValue(logistics && !fulfillment?.hasUnverifiedCosts ? p.shipping : null)}
                      </td>

                      <td className="py-3 px-3 text-right font-mono font-extrabold">
                        <span className={profit == null ? 'text-slate-500' : profit >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                          {financeValue(profit)}
                        </span>
                      </td>

                      <td className="py-3 px-2 text-right font-mono font-bold">
                        {readyForProfit && p.patMargin != null ? (
                          <span className={p.patMargin >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                            {p.patMargin}%
                          </span>
                        ) : unavailable}
                      </td>

                      <td className="py-3 px-2 text-right font-mono font-semibold">
                        {readyForProfit && p.roi != null ? (
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${p.roi >= 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                            {p.roi}%
                          </span>
                        ) : unavailable}
                      </td>

                      <td className="py-3 px-2 text-center">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                          (p.status || '').includes('PROFIT') || p.status === 'HEALTHY' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                          (p.status || '').includes('LOSS') || p.status === 'CRITICAL' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                          'bg-slate-100 text-slate-600 border border-slate-200'
                        }`}>
                          {String(p.status || 'Active').replace(/_/g, ' ')}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    );
  }

  // ==========================================
  // MODE 2: SINGLE-SKU 360° DEEP DIVE
  // ==========================================
  const summary = productData?.summary360 || {};
  const product = productData?.product || {};
  const dualBreakdown = productData?.dualLedgerBreakdown || {};

  const comm = summary.commerce || {};
  const adv = summary.advertising || {};
  const log = summary.logistics || {};
  const fin = summary.finance || {};

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1600px] mx-auto">
      
      {/* Header with Back button and Local Payment Mode filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center shadow-xs">
            {(product.image_url || product.featured_image_url || product.imageUrl) ? (
              <img 
                src={product.image_url || product.featured_image_url || product.imageUrl} 
                alt={product.name || selectedSku} 
                className="w-full h-full object-cover" 
                onError={(e) => { e.target.style.display = 'none'; }}
              />
            ) : (
              <Package className="w-7 h-7 text-slate-400" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedSku('ALL')}
                className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer bg-blue-50 px-2 py-1 rounded-lg border border-blue-200"
              >
                ← Back to All Products
              </button>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                {product.name || selectedSku}
              </h1>
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-slate-200 text-slate-800">
                {selectedSku}
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Single-SKU complete business story connecting storefront sales, ad attribution, fulfillment velocity, and net settled economics.
            </p>
          </div>
        </div>

        {/* Local Payment Mode Segmented Control & Refresh */}
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200 text-xs font-bold shrink-0">
            {['ALL', 'COD', 'Prepaid'].map(mode => (
              <button
                key={mode}
                type="button"
                onClick={() => setLocalPaymentMode(mode)}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  localPaymentMode === mode 
                    ? 'bg-white text-blue-700 shadow-xs' 
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {mode === 'ALL' ? 'All Modes' : mode}
              </button>
            ))}
          </div>

          <PanelSyncButton
            label="Refresh SKU"
            type="refresh"
            onAction={() => loadProductDetail(selectedSku, true)}
            lastUpdated={lastUpdated}
          />
        </div>
      </div>

      {/* Missing Configuration Warning Banner */}
      {!fin.isConfigured && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-amber-50/90 border border-amber-200 rounded-2xl text-xs text-amber-900 shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <div>
              <span className="font-bold">Financial Configuration Incomplete: </span>
              <span>Missing Landed COGS or GST Slab. Net economics and PAT are withheld until configured in the product catalog.</span>
            </div>
          </div>
        </div>
      )}

      {/* 4 Core Pillars */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Pillar 1: Storefront Commerce */}
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider font-mono">1. Commerce & Demand</span>
            <div className="h-7 w-7 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <ShoppingBag className="h-3.5 w-3.5" />
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-2xl font-black font-sans text-slate-900 tracking-tight">
              {count(comm.placedOrders, ' Orders')}
            </div>
            <span className="text-xs text-slate-500 font-mono block">
              {count(comm.placedUnits, ' Total Units Placed')}
            </span>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Placed Gross GMV:</span>
              <span className="font-bold text-slate-800">{money(comm.placedGmv)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">COD Orders:</span>
              <span className="font-bold text-slate-800">{count(comm.codOrders)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Prepaid Orders:</span>
              <span className="font-bold text-slate-800">{count(comm.prepOrders)}</span>
            </div>
          </div>
        </div>

        {/* Pillar 2: Meta Ads & Marketing */}
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider font-mono">2. Meta Acquisition</span>
            <div className="h-7 w-7 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Megaphone className="h-3.5 w-3.5" />
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-2xl font-black font-sans text-slate-900 tracking-tight">
              {money(adv.baseSpend)}
            </div>
            <span className="text-xs text-amber-700 font-mono block">
              {adv.adSpend == null ? unavailable : `${money(adv.adSpend)} with 18% GST`}
            </span>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Blended CPP:</span>
              <span className="font-bold text-slate-800">{money(adv.cpp)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Delivered ROAS:</span>
              <span className="font-bold text-slate-800">{adv.roas == null ? unavailable : `${adv.roas}x`}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Matched Ad Sets:</span>
              <span className="font-bold text-slate-800">{count(adv.matchedCampaigns?.length, ' Active')}</span>
            </div>
          </div>
        </div>

        {/* Pillar 3: Logistics & Fulfillment */}
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider font-mono">3. Logistics & Delivery</span>
            <div className="h-7 w-7 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Truck className="h-3.5 w-3.5" />
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-2xl font-black font-sans text-slate-900 tracking-tight">
              {percent(log.deliveryRate)}
            </div>
            <span className="text-xs text-slate-500 font-mono block">
              {comm.deliveredRevenue == null ? unavailable : `${money(comm.deliveredRevenue)} Delivered`}
            </span>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Cohort Parcels:</span>
              <span className="font-bold text-slate-800">{count(log.shipmentsCount)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Delivery Status:</span>
              <span className={`font-bold ${log.deliveryRate !== null && log.deliveryRate !== undefined ? (log.deliveryRate >= 70 ? 'text-emerald-700' : 'text-amber-700') : 'text-slate-600'}`}>
                {log.deliveryRate !== null && log.deliveryRate !== undefined ? (log.deliveryRate >= 70 ? 'Healthy' : 'At Risk') : unavailable}
              </span>
            </div>
          </div>
        </div>

        {/* Pillar 4: Financial Profitability */}
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider font-mono">4. Net Settled PAT</span>
            <div className="h-7 w-7 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <DollarSign className="h-3.5 w-3.5" />
            </div>
          </div>

          <div className="space-y-1">
            <div className={`text-2xl font-black font-sans tracking-tight ${fin.isConfigured ? ((fin.netPat || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700') : 'text-amber-700'}`}>
              {money(fin.netPat)}
            </div>
            <span className="text-xs text-slate-500 font-mono block">
              {fin.freightPending ? 'Courier charges need verification' : fin.isConfigured && fin.patMargin != null ? `${percent(fin.patMargin)} Margin · ${percent(fin.roi)} ROI` : unavailable}
            </span>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Landed COGS:</span>
              <span className="font-bold text-slate-800">
                {formatIndianCurrency(fin.cogs, { fallback: unavailable })}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">GST Slab:</span>
              <span className="font-bold text-slate-800">{fin.gstSlab ?? unavailable}</span>
            </div>
          </div>
        </div>

      </div>

      {/* COD vs Prepaid Dual Breakdown Card */}
      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
              Payment Mode Settlement Breakdown
            </h3>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          
          {/* COD Box */}
          <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 uppercase font-mono">Cash on Delivery (COD)</span>
              <span className="text-xs font-mono font-bold text-slate-700">{count(dualBreakdown.cod?.ordersDispatched, ' Orders')}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs pt-1 font-mono">
              <div>
                <span className="text-slate-400 text-[10px] block">Delivered Rate</span>
                <span className="font-bold text-slate-800">
                  {percent(dualBreakdown.cod?.settled?.delRate)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">Delivered Rev</span>
                <span className="font-bold text-slate-800">{money(dualBreakdown.cod?.settled?.grossRevenue)}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">Shipping Actuals</span>
                <span className="font-bold text-slate-800">{money(dualBreakdown.cod?.settled?.shipping)}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">Settled Net PAT</span>
                <span className={`font-bold ${fin.isConfigured ? ((dualBreakdown.cod?.settled?.netPat ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700') : 'text-amber-700'}`}>
                  {money(dualBreakdown.cod?.settled?.netPat)}
                </span>
              </div>
            </div>
          </div>

          {/* Prepaid Box */}
          <div className="p-4 bg-emerald-50/40 rounded-2xl border border-emerald-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-900 uppercase font-mono">Online Prepaid</span>
              <span className="text-xs font-mono font-bold text-emerald-800">{count(dualBreakdown.prepaid?.ordersDispatched, ' Orders')}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs pt-1 font-mono">
              <div>
                <span className="text-slate-400 text-[10px] block">Delivered Rate</span>
                <span className="font-bold text-emerald-800">
                  {percent(dualBreakdown.prepaid?.settled?.delRate)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">Delivered Rev</span>
                <span className="font-bold text-emerald-800">{money(dualBreakdown.prepaid?.settled?.grossRevenue)}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">Est. Gateway Fees</span>
                <span className="font-bold text-slate-800">{money(dualBreakdown.prepaid?.settled?.pgFees)}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">Settled Net PAT</span>
                <span className={`font-bold ${fin.isConfigured ? ((dualBreakdown.prepaid?.settled?.netPat ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700') : 'text-amber-700'}`}>
                  {money(dualBreakdown.prepaid?.settled?.netPat)}
                </span>
              </div>
            </div>
          </div>

        </div>
      </div>

    </div>
  );
}

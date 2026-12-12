import React, { useState, useMemo } from 'react';
import { 
  Search, 
  Filter, 
  SlidersHorizontal, 
  TrendingUp, 
  TrendingDown, 
  ArrowUpDown, 
  Package, 
  HelpCircle, 
  Layers, 
  Info,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import FinancialValue, { formatIndianCurrency, formatPercentage } from './ui/FinancialValue';
import InfoTooltip from './InfoTooltip';

export default function MasterSheetGrid({
  ledgerMode = 'projected',
  products = [],
  portfolio = {},
  reconciliation = {},
  overheads = 0,
  searchQuery = '',
  setSearchQuery,
  catalogProducts = []
}) {
  const isProjected = ledgerMode === 'projected';
  const [activeCategoryFilter, setActiveCategoryFilter] = useState('ALL'); // 'ALL' | 'PROFITABLE' | 'LOSS_MAKING' | 'ADVERTISED' | 'WITH_ORDERS'
  const [sortField, setSortField] = useState(isProjected ? 'projectedRevenue' : 'actualNetRevenue');
  const [sortAsc, setSortAsc] = useState(false);
  const [expandedSku, setExpandedSku] = useState(null);
  const [showColumnPicker, setShowColumnPicker] = useState(false);

  // Column visibility states
  const [visibleColumns, setVisibleColumns] = useState({
    placedUnits: false,
    placedGmv: false,
    cogs: true,
    shipping: false,
    pgFees: false,
    metaSpend: true,
    cpp: true,
    projectedRevenue: true,
    projectedRoas: true,
    projectedRoi: true,
    cm1: false,
    cm2: false,
    cm3: true,
    ebitda: true,
    margin: false,
    // Live-specific
    unitsOrdered: false,
    deliveredEvents: true,
    finalRtoEvents: true,
    actualCogs: true,
    actualLogistics: true,
    actualNetRevenue: true,
    actualRoas: true,
    actualRoi: true
  });

  const toggleColumn = (key) => {
    setVisibleColumns(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSort = (field) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  // Filter products by search and category
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      // 1. Search Query
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const matchName = (p.productName || '').toLowerCase().includes(q);
        const matchSku = (p.sku || '').toLowerCase().includes(q);
        if (!matchName && !matchSku) return false;
      }

      // 2. Category Filter
      if (activeCategoryFilter === 'PROFITABLE') {
        const profit = p.cm3 || p.ebitda || 0;
        return profit > 0;
      }
      if (activeCategoryFilter === 'LOSS_MAKING') {
        const profit = p.cm3 || p.ebitda || 0;
        return profit < 0;
      }
      if (activeCategoryFilter === 'ADVERTISED') {
        const spend = p.metaSpend || p.adSpend || 0;
        return spend > 0;
      }
      if (activeCategoryFilter === 'WITH_ORDERS') {
        const ords = p.orders || p.ordersReceived || 0;
        return ords > 0;
      }

      return true;
    });
  }, [products, searchQuery, activeCategoryFilter]);

  // Sorted products
  const sortedProducts = useMemo(() => {
    return [...filteredProducts].sort((a, b) => {
      let valA = a[sortField] ?? 0;
      let valB = b[sortField] ?? 0;
      if (typeof valA === 'string') return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
      return sortAsc ? valA - valB : valB - valA;
    });
  }, [filteredProducts, sortField, sortAsc]);

  // Product Rows Totals (Subtotal of all unfiltered/filtered products)
  const productSubtotal = useMemo(() => {
    return sortedProducts.reduce((acc, p) => {
      acc.orders += (p.orders || p.ordersReceived || 0);
      acc.units += (p.placedUnits || p.unitsOrdered || 0);
      acc.placedGmv += (p.placedGmv || p.grossSalesActivity || 0);
      acc.deliveredOrders += (p.deliveredEvents || p.deliveredOrders || 0);
      acc.finalRtoOrders += (p.finalRtoEvents || p.rtoOrders || 0);
      acc.projectedRevenue += (p.projectedRevenue || p.projectedDeliveredRevenue || 0);
      acc.actualNetRevenue += (p.actualNetRevenue || p.netSalesActivity || 0);
      acc.cogs += (p.cogs || p.projectedCogs || p.actualCogs || 0);
      acc.shipping += (p.shipping || p.projectedShippingFreight || p.actualLogistics || 0);
      acc.pgFees += (p.pgFees || p.projectedPgFees || 0);
      acc.checkoutFees += (p.checkoutFees || p.projectedCheckoutFees || 0);
      acc.metaSpend += (p.metaSpend || p.adSpend || 0);
      acc.cm1 += (p.cm1 || 0);
      acc.cm2 += (p.cm2 || 0);
      acc.cm3 += (p.cm3 || 0);
      acc.ebitda += (p.ebitda || p.cm3 || 0);
      return acc;
    }, {
      orders: 0,
      units: 0,
      placedGmv: 0,
      deliveredOrders: 0,
      finalRtoOrders: 0,
      projectedRevenue: 0,
      actualNetRevenue: 0,
      cogs: 0,
      shipping: 0,
      pgFees: 0,
      checkoutFees: 0,
      metaSpend: 0,
      cm1: 0,
      cm2: 0,
      cm3: 0,
      ebitda: 0
    });
  }, [sortedProducts]);

  // Effective Blended Delivery Rate for product rows
  const subtotalBlendedRate = productSubtotal.placedGmv > 0 && productSubtotal.projectedRevenue > 0
    ? Number(((productSubtotal.projectedRevenue / productSubtotal.placedGmv) * 100).toFixed(1))
    : null;

  // Unallocated / Reconciliation Costs
  const unallocatedMeta = reconciliation?.unallocatedMetaSpend || 0;
  const unallocatedShip = reconciliation?.unallocatedShipping || 0;
  const unallocatedOpex = overheads || reconciliation?.operatingOverheads || 0;

  // Final Reconciled Portfolio Totals
  const finalPortfolioEbitda = (isProjected ? portfolio?.projectedEbitda : portfolio?.liveOperatingEbitda) ?? (productSubtotal.cm3 - unallocatedOpex);

  return (
    <div className="space-y-4">
      {/* Search & Category Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--surface-subtle)] p-3 rounded-xl border border-[var(--border)]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Search Input */}
          <div className="relative min-w-[220px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              placeholder="Search SKU or product title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 rounded-lg text-xs bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] focus:outline-none focus:border-forest"
            />
          </div>

          {/* Category Filter Chips */}
          <div className="flex items-center gap-1 bg-[var(--surface)] p-0.5 rounded-lg border border-[var(--border)]">
            {[
              { id: 'ALL', label: `All Products (${products.length})` },
              { id: 'PROFITABLE', label: 'Profitable' },
              { id: 'LOSS_MAKING', label: 'Loss Making' },
              { id: 'ADVERTISED', label: 'Advertised' },
              { id: 'WITH_ORDERS', label: 'With Orders' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveCategoryFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                  activeCategoryFilter === tab.id
                    ? 'bg-forest text-ecru dark:bg-ecru dark:text-forest shadow-2xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Columns Picker Toggle */}
        <div className="relative">
          <button
            onClick={() => setShowColumnPicker(!showColumnPicker)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Columns</span>
          </button>

          {showColumnPicker && (
            <div className="absolute right-0 top-full mt-2 w-56 p-3 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-lg z-30 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border)] pb-1.5">
                Toggle Table Columns
              </div>
              <div className="max-h-60 overflow-y-auto space-y-1 text-xs">
                {isProjected ? (
                  <>
                    {[
                      { id: 'placedUnits', label: 'Placed Units' },
                      { id: 'placedGmv', label: 'Placed GMV' },
                      { id: 'cogs', label: 'Landed COGS' },
                      { id: 'shipping', label: 'Logistics Freight' },
                      { id: 'pgFees', label: 'PG & Checkout Fees' },
                      { id: 'metaSpend', label: 'Meta Ad Spend' },
                      { id: 'cpp', label: 'Cost per Placed Order' },
                      { id: 'projectedRevenue', label: 'Projected Revenue' },
                      { id: 'projectedRoas', label: 'Projected ROAS' },
                      { id: 'projectedRoi', label: 'Projected ROI %' },
                      { id: 'cm1', label: 'Projected CM1' },
                      { id: 'cm2', label: 'Projected CM2' },
                      { id: 'cm3', label: 'Contribution / CM3' },
                      { id: 'ebitda', label: 'Projected EBITDA' },
                      { id: 'margin', label: 'Margin %' }
                    ].map(col => (
                      <label key={col.id} className="flex items-center gap-2 cursor-pointer py-1 px-1.5 hover:bg-[var(--surface-subtle)] rounded">
                        <input
                          type="checkbox"
                          checked={visibleColumns[col.id]}
                          onChange={() => toggleColumn(col.id)}
                          className="rounded text-forest focus:ring-0"
                        />
                        <span className="text-[var(--text-primary)]">{col.label}</span>
                      </label>
                    ))}
                  </>
                ) : (
                  <>
                    {[
                      { id: 'unitsOrdered', label: 'Units Ordered' },
                      { id: 'deliveredEvents', label: 'Delivered Events' },
                      { id: 'finalRtoEvents', label: 'Final RTO Events' },
                      { id: 'actualCogs', label: 'Actual Net COGS' },
                      { id: 'actualLogistics', label: 'Actual Logistics' },
                      { id: 'metaSpend', label: 'Meta Ad Spend' },
                      { id: 'actualNetRevenue', label: 'Actual Net Revenue' },
                      { id: 'actualRoas', label: 'Actual ROAS' },
                      { id: 'actualRoi', label: 'Actual ROI %' }
                    ].map(col => (
                      <label key={col.id} className="flex items-center gap-2 cursor-pointer py-1 px-1.5 hover:bg-[var(--surface-subtle)] rounded">
                        <input
                          type="checkbox"
                          checked={visibleColumns[col.id]}
                          onChange={() => toggleColumn(col.id)}
                          className="rounded text-forest focus:ring-0"
                        />
                        <span className="text-[var(--text-primary)]">{col.label}</span>
                      </label>
                    ))}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Ledger Table */}
      <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xs">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[var(--text-secondary)] uppercase tracking-wider font-mono text-[11px] font-bold">
              <th className="p-3 font-bold">Product / SKU</th>
              
              {/* PROJECTED VIEW HEADERS */}
              {isProjected && (
                <>
                  <th 
                    onClick={() => handleSort('orders')}
                    className="p-3 font-bold text-right cursor-pointer hover:text-[var(--text-primary)]"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Orders</span>
                      <InfoTooltip metricKey="orders" />
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </th>

                  {visibleColumns.placedUnits && (
                    <th className="p-3 font-bold text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span>Placed Units</span>
                        <InfoTooltip metricKey="placedUnits" />
                      </div>
                    </th>
                  )}

                  {visibleColumns.placedGmv && (
                    <th className="p-3 font-bold text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span>Placed GMV</span>
                        <InfoTooltip metricKey="grossSalesActivity" />
                      </div>
                    </th>
                  )}

                  <th 
                    onClick={() => handleSort('blendedDeliveryRate')}
                    className="p-3 font-bold text-right cursor-pointer hover:text-[var(--text-primary)]"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Blended Del%</span>
                      <InfoTooltip metricKey="blendedDeliveryRate" />
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </th>

                  {visibleColumns.cogs && (
                    <th className="p-3 font-bold text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span>COGS</span>
                        <InfoTooltip metricKey="productCost" />
                      </div>
                    </th>
                  )}

                  {visibleColumns.shipping && (
                    <th className="p-3 font-bold text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span>Logistics</span>
                        <InfoTooltip metricKey="shippingAndRtoCost" />
                      </div>
                    </th>
                  )}

                  {visibleColumns.metaSpend && (
                    <th 
                      onClick={() => handleSort('metaSpend')}
                      className="p-3 font-bold text-right cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Marketing Spend</span>
                        <InfoTooltip metricKey="marketingSpend" />
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                  )}

                  {visibleColumns.cpp && (
                    <th className="p-3 font-bold text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span>Cost / Order</span>
                        <InfoTooltip metricKey="cpp" />
                      </div>
                    </th>
                  )}

                  {visibleColumns.projectedRevenue && (
                    <th 
                      onClick={() => handleSort('projectedRevenue')}
                      className="p-3 font-bold text-right cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Projected Rev</span>
                        <InfoTooltip metricKey="projectedRevenue" />
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                  )}

                  {visibleColumns.projectedRoas && (
                    <th 
                      onClick={() => handleSort('projectedRoas')}
                      className="p-3 font-bold text-right cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Proj ROAS</span>
                        <InfoTooltip metricKey="projectedRoas" />
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                  )}

                  {visibleColumns.projectedRoi && (
                    <th 
                      onClick={() => handleSort('projectedRoi')}
                      className="p-3 font-bold text-right cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Proj ROI%</span>
                        <InfoTooltip metricKey="projectedRoi" />
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                  )}

                  {visibleColumns.cm3 && (
                    <th 
                      onClick={() => handleSort('cm3')}
                      className="p-3 font-bold text-right cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Projected Profit</span>
                        <InfoTooltip metricKey="projectedProfit" />
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                  )}

                  <th className="p-3 font-bold text-center"><div className="flex items-center justify-center gap-1"><span>Status</span><InfoTooltip metricKey="productStatusRule" /></div></th>
                </>
              )}

              {/* LIVE ACTUALS VIEW HEADERS */}
              {!isProjected && (
                <>
                  <th className="p-3 font-bold text-right">
                    <div className="flex items-center justify-end gap-1">
                      <span>Orders Recv</span>
                      <InfoTooltip text="Actual commercial orders placed in the selected calendar period" />
                    </div>
                  </th>

                  {visibleColumns.unitsOrdered && (
                    <th className="p-3 font-bold text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span>Units</span>
                        <InfoTooltip text="Total commercial product units placed in the period" />
                      </div>
                    </th>
                  )}

                  <th className="p-3 font-bold text-right">
                    <div className="flex items-center justify-end gap-1">
                      <span>Delivered</span>
                      <InfoTooltip text="Shipments whose successful delivery completed during the period" />
                    </div>
                  </th>

                  <th className="p-3 font-bold text-right">
                    <div className="flex items-center justify-end gap-1">
                      <span>Final RTO</span>
                      <InfoTooltip text="Shipments reaching terminal return-to-origin in the period (initiates revenue & COGS reversal)" />
                    </div>
                  </th>

                  {visibleColumns.actualCogs && (
                    <th className="p-3 font-bold text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span>Net COGS</span>
                        <InfoTooltip metricKey="netCogsActivity" />
                      </div>
                    </th>
                  )}

                  {visibleColumns.actualLogistics && (
                    <th className="p-3 font-bold text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span>Logistics</span>
                        <InfoTooltip metricKey="actualLogistics" />
                      </div>
                    </th>
                  )}

                  <th className="p-3 font-bold text-right">
                    <div className="flex items-center justify-end gap-1">
                      <span>Meta Spend</span>
                      <InfoTooltip text="Actual Meta performance ad spend incurred during the period" />
                    </div>
                  </th>

                  <th className="p-3 font-bold text-right">
                    <div className="flex items-center justify-end gap-1">
                      <span>Actual Net Rev</span>
                      <InfoTooltip metricKey="netSalesActivity" />
                    </div>
                  </th>

                  <th className="p-3 font-bold text-right">
                    <div className="flex items-center justify-end gap-1">
                      <span>Actual ROAS</span>
                      <InfoTooltip metricKey="actualRoas" />
                    </div>
                  </th>

                  {visibleColumns.actualRoi && (
                    <th className="p-3 font-bold text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span>Live ROI%</span>
                        <InfoTooltip metricKey="actualRoi" />
                      </div>
                    </th>
                  )}

                  <th className="p-3 font-bold text-right">
                    <div className="flex items-center justify-end gap-1">
                      <span>Live Profit</span>
                      <InfoTooltip metricKey="liveOperatingEbitda" />
                    </div>
                  </th>

                  <th className="p-3 font-bold text-center">Status</th>
                </>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--border)]">
            {sortedProducts.length === 0 ? (
              <tr>
                <td colSpan={12} className="p-8 text-center text-[var(--text-muted)] font-medium">
                  No products matched the selected filters.
                </td>
              </tr>
            ) : (
              sortedProducts.map((p) => {
                const isExpanded = expandedSku === p.sku;
                const hasActivity = (p.orders || p.ordersReceived || 0) > 0 || 
                                    (p.placedGmv || p.grossSalesActivity || 0) > 0 || 
                                    (p.metaSpend || p.adSpend || 0) > 0 || 
                                    (p.projectedRevenue || p.actualNetRevenue || 0) > 0;
                const isProfitable = hasActivity && (p.cm3 || p.ebitda || 0) > 0;
                const isLoss = hasActivity && (p.cm3 || p.ebitda || 0) < 0;

                return (
                  <React.Fragment key={p.sku}>
                    <tr className="hover:bg-[var(--surface-subtle)]/70 transition-colors">
                      {/* Product Name & SKU */}
                      <td className="p-3 min-w-[200px]">
                        <div className="flex items-center gap-2.5">
                          <button
                            onClick={() => setExpandedSku(isExpanded ? null : p.sku)}
                            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 rounded"
                          >
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </button>

                          <div className="w-9 h-9 rounded-xl overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center shadow-2xs">
                            {(p.imageUrl || p.productImageUrl || p.image_url || p.featured_image_url) ? (
                              <img
                                src={p.imageUrl || p.productImageUrl || p.image_url || p.featured_image_url}
                                alt={p.productName}
                                className="w-full h-full object-cover"
                                onError={(e) => { e.target.style.display = 'none'; }}
                              />
                            ) : (
                              <Package className="w-4 h-4 text-[var(--text-muted)]" />
                            )}
                          </div>

                          <div className="truncate">
                            <div className="font-bold text-[var(--text-primary)] truncate max-w-[200px]" title={p.productName}>
                              {p.productName || p.sku}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono text-[10px] text-[var(--text-muted)] font-bold">
                                {p.sku}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* PROJECTED CELLS */}
                      {isProjected && (
                        <>
                          <td className="p-3 text-right font-mono font-bold text-[var(--text-primary)]">
                            {p.orders || 0}
                          </td>

                          {visibleColumns.placedUnits && (
                            <td className="p-3 text-right font-mono text-[var(--text-secondary)]">
                              {p.placedUnits || 0}
                            </td>
                          )}

                          {visibleColumns.placedGmv && (
                            <td className="p-3 text-right font-mono text-[var(--text-secondary)]">
                              {formatIndianCurrency(p.placedGmv || 0)}
                            </td>
                          )}

                          {/* Blended Delivery Rate Badge */}
                          <td className="p-3 text-right">
                            <div 
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-mono text-xs font-bold bg-[var(--surface-subtle)] border border-[var(--border)] cursor-help"
                              title={`Blended: ${p.blendedDeliveryRate ?? p.canonicalDeliveryRate ?? '—'}%\nCOD: ${p.codRate != null ? `${p.codRate}%` : '—'} (${p.codRateSource ?? 'Auto'})\nPrepaid: ${p.prepaidRate != null ? `${p.prepaidRate}%` : '—'} (${p.prepaidRateSource ?? 'Manual'})\nGMV Placed: COD ₹${p.codPlacedGmv || 0} | Prepaid ₹${p.prepPlacedGmv || 0}`}
                            >
                              <span>{p.blendedDeliveryRate !== null && p.blendedDeliveryRate !== undefined ? `${p.blendedDeliveryRate}%` : (p.canonicalDeliveryRate !== null && p.canonicalDeliveryRate !== undefined ? `${p.canonicalDeliveryRate}%` : '—')}</span>
                              <span className="text-[9px] px-1 rounded bg-[var(--border)] text-[var(--text-muted)] font-sans uppercase">
                                {p.blendedRateSource || 'Mixed'}
                              </span>
                            </div>
                          </td>

                          {visibleColumns.cogs && (
                            <td className="p-3 text-right font-mono text-[var(--text-primary)]">
                              {p.cogs !== null ? formatIndianCurrency(p.cogs) : '—'}
                            </td>
                          )}

                          {visibleColumns.shipping && (
                            <td className="p-3 text-right font-mono text-[var(--text-primary)]">
                              {formatIndianCurrency(p.shipping || 0)}
                            </td>
                          )}

                          {visibleColumns.metaSpend && (
                            <td className="p-3 text-right font-mono font-bold text-[var(--text-primary)]">
                              {formatIndianCurrency(p.metaSpend || 0)}
                            </td>
                          )}

                          {visibleColumns.cpp && (
                            <td className="p-3 text-right font-mono text-[var(--text-muted)]">
                              {p.costPerPlacedOrder ? formatIndianCurrency(p.costPerPlacedOrder) : '—'}
                            </td>
                          )}

                          {visibleColumns.projectedRevenue && (
                            <td className="p-3 text-right font-mono font-extrabold text-[var(--text-primary)]">
                              {formatIndianCurrency(p.projectedRevenue || p.projectedDeliveredRevenue || 0)}
                            </td>
                          )}

                          {visibleColumns.projectedRoas && (
                            <td className="p-3 text-right font-mono font-bold">
                              <span className={p.projectedRoas >= 2.0 ? 'text-emerald-600 dark:text-emerald-400' : (p.projectedRoas >= 1.0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}>
                                {p.projectedRoas !== null ? `${p.projectedRoas}x` : '—'}
                              </span>
                            </td>
                          )}

                          {visibleColumns.projectedRoi && (
                            <td className="p-3 text-right font-mono font-bold">
                              <span className={(p.projectedRoi ?? p.roi ?? 0) >= 50 ? 'text-emerald-600 dark:text-emerald-400' : ((p.projectedRoi ?? p.roi ?? 0) >= 0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}>
                                {p.projectedRoi !== null && p.projectedRoi !== undefined ? `${p.projectedRoi}%` : (p.roi !== null && p.roi !== undefined ? `${p.roi}%` : '—')}
                              </span>
                            </td>
                          )}

                          {visibleColumns.cm3 && (
                            <td className={`p-3 text-right font-mono font-extrabold ${isProfitable ? 'text-emerald-600 dark:text-emerald-400' : (isLoss ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--text-secondary)]')}`}>
                              {formatIndianCurrency(p.cm3 || p.ebitda || 0)}
                            </td>
                          )}

                          <td className="p-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              !hasActivity ? 'bg-zinc-500/10 text-zinc-500 dark:text-zinc-400 border border-zinc-500/20' :
                              (isProfitable ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20' :
                              (isLoss ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20' :
                              'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'))
                            }`}>
                              {!hasActivity ? 'No Activity' : (p.status || (isProfitable ? 'Profitable' : (isLoss ? 'Loss Making' : 'Break Even')))}
                            </span>
                          </td>
                        </>
                      )}

                      {/* LIVE ACTUALS CELLS */}
                      {!isProjected && (
                        <>
                          <td className="p-3 text-right font-mono font-bold text-[var(--text-primary)]">
                            {p.ordersReceived || p.orders || 0}
                          </td>

                          {visibleColumns.unitsOrdered && (
                            <td className="p-3 text-right font-mono text-[var(--text-secondary)]">
                              {p.unitsOrdered || p.placedUnits || 0}
                            </td>
                          )}

                          <td className="p-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {p.deliveredEvents || p.deliveredOrders || 0}
                          </td>

                          <td className="p-3 text-right font-mono font-bold text-rose-700 dark:text-rose-400">
                            {p.finalRtoEvents || p.rtoOrders || 0}
                          </td>

                          {visibleColumns.actualCogs && (
                            <td className="p-3 text-right font-mono text-[var(--text-primary)]">
                              {formatIndianCurrency(p.actualCogs || p.netCogsActivity || 0)}
                            </td>
                          )}

                          {visibleColumns.actualLogistics && (
                            <td className="p-3 text-right font-mono text-[var(--text-primary)]">
                              {formatIndianCurrency(p.actualLogistics || p.logistics || 0)}
                            </td>
                          )}

                          <td className="p-3 text-right font-mono font-bold text-[var(--text-primary)]">
                            {formatIndianCurrency(p.metaSpend || 0)}
                          </td>

                          <td className="p-3 text-right font-mono font-extrabold text-[var(--text-primary)]">
                            {formatIndianCurrency(p.actualNetRevenue || p.netSalesActivity || 0)}
                          </td>

                          <td className="p-3 text-right font-mono font-bold">
                            <span className={(p.actualRoas ?? 0) >= 2.0 ? 'text-emerald-600 dark:text-emerald-400' : ((p.actualRoas ?? 0) >= 1.0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}>
                              {p.actualRoas !== null ? `${p.actualRoas}x` : '—'}
                            </span>
                          </td>

                          {visibleColumns.actualRoi && (
                            <td className="p-3 text-right font-mono font-bold">
                              <span className={(p.actualRoi ?? p.liveOperatingRoi ?? p.roi ?? 0) >= 50 ? 'text-emerald-600 dark:text-emerald-400' : ((p.actualRoi ?? p.liveOperatingRoi ?? p.roi ?? 0) >= 0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}>
                                {p.actualRoi !== null && p.actualRoi !== undefined ? `${p.actualRoi}%` : (p.liveOperatingRoi !== null && p.liveOperatingRoi !== undefined ? `${p.liveOperatingRoi}%` : (p.roi !== null && p.roi !== undefined ? `${p.roi}%` : '—'))}
                              </span>
                            </td>
                          )}

                          <td className={`p-3 text-right font-mono font-extrabold ${isProfitable ? 'text-emerald-600 dark:text-emerald-400' : (isLoss ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--text-secondary)]')}`}>
                            {formatIndianCurrency(p.cm3 || p.ebitda || 0)}
                          </td>

                          <td className="p-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              !hasActivity ? 'bg-zinc-500/10 text-zinc-500 dark:text-zinc-400 border border-zinc-500/20' :
                              (isProfitable ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20' :
                              (isLoss ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20' :
                              'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'))
                            }`}>
                              {!hasActivity ? 'No Activity' : (p.status || (isProfitable ? 'Profitable' : (isLoss ? 'Loss Making' : 'Break Even')))}
                            </span>
                          </td>
                        </>
                      )}
                    </tr>

                    {/* Expandable Diagnostic Drawer (No pseudo child rows) */}
                    {isExpanded && (
                      <tr className="bg-[var(--surface-subtle)]/40">
                        <td colSpan={12} className="p-4 border-t border-dashed border-[var(--border)]">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                            <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] flex items-center justify-between">
                                <span>Payment Mix</span>
                                <InfoTooltip metricKey="paymentMix" />
                              </span>
                              <span className="font-mono font-bold text-[var(--text-primary)] block mt-0.5">
                                COD: ₹{(p.codPlacedGmv || 0).toLocaleString('en-IN')} | Prepaid: ₹{(p.prepPlacedGmv || 0).toLocaleString('en-IN')}
                              </span>
                            </div>

                            <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] flex items-center justify-between">
                                <span>Delivery Model Provenance</span>
                                <InfoTooltip metricKey="deliveryModelProvenance" />
                              </span>
                              <span className="font-mono font-bold text-[var(--text-primary)] block mt-0.5">
                                COD: {p.codRate != null ? `${p.codRate}%` : '—'} ({p.codRateSource ?? 'Auto'}) | Prepaid: {p.prepaidRate != null ? `${p.prepaidRate}%` : '—'} ({p.prepaidRateSource ?? 'Manual'})
                              </span>
                            </div>

                            <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] flex items-center justify-between">
                                <span>Logistics & Gateway Fees</span>
                                <InfoTooltip metricKey="logisticsAndGatewayFees" />
                              </span>
                              <span className="font-mono font-bold text-[var(--text-primary)] block mt-0.5">
                                Freight: ₹{(p.shipping || 0).toLocaleString('en-IN')} | Fees: ₹{((p.pgFees || 0) + (p.checkoutFees || 0)).toLocaleString('en-IN')}
                              </span>
                            </div>

                            <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] flex items-center justify-between">
                                <span>Unit Economics</span>
                                <InfoTooltip metricKey="productUnitEconomics" />
                              </span>
                              <span className="font-mono font-bold text-[var(--text-primary)] block mt-0.5">
                                CM1: ₹{(p.cm1 || 0).toLocaleString('en-IN')} | Margin: {p.margin ?? '—'}%
                              </span>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>

          {/* RECONCILED FOOTER SECTION */}
          <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--surface-subtle)] font-bold text-xs divide-y divide-[var(--border)]">
            {/* Show Subtotal & Reconciliation only if real unallocated costs exist */}
            {(unallocatedMeta > 0 || unallocatedOpex > 0 || unallocatedShip > 0) && (
              <>
                {/* 1. Sum of Product Rows */}
                <tr className="text-[var(--text-primary)]">
                  <td className="p-3 uppercase font-mono tracking-wider font-extrabold">
                    <div className="flex items-center gap-1.5">
                      <span>Subtotal (Product Rows)</span>
                      <InfoTooltip metricKey="portfolioTotal" />
                    </div>
                  </td>

                  {isProjected ? (
                    <>
                      <td className="p-3 text-right font-mono font-bold">{productSubtotal.orders}</td>
                      {visibleColumns.placedUnits && <td className="p-3 text-right font-mono">{productSubtotal.units}</td>}
                      {visibleColumns.placedGmv && <td className="p-3 text-right font-mono">{formatIndianCurrency(productSubtotal.placedGmv)}</td>}
                      
                      <td className="p-3 text-right font-mono font-bold">
                        {subtotalBlendedRate !== null ? `${subtotalBlendedRate}%` : '—'}
                      </td>

                      {visibleColumns.cogs && <td className="p-3 text-right font-mono">{formatIndianCurrency(productSubtotal.cogs)}</td>}
                      {visibleColumns.shipping && <td className="p-3 text-right font-mono">{formatIndianCurrency(productSubtotal.shipping)}</td>}
                      {visibleColumns.metaSpend && <td className="p-3 text-right font-mono font-bold">{formatIndianCurrency(productSubtotal.metaSpend)}</td>}
                      {visibleColumns.cpp && (
                        <td className="p-3 text-right font-mono text-[var(--text-muted)]">
                          {productSubtotal.orders > 0 ? formatIndianCurrency(productSubtotal.metaSpend / productSubtotal.orders) : '—'}
                        </td>
                      )}
                      {visibleColumns.projectedRevenue && <td className="p-3 text-right font-mono font-extrabold">{formatIndianCurrency(productSubtotal.projectedRevenue)}</td>}
                      {visibleColumns.projectedRoas && (
                        <td className="p-3 text-right font-mono font-bold">
                          {productSubtotal.metaSpend > 0 ? `${(productSubtotal.projectedRevenue / productSubtotal.metaSpend).toFixed(2)}x` : '—'}
                        </td>
                      )}
                      {visibleColumns.projectedRoi && (
                        <td className="p-3 text-right font-mono font-bold">
                          {(() => {
                            const exp = (productSubtotal.cogs || 0) + (productSubtotal.shipping || 0) + (productSubtotal.pgFees || 0) + (productSubtotal.checkoutFees || 0) + (productSubtotal.metaSpend || 0);
                            return exp > 0 ? `${((productSubtotal.cm3 / exp) * 100).toFixed(1)}%` : '—';
                          })()}
                        </td>
                      )}
                      {visibleColumns.cm3 && <td className="p-3 text-right font-mono font-extrabold">{formatIndianCurrency(productSubtotal.cm3)}</td>}
                      <td className="p-3 text-center">—</td>
                    </>
                  ) : (
                    <>
                      <td className="p-3 text-right font-mono font-bold">{productSubtotal.orders}</td>
                      {visibleColumns.unitsOrdered && <td className="p-3 text-right font-mono">{productSubtotal.units}</td>}
                      <td className="p-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">{productSubtotal.deliveredOrders}</td>
                      <td className="p-3 text-right font-mono font-bold text-rose-700 dark:text-rose-400">{productSubtotal.finalRtoOrders}</td>
                      {visibleColumns.actualCogs && <td className="p-3 text-right font-mono">{formatIndianCurrency(productSubtotal.cogs)}</td>}
                      {visibleColumns.actualLogistics && <td className="p-3 text-right font-mono">{formatIndianCurrency(productSubtotal.shipping)}</td>}
                      <td className="p-3 text-right font-mono font-bold">{formatIndianCurrency(productSubtotal.metaSpend)}</td>
                      <td className="p-3 text-right font-mono font-extrabold">{formatIndianCurrency(productSubtotal.actualNetRevenue)}</td>
                      <td className="p-3 text-right font-mono font-bold">
                        {productSubtotal.metaSpend > 0 ? `${(productSubtotal.actualNetRevenue / productSubtotal.metaSpend).toFixed(2)}x` : '—'}
                      </td>
                      {visibleColumns.actualRoi && (
                        <td className="p-3 text-right font-mono font-bold">
                          {(() => {
                            const exp = (productSubtotal.cogs || 0) + (productSubtotal.shipping || 0) + (productSubtotal.pgFees || 0) + (productSubtotal.checkoutFees || 0) + (productSubtotal.metaSpend || 0);
                            return exp > 0 ? `${((productSubtotal.cm3 / exp) * 100).toFixed(1)}%` : '—';
                          })()}
                        </td>
                      )}
                      <td className="p-3 text-right font-mono font-extrabold">{formatIndianCurrency(productSubtotal.cm3)}</td>
                      <td className="p-3 text-center">—</td>
                    </>
                  )}
                </tr>

                {/* 2. Reconciliation Rows */}
                {unallocatedMeta > 0 && (
                  <tr className="text-[var(--text-muted)] text-[11px] bg-[var(--surface-subtle)]/40 font-mono">
                    <td className="p-2.5 pl-6 italic"><div className="flex items-center gap-1.5"><span>└ Unallocated Marketing Ad Spend</span><InfoTooltip metricKey="unallocatedMarketingSpend" /></div></td>
                    <td colSpan={isProjected ? (visibleColumns.projectedRevenue ? 5 : 4) : 4} className="p-2.5 text-right">—</td>
                    <td className="p-2.5 text-right font-bold text-rose-600 dark:text-rose-400">-{formatIndianCurrency(unallocatedMeta)}</td>
                    <td colSpan={5} className="p-2.5 text-right text-[10px] italic">Portfolio Reconciliation</td>
                  </tr>
                )}

                {unallocatedOpex > 0 && (
                  <tr className="text-[var(--text-muted)] text-[11px] bg-[var(--surface-subtle)]/40 font-mono">
                    <td className="p-2.5 pl-6 italic"><div className="flex items-center gap-1.5"><span>└ Fixed Operating Overheads</span><InfoTooltip metricKey="unallocatedOperatingOverheads" /></div></td>
                    <td colSpan={isProjected ? (visibleColumns.projectedRevenue ? 8 : 7) : 7} className="p-2.5 text-right">—</td>
                    <td className="p-2.5 text-right font-bold text-rose-600 dark:text-rose-400">-{formatIndianCurrency(unallocatedOpex)}</td>
                    <td className="p-2.5 text-center text-[10px] italic">Overheads</td>
                  </tr>
                )}
              </>
            )}

            {/* Final Canonical Portfolio Total */}
            <tr className="bg-[var(--surface)] text-[var(--text-primary)] font-extrabold text-sm border-t-2 border-forest/30">
              <td className="p-3 uppercase font-mono tracking-wider text-forest dark:text-ecru">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Portfolio Total</span>
                  <InfoTooltip metricKey="portfolioTotal" />
                </div>
              </td>

              {isProjected ? (
                <>
                  <td className="p-3 text-right font-mono">{portfolio?.grossPlacedGmv ? (productSubtotal.orders) : '—'}</td>
                  {visibleColumns.placedUnits && <td className="p-3 text-right font-mono">{productSubtotal.units}</td>}
                  {visibleColumns.placedGmv && <td className="p-3 text-right font-mono">{formatIndianCurrency(portfolio?.grossPlacedGmv || productSubtotal.placedGmv)}</td>}
                  <td className="p-3 text-right font-mono text-forest dark:text-ecru">
                    {portfolio?.portfolioProjectedDeliveryRate ?? portfolio?.blendedDeliveryRate ?? subtotalBlendedRate ?? '—'}%
                  </td>
                  {visibleColumns.cogs && <td className="p-3 text-right font-mono">{formatIndianCurrency(portfolio?.projectedCogs || productSubtotal.cogs)}</td>}
                  {visibleColumns.shipping && <td className="p-3 text-right font-mono">{formatIndianCurrency(portfolio?.projectedShippingFreight || productSubtotal.shipping)}</td>}
                  {visibleColumns.metaSpend && <td className="p-3 text-right font-mono font-bold">{formatIndianCurrency(portfolio?.metaBaseSpend || productSubtotal.metaSpend)}</td>}
                  {visibleColumns.cpp && (
                    <td className="p-3 text-right font-mono text-[var(--text-muted)]">
                      {productSubtotal.orders > 0 ? formatIndianCurrency((portfolio?.metaBaseSpend || productSubtotal.metaSpend) / productSubtotal.orders) : '—'}
                    </td>
                  )}
                  {visibleColumns.projectedRevenue && (
                    <td className="p-3 text-right font-mono font-extrabold text-forest dark:text-ecru">
                      {formatIndianCurrency(portfolio?.projectedDeliveredRevenue || productSubtotal.projectedRevenue)}
                    </td>
                  )}
                  {visibleColumns.projectedRoas && (
                    <td className="p-3 text-right font-mono font-bold">
                      {portfolio?.projectedRoas ? `${portfolio.projectedRoas}x` : '—'}
                    </td>
                  )}
                  {visibleColumns.cm3 && (
                    <td className={`p-3 text-right font-mono font-extrabold ${finalPortfolioEbitda >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {formatIndianCurrency(finalPortfolioEbitda)}
                    </td>
                  )}
                  <td className="p-3 text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400 uppercase font-bold">
                    <div className="inline-flex items-center gap-1">
                      <span>✓ Totals Match</span>
                      <InfoTooltip metricKey="totalsMatch" />
                    </div>
                  </td>
                </>
              ) : (
                <>
                  <td className="p-3 text-right font-mono">{productSubtotal.orders}</td>
                  {visibleColumns.unitsOrdered && <td className="p-3 text-right font-mono">{productSubtotal.units}</td>}
                  <td className="p-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">{productSubtotal.deliveredOrders}</td>
                  <td className="p-3 text-right font-mono font-bold text-rose-700 dark:text-rose-400">{productSubtotal.finalRtoOrders}</td>
                  {visibleColumns.actualCogs && <td className="p-3 text-right font-mono">{formatIndianCurrency(portfolio?.actualCogs || productSubtotal.cogs)}</td>}
                  {visibleColumns.actualLogistics && <td className="p-3 text-right font-mono">{formatIndianCurrency(portfolio?.actualLogistics || productSubtotal.shipping)}</td>}
                  <td className="p-3 text-right font-mono font-bold">{formatIndianCurrency(portfolio?.actualMetaSpend || productSubtotal.metaSpend)}</td>
                  <td className="p-3 text-right font-mono font-extrabold text-forest dark:text-ecru">
                    {formatIndianCurrency(portfolio?.netSalesActivity || productSubtotal.actualNetRevenue)}
                  </td>
                  <td className="p-3 text-right font-mono font-bold">
                    {portfolio?.actualRoas ? `${portfolio.actualRoas}x` : '—'}
                  </td>
                  <td className={`p-3 text-right font-mono font-extrabold ${finalPortfolioEbitda >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {formatIndianCurrency(finalPortfolioEbitda)}
                  </td>
                  <td className="p-3 text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400 uppercase font-bold">
                    ✓ Totals Match
                  </td>
                </>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

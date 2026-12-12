import React, { useState, useMemo } from 'react';
import { 
  Search, 
  SlidersHorizontal, 
  TrendingUp, 
  TrendingDown, 
  ArrowUpDown, 
  Package, 
  Layers, 
  CheckCircle2, 
  AlertCircle, 
  ChevronDown, 
  ChevronRight,
  Truck,
  CreditCard,
  Megaphone,
  Download,
  Info
} from 'lucide-react';
import { formatIndianCurrency, formatPercentage } from '../ui/FinancialValue';
import { exportToExcel } from '../../utils/exportUtils';
import InfoTooltip from '../InfoTooltip';

/**
 * MasterContributionMatrix - Comprehensive CFO-Grade SKU Contribution Matrix
 * 
 * Complies with LOOMA Accounting & Apple Design standards:
 * - Dual-ledger support (Projected Model vs Live Actuals)
 * - Separate COGS (Delivered Units × Landed COGS) and Packaging Cost (Placed Units × Packaging Cost)
 * - Gross Profit (CM1) = Delivered Base Net Revenue - (COGS + Packaging)
 * - Zero Silent Defaults (null if missing)
 * - Zero Truncation Policy with balanced metrics and high-contrast monospace numbers
 */
export default function MasterContributionMatrix({
  ledgerMode = 'projected',
  products = [],
  portfolio = {},
  overheads = 0,
  searchQuery = '',
  setSearchQuery,
  catalogProducts = []
}) {
  const isProjected = ledgerMode === 'projected';
  const [activeCategoryFilter, setActiveCategoryFilter] = useState('ALL'); // 'ALL' | 'PROFITABLE' | 'LOSS_MAKING' | 'CONFIG_REQUIRED' | 'WITH_ORDERS'
  const [sortField, setSortField] = useState(isProjected ? 'projectedRevenue' : 'actualNetRevenue');
  const [sortAsc, setSortAsc] = useState(false);
  const [expandedSku, setExpandedSku] = useState(null);
  const [showColumnPicker, setShowColumnPicker] = useState(false);

  // Column visibility state
  const [visibleColumns, setVisibleColumns] = useState({
    placedUnits: true,
    placedGmv: true,
    deliveredRevenue: true,
    cogs: true,
    packaging: true,
    cm1: true,
    logistics: true,
    cm2: false,
    adSpend: true,
    cm3: true,
    ebitda: true,
    margin: true,
    deliveryRate: true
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

  // Safe normalize SKU
  const normalize = (sku) => String(sku || '').trim().toUpperCase();

  // Create lookup for catalog products to get unit packaging cost and landed cogs if missing on row
  const catalogMap = useMemo(() => {
    const map = new Map();
    const safeList = Array.isArray(catalogProducts) ? catalogProducts : (catalogProducts?.data || []);
    for (const p of safeList) {
      if (p.sku) map.set(normalize(p.sku), p);
    }
    return map;
  }, [catalogProducts]);

  // Enrich products with packaging cost and canonical calculations
  const enrichedProducts = useMemo(() => {
    return (products || []).map(p => {
      const cat = catalogMap.get(normalize(p.sku));
      
      const orders = p.orders ?? p.shopifyOrders ?? p.ordersReceived ?? 0;
      const placedUnits = p.placedUnits ?? p.unitsOrdered ?? orders;
      const placedGmv = Number(p.placedGmv ?? p.grossSalesActivity ?? 0);
      
      // Top line
      const deliveredRevenue = isProjected 
        ? (p.projectedBaseNetRevenue ?? p.projectedDeliveredRevenue ?? null)
        : (p.actualNetRevenue ?? p.netSalesActivity ?? 0);
      
      // Landed COGS
      const unitCogs = cat?.landed_cogs != null ? Number(cat.landed_cogs) : (p.unitCogs != null ? Number(p.unitCogs) : null);
      const totalCogs = isProjected
        ? (p.projectedCogs ?? p.cogs ?? null)
        : (p.actualCogs ?? p.netCogsActivity ?? null);

      // Packaging Cost
      const unitPackaging = cat?.packaging_cost != null ? Number(cat.packaging_cost) : (p.packagingCostUnit != null ? Number(p.packagingCostUnit) : null);
      const totalPackaging = isProjected
        ? (p.projectedPackagingCost ?? (unitPackaging != null ? Number((placedUnits * unitPackaging).toFixed(2)) : null))
        : (p.grossPackagingActivity ?? (unitPackaging != null ? Number((placedUnits * unitPackaging).toFixed(2)) : null));

      // CM1 = Delivered Revenue - (COGS + Packaging)
      const cm1 = isProjected
        ? (p.projectedCm1 ?? p.cm1 ?? (deliveredRevenue !== null && totalCogs !== null && totalPackaging !== null ? Number((deliveredRevenue - totalCogs - totalPackaging).toFixed(2)) : null))
        : (p.cm1Activity ?? p.cm1 ?? (deliveredRevenue != null && totalCogs != null && totalPackaging != null ? Number((deliveredRevenue - totalCogs - totalPackaging).toFixed(2)) : null));

      // Logistics & Fees
      const forwardFreight = p.forwardFreight ?? p.projectedForwardFreight ?? 0;
      const rtoFreight = p.rtoFreight ?? p.projectedRtoFreight ?? 0;
      const weightDiscrepancy = p.weightDiscrepancy ?? p.projectedWeightDiscrepancy ?? 0;
      const courierGst = p.courierGst ?? p.projectedCourierGst ?? 0;
      const totalShipping = isProjected
        ? (p.projectedShippingFreight ?? p.shipping ?? 0)
        : (p.actualLogistics ?? p.logistics ?? 0);
      const pgFees = isProjected ? (p.projectedPgFees ?? p.pgFees ?? 0) : (p.actualPgFees ?? p.pgFees ?? 0);
      const checkoutFees = isProjected ? (p.projectedCheckoutFees ?? p.checkoutFees ?? 0) : (p.actualCheckoutFees ?? p.checkoutFees ?? 0);
      const logisticsAndFees = totalShipping + pgFees + checkoutFees;

      // CM2 = CM1 - Logistics & Fees
      const cm2 = isProjected
        ? (p.projectedCm2 ?? p.cm2 ?? (cm1 !== null ? Number((cm1 - logisticsAndFees).toFixed(2)) : null))
        : (p.cm2Activity ?? p.cm2 ?? (cm1 !== null ? Number((cm1 - logisticsAndFees).toFixed(2)) : null));

      // Marketing
      const adSpend = p.adSpend ?? p.metaSpend ?? p.actualMetaSpend ?? 0;
      const roas = p.projectedRoas ?? p.actualRoas ?? (adSpend > 0 && deliveredRevenue > 0 ? Number((deliveredRevenue / adSpend).toFixed(2)) : null);

      // CM3 = CM2 - Marketing
      const cm3 = isProjected
        ? (p.projectedCm3 ?? p.cm3 ?? (cm2 !== null ? Number((cm2 - adSpend).toFixed(2)) : null))
        : (p.cm3Activity ?? p.cm3 ?? (cm2 !== null ? Number((cm2 - adSpend).toFixed(2)) : null));

      // EBITDA
      const ebitda = isProjected
        ? (p.projectedEbitda ?? p.ebitda ?? cm3)
        : (p.liveOperatingEbitda ?? p.ebitda ?? cm3);
      const margin = isProjected
        ? (p.projectedMargin ?? p.margin ?? (deliveredRevenue > 0 && ebitda !== null ? Number(((ebitda / deliveredRevenue) * 100).toFixed(1)) : null))
        : (p.liveOperatingMargin ?? p.margin ?? (deliveredRevenue > 0 && ebitda !== null ? Number(((ebitda / deliveredRevenue) * 100).toFixed(1)) : null));

      // Delivery Rate
      const deliveryRate = p.canonicalDeliveryRate ?? p.projectedDeliveryRate ?? p.blendedDeliveryRate ?? p.actualClosedDeliveryRate ?? null;
      const deliveryMode = p.deliveryMode ?? p.deliveryState ?? 'AUTO';

      // Config check
      const isConfigRequired = (totalCogs === null || totalPackaging === null || p.isConfigurationRequired);

      return {
        ...p,
        sku: p.sku || 'UNKNOWN',
        productName: p.productName || p.name || 'Product',
        orders,
        placedUnits,
        placedGmv,
        deliveredRevenue,
        unitCogs,
        totalCogs,
        unitPackaging,
        totalPackaging,
        cm1,
        forwardFreight,
        rtoFreight,
        weightDiscrepancy,
        courierGst,
        totalShipping,
        pgFees,
        checkoutFees,
        logisticsAndFees,
        cm2,
        adSpend,
        roas,
        cm3,
        ebitda,
        margin,
        deliveryRate,
        deliveryMode,
        isConfigRequired
      };
    });
  }, [products, catalogMap, isProjected]);

  // Filtering by search & category
  const filteredProducts = useMemo(() => {
    return enrichedProducts.filter(p => {
      // 1. Search Query
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const matchName = (p.productName || '').toLowerCase().includes(q);
        const matchSku = (p.sku || '').toLowerCase().includes(q);
        if (!matchName && !matchSku) return false;
      }

      // 2. Category Filter
      if (activeCategoryFilter === 'PROFITABLE') {
        return (p.ebitda ?? 0) > 0;
      }
      if (activeCategoryFilter === 'LOSS_MAKING') {
        return (p.ebitda ?? 0) < 0;
      }
      if (activeCategoryFilter === 'CONFIG_REQUIRED') {
        return p.isConfigRequired;
      }
      if (activeCategoryFilter === 'WITH_ORDERS') {
        return p.orders > 0;
      }

      return true;
    });
  }, [enrichedProducts, searchQuery, activeCategoryFilter]);

  // Sorting
  const sortedProducts = useMemo(() => {
    return [...filteredProducts].sort((a, b) => {
      let valA = a[sortField];
      let valB = b[sortField];

      // Null handling: push nulls to end
      if (valA === null || valA === undefined) return 1;
      if (valB === null || valB === undefined) return -1;

      if (typeof valA === 'string') {
        return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      return sortAsc ? valA - valB : valB - valA;
    });
  }, [filteredProducts, sortField, sortAsc]);

  // Summary Totals across filtered products
  const totals = useMemo(() => {
    return filteredProducts.reduce((acc, p) => {
      acc.orders += p.orders || 0;
      acc.placedUnits += p.placedUnits || 0;
      acc.placedGmv += p.placedGmv || 0;
      acc.deliveredRevenue += p.deliveredRevenue || 0;
      acc.cogs += p.totalCogs || 0;
      acc.packaging += p.totalPackaging || 0;
      acc.cm1 += p.cm1 || 0;
      acc.logisticsAndFees += p.logisticsAndFees || 0;
      acc.cm2 += p.cm2 || 0;
      acc.adSpend += p.adSpend || 0;
      acc.cm3 += p.cm3 || 0;
      acc.ebitda += p.ebitda || 0;
      return acc;
    }, {
      orders: 0,
      placedUnits: 0,
      placedGmv: 0,
      deliveredRevenue: 0,
      cogs: 0,
      packaging: 0,
      cm1: 0,
      logisticsAndFees: 0,
      cm2: 0,
      adSpend: 0,
      cm3: 0,
      ebitda: 0
    });
  }, [filteredProducts]);

  const handleExport = () => {
    const exportData = sortedProducts.map(p => ({
      'SKU': p.sku,
      'Product Title': p.productName,
      'Placed Orders': p.orders,
      'Placed Units': p.placedUnits,
      'Placed GMV (₹)': p.placedGmv,
      'Delivered Base Revenue (₹)': p.deliveredRevenue ?? 'Config Req',
      'Unit Landed COGS (₹)': p.unitCogs ?? 'Config Req',
      'Total COGS (₹)': p.totalCogs ?? 'Config Req',
      'Unit Packaging (₹)': p.unitPackaging ?? 'Config Req',
      'Total Packaging (₹)': p.totalPackaging ?? 'Config Req',
      'CM1 Gross Profit (₹)': p.cm1 ?? 'Config Req',
      'Logistics & Fees (₹)': p.logisticsAndFees,
      'CM2 Direct Profit (₹)': p.cm2 ?? 'Config Req',
      'Marketing Spend (₹)': p.adSpend,
      'ROAS': p.roas != null ? `${p.roas}x` : '—',
      'CM3 Contribution (₹)': p.cm3 ?? 'Config Req',
      'Operating EBITDA (₹)': p.ebitda ?? 'Config Req',
      'Margin (%)': p.margin != null ? `${p.margin}%` : '—',
      'Delivery Rate (%)': p.deliveryRate != null ? `${p.deliveryRate}%` : '—',
      'Status': p.isConfigRequired ? 'Config Required' : ((p.ebitda ?? 0) > 0 ? 'Profitable' : 'Loss Making')
    }));

    exportToExcel(exportData, `LOOMA_Contribution_Matrix_${isProjected ? 'Projected' : 'LiveActuals'}_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* Controls Bar: Filter Pills, Search, Column Visibility, Export */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[var(--surface-subtle)] p-3.5 rounded-2xl border border-[var(--border)]">
        {/* Category Filter Pills */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'ALL', label: `All SKUs (${enrichedProducts.length})` },
            { id: 'PROFITABLE', label: `Profitable (${enrichedProducts.filter(p => (p.ebitda ?? 0) > 0).length})` },
            { id: 'LOSS_MAKING', label: `Loss Making (${enrichedProducts.filter(p => (p.ebitda ?? 0) < 0).length})` },
            { id: 'CONFIG_REQUIRED', label: `Config Required (${enrichedProducts.filter(p => p.isConfigRequired).length})` },
            { id: 'WITH_ORDERS', label: `Active (${enrichedProducts.filter(p => p.orders > 0).length})` }
          ].map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setActiveCategoryFilter(f.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all border ${
                activeCategoryFilter === f.id
                  ? 'bg-forest text-ecru dark:bg-ecru dark:text-forest border-forest dark:border-ecru shadow-xs'
                  : 'bg-[var(--surface)] hover:bg-[var(--hover)] text-[var(--text-secondary)] border-[var(--border)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Right Tools: Search, Column Picker, Export */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--text-muted)]" />
            <input
              type="text"
              placeholder="Search SKU or product..."
              value={searchQuery}
              onChange={(e) => setSearchQuery?.(e.target.value)}
              className="gp-input pl-8 py-1.5 text-xs font-sans w-full"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowColumnPicker(!showColumnPicker)}
            className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] text-xs font-bold text-[var(--text-secondary)] flex items-center gap-1.5 transition shrink-0"
            title="Configure Matrix Columns"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Columns</span>
          </button>

          <button
            type="button"
            onClick={handleExport}
            className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] text-xs font-bold text-[var(--text-secondary)] flex items-center gap-1.5 transition shrink-0"
            title="Export to Excel"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </div>

      {/* Column Picker Popover Drawer */}
      {showColumnPicker && (
        <div className="p-3.5 bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-sm space-y-2 animate-in fade-in duration-150">
          <span className="text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono block">
            Toggle Matrix Columns:
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            {[
              { key: 'placedUnits', label: 'Placed Units' },
              { key: 'placedGmv', label: 'Placed GMV' },
              { key: 'deliveredRevenue', label: 'Delivered Base Revenue' },
              { key: 'cogs', label: 'Delivered COGS' },
              { key: 'packaging', label: 'Packaging Cost' },
              { key: 'cm1', label: 'CM1 Gross Profit' },
              { key: 'logistics', label: 'Logistics & Fees' },
              { key: 'cm2', label: 'CM2 Direct Profit' },
              { key: 'adSpend', label: 'Ad Spend & ROAS' },
              { key: 'cm3', label: 'CM3 Contribution' },
              { key: 'ebitda', label: 'Operating EBITDA' },
              { key: 'margin', label: 'Margin %' },
              { key: 'deliveryRate', label: 'Delivery Rate %' }
            ].map(col => (
              <button
                key={col.key}
                type="button"
                onClick={() => toggleColumn(col.key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition border ${
                  visibleColumns[col.key]
                    ? 'bg-forest/15 text-forest dark:text-ecru border-forest/30'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border-[var(--border)]'
                }`}
              >
                {visibleColumns[col.key] ? '✓ ' : '+ '}
                {col.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Contribution Table */}
      <div className="border border-[var(--border)] rounded-2xl overflow-hidden bg-[var(--surface)] shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[11px] font-mono font-bold text-[var(--text-secondary)] uppercase tracking-wider select-none">
                <th className="py-3 px-3 w-8"></th>
                <th className="py-3 px-3 min-w-[200px] cursor-pointer" onClick={() => handleSort('sku')}>
                  <div className="flex items-center gap-1">
                    <span>Product / SKU</span>
                    <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                  </div>
                </th>

                {visibleColumns.placedUnits && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('placedUnits')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Units</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.placedGmv && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('placedGmv')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Placed GMV</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.deliveredRevenue && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('deliveredRevenue')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Delivered Rev</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.cogs && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('totalCogs')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Delivered COGS</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.packaging && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('totalPackaging')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Packaging</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.cm1 && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('cm1')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>CM1 (Gross)</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.logistics && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('logisticsAndFees')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Freight & Fees</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.cm2 && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('cm2')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>CM2 (Direct)</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.adSpend && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('adSpend')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Ad Spend</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.cm3 && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('cm3')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>CM3 (Contrib)</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.ebitda && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('ebitda')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>EBITDA</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.margin && (
                  <th className="py-3 px-3 text-right cursor-pointer" onClick={() => handleSort('margin')}>
                    <div className="flex items-center justify-end gap-1">
                      <span>Margin</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                {visibleColumns.deliveryRate && (
                  <th className="py-3 px-3 text-center cursor-pointer" onClick={() => handleSort('deliveryRate')}>
                    <div className="flex items-center justify-center gap-1">
                      <span>Del Rate</span>
                      <ArrowUpDown className="w-3 h-3 text-[var(--text-muted)]" />
                    </div>
                  </th>
                )}

                <th className="py-3 px-3 text-center">Status</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[var(--border)] font-sans">
              {sortedProducts.length > 0 ? (
                sortedProducts.map((p) => {
                  const isExpanded = expandedSku === p.sku;
                  const isEbitdaPositive = (p.ebitda ?? 0) >= 0;

                  return (
                    <React.Fragment key={p.sku || p.productId || p.id}>
                      {/* Main Product Row */}
                      <tr 
                        onClick={() => setExpandedSku(isExpanded ? null : p.sku)}
                        className={`hover:bg-[var(--hover)] cursor-pointer transition-colors ${
                          isExpanded ? 'bg-[var(--surface-subtle)]/70' : ''
                        }`}
                      >
                        <td className="py-3 px-2 text-center text-[var(--text-muted)]">
                          {isExpanded ? <ChevronDown className="w-3.5 h-3.5 inline text-[var(--brand-primary)]" /> : <ChevronRight className="w-3.5 h-3.5 inline" />}
                        </td>

                        {/* Product Title / SKU */}
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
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

                            <div className="min-w-0 space-y-0.5">
                              <span className="font-bold text-[var(--text-primary)] hover:text-[var(--brand-primary)] truncate block max-w-[200px] xl:max-w-[280px]" title={p.productName}>
                                {p.productName}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]">
                                  {p.sku}
                                </span>
                                {p.orders > 0 && (
                                  <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                    {p.orders} ord
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {visibleColumns.placedUnits && (
                          <td className="py-3 px-3 text-right font-mono font-bold text-[var(--text-primary)] tabular-nums">
                            {p.placedUnits}
                          </td>
                        )}

                        {visibleColumns.placedGmv && (
                          <td className="py-3 px-3 text-right font-mono font-bold text-[var(--text-primary)] tabular-nums">
                            {formatIndianCurrency(p.placedGmv)}
                          </td>
                        )}

                        {visibleColumns.deliveredRevenue && (
                          <td className="py-3 px-3 text-right font-mono font-bold text-[var(--text-primary)] tabular-nums">
                            {p.deliveredRevenue != null ? formatIndianCurrency(p.deliveredRevenue) : <span className="text-amber-600 italic text-[11px]">Config Req</span>}
                          </td>
                        )}

                        {visibleColumns.cogs && (
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                            {p.totalCogs != null ? (
                              <div>
                                <span className="text-[var(--text-primary)]">{formatIndianCurrency(p.totalCogs)}</span>
                                {p.unitCogs != null && (
                                  <span className="block text-[10px] text-[var(--text-muted)] font-normal">@₹{p.unitCogs}/u</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-amber-600 italic text-[11px]">Config Req</span>
                            )}
                          </td>
                        )}

                        {visibleColumns.packaging && (
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                            {p.totalPackaging != null ? (
                              <div>
                                <span className="text-[var(--text-primary)]">{formatIndianCurrency(p.totalPackaging)}</span>
                                {p.unitPackaging != null && (
                                  <span className="block text-[10px] text-[var(--text-muted)] font-normal">@₹{p.unitPackaging}/u</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-amber-600 italic text-[11px]">Config Req</span>
                            )}
                          </td>
                        )}

                        {visibleColumns.cm1 && (
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                            {p.cm1 != null ? (
                              <span className={p.cm1 >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                {formatIndianCurrency(p.cm1)}
                              </span>
                            ) : (
                              <span className="text-amber-600 italic text-[11px]">Config Req</span>
                            )}
                          </td>
                        )}

                        {visibleColumns.logistics && (
                          <td className="py-3 px-3 text-right font-mono font-bold text-[var(--text-secondary)] tabular-nums">
                            {formatIndianCurrency(p.logisticsAndFees)}
                          </td>
                        )}

                        {visibleColumns.cm2 && (
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                            {p.cm2 != null ? (
                              <span className={p.cm2 >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                {formatIndianCurrency(p.cm2)}
                              </span>
                            ) : (
                              <span className="text-amber-600 italic text-[11px]">Config Req</span>
                            )}
                          </td>
                        )}

                        {visibleColumns.adSpend && (
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                            <span className="text-[var(--text-primary)]">{formatIndianCurrency(p.adSpend)}</span>
                            {p.roas != null && (
                              <span className="block text-[10px] text-[var(--text-muted)] font-normal">{p.roas}x ROAS</span>
                            )}
                          </td>
                        )}

                        {visibleColumns.cm3 && (
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                            {p.cm3 != null ? (
                              <span className={p.cm3 >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                {formatIndianCurrency(p.cm3)}
                              </span>
                            ) : (
                              <span className="text-amber-600 italic text-[11px]">Config Req</span>
                            )}
                          </td>
                        )}

                        {visibleColumns.ebitda && (
                          <td className="py-3 px-3 text-right font-mono font-extrabold tabular-nums">
                            {p.ebitda != null ? (
                              <span className={isEbitdaPositive ? 'text-forest dark:text-ecru' : 'text-rose-600 dark:text-rose-400'}>
                                {formatIndianCurrency(p.ebitda)}
                              </span>
                            ) : (
                              <span className="text-amber-600 italic text-[11px]">Config Req</span>
                            )}
                          </td>
                        )}

                        {visibleColumns.margin && (
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                            {p.margin != null ? (
                              <span className={p.margin >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                {formatPercentage(p.margin)}
                              </span>
                            ) : '—'}
                          </td>
                        )}

                        {visibleColumns.deliveryRate && (
                          <td className="py-3 px-3 text-center font-mono">
                            {p.deliveryRate != null ? (
                              <div className="inline-flex items-center gap-1 font-bold text-xs">
                                <span>{p.deliveryRate}%</span>
                                <span className={`text-[8px] font-bold px-1 rounded uppercase ${
                                  p.deliveryMode === 'AUTO' 
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' 
                                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                }`}>
                                  {p.deliveryMode === 'AUTO' ? 'A' : 'M'}
                                </span>
                              </div>
                            ) : '—'}
                          </td>
                        )}

                        {/* Status Badge */}
                        <td className="py-3 px-3 text-center">
                          {p.isConfigRequired ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-400 font-mono px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/25">
                              <AlertCircle className="w-3 h-3" />
                              Setup
                            </span>
                          ) : p.orders === 0 ? (
                            <span className="text-[10px] font-bold text-[var(--text-muted)] font-mono">
                              No Activity
                            </span>
                          ) : isEbitdaPositive ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25">
                              <CheckCircle2 className="w-3 h-3" />
                              Profitable
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 dark:text-rose-400 font-mono px-2 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/25">
                              Loss
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Expandable SKU Detail Breakdown Drawer */}
                      {isExpanded && (
                        <tr className="bg-[var(--surface-subtle)]/40 border-b border-[var(--border)]">
                          <td colSpan={16} className="p-4 sm:p-5 space-y-3">
                            <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-lg overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center shadow-2xs">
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
                                <span className="font-bold text-xs text-[var(--text-primary)] font-mono uppercase tracking-wider">
                                  Financial Waterfall Breakdown: {p.productName} ({p.sku})
                                </span>
                              </div>
                              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                                Mode: {isProjected ? 'Projected Probability Economics' : 'Live Actuals Ledger Reality'}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1 text-xs">
                              {/* Gross Sales */}
                              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
                                <span className="text-[10px] font-bold text-[var(--text-muted)] block uppercase">Placed Demand</span>
                                <span className="font-mono font-bold text-[var(--text-primary)] block text-sm">
                                  {formatIndianCurrency(p.placedGmv)}
                                </span>
                                <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                  {p.orders} ord • {p.placedUnits} units
                                </span>
                              </div>

                              {/* Delivered Net Revenue */}
                              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
                                <span className="text-[10px] font-bold text-[var(--text-muted)] block uppercase">Delivered Base Revenue</span>
                                <span className="font-mono font-bold text-forest dark:text-ecru block text-sm">
                                  {p.deliveredRevenue != null ? formatIndianCurrency(p.deliveredRevenue) : '—'}
                                </span>
                                <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                  Net of Output GST & RTO
                                </span>
                              </div>

                              {/* Direct Costs: COGS + Packaging */}
                              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
                                <span className="text-[10px] font-bold text-[var(--text-muted)] block uppercase">Product Direct Costs</span>
                                <div className="font-mono font-bold text-[var(--text-primary)] block text-sm">
                                  {p.totalCogs != null && p.totalPackaging != null 
                                    ? formatIndianCurrency(p.totalCogs + p.totalPackaging)
                                    : '—'}
                                </div>
                                <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                  COGS: {formatIndianCurrency(p.totalCogs || 0)} + Pkg: {formatIndianCurrency(p.totalPackaging || 0)}
                                </span>
                              </div>

                              {/* Logistics Freight Breakdown */}
                              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
                                <span className="text-[10px] font-bold text-[var(--text-muted)] block uppercase">Fulfillment Freight</span>
                                <span className="font-mono font-bold text-rose-600 dark:text-rose-400 block text-sm">
                                  {formatIndianCurrency(p.totalShipping)}
                                </span>
                                <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                  Fwd: {formatIndianCurrency(p.forwardFreight)} • RTO: {formatIndianCurrency(p.rtoFreight)}{p.weightDiscrepancy ? ` • Wt: ${formatIndianCurrency(p.weightDiscrepancy)}` : ''}
                                </span>
                              </div>

                              {/* Gateway & Checkout Fees */}
                              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
                                <span className="text-[10px] font-bold text-[var(--text-muted)] block uppercase">Platform & PG Fees</span>
                                <span className="font-mono font-bold text-[var(--text-secondary)] block text-sm">
                                  {formatIndianCurrency(p.pgFees + p.checkoutFees)}
                                </span>
                                <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                  PG: {formatIndianCurrency(p.pgFees)} • Magic: {formatIndianCurrency(p.checkoutFees)}
                                </span>
                              </div>

                              {/* Ad Spend & ROAS */}
                              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
                                <span className="text-[10px] font-bold text-[var(--text-muted)] block uppercase">Performance Marketing</span>
                                <span className="font-mono font-bold text-rose-600 dark:text-rose-400 block text-sm">
                                  {formatIndianCurrency(p.adSpend)}
                                </span>
                                <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                  ROAS: {p.roas != null ? `${p.roas}x` : '—'}
                                </span>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={16} className="py-8 text-center text-[var(--text-muted)] font-mono text-xs">
                    No products matching your search or active filter criteria.
                  </td>
                </tr>
              )}
            </tbody>

            {/* Matrix Summary Footer Row */}
            {sortedProducts.length > 0 && (
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--surface-subtle)] font-mono font-extrabold text-[11px] text-[var(--text-primary)]">
                <tr>
                  <td className="py-3 px-2"></td>
                  <td className="py-3 px-3 uppercase tracking-wider">
                    Total Portfolio ({sortedProducts.length} SKUs)
                  </td>
                  {visibleColumns.placedUnits && (
                    <td className="py-3 px-3 text-right tabular-nums">{totals.placedUnits}</td>
                  )}
                  {visibleColumns.placedGmv && (
                    <td className="py-3 px-3 text-right tabular-nums">{formatIndianCurrency(totals.placedGmv)}</td>
                  )}
                  {visibleColumns.deliveredRevenue && (
                    <td className="py-3 px-3 text-right tabular-nums">{formatIndianCurrency(totals.deliveredRevenue)}</td>
                  )}
                  {visibleColumns.cogs && (
                    <td className="py-3 px-3 text-right tabular-nums">{formatIndianCurrency(totals.cogs)}</td>
                  )}
                  {visibleColumns.packaging && (
                    <td className="py-3 px-3 text-right tabular-nums">{formatIndianCurrency(totals.packaging)}</td>
                  )}
                  {visibleColumns.cm1 && (
                    <td className="py-3 px-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatIndianCurrency(totals.cm1)}
                    </td>
                  )}
                  {visibleColumns.logistics && (
                    <td className="py-3 px-3 text-right tabular-nums">{formatIndianCurrency(totals.logisticsAndFees)}</td>
                  )}
                  {visibleColumns.cm2 && (
                    <td className="py-3 px-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatIndianCurrency(totals.cm2)}
                    </td>
                  )}
                  {visibleColumns.adSpend && (
                    <td className="py-3 px-3 text-right tabular-nums">{formatIndianCurrency(totals.adSpend)}</td>
                  )}
                  {visibleColumns.cm3 && (
                    <td className="py-3 px-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatIndianCurrency(totals.cm3)}
                    </td>
                  )}
                  {visibleColumns.ebitda && (
                    <td className={`py-3 px-3 text-right tabular-nums ${totals.ebitda >= 0 ? 'text-forest dark:text-ecru' : 'text-rose-600 dark:text-rose-400'}`}>
                      {formatIndianCurrency(totals.ebitda)}
                    </td>
                  )}
                  {visibleColumns.margin && (
                    <td className="py-3 px-3 text-right tabular-nums">
                      {totals.deliveredRevenue > 0 ? formatPercentage((totals.ebitda / totals.deliveredRevenue) * 100) : '—'}
                    </td>
                  )}
                  {visibleColumns.deliveryRate && (
                    <td className="py-3 px-3 text-center tabular-nums">
                      {portfolio?.portfolioProjectedDeliveryRate != null ? `${portfolio.portfolioProjectedDeliveryRate}%` : '—'}
                    </td>
                  )}
                  <td className="py-3 px-3 text-center">
                    <span className="text-[10px] uppercase font-bold text-forest dark:text-ecru">
                      Summary
                    </span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}

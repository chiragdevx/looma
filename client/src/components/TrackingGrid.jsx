import React, { useState } from 'react';
import { 
  Trash2, 
  Copy, 
  Search, 
  Filter, 
  ArrowUpDown, 
  Plus, 
  Calendar, 
  Layers, 
  HelpCircle,
  TrendingUp,
  TrendingDown
} from 'lucide-react';
import { formatCurrency, formatPercent, formatCount } from '../utils/calculations';

export default function TrackingGrid({
  rows,
  onCellChange,
  onDeleteRow,
  onDuplicateRow,
  onOpenNewRowModal,
  selectedProduct,
  setSelectedProduct,
  selectedMode,
  setSelectedMode,
  searchQuery,
  setSearchQuery,
  products
}) {
  const [sortField, setSortField] = useState('date');
  const [sortOrder, setSortOrder] = useState('asc');

  // Handle column sorting
  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // Filter rows
  const filteredRows = rows.filter(r => {
    if (selectedProduct && selectedProduct !== 'ALL' && r.product_id !== selectedProduct) {
      return false;
    }
    if (selectedMode && selectedMode !== 'ALL' && r.payment_mode !== selectedMode) {
      return false;
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchName = (r.product_name || '').toLowerCase().includes(q);
      const matchDate = (r.date || '').includes(q);
      const matchNotes = (r.notes || '').toLowerCase().includes(q);
      if (!matchName && !matchDate && !matchNotes) return false;
    }
    return true;
  });

  // Sort rows for display
  const sortedRows = [...filteredRows].sort((a, b) => {
    let valA = a[sortField];
    let valB = b[sortField];

    if (typeof valA === 'string') {
      return sortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
    }
    return sortOrder === 'asc' ? (Number(valA) || 0) - (Number(valB) || 0) : (Number(valB) || 0) - (Number(valA) || 0);
  });

  // Calculate totals for footer
  const totals = filteredRows.reduce((acc, r) => {
    acc.orders += Number(r.orders) || 0;
    acc.delivered += Number(r.delivered_orders) || 0;
    acc.spentBase += Number(r.spent_base) || 0;
    acc.spentAds += Number(r.total_spent_ads) || 0;
    acc.cogs += Number(r.product_cost_cogs) || 0;
    acc.shipping += Number(r.total_shipping) || 0;
    acc.remitted += Number(r.remitted_revenue) || 0;
    acc.pgFees += Number(r.razorpay_fees) || 0;
    acc.expenses += Number(r.total_expenses) || 0;
    acc.pnl += Number(r.net_pnl) || 0;
    return acc;
  }, {
    orders: 0,
    delivered: 0,
    spentBase: 0,
    spentAds: 0,
    cogs: 0,
    shipping: 0,
    remitted: 0,
    pgFees: 0,
    expenses: 0,
    pnl: 0
  });

  const totalDelRate = totals.orders > 0 ? (totals.delivered / totals.orders) * 100 : 0;
  const totalRoi = totals.expenses > 0 ? (totals.pnl / totals.expenses) * 100 : (totals.spentAds > 0 ? -100 : 0);

  return (
    <div className="glass-panel rounded-xl border border-slate-800 overflow-hidden shadow-2xl">
      
      {/* Table Filter Controls Header */}
      <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-900/60">
        <div className="flex flex-wrap items-center gap-3">
          
          {/* Search bar */}
          <div className="relative min-w-[200px] sm:min-w-[260px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search by date, product, notes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-950/80 border border-slate-700/80 rounded-lg text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
            />
          </div>

          {/* Product Filter */}
          <div className="flex items-center space-x-1.5">
            <span className="text-xs text-slate-400 font-medium">Product:</span>
            <select
              value={selectedProduct}
              onChange={(e) => setSelectedProduct(e.target.value)}
              className="bg-slate-950/80 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="ALL">All Products</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>

          {/* Payment Mode Filter */}
          <div className="flex items-center space-x-1.5">
            <span className="text-xs text-slate-400 font-medium">Mode:</span>
            <select
              value={selectedMode}
              onChange={(e) => setSelectedMode(e.target.value)}
              className="bg-slate-950/80 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="ALL">All Modes</option>
              <option value="COD">COD</option>
              <option value="Prepaid">Prepaid</option>
            </select>
          </div>

        </div>

        {/* Row count & Quick Add */}
        <div className="flex items-center space-x-3 text-xs text-slate-400">
          <span>Showing <strong className="text-amber-400 font-mono">{filteredRows.length}</strong> rows</span>
          <button
            onClick={onOpenNewRowModal}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg font-medium transition-all"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Row</span>
          </button>
        </div>

      </div>

      {/* Interactive Sheet Grid Table */}
      <div className="overflow-x-auto max-h-[620px] scrollbar-thin">
        <table className="w-full text-left border-collapse text-xs select-text">
          
          {/* Table Header (Google Sheets Style) */}
          <thead className="sticky top-0 z-20 bg-slate-900 text-slate-300 uppercase tracking-wider font-semibold border-b border-slate-700 text-[11px] shadow-sm">
            <tr>
              <th className="py-3 px-3 min-w-[105px] border-r border-slate-800 bg-slate-900/95">
                <button onClick={() => handleSort('date')} className="flex items-center gap-1 hover:text-amber-400">
                  Date <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="py-3 px-3 min-w-[130px] border-r border-slate-800 bg-slate-900/95">
                <button onClick={() => handleSort('product_name')} className="flex items-center gap-1 hover:text-amber-400">
                  Product <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="py-3 px-2 min-w-[85px] text-center border-r border-slate-800 bg-slate-900/95">
                Mode
              </th>
              <th className="py-3 px-2 min-w-[70px] text-right border-r border-slate-800 bg-slate-900/95 text-indigo-300" title="Delivery Rate %">
                Del %
              </th>
              <th className="py-3 px-3 min-w-[100px] text-right border-r border-slate-800 bg-slate-900/95 text-slate-300" title="Product Cost (COGS) = Delivered * Sourcing">
                COGS (₹)
              </th>
              <th className="py-3 px-2 min-w-[85px] text-right border-r border-slate-800 bg-slate-900/95 text-slate-400" title="Selling Price">
                Price
              </th>
              <th className="py-3 px-2 min-w-[80px] text-right border-r border-slate-800 bg-slate-900/95 text-slate-400" title="Sourcing Cost">
                Sourcing
              </th>
              <th className="py-3 px-2 min-w-[75px] text-right border-r border-slate-800 bg-slate-900/95 text-slate-400" title="Shipping Cost Flat ₹63">
                Shipping
              </th>
              <th className="py-3 px-3 min-w-[110px] text-right border-r border-slate-800 bg-slate-900/95 text-amber-400" title="Total Spent Ads = Base * 1.18 (+18% GST)">
                Spent (+18%)
              </th>
              <th className="py-3 px-3 min-w-[105px] text-right border-r border-slate-800 bg-amber-500/10 text-amber-300 font-bold" title="Inline Editable: Base Ad Spend">
                Spent (Base) ✎
              </th>
              <th className="py-3 px-2 min-w-[75px] text-right border-r border-slate-800 bg-cyan-500/10 text-cyan-300 font-bold" title="Inline Editable: Orders Count">
                Orders ✎
              </th>
              <th className="py-3 px-2 min-w-[75px] text-right border-r border-slate-800 bg-slate-900/95 text-slate-400" title="Cost Per Purchase = Base Spent / Orders">
                CPP
              </th>
              <th className="py-3 px-3 min-w-[110px] text-right border-r border-slate-800 bg-slate-900/95 text-emerald-300" title="Remitted Revenue = Delivered Orders * Selling Price">
                Remitted
              </th>
              <th className="py-3 px-2 min-w-[85px] text-right border-r border-slate-800 bg-slate-900/95 text-slate-400" title="Razorpay Fees: Prepaid 2%+18% GST, COD ₹0">
                PG Fees
              </th>
              <th className="py-3 px-3 min-w-[110px] text-right border-r border-slate-800 bg-slate-900/95 font-bold" title="Net P&L = Remitted - (Spent_Ads + COGS + Shipping + PG_Fees)">
                <button onClick={() => handleSort('net_pnl')} className="flex items-center gap-1 ml-auto hover:text-white">
                  Net P&L <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="py-3 px-2 min-w-[80px] text-right border-r border-slate-800 bg-slate-900/95" title="ROI % = (Net P&L / Total Expenses) * 100">
                ROI %
              </th>
              <th className="py-3 px-3 min-w-[115px] text-right border-r border-slate-800 bg-slate-900/95 text-purple-300 font-bold" title="Chronological Running Sum">
                Cumulative
              </th>
              <th className="py-3 px-2 min-w-[70px] text-center bg-slate-900/95">
                Actions
              </th>
            </tr>
          </thead>

          {/* Table Body */}
          <tbody className="divide-y divide-slate-800/80 font-mono">
            {sortedRows.length === 0 ? (
              <tr>
                <td colSpan="18" className="py-12 text-center text-slate-500 font-sans">
                  No tracking records found matching your filters.
                </td>
              </tr>
            ) : (
              sortedRows.map((row, idx) => {
                const isProfitable = (row.net_pnl || 0) >= 0;
                const isCumulativePositive = (row.cumulative_profit || 0) >= 0;
                const isPrepaid = row.payment_mode === 'Prepaid';

                return (
                  <tr 
                    key={row.id || idx}
                    className="hover:bg-slate-800/50 transition-colors group"
                  >
                    {/* 1. Date */}
                    <td className="py-2 px-3 border-r border-slate-800/60 text-slate-300 whitespace-nowrap">
                      {row.date}
                    </td>

                    {/* 2. Product */}
                    <td className="py-2 px-3 border-r border-slate-800/60 font-sans font-medium text-slate-200 whitespace-nowrap">
                      <span className="truncate block max-w-[140px]" title={row.product_name}>
                        {row.product_name}
                      </span>
                    </td>

                    {/* 3. Payment Mode */}
                    <td className="py-2 px-2 border-r border-slate-800/60 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-sans font-semibold uppercase ${
                        isPrepaid 
                          ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30' 
                          : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                      }`}>
                        {row.payment_mode}
                      </span>
                    </td>

                    {/* 4. Del % (Inline editable) */}
                    <td className="py-1 px-1 border-r border-slate-800/60 text-right">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={row.del_rate}
                        onChange={(e) => onCellChange(row.id, 'del_rate', parseFloat(e.target.value) || 0)}
                        className="sheet-input text-right text-indigo-300"
                        title="Delivery Rate %"
                      />
                    </td>

                    {/* 5. Product Cost (COGS) */}
                    <td className="py-2 px-3 border-r border-slate-800/60 text-right text-slate-300 whitespace-nowrap" title={`${row.delivered_orders} units delivered @ ₹${row.sourcing_cost}`}>
                      {formatCurrency(row.product_cost_cogs)}
                    </td>

                    {/* 6. Selling Price */}
                    <td className="py-1 px-1 border-r border-slate-800/60 text-right">
                      <input
                        type="number"
                        step="1"
                        value={row.selling_price}
                        onChange={(e) => onCellChange(row.id, 'selling_price', parseFloat(e.target.value) || 0)}
                        className="sheet-input text-right text-slate-400"
                        title="Selling Price per unit"
                      />
                    </td>

                    {/* 7. Sourcing Cost */}
                    <td className="py-1 px-1 border-r border-slate-800/60 text-right">
                      <input
                        type="number"
                        step="0.1"
                        value={row.sourcing_cost}
                        onChange={(e) => onCellChange(row.id, 'sourcing_cost', parseFloat(e.target.value) || 0)}
                        className="sheet-input text-right text-slate-400"
                        title="Sourcing cost per unit"
                      />
                    </td>

                    {/* 8. Flat Shipping */}
                    <td className="py-2 px-2 border-r border-slate-800/60 text-right text-slate-400 whitespace-nowrap">
                      {formatCurrency(row.shipping_cost, false)}
                    </td>

                    {/* 9. Total Spent (+18%) */}
                    <td className="py-2 px-3 border-r border-slate-800/60 text-right text-amber-400 font-semibold whitespace-nowrap">
                      {formatCurrency(row.total_spent_ads)}
                    </td>

                    {/* 10. Spent (Base) - INLINE EDITABLE */}
                    <td className="py-1 px-1 border-r border-slate-800/60 bg-amber-500/5 text-right">
                      <input
                        type="number"
                        step="50"
                        value={row.spent_base}
                        onChange={(e) => onCellChange(row.id, 'spent_base', parseFloat(e.target.value) || 0)}
                        className="sheet-input text-right text-amber-300 font-bold bg-amber-950/20"
                        title="Base Ad Spend without GST"
                      />
                    </td>

                    {/* 11. Orders (Dispatched) - INLINE EDITABLE */}
                    <td className="py-1 px-1 border-r border-slate-800/60 bg-cyan-500/5 text-right">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={row.orders}
                        onChange={(e) => onCellChange(row.id, 'orders', parseInt(e.target.value, 10) || 0)}
                        className="sheet-input text-right text-cyan-300 font-bold bg-cyan-950/20"
                        title="Dispatched Orders count"
                      />
                    </td>

                    {/* 12. CPP */}
                    <td className="py-2 px-2 border-r border-slate-800/60 text-right text-slate-400 whitespace-nowrap">
                      {formatCurrency(row.cpp, false)}
                    </td>

                    {/* 13. Remitted Revenue */}
                    <td className="py-2 px-3 border-r border-slate-800/60 text-right text-emerald-300 font-medium whitespace-nowrap" title={`${row.delivered_orders} delivered * ₹${row.selling_price}`}>
                      {formatCurrency(row.remitted_revenue)}
                    </td>

                    {/* 14. Razorpay / PG Fees */}
                    <td className="py-2 px-2 border-r border-slate-800/60 text-right text-slate-400 whitespace-nowrap">
                      {formatCurrency(row.razorpay_fees)}
                    </td>

                    {/* 15. Net P&L (Positive emerald, negative rose) */}
                    <td className={`py-2 px-3 border-r border-slate-800/60 text-right font-bold whitespace-nowrap ${
                      isProfitable ? 'text-emerald-400' : 'text-rose-400'
                    }`}>
                      {formatCurrency(row.net_pnl)}
                    </td>

                    {/* 16. ROI % */}
                    <td className={`py-2 px-2 border-r border-slate-800/60 text-right font-semibold whitespace-nowrap ${
                      (row.roi_pct || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}>
                      {formatPercent(row.roi_pct)}
                    </td>

                    {/* 17. Cumulative Profit */}
                    <td className={`py-2 px-3 border-r border-slate-800/60 text-right font-bold whitespace-nowrap ${
                      isCumulativePositive ? 'text-purple-300' : 'text-rose-400'
                    }`}>
                      {formatCurrency(row.cumulative_profit)}
                    </td>

                    {/* 18. Actions */}
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center space-x-1 opacity-60 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => onDuplicateRow(row)}
                          className="p-1 hover:text-amber-400 text-slate-400 transition-colors"
                          title="Duplicate row"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteRow(row.id)}
                          className="p-1 hover:text-rose-400 text-slate-400 transition-colors"
                          title="Delete row"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>

                  </tr>
                );
              })
            )}
          </tbody>

          {/* Table Summary Footer */}
          <tfoot className="sticky bottom-0 z-20 bg-slate-900/95 font-mono text-[11px] font-bold border-t-2 border-slate-700 text-slate-200">
            <tr>
              <td className="py-3 px-3 border-r border-slate-800 uppercase text-amber-400" colSpan="3">
                Total / Blended
              </td>
              <td className="py-3 px-2 border-r border-slate-800 text-right text-indigo-300">
                {formatPercent(totalDelRate)}
              </td>
              <td className="py-3 px-3 border-r border-slate-800 text-right text-slate-300">
                {formatCurrency(totals.cogs)}
              </td>
              <td className="py-3 px-2 border-r border-slate-800 text-right text-slate-500" colSpan="3">
                —
              </td>
              <td className="py-3 px-3 border-r border-slate-800 text-right text-amber-400">
                {formatCurrency(totals.spentAds)}
              </td>
              <td className="py-3 px-3 border-r border-slate-800 text-right text-amber-300">
                {formatCurrency(totals.spentBase)}
              </td>
              <td className="py-3 px-2 border-r border-slate-800 text-right text-cyan-300">
                {formatCount(totals.orders)}
              </td>
              <td className="py-3 px-2 border-r border-slate-800 text-right text-slate-400">
                {totals.orders > 0 ? formatCurrency(totals.spentBase / totals.orders, false) : '₹0'}
              </td>
              <td className="py-3 px-3 border-r border-slate-800 text-right text-emerald-300">
                {formatCurrency(totals.remitted)}
              </td>
              <td className="py-3 px-2 border-r border-slate-800 text-right text-slate-400">
                {formatCurrency(totals.pgFees)}
              </td>
              <td className={`py-3 px-3 border-r border-slate-800 text-right ${
                totals.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}>
                {formatCurrency(totals.pnl)}
              </td>
              <td className={`py-3 px-2 border-r border-slate-800 text-right ${
                totalRoi >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}>
                {formatPercent(totalRoi)}
              </td>
              <td className={`py-3 px-3 border-r border-slate-800 text-right ${
                totals.pnl >= 0 ? 'text-purple-300' : 'text-rose-400'
              }`}>
                {formatCurrency(totals.pnl)}
              </td>
              <td className="py-3 px-2 text-center text-slate-500">
                —
              </td>
            </tr>
          </tfoot>

        </table>
      </div>

    </div>
  );
}

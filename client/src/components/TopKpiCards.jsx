import React from 'react';
import { 
  Truck, 
  CreditCard, 
  DollarSign, 
  Flame, 
  TrendingUp, 
  TrendingDown, 
  Percent,
  Layers,
  ArrowUpRight,
  ArrowDownRight
} from 'lucide-react';
import { formatCurrency, formatPercent, formatCount } from '../utils/calculations';
import InfoTooltip from './InfoTooltip';

export default function TopKpiCards({ summary, ledgerMode }) {
  if (!summary) return null;

  const isProfitable = (summary.totalNetPat || 0) >= 0;
  const isPositiveRoi = (summary.overallRoi || 0) >= 0;

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
      
      {/* 1. Placed vs Delivered Orders */}
      <div className="kpi-card flex flex-col justify-between relative">
        <div className="flex items-center justify-between text-slate-500 mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              {ledgerMode === 'projected' ? 'Projected Volume' : 'Realized Volume'}
            </span>
            <InfoTooltip
              title="Realized Volume / Delivery Rate"
              source="Shopify Admin API + Shiprocket MCP"
              sourceType="shopify"
              description="Total courier-dispatched parcels and confirmed delivered orders within selected dates."
              formula="Del Rate % = (Delivered Orders / Total Dispatched) × 100"
              liveValues={`${summary.totalDelivered} / ${summary.totalDispatched} (${formatPercent(summary.blendedDelRate)})`}
            />
          </div>
          <div className="h-8 w-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100">
            <Truck className="h-4 w-4" />
          </div>
        </div>
        <div>
          <div className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 tracking-tight">
            {formatCount(summary.totalDelivered)}
            <span className="text-xs text-slate-500 font-sans ml-1.5 font-normal">/ {formatCount(summary.totalDispatched)}</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs">
            <span className="badge-emerald">
              {formatPercent(summary.blendedDelRate)} Rate
            </span>
            {summary.totalNdr > 0 && (
              <span className="badge-amber font-mono">
                {summary.totalNdr} NDR
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 2. Prepaid vs COD Split */}
      <div className="kpi-card flex flex-col justify-between relative">
        <div className="flex items-center justify-between text-slate-500 mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Payment Split</span>
            <InfoTooltip
              title="Prepaid vs COD Ratio"
              source="Shopify Payment Gateways"
              sourceType="shopify"
              description="Classified via checkout payment gateway. Prepaid orders enjoy 0% RTO risk and 100% remittance."
              formula="Prepaid % = (Prepaid Orders / Total Placed) × 100"
              liveValues={`${summary.prepOrders} Prepaid (${formatPercent(summary.prepaidRatio, 0)}) | ${summary.codOrders} COD (${formatPercent(summary.codRatio, 0)})`}
            />
          </div>
          <div className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
            <CreditCard className="h-4 w-4" />
          </div>
        </div>
        <div>
          <div className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 tracking-tight">
            {formatPercent(summary.prepaidRatio, 0)} <span className="text-xs font-sans text-slate-500 font-normal">Prepaid</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
            <span className="badge-amber">
              {formatPercent(summary.codRatio, 0)} COD
            </span>
            <span className="font-mono text-[11px] text-slate-600 font-medium">({summary.prepOrders}P / {summary.codOrders}C)</span>
          </div>
        </div>
      </div>

      {/* 3. Ad Spend & Blended CPP */}
      <div className="kpi-card flex flex-col justify-between relative">
        <div className="flex items-center justify-between text-slate-500 mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Ad Spend (+18%)</span>
            <InfoTooltip
              title="Meta Ad Spend & CPP"
              source="Meta Marketing API (AdSet Insights)"
              sourceType="meta"
              description="Directly attributed Meta Marketing ad spend with statutory 18% GST and Cost Per Purchase."
              formula="Total Spend = Base Spend × 1.18 | CPP = Base Spend / Total Orders"
              liveValues={`Spend: ${formatCurrency(summary.totalSpendWithGst, false)} | CPP: ${formatCurrency(summary.blendedCpp, false)}`}
            />
          </div>
          <div className="h-8 w-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100">
            <Flame className="h-4 w-4" />
          </div>
        </div>
        <div>
          <div className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 tracking-tight">
            {formatCurrency(summary.totalSpendWithGst, false)}
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs">
            <span className="text-slate-600 text-[11px] font-mono font-medium">
              Base: {formatCurrency(summary.totalBaseSpend, false)}
            </span>
            <span className="badge-indigo font-mono">
              CPP: {formatCurrency(summary.blendedCpp, false)}
            </span>
          </div>
        </div>
      </div>

      {/* 4. Net Base Revenue vs Gross */}
      <div className="kpi-card flex flex-col justify-between relative">
        <div className="flex items-center justify-between text-slate-500 mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Net Base Revenue</span>
            <InfoTooltip
              title="Net Base Revenue (Excl. GST)"
              source="Shopify Remitted - Product GST Slab"
              sourceType="formula"
              description="Realized revenue remitted into bank account excluding product output GST."
              formula="Net Base Revenue = Gross Remitted Revenue / (1 + Product GST Slab Rate)"
              liveValues={`Base: ${formatCurrency(summary.totalNetBaseRev, false)} | Gross: ${formatCurrency(summary.totalGrossRev, false)}`}
            />
          </div>
          <div className="h-8 w-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
            <DollarSign className="h-4 w-4" />
          </div>
        </div>
        <div>
          <div className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 tracking-tight">
            {formatCurrency(summary.totalNetBaseRev, false)}
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
            <span className="text-slate-600 font-medium">Gross: {formatCurrency(summary.totalGrossRev, false)}</span>
            <span className="badge-blue">Excl. GST</span>
          </div>
        </div>
      </div>

      {/* 5. Net Profit (PAT / ITC Adjusted) */}
      <div className={`kpi-card flex flex-col justify-between relative border-2 ${
        isProfitable ? 'border-emerald-300 bg-emerald-50/10' : 'border-rose-300 bg-rose-50/10'
      }`}>
        <div className="flex items-center justify-between text-slate-500 mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-900">Net Profit (PAT)</span>
            <InfoTooltip
              title="Net Profit After Tax (PAT / ITC Adjusted)"
              source="Dual-Ledger Full Settlement Formula"
              sourceType="formula"
              description="Bottom-line net cash profit after deducting Base COGS, Ads, Courier Freight, PG Fees, and Net GST Payable after offsetting Input Tax Credit."
              formula="PAT = Base Revenue − Base Expenses − Max(0, Output GST − Total ITC)"
              liveValues={`PAT: ${formatCurrency(summary.totalNetPat, false)} (${formatPercent(summary.netMarginPct)} Margin)`}
            />
          </div>
          <div className={`h-8 w-8 rounded-xl flex items-center justify-center ${
            isProfitable ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
          }`}>
            {isProfitable ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
          </div>
        </div>
        <div>
          <div className={`text-2xl sm:text-3xl font-extrabold font-mono tracking-tight ${
            isProfitable ? 'text-emerald-700' : 'text-rose-700'
          }`}>
            {formatCurrency(summary.totalNetPat, false)}
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs">
            <span className="text-slate-600 font-medium text-[11px]">
              Cash: {formatCurrency(summary.totalGrossMargin, false)}
            </span>
            <span className={isProfitable ? 'badge-emerald' : 'badge-rose'}>
              {formatPercent(summary.netMarginPct)} Margin
            </span>
          </div>
        </div>
      </div>

      {/* 6. Overall ROI */}
      <div className={`kpi-card flex flex-col justify-between relative border-2 ${
        isPositiveRoi ? 'border-emerald-300 bg-emerald-50/10' : 'border-rose-300 bg-rose-50/10'
      }`}>
        <div className="flex items-center justify-between text-slate-500 mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-900">Portfolio ROI</span>
            <InfoTooltip
              title="Portfolio Return on Investment (ROI %)"
              source="Portfolio Return Engine"
              sourceType="formula"
              description="Net financial return percentage generated on total deployed capital (Ad Spend + COGS + Shipping + PG)."
              formula="ROI % = (Net PAT / Total Realized Costs) × 100"
              liveValues={`${formatPercent(summary.overallRoi)} on ${formatCurrency(summary.totalExpenses, false)} total costs`}
            />
          </div>
          <div className={`h-8 w-8 rounded-xl flex items-center justify-center ${
            isPositiveRoi ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
          }`}>
            <Percent className="h-4 w-4" />
          </div>
        </div>
        <div>
          <div className={`text-2xl sm:text-3xl font-extrabold font-mono tracking-tight ${
            isPositiveRoi ? 'text-emerald-700' : 'text-rose-700'
          }`}>
            {formatPercent(summary.overallRoi)}
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs">
            <span className="text-slate-600 font-medium text-[11px]">
              Exp: {formatCurrency(summary.totalExpenses, false)}
            </span>
            <span className={isPositiveRoi ? 'badge-emerald' : 'badge-rose'}>
              {isPositiveRoi ? '+Profitable' : '-Loss Burn'}
            </span>
          </div>
        </div>
      </div>

    </div>
  );
}

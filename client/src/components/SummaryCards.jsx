import React from 'react';
import { 
  IndianRupee, 
  TrendingUp, 
  TrendingDown, 
  Truck, 
  Flame, 
  CheckCircle2, 
  Percent,
  Layers,
  CreditCard
} from 'lucide-react';
import { formatCurrency, formatPercent, formatCount } from '../utils/calculations';

export default function SummaryCards({ metrics }) {
  const isProfitable = metrics.totalNetPnL >= 0;
  const isPositiveRoi = metrics.overallRoi >= 0;

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4 mb-6">
      
      {/* 1. Gross Remitted Revenue */}
      <div className="glass-panel rounded-xl p-4 relative overflow-hidden transition-all hover:border-slate-700">
        <div className="flex items-center justify-between text-slate-400 mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Remitted Revenue</span>
          <div className="h-6 w-6 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
            <IndianRupee className="h-3.5 w-3.5" />
          </div>
        </div>
        <div className="text-xl sm:text-2xl font-bold font-mono text-white tracking-tight">
          {formatCurrency(metrics.grossRemittedRevenue, false)}
        </div>
        <div className="mt-1 flex items-center text-[11px] text-emerald-400 gap-1 font-medium">
          <span>Gross Margin: {formatPercent(metrics.profitMargin)}</span>
        </div>
      </div>

      {/* 2. Total Ad Spend (+18% GST) */}
      <div className="glass-panel rounded-xl p-4 relative overflow-hidden transition-all hover:border-slate-700">
        <div className="flex items-center justify-between text-slate-400 mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Ad Spend (+18%)</span>
          <div className="h-6 w-6 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center">
            <Flame className="h-3.5 w-3.5" />
          </div>
        </div>
        <div className="text-xl sm:text-2xl font-bold font-mono text-white tracking-tight">
          {formatCurrency(metrics.totalSpentAds, false)}
        </div>
        <div className="mt-1 flex items-center text-[11px] text-slate-400 gap-1 font-mono">
          <span>Base: {formatCurrency(metrics.totalSpentBase, false)}</span>
        </div>
      </div>

      {/* 3. Total Delivered Orders */}
      <div className="glass-panel rounded-xl p-4 relative overflow-hidden transition-all hover:border-slate-700">
        <div className="flex items-center justify-between text-slate-400 mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Delivered Orders</span>
          <div className="h-6 w-6 rounded-lg bg-cyan-500/10 text-cyan-400 flex items-center justify-center">
            <Truck className="h-3.5 w-3.5" />
          </div>
        </div>
        <div className="text-xl sm:text-2xl font-bold font-mono text-white tracking-tight">
          {formatCount(metrics.totalDeliveredOrders)}
          <span className="text-xs text-slate-500 font-sans ml-1 font-normal">/ {formatCount(metrics.totalOrders)} disp</span>
        </div>
        <div className="mt-1 flex items-center text-[11px] text-slate-400 gap-1 font-mono">
          <span>Avg CPP: {formatCurrency(metrics.averageCpp)}</span>
        </div>
      </div>

      {/* 4. Blended Delivery Rate */}
      <div className="glass-panel rounded-xl p-4 relative overflow-hidden transition-all hover:border-slate-700">
        <div className="flex items-center justify-between text-slate-400 mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Blended Del. Rate</span>
          <div className="h-6 w-6 rounded-lg bg-indigo-500/10 text-indigo-400 flex items-center justify-center">
            <Percent className="h-3.5 w-3.5" />
          </div>
        </div>
        <div className="text-xl sm:text-2xl font-bold font-mono text-white tracking-tight">
          {formatPercent(metrics.blendedDeliveryRate)}
        </div>
        <div className="mt-1.5 w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
          <div 
            className="bg-gradient-to-r from-amber-500 to-emerald-400 h-full rounded-full transition-all duration-500"
            style={{ width: `${Math.min(100, Math.max(0, metrics.blendedDeliveryRate))}%` }}
          />
        </div>
      </div>

      {/* 5. Total Net P&L */}
      <div className={`glass-panel rounded-xl p-4 relative overflow-hidden transition-all border ${
        isProfitable ? 'border-emerald-500/30 bg-emerald-950/10' : 'border-rose-500/30 bg-rose-950/10'
      }`}>
        <div className="flex items-center justify-between text-slate-400 mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Total Net P&L</span>
          <div className={`h-6 w-6 rounded-lg flex items-center justify-center ${
            isProfitable ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
          }`}>
            {isProfitable ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          </div>
        </div>
        <div className={`text-xl sm:text-2xl font-bold font-mono tracking-tight ${
          isProfitable ? 'text-emerald-400' : 'text-rose-400'
        }`}>
          {formatCurrency(metrics.totalNetPnL, false)}
        </div>
        <div className="mt-1 flex items-center text-[11px] text-slate-400 gap-1 font-mono">
          <span>Expenses: {formatCurrency(metrics.totalExpenses, false)}</span>
        </div>
      </div>

      {/* 6. Overall ROI */}
      <div className={`glass-panel rounded-xl p-4 relative overflow-hidden transition-all border ${
        isPositiveRoi ? 'border-emerald-500/30 bg-emerald-950/10' : 'border-rose-500/30 bg-rose-950/10'
      }`}>
        <div className="flex items-center justify-between text-slate-400 mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Overall ROI</span>
          <div className={`h-6 w-6 rounded-lg flex items-center justify-center ${
            isPositiveRoi ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
          }`}>
            <Percent className="h-3.5 w-3.5" />
          </div>
        </div>
        <div className={`text-xl sm:text-2xl font-bold font-mono tracking-tight ${
          isPositiveRoi ? 'text-emerald-400' : 'text-rose-400'
        }`}>
          {formatPercent(metrics.overallRoi)}
        </div>
        <div className="mt-1 flex items-center text-[11px] text-slate-400 gap-1 font-medium">
          <span>{isPositiveRoi ? 'Net Profitable' : 'High Ad Burn'}</span>
        </div>
      </div>

    </div>
  );
}

import React from 'react';
import { TrendingDown, TrendingUp, CheckCircle2, ArrowRight } from 'lucide-react';

export default function ProfitWaterfall({ waterfall = [] }) {
  if (!waterfall || waterfall.length === 0) {
    return (
      <div className="p-8 text-center text-slate-400 text-xs font-mono">
        No financial waterfall data available for selected period.
      </div>
    );
  }

  const grossRevItem = waterfall.find(w => w.type === 'initial') || { amount: 1 };
  const grossRev = Math.max(1, grossRevItem.amount);

  return (
    <div className="space-y-3">
      {waterfall.map((item, index) => {
        const isNetPat = item.type === 'total';
        const isInitial = item.type === 'initial';
        const itemAmount = Number(item.amount || 0);
        const pctOfGross = ((Math.abs(itemAmount) / grossRev) * 100).toFixed(1);

        return (
          <div 
            key={index}
            className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-4 ${
              isNetPat 
                ? (itemAmount >= 0 ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950 font-bold' : 'bg-rose-50/70 border-rose-300 text-rose-950 font-bold')
                : isInitial 
                ? 'bg-blue-50/60 border-blue-200 text-blue-950 font-bold'
                : 'bg-white border-slate-200/80 text-slate-800'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className={`h-6 w-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                isNetPat
                  ? (itemAmount >= 0 ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white')
                  : isInitial
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}>
                {index + 1}
              </div>

              <div className="truncate">
                <span className="text-xs truncate block">{item.step}</span>
                {!isInitial && !isNetPat && (
                  <span className="text-[10px] text-slate-400 font-mono">
                    {pctOfGross}% of Delivered Gross Revenue
                  </span>
                )}
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className={`text-sm font-black font-mono tracking-tight ${
                isNetPat 
                  ? (itemAmount >= 0 ? 'text-emerald-700' : 'text-rose-700')
                  : isInitial 
                  ? 'text-blue-700' 
                  : 'text-slate-800'
              }`}>
                {item.type === 'subtraction' ? '-' : ''}₹{Math.abs(itemAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              {isNetPat && (
                <span className="text-[10px] font-mono font-bold text-slate-500">
                  {pctOfGross}% Net PAT Margin
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

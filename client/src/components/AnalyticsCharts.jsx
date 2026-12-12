import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  Area
} from 'recharts';
import { formatCurrency, formatPercent } from '../utils/calculations';

export default function AnalyticsCharts({ ledgerRows, ledgerMode }) {
  // Aggregate by Product SKU
  const skuMap = new Map();
  for (const r of ledgerRows) {
    if (!skuMap.has(r.sku)) {
      skuMap.set(r.sku, {
        name: r.productName,
        sku: r.sku,
        settledNetPat: 0,
        projectedNetPat: 0,
        grossRev: 0,
        totalAdSpend: 0,
        dispatched: 0,
        delivered: 0
      });
    }
    const s = skuMap.get(r.sku);
    s.settledNetPat += r.settled.netPat;
    s.projectedNetPat += r.projected.netPat;
    s.grossRev += (ledgerMode === 'projected' ? r.projected.grossRevenue : r.settled.grossRevenue);
    s.totalAdSpend += r.totalAdSpend;
    s.dispatched += r.ordersDispatched;
    s.delivered += (ledgerMode === 'projected' ? r.projected.deliveredOrders : r.settled.deliveredOrders);
  }

  const chartData = Array.from(skuMap.values());

  if (chartData.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 font-sans shadow-sm">
        No product data available to graph. Sync your Shopify catalog to view visual intelligence charts.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      
      {/* Top 2 Main Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Settled vs Projected Net PAT by SKU */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 uppercase font-sans tracking-wider">
                Settled Realized vs. Projected Accrual Net PAT (₹)
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Predictive delivery uplift & cashflow realization by product
              </p>
            </div>
            <span className="badge-blue">
              Accrual Analysis
            </span>
          </div>

          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11, fontFamily: 'sans-serif', fontWeight: 600 }} />
                <YAxis stroke="#64748b" tick={{ fontSize: 11, fontFamily: 'monospace' }} tickFormatter={(v) => `₹${v/1000}k`} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#0f172a', color: '#ffffff', borderColor: '#1e293b', borderRadius: '12px', fontSize: '12px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}
                  itemStyle={{ color: '#f8fafc' }}
                  formatter={(val, name) => [formatCurrency(val), name === 'settledNetPat' ? 'Settled Net PAT' : 'Projected Net PAT']}
                />
                <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 600, paddingTop: '12px' }} />
                <Bar dataKey="settledNetPat" name="Settled Realized PAT" fill="#94a3b8" radius={[6, 6, 0, 0]} />
                <Bar dataKey="projectedNetPat" name="Projected Accrual PAT" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Revenue vs Ad Spend */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 uppercase font-sans tracking-wider">
                Net Remitted Revenue vs. Total Ad Spend (+18% GST)
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Topline delivery conversion against acquisition burn
              </p>
            </div>
            <span className="badge-emerald">
              Revenue Efficiency
            </span>
          </div>

          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11, fontFamily: 'sans-serif', fontWeight: 600 }} />
                <YAxis stroke="#64748b" tick={{ fontSize: 11, fontFamily: 'monospace' }} tickFormatter={(v) => `₹${v/1000}k`} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#0f172a', color: '#ffffff', borderColor: '#1e293b', borderRadius: '12px', fontSize: '12px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}
                  itemStyle={{ color: '#f8fafc' }}
                  formatter={(val, name) => [formatCurrency(val), name === 'grossRev' ? 'Remitted Revenue' : 'Ad Spend (+18%)']}
                />
                <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 600, paddingTop: '12px' }} />
                <Bar dataKey="grossRev" name="Remitted Revenue" fill="#10b981" radius={[6, 6, 0, 0]} />
                <Line type="monotone" dataKey="totalAdSpend" name="Ad Spend (+18%)" stroke="#f59e0b" strokeWidth={3} dot={{ r: 5, fill: '#d97706' }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>

    </div>
  );
}

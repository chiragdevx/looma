import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { formatIndianCurrency } from '../ui/FinancialValue';

const NOT_AVAILABLE = 'Not Available';
const isNum = value => typeof value === 'number' && Number.isFinite(value);
const money = value => (isNum(value) ? formatIndianCurrency(value) : NOT_AVAILABLE);
const count = value => (isNum(value) ? value.toLocaleString('en-IN') : NOT_AVAILABLE);
const times = value => (isNum(value) ? `${value.toFixed(2)}×` : NOT_AVAILABLE);
const percent = value => (isNum(value) ? `${value.toFixed(2)}%` : NOT_AVAILABLE);
const divide = (top, bottom, scale = 1) => (isNum(top) && bottom > 0 ? (top / bottom) * scale : null);

function explain(metricId, kpis, includeGst) {
  const spend = includeGst ? kpis.totalSpendWithGst : kpis.baseSpend;
  const spendRow = [includeGst ? 'Ad spend incl. 18% GST' : 'Ad spend before GST', money(spend)];
  const views = {
    ad_spend: {
      title: 'Ad Spend', formula: 'Meta spend before GST × 1.18', result: money(kpis.totalSpendWithGst),
      rows: [['Meta spend before GST', money(kpis.baseSpend)], ['18% GST billed by Meta', money(kpis.gstAmount)]]
    },
    ad_spend_pct: {
      title: 'Ad Spend as % of Orders', formula: 'Ad spend ÷ placed order value × 100', result: percent(divide(spend, kpis.placedGmv, 100)),
      rows: [spendRow, ['Placed order value', money(kpis.placedGmv)]],
      note: 'This is before returns, GST on sales, product, courier and other costs.'
    },
    placed_roas: {
      title: 'Placed ROAS', formula: 'Placed order value ÷ ad spend', result: times(divide(kpis.placedGmv, spend)),
      rows: [['Placed order value', money(kpis.placedGmv)], spendRow],
      note: 'Counts every order placed, including orders that did not come from ads and orders that may be returned.'
    },
    delivered_roas: {
      title: 'Delivered ROAS', formula: 'Delivered order value ÷ ad spend', result: times(divide(kpis.deliveredRevenue, spend)),
      rows: [['Delivered order value', money(kpis.deliveredRevenue)], spendRow],
      note: 'Orders still in transit are not counted yet, so recent dates look lower.'
    },
    cpp_vs_aov: {
      title: 'Ad Cost per Order', formula: 'Ad spend ÷ orders placed', result: money(divide(spend, kpis.shopifyOrders)),
      rows: [spendRow, ['Orders placed', count(kpis.shopifyOrders)], ['Average order value', money(divide(kpis.placedGmv, kpis.shopifyOrders))]]
    },
    meta_purchases: {
      title: 'Meta-Reported Purchases', formula: 'Purchases Meta matched to an ad', result: count(kpis.purchases),
      rows: [spendRow, ['Ad cost per Meta purchase', money(divide(spend, kpis.purchases))]],
      note: 'Meta does not send LOOMA the value of these purchases, so a Meta ROAS cannot be shown.'
    },
    profit_after_ads: {
      title: 'Projected Profit After Ads', formula: 'Projected sales − GST − product − courier − fees − ads − marketing costs', result: money(kpis.projectedProfitAfterAds),
      rows: [], note: 'The same figure as “Profit after Marketing (CM3)” in the Projected P&L, before fixed costs.'
    },
    delivery_rate: {
      title: 'Delivery Rate', formula: 'Delivered ÷ (delivered + returned) × 100', result: percent(kpis.deliveryRate),
      rows: [], note: 'Orders still in transit are not counted.'
    },
    visitor_cvr: {
      title: 'Website Conversion Rate', formula: 'Orders ÷ landing page visits × 100', result: percent(divide(kpis.shopifyOrders, kpis.landingPageViews, 100)),
      rows: [['Orders placed', count(kpis.shopifyOrders)], ['Landing page visits', count(kpis.landingPageViews)]],
      note: isNum(kpis.landingPageViews) ? null : 'LOOMA does not collect landing page visits yet, so this cannot be calculated.'
    },
    cpm_ctr: {
      title: 'Ad Clicks and Costs', formula: 'CTR = clicks ÷ impressions × 100', result: percent(divide(kpis.clicks, kpis.impressions, 100)),
      rows: [['Impressions', count(kpis.impressions)], ['All clicks', count(kpis.clicks)],
        ['Cost per 1,000 impressions', money(divide(spend, kpis.impressions, 1000))], ['Cost per click', money(divide(spend, kpis.clicks))]],
      note: 'Meta counts every click on the ad here, not only clicks to your store.'
    }
  };
  return views[metricId] ?? null;
}

export default function MetricExplainerModal({ metricId, onClose, kpis = {}, includeGst = true }) {
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const view = explain(metricId, kpis, includeGst);
  if (!view) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-md" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={view.title} onClick={event => event.stopPropagation()} className="w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] p-4 sm:p-5">
          <h3 className="font-display text-base font-extrabold tracking-tight text-[var(--text-primary)]">{view.title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-4 p-4 sm:p-5">
          <p className="text-sm text-[var(--text-secondary)]">{view.formula}</p>
          <dl className="divide-y divide-[var(--border)] text-sm">
            {view.rows.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4 py-2">
                <dt className="text-[var(--text-secondary)]">{label}</dt>
                <dd className="whitespace-nowrap font-mono font-bold text-[var(--text-primary)]">{value}</dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="font-semibold text-[var(--text-primary)]">Result</dt>
              <dd className="whitespace-nowrap font-mono text-lg font-extrabold text-emerald-600 dark:text-emerald-400">{view.result}</dd>
            </div>
          </dl>
          {view.note && <p className="text-xs leading-relaxed text-[var(--text-muted)]">{view.note}</p>}
        </div>
      </div>
    </div>
  );
}

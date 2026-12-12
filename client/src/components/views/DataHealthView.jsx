import React, { useState, useEffect, useRef } from 'react';
import { 
  ShieldCheck, 
  AlertTriangle, 
  AlertOctagon, 
  CheckCircle2, 
  RefreshCw, 
  ArrowRight, 
  ShoppingBag, 
  Truck, 
  Package, 
  CreditCard, 
  Megaphone, 
  Receipt, 
  HelpCircle,
  ExternalLink,
  Info,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { api } from '../../utils/api';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import SectionCard from '../ui/SectionCard';
import MetricCard from '../ui/MetricCard';
import FinancialValue, { formatIndianCurrency, formatPercentage } from '../ui/FinancialValue';
import StatusBadge from '../ui/StatusBadge';
import InfoTooltip from '../InfoTooltip';

export default function DataHealthView() {
  const { filterParams, setActiveSection } = useGlobalFilters();
  const { refreshCounter } = useSyncContext();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expandedDomain, setExpandedDomain] = useState(null);
  const requestSequence = useRef(0);

  const loadDataHealth = async () => {
    const requestId = ++requestSequence.current;
    setLoading(true);
    try {
      const data = await api.getDataHealth({
        preset: filterParams.preset,
        startDate: filterParams.startDate,
        endDate: filterParams.endDate,
        includeToday: filterParams.includeToday
      });
      if (requestId === requestSequence.current) setReport(data ?? null);
    } catch (err) {
      if (requestId !== requestSequence.current) return;
      console.error('Failed to load data health:', err);
      setReport(null);
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadDataHealth();
    return () => { requestSequence.current++; };
  }, [filterParams.preset, filterParams.startDate, filterParams.endDate, filterParams.includeToday, refreshCounter]);

  if (loading) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto space-y-6 animate-pulse">
        <div className="h-32 bg-[var(--surface)] rounded-2xl border border-[var(--border)]" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-40 bg-[var(--surface)] rounded-2xl border border-[var(--border)]" />
          ))}
        </div>
      </div>
    );
  }

  const { overallStatus, blockers = [], warnings = [], commerce = {}, logistics = {}, products = {}, payments = {}, advertising = {}, overheads = {}, gst = {}, window = {} } = report ?? {};
  const provisionalGst = gst.provisionalManagement ?? {};
  const reportedDays = Math.round((Date.parse(window.endDate) - Date.parse(window.startDate)) / 86400000) + 1;
  const windowDays = Number.isFinite(reportedDays) && reportedDays > 0 ? reportedDays : null;

  const logisticsActivity = logistics.activity?.sourcePopulation;
  const orderMatches = logistics.activity?.shopifyReconciliation;
  const hasConnectedFulfillment = !!logistics.connectedSources?.length;
  const coveredLogistics = logistics.connectedSources?.filter(source => source.available).map(source => source.name) || [];
  const matchCoverage = hasConnectedFulfillment
    ? (orderMatches?.shopifyPlacedOrders ? Math.round(1000 * orderMatches.matchedShopifyOrders / orderMatches.shopifyPlacedOrders) / 10 : null)
    : logistics.matchCoveragePct;
  const matchedOrders = hasConnectedFulfillment ? orderMatches?.matchedShopifyOrders : logistics.matchedShopifyOrdersCount;
  const ordersToMatch = hasConnectedFulfillment ? orderMatches?.shopifyPlacedOrders : commerce.distinctOrders;

  const domains = [
    {
      id: 'commerce',
      title: 'Commerce & Orders',
      icon: ShoppingBag,
      source: 'Shopify Admin API',
      status: commerce.available ? 'HEALTHY' : 'WARNING',
      summary: commerce.available
        ? `${Number(commerce.distinctOrders).toLocaleString('en-IN')} Distinct Orders (${formatIndianCurrency(commerce.gmv)} Placed GMV)`
        : 'Shopify order data unavailable for this period',
      metrics: [
        { label: 'Distinct Orders', value: commerce.distinctOrders },
        { label: 'Total Order Lines', value: commerce.orderLines },
        { label: 'Placed Units', value: commerce.units },
        { label: 'Placed GMV', value: commerce.gmv, type: 'currency' }
      ],
      ...(!commerce.available && { action: { label: 'Open Connections', link: 'connections' } })
    },
    {
      id: 'logistics',
      title: 'Logistics & Deliveries',
      icon: Truck,
      source: coveredLogistics.join(', ') || 'Fulfillment Truth',
      status: !logistics.available || warnings.some(warning => warning.code.startsWith('FULFILLMENT_')) || (matchCoverage != null && matchCoverage < 90) ? 'WARNING' : 'HEALTHY',
      summary: matchCoverage == null
        ? (logisticsActivity ? `${logisticsActivity.scopedOrders} scoped orders` : 'Fulfillment data unavailable')
        : `${matchCoverage}% order match coverage (${matchedOrders} / ${ordersToMatch} commerce orders)`,
      metrics: [
        { label: 'Scoped Orders', value: logistics.available ? (hasConnectedFulfillment ? logisticsActivity?.scopedOrders : logistics.scopedDistinctOrdersCount) : null },
        { label: 'Parcels', value: logistics.available ? (hasConnectedFulfillment ? logisticsActivity?.shipments : logistics.scopedShipmentsCount) : null },
        { label: 'Delivered Orders', value: logistics.available ? (hasConnectedFulfillment ? logisticsActivity?.deliveredOrders : logistics.breakdown?.delivered) : null },
        { label: 'RTO / Returned', value: logistics.available ? (hasConnectedFulfillment ? logisticsActivity?.returnedOrders : logistics.breakdown?.rto) : null },
        ...(hasConnectedFulfillment ? [{ label: 'Returns in Progress', value: logisticsActivity?.activeRtoOrders }] : []),
        { label: 'In Transit', value: logistics.available ? (hasConnectedFulfillment ? logisticsActivity?.inTransitOrders : logistics.breakdown?.inTransit) : null },
        { label: 'Active NDR', value: logistics.available ? (hasConnectedFulfillment ? logisticsActivity?.ndrOrders : logistics.breakdown?.activeNdr) : null },
        { label: 'Freight Deductions', value: logistics.financials?.totalCourierDeductions, type: 'currency' },
        ...(logistics.financials?.coverageIncomplete && logistics.financials.verifiedPartialDeductions != null ? [
          { label: 'Verified Freight (Partial)', value: logistics.financials.verifiedPartialDeductions, type: 'currency' }
        ] : [])
      ]
    },
    {
      id: 'products',
      title: 'Products & Landed COGS',
      icon: Package,
      source: 'LOOMA Product Catalog',
      status: products.deliveredUnitsMissingCogs > 0 ? 'BLOCKED'
        : !products.totalCatalogProducts || products.productsMissingCogs > 0 || products.productsMissingGst > 0 ? 'WARNING' : 'HEALTHY',
      summary: products.deliveredUnitsMissingCogs > 0 
        ? `${products.deliveredUnitsMissingCogs} delivered units missing landed COGS`
        : products.cogsCoveragePct == null ? 'No catalog products imported'
          : `${products.cogsCoveragePct}% Landed COGS Coverage across ${products.totalCatalogProducts} catalog products`,
      metrics: [
        { label: 'Catalog Products', value: products.totalCatalogProducts },
        { label: 'Missing Landed COGS', value: products.productsMissingCogs },
        { label: 'Missing GST Slab', value: products.productsMissingGst },
        { label: 'Delivered Units Missing COGS', value: products.deliveredUnitsMissingCogs }
      ],
      action: { label: 'Manage Products', link: 'products' }
    },
    {
      id: 'payments',
      title: 'Payments & Gateway Fees',
      icon: CreditCard,
      source: 'Commercial Payment Whitelist',
      status: !payments.available || payments.unknownPaymentOrders > 0 ? 'WARNING' : 'HEALTHY',
      summary: payments.available
        ? `${payments.prepaidOrders} Prepaid / ${payments.codOrders} COD (${formatIndianCurrency(payments.pgFeeEligibleGmv)} PG-eligible)`
        : 'Payment data unavailable for this period',
      metrics: [
        { label: 'Prepaid Orders', value: payments.prepaidOrders },
        { label: 'COD Orders', value: payments.codOrders },
        { label: 'Unknown Gateway Orders', value: payments.unknownPaymentOrders },
        { label: 'PG Eligible GMV', value: payments.pgFeeEligibleGmv, type: 'currency' }
      ]
    },
    {
      id: 'advertising',
      title: 'Marketing & Attribution',
      icon: Megaphone,
      source: 'Meta Marketing API',
      status: !advertising.available || advertising.unallocatedBaseSpend > 0 || advertising.activeConflictCount > 0 ? 'WARNING' : 'HEALTHY',
      summary: !advertising.available ? 'Meta Ads data unavailable for this period'
        : advertising.attributionCoveragePct == null ? 'No advertising spend for this period'
          : `${advertising.attributionCoveragePct}% Base Ad Spend Attributed (${formatIndianCurrency(advertising.attributedBaseSpend)} / ${formatIndianCurrency(advertising.rawBaseSpend)})`,
      metrics: [
        { label: 'Raw Ad Spend', value: advertising.rawMetaBaseSpend, type: 'currency' },
        { label: 'Attributed Spend', value: advertising.attributedBaseSpend, type: 'currency' },
        { label: 'Unallocated Spend', value: advertising.unallocatedMetaBaseSpend, type: 'currency' },
        { label: 'Coverage Rate', value: advertising.attributionCoveragePct, type: 'percentage' }
      ],
      action: { label: 'Attribution Rules', link: 'connections' }
    },
    {
      id: 'overheads',
      title: 'Operating Overheads',
      icon: Receipt,
      source: 'Finance Manual Ledger',
      status: overheads.missingEvidenceItcCount > 0 ? 'WARNING' : 'HEALTHY',
      summary: `${formatIndianCurrency(overheads.totalProratedBaseOverhead)} Base Overheads Prorated across ${overheads.activeCostsCount ?? 0} entries`,
      metrics: [
        { label: 'Active Entries', value: overheads.activeCostsCount },
        { label: 'Recurring Costs', value: overheads.recurringCostCount },
        { label: 'One-Time Costs', value: overheads.oneTimeCostCount },
        { label: 'Prorated Base Amount', value: overheads.totalProratedBaseOverhead, type: 'currency' },
        { label: 'Invoice-Verified ITC', value: overheads.totalProratedManualItc, type: 'currency' }
      ],
      action: { label: 'Operating Costs', link: 'costs' }
    },
    {
      id: 'tax',
      title: 'Tax & GST Liability',
      icon: ShieldCheck,
      source: 'LOOMA Tax Reconciliation Layer',
      status: provisionalGst.estimatedNetGstPayable == null ? 'WARNING' : 'HEALTHY',
      summary: provisionalGst.estimatedOutputGst == null ? 'GST estimate unavailable for this period'
        : `${formatIndianCurrency(provisionalGst.estimatedOutputGst)} estimated GST on confirmed deliveries`,
      metrics: [
        { label: 'Estimated Output GST', value: provisionalGst.estimatedOutputGst, type: 'currency' },
        { label: 'Courier GST', value: provisionalGst.sourceSupportedCourierGst, type: 'currency' },
        { label: 'Manual Overheads ITC', value: provisionalGst.invoiceSupportedManualGst, type: 'currency' },
        { label: 'Provisional Management ITC', value: provisionalGst.totalProvisionalManagementItc, type: 'currency' },
        { label: 'Estimated Net GST', value: provisionalGst.estimatedNetGstPayable, type: 'currency' },
        { label: 'Statutory Claimable ITC', value: null, state: 'NOT_YET_AVAILABLE' }
      ]
    }
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto space-y-6">
      
      {/* Top Banner: Financial Readiness */}
      <div className="gp-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className={`p-3.5 rounded-2xl ${
            overallStatus === 'HEALTHY' 
              ? 'bg-emerald-500/10 text-emerald-600' 
              : overallStatus === 'ATTENTION_REQUIRED'
              ? 'bg-amber-500/10 text-amber-600'
              : 'bg-rose-500/10 text-rose-600'
          }`}>
            {overallStatus === 'HEALTHY' ? (
              <CheckCircle2 className="w-8 h-8" />
            ) : overallStatus === 'ATTENTION_REQUIRED' ? (
              <AlertTriangle className="w-8 h-8" />
            ) : (
              <AlertOctagon className="w-8 h-8" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-display font-extrabold text-[var(--text-primary)]">
                {!report ? 'Financial Data Not Available' : overallStatus === 'HEALTHY' ? 'Financial Data Reconciled & Healthy' : overallStatus === 'ATTENTION_REQUIRED' ? 'Attention Required (Review Data Gaps)' : 'Financial Reporting Blocked'}
              </h1>
              {report && <StatusBadge status={overallStatus} />}
            </div>
            <p className="text-xs text-[var(--text-muted)] font-medium mt-1">
              Window: {windowDays == null ? 'Not Available' : (
                <><span className="font-mono text-[var(--text-primary)]">{window.startDate}</span> to <span className="font-mono text-[var(--text-primary)]">{window.endDate}</span> ({windowDays} days)</>
              )}
            </p>
          </div>
        </div>

        <button
          onClick={loadDataHealth}
          className="gp-button-secondary self-start md:self-auto text-xs"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Re-evaluate Audit</span>
        </button>
      </div>

      {/* Priority Actionable Blockers & Warnings */}
      {(!report || blockers.length > 0 || warnings.length > 0) && (
        <SectionCard
          title="Priority Action Items"
          subtitle="Ranked by commercial and financial reporting impact"
        >
          <div className="space-y-3">
            {!report && <p className="text-sm text-[var(--text-muted)]" role="status">Not Available</p>}
            {[...blockers, ...warnings].map((item, idx) => (
              <div 
                key={idx}
                className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  item.severity === 'BLOCKER' 
                    ? 'bg-rose-500/5 border-rose-500/20' 
                    : 'bg-amber-500/5 border-amber-500/20'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={item.severity} size="xs" />
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      {item.title}
                    </span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">
                      ({item.sourceSystem})
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {item.explanation}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {item.affectedAmount > 0 && (
                    <div className="text-right">
                      <div className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Affected Amount</div>
                      <div className="text-xs font-mono font-bold text-[var(--text-primary)]">
                        {formatIndianCurrency(item.affectedAmount)}
                      </div>
                    </div>
                  )}
                  {item.targetLink && (
                    <button
                      onClick={() => {
                        if (item.targetLink.includes('products')) setActiveSection('products');
                        else if (item.targetLink.includes('attribution')) setActiveSection('connections');
                        else if (item.targetLink.includes('costs')) setActiveSection('costs');
                        else setActiveSection('data-health');
                      }}
                      className="gp-button-primary text-xs shrink-0"
                    >
                      <span>Fix Now</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Domain Reconciliation Cards */}
      <div className="space-y-4">
        <h2 className="text-sm font-black uppercase tracking-wider text-[var(--text-muted)]">
          Reconciliation by Financial Domain
        </h2>

        <div className="grid grid-cols-1 gap-4">
          {domains.map(domain => {
            const Icon = domain.icon;
            const isExpanded = expandedDomain === domain.id;

            return (
              <div 
                key={domain.id}
                className="gp-card overflow-hidden transition-all"
              >
                <div 
                  onClick={() => setExpandedDomain(isExpanded ? null : domain.id)}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer hover:bg-[var(--hover)]/40 transition select-none"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="p-2.5 rounded-xl bg-[var(--surface-subtle)] text-[var(--brand-primary)] shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">{domain.title}</h3>
                        {report && <StatusBadge status={domain.status} size="xs" />}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5 font-medium">
                        {report ? domain.summary : 'Not Available'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center">
                    {domain.action && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveSection(domain.action.link);
                        }}
                        className="text-xs font-bold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1 mr-2"
                      >
                        <span>{domain.action.label}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                    <button className="p-1 text-[var(--text-muted)]">
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="p-5 border-t border-[var(--border)] bg-[var(--surface-subtle)]/30 grid grid-cols-2 sm:grid-cols-4 gap-4 animate-in fade-in-50 duration-150">
                    {domain.metrics.map((m, idx) => (
                      <div key={idx} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                          <span>{m.label}</span>
                          <InfoTooltip metricKey={m.metricKey || m.label} />
                        </div>
                        <div className="mt-1">
                          {!report || (m.value == null && !m.state) ? <span className="text-sm text-[var(--text-muted)]">Not Available</span> : (
                            <FinancialValue
                              value={m.value}
                              type={m.type || 'number'}
                              state={m.state || 'VALID'}
                              size="md"
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

    </div>
  );
}

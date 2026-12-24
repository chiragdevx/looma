import React, { useState } from 'react';
import { 
  ChevronDown, 
  TrendingUp, 
  Package, 
  Truck, 
  Megaphone, 
  CheckCircle2, 
  Layers,
  ArrowRight
} from 'lucide-react';
import { formatIndianCurrency, formatPercentage } from '../ui/FinancialValue';
import CalculationPopover from './CalculationPopover';
import {
  Step1RevenueChart,
  Step2CostChart,
  Step3GrossMarginChart,
  Step4LogisticsFeesChart,
  Step5DirectMarginChart,
  Step6MarketingChart,
  Step7OperatingEbitdaChart
} from './WaterfallStepCharts';

/**
 * SimpleProfitSteps - 5 Simple Steps From Sales to Net Profit
 * 
 * Crystal clear to any 15-year-old child:
 * Every step clearly shows:
 * - What happened
 * - What was subtracted
 * - How much profit is left at this checkpoint
 * - An interactive visual chart
 */
export default function SimpleProfitSteps({
  isProjected = true,
  portfolio = {},
  inTransitGmv = 0,
  inTransitOrders = 0,
  reconData = {},
  overheads = 0,
  rawOverheads = 0,
  overheadsByCategory = {},
  overheadsBreakdown = [],
  includeFixedExpenses = true,
  salesUnavailable = false,
  deliveredRevenueUnavailable = salesUnavailable,
  goodsCostUnavailable = salesUnavailable,
  shippingUnavailable = false,
  recordedShipping = [],
  feesUnavailable = false,
  adsUnavailable = false,
  outcomeUnavailable = false,
  calculations = null
}) {
  const [openStep, setOpenStep] = useState(1); // One step open at a time for focus, or toggle

  const toggleStep = (stepIdx) => {
    setOpenStep(openStep === stepIdx ? null : stepIdx);
  };

  // Values
  const placedGmv = isProjected ? (portfolio.grossPlacedGmv || 0) : (portfolio.grossSalesActivity || 0);
  // Revenue after removing output GST collected from customers (remitted, not earned)
  const deliveredRev = isProjected ? portfolio.projectedBaseNetRevenue ?? null : portfolio.netSalesExGst ?? null;
  const salesGst = isProjected ? portfolio.projectedOutputGst ?? null : portfolio.outputGstActivity ?? null;
  const netSalesGross = isProjected ? portfolio.projectedDeliveredRevenue ?? null : portfolio.netSalesActivity ?? null;
  const cogs = isProjected ? (portfolio.projectedCogs || 0) : (portfolio.netCogsActivity || 0);
  const packaging = isProjected ? (portfolio.portfolioProjectedPackaging ?? portfolio.projectedPackagingCost ?? 0) : (portfolio.grossPackagingActivity ?? 0);
  const cm1 = isProjected ? portfolio.projectedCm1 ?? null : portfolio.cm1Activity ?? null;
  const freight = portfolio.expectedFreightMetadata;
  // Courier GST with a verified split is claimable input credit, so profit uses the ex-GST courier cost
  const shipping = isProjected
    ? portfolio.projectedShippingNetOfGst ?? portfolio.projectedShippingFreight
    : portfolio.actualLogisticsNetOfGst ?? portfolio.actualLogistics;
  const pgFees = isProjected ? portfolio.projectedPgFees : portfolio.actualPgFees;
  const checkoutFees = isProjected ? portfolio.projectedCheckoutFees : portfolio.actualCheckoutFees;
  const fees = pgFees == null || checkoutFees == null ? null : pgFees + checkoutFees;
  const cm2 = isProjected ? portfolio.projectedCm2 ?? null : portfolio.cm2Activity ?? null;
  const adSpend = isProjected ? (portfolio.metaSpend ?? (portfolio.metaBaseSpend ? Number((portfolio.metaBaseSpend * 1.18).toFixed(2)) : 0)) : (portfolio.actualMetaSpend ?? portfolio.metaSpend ?? 0);
  const metaBaseSpend = portfolio.metaBaseSpend;
  const metaGst = portfolio.metaGst;
  const cm3 = isProjected ? portfolio.projectedCm3 ?? null : portfolio.cm3Activity ?? null;
  const ebitda = includeFixedExpenses
    ? (isProjected ? portfolio.projectedEbitda : portfolio.liveOperatingEbitda ?? portfolio.ebitda)
    : (isProjected ? portfolio.projectedCm3 : portfolio.cm3Activity ?? portfolio.cm3);
  const marketingCosts = portfolio.marketingCosts ?? null;
  const roas = netSalesGross != null && adSpend > 0 ? Number((netSalesGross / adSpend).toFixed(2)) : null;
  const shareOfSales = (amount, digits = 0) => netSalesGross > 0 && amount != null ? `${((amount / netSalesGross) * 100).toFixed(digits)}%` : '—';
  const deliveryRate = isProjected ? (portfolio.canonicalDeliveryRate ?? portfolio.portfolioProjectedDeliveryRate) : portfolio.actualClosedDeliveryRate;

  const steps = [
    {
      id: 1,
      title: isProjected ? 'Step 1: Orders Placed → Delivered Sales (ex-GST)' : 'Step 1: Orders Received (Shopify) → Net Sales (ex-GST)',
      shortLabel: 'Sales Money In',
      amountLeft: deliveredRev,
      amountLabel: isProjected ? 'Delivered Sales after GST' : 'Net Sales after GST',
      deduction: deliveredRev == null ? null : placedGmv - deliveredRev,
      deductionLabel: isProjected ? 'Lost to RTO & Non-Delivery + GST on Sales' : 'Lost to RTO, Refunds + GST on Sales',
      tag: isProjected
        ? `${deliveryRate}% Delivery Rate`
        : `${placedGmv > 0 && netSalesGross != null ? ((netSalesGross / placedGmv) * 100).toFixed(0) : 0}% Realized`,
      tagColor: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
      icon: TrendingUp,
      plainExplanation: isProjected
        ? `Customers ordered ${formatIndianCurrency(placedGmv)} worth of products. Based on model delivery rates (${deliveryRate}%), ${formatIndianCurrency(netSalesGross)} is projected in delivered sales, of which ${formatIndianCurrency(salesGst)} is GST collected for the government.`
        : `Customers ordered ${formatIndianCurrency(placedGmv)} worth of products on Shopify. Fulfillment records show ${formatIndianCurrency(portfolio.rtoReturnsReversal || 0)} in RTO returns and ${formatIndianCurrency(portfolio.refundReversal || 0)} in refunds, leaving ${formatIndianCurrency(netSalesGross)} in Net Sales, of which ${formatIndianCurrency(salesGst)} is GST collected for the government.`,
      renderChart: () => (
        <Step1RevenueChart
          isProjected={isProjected}
          data={{
            grossPlacedGmv: placedGmv,
            grossSales: placedGmv,
            outputGst: salesGst,
            rtoLeakage: netSalesGross == null ? null : Math.max(0, placedGmv - netSalesGross),
            rtoReturns: portfolio.rtoReturnsReversal || 0,
            inTransitGmv: inTransitGmv,
            inTransitOrders: inTransitOrders,
            deliveredBaseRevenue: netSalesGross,
            netSales: netSalesGross
          }}
        />
      )
    },
    {
      id: 2,
      title: 'Step 2: Making & Packing The Products',
      shortLabel: 'Product Costs',
      amountLeft: cm1,
      amountLabel: 'Gross Profit Left',
      deduction: cogs + packaging,
      deductionLabel: 'Cost of Products & Boxes',
      tag: `${shareOfSales(cm1)} Gross Margin`,
      tagColor: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
      icon: Package,
      plainExplanation: `Making the products cost ₹${Math.round(cogs).toLocaleString('en-IN')} (restocked RTO units credited back) and packaging boxes cost ₹${Math.round(packaging).toLocaleString('en-IN')}. After paying this, you have ₹${Math.round(cm1).toLocaleString('en-IN')} in Gross Profit left.`,
      renderChart: () => (
        <Step2CostChart
          isProjected={isProjected}
          data={{ cogs, packaging }}
        />
      )
    },
    {
      id: 3,
      title: 'Step 3: Courier Delivery & Payment Fees',
      shortLabel: 'Delivery & Fees',
      amountLeft: cm2,
      amountLabel: 'Direct Profit Left',
      deduction: shipping == null || fees == null ? null : shipping + fees,
      deductionLabel: 'Courier & Gateway Charges',
      tag: `${shareOfSales(cm2)} Direct Margin`,
      tagColor: 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20',
      icon: Truck,
      plainExplanation: shippingUnavailable || feesUnavailable || shipping == null || fees == null
        ? 'The total needs both courier charges and payment fees. Available figures are shown below.'
        : `Courier cost is ${formatIndianCurrency(shipping)}. Payment fees are ${formatIndianCurrency(fees)}.`,
      renderChart: () => (
        <Step4LogisticsFeesChart
          isProjected={isProjected}
          data={{
            shipping: shippingUnavailable ? null : shipping,
            recordedShipping: shippingUnavailable ? recordedShipping : [],
            forwardFreight: isProjected ? freight?.expectedForwardFreight ?? freight?.baseFreight : portfolio.forwardFreight,
            rtoFreight: isProjected ? freight?.expectedRtoFreight : portfolio.rtoFreight,
            courierGst: isProjected ? freight?.expectedCourierGst ?? freight?.courierGst : portfolio.courierGst,
            codCharges: isProjected ? freight?.expectedCodCharges : portfolio.codCharges,
            weightAdjustment: isProjected ? freight?.expectedWeightDiscrepancy : portfolio.weightDiscrepancy,
            pgFees: salesUnavailable ? null : pgFees,
            checkoutFees: salesUnavailable ? null : checkoutFees
          }}
        />
      )
    },
    {
      id: 4,
      title: 'Step 4: Facebook & Instagram Ads (incl. 18% GST)',
      shortLabel: 'Marketing Spend',
      amountLeft: cm3,
      amountLabel: 'Profit After Ads',
      deduction: adSpend,
      deductionLabel: 'Meta Ad Spend (incl. 18% GST)',
      tag: roas != null ? `${roas}x ROAS` : 'Ad Efficiency',
      tagColor: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20',
      icon: Megaphone,
      plainExplanation: `Meta advertising cost ${formatIndianCurrency(adSpend)}${roas != null ? ` (${roas}x ROAS)` : ''}. Profit after ads is ${formatIndianCurrency(cm3)}.`,
      renderChart: () => (
        <Step6MarketingChart
          isProjected={isProjected}
          data={{
            sales: netSalesGross,
            marketingCosts,
            directProfit: cm2,
            cm2: cm2,
            adSpend,
            metaBaseSpend,
            metaGst,
            cm3,
            roas
          }}
        />
      )
    },
    {
      id: 5,
      title: includeFixedExpenses 
        ? (() => {
            const activeCategoryKeys = Object.keys(overheadsByCategory || {}).filter(k => (overheadsByCategory[k] || 0) > 0);
            if (activeCategoryKeys.length === 1) {
              const k = activeCategoryKeys[0];
              const name = k === 'SOFTWARE' ? 'Software & Tools' : (k === 'RENT' ? 'Rent' : (k === 'SALARIES' ? 'Salaries' : k));
              return `Step 5: ${name} & Final Net Profit`;
            }
            return 'Step 5: Fixed Overheads & Final Net Profit';
          })()
        : 'Step 5: Net Operating Profit (Fixed Overheads Excluded)',
      shortLabel: includeFixedExpenses ? 'Final Take-Home' : 'CM3 Operating Profit',
      amountLeft: ebitda,
      amountLabel: includeFixedExpenses ? 'Net Profit in Bank' : 'Profit before Overheads',
      deduction: overheads,
      deductionLabel: includeFixedExpenses 
        ? (() => {
            const activeCategoryKeys = Object.keys(overheadsByCategory || {}).filter(k => (overheadsByCategory[k] || 0) > 0);
            if (activeCategoryKeys.length === 1) {
              const k = activeCategoryKeys[0];
              return k === 'SOFTWARE' ? 'Fixed Software & Tools' : (k === 'RENT' ? 'Fixed Shop Rent' : (k === 'SALARIES' ? 'Fixed Salaries & Payroll' : `Fixed ${k}`));
            }
            if (activeCategoryKeys.length > 1) {
              return `Fixed ${activeCategoryKeys.slice(0, 3).map(k => k === 'SOFTWARE' ? 'Software' : (k === 'RENT' ? 'Rent' : (k === 'SALARIES' ? 'Salaries' : k))).join(', ')}`;
            }
            return 'Fixed Operating Overheads';
          })()
        : `Fixed Overheads Excluded (₹${Math.round(rawOverheads || 0).toLocaleString('en-IN')})`,
      tag: `${shareOfSales(ebitda, 1)} ${includeFixedExpenses ? 'Net Margin' : 'CM3 Margin'}`,
      tagColor: ebitda >= 0 ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
      icon: CheckCircle2,
      plainExplanation: includeFixedExpenses
        ? `After subtracting fixed overheads (₹${Math.round(overheads).toLocaleString('en-IN')}), your final operating take-home profit is ₹${Math.round(ebitda).toLocaleString('en-IN')}!`
        : `Profit before fixed expenses is ${formatIndianCurrency(ebitda)}.`,
      renderChart: () => (
        <Step7OperatingEbitdaChart
          isProjected={isProjected}
          data={{
            deliveredRevenue: deliveredRev,
            cogs: cogs + packaging,
            shipping,
            adSpend,
            fees,
            overheads,
            rawOverheads,
            overheadsByCategory,
            overheadsBreakdown,
            includeFixedExpenses,
            ebitda
          }}
        />
      )
    }
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
        <div>
          <h3 className="text-base sm:text-lg font-display font-extrabold text-[var(--text-primary)] tracking-tight">
            The 5 Simple Steps to Your Profit
          </h3>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] font-medium">
            Click any step to see exactly what was spent, what is left, and the visual chart:
          </p>
        </div>

        <button
          type="button"
          onClick={() => setOpenStep(openStep === 'ALL' ? null : 'ALL')}
          className="text-xs font-mono font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] transition self-start sm:self-auto"
        >
          {openStep === 'ALL' ? 'Collapse All' : 'Expand All'}
        </button>
      </div>

      <div className="space-y-3">
        {steps.map((step) => {
          const isOpen = openStep === 'ALL' || openStep === step.id;
          const deductionUnavailable = step.deduction == null
            || (step.id === 1 && (salesUnavailable || deliveredRevenueUnavailable || outcomeUnavailable))
            || (step.id === 2 && goodsCostUnavailable)
            || (step.id === 3 && (step.deduction == null || shippingUnavailable || feesUnavailable || salesUnavailable))
            || (step.id === 4 && adsUnavailable);
          const amountUnavailable = step.amountLeft == null || outcomeUnavailable || deliveredRevenueUnavailable
            || (step.id >= 2 && goodsCostUnavailable)
            || (step.id >= 3 && (shippingUnavailable || feesUnavailable || shipping == null || fees == null))
            || (step.id >= 4 && adsUnavailable)
            || (step.id === 5 && ebitda == null);
          const showStepDetails = step.id === 3 || !amountUnavailable;
          const Icon = step.icon;

          return (
            <div
              key={step.id}
              className={`rounded-2xl border transition-all duration-200 overflow-hidden bg-[var(--surface)] ${
                isOpen 
                  ? 'border-[var(--brand-primary)]/40 shadow-sm ring-1 ring-[var(--brand-primary)]/15' 
                  : 'border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              {/* Clickable Header Bar */}
              <div
                onClick={() => toggleStep(step.id)}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer select-none active:scale-[0.995] transition-transform"
                role="button"
                tabIndex={0}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-mono font-bold text-sm shrink-0 ${
                    isOpen 
                      ? 'bg-[var(--brand-primary)] text-white shadow-xs' 
                      : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]'
                  }`}>
                    {step.id}
                  </div>

                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm sm:text-base font-bold text-[var(--text-primary)] tracking-tight">
                        {step.title}
                      </h4>
                      <CalculationPopover calc={calculations?.[step.id]} />
                      <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${step.tagColor}`}>
                        {amountUnavailable ? 'Not Available' : step.tag}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] font-medium">
                      Subtracted: <span className="font-mono text-rose-500 font-bold">{deductionUnavailable ? 'Not Available' : `-${formatIndianCurrency(step.deduction)}`}</span> ({step.deductionLabel})
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--border)]/50">
                  <div className="text-left sm:text-right">
                    <span className="text-[10px] uppercase font-mono text-[var(--text-muted)] block">
                      {step.amountLabel}
                    </span>
                    <span className={`text-lg sm:text-xl font-mono font-black tabular-nums ${
                      step.amountLeft >= 0 ? 'text-[var(--text-primary)]' : 'text-rose-600 dark:text-rose-400'
                    }`}>
                      {amountUnavailable ? 'Not Available' : formatIndianCurrency(step.amountLeft)}
                    </span>
                  </div>

                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-muted)] bg-[var(--surface-subtle)] border border-[var(--border)] transition-transform duration-200 ${
                    isOpen ? 'rotate-180 text-[var(--text-primary)]' : ''
                  }`}>
                    <ChevronDown className="w-4 h-4" />
                  </div>
                </div>
              </div>

              {/* Expandable Body */}
              {isOpen && (
                <div className="border-t border-[var(--border)] bg-[var(--surface-subtle)]/40 p-5 sm:p-6 space-y-5 animate-in fade-in duration-150">
                  {/* Plain English Story Box */}
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-start gap-3">
                    <div className="p-1.5 rounded-lg bg-[var(--surface-subtle)] text-[var(--brand-primary)] shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] font-medium leading-relaxed">
                      {showStepDetails ? step.plainExplanation : 'Not Available'}
                    </p>
                  </div>

                  {/* The Step Visual Chart */}
                  <div className="pt-1">
                    {showStepDetails ? step.renderChart() : <p className="text-sm text-[var(--text-muted)]">Not Available</p>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

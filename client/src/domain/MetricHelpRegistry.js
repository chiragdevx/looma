/**
 * LOOMA Canonical Global Metric Help Registry
 * Single Source of Truth for all financial, operational, and predictive metrics.
 * 
 * Every metric definition includes:
 * 1. Title & Category
 * 2. Classification Type (Actual Event Ledger | Projected Model | Source Verified | Manual Config | Dynamic System)
 * 3. Data Source (Shopify | Shiprocket | Meta Ads | Product Cost History | Tenant Config)
 * 4. Exact Mathematical Formula
 * 5. Date Basis (Order Date | Posting/Charge Date | Cohort Date | Selected Range)
 * 6. Grain (Portfolio | SKU | Order | Shipment | Customer | Month)
 * 7. Meaning / Description
 * 8. Provenance & Hierarchy Fallback
 * 9. Limitations & Caveats
 */

export const METRIC_HELP_REGISTRY = {
  // ==========================================
  // 1. LIVE ACTUALS (EVENT LEDGER) METRICS
  // ==========================================
  grossSalesActivity: {
    title: 'Gross Sales Activity',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Shopify Admin Orders API',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio & SKU level',
    meaning: 'The sum of all gross merchandise value (GMV) recognized on qualifying commercial sales placed within the selected period.',
    formula: 'SUM(line_item.quantity × line_item.price) for all qualifying non-draft orders placed in period',
    provenance: 'Source Verified from Shopify commercial transactions. Zero projections.',
    limitations: 'Includes orders that may later be cancelled, refunded, or returned to origin (reversals are tracked as separate accounting events).'
  },

  netSalesActivity: {
    title: 'Net Sales Activity (Actual Net Revenue)',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Shopify Orders & Shiprocket Fulfillment Events',
    dateBasis: 'Transaction Event Dates',
    grain: 'Portfolio & SKU level',
    meaning: 'Realized gross sales activity minus revenue reversals from order cancellations, customer refunds, and confirmed Final RTOs occurring in the period.',
    formula: 'Gross Sales Activity - (Cancellation Reversals + Customer Refunds + Final RTO Revenue Reversals)',
    provenance: 'Source Verified accounting event ledger.',
    limitations: 'If cancellations/RTOs exceed new sales on a given day, net sales activity can be negative.'
  },

  grossCogsActivity: {
    title: 'Gross Recognized COGS',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Product Landed Cost History + Shopify Sale Events',
    dateBasis: 'Order Creation Date',
    grain: 'SKU × Order line',
    meaning: 'The total landed manufacturing and packaging cost recognized on all product units sold within the selected period.',
    formula: 'SUM(quantity × effective_landed_cogs_on_order_date)',
    provenance: 'Effective-dated historical landed cost from Product Cost History.',
    limitations: 'Requires configured landed unit COGS. If COGS is missing, flagged as Incomplete Coverage.'
  },

  rtoCogsReversal: {
    title: 'Final RTO COGS Reversal',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Shiprocket Fulfillment Terminal Events + Historical Cost',
    dateBasis: 'Terminal Final RTO Completion Date',
    grain: 'Order × SKU',
    meaning: 'COGS previously recognized that is credited/reversed back into inventory when a shipment reaches a confirmed terminal Final RTO.',
    formula: 'SUM(returned_quantity × original_effective_unit_cogs) for confirmed Final RTOs completed in period',
    provenance: 'Calculated from terminal Shiprocket status (RTO_DELIVERED, RETURNED_TO_ORIGIN_TERMINAL).',
    limitations: 'Applies strictly to terminal RTOs. Does not reverse for in-transit or active NDR shipments.'
  },

  netCogsActivity: {
    title: 'Net Activity COGS',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Product Cost History + Shopify Sales + Shiprocket RTOs',
    dateBasis: 'Transaction Event Dates',
    grain: 'Portfolio & SKU level',
    meaning: 'The net inventory cost recognized in the period: Gross COGS on new sales minus COGS credited back from genuine Final RTOs.',
    formula: 'Gross Recognized COGS - Final RTO COGS Reversals - Return COGS Reversals',
    provenance: 'Actual event ledger matching transaction dates.',
    limitations: 'Can become negative if RTO inventory recoveries from earlier periods exceed new sales COGS in the current window.'
  },

  actualLogistics: {
    title: 'Actual Logistics & Shipping Charges',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Shiprocket Logistics API Ledger',
    dateBasis: 'Courier Charge / Deduction Posting Date',
    grain: 'AWB / Shipment deduction level',
    meaning: 'Total actual courier freight, COD charges, weight discrepancies, and logistics deductions posted during the selected period.',
    formula: 'SUM(forward_freight + rto_freight + cod_charges + weight_discrepancies + courier_gst)',
    provenance: 'Source Verified from Shiprocket financial deductions.',
    limitations: 'Reflects charges on the day they occur. Freight charges may belong to orders placed in earlier periods.'
  },

  forwardFreight: {
    title: 'Forward Delivery Freight',
    category: 'Logistics',
    type: 'Actual Event Ledger',
    source: 'Shiprocket Ledger (forward_freight)',
    dateBasis: 'Courier Charge Posting Date',
    grain: 'Shipment / AWB',
    meaning: 'The direct transportation freight charge billed by courier partners to dispatch a parcel from warehouse to customer destination.',
    formula: 'SUM(forward_freight) posted in period',
    provenance: 'Shiprocket Courier Invoices.',
    limitations: 'Subject to subsequent weight dispute or audit adjustments.'
  },

  rtoFreight: {
    title: 'Return to Origin (RTO) Freight',
    category: 'Logistics',
    type: 'Actual Event Ledger',
    source: 'Shiprocket Ledger (rto_freight)',
    dateBasis: 'Courier Charge Posting Date',
    grain: 'Shipment / AWB',
    meaning: 'The reverse transportation fee charged by the courier when a parcel fails delivery and is returned to origin.',
    formula: 'SUM(rto_freight) posted in period',
    provenance: 'Shiprocket Courier Invoices.',
    limitations: 'Incurred only on failed delivery attempts resulting in terminal return.'
  },

  courierGst: {
    title: 'Courier Logistics GST (18%)',
    category: 'Logistics / Taxes',
    type: 'Statutory Invoice Tax',
    source: 'Shiprocket Ledger (gst_deducted)',
    dateBasis: 'Courier Charge Posting Date',
    grain: 'Shipment / AWB',
    meaning: 'The 18% Goods and Services Tax charged on courier transportation and COD handling fees.',
    formula: 'SUM(gst_deducted) = SUM(base_freight × 0.18)',
    provenance: 'Source Supported GST invoice line item.',
    limitations: 'Eligible for provisional management input tax credit (ITC) offsetting.'
  },

  actualRoas: {
    title: 'Actual ROAS (Return on Ad Spend)',
    category: 'Live Actuals',
    type: 'Actual Metric',
    source: 'Shopify Sales Ledger & Meta Marketing API',
    dateBasis: 'Selected Period',
    grain: 'Portfolio & Attributed SKU level',
    meaning: 'The actual net sales revenue generated per ₹1 of advertising spend incurred during the selected period.',
    formula: 'Net Sales Activity / Attributed Meta Base Spend',
    provenance: 'Source Verified revenue / Meta API spend.',
    limitations: 'ROAS measures advertising revenue efficiency, NOT bottom-line profit.'
  },

  actualRoi: {
    title: 'Actual ROI (Return on Investment)',
    category: 'Live Actuals',
    type: 'Actual Metric',
    source: 'Unified Live Actuals Event Ledger',
    dateBasis: 'Selected Period',
    grain: 'Portfolio & SKU level',
    meaning: 'The percentage profit generated relative to the total direct capital invested across COGS, logistics, payment gateway fees, and advertising.',
    formula: '(Live Operating EBITDA / (Net Activity COGS + Actual Logistics + Payment Fees + Meta Spend + Overheads)) × 100',
    provenance: 'Calculated from actual event-ledger cash flows.',
    limitations: 'Denominator is strictly invested direct cost (never revenue). Shows — if total invested cost is ₹0.'
  },

  liveOperatingEbitda: {
    title: 'Live Operating EBITDA (CM3 / Profit)',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Unified Live Actuals Financial Bridge',
    dateBasis: 'Selected Period',
    grain: 'Portfolio & SKU level',
    meaning: 'Actual operating profit realized in the period after deducting Net COGS, actual logistics freight, payment fees, Meta ad spend, and operating overheads.',
    formula: 'Net Sales Activity - Net Activity COGS - Actual Logistics - Payment Gateway Fees - Magic Checkout Fees - Meta Spend - Operating Overheads',
    provenance: 'Complete single-source transaction ledger.',
    limitations: 'Pre-tax management operating profit. Does not include statutory non-operating income.'
  },

  cm1Activity: {
    title: 'Live Activity CM1 (Gross Contribution)',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Live Actuals Financial Bridge',
    dateBasis: 'Transaction Event Dates',
    grain: 'Portfolio & SKU level',
    meaning: 'Net sales revenue remaining after deducting landed manufacturing and packaging cost of goods sold.',
    formula: 'Net Sales Activity - Net Activity COGS',
    provenance: 'Reconciled transaction ledger.',
    limitations: 'Does not deduct shipping or marketing expenses.'
  },

  cm2Activity: {
    title: 'Live Activity CM2 (Direct Contribution)',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Live Actuals Financial Bridge',
    dateBasis: 'Transaction Event Dates',
    grain: 'Portfolio & SKU level',
    meaning: 'Contribution profit after deducting variable fulfillment logistics and payment processing gateway fees.',
    formula: 'CM1 Activity - Actual Logistics - Payment Gateway Fees - Magic Checkout Fees',
    provenance: 'Reconciled transaction ledger.',
    limitations: 'Excludes performance advertising spend.'
  },

  cm3Activity: {
    title: 'Live Activity CM3 (Marketing Contribution)',
    category: 'Live Actuals',
    type: 'Actual Event Ledger',
    source: 'Live Actuals Financial Bridge',
    dateBasis: 'Transaction Event Dates',
    grain: 'Portfolio & SKU level',
    meaning: 'Contribution profit remaining after direct Meta marketing and performance ad spend.',
    formula: 'CM2 Activity - Attributed Meta Base Spend',
    provenance: 'Reconciled transaction ledger.',
    limitations: 'Equal to Live Operating EBITDA prior to fixed operational overhead allocation.'
  },

  // ==========================================
  // 2. PROJECTED P&L (COHORT MODEL) METRICS
  // ==========================================
  placedOrders: {
    title: 'Demand Placed Orders',
    category: 'Commerce / Projected',
    type: 'Source Verified',
    source: 'Shopify Admin Orders API',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Total commercial customer orders placed within the selected reporting window.',
    formula: 'COUNT(DISTINCT shopify_order_id) for qualifying placed orders',
    provenance: 'Shopify Admin API transactions.',
    limitations: 'Represents top-of-funnel checkout demand prior to delivery maturity.'
  },

  demandPlacedRoas: {
    title: 'Demand Placed ROAS',
    category: 'Overview / Marketing',
    type: 'Top-of-Funnel Metric',
    source: 'Shopify Placed GMV / Meta Marketing API',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio level',
    meaning: 'The gross checkout merchandise value placed per ₹1 of Meta advertising spend.',
    formula: 'Gross Placed GMV / Attributed Meta Base Spend',
    provenance: 'Gross placed demand efficiency metric.',
    limitations: 'Does NOT account for failed deliveries, RTOs, or returns.'
  },

  projectedDeliveredRevenue: {
    title: 'Projected Delivered Revenue',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Shopify Placed Orders × Canonical Delivery Rate Engine',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio, SKU & Payment Mode',
    meaning: 'Expected gross revenue to be collected once placed orders complete fulfillment, based on canonical historical delivery rate baselines.',
    formula: 'SUM(paymentMode_placed_gmv × applicable_delivery_rate)',
    provenance: 'Resolved via Canonical Delivery Rate Engine (Frozen snapshots for closed months, Live Engine for active cohorts).',
    limitations: 'Forward-looking predictive model for cohort realization.'
  },

  projectedCogs: {
    title: 'Projected Landed COGS',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Product Cost History × Expected Delivered Units',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'SKU level',
    meaning: 'Estimated cost of goods for units expected to successfully reach delivery (RTO units are assumed recoverable).',
    formula: 'Expected Delivered Units × Effective Landed Unit COGS',
    provenance: 'Derived from Product Cost History effective on order date.',
    limitations: 'Assumes damaged RTO rate follows configured return loss assumption.'
  },

  projectedShippingFreight: {
    title: 'Shipping & RTO Cost',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Shiprocket Historical Billing (GST-Inclusive)',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: "Estimated logistics cost based on the tenant's historical GST-inclusive Shiprocket cost per shipment.",
    formula: 'Projected Qualified Shipments × Historical Effective Shipping Cost Per Shipment (GST-Inclusive)',
    provenance: 'Primary: SKU & Tenant Effective Rate per Qualified Shipment (GST-Inclusive). Fallback: Configured Tenant Logistics Fallback.',
    limitations: 'Subject to post-manifest courier weight audit adjustments.'
  },
  shippingAndRtoCost: {
    title: 'Shipping & RTO Cost',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Shiprocket Historical Billing (GST-Inclusive)',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: "Estimated logistics cost based on the tenant's historical GST-inclusive Shiprocket cost per shipment.",
    formula: 'Projected Qualified Shipments × Historical Effective Shipping Cost Per Shipment (GST-Inclusive)',
    provenance: 'Primary: SKU & Tenant Effective Rate per Qualified Shipment (GST-Inclusive). Fallback: Configured Tenant Logistics Fallback.',
    limitations: 'Subject to post-manifest courier weight audit adjustments.'
  },

  projectedRoas: {
    title: 'Projected ROAS',
    category: 'Projected P&L',
    type: 'Projected Metric',
    source: 'Projected Delivered Revenue / Meta Base Spend',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & Attributed SKU level',
    meaning: 'The expected delivered revenue realization per ₹1 of advertising spend.',
    formula: 'Projected Delivered Revenue / Meta Base Spend',
    provenance: 'Projected Revenue model / Meta Marketing API.',
    limitations: 'Predictive revenue efficiency.'
  },

  projectedRoi: {
    title: 'Projected ROI',
    category: 'Projected P&L',
    type: 'Projected Metric',
    source: 'Unified Projected P&L Model',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Expected return on invested capital once the entire cohort completes fulfillment.',
    formula: '(Projected EBITDA / (Projected COGS + Expected Shipping + Projected Fees + Meta Spend + Overheads)) × 100',
    provenance: 'Calculated from canonical projected financial hierarchy.',
    limitations: 'Denominator is strictly expected invested direct costs.'
  },

  projectedEbitda: {
    title: 'Projected Operating EBITDA',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Canonical Projected Financial Bridge',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Expected operating cash profit generated by the placed order cohort after fulfillment realization.',
    formula: 'Projected Base Net Revenue - Projected COGS - Expected Logistics - Projected PG/Checkout Fees - Meta Spend - Overheads',
    provenance: 'Single-source cohort projection model.',
    limitations: 'Predictive management earnings.'
  },

  // ==========================================
  // 3. DELIVERY RATE ENGINE & ASSUMPTIONS
  // ==========================================
  blendedDeliveryRate: {
    title: 'Current Blended Delivery Rate',
    category: 'Delivery Rate Engine',
    type: 'Canonical Forward Assumption',
    source: 'Current Delivery Rate Engine (Single Source of Truth)',
    dateBasis: 'Date-Invariant Forward Realization Assumption',
    grain: 'SKU level',
    meaning: 'Current forward-looking blended delivery assumption supplied directly by the Delivery Rate Engine. This value is the same everywhere in LOOMA and does not change by historical month.',
    formula: 'Order-weighted combination of current COD and Prepaid canonical delivery models: ((COD Orders × COD Rate) + (Prepaid Orders × Prepaid Rate)) / Total Orders',
    provenance: 'Supplied directly by Delivery Rate Engine. Sourced from lifetime terminal outcomes (≥ 10 closed cases) or manual overrides.',
    limitations: 'Date-invariant forward model parameter; changing reporting date ranges does not alter this SKU delivery rate assumption.'
  },

  currentBlendedRate: {
    title: 'Current Blended Delivery Rate',
    category: 'Delivery Rate Engine',
    type: 'Canonical Forward Assumption',
    source: 'Current Delivery Rate Engine (Single Source of Truth)',
    dateBasis: 'Date-Invariant Forward Realization Assumption',
    grain: 'SKU level',
    meaning: 'Current forward-looking blended delivery assumption supplied directly by the Delivery Rate Engine. This value is the same everywhere in LOOMA and does not change by historical month.',
    formula: 'Order-weighted combination of current COD and Prepaid canonical delivery models: ((COD Orders × COD Rate) + (Prepaid Orders × Prepaid Rate)) / Total Orders',
    provenance: 'Supplied directly by Delivery Rate Engine. Sourced from lifetime terminal outcomes (≥ 10 closed cases) or manual overrides.',
    limitations: 'Date-invariant forward model parameter; changing reporting date ranges does not alter this SKU delivery rate assumption.'
  },

  cohortRealization: {
    title: 'Historical Cohort Realization',
    category: 'Monthly Delivery History',
    type: 'Historical Cohort Audit',
    source: 'Monthly Fulfillment Ledger (Frozen / Resolved Cohorts)',
    dateBasis: 'Monthly Placed Order Cohort',
    grain: 'Month × SKU',
    meaning: 'Historical fulfillment realization for orders placed in this month, based on actual terminal outcomes for the cohort. This is historical evidence and does not control current P&L assumptions.',
    formula: 'Delivered Orders / (Delivered Orders + Final RTO Orders) × 100 subject to payment mode mix',
    provenance: 'FROZEN immutable snapshots for closed historical months; OPEN for current active month.',
    limitations: 'Historical evidence only; strictly separated from the current forward-looking P&L delivery assumption.'
  },

  cohortRealizationRate: {
    title: 'Historical Cohort Realization',
    category: 'Monthly Delivery History',
    type: 'Historical Cohort Audit',
    source: 'Monthly Fulfillment Ledger (Frozen / Resolved Cohorts)',
    dateBasis: 'Monthly Placed Order Cohort',
    grain: 'Month × SKU',
    meaning: 'Historical fulfillment realization for orders placed in this month, based on actual terminal outcomes for the cohort. This is historical evidence and does not control current P&L assumptions.',
    formula: 'Delivered Orders / (Delivered Orders + Final RTO Orders) × 100 subject to payment mode mix',
    provenance: 'FROZEN immutable snapshots for closed historical months; OPEN for current active month.',
    limitations: 'Historical evidence only; strictly separated from the current forward-looking P&L delivery assumption.'
  },

  historicalMonthlyDeliveryRate: {
    title: 'Historical Cohort Realization',
    category: 'Monthly Delivery History',
    type: 'Historical Cohort Audit',
    source: 'Monthly Fulfillment Ledger (Frozen / Resolved Cohorts)',
    dateBasis: 'Monthly Placed Order Cohort',
    grain: 'Month × SKU',
    meaning: 'Historical fulfillment realization for orders placed in this month, based on actual terminal outcomes for the cohort. This is historical evidence and does not control current P&L assumptions.',
    formula: 'Delivered Orders / (Delivered Orders + Final RTO Orders) × 100 subject to payment mode mix',
    provenance: 'FROZEN immutable snapshots for closed historical months; OPEN for current active month.',
    limitations: 'Historical evidence only; strictly separated from the current forward-looking P&L delivery assumption.'
  },

  codDeliveryModel: {
    title: 'COD Delivery Rate Model',
    category: 'Delivery Rate Engine',
    type: 'Payment Mode Engine',
    source: 'Shiprocket Terminal COD Shipments',
    dateBasis: 'Historical Closed Shipments',
    grain: 'SKU level',
    meaning: 'The expected realization rate for Cash on Delivery shipments, modeling terminal delivery vs RTO.',
    formula: 'COD Delivered Orders / (COD Delivered Orders + COD Final RTO Orders) × 100',
    provenance: 'AUTO when terminal sample ≥ 10; otherwise MANUAL override or 50% fallback.',
    limitations: 'Only closed terminal outcomes qualify for the calculation denominator.'
  },

  prepaidDeliveryModel: {
    title: 'Prepaid Delivery Rate Model',
    category: 'Delivery Rate Engine',
    type: 'Payment Mode Engine',
    source: 'Shiprocket Terminal Prepaid Shipments',
    dateBasis: 'Historical Closed Shipments',
    grain: 'SKU level',
    meaning: 'The expected realization rate for Prepaid orders (typically 95% - 100%).',
    formula: 'Prepaid Delivered Orders / (Prepaid Delivered Orders + Prepaid Final RTO Orders) × 100',
    provenance: 'AUTO when terminal sample ≥ 10; otherwise MANUAL override or 100% fallback.',
    limitations: 'High delivery baseline due to pre-committed payment.'
  },

  activeNdrRecovery: {
    title: 'NDR Recovery Rate',
    category: 'Delivery Rate Engine',
    type: 'Dynamic System Calculation / Optional Manual Override',
    source: 'Shiprocket · Rolling 30 Days',
    dateBasis: 'Rolling Last 30 Days NDR Cohort',
    grain: 'Tenant level',
    meaning: 'Automatically calculated from forward NDR shipments that entered NDR during the last 30 days and have since reached a terminal outcome.',
    formula: 'Recovered NDR Deliveries ÷ Resolved NDR Cases × 100',
    provenance: 'AUTO from Shiprocket rolling 30-day resolved fulfillment history.',
    limitations: 'Currently unresolved NDR cases are excluded until their final outcome is known. If no resolved cases exist, surfaces INSUFFICIENT DATA without fabricating recovery.'
  },

  codDeliveryModel: {
    title: 'COD Expected Delivery Rate',
    category: 'Delivery Rate Engine',
    type: 'Dynamic Bayesian Forward Model',
    source: 'Shopify (COD Gateway) + Shiprocket Fulfillment History',
    dateBasis: 'Lifetime Fulfillment History',
    grain: 'Logistics SKU level',
    meaning: 'The expected eventual delivery rate for Cash on Delivery orders, incorporating realized terminal outcomes and dynamic NDR recovery.',
    formula: '[Delivered + (Active NDR × NDR Recovery Rate)] ÷ [Delivered + Final RTO + Active NDR] × 100',
    provenance: 'AUTO when terminal sample ≥ 10; otherwise explicit operator override.',
    limitations: 'New, in-transit, cancelled, and exception shipments are open or non-commerce and excluded until they become eligible outcomes.'
  },

  prepaidDeliveryModel: {
    title: 'Prepaid Expected Delivery Rate',
    category: 'Delivery Rate Engine',
    type: 'Dynamic Bayesian Forward Model',
    source: 'Shopify (Prepaid Gateway) + Shiprocket Fulfillment History',
    dateBasis: 'Lifetime Fulfillment History',
    grain: 'Logistics SKU level',
    meaning: 'The expected eventual delivery rate for Prepaid orders, incorporating realized terminal outcomes and dynamic NDR recovery.',
    formula: '[Delivered + (Active NDR × NDR Recovery Rate)] ÷ [Delivered + Final RTO + Active NDR] × 100',
    provenance: 'AUTO when terminal sample ≥ 10; otherwise explicit operator override.',
    limitations: 'New, in-transit, cancelled, and exception shipments are excluded until they reach eligible terminal or NDR states.'
  },

  blendedDeliveryRate: {
    title: 'Blended Expected Delivery Rate',
    category: 'Delivery Rate Engine',
    type: 'Order-Weighted Forward Model',
    source: 'Shopify Commercial Orders + Shiprocket Delivery Outcomes',
    dateBasis: 'Lifetime Fulfillment History',
    grain: 'Logistics SKU level',
    meaning: 'Blended Delivery Rate is weighted by actual eligible COD and Prepaid order counts. It is not a simple average of the two percentages.',
    formula: '[Expected COD Delivered + Expected Prepaid Delivered] ÷ [Eligible COD Orders + Eligible Prepaid Orders] × 100',
    provenance: 'Order-weighted canonical rate across payment modes.',
    limitations: 'Reflects the actual commercial order mix of the catalog product.'
  },

  autoQualifiedSkus: {
    title: 'Auto-Qualified Logistics SKUs',
    category: 'Delivery Rate Engine',
    type: 'Qualification Metric',
    source: 'Shiprocket Fulfillment Ledger',
    dateBasis: 'Lifetime Fulfillment History',
    grain: 'Logistics SKU level',
    meaning: 'Logistics SKUs with ≥10 lifetime terminal closed orders qualifying for dynamic AUTO delivery rate calculation.',
    formula: 'Count of distinct active logistics SKUs where (Delivered + Final RTO) ≥ 10',
    provenance: 'Deterministic sample qualification threshold.',
    limitations: 'SKUs with <10 closed orders require operator configuration or fall back to tenant defaults.'
  },

  outcomeMaturity: {
    title: 'Cohort Outcome Maturity',
    category: 'Data Health / P&L',
    type: 'Operational Metric',
    source: 'Shiprocket Fulfillment Statuses',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio level',
    meaning: 'The percentage of placed orders that have reached final closed outcomes (Delivered or Final RTO) vs still in transit.',
    formula: '(Delivered Orders + Final RTO Orders) / Total Placed Orders × 100',
    provenance: 'Shiprocket live tracking API.',
    limitations: 'Recent cohorts (last 7 days) will naturally have low outcome maturity (10% - 30%).'
  },

  // ==========================================
  // 4. DIRECT TRANSACTION & PLATFORM FEES
  // ==========================================
  magicCheckoutFee: {
    title: 'Magic Checkout Fee',
    category: 'Direct Fees',
    type: 'Calculated Transaction Fee',
    source: 'Shopify Placed Orders × Tenant Fee Rate',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Platform and express checkout optimization fee charged on all placed order GMV.',
    formula: 'Total Placed GMV × Configured Magic Checkout Rate (default 0.65%)',
    provenance: 'Tenant Financial Settings.',
    limitations: 'Applied to gross placed GMV.'
  },

  paymentGatewayFee: {
    title: 'Payment Gateway (PG) Fee',
    category: 'Direct Fees',
    type: 'Calculated Transaction Fee',
    source: 'Eligible Prepaid Orders × Tenant PG Rate',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Online payment processing fee charged on eligible Prepaid orders.',
    formula: 'Eligible Prepaid GMV × Configured PG Rate (default 2.0%)',
    provenance: 'Tenant Financial Settings.',
    limitations: 'Strictly charged on verified Prepaid gateways. COD orders are ₹0.'
  },

  // ==========================================
  // 5. CUSTOMER VALUE & RETENTION METRICS
  // ==========================================
  repeatCustomerRate: {
    title: 'Repeat Customer Rate',
    category: 'Customer Intelligence',
    type: 'Cohort Behavioral Metric',
    source: 'Shopify Customer Order History',
    dateBasis: 'Customer Lifetime History',
    grain: 'Unique Customer ID / Email',
    meaning: 'The percentage of purchasing customers in the period who have placed more than 1 lifetime order with the store.',
    formula: 'Qualifying Returning Buyers / Total Unique Buyers in Period × 100',
    provenance: 'Source Verified from Shopify customer identities.',
    limitations: 'Matches customer email and normalized phone number.'
  },

  repeatRevenueShare: {
    title: 'Repeat Revenue Share',
    category: 'Customer Intelligence',
    type: 'Revenue Mix Metric',
    source: 'Shopify Orders × Customer Profiles',
    dateBasis: 'Selected Period',
    grain: 'Portfolio level',
    meaning: 'The portion of total placed GMV contributed by returning buyers.',
    formula: 'Returning Customer GMV / Total Placed GMV × 100',
    provenance: 'Shopify Customer History.',
    limitations: 'Higher repeat share indicates healthy organic customer retention.'
  },

  returningCustomerAov: {
    title: 'Returning Customer AOV',
    category: 'Customer Intelligence',
    type: 'Order Economics Metric',
    source: 'Shopify Orders',
    dateBasis: 'Selected Period',
    grain: 'Order level',
    meaning: 'Average order value for checkouts placed by returning customers.',
    formula: 'Returning Customer Placed GMV / Returning Customer Orders',
    provenance: 'Shopify Order transactions.',
    limitations: 'Typically 15% - 30% higher than new buyer AOV.'
  },

  newCustomerAov: {
    title: 'New Customer AOV',
    category: 'Customer Intelligence',
    type: 'Order Economics Metric',
    source: 'Shopify Orders',
    dateBasis: 'Selected Period',
    grain: 'Order level',
    meaning: 'Average order value for first-time customer checkouts.',
    formula: 'New Customer Placed GMV / New Customer Orders',
    provenance: 'Shopify Order transactions.',
    limitations: 'Baseline average acquisition cart size.'
  },

  blendedCac: {
    title: 'Blended Customer Acquisition Cost (CAC)',
    category: 'Customer Intelligence',
    type: 'Acquisition Unit Metric',
    source: 'Meta Marketing Spend / Shopify New Customers',
    dateBasis: 'Selected Period',
    grain: 'Portfolio level',
    meaning: 'The average advertising spend required to acquire one newly observed buying customer.',
    formula: 'Total Attributed Meta Base Spend / Newly Observed Shopify Buyers',
    provenance: 'Unified Meta Spend + Shopify Customer Acquisition.',
    limitations: 'Blended across paid campaigns and organic direct conversions.'
  },

  historicalMedianRepeatIntervalDays: {
    title: 'Median Repurchase Window',
    category: 'Customer Intelligence',
    type: 'Behavioral Interval Metric',
    source: 'Shopify Multi-Order Timestamp Spans',
    dateBasis: 'Lifetime Store History',
    grain: 'Customer repurchase cycle',
    meaning: 'The median number of calendar days between a customer placing their 1st order and their 2nd order.',
    formula: 'MEDIAN(order_2_created_at - order_1_created_at in days)',
    provenance: 'Deterministic customer order event logs.',
    limitations: 'Calculated exclusively across multi-order customer profiles.'
  },

  // ==========================================
  // 6. COMMERCE & SHOPIFY METRICS
  // ==========================================
  grossPlacedGmv: {
    title: 'Gross Placed GMV',
    category: 'Commerce',
    type: 'Source Verified',
    source: 'Shopify Admin Orders API',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Total gross customer merchandise value placed at checkout across all sales channels before returns or cancellations.',
    formula: 'SUM(line_item.price × line_item.quantity) + shipping_charges - order_level_discounts',
    provenance: 'Shopify Admin API transactions.',
    limitations: 'Gross top-of-funnel intake before delivery maturity or return reversals.'
  },

  merchandiseSubtotal: {
    title: 'Merchandise Subtotal',
    category: 'Commerce',
    type: 'Source Verified',
    source: 'Shopify Admin API',
    dateBasis: 'Order Creation Date',
    grain: 'Order level',
    meaning: 'The raw catalog value of products purchased before taxes, shipping charges, and checkout discounts.',
    formula: 'SUM(line_item.price × line_item.quantity)',
    provenance: 'Shopify Line Item Data.',
    limitations: 'Does not reflect order-level discount codes applied during payment.'
  },

  averageOrderValue: {
    title: 'Average Order Value (AOV)',
    category: 'Commerce',
    type: 'Commercial Ratio',
    source: 'Shopify Admin API',
    dateBasis: 'Selected Period',
    grain: 'Order level',
    meaning: 'The average rupee amount spent per placed customer order.',
    formula: 'Gross Placed GMV / Placed Orders',
    provenance: 'Shopify commercial transaction aggregate.',
    limitations: 'Blended across single-item and bundle orders.'
  },

  aov: {
    title: 'Average Order Value (AOV)',
    category: 'Commerce',
    type: 'Commercial Ratio',
    source: 'Shopify Admin API',
    dateBasis: 'Selected Period',
    grain: 'Order level',
    meaning: 'The average rupee amount spent per placed customer order.',
    formula: 'Gross Placed GMV / Placed Orders',
    provenance: 'Shopify commercial transaction aggregate.',
    limitations: 'Blended across single-item and bundle orders.'
  },

  codRatio: {
    title: 'COD Payment Share (%)',
    category: 'Commerce / Gateways',
    type: 'Payment Mix Ratio',
    source: 'Shopify Gateway Whitelist',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio & SKU level',
    meaning: 'The percentage of customer orders choosing Cash on Delivery (COD) as their payment method.',
    formula: 'COD Placed Orders / Total Placed Orders × 100',
    provenance: 'Shopify Checkout Payment Gateway mapping.',
    limitations: 'Higher COD share increases historical RTO risk.'
  },

  prepRatio: {
    title: 'Prepaid Payment Share (%)',
    category: 'Commerce / Gateways',
    type: 'Payment Mix Ratio',
    source: 'Shopify Gateway Whitelist',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio & SKU level',
    meaning: 'The percentage of customer orders paid upfront via UPI, Credit/Debit Card, or Netbanking.',
    formula: 'Prepaid Placed Orders / Total Placed Orders × 100',
    provenance: 'Shopify Checkout Payment Gateway mapping.',
    limitations: 'Higher prepaid share significantly improves delivery realization.'
  },

  // ==========================================
  // 7. LOGISTICS & SHIPROCKET METRICS
  // ==========================================
  scopedOrders: {
    title: 'Scoped Logistics Orders',
    category: 'Logistics',
    type: 'Source Verified',
    source: 'Shiprocket REST API',
    dateBasis: 'Order Creation / Import Date',
    grain: 'Order level',
    meaning: 'Distinct Shiprocket order records matching the active tenant and warehouse scope.',
    formula: 'COUNT(DISTINCT shiprocket_order_id) where channel = Shopify_9 OR pickup = warehouse',
    provenance: 'Shiprocket Order Ledger.',
    limitations: 'Canonical source population for logistics fulfillment tracking.'
  },

  shipments: {
    title: 'Courier Shipments & Waybills',
    category: 'Logistics',
    type: 'Source Verified',
    source: 'Shiprocket Courier Waybills',
    dateBasis: 'Manifest Creation Date',
    grain: 'Shipment / AWB level',
    meaning: 'Distinct courier airway bills (AWBs) generated for dispatching customer orders.',
    formula: 'COUNT(DISTINCT shipment_id)',
    provenance: 'Shiprocket Logistics API.',
    limitations: 'Multi-box orders may generate more than one shipment AWB per order.'
  },

  deliveredOrders: {
    title: 'Delivered Orders & Shipments',
    category: 'Logistics',
    type: 'Source Verified',
    source: 'Carrier Terminal Status (DELIVERED)',
    dateBasis: 'Carrier Delivery Timestamp',
    grain: 'Order & Shipment level',
    meaning: 'Customer parcels successfully handed over to the recipient with confirmed proof of delivery.',
    formula: 'COUNT(DISTINCT order_id) where courier_status = "DELIVERED"',
    provenance: 'Carrier real-time tracking webhooks.',
    limitations: 'Represents finalized revenue realization.'
  },

  inTransitAndNdr: {
    title: 'In Transit & Active NDR',
    category: 'Logistics',
    type: 'Operational Pipeline',
    source: 'Carrier Tracking API',
    dateBasis: 'Real-time Network State',
    grain: 'Shipment level',
    meaning: 'Shipments currently in motion through courier hubs or pending customer reattempt after an undelivered notice.',
    formula: 'In-Transit Shipments + Active Non-Delivery Reports (NDR)',
    provenance: 'Shiprocket live courier tracking.',
    limitations: 'Unsettled active pipeline requiring NDR follow-up.'
  },

  rtoOrders: {
    title: 'RTO / Returned Orders',
    category: 'Logistics',
    type: 'Operational Return',
    source: 'Carrier Reverse Statuses',
    dateBasis: 'Return Event Date',
    grain: 'Shipment level',
    meaning: 'Shipments that failed delivery attempts and have been redirected back to origin.',
    formula: 'COUNT(shipments) where courier_status IN (RTO_INITIATED, RTO_IN_TRANSIT, RTO_DELIVERED)',
    provenance: 'Carrier Reverse Logistics Ledger.',
    limitations: 'Only confirmed terminal return (RTO Delivered) triggers accounting inventory reversal.'
  },

  awaitingDispatch: {
    title: 'Awaiting Warehouse Dispatch',
    category: 'Logistics',
    type: 'Operational Queue',
    source: 'Shiprocket Warehouse Manifest',
    dateBasis: 'Order Creation Date',
    grain: 'Order level',
    meaning: 'Orders received and packed in the warehouse awaiting courier vehicle pickup.',
    formula: 'New Orders + Manifest Generated + Pickup Scheduled',
    provenance: 'Shiprocket Warehouse Queue.',
    limitations: 'Pre-dispatch stage before carrier waybill tracking begins.'
  },

  cancelledOrders: {
    title: 'Cancelled / Voided Orders',
    category: 'Commerce / Logistics',
    type: 'Void Status',
    source: 'Shopify / Shiprocket Void Orders',
    dateBasis: 'Cancellation Date',
    grain: 'Order level',
    meaning: 'Orders cancelled by the customer or flagged as fraudulent before fulfillment.',
    formula: 'COUNT(cancelled_orders)',
    provenance: 'Shopify / Shiprocket Admin status.',
    limitations: 'Zero shipping or manufacturing costs incurred if cancelled before packing.'
  },

  totalLogisticsDeductions: {
    title: 'Total Logistics Deductions',
    category: 'Logistics / Billing',
    type: 'Actual Event Ledger',
    source: 'Shiprocket Remittance & Deductions Ledger',
    dateBasis: 'Courier Charge Posting Date',
    grain: 'Portfolio level',
    meaning: 'Total financial deductions made by Shiprocket for shipping, return surcharges, weight disputes, COD fees, and GST.',
    formula: 'Forward Freight + RTO Freight + COD Charges + Weight Adjustments + Courier GST',
    provenance: 'Shiprocket Remittance Billing.',
    limitations: 'Deducted directly from courier remittances.'
  },

  baseFreight: {
    title: 'Base Courier Freight',
    category: 'Logistics',
    type: 'Actual Expense',
    source: 'Shiprocket Billing Ledger',
    dateBasis: 'Charge Posting Date',
    grain: 'Shipment level',
    meaning: 'Direct freight transportation costs charged by couriers, excluding 18% GST.',
    formula: 'Total Logistics Deductions / 1.18',
    provenance: 'Shiprocket Freight Invoices.',
    limitations: 'Expense used in EBITDA calculation (GST is tracked as ITC).'
  },

  avgFreightPerDelivered: {
    title: 'Average Freight per Delivered Order',
    category: 'Logistics Economics',
    type: 'Unit Economic Metric',
    source: 'Shiprocket Logistics Ledger',
    dateBasis: 'Selected Period',
    grain: 'Delivered Order level',
    meaning: 'The true average freight burden absorbed across all successful customer deliveries, including reverse RTO freight.',
    formula: 'Total Scoped Freight Deductions / Delivered Scoped Orders',
    provenance: 'Logistics Unit Economics Engine.',
    limitations: 'Higher RTO rate significantly increases the effective freight per delivered unit.'
  },

  // ==========================================
  // 8. ADVERTISING & ATTRIBUTION METRICS
  // ==========================================
  rawMetaSpend: {
    title: 'Raw Meta Ad Spend',
    category: 'Marketing',
    type: 'Source Verified',
    source: 'Meta Marketing API (Insights)',
    dateBasis: 'Ad Delivery Date',
    grain: 'Campaign & Ad Set level',
    meaning: 'Total direct advertising investment billed by Meta Ads before statutory tax adjustments.',
    formula: 'SUM(meta_insights.spend)',
    provenance: 'Meta Graph API Direct Pull.',
    limitations: 'Base media investment prior to 18% statutory ad GST.'
  },

  attributedMetaSpend: {
    title: 'Attributed Driver-SKU Spend',
    category: 'Marketing',
    type: 'Attributed Metric',
    source: 'Meta Insights × Catalog Attribution Rules',
    dateBasis: 'Ad Delivery Date',
    grain: 'SKU & Campaign level',
    meaning: 'Ad spend mapped directly to qualifying product driver SKUs via naming convention keyword match.',
    formula: 'SUM(spend) for campaigns/adsets matching configured SKU keyword rules',
    provenance: 'Catalog Attribution Engine.',
    limitations: 'Spend on generic catalog carousels is classified as Unallocated.'
  },

  unallocatedMetaSpend: {
    title: 'Unallocated / Catalog Ad Spend',
    category: 'Marketing',
    type: 'Attributed Metric',
    source: 'Meta Insights (Unmatched Campaigns)',
    dateBasis: 'Ad Delivery Date',
    grain: 'Portfolio level',
    meaning: 'Media spend on generic storewide campaigns or multi-product ads not specifically targeting a single SKU.',
    formula: 'Raw Meta Spend - Attributed Driver-SKU Spend',
    provenance: 'Attribution Variance Scanner.',
    limitations: 'Allocated at the portfolio level in P&L reporting.'
  },

  attributionCoverageRate: {
    title: 'Attribution Coverage Rate (%)',
    category: 'Data Health / Marketing',
    type: 'System Integrity Metric',
    source: 'Catalog Attribution Engine',
    dateBasis: 'Selected Period',
    grain: 'Portfolio level',
    meaning: 'The percentage of raw Meta ad spend successfully mapped to specific product SKUs.',
    formula: 'Attributed Base Spend / Raw Meta Base Spend × 100',
    provenance: 'Attribution Rule Verifier.',
    limitations: 'Target is ≥95% for high product-level P&L accuracy.'
  },

  blendedCpp: {
    title: 'Blended Cost per Purchase (CPP)',
    category: 'Marketing Unit Economics',
    type: 'Unit Economic Metric',
    source: 'Meta Base Spend / Shopify Dispatched Orders',
    dateBasis: 'Selected Period',
    grain: 'Portfolio & SKU level',
    meaning: 'The average advertising cost incurred per verified store purchase.',
    formula: 'Attributed Meta Base Spend / Shopify Dispatched Orders',
    provenance: 'Unified Ads + Commerce Engine.',
    limitations: 'Excludes unallocated generic catalog ads.'
  },

  metaTotalSpendWithGst: {
    title: 'Total Ad Spend (+18% GST)',
    category: 'Marketing / Cash Outflow',
    type: 'Statutory Cash Outflow',
    source: 'Meta Billing Invoices',
    dateBasis: 'Ad Delivery Date',
    grain: 'Portfolio level',
    meaning: 'The gross cash outlay charged by Meta, including 18% Goods and Services Tax.',
    formula: 'Raw Meta Base Spend × 1.18',
    provenance: 'Meta Invoices & Tax Ledger.',
    limitations: 'The 18% GST portion is eligible as Input Tax Credit (ITC) if GSTIN is registered.'
  },

  impressions: {
    title: 'Ad Impressions',
    category: 'Marketing',
    type: 'Creative Reach',
    source: 'Meta Marketing API',
    dateBasis: 'Ad Delivery Date',
    grain: 'Campaign level',
    meaning: 'The total number of times ads appeared on customer screens across Facebook and Instagram.',
    formula: 'SUM(meta_insights.impressions)',
    provenance: 'Meta Graph API.',
    limitations: 'Top-of-funnel brand visibility indicator.'
  },

  linkClicks: {
    title: 'Storefront Link Clicks',
    category: 'Marketing',
    type: 'Traffic Intake',
    source: 'Meta Marketing API',
    dateBasis: 'Ad Delivery Date',
    grain: 'Campaign level',
    meaning: 'The number of clicks on ad links leading to the store website or product landing page.',
    formula: 'SUM(meta_insights.clicks)',
    provenance: 'Meta Graph API.',
    limitations: 'Outbound traffic driver.'
  },

  ctr: {
    title: 'Click-Through Rate (CTR)',
    category: 'Marketing',
    type: 'Creative Efficiency',
    source: 'Meta Marketing API',
    dateBasis: 'Selected Period',
    grain: 'Campaign level',
    meaning: 'The percentage of people who clicked on the ad after viewing it.',
    formula: 'Link Clicks / Impressions × 100',
    provenance: 'Meta Graph API.',
    limitations: 'Benchmark for ad creative hook and offer resonance (target ≥ 2.0%).'
  },

  cpc: {
    title: 'Cost Per Click (CPC)',
    category: 'Marketing',
    type: 'Traffic Unit Cost',
    source: 'Meta Marketing API',
    dateBasis: 'Selected Period',
    grain: 'Campaign level',
    meaning: 'The average advertising cost paid for each customer click to the website.',
    formula: 'Raw Meta Spend / Link Clicks',
    provenance: 'Meta Graph API.',
    limitations: 'Key leading indicator for conversion traffic cost.'
  },

  // ==========================================
  // 9. COURIER SCORECARD & CARRIER BENCHMARKS
  // ==========================================
  courierScorecard: {
    title: 'Carrier Performance Scorecard',
    category: 'Courier Intelligence',
    type: 'Benchmarking System',
    source: 'Shiprocket Ledger + Carrier AWB Timestamps',
    dateBasis: 'Lifetime Carrier Deliveries',
    grain: 'Carrier Partner level',
    meaning: 'Objective ranking of carrier partners across delivery rate, transit speed, RTO risk, and base freight cost.',
    formula: 'Ranked by GMV Delivery Rate where closed sample ≥ 30 terminal outcomes',
    provenance: 'Shiprocket Carrier Waybills.',
    limitations: 'Filters out low-sample couriers to prevent statistical skew.'
  },

  courierDeliveryRate: {
    title: 'Carrier Delivery Rate (%)',
    category: 'Courier Intelligence',
    type: 'Fulfillment Performance',
    source: 'Carrier Terminal Outcomes',
    dateBasis: 'Carrier Tracking History',
    grain: 'Carrier Partner level',
    meaning: 'The proportion of shipments handed to a specific carrier that reached successful delivery.',
    formula: 'Carrier Delivered / (Carrier Delivered + Carrier Final RTO + Carrier Active NDR) × 100',
    provenance: 'Carrier Tracking Ledger.',
    limitations: 'Excludes shipments still in first-attempt transit.'
  },

  courierRtoRate: {
    title: 'Carrier RTO Rate (%)',
    category: 'Courier Intelligence',
    type: 'Risk Metric',
    source: 'Carrier Terminal Outcomes',
    dateBasis: 'Carrier Tracking History',
    grain: 'Carrier Partner level',
    meaning: 'The percentage of shipments returned to origin by a specific courier partner.',
    formula: 'Carrier Final RTO / (Carrier Delivered + Carrier Final RTO + Carrier Active NDR) × 100',
    provenance: 'Carrier Reverse Ledger.',
    limitations: 'Lower is better.'
  },

  medianDeliveryDays: {
    title: 'Median Delivery Transit Days',
    category: 'Courier Intelligence',
    type: 'Speed Metric',
    source: 'Carrier Pickup & Delivery Timestamps',
    dateBasis: 'Delivered Shipments',
    grain: 'Carrier level',
    meaning: 'The median number of calendar days taken from warehouse pickup to final customer delivery.',
    formula: 'MEDIAN(delivery_timestamp - pickup_timestamp in days)',
    provenance: 'Carrier Tracking Timestamps.',
    limitations: 'Evaluated across verified delivered shipments.'
  },

  // ==========================================
  // 10. OPERATING OVERHEADS & DATA HEALTH
  // ==========================================
  landedUnitCost: {
    title: 'Landed Unit COGS',
    category: 'Products & Costs',
    type: 'Product Master / History',
    source: 'Product Master & Effective-Dated Cost History',
    dateBasis: 'Effective Date Anchored',
    grain: 'SKU level',
    meaning: 'The total cost to manufacture, package, and land one sellable product unit at the warehouse.',
    formula: 'Sourcing Cost + Packaging Cost (+ Inward Logistics if configured)',
    provenance: 'Configured in Product Master with versioned cost history.',
    limitations: 'Historical transactions anchor to cost versions effective on the order creation date.'
  },

  cogsCoveragePct: {
    title: 'Landed COGS Coverage',
    category: 'Data Health',
    type: 'System Health Metric',
    source: 'Product Master Registry',
    dateBasis: 'Current Catalog State',
    grain: 'Catalog SKU level',
    meaning: 'The percentage of active catalog products that have a non-null, valid landed manufacturing cost configured.',
    formula: 'SKUs with Configured Landed Cost / Total Active Catalog SKUs × 100',
    provenance: 'Database Integrity Scanner.',
    limitations: 'Below 100% flags Incomplete Coverage warning in financial reports.'
  },

  operatingOverheads: {
    title: 'Operating Overheads & Fixed Opex',
    category: 'Operating Costs',
    type: 'Manual Accounting Allocation',
    source: 'Operating Expenses Ledger',
    dateBasis: 'Prorated over reporting period',
    grain: 'Portfolio level',
    meaning: 'Fixed non-variable business operating expenses such as salaries, software subscriptions, rent, and warehousing fees.',
    formula: 'SUM(prorated_monthly_expenses + period_one_time_expenses)',
    provenance: 'Operating Expenses Module.',
    limitations: 'Deducted after CM3 to calculate net Operating EBITDA.'
  },

  proratedBaseOverhead: {
    title: 'Prorated Base Overhead',
    category: 'Operating Costs',
    type: 'Prorated Expense',
    source: 'Finance Manual Ledger',
    dateBasis: 'Days in Selected Reporting Window',
    grain: 'Portfolio level',
    meaning: 'The exact portion of monthly or annual fixed overheads attributable to the selected date window.',
    formula: 'Monthly Expense × (Days in Selected Range / Days in Month)',
    provenance: 'Expense Proration Engine.',
    limitations: 'Ensures multi-day reports absorb fair proportion of fixed costs.'
  },

  invoiceVerifiedItc: {
    title: 'Invoice-Verified ITC (Input Tax Credit)',
    category: 'Taxes / Overheads',
    type: 'Tax Credit Asset',
    source: 'Operating Expense Invoices (GST-compliant)',
    dateBasis: 'Invoice Date',
    grain: 'Expense Entry level',
    meaning: 'Input Tax Credit on business expenses backed by uploaded statutory GST invoices.',
    formula: 'SUM(tax_amount) for entries with valid ITC flag and invoice attachment',
    provenance: 'Tax Compliance Ledger.',
    limitations: 'Requires valid GST invoice evidence.'
  },

  orderMatchCoverage: {
    title: 'Shopify ↔ Shiprocket Order Match Rate',
    category: 'Data Health',
    type: 'Reconciliation Health',
    source: 'Commerce ↔ Logistics Entity Reconciler',
    dateBasis: 'Selected Period',
    grain: 'Order level',
    meaning: 'The percentage of placed Shopify orders successfully matched to courier shipment waybills in Shiprocket.',
    formula: 'Matched Dispatched Orders / Placed Shopify Orders × 100',
    provenance: 'Cross-platform Entity Matcher.',
    limitations: 'Recent orders may still be awaiting warehouse fulfillment dispatch.'
  },

  // ==========================================
  // 5. REDESIGNED PROJECTED P&L & GST POSITION METRICS
  // ==========================================
  expectedRevenue: {
    title: 'Expected Revenue',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Shopify Placed Orders × Canonical Delivery Rate Engine',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'The gross revenue expected to be collected once placed orders complete delivery fulfillment, modeled using canonical Delivery Rate Engine realization assumptions.',
    formula: 'SUM(Placed GMV × Applicable Delivery Rate)',
    provenance: 'Canonical Delivery Rate Engine (Single Source of Truth).',
    limitations: 'Forward-looking expectation based on current delivery performance.'
  },

  profitAfterProductCost: {
    title: 'Profit After Product Cost (CM1)',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Expected Revenue − Landed Product COGS',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Gross contribution remaining from expected revenue after deducting the landed manufacturing and packaging cost of goods sold.',
    formula: 'Expected Revenue − Landed Product COGS',
    provenance: 'Canonical Landed Cost Ledger.',
    limitations: 'Does not yet deduct variable fulfillment freight or advertising expenses.'
  },

  profitAfterShippingAndFees: {
    title: 'Profit After Shipping & Fees (CM2)',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Profit After Product Cost − Shipping & Payment Fees',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Direct contribution profit remaining after deducting forward shipping freight, expected return-to-origin (RTO) reverse freight, and payment gateway/checkout processing fees.',
    formula: 'Profit After Product Cost − Shipping & RTO Cost − Payment & Checkout Fees',
    provenance: 'Reconciled Shiprocket Freight Model & Gateway Fee Rules.',
    limitations: 'Excludes performance acquisition advertising.'
  },

  profitAfterMarketing: {
    title: 'Profit After Marketing (CM3)',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Profit After Shipping & Fees − Performance Marketing Spend',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Contribution profit after deducting direct performance marketing ad spend across all connected paid channels (e.g. Meta Ads, Google Ads).',
    formula: 'Profit After Shipping & Fees − Performance Marketing Spend',
    provenance: 'Reconciled Marketing API Spend.',
    limitations: 'Operating profit prior to fixed business overheads.'
  },

  finalOperatingProfit: {
    title: 'Final Operating Profit (EBITDA)',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Profit After Marketing − Operating Overheads',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Final operating profit (EBITDA) remaining after absorbing all product costs, logistics, payment gateway fees, performance marketing, and prorated fixed operating overheads (rent, salaries, software).',
    formula: 'Profit After Marketing − Prorated Fixed Operating Overheads',
    provenance: 'Complete Unified Financial Bridge.',
    limitations: 'Operating profit before depreciation, interest, and statutory corporate income taxes.'
  },

  profitMargin: {
    title: 'Profit Margin (Operating Margin %)',
    category: 'Projected P&L',
    type: 'Projected Metric',
    source: 'Final Operating Profit ÷ Expected Revenue',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio level',
    meaning: 'The percentage of expected revenue converted into bottom-line operating profit.',
    formula: '(Final Operating Profit ÷ Expected Revenue) × 100',
    provenance: 'Calculated from Reconciled Financial Totals.',
    limitations: 'Reflects operating margin before non-operating statutory tax items.'
  },

  orders: {
    title: 'Orders (Distinct Placed Orders)',
    category: 'Projected P&L',
    type: 'Source Verified',
    source: 'Shopify Admin Orders API',
    dateBasis: 'Order Creation Date in Selected Range',
    grain: 'Portfolio & SKU level',
    meaning: 'The total count of distinct commercial customer orders placed during the selected reporting period and product scope.',
    formula: 'COUNT(DISTINCT shopify_order_id) for qualifying orders placed in period',
    provenance: 'Shopify Admin API transactions.',
    limitations: 'Strictly tied to the page date filter (independent of delivery engine sample sizes).'
  },

  performanceMarketingSpend: {
    title: 'Performance Marketing Spend',
    category: 'Marketing',
    type: 'Source Verified',
    source: 'Connected Paid Acquisition Channels',
    dateBasis: 'Selected Period',
    grain: 'Portfolio & Attributed SKU level',
    meaning: 'The total advertising expenditure incurred across all connected performance acquisition channels during the selected period.',
    formula: 'SUM(Attributed Driver-SKU Spend) + SUM(Unallocated Spend) across connected channels',
    provenance: 'Direct API integrations with connected paid acquisition channels without double counting.',
    limitations: 'Includes base ad spend; tax is tracked separately in input GST.'
  },

  whereYourRevenueGoes: {
    title: 'Where Your Projected Revenue Goes',
    category: 'Projected P&L',
    type: 'Visual Financial Bridge',
    source: 'Deterministic Accounting Waterfall',
    dateBasis: 'Selected Reporting Period',
    grain: 'Portfolio level',
    meaning: 'A step-by-step breakdown of how expected revenue is allocated across product manufacturing, shipping freight, payment processing, performance marketing, and operating overheads to arrive at final operating profit.',
    formula: 'Expected Revenue − Product Cost − Shipping & Fees − Marketing − Overheads = Final Operating Profit',
    provenance: 'Unified Financial Accounting Hierarchy.',
    limitations: 'Deterministic mathematical identities.'
  },

  projectionProgress: {
    title: 'Projection Progress',
    category: 'Projected P&L',
    type: 'Maturity-Aware Analytics',
    source: 'Live Actuals Realization vs Forward Model',
    dateBasis: 'Order Cohort Resolution Window',
    grain: 'Portfolio level',
    meaning: 'Evaluates how closely actual delivery, revenue, and profit outcomes are tracking against model projections as the order cohort matures toward terminal delivery or RTO.',
    formula: 'Cohort Outcome Maturity = (Delivered + Terminal RTO) / Total Placed Orders',
    provenance: 'Shiprocket Terminal Status Tracking.',
    limitations: 'When outcome maturity is low (<40%), metrics show "Too Early to Judge" to prevent misleading conclusions.'
  },

  revenueRealization: {
    title: 'Revenue Realization %',
    category: 'Projected P&L',
    type: 'Performance Tracking',
    source: 'Actual Realized Revenue / Expected Revenue',
    dateBasis: 'Order Cohort Resolution Window',
    grain: 'Portfolio level',
    meaning: 'The percentage of expected projected revenue that has been successfully collected and realized from delivered shipments.',
    formula: '(Actual Realized Revenue / Expected Projected Revenue) × 100',
    provenance: 'Realized Commerce Activity.',
    limitations: 'Meaningful when cohort maturity is sufficiently advanced (≥40%).'
  },

  deliveryPerformance: {
    title: 'Delivery Performance Comparison',
    category: 'Projected P&L',
    type: 'Operational Variance',
    source: 'Actual Delivery Rate vs Expected Delivery Rate',
    dateBasis: 'Order Cohort Resolution Window',
    grain: 'Portfolio & SKU level',
    meaning: 'The percentage-point variance between actual realized delivery rate and the forward delivery engine assumption.',
    formula: 'Actual Delivery Rate (%) − Expected Delivery Rate (%)',
    provenance: 'Logistics Outcome Tracker.',
    limitations: 'Preliminary until cohort completes final delivery attempts.'
  },

  profitPerformance: {
    title: 'Profit Performance',
    category: 'Projected P&L',
    type: 'Financial Variance',
    source: 'Actual EBITDA vs Projected EBITDA',
    dateBasis: 'Order Cohort Resolution Window',
    grain: 'Portfolio level',
    meaning: 'The actual operating profit realized compared to the projected profit benchmark.',
    formula: '(Actual EBITDA / Projected EBITDA) × 100 (or absolute ₹ variance when profit ≤ 0)',
    provenance: 'Unified Financial Ledger.',
    limitations: 'Calculated with sign safety checks to avoid misleading ratios.'
  },

  estimatedOutputGst: {
    title: 'Estimated Output GST',
    category: 'Taxes / GST',
    type: 'Statutory Liability Model',
    source: 'Projected Taxable Sales × Product GST Slabs',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Estimated goods and services tax payable on projected delivered sales, computed using SKU-level statutory GST rates (e.g. 5%, 12%, 18%).',
    formula: 'SUM(Projected Taxable Sales × Effective SKU GST Rate)',
    provenance: 'Product GST Master Configuration.',
    limitations: 'Assumes standard statutory rates; requires product GST rate configuration.'
  },

  estimatedGstCredit: {
    title: 'Estimated GST Credit (Provisional ITC)',
    category: 'Taxes / GST',
    type: 'Tax Asset Model',
    source: 'Courier GST + Marketing GST + Operating Expense Invoices',
    dateBasis: 'Selected Reporting Period',
    grain: 'Portfolio level',
    meaning: 'Estimated eligible Input Tax Credit (ITC) from verified business expenses and service provider charges known to LOOMA.',
    formula: 'Courier Logistics GST + Performance Marketing Ad GST + Invoice-Supported Overheads ITC',
    provenance: 'Source-Supported Invoices and Deduction Records.',
    limitations: 'Provisional management view until verified against statutory GSTR-2B filings.'
  },

  estimatedNetGstPayable: {
    title: 'Estimated Net GST Payable',
    category: 'Taxes / GST',
    type: 'Tax Position',
    source: 'Estimated Output GST − Estimated GST Credit',
    dateBasis: 'Selected Reporting Period',
    grain: 'Portfolio level',
    meaning: 'The net estimated cash tax liability to be paid to the tax authority after setting off eligible input tax credit against output tax liability.',
    formula: 'MAX(0, Estimated Output GST − Estimated GST Credit)',
    provenance: 'Tax Position Engine.',
    limitations: 'If GST Credit exceeds Output GST, shows credit carry-forward.'
  },

  cashProfitAfterGstOutflow: {
    title: 'Cash Profit After GST Outflow',
    category: 'Management Cash View',
    type: 'Cash Flow Metric',
    source: 'Final Operating Profit (EBITDA) − Estimated Net GST Payable',
    dateBasis: 'Selected Reporting Period',
    grain: 'Portfolio level',
    meaning: 'A practical management cash metric showing operating earnings remaining after funding the net GST liability outflow. Note: This is a cash management metric, NOT statutory Accounting PAT.',
    formula: 'Final Operating Profit (EBITDA) − Estimated Net GST Payable',
    provenance: 'Management Cash Ledger.',
    limitations: 'Distinct from Net Profit After Tax (PAT), which requires income tax, depreciation, and finance costs.'
  },

  confirmedGstCredit: {
    title: 'Confirmed GST Credit (GSTR-2B)',
    category: 'Statutory Taxes',
    type: 'Statutory Reconciliation',
    source: 'GSTN Statutory Portal / GSTR-2B',
    dateBasis: 'Statutory Filing Period',
    grain: 'Legal Entity level',
    meaning: 'Auditable, legally confirmed input tax credit verified against supplier GSTR-1 filings on the GST portal.',
    formula: 'SUM(GSTR-2B eligible invoice tax lines)',
    provenance: 'Requires direct statutory GST portal connection.',
    limitations: 'Currently Not Connected. Requires GSTN credentials.'
  },

  accountingPat: {
    title: 'Statutory Accounting PAT (Profit After Tax)',
    category: 'Statutory Accounting',
    type: 'Statutory Accounting Metric',
    source: 'Full General Ledger (D&A, Interest, Corporate Income Tax)',
    dateBasis: 'Financial Year / Reporting Period',
    grain: 'Legal Entity level',
    meaning: 'Final statutory net profit after deducting Depreciation & Amortization, Finance Interest, and Corporate Income Tax from EBITDA.',
    formula: 'EBITDA − Depreciation & Amortization − Interest − Corporate Income Tax',
    provenance: 'Requires complete statutory accounting ledger inputs.',
    limitations: 'Shown as Not Configured until full corporate accounting inputs are provided.'
  },

  // ==========================================
  // PROJECTED P&L & COST STRUCTURE DEFINITIONS
  // ==========================================
  productCost: {
    title: 'Product Cost (Landed COGS)',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Product Cost History (Effective Landed COGS Configuration)',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Expected landed manufacturing and packaging cost of goods sold for units expected to be successfully delivered. RTO units are assumed recoverable into inventory (less damaged return allowance).',
    formula: 'Σ (Projected Quantity Delivered × Effective Landed Unit Cost on Order Date)',
    provenance: 'Effective-dated product landed cost history configured per SKU.',
    limitations: 'Never silently assumes ₹0. If landed cost is unconfigured, the SKU is flagged as Configuration Required.'
  },

  marketingSpend: {
    title: 'Performance Marketing Spend',
    category: 'Marketing',
    type: 'Source Verified',
    source: 'Connected Paid Acquisition Channels',
    dateBasis: 'Ad Delivery Date',
    grain: 'Portfolio & Driver-SKU level',
    meaning: 'Performance marketing spend from connected paid acquisition channels relevant to the selected period.',
    formula: 'Attributed Driver-SKU Spend + Unallocated Generic Catalog Spend across connected ad platforms',
    provenance: 'Direct API integration with connected paid marketing channels (e.g. Meta Ads) with zero double-counting.',
    limitations: 'Generic storewide carousel and brand campaign spend is allocated at the portfolio level in Projected P&L.'
  },

  paymentAndCheckoutFees: {
    title: 'Payment & Checkout Fees',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Tenant Configured / Source-Detected Payment Gateways & Checkout Providers',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Payment gateway and checkout fees based on the tenant\'s configured or source-detected payment providers.',
    formula: '(Prepaid Projected GMV × Applicable PG Rate %) + (Projected Order Count × Checkout Fee per Order)',
    provenance: 'Calculated from merchant gateway fee settings and checkout service terms.',
    limitations: 'Applies PG rate strictly to prepaid transactions; checkout per-order fees apply across eligible gateway orders.'
  },

  operatingCosts: {
    title: 'Operating Costs (Fixed Overheads)',
    category: 'Operations / Overheads',
    type: 'Prorated Expense',
    source: 'Operating Costs & Fixed Overheads Ledger',
    dateBasis: 'Selected Reporting Period',
    grain: 'Portfolio level',
    meaning: 'Fixed operational expenses such as warehouse rent, SaaS tool subscriptions, team salaries, and office overheads prorated for the number of days in the selected date range.',
    formula: 'Σ (Monthly Recurring Expense × Days in Selected Window ÷ Days in Month) + One-Time Period Expenses',
    provenance: 'Merchant-configured overhead line items in Operating Costs ledger.',
    limitations: 'Prorated on a calendar-day basis across the active reporting timeframe.'
  },

  cogsCoverage: {
    title: 'COGS Coverage Rate (%)',
    category: 'Data Health / Product Economics',
    type: 'Data Quality Metric',
    source: 'Product Catalog Landed Cost Registry',
    dateBasis: 'Current Catalog State',
    grain: 'Portfolio level',
    meaning: 'The percentage of active catalog products that have a verified landed manufacturing and packaging cost configured.',
    formula: '(Count of SKUs with Landed COGS > 0 ÷ Total Active Catalog SKUs) × 100',
    provenance: 'Product catalog configuration verifier.',
    limitations: 'Must be 100% to ensure zero-cost distortion in gross margin calculations.'
  },

  outcomeProgress: {
    title: 'Cohort Outcome Maturity Progress',
    category: 'Projected P&L',
    type: 'Maturity Diagnostic',
    source: 'Shiprocket Fulfillment Lifecycle Events',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Cohort level',
    meaning: 'The percentage of placed orders in the cohort that have reached a terminal outcome (Confirmed Delivered or Final RTO). Cohorts below 40% maturity are classified as "Too Early to Judge" to prevent premature optimization on unsettled in-transit shipments.',
    formula: '(Terminal Delivered Orders + Terminal Final RTO Orders) ÷ Total Placed Orders × 100',
    provenance: 'Carrier tracking lifecycle state aggregator.',
    limitations: 'Recent cohorts (last 3-7 days) naturally exhibit low maturity while parcels are in transit.'
  },

  tooEarlyToJudge: {
    title: 'Too Early to Judge State',
    category: 'Projected P&L',
    type: 'Diagnostic Rule',
    source: 'Cohort Maturity Verifier',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Cohort level',
    meaning: 'State displayed when cohort maturity is under 40%. Indicates that most customer parcels are still in transit or awaiting delivery attempts, so variance between actuals and projections is not yet statistically conclusive.',
    formula: 'Outcome Maturity < 40%',
    provenance: 'Fulfillment maturity engine.',
    limitations: 'Maturity increases as shipments complete final delivery or terminal RTO.'
  },

  placedUnits: {
    title: 'Placed Commercial Units',
    category: 'Commerce',
    type: 'Source Verified',
    source: 'Shopify Admin Orders API',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Total commercial product units included in orders placed during the reporting period.',
    formula: 'SUM(order_line_item.quantity) for non-cancelled placed orders',
    provenance: 'Shopify order line items.',
    limitations: 'Pre-fulfillment demand metric.'
  },

  placedGmv: {
    title: 'Placed Gross Merchandise Value (GMV)',
    category: 'Commerce',
    type: 'Source Verified',
    source: 'Shopify Admin Orders API',
    dateBasis: 'Order Creation Date',
    grain: 'Portfolio & SKU level',
    meaning: 'Total gross value of commercial orders placed by customers before cancellations, refunds, or fulfillment.',
    formula: 'SUM(order.total_price) across placed orders',
    provenance: 'Shopify order transaction records.',
    limitations: 'Top-of-funnel checkout demand prior to delivery realization.'
  },

  cpp: {
    title: 'Cost per Placed Order (CPP)',
    category: 'Marketing Unit Economics',
    type: 'Unit Economic Metric',
    source: 'Meta Marketing API / Shopify Orders',
    dateBasis: 'Selected Period',
    grain: 'SKU & Portfolio level',
    meaning: 'The blended advertising spend required to generate one commercial checkout order.',
    formula: 'Attributed Performance Marketing Spend ÷ Placed Orders',
    provenance: 'Attribution engine join.',
    limitations: 'Measures acquisition efficiency, not final delivery profit.'
  },

  projectedRevenue: {
    title: 'Projected Delivered Revenue',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Shopify Placed Orders × Canonical Delivery Rate Engine',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'Portfolio, SKU & Payment Mode',
    meaning: 'Expected gross revenue to be collected once placed orders complete fulfillment, based on canonical historical delivery rate baselines.',
    formula: 'SUM(paymentMode_placed_gmv × applicable_delivery_rate)',
    provenance: 'Resolved via Canonical Delivery Rate Engine (Frozen snapshots for closed months, Live Engine for active cohorts).',
    limitations: 'Forward-looking predictive model for cohort realization.'
  },

  projectedProfit: {
    title: 'Projected Profit (CM3 / Contribution)',
    category: 'Projected P&L',
    type: 'Projected Model',
    source: 'Projected P&L Financial Waterfall',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'SKU & Portfolio level',
    meaning: 'Net contribution profit generated by this product SKU after deducting landed COGS, expected logistics freight, payment processing fees, and attributed marketing spend.',
    formula: 'Expected Revenue − Landed COGS − Logistics & Fees − Attributed Marketing Spend',
    provenance: 'Deterministic probability model.',
    limitations: 'Pre-overhead product contribution.'
  },

  productStatusRule: {
    title: 'Product Profitability Classification Status',
    category: 'Product Intelligence',
    type: 'Classification Logic',
    source: 'Projected P&L Contribution Engine',
    dateBasis: 'Selected Reporting Period',
    grain: 'SKU level',
    meaning: 'Deterministic business status assigned to each catalog SKU based on commercial performance: Profitable (CM3 > ₹0), Loss Making (CM3 < ₹0), Break Even (CM3 = ₹0 with active volume), or No Activity (zero orders, ad spend, or revenue).',
    formula: 'IF orders = 0 AND spend = 0 THEN No Activity ELSE IF CM3 > 0 THEN Profitable ELSE IF CM3 < 0 THEN Loss Making ELSE Break Even',
    provenance: 'Financial rule classifier.',
    limitations: 'Zero-activity SKUs are strictly classified as No Activity (never falsely marked as Break Even).'
  },

  paymentMix: {
    title: 'Payment Mode Mix (COD vs Prepaid)',
    category: 'Commerce / Fulfillment',
    type: 'Distribution Metric',
    source: 'Shopify Checkout Gateway Data',
    dateBasis: 'Order Creation Date',
    grain: 'SKU & Portfolio level',
    meaning: 'The commercial proportion of checkout orders placed via Cash on Delivery (COD) versus Prepaid online payment methods.',
    formula: 'COD Placed GMV vs Prepaid Placed GMV',
    provenance: 'Shopify order gateway tags.',
    limitations: 'COD orders historically exhibit lower delivery rates and incur additional courier handling fees.'
  },

  deliveryModelProvenance: {
    title: 'Delivery Rate Model Provenance',
    category: 'Delivery Rate Engine',
    type: 'System Audit Metric',
    source: 'Canonical Delivery Rate Engine',
    dateBasis: 'Current Engine State',
    grain: 'SKU × Payment Mode',
    meaning: 'Indicates whether the delivery rate expectation is automatically calculated from historical Shiprocket delivery outcomes (Auto) or manually configured by management (Manual override).',
    formula: 'AUTO: (Delivered Orders ÷ Resolved Outcomes) | MANUAL: Management Override',
    provenance: 'Delivery Rate Engine registry.',
    limitations: 'Manual overrides take precedence over historical machine-learned baselines.'
  },

  logisticsAndGatewayFees: {
    title: 'Total Logistics & Gateway Fees',
    category: 'Fulfillment Economics',
    type: 'Projected Model',
    source: 'Shiprocket Logistics + Payment Gateway Rules',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'SKU level',
    meaning: 'Total variable friction costs incurred to process and deliver customer orders: Shiprocket courier freight, RTO return charges, COD fees, PG transaction fees, and checkout service charges.',
    formula: 'Projected Shipping & RTO Cost + Payment Gateway Fees + Magic Checkout Fees',
    provenance: 'Integrated fulfillment cost model.',
    limitations: 'Combined variable fulfillment cost.'
  },

  productUnitEconomics: {
    title: 'Unit Contribution Economics (CM1 & Margin)',
    category: 'Unit Economics',
    type: 'Margin Metric',
    source: 'Projected Delivered Revenue − Landed COGS',
    dateBasis: 'Placed Order Cohort Date',
    grain: 'SKU level',
    meaning: 'Gross manufacturing profit (CM1) and Gross Margin % generated per product unit delivered.',
    formula: 'CM1 = Expected Delivered Revenue − Landed COGS | Margin % = (CM1 ÷ Expected Revenue) × 100',
    provenance: 'Product economics calculator.',
    limitations: 'Represents production margin before shipping, payment fees, and advertising.'
  },

  portfolioTotal: {
    title: 'Portfolio Total Reconciliation',
    category: 'Projected P&L / Portfolio',
    type: 'Reconciled Total',
    source: 'Canonical Portfolio P&L Summary',
    dateBasis: 'Selected Reporting Period',
    grain: 'Portfolio level',
    meaning: 'The single source of financial truth across all products in the portfolio, incorporating all SKU-level economics, unallocated generic marketing campaigns, and fixed operating overheads.',
    formula: 'Σ (All Product Rows) + Unallocated Marketing Spend + Fixed Operating Overheads',
    provenance: 'Reconciliation Engine.',
    limitations: 'Guarantees 100% mathematical integrity across all summary cards and detail tables.'
  },

  totalsMatch: {
    title: 'Zero-Variance Totals Reconciliation',
    category: 'System Integrity',
    type: 'Reconciliation Status',
    source: 'Master Sheet Reconciliation Verifier',
    dateBasis: 'Selected Reporting Period',
    grain: 'Portfolio level',
    meaning: 'Verification that the sum of individual product rows plus explicit unallocated adjustments exactly equals the top-level portfolio total with ₹0.00 variance.',
    formula: 'Product Subtotal + Unallocated Marketing + Operating Overheads − Portfolio Total = ₹0.00',
    provenance: 'Automated ledger balance check.',
    limitations: 'Green checkmark confirms zero unallocated discrepancies.'
  },

  unallocatedMarketingSpend: {
    title: 'Unallocated Performance Ad Spend',
    category: 'Marketing',
    type: 'Attributed Adjustment',
    source: 'Meta Marketing API (Unmatched Campaigns)',
    dateBasis: 'Ad Delivery Date',
    grain: 'Portfolio level',
    meaning: 'Advertising spend on generic multi-product catalog carousels, storewide branding, or unmatched campaigns not attributable to a single SKU.',
    formula: 'Total Paid Ad Spend − Σ (Attributed Driver-SKU Spend)',
    provenance: 'Attribution Variance Scanner.',
    limitations: 'Deducted at the portfolio level in P&L reporting.'
  },

  unallocatedOperatingOverheads: {
    title: 'Fixed Operating Overheads',
    category: 'Operations',
    type: 'Overhead Adjustment',
    source: 'Manual Costs & Overheads Registry',
    dateBasis: 'Selected Reporting Period',
    grain: 'Portfolio level',
    meaning: 'Company-wide fixed overhead expenses (warehouse rent, SaaS licenses, team payroll) that are deducted from portfolio contribution to determine EBITDA.',
    formula: 'Prorated Recurring Expenses + One-Time Period Overheads',
    provenance: 'Operating expenses ledger.',
    limitations: 'Not absorbed by individual product unit costs.'
  },

  taxReadiness: {
    title: 'Statutory Tax Readiness & PAT State',
    category: 'Statutory Tax / Decoupled Layer',
    type: 'Tax Readiness Indicator',
    source: 'LOOMA Tax Position Ledger',
    dateBasis: 'Current Configuration',
    grain: 'Tenant level',
    meaning: 'Explains the decoupled tax layer: LOOMA computes operational cash flow and estimated GST liability. Statutory GSTR-2B filing and Net Profit After Tax (PAT) require integration of interest, depreciation, amortization, and corporate income tax.',
    formula: 'EBITDA − Net GST Payable = Management Cash Profit (NOT Accounting PAT)',
    provenance: 'Tax architecture governance rule.',
    limitations: 'Prevents confusing operational EBITDA with statutory accounting net profit after tax.'
  },

};

export function getMetricHelp(metricKey) {
  if (!metricKey) return null;
  const key = String(metricKey).trim();
  if (METRIC_HELP_REGISTRY[key]) {
    return METRIC_HELP_REGISTRY[key];
  }
  const lowerKey = key.toLowerCase();
  for (const [k, v] of Object.entries(METRIC_HELP_REGISTRY)) {
    if (k.toLowerCase() === lowerKey) return v;
  }
  return null;
}

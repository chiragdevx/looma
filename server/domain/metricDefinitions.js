/**
 * LOOMA Canonical Metric Definitions & Financial Contracts
 * 
 * Single source of code-level truth for all business metrics, formulas, entity grains, and sources.
 */

export const METRIC_DEFINITIONS = {
  PLACED_ORDERS: {
    key: 'PLACED_ORDERS',
    label: 'Placed Orders',
    meaning: 'Total distinct commercial customer orders placed on Shopify within the selected period.',
    source: 'Shopify',
    grain: 'DISTINCT shopify_order_id',
    formula: 'COUNT(DISTINCT shopify_order_id)',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  GROSS_PLACED_GMV: {
    key: 'GROSS_PLACED_GMV',
    label: 'Gross Placed GMV',
    meaning: 'Total gross customer payment commitments (inclusive of taxes, discounts, shipping) for distinct placed orders.',
    source: 'Shopify',
    grain: 'Order-level GMV aggregated once per distinct order ID',
    formula: 'SUM(order_gmv)',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  MERCHANDISE_SUBTOTAL: {
    key: 'MERCHANDISE_SUBTOTAL',
    label: 'Merchandise Subtotal',
    meaning: 'Item-level subtotal price excluding taxes and customer shipping charges.',
    source: 'Shopify',
    grain: 'SUM(subtotal_price) across order lines',
    formula: 'SUM(line_subtotal)',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  DELIVERED_ORDERS: {
    key: 'DELIVERED_ORDERS',
    label: 'Delivered Orders',
    meaning: 'Total distinct Shopify orders whose scoped courier shipments have reached confirmed Delivered status.',
    source: 'Shiprocket (Scoped) matched to Shopify',
    grain: 'DISTINCT order_id WHERE status == DELIVERED',
    formula: 'COUNT(DISTINCT order_id WHERE status == DELIVERED)',
    modes: ['REALIZED', 'BOTH']
  },
  DELIVERED_UNITS: {
    key: 'DELIVERED_UNITS',
    label: 'Delivered Units',
    meaning: 'Total physical item quantity delivered across confirmed delivered orders.',
    source: 'Shopify line items for Delivered cohort',
    grain: 'SUM(quantity) for confirmed delivered order lines',
    formula: 'SUM(line_quantity WHERE status == DELIVERED)',
    modes: ['REALIZED', 'BOTH']
  },
  DELIVERED_GROSS_REVENUE: {
    key: 'DELIVERED_GROSS_REVENUE',
    label: 'Delivered Gross Revenue',
    meaning: 'Actual realized commerce GMV from courier-confirmed delivered orders.',
    source: 'Shopify economics for Delivered cohort',
    grain: 'SUM(order_gmv WHERE status == DELIVERED)',
    formula: 'SUM(order_gmv WHERE status == DELIVERED)',
    modes: ['REALIZED', 'BOTH']
  },
  DELIVERY_SUCCESS_RATE: {
    key: 'DELIVERY_SUCCESS_RATE',
    label: 'Delivery Success Rate',
    meaning: 'Terminal outcome success rate: Delivered divided by completed terminal orders (Delivered + Final RTO), strictly excluding in-transit/unresolved.',
    source: 'Shiprocket Terminal Outcomes',
    grain: 'Order level terminal outcomes',
    formula: 'Delivered / (Delivered + Final RTO) * 100',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  META_BASE_SPEND: {
    key: 'META_BASE_SPEND',
    label: 'Meta Base Spend',
    meaning: 'Raw advertising spend from Meta Marketing API (excluding 18% GST).',
    source: 'Meta Marketing API',
    grain: 'Campaign/Adset/Date spend',
    formula: 'SUM(spend_base)',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  BLENDED_CPP: {
    key: 'BLENDED_CPP',
    label: 'Blended CPP (Cost Per Placed Order)',
    meaning: 'Acquisition cost per distinct placed Shopify order: Attributed Meta Base Spend divided by Distinct Placed Orders.',
    source: 'Meta API Spend / Shopify Orders',
    grain: 'Spend / Distinct Order count',
    formula: 'Attributed Meta Base Spend / Distinct Shopify Placed Orders',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  REALIZED_COGS: {
    key: 'REALIZED_COGS',
    label: 'Realized Landed COGS',
    meaning: 'Cost of goods sold for confirmed delivered units, priced using effective-dated unit landed cost on Shopify order_created_at.',
    source: 'product_cost_history versioned on order_created_at',
    grain: 'Delivered line quantity * effective_cogs',
    formula: 'SUM(delivered_qty * resolveCostVersion(order_created_at))',
    modes: ['REALIZED', 'BOTH']
  },
  BASE_NET_REVENUE: {
    key: 'BASE_NET_REVENUE',
    label: 'Base Net Revenue',
    meaning: 'Delivered gross revenue net of product output GST slab.',
    source: 'Delivered GMV / (1 + Product GST Slab)',
    grain: 'Product-level revenue / (1 + slab)',
    formula: 'Gross Delivered Revenue / (1 + Product GST Slab)',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  OUTPUT_GST: {
    key: 'OUTPUT_GST',
    label: 'Output GST',
    meaning: 'GST liability generated on delivered revenue.',
    source: 'Gross Delivered Revenue - Base Net Revenue',
    grain: 'Product-level tax liability',
    formula: 'Gross Delivered Revenue - Base Net Revenue',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  BASE_SHIPPING: {
    key: 'BASE_SHIPPING',
    label: 'Base Shipping Cost',
    meaning: 'Actual billed courier deductions excluding courier GST.',
    source: 'Shiprocket Billed Deductions (Scoped)',
    grain: 'total_deductions - gst_deducted',
    formula: 'SUM(total_deductions - gst_deducted)',
    modes: ['REALIZED', 'BOTH']
  },
  COURIER_GST: {
    key: 'COURIER_GST',
    label: 'Courier GST (Eligible ITC)',
    meaning: 'Actual GST charged on courier freight deductions, claimable as Input Tax Credit.',
    source: 'Shiprocket gst_deducted',
    grain: 'Shiprocket billed GST',
    formula: 'SUM(gst_deducted)',
    modes: ['REALIZED', 'BOTH']
  },
  PG_BASE_FEE: {
    key: 'PG_BASE_FEE',
    label: 'Payment Gateway Base Fee',
    meaning: 'Transaction fees charged by payment gateway on eligible placed prepaid orders (2.0%).',
    source: 'Eligible Placed Prepaid GMV * 0.02',
    grain: 'Placed Prepaid GMV basis',
    formula: 'Eligible Placed Prepaid GMV * 0.02',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  PG_GST: {
    key: 'PG_GST',
    label: 'Payment Gateway Fee GST (Eligible ITC)',
    meaning: '18% GST on payment gateway transaction fees, claimable as Input Tax Credit.',
    source: 'PG Base Fee * 0.18',
    grain: 'PG fee tax',
    formula: 'PG Base Fee * 0.18',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  CHECKOUT_BASE_FEE: {
    key: 'CHECKOUT_BASE_FEE',
    label: 'Magic Checkout Base Fee',
    meaning: 'Fast checkout technology fee applied across all placed order GMV (0.65%).',
    source: 'Total Placed GMV * 0.0065',
    grain: 'Total Placed GMV basis',
    formula: 'Total Placed GMV * 0.0065',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  CHECKOUT_GST: {
    key: 'CHECKOUT_GST',
    label: 'Magic Checkout Fee GST (Eligible ITC)',
    meaning: '18% GST on magic checkout fee, claimable as Input Tax Credit.',
    source: 'Checkout Base Fee * 0.18',
    grain: 'Checkout fee tax',
    formula: 'Checkout Base Fee * 0.18',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  TOTAL_ITC: {
    key: 'TOTAL_ITC',
    label: 'Total Input Tax Credit (ITC)',
    meaning: 'Total eligible business expense GST claimable against Output GST (Courier GST + PG GST + Checkout GST + Meta GST). Zero COGS ITC.',
    source: 'Sum of eligible business input GST',
    grain: 'Courier GST + PG GST + Checkout GST + Meta GST',
    formula: 'Courier GST + PG GST + Checkout GST + (Meta Base Spend * 0.18)',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  NET_GST_PAYABLE: {
    key: 'NET_GST_PAYABLE',
    label: 'Net GST Payable',
    meaning: 'Actual tax cash payable to government after deducting eligible Input Tax Credit.',
    source: 'MAX(0, Output GST - Total ITC)',
    grain: 'Net tax payable',
    formula: 'MAX(0, Output GST - Total ITC)',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  NET_PAT: {
    key: 'NET_PAT',
    label: 'Net Profit After Tax (PAT)',
    meaning: 'True commercial net bottom-line profit after Base Operating Costs and Net GST Payable.',
    source: 'Base Net Revenue - Base Operating Costs - Net GST Payable',
    grain: 'Final net profit',
    formula: 'Base Net Revenue - (COGS + Base Shipping + Base PG + Base Checkout + Meta Base Spend + Net GST Payable)',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  PAT_MARGIN: {
    key: 'PAT_MARGIN',
    label: 'PAT Margin (%)',
    meaning: 'Net Profit as a percentage of Base Net Revenue.',
    source: '(Net PAT / Base Net Revenue) * 100',
    grain: 'Margin percentage',
    formula: '(Net PAT / Base Net Revenue) * 100',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  ROI: {
    key: 'ROI',
    label: 'Return on Investment (ROI %)',
    meaning: 'Net PAT divided by total relevant base operating costs.',
    source: '(Net PAT / Total Relevant Base Costs) * 100',
    grain: 'Return percentage',
    formula: '(Net PAT / Total Relevant Base Costs) * 100',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  CONTRIBUTION_MARGIN_1: {
    key: 'CONTRIBUTION_MARGIN_1',
    label: 'Contribution Margin 1 (CM1)',
    meaning: 'Gross merchandise margin after deducting Landed Cost of Goods Sold from Base Net Revenue.',
    source: 'Base Net Revenue - Realized Landed COGS',
    grain: 'Product / Portfolio Level',
    formula: 'Base Net Revenue - Realized Landed COGS',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  CONTRIBUTION_MARGIN_2: {
    key: 'CONTRIBUTION_MARGIN_2',
    label: 'Contribution Margin 2 (CM2)',
    meaning: 'Direct order margin after deducting direct logistics freight and transaction processing fees from CM1.',
    source: 'CM1 - (Base Shipping + Base PG Fees + Base Checkout Fees)',
    grain: 'Product / Portfolio Level',
    formula: 'CM1 - (Base Shipping + Base PG Fees + Base Checkout Fees)',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  CONTRIBUTION_MARGIN_3: {
    key: 'CONTRIBUTION_MARGIN_3',
    label: 'Contribution Margin 3 / Contribution Profit (CM3)',
    meaning: 'True commercial contribution profit after direct customer acquisition advertising cost (CAC).',
    source: 'CM2 - Meta Base Spend',
    grain: 'Product / Portfolio Level',
    formula: 'CM2 - Meta Base Spend',
    modes: ['REALIZED', 'PROJECTED', 'BOTH']
  },
  MANUAL_OPERATING_OVERHEADS: {
    key: 'MANUAL_OPERATING_OVERHEADS',
    label: 'Operating Overheads (Fixed & Semi-Variable)',
    meaning: 'Prorated manual operational expenses including Rent, Salaries, Warehouse, Software, Agency Retainers, Packaging, Utilities.',
    source: 'Manual Cost Entries / Accounting Connector',
    grain: 'Tenant / Store Portfolio Overhead',
    formula: 'SUM(Prorated Base Operating Costs)',
    modes: ['REALIZED', 'BOTH']
  },
  OPERATING_PROFIT_EBITDA: {
    key: 'OPERATING_PROFIT_EBITDA',
    label: 'Operating Profit / EBITDA',
    meaning: 'Operating earnings before interest, taxes, depreciation, and amortization: Contribution Profit minus Operating Overheads.',
    source: 'Contribution Profit - Manual Operating Overheads',
    grain: 'Tenant / Store Portfolio Level',
    formula: 'Contribution Profit (CM3) - Operating Overheads',
    modes: ['REALIZED', 'BOTH']
  },
  FULLY_LOADED_PAT: {
    key: 'FULLY_LOADED_PAT',
    label: 'Fully Loaded Net PAT',
    meaning: 'Comprehensive accounting bottom-line profit after Operating Overheads, Net GST Payable, and Corporate Tax Provisions.',
    source: 'Operating Profit (EBITDA) - Net GST Payable',
    grain: 'Tenant / Store Financial Statement Level',
    formula: 'Operating Profit (EBITDA) - Net GST Payable',
    modes: ['REALIZED', 'BOTH']
  }
};

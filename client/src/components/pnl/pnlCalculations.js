// Builds the "show the calculation" breakdowns for the P&L page from values the server already returns.
// Nothing here recomputes a financial figure: every result row is the server value, and the input
// rows are the server inputs that produce it. Missing inputs stay null and are listed as setup steps.

const SETUP = {
  gst: { label: 'GST slab for each product', href: '/products' },
  cogs: { label: 'Landed COGS for each product', href: '/products' },
  packaging: { label: 'Packaging cost for each product', href: '/products' },
  fees: { label: 'Payment gateway and checkout fee rates', href: '/settings' },
  shipping: { label: 'Courier charges (sync your courier connection)', href: '/connections' },
  deliveryRate: { label: 'Delivered and returned order history (sync couriers)', href: '/connections' },
  ads: { label: 'Meta Ads spend matched to this product', href: '/connections' },
  marketing: { label: 'Marketing cost rules that the P&L can calculate', href: '/costs' }
};

const SOURCE = {
  projected: 'Shopify orders · delivery-rate history · courier history · Meta Ads · your cost settings',
  live: 'Shopify orders · Fulfillment Truth · Meta Ads · your cost settings'
};

const isNum = value => typeof value === 'number' && Number.isFinite(value);
const sum = (...values) => (values.every(isNum) ? values.reduce((total, value) => total + value, 0) : null);
const pct = value => (isNum(value) ? `${value}%` : null);

export function normalizePnl(source = {}, isProjected, assumptions = {}) {
  const s = source ?? {};
  if (isProjected) {
    return {
      placed: s.grossPlacedGmv ?? s.placedGmv ?? null,
      codSales: s.expectedCodDeliveredRev ?? null,
      prepaidSales: s.expectedPrepaidDeliveredRev ?? null,
      codRate: s.codRate ?? assumptions.codDeliveryRate ?? null,
      prepaidRate: s.prepaidRate ?? assumptions.prepaidDeliveryRate ?? null,
      sales: s.projectedDeliveredRevenue ?? null,
      salesGst: s.projectedOutputGst ?? s.productGstAmount ?? null,
      netRevenue: s.projectedBaseNetRevenue ?? null,
      cogs: s.projectedCogs ?? null,
      units: s.expectedDeliveredUnits ?? null,
      placedUnits: s.placedUnits ?? null,
      packaging: s.projectedPackagingCost ?? s.projectedPackaging ?? null,
      orders: s.orders ?? s.expectedFreightMetadata?.projectedOrders ?? null,
      shippingBilled: s.projectedShippingFreight ?? null,
      shipping: s.projectedShippingNetOfGst ?? s.projectedShippingFreight ?? null,
      pgFees: s.projectedPgFees ?? null,
      checkoutFees: s.projectedCheckoutFees ?? null,
      adBase: s.metaBaseSpend ?? s.baseAdSpend ?? null,
      adGst: s.metaGst ?? s.adGst ?? null,
      ads: s.metaSpend ?? s.adSpend ?? null,
      marketing: s.marketingCosts ?? null,
      marketingBreakdown: s.marketingCostsBreakdown ?? null,
      unsupportedMarketing: s.unsupportedMarketingRules ?? [],
      overheads: s.operatingOverheads ?? null,
      overheadsBreakdown: s.overheadsBreakdown ?? null,
      cm1: s.projectedCm1 ?? null,
      cm2: s.projectedCm2 ?? null,
      cm3: s.projectedCm3 ?? null,
      ebitda: s.projectedEbitda ?? null
    };
  }
  return {
    placed: s.grossSalesActivity ?? null,
    rto: s.rtoReturnsReversal ?? 0,
    refunds: s.refundReversal ?? 0,
    delivered: s.deliveredRevenue ?? null,
    inTransit: s.inTransitGmv ?? null,
    sales: s.netSalesActivity ?? null,
    salesGst: s.outputGstActivity ?? null,
    netRevenue: s.netSalesExGst ?? null,
    grossCogs: s.grossCogsActivity ?? null,
    rtoCogs: s.rtoCogsReversal ?? 0,
    cogs: s.netCogsActivity ?? s.actualCogs ?? null,
    packaging: s.grossPackagingActivity ?? null,
    shippingBilled: s.actualLogistics ?? s.logistics ?? null,
    shipping: s.actualLogisticsNetOfGst ?? s.actualLogistics ?? s.logistics ?? null,
    forwardFreight: s.forwardFreight ?? null,
    rtoFreight: s.rtoFreight ?? null,
    codCharges: s.codCharges ?? null,
    weightDiscrepancy: s.weightDiscrepancy ?? null,
    pgFees: s.actualPgFees ?? s.pgFees ?? null,
    checkoutFees: s.actualCheckoutFees ?? s.checkoutFees ?? null,
    adBase: s.metaBaseSpend ?? s.baseAdSpend ?? null,
    adGst: s.metaGst ?? s.adGst ?? null,
    ads: s.actualMetaSpend ?? s.metaSpend ?? s.adSpend ?? null,
    marketing: s.marketingCosts ?? null,
    marketingBreakdown: s.marketingCostsBreakdown ?? null,
    unsupportedMarketing: s.unsupportedMarketingRules ?? [],
    overheads: s.operatingOverheads ?? null,
    overheadsBreakdown: s.overheadsBreakdown ?? null,
    cm1: s.cm1Activity ?? s.cm1 ?? null,
    cm2: s.cm2Activity ?? s.cm2 ?? null,
    cm3: s.cm3Activity ?? s.cm3 ?? null,
    ebitda: s.liveOperatingEbitda ?? s.ebitda ?? null
  };
}

function missingFor(n, keys) {
  const map = {
    salesGst: SETUP.gst,
    netRevenue: SETUP.gst,
    cogs: SETUP.cogs,
    packaging: SETUP.packaging,
    pgFees: SETUP.fees,
    checkoutFees: SETUP.fees,
    shipping: SETUP.shipping,
    sales: SETUP.deliveryRate,
    ads: SETUP.ads,
    marketing: SETUP.marketing
  };
  const items = keys.filter(key => !isNum(n[key])).map(key => map[key]).filter(Boolean);
  return [...new Map(items.map(item => [item.label, item])).values()];
}

const statusFor = (isProjected, result) => (!isNum(result) ? 'setup' : isProjected ? 'estimated' : 'verified');

function salesCalc(n, isProjected) {
  if (isProjected) {
    const realized = isNum(n.sales) && n.placed > 0 ? Number(((n.sales / n.placed) * 100).toFixed(1)) : null;
    return {
      title: 'Projected Delivered Sales',
      meaning: 'What you expect to actually collect from the orders placed in this period, after RTO and non-delivery.',
      formula: 'COD placed sales × COD delivery rate − COD refunds + prepaid placed sales − prepaid refunds',
      rows: [
        { label: 'Expected COD collections', value: n.codSales, note: n.codRate != null ? `COD placed sales × ${pct(n.codRate)} historical COD delivery rate` : 'COD placed sales × historical COD delivery rate' },
        { op: '+', label: 'Prepaid sales kept', value: n.prepaidSales, note: 'Paid upfront; customer refunds removed' },
        { op: '=', label: 'Projected delivered sales', value: n.sales }
      ],
      notes: [
        isNum(n.placed) && `Placed sales this period: ₹${Math.round(n.placed).toLocaleString('en-IN')}${realized != null ? ` · ${realized}% expected to be realized` : ''}.`,
        'Includes shipping charged to customers. GST is removed in the next step.'
      ].filter(Boolean),
      status: statusFor(true, n.sales),
      source: SOURCE.projected,
      missing: missingFor(n, ['sales'])
    };
  }
  return {
    title: 'Net Sales',
    meaning: 'Shopify sales recorded when an order is received, reduced by COD orders returned to origin and by customer refunds.',
    formula: 'Shopify sales − COD RTO returns − customer refunds',
    rows: [
      { label: 'Shopify sales (orders received)', value: n.placed },
      { op: '-', label: 'COD RTO returns', value: n.rto },
      { op: '-', label: 'Customer refunds', value: n.refunds },
      { op: '=', label: 'Net sales', value: n.sales }
    ],
    notes: [
      isNum(n.delivered) && `Delivered so far: ₹${Math.round(n.delivered).toLocaleString('en-IN')}${isNum(n.inTransit) ? ` · still in transit: ₹${Math.round(n.inTransit).toLocaleString('en-IN')}` : ''}.`,
      'Prepaid returns are not reversed here; only Shopify refunds reduce prepaid sales.'
    ].filter(Boolean),
    status: statusFor(false, n.sales),
    source: SOURCE.live,
    missing: []
  };
}

function salesGstCalc(n, isProjected) {
  return {
    title: 'GST on Sales',
    meaning: 'GST your customers paid inside the price. It is collected for the government, so it is removed from revenue before any profit is calculated.',
    formula: 'Σ per product: sales − sales ÷ (1 + product GST slab)',
    rows: [
      { label: isProjected ? 'Projected delivered sales (incl. GST)' : 'Net sales (incl. GST)', value: n.sales },
      { op: '-', label: 'Sales before GST', value: n.netRevenue, note: 'Each product’s sales ÷ (1 + its GST slab)' },
      { op: '=', label: 'GST on sales', value: n.salesGst }
    ],
    notes: ['Claimable input GST (verified courier GST) is credited separately in the GST section, not deducted here.'],
    status: statusFor(isProjected, n.salesGst),
    source: 'Shopify order prices · product GST slabs',
    missing: missingFor(n, ['salesGst'])
  };
}

function goodsCalc(n, isProjected) {
  const total = sum(n.cogs, n.packaging);
  const unitCogs = isProjected && isNum(n.cogs) && n.units > 0 ? n.cogs / n.units : null;
  return {
    title: 'Goods & Packaging',
    meaning: isProjected
      ? 'Product cost for COD units expected to be delivered and every prepaid unit, because returned prepaid orders are sent again. Packaging covers every unit shipped.'
      : 'Product cost for units ordered, less COD returns and refunded prepaid returns that went back to stock. Other prepaid returns are sent again. Packaging covers every unit shipped.',
    formula: isProjected
      ? '(COD units expected to be delivered + all prepaid units) × landed COGS + placed units × packaging cost'
      : '(Units ordered × landed COGS − RTO units restocked) + units ordered × packaging cost',
    rows: isProjected
      ? [
          { label: 'Landed COGS', value: n.cogs, note: isNum(n.units) ? `${n.units} units paid for${unitCogs != null ? ` × ₹${unitCogs.toFixed(2)}` : ''}` : null },
          { op: '+', label: 'Packaging', value: n.packaging, note: isNum(n.placedUnits) ? `${n.placedUnits} placed units` : null },
          { op: '=', label: 'Goods & packaging', value: total }
        ]
      : [
          { label: 'COGS on units ordered', value: n.grossCogs, note: 'Uses the cost version effective on each order date' },
          { op: '-', label: 'RTO units restocked', value: n.rtoCogs },
          { op: '+', label: 'Packaging', value: n.packaging },
          { op: '=', label: 'Goods & packaging', value: total }
        ],
    status: statusFor(isProjected, total),
    source: 'Product cost history (effective-dated)',
    missing: missingFor(n, ['cogs', 'packaging'])
  };
}

function shippingCalc(n, isProjected) {
  const credit = isNum(n.shippingBilled) && isNum(n.shipping) ? n.shippingBilled - n.shipping : null;
  const perOrder = isProjected && isNum(n.shippingBilled) && n.orders > 0 ? n.shippingBilled / n.orders : null;
  const parts = isProjected ? [] : [
    ['Forward freight', n.forwardFreight], ['RTO freight', n.rtoFreight], ['COD charges', n.codCharges], ['Weight adjustments', n.weightDiscrepancy]
  ].filter(([, value]) => isNum(value) && value !== 0);
  return {
    title: 'Courier Charges',
    meaning: isProjected
      ? 'Expected courier cost for this period’s orders, based on what your couriers actually billed in the past.'
      : 'Courier charges billed for parcels dispatched in this period, including RTO, COD and weight adjustments.',
    formula: isProjected
      ? 'Orders × historical cost per shipment − courier GST (input credit)'
      : 'Billed courier charges − verified courier GST (input credit)',
    rows: [
      { label: 'Billed courier charges', value: n.shippingBilled, note: perOrder != null ? `${n.orders} orders × ₹${perOrder.toFixed(2)} per shipment` : null },
      ...parts.map(([label, value]) => ({ label: `↳ ${label}`, value, note: 'included above' })),
      { op: '-', label: 'Courier GST claimed as credit', value: credit, note: credit === 0 ? 'No verified GST split, so the full bill is the cost' : null },
      { op: '=', label: 'Courier cost in profit', value: n.shipping }
    ],
    status: statusFor(isProjected, n.shipping),
    source: isProjected ? 'Courier billing history' : 'Fulfillment Truth (courier ledger)',
    missing: missingFor(n, ['shipping'])
  };
}

function feesCalc(n, isProjected) {
  const total = sum(n.pgFees, n.checkoutFees);
  return {
    title: 'Payment Fees',
    meaning: 'Payment gateway fees on prepaid orders and checkout fees on all orders, at your configured rates.',
    formula: 'Prepaid sales × gateway rate + all placed sales × checkout rate',
    rows: [
      { label: 'Payment gateway fees', value: n.pgFees, note: 'Prepaid placed sales × gateway rate' },
      { op: '+', label: 'Checkout fees', value: n.checkoutFees, note: 'All placed sales × checkout rate' },
      { op: '=', label: 'Payment fees', value: total }
    ],
    notes: ['Rates come from the product, otherwise from your workspace setting. A missing rate is never treated as 0%.'],
    status: isNum(total) ? 'estimated' : 'setup',
    source: 'Your payment fee settings',
    missing: missingFor(n, ['pgFees', 'checkoutFees'])
  };
}

function adsCalc(n, isProjected) {
  return {
    title: 'Advertising (Meta)',
    meaning: 'Meta Ads spend for the period including the 18% GST Meta bills on top.',
    formula: 'Meta spend before GST × 1.18',
    rows: [
      { label: 'Meta spend before GST', value: n.adBase },
      { op: '+', label: '18% GST billed by Meta', value: n.adGst },
      { op: '=', label: 'Advertising cost', value: n.ads }
    ],
    notes: ['Meta GST stays a cost: there is no verified invoice to claim it as input credit.'],
    status: statusFor(false, n.ads),
    source: 'Meta Ads insights',
    missing: missingFor(n, ['ads'])
  };
}

const formatInr = value => `₹${Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function overheadDetailRows(n, op) {
  return (n.overheadsBreakdown ?? []).map((item, index) => ({
    op: typeof op === 'function' ? op(index) : op,
    label: item.name || item.category || 'Operating cost',
    value: item.profitCost ?? item.proratedBase,
    note: item.nonCreditableTax > 0
      ? `${formatInr(item.proratedBase)} + ${formatInr(item.nonCreditableTax)} GST not claimable`
      : item.proratedTax > 0 ? 'Before GST; the GST is claimable input credit' : 'No GST on this cost'
  }));
}

// One row per operating cost; the combined total is used only when no itemized list exists.
function overheadLineRows(n, op) {
  return n.overheadsBreakdown?.length
    ? overheadDetailRows(n, op)
    : [{ op, label: 'Fixed overheads', value: n.overheads }];
}

// One row per marketing rule; a rule the P&L cannot calculate shows as Not Available.
function marketingRows(n, op) {
  if (n.marketingBreakdown?.length) {
    return n.marketingBreakdown.map(item => ({
      op,
      label: item.name || 'Marketing cost',
      value: item.amount,
      note: `${item.ratePercent}% of ${formatInr(item.basisAmount)} delivered order value`
    }));
  }
  return n.unsupportedMarketing?.length
    ? [{ op, label: 'Marketing costs', value: null, note: `Not calculated: ${n.unsupportedMarketing.join(', ')}` }]
    : [];
}

const marketingMissing = n => (n.unsupportedMarketing?.length ? ['marketing'] : []);

function overheadsCalc(n, includeFixedExpenses) {
  return {
    title: 'Fixed Overheads',
    meaning: 'Rent, salaries, tools and other fixed costs from Operating Costs, prorated to the days in this period.',
    formula: 'Σ (cost before GST + GST you cannot claim) × days in period ÷ days in month + one-time costs in period',
    rows: [...overheadDetailRows(n, index => (index ? '+' : undefined)), { op: '=', label: 'Overheads for this period', value: n.overheads }],
    notes: [
      includeFixedExpenses ? 'Included in net profit.' : 'The Fixed Costs toggle is off, so these costs are not deducted from profit.',
      n.overheadsBreakdown == null ? 'The itemized cost breakdown is unavailable.' : null,
      'GST you can claim as input credit is not a cost. Cost & Fee Rules may not all be reflected in this total.'
    ].filter(Boolean),
    status: statusFor(false, n.overheads),
    source: 'Operating Costs',
    missing: []
  };
}

function profitRows(n, isProjected, includeFixedExpenses) {
  const result = includeFixedExpenses ? n.ebitda : n.cm3;
  const salesRows = isProjected
    ? [{ label: 'Projected delivered sales', value: n.sales }]
    : [
        { label: 'Shopify sales', value: n.placed },
        { op: '-', label: 'COD RTO returns', value: n.rto },
        { op: '-', label: 'Customer refunds', value: n.refunds }
      ];
  return {
    result,
    rows: [
      ...salesRows,
      { op: '-', label: 'GST on sales', value: n.salesGst },
      { op: '-', label: 'Landed COGS', value: n.cogs },
      { op: '-', label: 'Packaging', value: n.packaging },
      { op: '-', label: 'Courier cost', value: n.shipping },
      { op: '-', label: 'Payment fees', value: sum(n.pgFees, n.checkoutFees) },
      { op: '-', label: 'Advertising incl. GST', value: n.ads },
      ...marketingRows(n, '-'),
      ...(includeFixedExpenses ? overheadLineRows(n, '-') : []),
      { op: '=', label: includeFixedExpenses ? 'Net profit (EBITDA)' : 'Profit before overheads (CM3)', value: result }
    ]
  };
}

function profitCalc(n, isProjected, includeFixedExpenses, title) {
  const { rows, result } = profitRows(n, isProjected, includeFixedExpenses);
  return {
    title: title ?? (includeFixedExpenses ? 'Net Profit' : 'Profit before Overheads'),
    meaning: isProjected
      ? 'Estimated profit after the costs shown below.'
      : 'Profit after the costs shown below; some inputs may be estimates.',
    formula: `Sales − GST on sales − goods − courier − fees − ads − marketing${includeFixedExpenses ? ' − overheads' : ''}`,
    rows,
    notes: [
      includeFixedExpenses ? 'Fixed overheads include GST you cannot claim back.' : 'Fixed overheads are excluded because the Fixed Costs toggle is off.',
      'Marketing costs are calculated from Marketing Cost Rules on delivered order value.',
      'Other Cost & Fee Rules may not all be reflected; do not assume every operating cost is included.'
    ],
    status: statusFor(isProjected, result),
    source: isProjected ? SOURCE.projected : SOURCE.live,
    missing: isNum(result) ? [] : missingFor(n, ['sales', 'salesGst', 'cogs', 'packaging', 'shipping', 'pgFees', 'checkoutFees', 'ads', ...marketingMissing(n)])
  };
}

function totalCostsCalc(n, includeFixedExpenses, totalCosts, isProjected) {
  return {
    title: 'Total Money Spent',
    meaning: 'Every cost taken out of sales for this period, including the GST collected on sales that goes to the government.',
    formula: `Goods + courier + fees + ads + marketing + GST on sales${includeFixedExpenses ? ' + overheads' : ''}`,
    rows: [
      { label: 'Goods & packaging', value: sum(n.cogs, n.packaging) },
      { op: '+', label: 'Courier cost', value: n.shipping },
      { op: '+', label: 'Payment fees', value: sum(n.pgFees, n.checkoutFees) },
      { op: '+', label: 'Advertising incl. GST', value: n.ads },
      ...marketingRows(n, '+'),
      { op: '+', label: 'GST on sales', value: n.salesGst },
      ...(includeFixedExpenses ? overheadLineRows(n, '+') : []),
      { op: '=', label: 'Total money spent', value: totalCosts }
    ],
    status: statusFor(isProjected, totalCosts),
    source: isProjected ? SOURCE.projected : SOURCE.live,
    missing: isNum(totalCosts) ? [] : missingFor(n, ['salesGst', 'cogs', 'packaging', 'shipping', 'pgFees', 'checkoutFees', 'ads', ...marketingMissing(n)])
  };
}

function stepCalcs(n, isProjected, includeFixedExpenses) {
  const step = (title, meaning, formula, rows, result, missingKeys) => ({
    title, meaning, formula, rows, status: statusFor(isProjected, result),
    source: isProjected ? SOURCE.projected : SOURCE.live,
    missing: isNum(result) ? [] : missingFor(n, missingKeys)
  });
  const lost = isProjected && isNum(n.placed) && isNum(n.sales) ? n.placed - n.sales : null;
  return {
    1: step(
      'Step 1 · Sales after GST',
      'Sales you keep as revenue, after returns, refunds and the GST you collect for the government.',
      isProjected ? 'Placed sales − expected RTO & non-delivery − GST on sales' : 'Shopify sales − COD RTO − refunds − GST on sales',
      isProjected
        ? [
            { label: 'Placed sales', value: n.placed },
            { op: '-', label: 'Expected RTO & non-delivery', value: lost },
            { op: '-', label: 'GST on sales', value: n.salesGst },
            { op: '=', label: 'Delivered sales after GST', value: n.netRevenue }
          ]
        : [
            { label: 'Shopify sales', value: n.placed },
            { op: '-', label: 'COD RTO returns', value: n.rto },
            { op: '-', label: 'Customer refunds', value: n.refunds },
            { op: '-', label: 'GST on sales', value: n.salesGst },
            { op: '=', label: 'Net sales after GST', value: n.netRevenue }
          ],
      n.netRevenue, ['sales', 'salesGst']
    ),
    2: step(
      'Step 2 · Gross Profit (CM1)',
      'Revenue left after paying for the products and their packaging.',
      'Sales after GST − landed COGS − packaging',
      [
        { label: 'Sales after GST', value: n.netRevenue },
        { op: '-', label: 'Landed COGS', value: n.cogs },
        { op: '-', label: 'Packaging', value: n.packaging },
        { op: '=', label: 'Gross profit (CM1)', value: n.cm1 }
      ],
      n.cm1, ['salesGst', 'cogs', 'packaging']
    ),
    3: step(
      'Step 3 · Direct Profit (CM2)',
      'Gross profit left after courier charges and payment fees.',
      'CM1 − courier cost − gateway fees − checkout fees',
      [
        { label: 'Gross profit (CM1)', value: n.cm1 },
        { op: '-', label: 'Courier cost', value: n.shipping, note: 'After verified courier GST credit' },
        { op: '-', label: 'Payment gateway fees', value: n.pgFees },
        { op: '-', label: 'Checkout fees', value: n.checkoutFees },
        { op: '=', label: 'Direct profit (CM2)', value: n.cm2 }
      ],
      n.cm2, ['salesGst', 'cogs', 'packaging', 'shipping', 'pgFees', 'checkoutFees']
    ),
    4: step(
      'Step 4 · Profit after Marketing (CM3)',
      'Direct profit left after Meta Ads (including the GST Meta bills) and other marketing costs.',
      'CM2 − Meta spend × 1.18 − marketing costs',
      [
        { label: 'Direct profit (CM2)', value: n.cm2 },
        { op: '-', label: 'Meta spend before GST', value: n.adBase },
        { op: '-', label: '18% GST billed by Meta', value: n.adGst },
        ...marketingRows(n, '-'),
        { op: '=', label: 'Profit after marketing (CM3)', value: n.cm3 }
      ],
      n.cm3, ['salesGst', 'cogs', 'packaging', 'shipping', 'pgFees', 'checkoutFees', 'ads', ...marketingMissing(n)]
    ),
    5: step(
      includeFixedExpenses ? 'Step 5 · Net Profit' : 'Step 5 · Profit before Overheads',
      includeFixedExpenses ? 'Profit after ads minus your fixed overheads for the period.' : 'Fixed overheads are switched off, so this equals CM3.',
      includeFixedExpenses ? 'CM3 − fixed overheads' : 'CM3',
      [
        { label: 'Profit after ads (CM3)', value: n.cm3 },
        ...(includeFixedExpenses ? overheadLineRows(n, '-') : []),
        { op: '=', label: includeFixedExpenses ? 'Net profit' : 'Profit before overheads', value: includeFixedExpenses ? n.ebitda : n.cm3 }
      ],
      includeFixedExpenses ? n.ebitda : n.cm3, ['salesGst', 'cogs', 'packaging', 'shipping', 'pgFees', 'checkoutFees', 'ads']
    )
  };
}

function gstCalcs(n, isProjected, courierGst) {
  const itc = isNum(courierGst) ? courierGst : null;
  const net = isNum(n.salesGst) && isNum(itc) ? n.salesGst - itc : null;
  return {
    output: salesGstCalc(n, isProjected),
    itc: {
      title: 'Input Tax Credit (ITC)',
      meaning: 'GST you paid to suppliers that can be offset against GST collected on sales.',
      formula: 'Verified courier GST (from courier billing)',
      rows: [
        { label: 'Courier GST (verified)', value: itc },
        { op: '=', label: 'Input tax credit', value: itc }
      ],
      notes: [
        'Meta Ads GST is not counted: there is no verified invoice credit yet.',
        'Payment fee GST and overhead GST need invoice evidence before they are claimed.'
      ],
      status: isNum(itc) ? (isProjected ? 'estimated' : 'verified') : 'setup',
      source: isProjected ? 'Courier billing history' : 'Fulfillment Truth (courier ledger)',
      missing: isNum(itc) ? [] : [SETUP.shipping]
    },
    net: {
      title: 'Net GST Payable',
      meaning: 'GST collected on sales minus the credit you can claim. A negative value is a credit carried forward.',
      formula: 'GST on sales − input tax credit',
      rows: [
        { label: 'GST on sales', value: n.salesGst },
        { op: '-', label: 'Input tax credit', value: itc },
        { op: '=', label: 'Net GST payable', value: net }
      ],
      notes: ['GST is a pass-through: it never changes EBITDA in this report.'],
      status: statusFor(isProjected, net),
      source: 'Shopify order prices · product GST slabs · courier billing',
      missing: isNum(net) ? [] : missingFor(n, ['salesGst', 'shipping'])
    }
  };
}

function marketingCalc(n, isProjected) {
  const rows = marketingRows(n, undefined).map((row, index) => ({ ...row, op: index ? '+' : undefined }));
  return {
    title: 'Marketing Costs',
    meaning: 'Marketing charges set as a percentage of delivered order value, such as an agency or influencer commission.',
    formula: 'Σ rule % × delivered order value',
    rows: [...rows, { op: '=', label: 'Marketing costs', value: n.marketing }],
    notes: [
      isProjected ? 'Uses projected delivered sales.' : 'Uses confirmed delivered sales only; in-transit and RTO orders are excluded.',
      'Set these under Operating Costs → Cost & Fee Rules with category Marketing Costs and basis Delivered Order Value.'
    ],
    status: statusFor(isProjected, n.marketing),
    source: 'Cost & Fee Rules',
    missing: isNum(n.marketing) ? [] : missingFor(n, ['sales', ...marketingMissing(n)])
  };
}

export function buildPnlCalculations({ portfolio, assumptions, isProjected, includeFixedExpenses, totalCosts, courierGst }) {
  const n = normalizePnl(portfolio, isProjected, assumptions);
  return {
    sales: salesCalc(n, isProjected),
    salesGst: salesGstCalc(n, isProjected),
    goods: goodsCalc(n, isProjected),
    shipping: shippingCalc(n, isProjected),
    fees: feesCalc(n, isProjected),
    ads: adsCalc(n, isProjected),
    marketing: marketingCalc(n, isProjected),
    overheads: overheadsCalc(n, includeFixedExpenses),
    totalCosts: totalCostsCalc(n, includeFixedExpenses, totalCosts, isProjected),
    profit: profitCalc(n, isProjected, includeFixedExpenses),
    steps: stepCalcs(n, isProjected, includeFixedExpenses),
    gst: gstCalcs(n, isProjected, courierGst)
  };
}

export function buildProductCalculation(product, { isProjected, includeFixedExpenses }) {
  const n = normalizePnl(product, isProjected);
  const calc = profitCalc(n, isProjected, includeFixedExpenses, `${product.productName ?? 'Product'} · Full breakdown`);
  if (isProjected && isNum(n.codSales)) {
    calc.notes = [
      `Projected sales = COD ₹${Math.round(n.codSales).toLocaleString('en-IN')}${n.codRate != null ? ` (at ${pct(n.codRate)} delivery)` : ''} + prepaid ₹${Math.round(n.prepaidSales ?? 0).toLocaleString('en-IN')}.`
    ];
  }
  return calc;
}

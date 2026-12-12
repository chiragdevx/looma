/**
 * LOOMA Universal Extensible Connector Model & Data Contracts
 * 
 * All external integrations normalize into common financial concepts rather than
 * implementing separate P&L formulas.
 */

export const CONNECTOR_CATEGORIES = {
  COMMERCE: 'COMMERCE',
  ADVERTISING: 'ADVERTISING',
  LOGISTICS: 'LOGISTICS',
  PAYMENT_GATEWAYS: 'PAYMENT_GATEWAYS',
  MARKETPLACES: 'MARKETPLACES',
  BANKS_SETTLEMENTS: 'BANKS_SETTLEMENTS',
  ACCOUNTING_SYSTEMS: 'ACCOUNTING_SYSTEMS'
};

/**
 * Normalized Commercial Order Line Event
 */
export function normalizeCommerceOrderLine({
  connectorId,
  sourceStoreId,
  orderId,
  lineId,
  orderCreatedAt,
  sku,
  quantity,
  lineGrossGmv,
  lineDiscounts = 0,
  lineNetMerch,
  currency = 'INR',
  paymentGatewayRaw,
  financialStatus = null
}) {
  return {
    category: CONNECTOR_CATEGORIES.COMMERCE,
    connectorId,
    sourceStoreId,
    orderId: String(orderId),
    lineId: String(lineId),
    orderCreatedAt: String(orderCreatedAt),
    sku: String(sku).trim().toUpperCase(),
    quantity: Math.max(1, parseInt(quantity, 10) || 1),
    lineGrossGmv: Number(Number(lineGrossGmv).toFixed(2)),
    lineDiscounts: Number(Number(lineDiscounts).toFixed(2)),
    lineNetMerch: Number(Number(lineNetMerch).toFixed(2)),
    currency,
    paymentGatewayRaw: String(paymentGatewayRaw || '').trim(),
    financialStatus
  };
}

/**
 * Normalized Logistics Shipment Event
 */
export function normalizeLogisticsShipment({
  connectorId,
  awbCode,
  orderId,
  channelOrderId = null,
  pickupLocationId,
  channelId,
  courierName,
  shipmentStatusRaw,
  statusNormalized,
  totalDeductions,
  gstDeducted,
  orderDate,
  deliveredDate = null,
  rtoDate = null
}) {
  const total = Number(totalDeductions) || 0;
  const gst = Number(gstDeducted) || 0;
  return {
    category: CONNECTOR_CATEGORIES.LOGISTICS,
    connectorId,
    awbCode: String(awbCode).trim(),
    orderId: String(orderId).trim(),
    channelOrderId: channelOrderId ? String(channelOrderId).trim() : null,
    pickupLocationId: pickupLocationId ? String(pickupLocationId).trim() : null,
    channelId: channelId ? String(channelId).trim() : null,
    courierName: String(courierName || '').trim(),
    shipmentStatusRaw: String(shipmentStatusRaw || '').trim(),
    statusNormalized: String(statusNormalized || '').toUpperCase().trim(),
    totalDeductions: Number(total.toFixed(2)),
    gstDeducted: Number(gst.toFixed(2)),
    baseFreight: Number(Math.max(0, total - gst).toFixed(2)),
    orderDate: String(orderDate),
    deliveredDate,
    rtoDate
  };
}

/**
 * Normalized Advertising Spend Event
 */
export function normalizeAdSpend({
  connectorId,
  adAccountId,
  campaignId,
  campaignName,
  adsetId = null,
  adsetName = null,
  adId = null,
  date,
  baseSpend,
  gstRate = 0.18,
  currency = 'INR'
}) {
  const base = Number(baseSpend) || 0;
  const gst = Number((base * gstRate).toFixed(2));
  return {
    category: CONNECTOR_CATEGORIES.ADVERTISING,
    connectorId,
    adAccountId: String(adAccountId),
    campaignId: String(campaignId),
    campaignName: String(campaignName),
    adsetId: adsetId ? String(adsetId) : null,
    adsetName: adsetName ? String(adsetName) : null,
    adId: adId ? String(adId) : null,
    date: String(date),
    baseSpend: Number(base.toFixed(2)),
    gstAmount: gst,
    totalSpend: Number((base + gst).toFixed(2)),
    currency
  };
}

/**
 * Normalized Payment Gateway Settlement Event
 */
export function normalizePgTransaction({
  connectorId,
  transactionId,
  orderId,
  gatewayName,
  capturedAmount,
  baseFee,
  taxFee,
  settlementBatchId = null,
  settlementDate = null,
  currency = 'INR'
}) {
  const cap = Number(capturedAmount) || 0;
  const fee = Number(baseFee) || 0;
  const tax = Number(taxFee) || 0;
  return {
    category: CONNECTOR_CATEGORIES.PAYMENT_GATEWAYS,
    connectorId,
    transactionId: String(transactionId),
    orderId: String(orderId),
    gatewayName: String(gatewayName).toLowerCase().trim(),
    capturedAmount: Number(cap.toFixed(2)),
    baseFee: Number(fee.toFixed(2)),
    taxFee: Number(tax.toFixed(2)),
    netSettledAmount: Number((cap - fee - tax).toFixed(2)),
    settlementBatchId,
    settlementDate,
    currency
  };
}

/**
 * Normalized Marketplace Settlement Event
 */
export function normalizeMarketplaceSettlement({
  connectorId,
  marketplaceName,
  orderId,
  grossSale,
  commissionBase,
  commissionGst,
  fbaBaseFee = 0,
  fbaGst = 0,
  netDisbursed,
  settlementDate
}) {
  return {
    category: CONNECTOR_CATEGORIES.MARKETPLACES,
    connectorId,
    marketplaceName: String(marketplaceName).toUpperCase().trim(),
    orderId: String(orderId),
    grossSale: Number(Number(grossSale).toFixed(2)),
    commissionBase: Number(Number(commissionBase).toFixed(2)),
    commissionGst: Number(Number(commissionGst).toFixed(2)),
    fbaBaseFee: Number(Number(fbaBaseFee).toFixed(2)),
    fbaGst: Number(Number(fbaGst).toFixed(2)),
    netDisbursed: Number(Number(netDisbursed).toFixed(2)),
    settlementDate: String(settlementDate)
  };
}

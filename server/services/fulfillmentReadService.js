import { createHash } from 'node:crypto';
import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { getConnectorDecryptedCredentials, getTenantConnections } from './connectionManager.js';
import { listLorrigoOrders } from './lorrigoService.js';
import { readLorrigoCreditNoteEvidence, readLorrigoInvoicedParcels, readLorrigoShippingCharges, readLorrigoWallet } from './lorrigoWallet.js';
import { estimateLorrigoParcels, rateRequestForOrder } from './lorrigoRateEstimate.js';
import { getLogisticsScope } from './logisticsScopeService.js';
import { getShiprocketStoreScope, isShipmentInStoreScope } from './shiprocketDirectService.js';
import { classifyShiprocketShipmentStatus } from './shiprocketClassifier.js';

const connected = new Set(['CONNECTED', 'STALE', 'SYNCING']);
const dateInIndia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
const token = value => text(value).toUpperCase().replace(/[\s-]+/g, '_');
const orderNumber = value => text(value).replace(/^#/, '').toUpperCase();
const identifier = value => text(value).toUpperCase();
const rate = (numerator, denominator) => denominator ? Number((100 * numerator / denominator).toFixed(1)) : null;
const dispatchedStatuses = new Set(['DELIVERED', 'IN_TRANSIT', 'ACTIVE_NDR', 'ACTIVE_RTO', 'FINAL_RTO', 'LOST']);
const orderReads = new Map();

function localDate(value) {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : dateInIndia.format(date);
}

function eventTime(value) {
  if (value instanceof Date) return value.getTime() || null;
  const input = text(value);
  if (!/[T ]\d{2}:\d{2}/.test(input)) return null;
  const timestamp = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(input) ? input : input.replace(' ', 'T') + '+05:30';
  return Date.parse(timestamp) || null;
}

export function lorrigoStatus(order) {
  const status = token(order.status);
  const bucket = token(order.bucket);
  if (['RTO_DELIVERED', 'RETURN_DELIVERED', 'RETURNED'].includes(status)) return 'FINAL_RTO';
  if (status.startsWith('RTO') || status.startsWith('RETURN_') || bucket === 'RTO') return 'ACTIVE_RTO';
  if (status.startsWith('CANCEL')) return 'CANCELLED';
  if (status === 'DELIVERED') return 'DELIVERED';
  if (status.includes('LOST') || status.includes('DAMAGE')) return 'LOST';
  if (status.includes('NDR') || status.includes('UNDELIVERED') || bucket === 'NDR') return 'ACTIVE_NDR';
  if (['NEW', 'UNFULFILLED', 'AWB_ASSIGNED', 'READY_TO_SHIP', 'PICKUP_PENDING', 'PICKUP_SCHEDULED', 'BOOKED', 'MANIFESTED'].includes(status) || bucket === 'NEW') return 'NEW';
  if (['IN_TRANSIT', 'PICKED_UP', 'SHIPPED', 'OUT_FOR_DELIVERY', 'OFD'].includes(status) || bucket === 'IN_TRANSIT') return 'IN_TRANSIT';
  return 'UNKNOWN';
}

function paymentType(value) {
  const mode = token(value);
  if (mode === 'COD' || mode === 'CASH_ON_DELIVERY') return 'COD';
  if (['PREPAID', 'ONLINE', 'PAID'].includes(mode)) return 'Prepaid';
  return null;
}

export function lorrigoChannelId(order) {
  return text(order.channelCode) || text(order.channel);
}

export function matchesConnectedShopifyStore(channel, connectedStore) {
  const host = value => text(value).toLowerCase().match(/^(?:https?:\/\/)?([a-z0-9][a-z0-9-]*\.myshopify\.com)\/?$/)?.[1];
  const store = host(connectedStore);
  return Boolean(store && host(channel) === store);
}

export function matchesLorrigoScope(order, channels) {
  const channelId = lorrigoChannelId(order);
  const matches = channels?.find(channel => channel.channelId === channelId);
  if (!matches) return false;
  const pickups = matches.pickupLocations;
  if (pickups == null) return true;
  return Array.isArray(pickups) && [order.hub?.id, order.hub?.lorrigoPickupId, order.pickupId]
    .map(text).some(id => id && pickups.includes(id));
}

export async function readLorrigoOrders(tenantId, selection = {}) {
  const credentials = await getConnectorDecryptedCredentials({ tenantId, provider: 'lorrigo' });
  if (!credentials?.apiKey) throw new Error('Connect Lorrigo to read orders.');
  const keyId = createHash('sha256').update(credentials.apiKey).digest('hex');
  const key = JSON.stringify([tenantId, keyId, selection.startDate || '', selection.endDate || '', selection.awbNumbers ?? []]);
  let pending = orderReads.get(key);
  if (!pending) {
    pending = listLorrigoOrders({ ...selection, apiKey: credentials.apiKey }).finally(() => orderReads.delete(key));
    orderReads.set(key, pending);
  }
  return pending;
}

export async function readScopedLorrigoOrders(tenantId, dates) {
  const scope = await getLogisticsScope(tenantId, 'lorrigo');
  if (!scope.channels?.length) {
    const error = new Error('Choose the Lorrigo channels and pickup addresses to include.');
    error.scopeRequired = true;
    throw error;
  }
  const orders = await readLorrigoOrders(tenantId, dates);
  const scoped = orders.filter(order => matchesLorrigoScope(order, scope.channels));
  scoped.providerTotal = orders.providerTotal ?? null;
  scoped.providerRead = orders.length;
  return scoped;
}

function parseVerifiedQuantity(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const quantity = Number(value);
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

// The orders list carries only the latest tracking event; its ndr record shows a failed delivery attempt.
function hasLorrigoNdrRecord(ndr) {
  return Boolean(ndr && typeof ndr === 'object' && !Array.isArray(ndr) && (Number(ndr.attempts) > 0 || ndr.id));
}

function lorrigoRecord(order, connectedStore, includeRateRequest) {
  const products = Array.isArray(order.productDetails?.products) ? order.productDetails.products : [];
  const status = lorrigoStatus(order);
  const events = Array.isArray(order.trackingEvents) ? order.trackingEvents : [];
  const eventsByStage = new Map();
  let trackingDate = 0;
  for (const event of events) {
    const time = eventTime(event.timestamp);
    if (!time) continue;
    const stage = lorrigoStatus(event);
    eventsByStage.set(stage, Math.min(eventsByStage.get(stage) ?? time, time));
    trackingDate = Math.max(trackingDate, time);
  }
  const awb = text(order.awb);
  const orderAmount = text(order.totalAmount);
  return {
    provider: 'lorrigo', id: text(order.shipmentId || order.id),
    ...(includeRateRequest ? { rateRequest: rateRequestForOrder(order) } : {}),
    orderRef: orderNumber(order.orderNumber),
    shopifyChannel: token(order.channel) === 'SHOPIFY',
    commerceSource: token(order.channel) === 'SHOPIFY' && matchesConnectedShopifyStore(order.channelCode, connectedStore),
    channelId: lorrigoChannelId(order), awb, returnAwb: text(order.rto_awb),
    courier: text(order.courier || order.courierNickname),
    date: localDate(order.createdAt), trackingDate, status,
    destinationState: text(order.customer?.state),
    orderValue: /^\d+(?:\.\d{1,2})?$/.test(orderAmount) ? Number(orderAmount) : null,
    trackedDispatch: [...eventsByStage.keys()].some(stage => dispatchedStatuses.has(stage)),
    deliveredAt: eventsByStage.get('DELIVERED'), returnedAt: eventsByStage.get('FINAL_RTO'),
    firstNdrAt: eventsByStage.get('ACTIVE_NDR'), hadNdr: hasLorrigoNdrRecord(order.ndr),
    payment: paymentType(order.paymentType),
    products: products.map(product => ({
      sku: text(product.sku || product.SKU || product.skuCode),
      name: text(product.name || product.productName),
      quantity: parseVerifiedQuantity(product.quantity)
    })).filter(product => product.sku)
  };
}

export function shiprocketRecord(row, connectedStore) {
  const awb = text(row.awb_code);
  const verifiedAwb = awb && !/^(PENDING_|SR_|AWB-)|^(NONE|N\/A)$/i.test(awb) ? awb : '';
  return {
    provider: 'shiprocket', id: text(row.shipment_id || row.id),
    orderRef: orderNumber(row.channel_order_id || row.order_id),
    commerceSource: matchesConnectedShopifyStore(row.channel_name, connectedStore),
    channelId: text(row.channel_id || row.channel_name),
    awb: verifiedAwb, courier: text(row.courier_name), date: text(row.order_date).slice(0, 10),
    destinationState: text(row.destination_state),
    orderValue: row.order_value == null ? null : Number(row.order_value),
    trackingDate: Date.parse(row.delivered_date) || 0,
    status: classifyShiprocketShipmentStatus(row.status, row.raw_status, null, awb),
    deliveredAt: eventTime(row.delivered_date), returnedAt: eventTime(row.eventual_outcome_at),
    firstNdrAt: eventTime(row.first_ndr_at), payment: paymentType(row.payment_mode),
    ledgerFreight: row.total_deductions == null ? null : Number(row.total_deductions),
    ledgerForwardFreight: row.forward_freight == null ? null : Number(row.forward_freight),
    ledgerGst: row.gst_deducted == null ? null : Number(row.gst_deducted),
    products: row.sku ? [{ sku: row.sku, name: null }] : []
  };
}

const progress = new Map(['UNKNOWN', 'NEW', 'PICKUP_PENDING', 'CANCELLED', 'IN_TRANSIT', 'ACTIVE_NDR', 'LOST', 'ACTIVE_RTO', 'FINAL_RTO', 'DELIVERED'].map((status, index) => [status, index]));
function chooseOrderOutcome(first, second) {
  return (progress.get(first.status) ?? 0) >= (progress.get(second.status) ?? 0) ? first : second;
}

function chooseShipment(first, second) {
  if (first.trackingDate && second.trackingDate && first.trackingDate !== second.trackingDate) {
    return first.trackingDate > second.trackingDate ? first : second;
  }
  return chooseOrderOutcome(first, second);
}

const stages = {
  DELIVERED: ['deliveredOrders', 'Delivered', '#10B981'],
  IN_TRANSIT: ['inTransitOrders', 'In Transit', '#3B82F6'],
  ACTIVE_NDR: ['ndrOrders', 'Active NDR', '#F59E0B'],
  NEW: ['awaitingDispatchOrders', 'Awaiting Dispatch', '#6366F1'],
  ACTIVE_RTO: ['activeRtoOrders', 'RTO In Progress', '#FB7185'],
  FINAL_RTO: ['returnedOrders', 'Returned', '#EF4444'],
  CANCELLED: ['cancelledOrders', 'Cancelled', '#94A3B8'],
  LOST: ['exceptionOrders', 'Exceptions', '#A855F7'],
  UNKNOWN: ['unknownOrders', 'Unknown / Other', '#CBD5E1']
};

function readTrackingEvidence(value) {
  try {
    const evidence = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(evidence) ? evidence : [];
  } catch {
    return [];
  }
}

function sameShopifyOrderDetails(parcel, lines) {
  if (!parcel.shopifyChannel || !lines.length || !parcel.products.length || !Number.isFinite(parcel.orderValue)) return false;
  const state = token(parcel.destinationState);
  if (!state || !lines.every(line => token(line.customer_state) === state && line.total_gmv != null
    && Number.isFinite(Number(line.total_gmv)))) return false;
  const orderPaise = lines.reduce((total, line) => total + Math.round(Number(line.total_gmv) * 100), 0);
  if (orderPaise !== Math.round(parcel.orderValue * 100)) return false;

  const basket = new Map();
  for (const line of lines) {
    const sku = identifier(line.sku);
    const quantity = parseVerifiedQuantity(line.quantity);
    if (!sku || quantity == null) return false;
    basket.set(sku, (basket.get(sku) ?? 0) + quantity);
  }
  for (const item of parcel.products) {
    const sku = identifier(item.sku);
    const quantity = parseVerifiedQuantity(item.quantity);
    if (quantity == null || !basket.has(sku)) return false;
    basket.set(sku, basket.get(sku) - quantity);
  }
  return [...basket.values()].every(quantity => quantity === 0);
}

export function reconcileFulfillmentActivity(records, commerceRows, filters = {}) {
  const commerceOrderMap = new Map();
  const productNames = new Map();
  const productFilter = identifier(filters.productId);
  const hasProductFilter = productFilter && !['ALL', 'PROD_ALL', 'ALL PRODUCTS', 'UNDEFINED', 'NULL'].includes(productFilter);
  const selectedProducts = new Set();
  const selectedCommerceOrders = new Set();
  const shopifyTracking = new Map();
  const mode = paymentType(filters.paymentMode);
  for (const row of commerceRows) {
    const orderRef = orderNumber(row.shopify_order_id);
    if (!orderRef) continue;
    if (!commerceOrderMap.has(orderRef)) commerceOrderMap.set(orderRef, []);
    commerceOrderMap.get(orderRef).push(row);
    for (const item of readTrackingEvidence(row.fulfillment_tracking)) {
      const trackingNumber = identifier(item?.number);
      if (!trackingNumber) continue;
      if (!shopifyTracking.has(trackingNumber)) shopifyTracking.set(trackingNumber, new Map());
      const orders = shopifyTracking.get(trackingNumber);
      const products = orders.get(orderRef) ?? [];
      products.push({ sku: text(row.sku), name: text(row.product_name), quantity: parseVerifiedQuantity(item.quantity) });
      orders.set(orderRef, products);
    }
    productNames.set(identifier(row.sku), row.product_name);
    const matchesProduct = !hasProductFilter || identifier(row.sku) === productFilter || identifier(row.product_id) === productFilter;
    if (hasProductFilter && matchesProduct) selectedProducts.add(identifier(row.sku));
    if (matchesProduct && (!mode || paymentType(row.payment_gateway) === mode)) selectedCommerceOrders.add(orderRef);
  }

  const localOrderChannels = new Map();
  for (const row of records) {
    if (row.requireShopifyTracking || (!row.commerceSource && !row.shopifyChannel)) continue;
    const key = JSON.stringify([row.provider, row.orderRef]);
    if (!localOrderChannels.has(key)) localOrderChannels.set(key, new Set());
    localOrderChannels.get(key).add(row.channelId);
  }

  const packages = new Map();
  for (const row of records) {
    if (!row.id && !row.awb) continue;
    if (!row.date || (filters.cleanStart && row.date < filters.cleanStart) || (filters.cleanEnd && row.date > filters.cleanEnd)) continue;
    const tracking = row.provider === 'lorrigo' && shopifyTracking.get(identifier(row.awb));
    const trackingRef = tracking?.size === 1 ? tracking.keys().next().value : null;
    const matchingLines = commerceOrderMap.get(row.orderRef) ?? [];
    const sameChannel = localOrderChannels.get(JSON.stringify([row.provider, row.orderRef]))?.size === 1;
    const knownCommerceOrder = row.requireShopifyTracking
      ? (row.shopifyChannel && trackingRef === row.orderRef ? trackingRef : null)
      : trackingRef
        || (matchingLines.length && sameChannel && (row.commerceSource || sameShopifyOrderDetails(row, matchingLines)) ? row.orderRef : null);
    if (row.requireShopifyTracking && !knownCommerceOrder) continue;
    const explicit = trackingRef ? tracking.get(trackingRef) : row.products;
    const products = explicit.length ? explicit : knownCommerceOrder
      ? matchingLines.map(line => ({ sku: text(line.sku), name: text(line.product_name) }))
      : [];
    const orderKey = knownCommerceOrder ? `commerce:${knownCommerceOrder}` : JSON.stringify([row.provider, row.channelId, row.orderRef || row.id]);
    const carrierKey = token(row.courier).replace(/[^A-Z0-9]/g, '');
    const key = row.awb && carrierKey ? `awb:${carrierKey}:${identifier(row.awb)}` : JSON.stringify([row.provider, row.awb || row.id]);
    const item = { ...row, products, orderKey, commerceOrder: knownCommerceOrder };
    const existing = packages.get(key);
    const preferred = existing ? chooseShipment(existing, item) : item;
    const commerceMatch = existing?.commerceOrder ? existing : item.commerceOrder ? item : null;
    const parcelProducts = new Map();
    const explicitProducts = new Map();
    const currentSkus = new Set();
    for (const product of explicit) {
      const sku = identifier(product.sku);
      if (!sku) continue;
      const repeatedSku = currentSkus.has(sku);
      currentSkus.add(sku);
      explicitProducts.set(sku, { sku, quantity: parseVerifiedQuantity(product.quantity), ambiguous: repeatedSku });
    }
    for (const product of existing?.explicitProducts ?? []) {
      const current = explicitProducts.get(product.sku);
      if (!current) {
        explicitProducts.set(product.sku, product);
        continue;
      }
      const conflictingQuantity = current.quantity != null && product.quantity != null && current.quantity !== product.quantity;
      current.quantity ??= product.quantity;
      current.ambiguous ||= product.ambiguous || conflictingQuantity;
    }
    for (const product of [...(existing?.products ?? []), ...item.products]) {
      const key = identifier(product.sku);
      const previous = parcelProducts.get(key);
      if (key && (!previous || product.name)) parcelProducts.set(key, product);
    }
    packages.set(key, {
      ...preferred,
      orderKey: commerceMatch?.orderKey || preferred.orderKey,
      commerceOrder: commerceMatch?.commerceOrder || preferred.commerceOrder,
      payment: preferred.payment ?? existing?.payment ?? item.payment,
      destinationState: preferred.destinationState || existing?.destinationState || item.destinationState,
      orderValue: preferred.orderValue ?? existing?.orderValue ?? item.orderValue,
      trackedDispatch: Boolean(existing?.trackedDispatch || item.trackedDispatch),
      products: [...parcelProducts.values()],
      explicitProducts: [...explicitProducts.values()],
      providers: [...new Set([...(existing?.providers ?? []), item.provider])],
      needsProviderFreight: Boolean(existing?.needsProviderFreight || (item.provider !== 'shiprocket' && !Number.isFinite(item.ledgerFreight))),
      firstNdrAt: [item.firstNdrAt, existing?.firstNdrAt].filter(Boolean).sort((a, b) => a - b)[0],
      hadNdr: Boolean(existing?.hadNdr || item.hadNdr),
      ledgerFreight: item.ledgerFreight ?? existing?.ledgerFreight ?? null,
      ledgerForwardFreight: item.ledgerForwardFreight ?? existing?.ledgerForwardFreight ?? null,
      ledgerGst: item.ledgerGst ?? existing?.ledgerGst ?? null
    });
  }

  const selectedPackages = [...packages.values()].filter(parcel =>
    (!mode || parcel.payment === mode) && (!hasProductFilter || parcel.products.some(product =>
      identifier(product.sku) === productFilter || selectedProducts.has(identifier(product.sku))
    ))
  );
  const orders = new Map();
  const productsByOrder = new Map();
  for (const parcel of selectedPackages) {
    const previous = orders.get(parcel.orderKey);
    const outcome = previous ? chooseOrderOutcome(previous, parcel) : parcel;
    orders.set(parcel.orderKey, {
      ...outcome,
      destinationState: outcome.destinationState || parcel.destinationState || previous?.destinationState,
      orderValue: outcome.orderValue ?? parcel.orderValue ?? previous?.orderValue
    });
    if (!productsByOrder.has(parcel.orderKey)) productsByOrder.set(parcel.orderKey, new Map());
    const products = productsByOrder.get(parcel.orderKey);
    for (const product of parcel.products) products.set(identifier(product.sku), product);
  }

  const scopedOrders = [...orders.values()].map(order => ({
    ...order,
    products: [...productsByOrder.get(order.orderKey).values()].filter(product =>
      !hasProductFilter || identifier(product.sku) === productFilter || selectedProducts.has(identifier(product.sku))
    )
  }));
  return { scopedOrders, packages: selectedPackages, selectedCommerceOrders, productNames, selectedProducts, productFilter, hasProductFilter };
}

export function verifyCommerceLineOutcomes(lines, parcels) {
  const occurrences = new Map();
  for (const line of lines) {
    const sku = identifier(line.sku);
    occurrences.set(sku, (occurrences.get(sku) ?? 0) + 1);
  }
  const evidenceBySku = new Map();
  for (const parcel of parcels) {
    for (const product of parcel.explicitProducts ?? []) {
      if (!evidenceBySku.has(product.sku)) evidenceBySku.set(product.sku, []);
      evidenceBySku.get(product.sku).push({ ...product, status: parcel.status, awb: parcel.awb });
    }
  }

  return lines.map(line => {
    const sku = identifier(line.sku);
    const matches = evidenceBySku.get(sku) ?? [];
    if (!matches.length || occurrences.get(sku) !== 1 || matches.some(match => match.ambiguous)) return 'UNKNOWN';
    if (matches.some(match => match.status === 'ACTIVE_NDR')) return 'ACTIVE_NDR';
    if (matches.some(match => ['IN_TRANSIT', 'ACTIVE_RTO'].includes(match.status))) return 'IN_TRANSIT';

    const status = matches[0].status;
    if (!matches.every(match => match.status === status)) return 'UNKNOWN';
    if (status === 'NEW' || status === 'PICKUP_PENDING') return 'NEW';
    if (!['DELIVERED', 'FINAL_RTO'].includes(status) || !matches.every(match => match.awb)) return 'UNKNOWN';

    const orderedQuantity = parseVerifiedQuantity(line.quantity);
    const verifiedQuantity = matches.every(match => match.quantity != null)
      ? matches.reduce((sum, match) => sum + match.quantity, 0)
      : null;
    const matchesFullQuantity = orderedQuantity != null && verifiedQuantity === orderedQuantity;
    const confirmsOnlyUnit = verifiedQuantity == null && orderedQuantity === 1 && matches.length === 1;
    return matchesFullQuantity || confirmsOnlyUnit ? status : 'UNKNOWN';
  });
}

export function buildFulfillmentIntelligence(records, commerceRows, filters) {
  const { scopedOrders, packages, selectedCommerceOrders, productNames, selectedProducts, productFilter, hasProductFilter } =
    reconcileFulfillmentActivity(records, commerceRows, filters);
  const courierGroups = new Map();
  const dispatchedOrders = new Set(packages
    .filter(parcel => parcel.awb && (parcel.trackedDispatch || dispatchedStatuses.has(parcel.status)))
    .map(parcel => parcel.orderKey));
  const productGroups = new Map();
  const matchedCommerce = new Set();
  const dispatchedCommerce = new Set();
  let shipmentCount = 0;
  const distinctAwbs = new Set();
  let knownFreight = 0;
  let hasKnownFreight = false;
  let recordedForwardFreight = null;
  let unverifiedFreightParcels = 0;
  for (const shipment of packages) {
    if (shipment.commerceOrder && selectedCommerceOrders.has(shipment.commerceOrder)) matchedCommerce.add(shipment.commerceOrder);
    if (shipment.awb) distinctAwbs.add(identifier(shipment.awb));
    if (!shipment.awb) continue;
    if (shipment.commerceOrder && selectedCommerceOrders.has(shipment.commerceOrder)) dispatchedCommerce.add(shipment.commerceOrder);
    shipmentCount++;
    if (Number.isFinite(shipment.ledgerFreight)) {
      knownFreight += shipment.ledgerFreight;
      hasKnownFreight = true;
    }
    if (Number.isFinite(shipment.ledgerForwardFreight)) {
      recordedForwardFreight = (recordedForwardFreight ?? 0) + shipment.ledgerForwardFreight;
    }
    if (shipment.needsProviderFreight || !Number.isFinite(shipment.ledgerFreight)) unverifiedFreightParcels++;

    const courier = shipment.courier || 'Unknown carrier';
    const carrierKey = token(courier).replace(/[^A-Z0-9]/g, '');
    if (!courierGroups.has(carrierKey)) {
      courierGroups.set(carrierKey, { courier, shipments: 0, delivered: 0, activeRto: 0, finalRto: 0, activeNdr: 0, inTransit: 0, codShipments: 0, prepShipments: 0 });
    }
    const carrier = courierGroups.get(carrierKey);
    carrier.shipments++;
    if (shipment.status === 'DELIVERED') carrier.delivered++;
    if (shipment.status === 'FINAL_RTO') carrier.finalRto++;
    if (shipment.status === 'ACTIVE_RTO') carrier.activeRto++;
    if (shipment.status === 'ACTIVE_NDR') carrier.activeNdr++;
    if (shipment.status === 'IN_TRANSIT') carrier.inTransit++;
    if (shipment.payment === 'COD') carrier.codShipments++;
    if (shipment.payment === 'Prepaid') carrier.prepShipments++;

    const seenProducts = new Set();
    for (const product of shipment.products) {
      const key = identifier(product.sku);
      if (!key || seenProducts.has(key)) continue;
      if (hasProductFilter && key !== productFilter && !selectedProducts.has(key)) continue;
      seenProducts.add(key);
      if (!productGroups.has(key)) {
        productGroups.set(key, { sku: product.sku, productName: product.name || productNames.get(key), shipments: 0, delivered: 0, returned: 0, inTransit: 0, freight: null });
      }
      const entry = productGroups.get(key);
      entry.shipments++;
      if (shipment.status === 'DELIVERED') entry.delivered++;
      if (['ACTIVE_RTO', 'FINAL_RTO'].includes(shipment.status)) entry.returned++;
      if (shipment.status === 'IN_TRANSIT') entry.inTransit++;
    }
  }

  const sourcePopulation = {
    scopedOrders: scopedOrders.length, shipments: shipmentCount, distinctAwbs: distinctAwbs.size,
    totalFreight: hasKnownFreight ? Number(knownFreight.toFixed(2)) : null,
    forwardFreight: recordedForwardFreight == null ? null : Number(recordedForwardFreight.toFixed(2)),
    unverifiedFreightParcels,
    ...Object.fromEntries(Object.values(stages).map(([key]) => [key, 0]))
  };
  const states = new Map();
  const dates = new Map();
  for (const row of scopedOrders) {
    const stage = row.status === 'PICKUP_PENDING' ? stages.NEW : stages[row.status] || stages.UNKNOWN;
    sourcePopulation[stage[0]]++;
    if (row.destinationState) {
      const key = row.destinationState.toLowerCase().replace(/\s+/g, ' ');
      if (!states.has(key)) states.set(key, { state: row.destinationState, volume: 0, orderValuePaise: 0, knownValues: 0 });
      const region = states.get(key);
      region.volume++;
      if (Number.isFinite(row.orderValue)) {
        region.orderValuePaise += Math.round(row.orderValue * 100);
        region.knownValues++;
      }
    }
    if (!row.date || row.status === 'CANCELLED' || !dispatchedOrders.has(row.orderKey)) continue;
    if (!dates.has(row.date)) dates.set(row.date, { date: row.date, total: 0, delivered: 0, inTransit: 0, rto: 0, open: 0, finalRto: 0 });
    const day = dates.get(row.date);
    day.total++;
    if (row.status === 'DELIVERED') day.delivered++;
    else if (row.status === 'FINAL_RTO') { day.rto++; day.finalRto++; }
    else if (row.status === 'ACTIVE_RTO') { day.rto++; day.open++; }
    else if (row.status !== 'LOST') { day.inTransit++; day.open++; }
  }
  sourcePopulation.rtoOrders = sourcePopulation.activeRtoOrders + sourcePopulation.returnedOrders;
  // One definition everywhere: delivered ÷ (delivered + returned or returning). Open orders have no outcome yet.
  const settledOrders = sourcePopulation.deliveredOrders + sourcePopulation.rtoOrders;
  sourcePopulation.deliveryRate = rate(sourcePopulation.deliveredOrders, settledOrders);
  sourcePopulation.rtoRate = rate(sourcePopulation.rtoOrders, settledOrders);
  const statusDistribution = Object.values(stages).map(([key, name, color]) => ({
    name, color, count: sourcePopulation[key], percentage: rate(sourcePopulation[key], scopedOrders.length)
  }));
  const courierScorecard = [...courierGroups.values()].map(carrier => ({
    ...carrier,
    deliveryRate: rate(carrier.delivered, carrier.delivered + carrier.activeRto + carrier.finalRto),
    rtoRate: rate(carrier.activeRto + carrier.finalRto, carrier.delivered + carrier.activeRto + carrier.finalRto),
    codShare: rate(carrier.codShipments, carrier.codShipments + carrier.prepShipments),
    prepaidShare: rate(carrier.prepShipments, carrier.codShipments + carrier.prepShipments)
  }));
  return {
    sourcePopulation,
    shopifyReconciliation: {
      shopifyPlacedOrders: selectedCommerceOrders.size, matchedShopifyOrders: matchedCommerce.size,
      dispatchedShopifyOrders: dispatchedCommerce.size,
      unmatchedShopifyOrders: selectedCommerceOrders.size - matchedCommerce.size,
      scopedSrOrdersWithoutShopifyMatch: scopedOrders.filter(row => !row.commerceOrder).length
    },
    statusDistribution,
    stateBreakdown: [...states.values()].map(({ state, volume, orderValuePaise, knownValues }) => ({
      state, volume, gmv: !hasProductFilter && knownValues === volume ? orderValuePaise / 100 : null
    })).sort((a, b) => b.volume - a.volume || a.state.localeCompare(b.state)),
    cohorts: [...dates.values()].map(({ finalRto, ...day }) => ({
      ...day, deliveryRate: rate(day.delivered, day.delivered + day.rto)
    })).sort((a, b) => b.date.localeCompare(a.date)),
    courierScorecard,
    productDelivery: [...productGroups.values()].map(product => ({
      ...product, deliveryRate: rate(product.delivered, product.delivered + product.returned)
    }))
  };
}

function periodWhere(tenantId, column, start, end, tenantColumn = 'tenant_id') {
  const parameters = [tenantId];
  let clause = `WHERE ${tenantColumn} = ?`;
  if (start) { clause += ` AND ${column} >= ?`; parameters.push(start); }
  if (end) { clause += ` AND ${column} <= ?`; parameters.push(end); }
  return { clause, parameters };
}

async function readShiprocketShipments(tenantId, cleanStart, cleanEnd, connectedStore) {
  const scope = await getShiprocketStoreScope(tenantId);
  const { clause, parameters } = periodWhere(tenantId, 'SUBSTRING(l.order_date, 1, 10)', cleanStart, cleanEnd, 'l.tenant_id');
  const rows = await queryAllAsync(`SELECT l.*, g.destination_state, g.order_value
    FROM shiprocket_ledger l
    LEFT JOIN shiprocket_order_geography g ON g.tenant_id = l.tenant_id AND g.shiprocket_order_id = l.shiprocket_order_id
    ${clause}`, parameters);
  return rows.filter(row => isShipmentInStoreScope(row, scope)).map(row => shiprocketRecord(row, connectedStore));
}

const fulfillmentSources = new Map([
  ['shiprocket', {
    legacyReport: true,
    read: readShiprocketShipments
  }],
  ['lorrigo', {
    postedChargesAvailable: false,
    read: async (tenantId, start, end, connectedStore, includeRateRequest) => {
      const orders = await readScopedLorrigoOrders(tenantId, { startDate: start, endDate: end });
      return orders.map(order => lorrigoRecord(order, connectedStore, includeRateRequest));
    }
  }]
]);

export function isFulfillmentReport(provider) {
  return provider === 'all' || fulfillmentSources.has(provider);
}

export function usesCombinedFinancialFulfillment(activity) {
  const sources = activity?.coverage ?? [];
  const extraSources = sources.filter(source => source.provider !== 'shiprocket');
  if (!sources.some(source => source.provider === 'shiprocket')) return extraSources.length > 0;

  // A newly linked courier or an empty period must not displace existing Shiprocket accounts.
  // Once a configured source fails, the combined totals are incomplete until it can be read.
  if (extraSources.some(source => !source.available && !source.scopeRequired)) return true;
  if (!activity.records.some(record => record.provider !== 'shiprocket')) return false;
  if (!activity.filters?.productId && !activity.filters?.paymentMode) return true;

  const { packages } = reconcileFulfillmentActivity(activity.records, activity.commerceRows, activity.filters);
  return packages.some(parcel => parcel.providers.some(provider => provider !== 'shiprocket'));
}

export function hasIncompleteFreightCoverage(coverage, sourcePopulation) {
  return coverage.some(source => !source.available || source.postedChargesAvailable === false)
    || (sourcePopulation?.unverifiedFreightParcels ?? 0) > 0;
}

export async function readFulfillmentActivity({ tenantId, provider = 'all', preserveLegacy = false, includeRateRequest = false, ...selection }) {
  if (!tenantId) throw new Error('A workspace is required to read fulfillment data.');
  const range = resolveCanonicalDateRange(selection);
  const { cleanStart, cleanEnd } = range;
  const filters = { ...selection, cleanStart, cleanEnd };
  const connections = await getTenantConnections(tenantId);
  const hasHistoricalLedger = source => fulfillmentSources.get(source.provider).legacyReport && Number(source.recordsProcessed) > 0;
  const sources = connections.filter(connection =>
    fulfillmentSources.has(connection.provider)
      && (connected.has(connection.status) || (connection.enabled && connection.status === 'ERROR') || hasHistoricalLedger(connection))
      && (provider === 'all' || provider === connection.provider)
  );
  if (preserveLegacy && sources.length === 1 && fulfillmentSources.get(sources[0].provider).legacyReport
    && (connected.has(sources[0].status) || hasHistoricalLedger(sources[0]))) {
    return { legacy: true, range, filters };
  }

  const connectedStore = sources.length
    ? (await getConnectorDecryptedCredentials({ tenantId, provider: 'shopify' }))?.storeDomain
    : null;
  const { clause, parameters } = periodWhere(tenantId, 'date', cleanStart, cleanEnd);
  const [settled, commerceRows] = await Promise.all([
    Promise.allSettled(sources.map(async source => {
      if (source.status === 'ERROR' && fulfillmentSources.get(source.provider).legacyReport && !hasHistoricalLedger(source)) {
        throw new Error('Historical data could not be loaded.');
      }
      return fulfillmentSources.get(source.provider).read(tenantId, cleanStart, cleanEnd, connectedStore, includeRateRequest);
    })),
    queryAllAsync(`SELECT shopify_order_id, sku, product_id, product_name, payment_gateway, fulfillment_tracking,
                          quantity, total_gmv, customer_state
                   FROM shopify_orders ${clause}`, parameters)
  ]);
  const coverage = sources.map((source, index) => {
    const result = settled[index];
    return {
      provider: source.provider, name: source.displayName, available: result.status === 'fulfilled',
      postedChargesAvailable: fulfillmentSources.get(source.provider).postedChargesAvailable,
      scopeRequired: result.status === 'rejected' && result.reason?.scopeRequired === true,
      message: result.status === 'rejected'
        ? (result.reason?.scopeRequired ? result.reason.message : `${source.displayName} data could not be loaded.`)
        : null
    };
  });
  const records = settled.flatMap(result => result.status === 'fulfilled' ? result.value : []);
  const scopeRequired = coverage.some(source => source.scopeRequired);
  return { range, filters, coverage, scopeRequired, records, commerceRows };
}

export async function getFulfillmentDashboard(selection) {
  const activity = await readFulfillmentActivity({ ...selection, preserveLegacy: true });
  if (activity.legacy) return activity;
  const { coverage, scopeRequired, records, commerceRows, filters } = activity;
  if (coverage.every(source => !source.available)) return { coverage, scopeRequired };
  const data = buildFulfillmentIntelligence(records, commerceRows, filters);
  const freightCoverage = data.sourcePopulation.totalFreight == null && data.sourcePopulation.forwardFreight == null ? 'unavailable' : 'partial';
  return { data: { ...data, coverage, scopeRequired, freightCoverage } };
}

async function getLorrigoParcelSelection(selection, includeRateRequest) {
  const activity = await readFulfillmentActivity({ ...selection, provider: 'lorrigo', includeRateRequest });
  if (!activity.coverage.some(source => source.available)) return null;
  const { packages, hasProductFilter } = reconcileFulfillmentActivity(activity.records, activity.commerceRows, activity.filters);
  const credentials = await getConnectorDecryptedCredentials({ tenantId: selection.tenantId, provider: 'lorrigo' });
  if (!credentials?.apiKey) return null;
  return { tenantId: selection.tenantId, apiKey: credentials.apiKey, parcels: packages, hasProductFilter, ...activity.range };
}

export async function getLorrigoRateEstimate(selection) {
  const context = await getLorrigoParcelSelection(selection, true);
  return context ? estimateLorrigoParcels(context) : null;
}

export async function getLorrigoBillingEvidence(selection) {
  const context = await getLorrigoParcelSelection(selection, false);
  if (!context) return { wallet: null, creditNotes: null };
  const parcels = context.parcels.filter(parcel => parcel.commerceOrder);
  const [walletResult, creditNotes, invoiceResult] = await Promise.allSettled([
    readLorrigoWallet({ ...context, parcels, includeEvidence: true }),
    readLorrigoCreditNoteEvidence(context),
    readLorrigoInvoicedParcels({
      ...context, parcels, includeParcelKeys: true, checkTaxInvoice: true,
      findHistoricalParcels: awbNumbers => findLorrigoInvoiceParcels(
        selection.tenantId, awbNumbers, context.cleanEnd, selection.paymentMode
      )
    })
  ]);
  const { postedParcelKeys = [], ...wallet } = walletResult.status === 'fulfilled' ? walletResult.value : {};
  const invoices = invoiceResult.status === 'fulfilled' ? invoiceResult.value : null;
  const billedParcels = new Set(invoices?.billedParcelKeys);
  return {
    wallet: walletResult.status === 'fulfilled' ? wallet : null,
    creditNotes: creditNotes.status === 'fulfilled' ? creditNotes.value : null,
    taxInvoiceAccess: invoices?.taxInvoiceAccess ?? null,
    parcelReconciliation: walletResult.status === 'fulfilled' && invoices?.historicalLookupComplete ? {
      parcelsWithPostedWalletMovements: postedParcelKeys.length,
      parcelsWithPublishedInvoices: billedParcels.size,
      parcelsInBothReports: postedParcelKeys.filter(parcelKey => billedParcels.has(parcelKey)).length
    } : null
  };
}

async function findLorrigoInvoiceParcels(tenantId, awbNumbers, cleanEnd, paymentMode) {
  const [shopifyConnection, scope] = await Promise.all([
    getConnectorDecryptedCredentials({ tenantId, provider: 'shopify' }),
    getLogisticsScope(tenantId, 'lorrigo')
  ]);
  if (!scope.channels?.length) return [];
  const records = [];
  const commerceRows = new Map();
  const sortedNumbers = [...awbNumbers].sort();
  const lookupsPerRequest = 25;
  for (let start = 0; start < sortedNumbers.length; start += lookupsPerRequest) {
    const batch = sortedNumbers.slice(start, start + lookupsPerRequest);
    const selectedNumbers = new Set(batch);
    const orders = await readLorrigoOrders(tenantId, { awbNumbers: batch });
    const parcels = orders.flatMap(order => {
      const inScope = matchesLorrigoScope(order, scope.channels);
      const parcel = lorrigoRecord(order, shopifyConnection?.storeDomain, false);
      if (!inScope && (!shopifyConnection?.storeDomain || !parcel.shopifyChannel)) return [];
      if (!parcel.date || parcel.date > cleanEnd
        || ![parcel.awb, parcel.returnAwb].some(number => selectedNumbers.has(identifier(number)))) return [];
      // Outside the current courier scope, require exact Shopify evidence for this billed parcel.
      return [{ ...parcel, requireShopifyTracking: !inScope }];
    });
    if (!parcels.length) continue;

    records.push(...parcels);
    const orderRefs = [...new Set(parcels.map(parcel => parcel.orderRef).filter(Boolean))];
    const referenceClause = orderRefs.length
      ? [`UPPER(LTRIM(TRIM(shopify_order_id), '#')) IN (${orderRefs.map(() => '?').join(', ')})`]
      : [];
    const trackingNumbers = [...new Set(parcels.map(parcel => identifier(parcel.awb))
      .filter(number => /^[A-Z0-9_-]{1,64}$/.test(number)))];
    const trackingClause = trackingNumbers.map(() => "UPPER(fulfillment_tracking) LIKE ? ESCAPE '!'");
    const searchClauses = [...referenceClause, ...trackingClause];
    if (!searchClauses.length) continue;

    const lines = await queryAllAsync(`SELECT id, shopify_order_id, sku, product_id, product_name, payment_gateway,
                            fulfillment_tracking, quantity, total_gmv, customer_state
                     FROM shopify_orders
                     WHERE tenant_id = ? AND (${searchClauses.join(' OR ')})`, [
      tenantId, ...orderRefs, ...trackingNumbers.map(number => `%${number.replaceAll('_', '!_')}%`)
    ]);
    for (const line of lines) commerceRows.set(line.id, line);
  }
  return reconcileFulfillmentActivity(records, [...commerceRows.values()], { paymentMode }).packages
    .filter(parcel => parcel.commerceOrder);
}

export async function getLorrigoFreightEvidence(selection) {
  const context = await getLorrigoParcelSelection(selection, false);
  if (!context) return { wallet: null, shippingCharges: null, invoiceCharges: null };
  const [wallet, shippingCharges, invoiceCharges] = await Promise.allSettled([
    readLorrigoWallet(context),
    readLorrigoShippingCharges(context),
    selection.includeInvoices && !context.hasProductFilter
      ? readLorrigoInvoicedParcels({
        ...context,
        parcels: context.parcels.filter(parcel => parcel.commerceOrder),
        includeBreakdown: true,
        findHistoricalParcels: awbNumbers => findLorrigoInvoiceParcels(
          selection.tenantId, awbNumbers, context.cleanEnd, selection.paymentMode
        )
      })
      : null
  ]);
  if (wallet.status === 'rejected' && shippingCharges.status === 'rejected' &&
      (invoiceCharges.status === 'rejected' || invoiceCharges.value == null)) throw wallet.reason;
  return {
    wallet: wallet.status === 'fulfilled' ? wallet.value : null,
    shippingCharges: shippingCharges.status === 'fulfilled' ? shippingCharges.value : null,
    invoiceCharges: invoiceCharges.status === 'fulfilled' ? invoiceCharges.value : null
  };
}

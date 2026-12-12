import { getConnectorDecryptedCredentials } from './connectionManager.js';
import { readFulfillmentActivity, reconcileFulfillmentActivity } from './fulfillmentReadService.js';
import { readLorrigoShippingCharges } from './lorrigoWallet.js';
import { buildProviderDeliveryRates } from './providerDeliveryRateService.js';
import { THRESHOLD_TERMINAL_ORDERS } from './productDeliveryRateService.js';
import { getKolkataTodayString } from '../utils/dateResolver.js';

function startOfLookback(endDate, days) {
  const first = new Date(endDate + 'T00:00:00Z');
  first.setUTCDate(first.getUTCDate() - days + 1);
  return first.toISOString().slice(0, 10);
}

export async function readProviderFinancialHistory(tenantId, activity, cleanEnd) {
  if (!activity.coverage.some(source => source.provider === 'lorrigo' && source.available)) return null;
  const endDate = cleanEnd || getKolkataTodayString();
  const startDate = startOfLookback(endDate, 30);
  const deliveryStartDate = startOfLookback(endDate, 90);
  const [history, credentials] = await Promise.all([
    activity.filters.cleanStart === deliveryStartDate && activity.filters.cleanEnd === endDate
      && !activity.filters.productId && !activity.filters.paymentMode
      ? activity : readFulfillmentActivity({ tenantId, startDate: deliveryStartDate, endDate }),
    getConnectorDecryptedCredentials({ tenantId, provider: 'lorrigo' })
  ]);
  if (history.coverage.some(source => !source.available)) return null;
  const { scopedOrders, packages } = reconcileFulfillmentActivity(history.records, history.commerceRows, history.filters);
  const verifiedParcels = packages.filter(parcel => parcel.commerceOrder);
  const rates = buildProviderDeliveryRates({
    scopedOrders: scopedOrders.filter(order => order.commerceOrder),
    packages: verifiedParcels
  });
  const lorrigoParcels = verifiedParcels.filter(parcel => parcel.date >= startDate
    && parcel.providers.includes('lorrigo') && !parcel.providers.includes('shiprocket'));
  const charges = credentials?.apiKey && lorrigoParcels.length
    ? await readLorrigoShippingCharges({
        apiKey: credentials.apiKey, parcels: lorrigoParcels, cleanStart: startDate, cleanEnd: endDate,
        includeHistoricalSamples: true
      }).catch(() => null)
    : null;

  const freightRows = lorrigoParcels.flatMap(parcel => {
    const charge = charges?.historicalSamples.get(String(parcel.awb).toUpperCase());
    if (!charge) return [];
    const [item] = parcel.explicitProducts;
    const sku = parcel.explicitProducts.length === 1 && !item.ambiguous && item.quantity != null ? item.sku : undefined;
    return [{
      awb_code: `lorrigo:${parcel.awb}`, courier_name: parcel.courier,
      payment_mode: parcel.payment, order_date: parcel.date, status: parcel.status,
      sku, total_deductions: charge.freight
    }];
  });
  return {
    rates, freightRows, startDate, endDate, deliveryStartDate,
    historicalSamples: charges?.historicalSamples.size ?? 0,
    shiprocketAvailable: history.coverage.some(source => source.provider === 'shiprocket' && source.available),
    eligibleParcels: lorrigoParcels.filter(parcel => parcel.awb && parcel.status !== 'CANCELLED').length
  };
}

export function projectFreightByOrder({ selectedOrders, fullBasketRows, productKey, historicalRates }) {
  const fullOrders = new Map();
  for (const line of fullBasketRows ?? []) {
    const orderId = String(line.shopify_order_id ?? '').trim();
    if (!selectedOrders.has(orderId)) continue;
    if (!fullOrders.has(orderId)) fullOrders.set(orderId, []);
    fullOrders.get(orderId).push(line);
  }

  const allocated = new Map();
  let allOrdersPaise = 0;
  let orderRatesKnown = true;
  for (const [orderId, selectedLines] of selectedOrders) {
    const basket = fullBasketRows == null ? selectedLines : fullOrders.get(orderId);
    const selectedKeys = new Set(selectedLines.map(productKey));
    if (!basket) {
      for (const key of selectedKeys) allocated.set(key, null);
      continue;
    }
    const units = new Map();
    for (const line of basket) {
      const key = productKey(line);
      const quantity = Number(line.quantity);
      const validQuantity = Number.isSafeInteger(quantity) && quantity > 0;
      const previous = units.has(key) ? units.get(key) : 0;
      units.set(key, validQuantity && previous != null ? previous + quantity : null);
    }
    const keys = [...units.keys()].sort();
    const specificRate = keys.length === 1 ? historicalRates.get(keys[0])?.effectiveRate : null;
    const rate = specificRate ?? historicalRates.get('__TENANT_OVERALL__')?.effectiveRate;
    const paise = Number.isFinite(rate) ? Math.round(rate * 100) : null;
    const unitsKnown = [...units.values()].every(Number.isSafeInteger);
    const totalUnits = [...units.values()].reduce((sum, quantity) => sum + quantity, 0);
    for (const key of selectedKeys) if (!units.has(key)) allocated.set(key, null);
    let cumulativeUnits = 0;
    let orderAllocated = 0;
    for (const key of keys) {
      cumulativeUnits += units.get(key) ?? 0;
      const cumulativePaise = keys.length === 1 ? paise
        : paise != null && unitsKnown ? Math.round(paise * cumulativeUnits / totalUnits) : null;
      const share = cumulativePaise == null ? null : cumulativePaise - orderAllocated;
      if (cumulativePaise != null) orderAllocated = cumulativePaise;
      if (!selectedKeys.has(key)) continue;
      const previous = allocated.has(key) ? allocated.get(key) : 0;
      allocated.set(key, share != null && previous != null ? previous + share : null);
    }
    orderRatesKnown &&= paise != null;
    allOrdersPaise += paise ?? 0;
  }

  const selectedPaise = fullBasketRows == null ? (orderRatesKnown ? allOrdersPaise : null)
    : ([...allocated.values()].every(Number.isSafeInteger)
      ? [...allocated.values()].reduce((sum, paise) => sum + paise, 0) : null);
  return {
    total: selectedPaise == null ? null : selectedPaise / 100,
    products: new Map([...allocated].map(([key, paise]) => [key, paise == null ? null : paise / 100]))
  };
}

function qualifiedProductRate(group) {
  return group && group.deliveredOrders + group.finalRtoOrders >= THRESHOLD_TERMINAL_ORDERS
    ? group.canonicalDeliveryRate
    : null;
}

export function historicalProviderRates(history, sku) {
  const product = history?.rates.productMap.get(sku);
  const portfolio = history?.rates.portfolioStats;
  const overall = portfolio?.blended.deliveryRate ?? null;
  const modeRate = mode => qualifiedProductRate(product?.[mode])
    ?? (portfolio?.[mode].eligible >= THRESHOLD_TERMINAL_ORDERS ? portfolio[mode].deliveryRate : overall);
  return {
    cod: { canonicalDeliveryRate: modeRate('cod') },
    prepaid: { canonicalDeliveryRate: modeRate('prepaid') },
    blended: { canonicalDeliveryRate: qualifiedProductRate(product?.blended) ?? overall }
  };
}

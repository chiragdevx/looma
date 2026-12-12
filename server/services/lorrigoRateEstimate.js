import { createHash } from 'node:crypto';

const endpoint = 'https://app.lorrigo.com/api/v2/shipments/serviceable-couriers';
const rateCache = new Map();
const cacheTtl = 15 * 60_000;
const money = value => (typeof value === 'number' || (typeof value === 'string' && value.trim()))
  && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const norm = value => String(value ?? '').trim().toLowerCase();

export function rateRequestForOrder(order) {
  const pkg = order.packageDetails ?? {};
  const pickup = String(order.hub?.pincode ?? '').trim();
  const destination = String(order.customer?.pincode ?? '').trim();
  const mode = norm(order.paymentType);
  const sizes = [pkg.deadWeight, pkg.length, pkg.breadth, pkg.height].map(money);
  const collectable = money(order.amountToCollect);
  if (!/^\d{6}$/.test(pickup) || !/^\d{6}$/.test(destination) || sizes.some(v => !(v > 0))
    || !['cod', 'prepaid'].includes(mode) || (mode === 'cod' && !(collectable > 0))
    || !order.courier || order.is_reverse_order === true) return null;
  return {
    pickupPincode: pickup, deliveryPincode: destination, weight: sizes[0], weightUnit: 'kg',
    boxLength: sizes[1], boxWidth: sizes[2], boxHeight: sizes[3], sizeUnit: 'cm',
    paymentType: mode === 'cod' ? 1 : 0, collectableAmount: mode === 'cod' ? collectable : 0,
    ...(money(order.totalAmount) !== null ? { orderValue: money(order.totalAmount) } : {}),
    ...(order.hub?.id ? { hubId: order.hub.id } : {})
  };
}

export function matchRate(rates, parcel) {
  const candidates = rates.filter(r => norm(r.name) === norm(parcel.courier) && !r.is_reversed_courier);
  if (!parcel.courier || candidates.length !== 1) return null;
  const booking = money(candidates[0].total_price);
  const rto = parcel.status === 'FINAL_RTO' ? money(candidates[0].rto_charges) : 0;
  if (booking === null || rto === null) return null;
  return Math.round(booking * 100) + Math.round(rto * 100);
}

export async function estimateLorrigoParcels({ tenantId, apiKey, parcels, fetchRates = fetch }) {
  const eligible = parcels.filter(p => p.awb && p.status !== 'CANCELLED');
  const identity = createHash('sha256').update(JSON.stringify([tenantId, apiKey])).digest('hex');
  const requests = new Map();
  const asOf = Date.now();
  let halted = false;
  let priced = 0;
  let totalPaise = 0;
  const unpriced = { missingDetails: 0, rateLookupFailed: 0, bookedRateUnavailable: 0 };
  const signal = AbortSignal.timeout(15000);
  for (const [key, entry] of rateCache) if (entry.expires <= asOf) rateCache.delete(key);
  for (const parcel of eligible) {
    if (!parcel.rateRequest) {
      unpriced.missingDetails++;
      continue;
    }
    const body = JSON.stringify(parcel.rateRequest);
    if (!requests.has(body)) requests.set(body, []);
    requests.get(body).push(parcel);
  }
  const jobs = requests.entries();
  async function worker() {
    for (const [body, group] of jobs) {
      const key = createHash('sha256').update(identity + body).digest('hex');
      let rates = rateCache.get(key)?.rates;
      if (!rates) {
        if (halted || signal.aborted) {
          unpriced.rateLookupFailed += group.length;
          continue;
        }
        try {
          const response = await fetchRates(endpoint, {
            method: 'POST', redirect: 'error', signal,
            headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json', 'Content-Type': 'application/json' }, body
          });
          if ([401, 403, 429].includes(response.status)) halted = true;
          if (!response.ok) {
            unpriced.rateLookupFailed += group.length;
            continue;
          }
          rates = (await response.json()).rates;
          if (!Array.isArray(rates)) {
            unpriced.rateLookupFailed += group.length;
            continue;
          }
          if (rateCache.size >= 4000) rateCache.delete(rateCache.keys().next().value);
          rateCache.set(key, { rates, expires: Date.now() + cacheTtl });
        } catch {
          unpriced.rateLookupFailed += group.length;
          continue;
        }
      }
      for (const parcel of group) {
        const cents = matchRate(rates, parcel);
        if (cents === null) {
          unpriced.bookedRateUnavailable++;
          continue;
        }
        priced++;
        totalPaise += cents;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, requests.size) }, worker));
  return { eligible: eligible.length, priced, subtotal: priced ? totalPaise / 100 : null, unpriced };
}

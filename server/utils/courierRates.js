/**
 * Canonical Carrier Benchmark Rates & Dynamic Freight Resolver
 * 
 * Maps carrier partner names to their authentic contracted rate cards
 * based on verified account serviceability from Shiprocket.
 */

export const CANONICAL_COURIER_RATES = {
  'ekart logistics surface': { base: 61.00, gst: 10.98, total: 71.98 },
  'ekart surface 2kg': { base: 95.00, gst: 17.10, total: 112.10 },
  'amazon ds': { base: 59.00, gst: 10.62, total: 69.62 },
  'dtdc surface': { base: 59.00, gst: 10.62, total: 69.62 },
  'dtdc surface_network stress': { base: 64.00, gst: 11.52, total: 75.52 },
  'delhivery surface': { base: 52.31, gst: 9.41, total: 61.72 },
  'delhivery 10k surface': { base: 52.31, gst: 9.41, total: 61.72 },
  'delhivery surface 2 kgs': { base: 85.00, gst: 15.30, total: 100.30 },
  'xpressbees air': { base: 56.54, gst: 10.18, total: 66.72 },
  'xpressbees ds new': { base: 55.00, gst: 9.90, total: 64.90 },
  'shadowfax ds 500': { base: 49.00, gst: 8.82, total: 57.82 },
  'shadowfax surface': { base: 47.00, gst: 8.46, total: 55.46 },
  'shadowfax reverse surface': { base: 50.00, gst: 9.00, total: 59.00 },
  'xpressbees surface': { base: 45.53, gst: 8.19, total: 53.72 },
  'xpressbees brands': { base: 45.53, gst: 8.19, total: 53.72 },
  'xpressbees surface 2kg': { base: 80.00, gst: 14.40, total: 94.40 },
  'xpressbees reverse surface': { base: 48.00, gst: 8.64, total: 56.64 },
  'blue dart surface': { base: 63.00, gst: 11.34, total: 74.34 },
  'blue dart air': { base: 75.00, gst: 13.50, total: 88.50 },
  'bluedart surface - select  500gm': { base: 65.00, gst: 11.70, total: 76.70 }
};

/**
 * Returns the contracted benchmark rate for a given carrier partner name
 */
export function getCourierBenchmarkRate(courierName) {
  const norm = String(courierName || '').toLowerCase().trim();
  if (!norm || norm === 'direct carrier' || norm === 'other' || norm === 'default_courier') {
    return { base: 55.00, gst: 9.90, total: 64.90 };
  }

  // Exact match
  if (CANONICAL_COURIER_RATES[norm]) {
    return CANONICAL_COURIER_RATES[norm];
  }

  // Substring match
  for (const [key, val] of Object.entries(CANONICAL_COURIER_RATES)) {
    if (norm.includes(key) || key.includes(norm)) {
      return val;
    }
  }

  // Broad carrier family fallbacks
  if (norm.includes('ekart')) return CANONICAL_COURIER_RATES['ekart logistics surface'];
  if (norm.includes('amazon')) return CANONICAL_COURIER_RATES['amazon ds'];
  if (norm.includes('dtdc')) return CANONICAL_COURIER_RATES['dtdc surface'];
  if (norm.includes('delhivery')) return CANONICAL_COURIER_RATES['delhivery surface'];
  if (norm.includes('shadowfax')) return CANONICAL_COURIER_RATES['shadowfax surface'];
  if (norm.includes('xpressbees') && norm.includes('air')) return CANONICAL_COURIER_RATES['xpressbees air'];
  if (norm.includes('xpressbees')) return CANONICAL_COURIER_RATES['xpressbees surface'];
  if (norm.includes('blue dart') || norm.includes('bluedart')) return CANONICAL_COURIER_RATES['blue dart surface'];

  return { base: 55.00, gst: 9.90, total: 64.90 };
}

/**
 * Resolves forward freight charges from a source shipment payload,
 * inspecting nested charges object, explicit charges, or courier benchmark
 */
export function extractShipmentFreightCharges(s, courierName) {
  if (!s) {
    return getCourierBenchmarkRate(courierName).base;
  }

  // 1. Check nested charges object from /shipments API
  const charges = s.charges;
  if (charges && typeof charges === 'object') {
    const rawFwd = parseFloat(charges.freight_charges || charges.applied_weight_amount || charges.charge_weight_amount);
    if (!isNaN(rawFwd) && rawFwd > 0) {
      return Number(rawFwd.toFixed(2));
    }
  }

  // 2. Check direct fields on shipment / order
  const directFwd = parseFloat(s.shipping_charges || s.freight_charges || s.applied_weight_amount);
  if (!isNaN(directFwd) && directFwd > 0) {
    return Number(directFwd.toFixed(2));
  }

  // 3. Check cost field if provided
  const cost = parseFloat(s.cost);
  if (!isNaN(cost) && cost > 0) {
    return Number(cost.toFixed(2));
  }

  // 4. Contracted carrier benchmark rate
  return getCourierBenchmarkRate(courierName).base;
}

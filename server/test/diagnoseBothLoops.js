import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function diagnoseBothLoops() {
  const res = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'last30d' });
  console.log('=== Portfolio Stats from getAllProductDeliveryRates ===');
  console.log(res.portfolioStats);
  console.log('statusSummary:', res.statusSummary);

  // Sum up all SKU-level pipelines
  const skuSum = {
    unfulfilled: 0,
    pickupPending: 0,
    inTransit: 0,
    ndr: 0,
    delivered: 0,
    rto: 0,
    cancelled: 0,
    total: 0
  };

  for (const p of res.products) {
    const pipe = p.pipelineBreakdown?.overall || {};
    skuSum.unfulfilled += pipe.unfulfilled || 0;
    skuSum.pickupPending += pipe.pickupPending || 0;
    skuSum.inTransit += pipe.inTransit || 0;
    skuSum.ndr += pipe.ndr || 0;
    skuSum.delivered += pipe.delivered || 0;
    skuSum.rto += pipe.rto || 0;
    skuSum.cancelled += pipe.cancelled || 0;
    skuSum.total += pipe.total || 0;
  }

  console.log('=== Sum of SKU-level pipelines ===');
  console.log(skuSum);
}

diagnoseBothLoops().catch(console.error);

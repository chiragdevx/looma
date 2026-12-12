import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';

async function verify() {
  console.log('Testing getCanonicalIntelligenceData for yesterday (Sep 5)...');
  const data = await getCanonicalIntelligenceData({ tenantId: 'buddhaji', preset: 'yesterday' });
  const proj = data?.pnl?.projected?.portfolio;
  const actual = data?.pnl?.liveActuals?.portfolio;

  console.log('\n=== YESTERDAY PROJECTED PORTFOLIO ===');
  console.log('Placed GMV: ₹' + proj.grossPlacedGmv);
  console.log('Projected Delivered Revenue: ₹' + proj.projectedDeliveredRevenue);
  console.log('Projected COGS: ₹' + proj.projectedCogs);
  console.log('Projected Shipping Freight: ₹' + proj.projectedShippingFreight);
  console.log('Projected PG Fees: ₹' + proj.projectedPgFees);
  console.log('Projected Checkout Fees: ₹' + proj.projectedCheckoutFees);
  console.log('Meta Base Spend: ₹' + proj.metaBaseSpend);
  console.log('Projected EBITDA (Profit): ₹' + proj.projectedEbitda);
  console.log('Projected Margin: ' + proj.projectedMargin + '%');
  console.log('Expected Freight Metadata:', {
    source: proj.expectedFreightMetadata?.source,
    hierarchyLevel: proj.expectedFreightMetadata?.hierarchyLevel,
    effectiveCostPerShipment: proj.expectedFreightMetadata?.effectiveCostPerShipment,
    baseFreight: proj.expectedFreightMetadata?.baseFreight,
    expectedRtoFreight: proj.expectedFreightMetadata?.expectedRtoFreight,
    courierGst: proj.expectedFreightMetadata?.courierGst,
    totalExpectedFreight: proj.expectedFreightMetadata?.totalExpectedFreight
  });

  console.log('\n=== YESTERDAY PRODUCTS IN PROJECTED LEADERBOARD ===');
  let productFreightSum = 0;
  for (const p of data?.pnl?.projected?.products || []) {
    if (p.orders > 0) {
      productFreightSum += p.projectedShippingFreight;
      console.log('Product: ' + p.sku + ' | Orders: ' + p.orders + ' | Projected Freight: ₹' + p.projectedShippingFreight + ' (₹' + (p.projectedShippingFreight / p.orders).toFixed(2) + '/order) | Meta Level: ' + p.expectedFreightMetadata?.hierarchyLevel + ' (₹' + p.expectedFreightMetadata?.effectiveCostPerShipment + ')');
    }
  }
  console.log('\nSum of Products Projected Freight: ₹' + productFreightSum.toFixed(2));
  console.log('Portfolio Projected Shipping Freight: ₹' + proj.projectedShippingFreight.toFixed(2));
  const diff = Math.abs(productFreightSum - proj.projectedShippingFreight);
  console.log('Reconciliation Difference: ₹' + diff.toFixed(4) + (diff < 0.05 ? ' [PERFECT MATCH]' : ' [MISMATCH]'));

  console.log('\n=== YESTERDAY LIVE ACTUALS (SETTLED) ===');
  console.log('Actual Settled Logistics: ₹' + actual.actualLogistics);
  console.log('Difference between Projected Freight and Settled Freight: ₹' + (proj.projectedShippingFreight - actual.actualLogistics).toFixed(2));

  process.exit(0);
}

verify().catch(e => {
  console.error(e);
  process.exit(1);
});

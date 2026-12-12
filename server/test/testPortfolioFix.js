// Quick portfolio verification test after order-grain fix
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

(async () => {
  try {
    const result = await getAllProductDeliveryRates({
      tenantId: 'buddhaji',
      range: 'maximum'
    });
    const ps = result.portfolioStats;
    console.log('=== PORTFOLIO STATS FROM getAllProductDeliveryRates (Maximum) ===');
    console.log('Total Shopify Orders:', ps.totalShopifyOrders);
    console.log('Matched:', ps.totalMatchedOrders);
    console.log('Unmatched:', ps.totalUnmatchedOrders);
    console.log('Match Rate:', ps.matchRate + '%');
    console.log('Logistics Records:', ps.totalLogisticsRecords);
    console.log('');
    console.log('Pipeline:');
    console.log('  Unfulfilled:', ps.unfulfilled);
    console.log('  In Transit:', ps.inTransit);
    console.log('  NDR:', ps.ndr);
    console.log('  Delivered:', ps.delivered);
    console.log('  RTO:', ps.rto);
    console.log('  Exception:', ps.exception);
    console.log('  Cancelled:', ps.cancelled);
    console.log('  Unknown:', ps.unknown);
    const sum = (ps.unfulfilled||0) + (ps.inTransit||0) + (ps.ndr||0) + (ps.delivered||0) + (ps.rto||0) + (ps.exception||0) + (ps.cancelled||0) + (ps.unknown||0);
    console.log('');
    console.log('Pipeline Sum:', sum, 'vs Total Orders:', ps.totalShopifyOrders);
    console.log('EXACT INVARIANT MATCH:', sum === ps.totalShopifyOrders);
    console.log('');
    console.log('Delivery Rates:');
    console.log('  COD:', ps.codDeliveryRate, '% (', ps.codDelivered, 'del /', ps.codNdr, 'ndr /', ps.codRto, 'rto )');
    console.log('  Prepaid:', ps.prepaidDeliveryRate, '% (', ps.prepaidDelivered, 'del /', ps.prepaidNdr, 'ndr /', ps.prepaidRto, 'rto )');
    console.log('  Blended:', ps.blendedDeliveryRate, '%');

    // Cross-check with test expected values
    console.log('');
    console.log('=== CROSS-CHECK WITH ORDER-GRAIN TEST ===');
    const expected = { UNFULFILLED: 41, IN_TRANSIT: 129, ACTIVE_NDR: 20, DELIVERED: 1697, RTO: 510, EXCEPTION: 0, CANCELLED: 19 };
    const actual = { UNFULFILLED: ps.unfulfilled, IN_TRANSIT: ps.inTransit, ACTIVE_NDR: ps.ndr, DELIVERED: ps.delivered, RTO: ps.rto, EXCEPTION: ps.exception, CANCELLED: ps.cancelled };
    let allMatch = true;
    for (const [key, val] of Object.entries(expected)) {
      const match = actual[key] === val;
      if (!match) allMatch = false;
      console.log(`  ${key}: expected=${val} actual=${actual[key]} ${match ? '✓' : '✗ MISMATCH'}`);
    }
    console.log('');
    console.log(allMatch ? '✓ ALL CROSS-CHECKS PASS' : '✗ SOME CROSS-CHECKS FAILED');

    process.exit(0);
  } catch(e) {
    console.error('Error:', e.message);
    console.error(e.stack);
    process.exit(1);
  }
})();

// Quick diagnostic to get actual current values for test assertions
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

(async () => {
  try {
    const presets = ['last_7d', 'last_30d', 'this_month', 'maximum'];
    for (const preset of presets) {
      const data = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset });
      const ps = data.portfolioStats;
      const ss = data.statusSummary;
      console.log(`\n=== ${preset} ===`);
      console.log(`statusSummary.total: ${ss.total}`);
      console.log(`portfolioStats.totalShopifyOrders: ${ps.totalShopifyOrders}`);
      console.log(`Pipeline: U=${ps.unfulfilled} T=${ps.inTransit} N=${ps.ndr} D=${ps.delivered} R=${ps.rto} E=${ps.exception} C=${ps.cancelled}`);
      console.log(`Pipeline sum: ${ps.unfulfilled + ps.inTransit + ps.ndr + ps.delivered + ps.rto + (ps.exception||0) + (ps.cancelled||0)}`);
      console.log(`blended.eligible: ${ps.blended.eligible}`);
      console.log(`blended.deliveryRate: ${ps.blended.deliveryRate}`);

      // Check Nebulizer
      const neb = data.products.find(p => p.sku === 'S429');
      if (neb) {
        console.log(`S429 totalOrders: ${neb.totalOrders || neb.shopifyOrderMix?.totalOrders}`);
      }
    }
    process.exit(0);
  } catch(e) {
    console.error(e.message, e.stack);
    process.exit(1);
  }
})();

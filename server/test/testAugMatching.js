import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

async function testAugMatching() {
  const window = resolveCanonicalDateRange({ preset: 'this_month' });
  console.log('Window:', window);

  const scope = await getLogisticsScope('buddhaji');
  console.log('Scope channels:', scope.channels);

  const rawLedgers = await queryAllAsync("SELECT order_id, channel_order_id, sku, payment_mode, status, raw_status, awb_code, order_date, channel_id, channel_name, pickup_location, pickup_location_id FROM shiprocket_ledger WHERE tenant_id = 'buddhaji'");
  console.log('Total rawLedgers:', rawLedgers.length);

  const periodLedgers = rawLedgers.filter(l => matchesLogisticsScope(l, scope));
  console.log('Total in-scope periodLedgers:', periodLedgers.length);

  const srByOrderKey = new Map();
  for (const l of periodLedgers) {
    const rawDate = String(l.order_date || '').split('T')[0].split(' ')[0];
    if (window.startDate && window.endDate) {
      if (rawDate < window.startDate || rawDate > window.endDate) continue;
    }
    const rawKeyCh = String(l.channel_order_id || '').trim().replace(/^#/, '');
    const rawKeyOrd = String(l.order_id || '').trim().replace(/^#/, '');
    const keys = [rawKeyCh, rawKeyOrd].filter(Boolean);
    for (const k of keys) {
      if (!srByOrderKey.has(k)) srByOrderKey.set(k, []);
      srByOrderKey.get(k).push(l);
    }
  }
  console.log('Distinct indexed SR keys in Aug:', srByOrderKey.size);

  const shopifyOrders = await queryAllAsync("SELECT shopify_order_id, sku, payment_gateway, date, tags, financial_status, fulfillment_status FROM shopify_orders WHERE tenant_id = 'buddhaji'");
  
  let totalAugShopify = 0;
  let matchedCount = 0;
  let unmatchedCount = 0;

  for (const o of shopifyOrders) {
    const rawDate = String(o.date || '').split('T')[0].split(' ')[0];
    if (window.startDate && window.endDate) {
      if (rawDate < window.startDate || rawDate > window.endDate) continue;
    }
    totalAugShopify++;
    const rawId = String(o.shopify_order_id || '').trim();
    const cleanId = rawId.replace(/^#/, '').trim();
    const srRows = srByOrderKey.get(cleanId) || [];
    if (srRows.length > 0) {
      matchedCount++;
    } else {
      unmatchedCount++;
    }
  }

  console.log({
    totalAugShopify,
    matchedCount,
    unmatchedCount,
    matchRate: `${((matchedCount / totalAugShopify) * 100).toFixed(1)}%`
  });
}

testAugMatching().catch(console.error);

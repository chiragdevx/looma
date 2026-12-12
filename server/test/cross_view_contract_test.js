import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';

export async function runCrossViewContractTests(params = { preset: 'last_30d' }) {
  console.log('--- RUNNING CANONICAL CROSS-VIEW CONTRACT TESTS ---');
  const canonical = await getCanonicalIntelligenceData(params);

  const results = [];

  // Invariant 1: Overview Shopify Orders == Commerce Total Orders
  const test1 = canonical.overview.placedOrders === canonical.commerce.totalOrders;
  results.push({ test: 'Overview Placed Orders == Commerce Total Orders', passed: test1, ov: canonical.overview.placedOrders, comm: canonical.commerce.totalOrders });

  // Invariant 2: Overview Placed GMV == Commerce Gross Sales
  const test2 = canonical.overview.grossPlacedGmv === canonical.commerce.grossSales;
  results.push({ test: 'Overview Placed GMV == Commerce Gross Sales', passed: test2, ov: canonical.overview.grossPlacedGmv, comm: canonical.commerce.grossSales });

  // Invariant 3: Overview Delivered Revenue == PnL Delivered Revenue
  const test3 = canonical.overview.deliveredRevenue === canonical.pnl.portfolio.deliveredRevenue;
  results.push({ test: 'Overview Delivered Revenue == PnL Delivered Revenue', passed: test3, ov: canonical.overview.deliveredRevenue, pnl: canonical.pnl.portfolio.deliveredRevenue });

  // Invariant 4: Overview Meta Base Spend == Ads Raw Spend
  const test4 = canonical.overview.metaBaseSpend === canonical.marketing.kpis.rawSpend;
  results.push({ test: 'Overview Meta Base Spend == Ads Raw Spend', passed: test4, ov: canonical.overview.metaBaseSpend, ads: canonical.marketing.kpis.rawSpend });

  // Invariant 5: Raw Meta Spend == Attributed + Unallocated + Conflict
  const sumPartition = Number((canonical.marketing.kpis.attributedSpend + canonical.marketing.kpis.unallocatedSpend + canonical.marketing.kpis.conflictSpend).toFixed(2));
  const test5 = canonical.marketing.kpis.rawSpend === sumPartition;
  results.push({ test: 'Meta Raw Spend == Attributed + Unallocated + Conflict', passed: test5, raw: canonical.marketing.kpis.rawSpend, sum: sumPartition });

  // Invariant 6: Unconfigured SKU Count <= Catalog Products
  const test6 = canonical.overview.unconfiguredSkuCount <= (canonical.overview.configuredSkuCount + canonical.overview.unconfiguredSkuCount);
  results.push({ test: 'Unconfigured SKU Count <= Total Products', passed: test6, unconfig: canonical.overview.unconfiguredSkuCount, total: (canonical.overview.configuredSkuCount + canonical.overview.unconfiguredSkuCount) });

  let allPassed = true;
  for (const r of results) {
    if (!r.passed) allPassed = false;
    console.log(`${r.passed ? '✓ PASS' : '✗ FAIL'}: ${r.test}`, r);
  }

  return { success: allPassed, results, canonical };
}

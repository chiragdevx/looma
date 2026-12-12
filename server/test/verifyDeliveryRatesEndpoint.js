async function verify() {
  const loginRes = await fetch('http://localhost:5000/api/auth/dev-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@buddhaji.com' })
  });
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  
  const drRes = await fetch('http://localhost:5000/api/products/delivery-rates?preset=this_month', {
    headers: { 'Cookie': cookie, 'x-tenant-id': 'buddhaji' }
  });
  const drData = await drRes.json();

  console.log('=== DELIVERY RATES VERIFICATION FOR THIS MONTH (AUG 1-31) ===');
  console.log('Status Summary:', drData.data?.statusSummary);
  console.log('NDR Stats:', {
    activeRatePct: drData.data?.ndrStats?.activeRatePct,
    deliveredCases: drData.data?.ndrStats?.deliveredCases,
    failedAttemptDenominator: drData.data?.ndrStats?.failedAttemptDenominator,
    hasSufficientData: drData.data?.ndrStats?.hasSufficientData
  });
  console.log('Portfolio Delivery Rate:', drData.data?.portfolioStats?.blended?.deliveryRate);
  console.log('Total Products Returned:', drData.data?.products?.length);

  const skus = ['S429', 'S533', 'S256', 'S470', 'S336'];
  for (const s of skus) {
    const p = drData.data?.products?.find(x => x.sku === s);
    if (!p) continue;
    console.log(`\n=== ${p.productName} (${p.sku}) ===`);
    console.log(`  Image: ${p.imageUrl}`);
    console.log(`  Total Orders: ${p.totalOrders} (COD: ${p.shopifyOrderMix?.codOrders}, Prep: ${p.shopifyOrderMix?.prepaidOrders})`);
    console.log(`  Pipeline: Unf: ${p.pipelineBreakdown?.unfulfilled}, Pickup: ${p.pipelineBreakdown?.pickupPending}, Transit: ${p.pipelineBreakdown?.inTransit}, NDR: ${p.pipelineBreakdown?.ndr}, Del: ${p.pipelineBreakdown?.delivered}, RTO: ${p.pipelineBreakdown?.rto}`);
    console.log(`  Rates: Blended = ${p.blendedDeliveryRate}%, COD = ${p.codDeliveryRate}%, Prepaid = ${p.prepaidDeliveryRate}%`);
  }
}

verify().catch(console.error);

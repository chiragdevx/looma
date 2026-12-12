import { queryAllAsync, getDb } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

async function runReconciliation() {
  await getDb();
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last_7d' });
  console.log(`=== RECONCILING LAST 7 DAYS (${cleanStart} to ${cleanEnd}) ===\n`);

  // 1. Shopify Orders for S429
  const shopifyOrders = await queryAllAsync(
    `SELECT * FROM shopify_orders 
     WHERE (sku = 'S429' OR product_id = 'prod_s429' OR LOWER(sku) = 's429') 
     AND date >= ? AND date <= ?
     ORDER BY date ASC`,
    [cleanStart, cleanEnd]
  );

  // 2. All Shopify Orders in Period
  const allShopifyOrders = await queryAllAsync(
    `SELECT * FROM shopify_orders 
     WHERE date >= ? AND date <= ?
     ORDER BY date ASC`,
    [cleanStart, cleanEnd]
  );

  // 3. Shiprocket Shipments for S429
  const srShipmentsS429 = await queryAllAsync(
    `SELECT * FROM shiprocket_ledger 
     WHERE (sku = 'S429' OR sku = 'prod_s429' OR LOWER(sku) = 's429')
     AND order_date >= ? AND order_date <= ?
     ORDER BY order_date ASC`,
    [cleanStart, cleanEnd]
  );

  // 4. All Shiprocket Shipments in Period
  const allSrShipments = await queryAllAsync(
    `SELECT * FROM shiprocket_ledger 
     WHERE order_date >= ? AND order_date <= ?
     ORDER BY order_date ASC`,
    [cleanStart, cleanEnd]
  );

  // 5. Products table
  const productS429 = await queryAllAsync(`SELECT * FROM products WHERE sku = 'S429' OR id = 'prod_s429'`);

  console.log(`--- S429 DATA ---`);
  console.log(`Shopify Orders count: ${shopifyOrders.length}`);
  const s429PlacedGmv = shopifyOrders.reduce((sum, o) => sum + (Number(o.total_gmv) || 0), 0);
  console.log(`Shopify Placed GMV: ₹${s429PlacedGmv.toFixed(2)}`);

  console.log(`Shiprocket Shipments count: ${srShipmentsS429.length}`);
  const statusCounts = {};
  let s429DeliveredCount = 0;
  let s429InTransit = 0;
  let s429Ndr = 0;
  let s429Rto = 0;
  let s429Freight = 0;

  for (const s of srShipmentsS429) {
    const st = (s.status || '').toUpperCase();
    statusCounts[st] = (statusCounts[st] || 0) + 1;
    if (st.includes('DELIVERED') && !st.includes('RTO')) s429DeliveredCount++;
    else if (st.includes('TRANSIT') || st.includes('SHIPPED') || st.includes('PICK') || st.includes('MANIFEST') || st.includes('OUT FOR DELIVERY')) s429InTransit++;
    else if (st.includes('NDR') || st.includes('UNDELIVERED')) s429Ndr++;
    else if (st.includes('RTO') || st.includes('RETURN')) s429Rto++;

    s429Freight += (Number(s.total_deductions) || 0);
  }

  console.log(`Shiprocket Statuses:`, statusCounts);
  console.log(`Delivered Shipments: ${s429DeliveredCount}, In-Transit: ${s429InTransit}, NDR: ${s429Ndr}, RTO: ${s429Rto}`);
  console.log(`Total Shipping Freight: ₹${s429Freight.toFixed(2)}`);

  // Compute exact delivered revenue based on mapped orders
  // Let's link Shopify Orders with Shiprocket Shipments by order_id
  const orderMap = new Map();
  for (const o of shopifyOrders) {
    orderMap.set(String(o.shopify_order_id || o.id), o);
  }

  let mappedDeliveredGmv = 0;
  let mappedDeliveredUnits = 0;
  let unmappedDeliveredShipments = 0;

  const reconTable = [];

  for (const s of srShipmentsS429) {
    const matchedOrder = orderMap.get(String(s.order_id));
    const st = (s.status || '').toUpperCase();
    const isDelivered = st.includes('DELIVERED') && !st.includes('RTO');
    
    let orderGmv = 0;
    let paymentMode = s.payment_mode || 'COD';
    let orderDate = s.order_date;

    if (matchedOrder) {
      orderGmv = Number(matchedOrder.total_gmv) || 0;
      paymentMode = matchedOrder.payment_gateway || paymentMode;
      orderDate = matchedOrder.date || orderDate;
    } else {
      // If no direct ID match, use product price from catalog
      const prod = productS429[0] || {};
      orderGmv = paymentMode === 'Prepaid' ? (prod.prepaid_price || 549) : (prod.cod_price || 599);
    }

    const includedInSettled = isDelivered;
    const includedAmount = isDelivered ? orderGmv : 0;

    if (isDelivered) {
      mappedDeliveredGmv += orderGmv;
      mappedDeliveredUnits += 1;
    }

    reconTable.push({
      shopifyOrderId: s.order_id,
      orderDate,
      sku: s.sku,
      paymentMode,
      shipmentId: s.id || s.awb_code,
      awb: s.awb_code,
      status: s.status,
      isDelivered,
      includedInSettled,
      includedAmount
    });
  }

  console.log(`\n--- INDEPENDENTLY CALCULATED S429 METRICS ---`);
  console.log(`Placed Shopify Orders: ${shopifyOrders.length}`);
  console.log(`Placed Shopify GMV: ₹${s429PlacedGmv.toFixed(2)}`);
  console.log(`Shiprocket Shipments: ${srShipmentsS429.length}`);
  console.log(`Delivered Shipments: ${s429DeliveredCount}`);
  console.log(`Courier-Confirmed Delivered Gross Revenue: ₹${mappedDeliveredGmv.toFixed(2)}`);
  console.log(`Actual Shipping Freight: ₹${s429Freight.toFixed(2)}`);

  // Portfolio Rollup
  console.log(`\n--- PORTFOLIO ROLLUP (LAST 7 DAYS) ---`);
  const portPlacedGmv = allShopifyOrders.reduce((sum, o) => sum + (Number(o.total_gmv) || 0), 0);
  let portDelivered = 0;
  let portInTransit = 0;
  let portNdr = 0;
  let portRto = 0;
  let portFreight = 0;

  for (const s of allSrShipments) {
    const st = (s.status || '').toUpperCase();
    if (st.includes('DELIVERED') && !st.includes('RTO')) portDelivered++;
    else if (st.includes('TRANSIT') || st.includes('SHIPPED') || st.includes('PICK') || st.includes('MANIFEST') || st.includes('OUT FOR DELIVERY')) portInTransit++;
    else if (st.includes('NDR') || st.includes('UNDELIVERED')) portNdr++;
    else if (st.includes('RTO') || st.includes('RETURN')) portRto++;
    portFreight += (Number(s.total_deductions) || 0);
  }

  console.log(`Portfolio Placed Orders: ${allShopifyOrders.length}`);
  console.log(`Portfolio Placed GMV: ₹${portPlacedGmv.toFixed(2)}`);
  console.log(`Portfolio Total Shipments: ${allSrShipments.length}`);
  console.log(`Portfolio Delivered Shipments: ${portDelivered}`);
  console.log(`Portfolio In-Transit: ${portInTransit}, NDR: ${portNdr}, RTO: ${portRto}`);
  console.log(`Portfolio Total Freight: ₹${portFreight.toFixed(2)}`);

  // Meta Insights across multiple ranges
  console.log(`\n--- META SPEND AUDIT ACROSS RANGES ---`);
  const metaRanges = ['today', 'yesterday', 'last_7d', 'last_14d', 'last_30d', 'this_month'];
  for (const preset of metaRanges) {
    const { cleanStart: mStart, cleanEnd: mEnd } = resolveCanonicalDateRange({ preset });
    const metaRows = await queryAllAsync(
      `SELECT * FROM meta_insights WHERE date >= ? AND date <= ?`,
      [mStart, mEnd]
    );
    const rawSpend = metaRows.reduce((sum, r) => sum + (Number(r.spend_base) || 0), 0);
    const attributedSpend = metaRows.filter(r => !!r.attributed_product_id).reduce((sum, r) => sum + (Number(r.spend_base) || 0), 0);
    const unmatchedSpend = metaRows.filter(r => !r.attributed_product_id).reduce((sum, r) => sum + (Number(r.spend_base) || 0), 0);

    console.log(`Preset: ${preset} (${mStart} to ${mEnd})`);
    console.log(`  Rows: ${metaRows.length}, Raw Spend: ₹${rawSpend.toFixed(2)}, Attributed: ₹${attributedSpend.toFixed(2)}, Unmatched: ₹${unmatchedSpend.toFixed(2)}, Sum Proof: ₹${(attributedSpend + unmatchedSpend).toFixed(2)} (Diff: ${(rawSpend - (attributedSpend + unmatchedSpend)).toFixed(4)})`);
  }

  process.exit(0);
}

runReconciliation().catch(err => {
  console.error(err);
  process.exit(1);
});

import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

const normalizeOrderKey = (id) => String(id || '').trim().replace(/^#/, '');

async function runDiagnosis() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  const token = await getShiprocketAuthToken(tenantId);

  const range30 = resolveCanonicalDateRange({ preset: 'last_30d', includeToday: true });
  const startDate30 = range30.startDate; // e.g. 2026-07-29
  const endDate30 = range30.endDate;     // e.g. 2026-08-27

  console.log('================================================================================');
  console.log('FORENSIC DIAGNOSIS: SHIPROCKET "ORDERS → NEW" COHORT & DATE FILTERING');
  console.log('================================================================================\n');

  console.log('Target Tenant:', tenantId);
  console.log('Saved Scope Channels:', scope.channels.map(c => `${c.channelName} (${c.channelId})`).join(', '));
  console.log('Saved Scope Pickups:', scope.channels.map(c => c.pickupLocations.join(', ')).join('; '));
  console.log(`Requested Last 30 Days: ${startDate30} to ${endDate30}\n`);

  // ============================================================================
  // PHASE 1 & 4: Live Shiprocket API Call Details & Pagination Inspection
  // ============================================================================
  console.log('--------------------------------------------------------------------------------');
  console.log('PHASE 1: EXACT LIVE API REQUEST (WITHOUT DATE FILTER FIRST)');
  console.log('--------------------------------------------------------------------------------');

  const baseEndpoint = 'https://apiv2.shiprocket.in/v1/external/orders';
  const queryParamsRaw = {
    filter_by: 'NEW',
    page: 1,
    per_page: 50
  };

  console.log('Endpoint:', baseEndpoint);
  console.log('HTTP Method: GET');
  console.log('Query Parameters Passed in Raw Call:', JSON.stringify(queryParamsRaw, null, 2));
  console.log('Headers: Authorization: Bearer [REDACTED]');

  // Fetch all pages of raw NEW orders
  let page = 1;
  const rawOrdersAllPages = [];
  const paginationDetails = [];
  let totalReportedByProvider = null;

  while (page <= 20) {
    const url = `${baseEndpoint}?filter_by=NEW&page=${page}&per_page=50`;
    const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) {
      console.log(`Page ${page} HTTP Error:`, res.status, res.statusText);
      break;
    }
    const json = await res.json();
    if (totalReportedByProvider === null && json.meta?.pagination?.total) {
      totalReportedByProvider = json.meta.pagination.total;
    }
    const data = json.data || [];
    paginationDetails.push({
      page,
      rowsReturned: data.length,
      pageTotal: json.meta?.pagination?.total || 'N/A'
    });
    if (data.length === 0) break;
    rawOrdersAllPages.push(...data);
    if (data.length < 50) break;
    page++;
  }

  console.log('\n--- PHASE 4: PAGINATION SUMMARY ---');
  console.log('Total Pages Fetched:', paginationDetails.length);
  console.log('Rows Per Page Requested: 50');
  console.log('Pagination Breakdown:', paginationDetails);
  console.log('Total Raw Records Fetched across all pages:', rawOrdersAllPages.length);
  console.log('Provider-Reported Total Count in Meta:', totalReportedByProvider);

  // Check duplicate provider order IDs & shipment IDs
  const seenOrderIds = new Set();
  const dupOrderIds = [];
  const seenShipmentIds = new Set();
  const dupShipmentIds = [];

  for (const o of rawOrdersAllPages) {
    const oid = String(o.id || o.order_id);
    if (seenOrderIds.has(oid)) dupOrderIds.push(oid);
    seenOrderIds.add(oid);

    const sid = String(o.shipment_id || (o.shipments && o.shipments[0]?.id));
    if (sid && sid !== 'undefined') {
      if (seenShipmentIds.has(sid)) dupShipmentIds.push(sid);
      seenShipmentIds.add(sid);
    }
  }
  console.log('Duplicate Provider Order IDs count:', dupOrderIds.length);
  console.log('Duplicate Shipment IDs count:', dupShipmentIds.length);

  // Filter for in-scope orders
  const inScopeAllRaw = rawOrdersAllPages.filter(o => matchesLogisticsScope({
    channel_id: String(o.channel_id),
    channel_name: o.channel_name,
    pickup_location: o.pickup_location,
    pickup_location_id: ''
  }, scope));

  console.log(`Total In-Scope Raw NEW Orders (All-Time): ${inScopeAllRaw.length}`);

  // ============================================================================
  // PHASE 2: Date Distribution of all In-Scope Records
  // ============================================================================
  console.log('\n--------------------------------------------------------------------------------');
  console.log('PHASE 2: DATE DISTRIBUTION OF ALL IN-SCOPE NEW ORDERS');
  console.log('--------------------------------------------------------------------------------');

  const dateFieldStats = {
    order_date: { min: null, max: null, nulls: 0, beforeLast30: 0, insideLast30: 0, afterLast30: 0 },
    created_at: { min: null, max: null, nulls: 0, beforeLast30: 0, insideLast30: 0, afterLast30: 0 },
    updated_at: { min: null, max: null, nulls: 0, beforeLast30: 0, insideLast30: 0, afterLast30: 0 },
    channel_created_at: { min: null, max: null, nulls: 0, beforeLast30: 0, insideLast30: 0, afterLast30: 0 }
  };

  const monthDistribution = {};

  for (const o of inScopeAllRaw) {
    // Check order_date
    const oDate = o.order_date ? o.order_date.substring(0, 10) : null;
    if (!oDate) {
      dateFieldStats.order_date.nulls++;
    } else {
      if (!dateFieldStats.order_date.min || oDate < dateFieldStats.order_date.min) dateFieldStats.order_date.min = oDate;
      if (!dateFieldStats.order_date.max || oDate > dateFieldStats.order_date.max) dateFieldStats.order_date.max = oDate;
      if (oDate < startDate30) dateFieldStats.order_date.beforeLast30++;
      else if (oDate > endDate30) dateFieldStats.order_date.afterLast30++;
      else dateFieldStats.order_date.insideLast30++;

      const month = oDate.substring(0, 7); // YYYY-MM
      monthDistribution[month] = (monthDistribution[month] || 0) + 1;
    }

    // Check created_at
    const cDate = o.created_at ? o.created_at.substring(0, 10) : null;
    if (!cDate) {
      dateFieldStats.created_at.nulls++;
    } else {
      if (!dateFieldStats.created_at.min || cDate < dateFieldStats.created_at.min) dateFieldStats.created_at.min = cDate;
      if (!dateFieldStats.created_at.max || cDate > dateFieldStats.created_at.max) dateFieldStats.created_at.max = cDate;
      if (cDate < startDate30) dateFieldStats.created_at.beforeLast30++;
      else if (cDate > endDate30) dateFieldStats.created_at.afterLast30++;
      else dateFieldStats.created_at.insideLast30++;
    }

    // Check updated_at
    const uDate = o.updated_at ? o.updated_at.substring(0, 10) : null;
    if (!uDate) {
      dateFieldStats.updated_at.nulls++;
    } else {
      if (!dateFieldStats.updated_at.min || uDate < dateFieldStats.updated_at.min) dateFieldStats.updated_at.min = uDate;
      if (!dateFieldStats.updated_at.max || uDate > dateFieldStats.updated_at.max) dateFieldStats.updated_at.max = uDate;
      if (uDate < startDate30) dateFieldStats.updated_at.beforeLast30++;
      else if (uDate > endDate30) dateFieldStats.updated_at.afterLast30++;
      else dateFieldStats.updated_at.insideLast30++;
    }

    // Check channel_created_at
    const ccDate = o.channel_created_at ? o.channel_created_at.substring(0, 10) : null;
    if (!ccDate) {
      dateFieldStats.channel_created_at.nulls++;
    } else {
      if (!dateFieldStats.channel_created_at.min || ccDate < dateFieldStats.channel_created_at.min) dateFieldStats.channel_created_at.min = ccDate;
      if (!dateFieldStats.channel_created_at.max || ccDate > dateFieldStats.channel_created_at.max) dateFieldStats.channel_created_at.max = ccDate;
      if (ccDate < startDate30) dateFieldStats.channel_created_at.beforeLast30++;
      else if (ccDate > endDate30) dateFieldStats.channel_created_at.afterLast30++;
      else dateFieldStats.channel_created_at.insideLast30++;
    }
  }

  console.log('Date Field Statistics:', JSON.stringify(dateFieldStats, null, 2));
  console.log('Month-by-Month Distribution (based on order_date):', JSON.stringify(monthDistribution, null, 2));

  // ============================================================================
  // PHASE 3: 20 Sanitized Samples
  // ============================================================================
  console.log('\n--------------------------------------------------------------------------------');
  console.log('PHASE 3: 20 SANITIZED SAMPLES');
  console.log('--------------------------------------------------------------------------------');

  const sortedByDate = [...inScopeAllRaw].sort((a, b) => String(a.order_date || '').localeCompare(String(b.order_date || '')));
  const sanitize = (o) => ({
    maskedOrderId: String(o.id || o.order_id).substring(0, 4) + '***',
    channelOrderId: o.channel_order_id,
    order_date: o.order_date,
    created_at: o.created_at,
    raw_status: o.status_code || o.status,
    status_label: o.status,
    channel_id: o.channel_id,
    channel_name: o.channel_name,
    pickup_location: o.pickup_location,
    shipment_id: o.shipment_id || (o.shipments && o.shipments[0]?.id) || 'NONE',
    awb: (o.shipments && o.shipments[0]?.awb) || o.awb_code || 'NONE'
  });

  const oldest5 = sortedByDate.slice(0, 5).map(sanitize);
  const newest5 = sortedByDate.slice(-5).map(sanitize);
  
  // Boundary samples around startDate30
  const boundarySamples = sortedByDate.filter(o => {
    const d = String(o.order_date || '').substring(0, 10);
    return d >= '2026-07-25' && d <= '2026-08-02';
  }).slice(0, 5).map(sanitize);

  // 5 random
  const random5 = [
    sortedByDate[Math.floor(sortedByDate.length * 0.2)],
    sortedByDate[Math.floor(sortedByDate.length * 0.4)],
    sortedByDate[Math.floor(sortedByDate.length * 0.6)],
    sortedByDate[Math.floor(sortedByDate.length * 0.8)],
    sortedByDate[Math.floor(sortedByDate.length * 0.9)]
  ].filter(Boolean).map(sanitize);

  console.log('5 Oldest Records:\n', JSON.stringify(oldest5, null, 2));
  console.log('\n5 Newest Records:\n', JSON.stringify(newest5, null, 2));
  console.log('\n5 Boundary Records around Last30 start:\n', JSON.stringify(boundarySamples, null, 2));
  console.log('\n5 Sample Records:\n', JSON.stringify(random5, null, 2));

  // ============================================================================
  // PHASE 6: Testing Provider-Supported Date Parameter Variants
  // ============================================================================
  console.log('\n--------------------------------------------------------------------------------');
  console.log('PHASE 6: TESTING PROVIDER DATE PARAMETER VARIANTS');
  console.log('--------------------------------------------------------------------------------');

  const dateVariantsToTest = [
    { name: 'from / to', params: { from: startDate30, to: endDate30 } },
    { name: 'from_date / to_date', params: { from_date: startDate30, to_date: endDate30 } },
    { name: 'start_date / end_date', params: { start_date: startDate30, end_date: endDate30 } },
    { name: 'date_from / date_to', params: { date_from: startDate30, date_to: endDate30 } },
    { name: 'from_date / to_date with datetime', params: { from_date: `${startDate30} 00:00:00`, to_date: `${endDate30} 23:59:59` } },
    { name: 'filter_by=NEW + from_date/to_date', params: { filter_by: 'NEW', from_date: startDate30, to_date: endDate30 } }
  ];

  for (const v of dateVariantsToTest) {
    const searchParams = new URLSearchParams({ filter_by: 'NEW', per_page: '50', ...v.params });
    const url = `${baseEndpoint}?${searchParams.toString()}`;
    const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) {
      console.log(`Variant "${v.name}" Failed: HTTP ${res.status}`);
      continue;
    }
    const json = await res.json();
    const data = json.data || [];
    const dates = data.map(o => String(o.order_date || '').substring(0, 10)).filter(Boolean);
    const minD = dates.length > 0 ? dates.reduce((a, b) => a < b ? a : b) : 'N/A';
    const maxD = dates.length > 0 ? dates.reduce((a, b) => a > b ? a : b) : 'N/A';
    const insideCount = dates.filter(d => d >= startDate30 && d <= endDate30).length;

    console.log(`Variant "${v.name}":`);
    console.log(`  URL Query: ${searchParams.toString()}`);
    console.log(`  Total Returned (Page 1): ${data.length}`);
    console.log(`  Provider Total in Meta: ${json.meta?.pagination?.total || 'N/A'}`);
    console.log(`  Min Date: ${minD} | Max Date: ${maxD}`);
    console.log(`  Count Inside Last30: ${insideCount} / ${data.length}\n`);
  }

  // ============================================================================
  // PHASE 7: Audit the 293 Shopify Matches
  // ============================================================================
  console.log('--------------------------------------------------------------------------------');
  console.log('PHASE 7: AUDITING THE 293 SHOPIFY MATCHES');
  console.log('--------------------------------------------------------------------------------');

  const allShopifyRows = await queryAllAsync(`
    SELECT shopify_order_id, date, sku, product_name, total_gmv, financial_status, fulfillment_status
    FROM shopify_orders
    WHERE tenant_id = $1
  `, [tenantId]);

  const shopifyByOrderKey = new Map();
  for (const r of allShopifyRows) {
    const k = normalizeOrderKey(r.shopify_order_id);
    if (!shopifyByOrderKey.has(k)) shopifyByOrderKey.set(k, []);
    shopifyByOrderKey.get(k).push(r);
  }

  let matchedShopifyTotal = 0;
  let shopifyMatchInsideLast30 = 0;
  let shopifyMatchBeforeLast30 = 0;
  let shopifyMatchAfterLast30 = 0;
  let providerWithoutShopifyMatch = 0;

  for (const o of inScopeAllRaw) {
    const k = normalizeOrderKey(o.channel_order_id);
    const sRows = shopifyByOrderKey.get(k);
    if (sRows && sRows.length > 0) {
      matchedShopifyTotal++;
      const sDate = sRows[0].date;
      if (sDate < startDate30) shopifyMatchBeforeLast30++;
      else if (sDate > endDate30) shopifyMatchAfterLast30++;
      else shopifyMatchInsideLast30++;
    } else {
      providerWithoutShopifyMatch++;
    }
  }

  console.log(`Total In-Scope Shiprocket NEW Records: ${inScopeAllRaw.length}`);
  console.log(`Total Matched against Shopify (All-Time): ${matchedShopifyTotal}`);
  console.log(`  - Matching Shopify orders created INSIDE Last 30 Days (${startDate30} to ${endDate30}): ${shopifyMatchInsideLast30}`);
  console.log(`  - Matching Shopify orders created BEFORE Last 30 Days (< ${startDate30}): ${shopifyMatchBeforeLast30}`);
  console.log(`  - Matching Shopify orders created AFTER Last 30 Days (> ${endDate30}): ${shopifyMatchAfterLast30}`);
  console.log(`Provider NEW with NO Shopify match: ${providerWithoutShopifyMatch}`);

  // ============================================================================
  // PHASE 8: Exact Intersection Calculation
  // ============================================================================
  console.log('\n--------------------------------------------------------------------------------');
  console.log('PHASE 8: EXACT INTERSECTION CALCULATION FOR LAST 30 DAYS');
  console.log('--------------------------------------------------------------------------------');

  // Set A: Shiprocket current NEW AND created within Last 30 Days AND in-scope
  const setA = inScopeAllRaw.filter(o => {
    const d = String(o.order_date || '').substring(0, 10);
    return d >= startDate30 && d <= endDate30;
  });

  // Set B: Shopify commercial orders created inside Last 30 Days
  const setBRows = await queryAllAsync(`
    SELECT DISTINCT shopify_order_id
    FROM shopify_orders
    WHERE tenant_id = $1
      AND date >= $2 AND date <= $3
  `, [tenantId, startDate30, endDate30]);
  const setBKeys = new Set(setBRows.map(r => normalizeOrderKey(r.shopify_order_id)));

  // Intersection A ∩ B
  const intersectionAB = setA.filter(o => setBKeys.has(normalizeOrderKey(o.channel_order_id)));

  console.log(`|A| (Shiprocket NEW + Last 30 Days + In-Scope): ${setA.length}`);
  console.log(`|B| (Shopify Commercial Orders in Last 30 Days): ${setBKeys.size}`);
  console.log(`|A ∩ B| (Live Provider NEW matching Shopify in Last 30 Days): ${intersectionAB.length}`);

  if (intersectionAB.length > 0) {
    console.log('Intersection A ∩ B Order IDs:', intersectionAB.map(o => ({
      channelOrderId: o.channel_order_id,
      orderDate: o.order_date,
      status: o.status
    })));
  }

  // ============================================================================
  // PHASE 9: Pickup Filter Semantics for NEW Orders
  // ============================================================================
  console.log('\n--------------------------------------------------------------------------------');
  console.log('PHASE 9: PICKUP FILTER SEMANTICS FOR NEW ORDERS');
  console.log('--------------------------------------------------------------------------------');

  const pickupValues = {};
  for (const o of rawOrdersAllPages) {
    const pl = String(o.pickup_location || 'EMPTY/NULL');
    pickupValues[pl] = (pickupValues[pl] || 0) + 1;
  }
  console.log('Pickup Location values in Raw NEW Orders (All Channels):', JSON.stringify(pickupValues, null, 2));

  process.exit(0);
}

runDiagnosis().catch(console.error);

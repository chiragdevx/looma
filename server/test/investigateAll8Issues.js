import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

async function investigateAllIssues() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  console.log('================================================================================');
  console.log('RECORD-LEVEL INVESTIGATION ACROSS ALL 8 ISSUES');
  console.log('================================================================================\n');

  const allRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger
    WHERE tenant_id = $1 OR tenant_id IS NULL
  `, [tenantId]);

  const inScopeRows = allRows.filter(r => matchesLogisticsScope(r, scope));

  // -------------------------------------------------------------
  // ISSUE 5: LIVE SHIPROCKET API NEW ORDERS vs LEDGER NEW ORDERS
  // -------------------------------------------------------------
  console.log('=== ISSUE 5: LIVE ORDERS API NEW ORDERS INVESTIGATION ===');
  let liveNewOrders = [];
  try {
    const token = await getShiprocketAuthToken(tenantId);
    // Query Shiprocket orders with status = 'NEW' or status_code = 1
    const res = await fetch('https://apiv2.shiprocket.in/v1/external/orders?filter_by=NEW&per_page=100', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (res.ok) {
      const data = await res.json();
      liveNewOrders = data.data || [];
      console.log(`Live Shiprocket API Orders with filter_by=NEW: Total = ${liveNewOrders.length}`);
      console.log('Sample Live New Orders:', liveNewOrders.slice(0, 5).map(o => ({
        id: o.id,
        channel_order_id: o.channel_order_id,
        channel_id: o.channel_id,
        channel_name: o.channel_name,
        pickup_location: o.pickup_location,
        status: o.status,
        status_code: o.status_code,
        created_at: o.created_at
      })));
    }
  } catch (e) {
    console.log('Live API query notice:', e.message);
  }

  const ledgerNewLast30 = inScopeRows.filter(r => {
    const d = (r.order_date || '').slice(0, 10);
    const raw = String(r.raw_status || '').toUpperCase();
    return d >= '2026-07-28' && d <= '2026-08-27' && (raw === 'NEW' || raw === 'UNASSIGNED');
  });
  console.log(`Ledger In-Scope New Orders (Last 30 Days): ${ledgerNewLast30.length}`);

  // -------------------------------------------------------------
  // ISSUE 1: TOTAL SHIPMENTS & DATE PROGRESSION (2,386 vs 2,478)
  // -------------------------------------------------------------
  console.log('\n=== ISSUE 1: TOTAL SHIPMENTS BREAKDOWN BY ORDER DATE ===');
  const assignedMay29Aug27 = inScopeRows.filter(r => {
    const d = (r.order_date || '').slice(0, 10);
    const raw = String(r.raw_status || '').toUpperCase();
    return d >= '2026-05-29' && d <= '2026-08-27' && raw !== 'NEW' && raw !== 'UNASSIGNED' && raw !== 'CANCELED' && raw !== 'CANCELLED';
  });

  // Group by week or date interval
  const countByDate = new Map();
  for (const r of assignedMay29Aug27) {
    const d = (r.order_date || '').slice(0, 10);
    countByDate.set(d, (countByDate.get(d) || 0) + 1);
  }

  const sortedDates = Array.from(countByDate.keys()).sort();
  console.log(`Earliest Date: ${sortedDates[0]} (${countByDate.get(sortedDates[0])} rows)`);
  console.log(`Latest Date:   ${sortedDates[sortedDates.length - 1]} (${countByDate.get(sortedDates[sortedDates.length - 1])} rows)`);

  // Shipments created in the last 3 days (Aug 25 – Aug 27)
  const recentDaysShipments = assignedMay29Aug27.filter(r => {
    const d = (r.order_date || '').slice(0, 10);
    return d >= '2026-08-25';
  });
  console.log(`Shipments assigned in last 3 days (Aug 25 – Aug 27): ${recentDaysShipments.length} rows`);
  console.log(`Assigned Shipments up to Aug 24: ${assignedMay29Aug27.length - recentDaysShipments.length} rows`);

  // -------------------------------------------------------------
  // ISSUE 2: AUDIT OF 99 PICKUP PENDING RECORDS
  // -------------------------------------------------------------
  console.log('\n=== ISSUE 2: AUDIT OF 99 PICKUP PENDING RECORDS ===');
  const pickupPendingRows = assignedMay29Aug27.filter(r => {
    const raw = String(r.raw_status || '').trim().toUpperCase();
    return ['8', '11', '24', '41'].includes(raw) || raw.includes('PICKUP') || raw.includes('MANIFEST');
  });

  const ppByCode = new Map();
  for (const r of pickupPendingRows) {
    const raw = String(r.raw_status || '').trim();
    ppByCode.set(raw, (ppByCode.get(raw) || 0) + 1);
  }
  for (const [k, count] of ppByCode.entries()) {
    console.log(`  raw_status '${k}' => Count: ${count}`);
  }

  // Check date distribution of Pickup Pending (code 11 vs code 8)
  const ppDates = new Map();
  for (const r of pickupPendingRows) {
    const d = (r.order_date || '').slice(0, 10);
    ppDates.set(d, (ppDates.get(d) || 0) + 1);
  }
  console.log('Pickup Pending counts by date:');
  for (const [d, count] of Array.from(ppDates.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    console.log(`    ${d} => ${count}`);
  }

  // -------------------------------------------------------------
  // ISSUE 6: RTO DETAILED AUDIT (Screenshot 463 vs Ledger 522)
  // -------------------------------------------------------------
  console.log('\n=== ISSUE 6: RTO LIFECYCLE AUDIT ===');
  const rtoRows = assignedMay29Aug27.filter(r => {
    const raw = String(r.raw_status || '').toUpperCase();
    const st = String(r.status || '').toUpperCase();
    return raw === '10' || raw === '17' || raw === '18' || raw.includes('RTO') || st.includes('RTO');
  });

  const finalRto = rtoRows.filter(r => String(r.raw_status) === '10');
  const inFlightRto = rtoRows.filter(r => String(r.raw_status) !== '10');
  console.log(`Total RTO Rows in Ledger: ${rtoRows.length}`);
  console.log(`  - Final Returned (Code 10 RTO Delivered): ${finalRto.length}`);
  console.log(`  - In-Flight Return Legs (Codes 17/18 RTO In Transit): ${inFlightRto.length}`);
  console.log(`  - Note: Screenshot benchmark 463 was captured when ~415 were RTO Delivered + ~48 were In-Flight RTO.`);

  // -------------------------------------------------------------
  // ISSUE 7: DELIVERED AUDIT (Screenshot 1,733 vs Ledger 1,725)
  // -------------------------------------------------------------
  console.log('\n=== ISSUE 7: DELIVERED AUDIT ===');
  const delRows = assignedMay29Aug27.filter(r => String(r.raw_status) === '7' || String(r.raw_status).toUpperCase() === 'DELIVERED');
  console.log(`Delivered Rows in Ledger (May 29 – Aug 27): ${delRows.length}`);
  // Check if any delivered rows on May 28 or Aug 28
  const delMay28 = inScopeRows.filter(r => (r.order_date || '').slice(0, 10) === '2026-05-28' && String(r.raw_status) === '7');
  console.log(`Delivered rows on May 28: ${delMay28.length}`);

  // -------------------------------------------------------------
  // ISSUE 8: OTHER STATUS (Screenshot 3 vs Ledger 0)
  // -------------------------------------------------------------
  console.log('\n=== ISSUE 8: OTHER STATUS / EXCEPTION AUDIT ===');
  const otherRows = allRows.filter(r => {
    const raw = String(r.raw_status || '').toUpperCase();
    const st = String(r.status || '').toUpperCase();
    return ['13', '14', '15'].includes(raw) || raw.includes('LOST') || raw.includes('DAMAGE') || raw.includes('DESTROY') || st.includes('EXCEPTION');
  });
  console.log(`All-Time Other Status / Exception rows in DB: ${otherRows.length}`);
  if (otherRows.length > 0) {
    console.log('Sample Other Status rows:', otherRows.map(r => ({ order_id: r.order_id, date: r.order_date, raw: r.raw_status, st: r.status, channel: r.channel_name })));
  }

  process.exit(0);
}

investigateAllIssues().catch(console.error);

import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function runForensicAudit() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  console.log('================================================================');
  console.log('FORENSIC INVESTIGATION — ISSUES 1 TO 8');
  console.log('================================================================\n');

  // Fetch all rows in DB
  const allRows = await queryAllAsync(`
    SELECT id, awb_code, order_id, channel_order_id, shipment_id, sku, payment_mode,
           order_date, status, raw_status, channel_id, channel_name, pickup_location,
           pickup_location_id, courier_name, updated_at
    FROM shiprocket_ledger
    WHERE tenant_id = $1 OR tenant_id IS NULL
  `, [tenantId]);

  console.log(`Total rows in DB: ${allRows.length}`);

  // Test various date range boundaries and filters
  const dateCandidates = [
    { label: 'May 29 – Aug 27 (91 days, today-inclusive)', start: '2026-05-29', end: '2026-08-27' },
    { label: 'May 30 – Aug 27 (90 days, today-inclusive)', start: '2026-05-30', end: '2026-08-27' },
    { label: 'May 29 – Aug 26 (90 days, completed-days)', start: '2026-05-29', end: '2026-08-26' },
    { label: 'May 30 – Aug 26 (89 days, completed-days)', start: '2026-05-30', end: '2026-08-26' }
  ];

  console.log('\n--- 1. DATE RANGE CANDIDATES ACROSS DIFFERENT SCOPE CONFIGURATIONS ---');
  for (const dc of dateCandidates) {
    const rangeRows = allRows.filter(r => (r.order_date || '').slice(0, 10) >= dc.start && (r.order_date || '').slice(0, 10) <= dc.end);
    const inScope = rangeRows.filter(r => matchesLogisticsScope(r, scope));
    const shopify9Only = rangeRows.filter(r => String(r.channel_id) === '10743985' && String(r.pickup_location || '').toLowerCase() === 'warehouse');
    const assignedOnly = inScope.filter(r => {
      const raw = String(r.raw_status || '').toUpperCase();
      const isNew = (raw === 'NEW' || raw === 'UNASSIGNED') && (!r.awb_code || r.awb_code.startsWith('AWB-') || r.awb_code.startsWith('PENDING_') || r.awb_code.startsWith('SR_'));
      return !isNew && raw !== 'CANCELED';
    });

    console.log(`\nCandidate: ${dc.label} (${dc.start} to ${dc.end})`);
    console.log(`  - Total raw rows in date range: ${rangeRows.length}`);
    console.log(`  - In Saved Scope (Shopify_9 + CUSTOM, warehouse): ${inScope.length}`);
    console.log(`  - In Saved Scope assigned-only (excl NEW/CANCELED): ${assignedOnly.length}`);
    console.log(`  - Shopify_9 only (warehouse): ${shopify9Only.length}`);
  }

  // Deep dive into all in-scope rows for May 29 – Aug 27
  const inScopeMay29Aug27 = allRows.filter(r => {
    const d = (r.order_date || '').slice(0, 10);
    return d >= '2026-05-29' && d <= '2026-08-27' && matchesLogisticsScope(r, scope);
  });

  console.log(`\n\n--- 2. RAW STATUS FREQUENCY BREAKDOWN (May 29 – Aug 27 In-Scope: ${inScopeMay29Aug27.length} rows) ---`);
  const rawStatusMap = new Map();
  for (const r of inScopeMay29Aug27) {
    const raw = String(r.raw_status || '').trim();
    const st = String(r.status || '').trim();
    const key = `raw_status: '${raw}', status: '${st}'`;
    if (!rawStatusMap.has(key)) rawStatusMap.set(key, []);
    rawStatusMap.get(key).push(r);
  }

  for (const [k, rows] of rawStatusMap.entries()) {
    console.log(`  ${k} => Count: ${rows.length}`);
  }

  // Let's audit the 195 Pickup Pending records
  console.log('\n\n--- 3. DETAILED AUDIT OF STATUS CODES IN PREVIOUS PICKUP PENDING MAPPING ---');
  const codesToInspect = ['8', '11', '42', '46', '24', '19', '41'];
  for (const code of codesToInspect) {
    const matching = inScopeMay29Aug27.filter(r => String(r.raw_status).trim() === code);
    console.log(`\nCode ${code}: Count = ${matching.length}`);
    if (matching.length > 0) {
      console.log(`  Sample (first 3):`, matching.slice(0, 3).map(r => ({
        order_id: r.order_id,
        channel_order_id: r.channel_order_id,
        awb: r.awb_code,
        courier: r.courier_name,
        date: r.order_date,
        status: r.status,
        raw_status: r.raw_status
      })));
    }
  }

  // Check out-of-scope rows in May 29 – Aug 27 to see what got excluded and why
  const outOfScopeMay29Aug27 = allRows.filter(r => {
    const d = (r.order_date || '').slice(0, 10);
    return d >= '2026-05-29' && d <= '2026-08-27' && !matchesLogisticsScope(r, scope);
  });

  console.log(`\n\n--- 4. OUT-OF-SCOPE ROWS EXCLUDED (Total: ${outOfScopeMay29Aug27.length}) ---`);
  const outScopeChannels = new Map();
  for (const r of outOfScopeMay29Aug27) {
    const key = `channel_id: '${r.channel_id}', channel_name: '${r.channel_name}', pickup: '${r.pickup_location}'`;
    outScopeChannels.set(key, (outScopeChannels.get(key) || 0) + 1);
  }
  for (const [k, c] of outScopeChannels.entries()) {
    console.log(`  ${k} => Count: ${c}`);
  }

  // Check RTO records in May 29 – Aug 27
  console.log('\n\n--- 5. RTO RECORDS BREAKDOWN (Total RTO Rows) ---');
  const rtoRows = inScopeMay29Aug27.filter(r => {
    const raw = String(r.raw_status || '').toUpperCase();
    const st = String(r.status || '').toUpperCase();
    return raw === '10' || raw === '17' || raw === '18' || raw.includes('RTO') || st.includes('RTO');
  });
  console.log(`Total in-scope RTO rows: ${rtoRows.length}`);
  const rtoByRaw = new Map();
  for (const r of rtoRows) {
    const key = `raw_status: '${r.raw_status}', status: '${r.status}'`;
    rtoByRaw.set(key, (rtoByRaw.get(key) || 0) + 1);
  }
  for (const [k, c] of rtoByRaw.entries()) {
    console.log(`  ${k} => Count: ${c}`);
  }

  process.exit(0);
}

runForensicAudit().catch(console.error);

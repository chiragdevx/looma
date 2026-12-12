import { queryAllAsync } from '../db/database.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';

async function investigateRto() {
  console.log('=== INVESTIGATING RTO DISCREPANCY ===\n');

  // 1. Check all distinct statuses in shiprocket_ledger for buddhaji
  const rows = await queryAllAsync(`
    SELECT status, raw_status, count(*) as cnt
    FROM shiprocket_ledger
    WHERE tenant_id = 'buddhaji'
    GROUP BY status, raw_status
    ORDER BY cnt DESC
  `);
  console.log('--- Distinct Statuses in shiprocket_ledger ---');
  console.table(rows);

  // 2. Classify all 2,808 rows in shiprocket_ledger
  const allLedgers = await queryAllAsync(`
    SELECT id, order_id, channel_order_id, sku, payment_mode, status, raw_status, awb_code, order_date
    FROM shiprocket_ledger
    WHERE tenant_id = 'buddhaji'
  `);

  const classificationCounts = {};
  const rtoRows = [];
  for (const l of allLedgers) {
    const bucket = classifyShiprocketShipmentStatus(l.status, l.raw_status, l.status_code, l.awb_code);
    classificationCounts[bucket] = (classificationCounts[bucket] || 0) + 1;
    if (bucket === 'FINAL_RTO' || bucket === 'ACTIVE_RTO') {
      rtoRows.push(l);
    }
  }

  console.log('\n--- Classification of all rows in shiprocket_ledger ---');
  console.log(classificationCounts);
  console.log(`Total RTO rows in shiprocket_ledger: ${rtoRows.length}`);

  // 3. Check date distribution of RTO rows
  const rtoByMonth = {};
  for (const r of rtoRows) {
    const m = String(r.order_date || '').slice(0, 7) || 'UNKNOWN';
    rtoByMonth[m] = (rtoByMonth[m] || 0) + 1;
  }
  console.log('\n--- RTO rows by Month in shiprocket_ledger ---');
  console.table(rtoByMonth);

  // 4. Check total shipments by month in shiprocket_ledger
  const totalByMonth = {};
  for (const l of allLedgers) {
    const m = String(l.order_date || '').slice(0, 7) || 'UNKNOWN';
    totalByMonth[m] = (totalByMonth[m] || 0) + 1;
  }
  console.log('\n--- Total shipments by Month in shiprocket_ledger ---');
  console.table(totalByMonth);
}

investigateRto().catch(console.error);

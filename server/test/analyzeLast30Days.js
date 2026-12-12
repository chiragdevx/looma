import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

async function analyzeLast30DaysStatusBreakdown() {
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });
  console.log(`Analyzing Last 30 Days Range: ${cleanStart} to ${cleanEnd}`);

  const scope = await getLogisticsScope('buddhaji', 'shiprocket');
  const rawRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE tenant_id = 'buddhaji' 
      AND order_date >= ? AND order_date <= ?
    ORDER BY order_date DESC
  `, [cleanStart, cleanEnd]);

  const scopedRows = rawRows.filter(r => matchesLogisticsScope(r, scope));
  console.log(`Total in-scope DB ledger rows in last 30d: ${scopedRows.length}`);

  // Count by raw_status & status
  const rawStatusCount = {};
  const classifiedCount = {};

  for (const r of scopedRows) {
    const rawKey = `raw: "${r.raw_status}" | status_col: "${r.status}"`;
    rawStatusCount[rawKey] = (rawStatusCount[rawKey] || 0) + 1;

    const classified = classifyShiprocketShipmentStatus(r);
    classifiedCount[classified.canonicalStatus] = (classifiedCount[classified.canonicalStatus] || 0) + 1;
  }

  console.log('\n=== Raw Status & Status Column in DB ===');
  console.table(rawStatusCount);

  console.log('\n=== Current Canonical Classification ===');
  console.table(classifiedCount);
}

analyzeLast30DaysStatusBreakdown().catch(console.error);

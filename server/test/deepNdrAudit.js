import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';

async function deepAudit() {
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  const allRows = await queryAllAsync(`SELECT * FROM shiprocket_ledger WHERE (tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')`, [tenantId]);
  const scoped = allRows.filter(r => matchesLogisticsScope(r, scope));

  console.log('Total scoped Shiprocket rows:', scoped.length);

  // Check had_ndr breakdown
  const hadNdrTrue = scoped.filter(r => r.had_ndr === true || r.had_ndr === 1 || r.had_ndr === 't' || r.had_ndr === 'true');
  console.log('had_ndr = true count:', hadNdrTrue.length);

  // Group by eventual_outcome
  const outcomes = {};
  for (const r of hadNdrTrue) {
    const k = `${r.eventual_outcome} | status:${r.status} | raw:${r.raw_status}`;
    outcomes[k] = (outcomes[k] || 0) + 1;
  }
  console.log('Outcomes for had_ndr=true:');
  console.table(outcomes);

  // Check had_ndr = false rows that might currently be in NDR
  const hadNdrFalse = scoped.filter(r => !(r.had_ndr === true || r.had_ndr === 1 || r.had_ndr === 't' || r.had_ndr === 'true'));
  const hadNdrFalseInNdr = hadNdrFalse.filter(r => {
    const bucket = classifyShiprocketShipmentStatus(r.status, r.raw_status);
    return bucket === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR || String(r.status || '').toUpperCase().includes('NDR');
  });
  console.log('had_ndr = false but currently in NDR count:', hadNdrFalseInNdr.length);

  // Group had_ndr = true by month/date
  const byMonth = {};
  for (const r of hadNdrTrue) {
    const m = String(r.order_date || '').substring(0, 7);
    if (!byMonth[m]) byMonth[m] = { total: 0, delivered: 0, rto: 0, unresolved: 0 };
    byMonth[m].total++;
    const out = String(r.eventual_outcome || '').trim().toUpperCase();
    if (out === 'DELIVERED') byMonth[m].delivered++;
    else if (out === 'FINAL_RTO' || out === 'FAILED_RTO') byMonth[m].rto++;
    else byMonth[m].unresolved++;
  }
  console.log('had_ndr by assigned month:');
  console.table(byMonth);

  process.exit(0);
}

deepAudit().catch(console.error);

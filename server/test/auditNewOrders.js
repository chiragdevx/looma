import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function auditNewOrders() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  const rows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
  `, [tenantId]);

  const inScopeRows = rows.filter(r => matchesLogisticsScope(r, scope));

  // Check Last 30 Days (2026-07-28 to 2026-08-27)
  const last30Start = '2026-07-28';
  const last30End = '2026-08-27';

  const last30Rows = inScopeRows.filter(r => {
    const d = (r.order_date || '').slice(0, 10);
    return d >= last30Start && d <= last30End;
  });

  const last30New = last30Rows.filter(r => {
    const raw = String(r.raw_status || '').trim().toUpperCase();
    const st = String(r.status || '').trim().toUpperCase();
    return raw === 'NEW' || st === 'NEW' || raw === 'UNASSIGNED';
  });

  console.log('=== LAST 30 DAYS NEW ORDERS AUDIT ===');
  console.log('Total in-scope rows in Last 30 Days:', last30Rows.length);
  console.log('Shiprocket New/Unassigned orders count:', last30New.length);
  console.log('New order IDs sample:', last30New.slice(0, 10).map(r => ({ order_id: r.order_id, channel_order_id: r.channel_order_id, date: r.order_date, awb: r.awb_code })));

  // Check Last 90 Days (2026-05-29 to 2026-08-27)
  const last90Start = '2026-05-29';
  const last90End = '2026-08-27';

  const last90Rows = inScopeRows.filter(r => {
    const d = (r.order_date || '').slice(0, 10);
    return d >= last90Start && d <= last90End;
  });

  const last90New = last90Rows.filter(r => {
    const raw = String(r.raw_status || '').trim().toUpperCase();
    const st = String(r.status || '').trim().toUpperCase();
    return raw === 'NEW' || st === 'NEW' || raw === 'UNASSIGNED';
  });

  console.log('\n=== LAST 90 DAYS NEW ORDERS AUDIT ===');
  console.log('Total in-scope rows in Last 90 Days:', last90Rows.length);
  console.log('Shiprocket New/Unassigned orders count:', last90New.length);

  process.exit(0);
}

auditNewOrders().catch(console.error);

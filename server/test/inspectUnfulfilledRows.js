import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

async function inspectUnfulfilledRows() {
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });
  const rows = await queryAllAsync(`
    SELECT awb_code, order_id, channel_order_id, raw_status, status, courier_name, order_date
    FROM shiprocket_ledger
    WHERE tenant_id = 'buddhaji' 
      AND order_date >= ? AND order_date <= ?
      AND (raw_status = '11' OR raw_status = '3' OR raw_status = 'NEW' OR status = 'AWAITING_DISPATCH')
    LIMIT 30
  `, [cleanStart, cleanEnd]);

  console.table(rows);
}

inspectUnfulfilledRows().catch(console.error);

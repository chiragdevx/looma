import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';

async function auditDiscrepancies() {
  console.log('=== AUDITING DISCREPANCIES BETWEEN LAST 30 DAYS AND MAXIMUM ===\n');

  const res30d = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'last30d' });
  const resMax = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'maximum' });

  console.log('--- Last 30 Days Pipeline ---');
  console.log(res30d.portfolioStats);

  console.log('\n--- Maximum Pipeline ---');
  console.log(resMax.portfolioStats);

  const ledgers = await queryAllAsync(`
    SELECT order_id, channel_order_id, sku, payment_mode, status, raw_status, awb_code, order_date, courier_name, updated_at
    FROM shiprocket_ledger
    WHERE tenant_id = 'buddhaji'
  `);

  // Let's inspect shipments from BEFORE Aug 2, 2026 that are in non-terminal states
  const olderNonTerminal = {
    pickupPending: [],
    inTransit: [],
    ndr: []
  };

  for (const l of ledgers) {
    const rawDate = String(l.order_date || '').split('T')[0].split(' ')[0];
    if (rawDate < '2026-08-02') {
      const bucket = classifyShiprocketShipmentStatus(l.status, l.raw_status, null, l.awb_code);
      if (bucket === 'PICKUP_PENDING') olderNonTerminal.pickupPending.push({ ...l, rawDate });
      else if (bucket === 'IN_TRANSIT') olderNonTerminal.inTransit.push({ ...l, rawDate });
      else if (bucket === 'ACTIVE_NDR') olderNonTerminal.ndr.push({ ...l, rawDate });
    }
  }

  console.log(`\nOlder Non-Terminal Records from before Aug 2:`);
  console.log(`- Older Pickup Pending (${olderNonTerminal.pickupPending.length}):`);
  console.table(olderNonTerminal.pickupPending.slice(0, 10).map(r => ({ order: r.channel_order_id, date: r.rawDate, awb: r.awb_code, status: r.status, raw: r.raw_status, courier: r.courier_name })));

  console.log(`\n- Older In Transit (${olderNonTerminal.inTransit.length}):`);
  console.table(olderNonTerminal.inTransit.slice(0, 10).map(r => ({ order: r.channel_order_id, date: r.rawDate, awb: r.awb_code, status: r.status, raw: r.raw_status, courier: r.courier_name })));

  console.log(`\n- Older Active NDR (${olderNonTerminal.ndr.length}):`);
  console.table(olderNonTerminal.ndr.map(r => ({ order: r.channel_order_id, date: r.rawDate, awb: r.awb_code, status: r.status, raw: r.raw_status, courier: r.courier_name })));
}

auditDiscrepancies().catch(console.error);

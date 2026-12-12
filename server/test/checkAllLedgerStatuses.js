import { queryAllAsync } from '../db/database.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';

async function checkAllLedgerStatuses() {
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });
  const ledgers = await queryAllAsync(`
    SELECT order_id, channel_order_id, sku, payment_mode, status, raw_status, awb_code, order_date, channel_id, channel_name, pickup_location
    FROM shiprocket_ledger
    WHERE tenant_id = 'buddhaji' AND order_date >= ? AND order_date <= ?
  `, [cleanStart, cleanEnd]);

  console.log(`Total Shiprocket ledger rows in Last 30 Days: ${ledgers.length}`);

  // Deduplicate by distinct order key
  const orderMap = new Map();
  for (const l of ledgers) {
    const rawKey = String(l.channel_order_id || l.order_id || '').trim().replace(/^#/, '');
    if (!rawKey) continue;
    if (!orderMap.has(rawKey)) orderMap.set(rawKey, []);
    orderMap.get(rawKey).push(l);
  }

  console.log(`Distinct order keys in Shiprocket ledger: ${orderMap.size}`);

  const counts = {};
  for (const [key, rows] of orderMap.entries()) {
    const realRows = rows.filter(r => {
      const awb = String(r.awb_code || '');
      return !awb.startsWith('AWB-') && !awb.startsWith('PENDING_') && !awb.startsWith('SR_');
    });
    const candidateRows = realRows.length > 0 ? realRows : rows;
    const bucket = classifyShiprocketShipmentStatus(candidateRows[0].status, candidateRows[0].raw_status, candidateRows[0].status_code, candidateRows[0].awb_code);
    counts[bucket] = (counts[bucket] || 0) + 1;
  }

  console.log('=== Distinct Orders Classification from Shiprocket Ledger ===');
  console.table(counts);
}

checkAllLedgerStatuses().catch(console.error);

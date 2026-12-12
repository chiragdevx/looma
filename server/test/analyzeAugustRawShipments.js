import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function analyzeAugustRawShipments() {
  const scope = await getLogisticsScope('buddhaji', 'shiprocket');
  
  const allRows = await queryAllAsync(`
    SELECT id, shipment_id, order_id, channel_order_id, sku, payment_mode, status, raw_status, awb_code, order_date, channel_id, channel_name, pickup_location
    FROM shiprocket_ledger 
    WHERE (tenant_id = 'buddhaji' OR tenant_id IS NULL)
      AND order_date >= '2026-08-01' AND order_date <= '2026-08-31'
    ORDER BY order_date DESC
  `);

  console.log(`Total DB rows in Aug 2026: ${allRows.length}`);
  const inScopeRows = allRows.filter(r => matchesLogisticsScope(r, scope));
  console.log(`In-Scope rows in Aug 2026: ${inScopeRows.length}`);

  // Deduplicate by shipment grain (shipment_id || awb_code || order_id)
  const uniqueShipments = new Map();
  for (const r of inScopeRows) {
    const k = r.shipment_id || r.awb_code || r.order_id;
    if (!uniqueShipments.has(k)) uniqueShipments.set(k, r);
  }
  const shipments = Array.from(uniqueShipments.values());
  console.log(`Distinct in-scope shipments in Aug 2026: ${shipments.length}`);

  // Group by (status, raw_status)
  const statusGroups = {};
  for (const s of shipments) {
    const key = `status: "${s.status}" | raw_status: "${s.raw_status}"`;
    statusGroups[key] = (statusGroups[key] || 0) + 1;
  }

  console.log('\n=== STATUS CODE DISTRIBUTION OF IN-SCOPE AUGUST SHIPMENTS ===');
  for (const [k, count] of Object.entries(statusGroups).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k} -> ${count} shipments`);
  }
}

analyzeAugustRawShipments().catch(console.error);

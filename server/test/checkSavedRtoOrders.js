import { shiprocketFetch } from '../services/shiprocketDirectService.js';
import { queryOneAsync, queryAllAsync } from '../db/database.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';

async function checkSavedRtoOrders() {
  const res = await shiprocketFetch('/orders', { filter_by: 'rto', page: 1, per_page: 10 });
  const orders = res.data?.data || [];

  console.log('=== Checking 10 RTO Orders in Database ===\n');
  for (const o of orders) {
    const rawId = String(o.channel_order_id || o.id || '').replace(/^#/, '');
    const dbRow = await queryOneAsync(`SELECT id, order_id, channel_order_id, status, raw_status, awb_code FROM shiprocket_ledger WHERE channel_order_id = ? OR order_id = ?`, [rawId, rawId]);
    console.log(`Order ${o.channel_order_id}:`, {
      apiStatus: o.status,
      apiStatusCode: o.status_code,
      apiShipments: o.shipments?.map(s => ({ awb: s.awb, status: s.status, statusCode: s.status_code })),
      dbRow: dbRow ? { id: dbRow.id, status: dbRow.status, raw_status: dbRow.raw_status, awb: dbRow.awb_code, classification: classifyShiprocketShipmentStatus(dbRow.status, dbRow.raw_status) } : 'NOT IN DB'
    });
  }
}

checkSavedRtoOrders().catch(console.error);

import { shiprocketFetch } from '../services/shiprocketDirectService.js';

async function analyzeRtoStatusCodes() {
  console.log('=== ANALYZING ALL STATUS CODES ON BUDDHAJI RTO ORDERS ===\n');

  let page = 1;
  const statusCounts = {};

  while (page <= 50) {
    const res = await shiprocketFetch('/orders', { page, per_page: 100, from: '2026-01-01', to: '2026-08-31' });
    const orders = res.data?.data || [];
    if (orders.length === 0) break;

    for (const o of orders) {
      if (String(o.channel_id) !== '10743985') continue;

      const rawStatus = String(o.status || '').trim();
      const code = String(o.status_code || '').trim();
      const shipments = o.shipments || [];
      const sStatus = shipments[0]?.status || '';
      const sCode = shipments[0]?.status_code || '';
      const sCur = shipments[0]?.current_status || '';

      const key = `order_status: "${rawStatus}" (code: ${code}) | shipment_status: "${sStatus}" / "${sCur}" (sCode: ${sCode})`;
      statusCounts[key] = (statusCounts[key] || 0) + 1;
    }

    if (orders.length < 100) break;
    page++;
  }

  console.table(statusCounts);
}

analyzeRtoStatusCodes().catch(console.error);

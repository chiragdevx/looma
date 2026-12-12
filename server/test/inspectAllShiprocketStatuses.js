import { shiprocketFetch } from '../services/shiprocketDirectService.js';

async function main() {
  let page = 1;
  const statusMap = {};
  let totalBuddhaji = 0;
  while (page <= 50) {
    const res = await shiprocketFetch('/orders', { page, per_page: 100, from: '2026-01-01', to: '2026-08-31' });
    const orders = res.data?.data || [];
    if (orders.length === 0) break;
    for (const o of orders) {
      if (String(o.channel_id) !== '10743985') continue;
      totalBuddhaji++;
      const s = o.shipments?.[0] || {};
      const key = `[order: status="${o.status}" code=${o.status_code}] [shipment: status="${s.status}" sCode=${s.status_code} cur="${s.current_status}"]`;
      statusMap[key] = (statusMap[key] || 0) + 1;
    }
    if (orders.length < 100) break;
    page++;
  }
  console.log(`Total Buddhaji orders in 2026: ${totalBuddhaji}`);
  console.table(statusMap);
}

main().catch(console.error);

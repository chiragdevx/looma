import { shiprocketFetch } from '../services/shiprocketDirectService.js';

async function scanAllChannels2026() {
  console.log('=== SCANNING ALL CHANNELS IN 2026 IN SHIPROCKET API ===\n');

  let page = 1;
  const channelStats = {};
  let totalAllOrders = 0;

  while (page <= 50) {
    const res = await shiprocketFetch('/orders', { page, per_page: 100, from: '2026-01-01', to: '2026-08-31' });
    const orders = res.data?.data || [];
    if (orders.length === 0) break;

    for (const o of orders) {
      totalAllOrders++;
      const chName = String(o.channel_name || o.channel || 'UNKNOWN');
      const chId = String(o.channel_id || 'UNKNOWN');
      const key = `${chName} (ID: ${chId})`;

      if (!channelStats[key]) {
        channelStats[key] = { totalOrders: 0, delivered: 0, rto: 0, inTransit: 0, cancelled: 0, other: 0 };
      }

      channelStats[key].totalOrders++;

      const rawStatus = String(o.status || '').toUpperCase();
      if (rawStatus.includes('DELIVERED') && !rawStatus.includes('RTO')) {
        channelStats[key].delivered++;
      } else if (rawStatus.includes('RTO') || rawStatus === '14' || rawStatus === '17' || rawStatus === '13' || rawStatus === '18' || rawStatus === '15') {
        channelStats[key].rto++;
      } else if (rawStatus.includes('CANCEL')) {
        channelStats[key].cancelled++;
      } else if (rawStatus.includes('TRANSIT') || rawStatus.includes('PICKUP')) {
        channelStats[key].inTransit++;
      } else {
        channelStats[key].other++;
      }
    }

    if (orders.length < 100) break;
    page++;
  }

  console.log(`Total Orders in Shiprocket Account for 2026: ${totalAllOrders}`);
  console.table(channelStats);
}

scanAllChannels2026().catch(console.error);

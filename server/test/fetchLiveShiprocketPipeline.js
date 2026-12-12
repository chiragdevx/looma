import { shiprocketFetch } from '../services/shiprocketDirectService.js';

async function main() {
  console.log('=== FETCHING LIVE SHIPROCKET ORDERS FOR LAST 30 DAYS (2026-08-03 to 2026-09-01) ===\n');

  let page = 1;
  let allOrders = [];
  const statusCounts = {};
  const statusCodeCounts = {};
  const channelCounts = {};

  while (page <= 20) {
    const res = await shiprocketFetch('/orders', {
      page,
      per_page: 100,
      from: '2026-08-03',
      to: '2026-09-01'
    });

    const orders = res.data?.data || [];
    if (orders.length === 0) break;

    for (const o of orders) {
      allOrders.push(o);
      const ch = String(o.channel_id || 'other');
      channelCounts[ch] = (channelCounts[ch] || 0) + 1;

      const st = String(o.status || 'UNKNOWN');
      statusCounts[st] = (statusCounts[st] || 0) + 1;

      const sc = String(o.status_code || 'UNKNOWN');
      statusCodeCounts[sc] = (statusCodeCounts[sc] || 0) + 1;
    }

    if (orders.length < 100) break;
    page++;
  }

  console.log(`Total Live Shiprocket Orders returned: ${allOrders.length}`);
  console.log('Channel Distribution:', channelCounts);
  console.log('\nStatus String Distribution:', statusCounts);
  console.log('\nStatus Code Distribution:', statusCodeCounts);

  // Let's filter for Buddhaji Channel (10743985)
  const buddhajiOrders = allOrders.filter(o => String(o.channel_id) === '10743985');
  console.log(`\nBuddhaji Orders (10743985): ${buddhajiOrders.length}`);
  const bStatusCounts = {};
  const bStatusCodeCounts = {};
  for (const o of buddhajiOrders) {
    const st = String(o.status || 'UNKNOWN');
    bStatusCounts[st] = (bStatusCounts[st] || 0) + 1;
    const sc = String(o.status_code || 'UNKNOWN');
    bStatusCodeCounts[sc] = (bStatusCodeCounts[sc] || 0) + 1;
  }
  console.log('Buddhaji Status String Distribution:', bStatusCounts);
  console.log('Buddhaji Status Code Distribution:', bStatusCodeCounts);
}

main().catch(console.error);

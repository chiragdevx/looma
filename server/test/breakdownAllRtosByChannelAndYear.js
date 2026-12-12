import { shiprocketFetch } from '../services/shiprocketDirectService.js';
import { getLogisticsScope } from '../services/logisticsScopeService.js';

async function breakdownAllRtosByChannelAndYear() {
  console.log('=== BREAKDOWN OF ALL SHIPROCKET RTO SHIPMENTS BY CHANNEL & YEAR ===\n');

  let page = 1;
  const channelYearBreakdown = {};
  let totalCount = 0;

  while (page <= 20) {
    const res = await shiprocketFetch('/shipments', { status: 'RTO', page, per_page: 100 });
    const shipments = res.data?.data || [];
    if (shipments.length === 0) break;

    for (const s of shipments) {
      totalCount++;
      const ch = String(s.channel_name || s.channel_id || 'UNKNOWN');
      const yr = String(s.created_at || '').slice(-4) || 'UNKNOWN';
      const key = `${ch} (${yr})`;
      channelYearBreakdown[key] = (channelYearBreakdown[key] || 0) + 1;
    }

    const pagination = res.data?.meta?.pagination || {};
    const totalPages = pagination.total_pages || Math.ceil((pagination.total || 0) / 100) || 1;
    if (page >= totalPages) break;
    page++;
  }

  console.log(`Total RTO shipments in whole Shiprocket account: ${totalCount}`);
  console.table(channelYearBreakdown);
}

breakdownAllRtosByChannelAndYear().catch(console.error);

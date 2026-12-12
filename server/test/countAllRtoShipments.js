import { shiprocketFetch } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function countAllRtoShipments() {
  console.log('=== COUNTING ALL RTO SHIPMENTS ON /shipments?status=RTO ===\n');
  const logisticsScope = await getLogisticsScope('buddhaji', 'shiprocket');

  let page = 1;
  let totalRtoAll = 0;
  let totalRtoInScope = 0;
  let totalRtoOutOfScope = 0;

  while (true) {
    const res = await shiprocketFetch('/shipments', { status: 'RTO', page, per_page: 100 });
    const shipments = res.data?.data || [];
    if (shipments.length === 0) break;

    for (const s of shipments) {
      totalRtoAll++;
      const inScope = matchesLogisticsScope({
        channel_id: String(s.channel_id || ''),
        channel_name: String(s.channel_name || s.channel || ''),
        pickup_location: String(s.pickup_location || s.pickup_location_name || ''),
        pickup_location_id: String(s.pickup_location_id || '')
      }, logisticsScope);

      if (inScope) totalRtoInScope++;
      else totalRtoOutOfScope++;
    }

    const pagination = res.data?.meta?.pagination || {};
    const totalPages = pagination.total_pages || Math.ceil((pagination.total || 0) / 100) || 1;
    if (page >= totalPages) break;
    page++;
  }

  console.log(`Total RTO Shipments across all channels: ${totalRtoAll}`);
  console.log(`Total RTO Shipments in Buddhaji Scope: ${totalRtoInScope}`);
  console.log(`Total RTO Shipments out of scope: ${totalRtoOutOfScope}`);
}

countAllRtoShipments().catch(console.error);

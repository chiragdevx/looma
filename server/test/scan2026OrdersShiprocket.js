import { shiprocketFetch } from '../services/shiprocketDirectService.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';

async function scan2026OrdersShiprocket() {
  console.log('=== SCANNING 2026 ORDERS IN SHIPROCKET ===\n');
  const logisticsScope = await getLogisticsScope('buddhaji', 'shiprocket');

  let page = 1;
  const statusCounts = {};
  let totalInScopeOrders = 0;
  const monthlyRtos = {};
  const rtoOrdersList = [];

  while (page <= 50) {
    const res = await shiprocketFetch('/orders', { page, per_page: 100, from: '2026-01-01', to: '2026-08-31' });
    const orders = res.data?.data || [];
    if (orders.length === 0) break;

    for (const o of orders) {
      const channelId = String(o.channel_id || '').trim();
      const channelName = String(o.channel_name || o.channel || '').trim();
      const pickupLocation = String(o.pickup_location || o.pickup_location_name || '').trim();
      const pickupLocationId = String(o.pickup_location_id || '').trim();

      const inScope = matchesLogisticsScope({
        channel_id: channelId,
        channel_name: channelName,
        pickup_location: pickupLocation,
        pickup_location_id: pickupLocationId
      }, logisticsScope);

      if (!inScope) continue;

      totalInScopeOrders++;
      const shipments = Array.isArray(o.shipments) && o.shipments.length > 0 ? o.shipments : [null];
      
      for (const s of shipments) {
        const rawStatus = String((s && (s.current_status || s.status)) || o.status || '').trim();
        const statusCode = (s && s.status_code) || o.status_code;
        const bucket = classifyShiprocketShipmentStatus(rawStatus, rawStatus, statusCode, s?.awb);
        statusCounts[bucket] = (statusCounts[bucket] || 0) + 1;

        if (bucket === 'FINAL_RTO' || bucket === 'ACTIVE_RTO') {
          const dateStr = String(o.created_at || o.order_date || '').slice(0, 7);
          monthlyRtos[dateStr] = (monthlyRtos[dateStr] || 0) + 1;
          rtoOrdersList.push({
            orderId: o.channel_order_id || o.id,
            sku: o.products?.[0]?.sku || o.sku,
            date: o.created_at || o.order_date,
            status: rawStatus,
            awb: s?.awb
          });
        }
      }
    }

    const pagination = res.data?.meta?.pagination || {};
    const totalPages = pagination.total_pages || Math.ceil((pagination.total || 0) / 100) || 1;
    if (page >= totalPages) break;
    page++;
  }

  console.log(`Total In-Scope Buddhaji Orders in 2026: ${totalInScopeOrders}`);
  console.log('\n--- Shiprocket 2026 Lifecycle Status Breakdown ---');
  console.table(statusCounts);

  console.log('\n--- RTO Orders by Month in 2026 ---');
  console.table(monthlyRtos);

  console.log(`\nTotal 2026 RTO Orders in Shiprocket: ${rtoOrdersList.length}`);
  console.log('Sample 5 RTO Orders:', rtoOrdersList.slice(0, 5));
}

scan2026OrdersShiprocket().catch(console.error);

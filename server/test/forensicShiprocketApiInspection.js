import { shiprocketFetch } from '../services/shiprocketDirectService.js';

async function forensicShiprocketApiInspection() {
  console.log('=== FORENSIC SHIPROCKET API INSPECTION ===\n');

  // 1. Check account / channel details
  const chRes = await shiprocketFetch('/channels');
  console.log('Channels in account:', chRes.data?.data?.map(c => ({ id: c.id, name: c.name, type: c.type, status: c.status })));

  // 2. Query /shipments with no filter, inspect total in meta pagination
  const sRes = await shiprocketFetch('/shipments', { page: 1, per_page: 10 });
  console.log('\n/shipments Meta Pagination:', sRes.data?.meta?.pagination);

  // 3. Query /orders with no filter, inspect total in meta pagination
  const oRes = await shiprocketFetch('/orders', { page: 1, per_page: 10 });
  console.log('\n/orders Meta Pagination:', oRes.data?.meta?.pagination);

  // 4. Test various filter parameters on /orders
  const filterTests = [
    { name: 'orders with filter_status=RTO', params: { filter_status: 'RTO', page: 1, per_page: 10 } },
    { name: 'orders with status=RTO', params: { status: 'RTO', page: 1, per_page: 10 } },
    { name: 'orders with status=14', params: { status: '14', page: 1, per_page: 10 } },
    { name: 'orders with status=rto_delivered', params: { status: 'rto_delivered', page: 1, per_page: 10 } },
    { name: 'orders with filter_by=rto', params: { filter_by: 'rto', page: 1, per_page: 10 } },
    { name: 'shipments with filter_status=RTO', params: { filter_status: 'RTO', page: 1, per_page: 10 } },
    { name: 'shipments with status=RTO', params: { status: 'RTO', page: 1, per_page: 10 } },
    { name: 'shipments with status_code=14', params: { status_code: '14', page: 1, per_page: 10 } },
    { name: 'shipments with status=14', params: { status: '14', page: 1, per_page: 10 } }
  ];

  for (const t of filterTests) {
    const endpoint = t.name.startsWith('orders') ? '/orders' : '/shipments';
    const res = await shiprocketFetch(endpoint, t.params);
    const count = res.data?.data?.length || 0;
    const pagination = res.data?.meta?.pagination || {};
    const sample = res.data?.data?.[0];
    console.log(`\nTest: ${t.name}`);
    console.log(`  Records: ${count}, Total: ${pagination.total}, TotalPages: ${pagination.total_pages}`);
    if (sample) {
      console.log(`  Sample: ID=${sample.id || sample.channel_order_id}, Status=${sample.status || sample.current_status}, StatusCode=${sample.status_code}, Channel=${sample.channel_name || sample.channel_id}`);
    }
  }
}

forensicShiprocketApiInspection().catch(console.error);

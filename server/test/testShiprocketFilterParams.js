import { shiprocketFetch } from '../services/shiprocketDirectService.js';

async function testShiprocketFilterParams() {
  console.log('=== TESTING SHIPROCKET STATUS FILTER PARAMS ===\n');

  // Test 1: /orders with status=RTO
  const t1 = await shiprocketFetch('/orders', { status: 'RTO', page: 1, per_page: 5 });
  console.log('Test 1 (orders?status=RTO):', t1.data?.data?.map(o => ({ id: o.channel_order_id, status: o.status, statusCode: o.status_code })));

  // Test 2: /orders with filter_status=RTO
  const t2 = await shiprocketFetch('/orders', { filter_status: 'RTO', page: 1, per_page: 5 });
  console.log('Test 2 (orders?filter_status=RTO):', t2.data?.data?.map(o => ({ id: o.channel_order_id, status: o.status, statusCode: o.status_code })));

  // Test 3: /shipments with status=RTO
  const t3 = await shiprocketFetch('/shipments', { status: 'RTO', page: 1, per_page: 5 });
  console.log('Test 3 (shipments?status=RTO):', t3.data?.data?.map(s => ({ id: s.channel_order_id, status: s.status, statusCode: s.status_code, awb: s.awb })));

  // Test 4: /orders with filter_by: 'rto'
  const t4 = await shiprocketFetch('/orders', { filter_by: 'rto', page: 1, per_page: 5 });
  console.log('Test 4 (orders?filter_by=rto):', t4.data?.data?.map(o => ({ id: o.channel_order_id, status: o.status, statusCode: o.status_code })));
}

testShiprocketFilterParams().catch(console.error);

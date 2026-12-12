import { shiprocketFetch } from '../services/shiprocketDirectService.js';

async function scanAllShiprocketRtos() {
  console.log('=== SCANNING ALL RTO SHIPMENTS IN SHIPROCKET ACCOUNT ===\n');

  let page = 1;
  const allRtos = [];
  const channelsMap = {};
  const skuMap = {};
  const datesMap = {};
  const pickupMap = {};

  while (page <= 50) {
    const res = await shiprocketFetch('/shipments', { status: 'RTO', page, per_page: 100 });
    const shipments = res.data?.data || [];
    if (shipments.length === 0) break;

    for (const s of shipments) {
      const channel = String(s.channel_name || s.channel_id || 'UNKNOWN');
      const chId = String(s.channel_id || 'UNKNOWN');
      const pickup = String(s.pickup_location || s.pickup_location_name || s.pickup_code || 'UNKNOWN');
      const sku = s.products?.[0]?.sku || s.sku || 'NO_SKU';
      const prodName = s.products?.[0]?.name || s.name || 'NO_NAME';
      const date = String(s.created_at || '').trim();
      const status = String(s.status || s.current_status || '').trim();
      const awb = String(s.awb || '').trim();

      allRtos.push({ channel, chId, pickup, sku, prodName, date, status, awb });

      const chKey = `${channel} (ID: ${chId})`;
      channelsMap[chKey] = (channelsMap[chKey] || 0) + 1;

      skuMap[sku] = (skuMap[sku] || 0) + 1;
      pickupMap[pickup] = (pickupMap[pickup] || 0) + 1;

      // Extract month-year
      const yrMatch = date.match(/202[456]/);
      const yr = yrMatch ? yrMatch[0] : 'UNKNOWN_YEAR';
      datesMap[yr] = (datesMap[yr] || 0) + 1;
    }

    if (shipments.length < 100) break;
    page++;
  }

  console.log(`\nTotal RTO Shipments Found across all pages: ${allRtos.length}`);
  
  console.log('\n--- RTOs by Channel in Shiprocket ---');
  console.table(channelsMap);

  console.log('\n--- RTOs by Year in Shiprocket ---');
  console.table(datesMap);

  console.log('\n--- Top 15 SKUs in RTO Shipments ---');
  const topSkus = Object.entries(skuMap).sort((a, b) => b[1] - a[1]).slice(0, 15);
  console.table(Object.fromEntries(topSkus));

  console.log('\n--- RTOs by Pickup Location in Shiprocket ---');
  console.table(pickupMap);
}

scanAllShiprocketRtos().catch(console.error);

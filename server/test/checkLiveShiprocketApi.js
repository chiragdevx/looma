import 'dotenv/config';
import { queryOneAsync } from '../db/database.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

async function checkLiveApi() {
  const tenantId = 'buddhaji';
  console.log('Testing Shiprocket API authentication for tenant:', tenantId);
  try {
    const token = await getShiprocketAuthToken(tenantId);
    console.log('Shiprocket Token retrieved:', token ? 'SUCCESS (Token present)' : 'FAILED');

    // Query Shiprocket orders endpoint for a quick count
    const res = await fetch('https://apiv2.shiprocket.in/v1/external/orders', {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (res.ok) {
      const data = await res.json();
      console.log('Live Shiprocket API Orders response page info:', {
        total: data.meta?.pagination?.total || data.data?.length,
        current_page: data.meta?.pagination?.current_page,
        per_page: data.meta?.pagination?.per_page
      });
    } else {
      console.log('Shiprocket orders API response status:', res.status, res.statusText);
    }
  } catch (e) {
    console.log('Live Shiprocket API check notice:', e.message);
  }

  // Check last sync timestamp in DB
  const lastSync = await queryOneAsync(`
    SELECT MAX(updated_at) as last_updated, MAX(order_date) as latest_order_date, COUNT(*) as count 
    FROM shiprocket_ledger 
    WHERE tenant_id = $1 OR tenant_id IS NULL
  `, [tenantId]);
  console.log('Shiprocket Ledger DB stats:', lastSync);

  process.exit(0);
}

checkLiveApi().catch(console.error);

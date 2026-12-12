import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getShiprocketPickupLocationsLive } from '../services/shiprocketDirectService.js';

async function checkPickups() {
  const tenantId = 'buddhaji';
  const dbPickups = await queryAllAsync(`
    SELECT DISTINCT pickup_location, pickup_location_id, channel_id, channel_name 
    FROM shiprocket_ledger 
    WHERE tenant_id = $1 OR tenant_id IS NULL
  `, [tenantId]);

  console.log('=== DB Ledger Pickups ===', dbPickups);

  try {
    const livePickups = await getShiprocketPickupLocationsLive(tenantId);
    console.log('=== Live Shiprocket Pickups ===', livePickups);
  } catch (e) {
    console.log('Live pickup check notice:', e.message);
  }
  process.exit(0);
}

checkPickups().catch(console.error);

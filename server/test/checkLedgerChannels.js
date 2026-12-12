import { queryAllAsync } from '../db/database.js';

async function checkChannels() {
  const dist = await queryAllAsync(`
    SELECT 
      channel_id, 
      channel_name, 
      pickup_location,
      COUNT(*) as count
    FROM shiprocket_ledger 
    WHERE tenant_id = 'buddhaji'
    GROUP BY channel_id, channel_name, pickup_location
    ORDER BY count DESC
  `);
  console.log('Shiprocket Ledger Channel Distribution:', dist);
}

checkChannels().catch(console.error);

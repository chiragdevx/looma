import { syncShiprocketDirectData } from '../services/shiprocketDirectService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

async function runDirectSync() {
  console.log('=== SYNCING LIVE SHIPROCKET DATA FOR BUDDHAJI ===');
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });
  console.log(`Date window: ${cleanStart} to ${cleanEnd}`);

  const res = await syncShiprocketDirectData({ tenantId: 'buddhaji', from: cleanStart, to: cleanEnd, maxPages: 20 });
  console.log('Sync Result:', res);
}

runDirectSync().catch(console.error);

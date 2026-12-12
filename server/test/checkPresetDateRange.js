import 'dotenv/config';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { queryAllAsync } from '../db/database.js';

async function checkRange() {
  const r30 = resolveCanonicalDateRange({ preset: 'last_30d' });
  const r30WithToday = resolveCanonicalDateRange({ preset: 'last_30d', includeToday: true });
  console.log('Preset last_30d without includeToday:', r30);
  console.log('Preset last_30d WITH includeToday:', r30WithToday);

  // Check how many orders exist on 2026-08-26 and 2026-08-27
  const aug26 = await queryAllAsync(`SELECT COUNT(DISTINCT shopify_order_id) as cnt FROM shopify_orders WHERE tenant_id = 'buddhaji' AND date = '2026-08-26'`);
  const aug27 = await queryAllAsync(`SELECT COUNT(DISTINCT shopify_order_id) as cnt FROM shopify_orders WHERE tenant_id = 'buddhaji' AND date = '2026-08-27'`);

  console.log('Distinct Orders on 2026-08-26:', aug26[0]?.cnt);
  console.log('Distinct Orders on 2026-08-27:', aug27[0]?.cnt);

  process.exit(0);
}

checkRange().catch(console.error);

import 'dotenv/config';
import { getAllProductDeliveryRates } from '../services/productDeliveryRateService.js';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';

import { queryAllAsync } from '../db/database.js';

async function testFast() {
  const rows = await queryAllAsync(
    "SELECT id, awb_code, order_id, sku, payment_mode, status, raw_status, order_date, updated_at FROM shiprocket_ledger WHERE (sku = 'S429' OR order_id LIKE '%429%' OR sku LIKE '%429%') ORDER BY updated_at DESC LIMIT 30"
  );
  console.log('Recent updated S429 rows count:', rows.length);
  console.log(rows.slice(0, 10));

  const countByMode = await queryAllAsync(
    "SELECT payment_mode, status, COUNT(id) as cnt FROM shiprocket_ledger WHERE sku = 'S429' GROUP BY payment_mode, status"
  );
  console.log('S429 by mode & status:', countByMode);

  process.exit(0);
}

testFast().catch(console.error);

import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';

// Check all rows with override_enabled = true
const overrideRows = await queryAllAsync(
  `SELECT sku, payment_mode, manual_delivery_rate, override_enabled, notes, updated_at 
   FROM product_delivery_rates 
   WHERE tenant_id = $1 AND override_enabled = true`,
  ['buddhaji']
);

console.log('=== override_enabled=true rows ===');
overrideRows.forEach(r => console.log(JSON.stringify(r)));

// Check S429 specifically
const s429Rows = await queryAllAsync(
  `SELECT sku, payment_mode, manual_delivery_rate, override_enabled, notes, updated_at 
   FROM product_delivery_rates 
   WHERE tenant_id = $1 AND sku = $2`,
  ['buddhaji', 'S429']
);

console.log('\n=== S429 rows ===');
s429Rows.forEach(r => console.log(JSON.stringify(r)));

process.exit(0);

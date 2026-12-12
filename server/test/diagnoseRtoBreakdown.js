import { queryAllAsync } from '../db/database.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';
function normalizeSku(sku) {
  if (!sku) return '';
  return String(sku).trim().toUpperCase().replace(/[\s\-_]+/g, '');
}

async function diagnoseRtoBreakdown() {
  console.log('=== DIAGNOSING 650 RTO ORDERS IN DATABASE ===\n');

  const allLedgers = await queryAllAsync(`
    SELECT id, order_id, channel_order_id, sku, status, raw_status, channel_name, channel_id, order_date
    FROM shiprocket_ledger
    WHERE tenant_id = 'buddhaji'
  `);

  const rtoRows = allLedgers.filter(l => {
    const bucket = classifyShiprocketShipmentStatus(l.status, l.raw_status, null, null);
    return bucket === 'FINAL_RTO' || bucket === 'ACTIVE_RTO';
  });

  console.log(`Total RTO rows in shiprocket_ledger: ${rtoRows.length}`);

  // Check how many RTO rows match active products in catalog
  const activeProducts = await queryAllAsync(`SELECT sku, name FROM products WHERE tenant_id = 'buddhaji' AND status = 'active'`);
  const activeSkus = new Set(activeProducts.map(p => normalizeSku(p.sku)));

  let matchedToActiveSku = 0;
  let unmappedSkuCount = 0;
  const unmappedSkus = {};
  const matchedSkus = {};

  for (const r of rtoRows) {
    const nSku = normalizeSku(r.sku);
    if (nSku && activeSkus.has(nSku)) {
      matchedToActiveSku++;
      matchedSkus[nSku] = (matchedSkus[nSku] || 0) + 1;
    } else {
      unmappedSkuCount++;
      const k = r.sku || 'EMPTY_SKU';
      unmappedSkus[k] = (unmappedSkus[k] || 0) + 1;
    }
  }

  console.log(`\nRTOs matching Active Catalog SKUs (S429, S336, S256, S533, etc.): ${matchedToActiveSku}`);
  console.log(`RTOs with Inactive/Archived/Empty SKUs: ${unmappedSkuCount}`);
  
  console.log('\n--- Active Catalog SKU RTO Breakdown ---');
  console.table(matchedSkus);

  console.log('\n--- Inactive / Unmapped SKU RTO Breakdown ---');
  console.table(unmappedSkus);
}

diagnoseRtoBreakdown().catch(console.error);

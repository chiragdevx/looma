import { getShopifyCredentials, normalizeShopifyDates } from '../services/shopifyService.js';

async function main() {
  const creds = getShopifyCredentials();
  const norm = normalizeShopifyDates('2024-01-01', '2026-09-05');
  let url = `https://${creds.storeDomain}/admin/api/2024-01/orders.json?status=any&limit=250&created_at_min=${encodeURIComponent(norm.fromIso)}&created_at_max=${encodeURIComponent(norm.toIso)}`;
  let page = 0;
  let emptySkuCount = 0;
  let totalLines = 0;
  while (url && page < 20) {
    page++;
    const res = await fetch(url, { headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': creds.accessToken } });
    if (!res.ok) break;
    const data = await res.json();
    for (const ord of (data.orders || [])) {
      for (const line of (ord.line_items || [])) {
        totalLines++;
        if (!line.sku || !line.sku.trim()) {
          emptySkuCount++;
          if (emptySkuCount <= 5) {
            console.log('Empty SKU line item:', { order: ord.name, title: line.title, productId: line.product_id, variantId: line.variant_id });
          }
        }
      }
    }
    const link = res.headers.get('link') || '';
    const match = link.match(/<([^>]+)>;\s*rel="next"/);
    url = match ? match[1] : null;
  }
  console.log(`Summary: totalLines=${totalLines}, emptySkuCount=${emptySkuCount}`);
}

main().catch(console.error);

import { queryAllAsync } from '../db/database.js';

async function checkProducts() {
  const prods = await queryAllAsync(`
    SELECT id, name, sku, shopify_product_id, variant_id, image_url, featured_image_url, status
    FROM products
    WHERE tenant_id = 'buddhaji' OR tenant_id IS NULL
    ORDER BY name ASC
  `);
  console.log(`Total Products in DB: ${prods.length}`);
  console.log('Sample 10 Products with Images:');
  for (const p of prods.slice(0, 10)) {
    console.log(`  SKU: ${p.sku} | Name: "${p.name}" | Image: ${p.image_url || p.featured_image_url || 'NO_IMAGE'}`);
  }

  const noImageCount = prods.filter(p => !p.image_url && !p.featured_image_url).length;
  console.log(`Products without image: ${noImageCount} / ${prods.length}`);
}

checkProducts().catch(console.error);

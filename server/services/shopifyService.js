import { executeAsync, queryAllAsync, queryOneAsync, batchUpsertAsync } from '../db/database.js';
import { classifyPaymentMode, getTenantPaymentRule } from './paymentClassifierService.js';
import { getConnectorDecryptedCredentials } from './connectionManager.js';
import { fetchShopifySyncPage, normalizeShopifyStoreDomain, SHOPIFY_STORE_DOMAIN_ERROR } from './shopifyTokenService.js';

export { normalizeShopifyStoreDomain, SHOPIFY_STORE_DOMAIN_ERROR } from './shopifyTokenService.js';

/**
 * Returns dynamic Shopify credentials from Server Environment Variables
 */
export function getShopifyCredentials() {
  let storeDomain = String(process.env.SHOPIFY_SHOP_DOMAIN || process.env.SHOPIFY_STORE_DOMAIN || '').replace(/^["']|["']$/g, '').trim();
  storeDomain = storeDomain.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const accessToken = String(process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || process.env.SHOPIFY_ACCESS_TOKEN || '').replace(/^["']|["']$/g, '').trim();

  return {
    storeDomain,
    accessToken,
    isConfigured: !!(storeDomain && accessToken)
  };
}

/**
 * Formats any date input into YYYY-MM-DD in Asia/Kolkata timezone
 */
export function getKolkataDateString(dateInput) {
  if (!dateInput) return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) return dateInput;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(dateInput));
}

/**
 * Normalizes date parameters for Shopify Admin API using Asia/Kolkata timezone offset (-5h 30m)
 */
export function normalizeShopifyDates(dateFrom, dateTo) {
  let fromIso = '2024-01-01T00:00:00Z';
  let toIso = new Date().toISOString();

  if (dateFrom && dateFrom !== 'All' && dateFrom !== 'all' && dateFrom !== 'undefined' && dateFrom !== 'null') {
    // 00:00:00 Asia/Kolkata is 18:30:00 UTC previous day
    const [y, m, d] = dateFrom.split('-').map(Number);
    if (y && m && d) {
      fromIso = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - (5.5 * 3600 * 1000)).toISOString();
    } else {
      fromIso = new Date(dateFrom).toISOString();
    }
  }
  if (dateTo && dateTo !== 'All' && dateTo !== 'all' && dateTo !== 'undefined' && dateTo !== 'null') {
    const [y, m, d] = dateTo.split('-').map(Number);
    if (y && m && d) {
      toIso = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) - (5.5 * 3600 * 1000)).toISOString();
    } else {
      const toDate = new Date(dateTo);
      toDate.setUTCHours(23, 59, 59, 999);
      toIso = toDate.toISOString();
    }
  }

  return { fromIso, toIso };
}

const paymentEvidenceQuery = `query PaymentEvidence($query: String!, $after: String) {
  orders(first: 25, sortKey: CREATED_AT, query: $query, after: $after) {
    nodes {
      test
      paymentGatewayNames
      transactions(first: 25) {
        gateway
        kind
        status
        test
        fees { id amount { amount currencyCode } }
      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

export async function readShopifyPaymentEvidence({ tenantId, startDate, endDate }) {
  const credentials = await getConnectorDecryptedCredentials({ tenantId, provider: 'shopify' });
  const store = normalizeShopifyStoreDomain(credentials?.storeDomain);
  if (!store || !credentials.accessToken) return { available: false, reason: 'connection_required' };

  const { fromIso, toIso } = normalizeShopifyDates(startDate, endDate);
  const orderFilter = "created_at:>='" + fromIso + "' created_at:<='" + toIso + "'";
  const url = 'https://' + store + '/admin/api/2026-10/graphql.json';
  const orderGateways = new Map();
  const successfulGateways = new Map();
  const fees = new Set();
  const feeCurrencies = new Set();
  const cursors = new Set();
  const signal = AbortSignal.timeout(22000);
  let orderCount = 0;
  let ordersWithoutGateway = 0;
  let after = null;

  do {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': credentials.accessToken },
      body: JSON.stringify({ query: paymentEvidenceQuery, variables: { query: orderFilter, after } }),
      redirect: 'error', signal
    });
    if (response.status === 401 || response.status === 403) return { available: false, reason: 'access_denied' };
    if (!response.ok) return { available: false, reason: 'provider_unavailable' };
    const result = await response.json();
    const { nodes, pageInfo } = result.data?.orders ?? {};
    if (result.errors?.length || !Array.isArray(nodes) || typeof pageInfo?.hasNextPage !== 'boolean') {
      return { available: false, reason: 'incomplete_response' };
    }

    for (const order of nodes) {
      if (order.test === true) continue;
      orderCount++;
      const gateways = new Set(order.paymentGatewayNames.map(name => name.trim()).filter(Boolean));
      if (!gateways.size) ordersWithoutGateway++;
      for (const gateway of gateways) orderGateways.set(gateway, (orderGateways.get(gateway) ?? 0) + 1);

      for (const entry of order.transactions) {
        if (entry.test || entry.status !== 'SUCCESS' || !['SALE', 'CAPTURE'].includes(entry.kind)) continue;
        const gateway = entry.gateway?.trim();
        if (gateway) successfulGateways.set(gateway, (successfulGateways.get(gateway) ?? 0) + 1);
        for (const fee of entry.fees) {
          if (fee.id && /^-?\d+(?:\.\d+)?$/.test(fee.amount?.amount ?? '')) {
            fees.add(fee.id);
            if (fee.amount.currencyCode) feeCurrencies.add(fee.amount.currencyCode);
          }
        }
      }
    }
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
    if (pageInfo.hasNextPage && (!after || cursors.has(after))) return { available: false, reason: 'incomplete_response' };
    if (after) cursors.add(after);
  } while (after);

  return {
    available: true, orderCount, ordersWithoutGateway,
    orderGateways: Object.fromEntries(orderGateways),
    successfulGateways: Object.fromEntries(successfulGateways),
    shopifyFeeRecords: fees.size,
    feeCurrencies: [...feeCurrencies]
  };
}

/** Test live connection to Shopify Admin API. */
export async function testShopifyConnection({ storeDomain, accessToken } = getShopifyCredentials()) {
  const domain = normalizeShopifyStoreDomain(storeDomain);
  const token = typeof accessToken === 'string' ? accessToken.trim() : '';
  if (!domain || !token) {
    return {
      connected: false,
      storeDomain: domain,
      error: !domain ? SHOPIFY_STORE_DOMAIN_ERROR : 'Enter your Shopify Admin API access token.'
    };
  }

  try {
    const response = await fetch(`https://${domain}/admin/api/2024-01/shop.json`, {
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': token
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      let error = `Shopify could not verify the connection (HTTP ${response.status}). Try again.`;
      if (response.status === 401) error = 'Shopify rejected the access token. Use a current Admin API access token for this store.';
      if (response.status === 403) error = 'Shopify denied access. Check that the app is installed on this store and has the required read permissions.';
      if (response.status === 404 || (response.status >= 300 && response.status < 400)) {
        error = 'Shopify could not verify this store address. Copy the current myshopify.com address from Shopify Admin.';
      }
      return { connected: false, storeDomain: domain, error };
    }

    const shop = (await response.json().catch(() => null))?.shop;
    if (!shop?.name) {
      return { connected: false, storeDomain: domain, error: 'Shopify did not return store details. Try the connection again.' };
    }
    return { connected: true, storeDomain: domain, shopName: shop.name, currency: shop.currency, storefrontDomain: shop.domain };
  } catch (error) {
    return {
      connected: false,
      storeDomain: domain,
      error: error.name === 'TimeoutError'
        ? 'Shopify took too long to respond. Try again.'
        : 'Could not reach this Shopify store. Check the store address and try again.'
    };
  }
}

const activeCatalogSyncs = new Map();

function shopifyReadError(resource, status) {
  if (status === 401) return new Error('Shopify rejected the access token. Reconnect this store with a current Admin API token.');
  if (status === 403) {
    const permission = resource === 'products' ? 'read_products' : 'read_orders';
    return new Error(`Shopify denied access to ${resource}. Check the app's ${permission} permission for this store.`);
  }
  return new Error(`Shopify could not read ${resource} (HTTP ${status}).`);
}

/**
 * Fetch all Shopify products with a given status, handling pagination.
 * CANONICAL SOURCE: Only SHOPIFY creates catalog products.
 */
async function fetchShopifyProductsByStatus(tenantId, creds, status = 'active') {
  const allProducts = [];
  let url = `https://${creds.storeDomain}/admin/api/2024-01/products.json?limit=250&status=${status}`;
  let retryCount = 0;
  while (url) {
    const response = await fetchShopifySyncPage({ tenantId, credentials: creds, url, timeoutMs: 10000 });

    if (response.status === 429) {
      retryCount++;
      if (retryCount > 5) {
        throw new Error('Shopify Products API: 429 rate limit exceeded max retries');
      }
      const retryAfterSec = parseFloat(response.headers.get('Retry-After') || '1.5');
      await new Promise(r => setTimeout(r, Math.max(1000, retryAfterSec * 1000)));
      continue;
    }
    retryCount = 0;

    if (!response.ok) {
      throw shopifyReadError('products', response.status);
    }
    const data = await response.json();
    if (!Array.isArray(data.products)) throw new Error('Shopify did not return a product list.');
    allProducts.push(...data.products);

    // Shopify pagination via Link header
    const linkHeader = response.headers.get('link') || response.headers.get('Link') || '';
    const nextMatch = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
    url = nextMatch ? nextMatch[1] : null;
  }
  return allProducts;
}

/**
 * Synchronize Shopify Product Catalog into Database.
 *
 * CANONICAL RULE: SHOPIFY is the sole source of canonical product catalog.
 * Shiprocket MUST NOT create products here.
 *
 * This function:
 * - Fetches ONLY active Shopify products (status=active)
 * - Ingests ALL variants per product (not just the first)
 * - Stores status, source_provider, shopify_variant_id
 * - Cleans up SKU-{id} placeholder rows when real SKU rows exist
 * - Marks products absent from Shopify active catalog as 'archived'
 */
export async function syncShopifyCatalog({ tenantId, storeDomain, accessToken, dateFrom, dateTo } = {}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID is required for syncShopifyCatalog (fail closed)');
  }
  const cleanTenantId = tenantId.trim();

  const previousSync = activeCatalogSyncs.get(cleanTenantId);
  let finishSync;
  const currentSync = new Promise(resolve => { finishSync = resolve; });
  activeCatalogSyncs.set(cleanTenantId, currentSync);
  await previousSync;
  try {
    let creds = (storeDomain && accessToken)
      ? { storeDomain, accessToken }
      : null;

    if (!creds || !creds.storeDomain || !creds.accessToken) {
      creds = await getConnectorDecryptedCredentials({ tenantId: cleanTenantId, provider: 'shopify' }).catch(() => null);
    }
    if (!creds || !creds.storeDomain || !creds.accessToken) {
      if (cleanTenantId === 'buddhaji') {
        creds = getShopifyCredentials();
      }
    }

    let isLiveApi = false;
    let productsToIngest = [];
    let activeShopifyProductIds = new Set();
    let activeShopifyVariantIds = new Set();
    let shopifyProductCount = 0;
    let shopifyVariantCount = 0;
    let sourceError = null;

    if (creds?.storeDomain && creds?.accessToken) {
      try {
        // GATE: Only fetch ACTIVE products from Shopify
        const shopifyActiveProducts = await fetchShopifyProductsByStatus(cleanTenantId, creds, 'active');
        const storefront = shopifyActiveProducts.some(product => product.handle)
          ? await testShopifyConnection(creds) : null;
        const storefrontDomain = /^[a-z0-9][a-z0-9.-]+$/i.test(storefront?.storefrontDomain ?? '') ? storefront.storefrontDomain : null;
        shopifyProductCount = shopifyActiveProducts.length;
        isLiveApi = true;

        if (shopifyActiveProducts.length > 0) {
          for (const p of shopifyActiveProducts) {
            activeShopifyProductIds.add(String(p.id));
            const featuredImageUrl = p.image?.src || p.images?.[0]?.src || p.featured_image || null;

            // Ingest ALL variants per product
            const variants = p.variants && p.variants.length > 0 ? p.variants : [{}];
            for (const variant of variants) {
              const rawSku = (variant.sku || '').trim();
              // Merchant SKU is stored EXACTLY as provided by Shopify without case alteration.
              // Never append -V2, generated suffixes, or fake SKU strings.
              // Blank SKUs remain null.
              const cleanSku = rawSku ? rawSku : null;

              const sellingPrice = parseFloat(variant.price) || 0.0;
              const variantIdStr = variant.id ? String(variant.id) : null;
              if (variantIdStr) {
                activeShopifyVariantIds.add(variantIdStr);
              }
              shopifyVariantCount++;

              // Canonical row ID is uniquely anchored to the Shopify variant ID
              const rowId = variantIdStr
                ? `prod_var_${variantIdStr}`
                : `prod_${cleanSku ? cleanSku.toLowerCase().replace(/[^a-z0-9]/g, '_') : String(p.id)}`;

              productsToIngest.push({
                id: rowId,
                name: p.title,
                variant_title: variant.title && variant.title.trim() && variant.title !== 'Default Title' ? variant.title.trim() : null,
                sku: cleanSku,
                shopify_product_id: String(p.id),
                shopify_product_url: storefrontDomain && /^[a-z0-9-]+$/i.test(p.handle ?? '')
                  ? `https://${storefrontDomain}/products/${p.handle}` : null,
                variant_id: variantIdStr,
                shopify_variant_id: variantIdStr,
                status: 'active',
                source_provider: 'SHOPIFY',
                image_url: featuredImageUrl,
                featured_image_url: featuredImageUrl,
                sourcing_cost: null,
                packaging_cost: null,
                landed_cogs: null,
                cod_price: sellingPrice,
                prepaid_price: sellingPrice,
                cod_del_rate: null,
                prepaid_del_rate: null,
                product_gst_slab: null,
                pg_fee_rate: null,
                magic_checkout_fee_rate: null,
                meta_rules: JSON.stringify([
                  { field: 'campaign_name', operator: 'CONTAINS', value: p.title.split(' ')[0] }
                ])
              });
            }
          }
        }
      } catch (err) {
        console.error('Shopify live catalog sync error:', err.message);
        sourceError = err.message;
      }
    } else {
      sourceError = 'Shopify credentials not configured or disconnected';
    }

    const fetchedCount = productsToIngest.length;
    let insertedCount = 0;
    let updatedCount = 0;
    let failedCount = 0;
    let cleanedDuplicates = 0;
    let persistenceError = null;

    for (const p of productsToIngest) {
      try {
        // Look up by variant_id (primary canonical provider identity) or row id
        let existing = null;
        if (p.variant_id) {
          existing = await queryOneAsync(
            'SELECT * FROM products WHERE tenant_id = ? AND (variant_id = ? OR id = ?) LIMIT 1',
            [cleanTenantId, p.variant_id, p.id]
          );
        } else {
          existing = await queryOneAsync(
            'SELECT * FROM products WHERE tenant_id = ? AND id = ? LIMIT 1',
            [cleanTenantId, p.id]
          );
        }

        if (existing) {
          // Preserve existing manual financial configuration (COGS, GST slab, meta_rules, delivery rates)
          // Update catalog identity + status + source + variant_title
          await executeAsync(
            `UPDATE products SET
               name = ?, sku = ?, shopify_product_id = ?, variant_id = ?, shopify_variant_id = ?, shopify_product_url = ?,
               variant_title = ?,
               status = ?, source_provider = ?,
               cod_price = ?, prepaid_price = ?,
               image_url = COALESCE(?, image_url),
               featured_image_url = COALESCE(?, featured_image_url)
             WHERE id = ? AND tenant_id = ?`,
            [
              p.name, p.sku, p.shopify_product_id, p.variant_id, p.shopify_variant_id, p.shopify_product_url,
              p.variant_title,
              p.status, p.source_provider,
              p.cod_price, p.prepaid_price,
              p.image_url, p.featured_image_url,
              existing.id, cleanTenantId
            ]
          );
          updatedCount++;

          // Clean up any SKU-{shopify_product_id} placeholder row that is now superseded by this real variant row
          const placeholderSku = `SKU-${p.shopify_product_id}`;
          const placeholder = await queryOneAsync(
            'SELECT id FROM products WHERE tenant_id = ? AND sku = ? AND shopify_product_id = ? AND id != ?',
            [cleanTenantId, placeholderSku, p.shopify_product_id, existing.id]
          );
          if (placeholder) {
            await executeAsync('DELETE FROM products WHERE id = ? AND tenant_id = ?', [placeholder.id, cleanTenantId]);
            cleanedDuplicates++;
          }
        } else {
          // New variant — insert preserving no financial defaults
          await executeAsync(
            `INSERT INTO products (
               id, name, sku, shopify_product_id, variant_id, shopify_variant_id, shopify_product_url,
               variant_title,
               status, source_provider,
               image_url, featured_image_url,
               sourcing_cost, packaging_cost, landed_cogs,
               cod_price, prepaid_price,
               cod_del_rate, prepaid_del_rate,
               product_gst_slab, pg_fee_rate, magic_checkout_fee_rate,
               meta_rules, tenant_id, created_at
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name,
               sku = EXCLUDED.sku,
               shopify_product_id = EXCLUDED.shopify_product_id,
               variant_id = EXCLUDED.variant_id,
               shopify_variant_id = EXCLUDED.shopify_variant_id,
               shopify_product_url = EXCLUDED.shopify_product_url,
               variant_title = EXCLUDED.variant_title,
               status = EXCLUDED.status,
               source_provider = EXCLUDED.source_provider,
               cod_price = EXCLUDED.cod_price,
               prepaid_price = EXCLUDED.prepaid_price,
               image_url = COALESCE(EXCLUDED.image_url, products.image_url),
               featured_image_url = COALESCE(EXCLUDED.featured_image_url, products.featured_image_url),
               tenant_id = EXCLUDED.tenant_id`,
            [
              p.id, p.name, p.sku,
              p.shopify_product_id, p.variant_id, p.shopify_variant_id, p.shopify_product_url,
              p.variant_title,
              p.status, p.source_provider,
              p.image_url, p.featured_image_url,
              p.sourcing_cost, p.packaging_cost, p.landed_cogs,
              p.cod_price, p.prepaid_price,
              p.cod_del_rate, p.prepaid_del_rate,
              p.product_gst_slab, p.pg_fee_rate, p.magic_checkout_fee_rate,
              p.meta_rules, cleanTenantId,
              new Date().toISOString()
            ]
          );
          insertedCount++;
        }
      } catch (err) {
        console.error(`Database error persisting Shopify product ${p.sku}:`, err.message);
        failedCount++;
        persistenceError = err.message;
      }
    }

    // Mark products that are no longer active in Shopify as 'archived' in our DB
    // SAFETY: Only touch SHOPIFY-sourced rows. Never delete — preserve financial history.
    if (isLiveApi && activeShopifyProductIds.size > 0) {
      try {
        const dbShopifyRows = await queryAllAsync(
          `SELECT id, shopify_product_id, variant_id, sku, status FROM products
           WHERE tenant_id = ? AND source_provider = ? AND status = 'active' AND shopify_product_id IS NOT NULL`,
          [cleanTenantId, 'SHOPIFY']
        );
        let archivedCount = 0;
        for (const row of dbShopifyRows) {
          if (!activeShopifyProductIds.has(row.shopify_product_id)) {
            await executeAsync(
              `UPDATE products SET status = 'archived' WHERE id = ? AND tenant_id = ?`,
              [row.id, cleanTenantId]
            );
            archivedCount++;
          }
        }
        if (archivedCount > 0) {
          console.log(`Catalog sync: marked ${archivedCount} products as archived (no longer active in Shopify)`);
        }
      } catch (err) {
        console.warn('Catalog sync: could not archive stale products:', err.message);
      }
    }

    // Orders may reference items no longer active in the catalog.
    const activeProducts = await queryAllAsync(
      'SELECT * FROM products WHERE tenant_id = ? AND status = ?',
      [cleanTenantId, 'active']
    );
    let liveOrdersResult = null;
    if (!sourceError) {
      try {
        liveOrdersResult = await syncLiveShopifyOrders({ tenantId: cleanTenantId, products: activeProducts, creds, dateFrom, dateTo });
      } catch (err) {
        console.warn('Live Shopify orders sync warning:', err.message);
        sourceError = err.message;
      }
    }

    const allProducts = await queryAllAsync('SELECT * FROM products WHERE tenant_id = ?', [cleanTenantId]);
    const isOverallSuccess = !sourceError && failedCount === 0 && liveOrdersResult?.success === true;

    return {
      success: isOverallSuccess,
      status: isOverallSuccess ? 'SUCCESS' : 'FAILED',
      isLiveApi,
      storeDomain: creds?.storeDomain,
      fetchedCount,
      shopifyProductCount,
      shopifyVariantCount,
      insertedCount,
      updatedCount,
      cleanedDuplicates,
      failedCount,
      committedCount: activeProducts.length,
      syncedCount: insertedCount + updatedCount,
      ordersFetched: liveOrdersResult?.ordersFetched || 0,
      ordersIngested: liveOrdersResult?.ordersIngested || liveOrdersResult?.linesUpserted || (typeof liveOrdersResult === 'number' ? liveOrdersResult : 0),
      error: sourceError || persistenceError || liveOrdersResult?.error,
      products: allProducts
    };
  } finally {
    if (activeCatalogSyncs.get(cleanTenantId) === currentSync) activeCatalogSyncs.delete(cleanTenantId);
    finishSync();
  }
}

/**
 * Canonical Strict Line-Item to Product Resolution Hierarchy:
 * 1. Shopify Variant ID (unambiguous variant match)
 * 2. Canonical mapped variant/product row ID
 * 3. Shopify Product ID ONLY IF UNAMBIGUOUS (single variant exists for parent)
 * 4. Merchant SKU ONLY IF UNAMBIGUOUS (single variant exists for SKU)
 * 5. Unresolved (Zero title/name fallback)
 */
/**
 * Customer refunds per order line, in the order's tax-inclusive currency amount.
 * Successful refund transactions are the cash truth; itemized refund lines and shipping
 * refunds decide how that cash is split across lines. Orders without refunds return zeros.
 */
export function computeShopifyLineRefunds(ord, lineWeights = new Map()) {
  const lines = ord?.line_items || [];
  const refunds = ord?.refunds || [];
  const result = new Map(lines.map(line => [String(line.id), 0]));
  if (!refunds.length || !lines.length) return result;

  const taxExclusive = ord.taxes_included === false;
  const itemized = new Map();
  let shippingRefund = 0;
  let refundedTotal = 0;
  for (const refund of refunds) {
    let requested = 0;
    for (const item of refund.refund_line_items || []) {
      const amount = Number(item.subtotal) + (taxExclusive ? Number(item.total_tax) || 0 : 0);
      if (!Number.isFinite(amount)) continue;
      const key = String(item.line_item_id);
      itemized.set(key, (itemized.get(key) || 0) + amount);
      requested += amount;
    }
    for (const adjustment of refund.order_adjustments || []) {
      if (adjustment.kind !== 'shipping_refund') continue;
      const amount = -(Number(adjustment.amount) || 0) - (taxExclusive ? Number(adjustment.tax_amount) || 0 : 0);
      if (amount > 0) {
        shippingRefund += amount;
        requested += amount;
      }
    }
    // A failed or pending refund has transactions but no successful one, so no money has gone back.
    const payments = (refund.transactions || []).filter(transaction => transaction.kind === 'refund');
    refundedTotal += payments.length
      ? payments.filter(transaction => transaction.status === 'success').reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0)
      : requested;
  }

  const weightOf = line => lineWeights.get(String(line.id)) ?? (1 / lines.length);
  const lineBasis = new Map(lines.map(line => {
    const key = String(line.id);
    return [key, (itemized.get(key) || 0) + shippingRefund * weightOf(line)];
  }));
  const itemizedTotal = [...lineBasis.values()].reduce((sum, value) => sum + value, 0);
  if (refundedTotal <= 0) return result;

  const shares = splitMoney(refundedTotal, lines.map(line => itemizedTotal > 0 ? lineBasis.get(String(line.id)) : weightOf(line)));
  lines.forEach((line, index) => result.set(String(line.id), shares[index]));
  return result;
}

// Splits an amount by weight in whole paise, so the parts always add up to it.
export function splitMoney(amount, weights) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const paise = Math.round(amount * 100);
  let weightSoFar = 0;
  let given = 0;
  return weights.map((weight, index) => {
    weightSoFar += total > 0 ? weight / total : 1 / weights.length;
    const upTo = index === weights.length - 1 ? paise : Math.round(paise * weightSoFar);
    const share = upTo - given;
    given = upTo;
    return share / 100;
  });
}

// What the customer pays for a line: price less its own and order-level discounts, plus tax when prices exclude it.
export function shopifyLineAmounts(line, taxesIncluded = true) {
  const quantity = parseInt(line.quantity, 10) || 1;
  const allocations = Array.isArray(line.discount_allocations) && line.discount_allocations.length ? line.discount_allocations : null;
  const discount = allocations
    ? allocations.reduce((sum, allocation) => sum + (Number(allocation.amount) || 0), 0) : Number(line.total_discount) || 0;
  const tax = (line.tax_lines || []).reduce((sum, taxLine) => sum + (Number(taxLine.price) || 0), 0);
  const net = Math.max(0, (Number(line.price) || 0) * quantity - discount);
  return { net, tax, charged: net + (taxesIncluded === false ? tax : 0) };
}

export function resolveLineItemProduct(line, catalogProducts = []) {
  if (!line || !Array.isArray(catalogProducts)) return null;
  const lineVarId = line.variant_id ? String(line.variant_id) : null;
  const lineSku = (line.sku || '').trim();
  const lineProdId = line.product_id ? String(line.product_id) : null;

  // 1. Exact Shopify Variant ID match (highest priority, unambiguous)
  if (lineVarId) {
    const matched = catalogProducts.find(p => 
      p.variant_id === lineVarId || 
      p.shopify_variant_id === lineVarId || 
      p.id === `prod_var_${lineVarId}`
    );
    if (matched) return matched;
  }

  // 2. Canonical mapped variant/product row ID match
  if (line.id) {
    const matched = catalogProducts.find(p => p.id === String(line.id));
    if (matched) return matched;
  }

  // 3. Shopify Product ID match ONLY if UNAMBIGUOUS (single variant under that product)
  if (lineProdId) {
    const prodsForParent = catalogProducts.filter(p => p.shopify_product_id === lineProdId);
    if (prodsForParent.length === 1) {
      return prodsForParent[0];
    }
  }

  // 4. SKU match ONLY if UNAMBIGUOUS (single variant matches that SKU)
  if (lineSku) {
    const normLineSku = lineSku.toUpperCase();
    const prodsForSku = catalogProducts.filter(p => p.sku && p.sku.trim().toUpperCase() === normLineSku);
    if (prodsForSku.length === 1) {
      return prodsForSku[0];
    }
  }

  // 5. Unresolved (do NOT use title/name matching as financial accounting identity)
  return null;
}

/**
 * Live Ingestion of Orders from Shopify Admin API with normalized dates and status 'any'.
 * Strictly line-item matching: Orders are ONLY credited to the specific purchased product.
 */
export async function syncLiveShopifyOrders({ tenantId, products, creds, dateFrom, dateTo, updatedSince, onlyUpdatedSince } = {}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID is required for syncLiveShopifyOrders (fail closed)');
  }
  const cleanTenantId = tenantId.trim();
  let liveOrdersIngested = 0;
  let allOrdersFetchedCount = 0;

  // Resolve credentials with multi-tenant decrypt fallback
  let activeCreds = creds;
  if (!activeCreds || !activeCreds.storeDomain || !activeCreds.accessToken) {
    activeCreds = await getConnectorDecryptedCredentials({ tenantId: cleanTenantId, provider: 'shopify' }).catch(() => null);
  }
  if (!activeCreds || !activeCreds.storeDomain || !activeCreds.accessToken) {
    if (cleanTenantId === 'buddhaji') {
      activeCreds = getShopifyCredentials();
    }
  }

  if (!activeCreds || !activeCreds.storeDomain || !activeCreds.accessToken) {
    return {
      success: false,
      error: 'Shopify credentials not configured or disconnected',
      ordersFetched: 0,
      ordersIngested: 0,
      linesUpserted: 0
    };
  }

  const activeProducts = products || await queryAllAsync('SELECT * FROM products WHERE tenant_id = ?', [cleanTenantId]);

  try {
    const { fromIso, toIso } = normalizeShopifyDates(dateFrom, dateTo);

    // Build order fetch queries
    // When syncing a specific date range, query created_at_min/max.
    // When incremental sync specifies updatedSince, query updated_at_min.
    const orderMap = new Map();
    const createdRangeOrderIds = new Set();

    const fetchOrdersForUrl = async (initialUrl, seenIds) => {
      let pageUrl = initialUrl;
      let retryCount = 0;

      while (pageUrl) {
        const response = await fetchShopifySyncPage({ tenantId: cleanTenantId, credentials: activeCreds, url: pageUrl, timeoutMs: 25000 });

        if (response.status === 429) {
          retryCount++;
          if (retryCount > 5) {
            throw shopifyReadError('orders', response.status);
          }
          const retryAfterSec = parseFloat(response.headers.get('Retry-After') || '1.5');
          await new Promise(r => setTimeout(r, Math.max(1000, retryAfterSec * 1000)));
          continue;
        }
        retryCount = 0;

        if (!response.ok) {
          throw shopifyReadError('orders', response.status);
        }

        const json = await response.json();
        if (!Array.isArray(json.orders)) throw new Error('Shopify did not return an order list.');
        for (const ord of json.orders) {
          if (ord && ord.id) {
            orderMap.set(String(ord.id), ord);
            seenIds?.add(String(ord.id));
          }
        }

        const linkHeader = response.headers.get('Link') || response.headers.get('link') || '';
        const nextMatch = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
        pageUrl = nextMatch ? nextMatch[1] : null;
      }
    };

    if (onlyUpdatedSince && updatedSince) {
      // High-speed mode for quick sync: single request fetching all orders created or updated in the mutable window
      const updatedUrl = `https://${activeCreds.storeDomain}/admin/api/2024-01/orders.json?status=any&limit=250&updated_at_min=${encodeURIComponent(updatedSince)}`;
      await fetchOrdersForUrl(updatedUrl);
    } else {
      // Primary fetch by created_at date range
      const url = `https://${activeCreds.storeDomain}/admin/api/2024-01/orders.json?status=any&limit=250&created_at_min=${encodeURIComponent(fromIso)}&created_at_max=${encodeURIComponent(toIso)}`;
      await fetchOrdersForUrl(url, createdRangeOrderIds);

      // If updatedSince is provided (e.g. background polling or active mutable window), also fetch recently touched orders
      if (updatedSince) {
        const updatedUrl = `https://${activeCreds.storeDomain}/admin/api/2024-01/orders.json?status=any&limit=250&updated_at_min=${encodeURIComponent(updatedSince)}`;
        await fetchOrdersForUrl(updatedUrl);
      }
    }

    const allOrders = Array.from(orderMap.values());
    allOrdersFetchedCount = allOrders.length;

    const tenantPaymentRule = await getTenantPaymentRule(cleanTenantId);
    const lineItemRecords = [];

    for (const ord of allOrders) {
      if (ord.test) continue; // Skip test / bogus orders
      const orderTags = ord.tags || '';
      const paymentMode = classifyPaymentMode(ord, tenantPaymentRule);
      const dateStr = getKolkataDateString(ord.created_at);

      const orderTotalPrice = parseFloat(ord.total_price) || 0;
      const orderSubtotalPrice = parseFloat(ord.subtotal_price) || 0;
      const orderTotalTax = parseFloat(ord.total_tax) || 0;

      // Detect cancelled / voided status accurately from Shopify API
      const isCancelled = Boolean(ord.cancelled_at);
      const finalFulfillmentStatus = isCancelled ? 'cancelled' : (ord.fulfillment_status || 'unfulfilled');
      const finalFinancialStatus = (isCancelled && ord.financial_status === 'pending') ? 'voided' : (ord.financial_status || 'paid');
      const cancelledAtIso = ord.cancelled_at ? new Date(ord.cancelled_at).toISOString() : null;
      const cancelReason = ord.cancel_reason || (isCancelled ? 'other' : null);

      const lines = ord.line_items || [];
      const trackingByLine = new Map();
      for (const fulfillment of ord.fulfillments || []) {
        if (['cancelled', 'canceled', 'error', 'failure'].includes(String(fulfillment.status).toLowerCase())) continue;
        const numbers = [...new Set([...(fulfillment.tracking_numbers || []), fulfillment.tracking_number]
          .map(value => String(value ?? '').trim())
          .filter(value => /^[A-Z0-9][A-Z0-9-]{4,99}$/i.test(value)))];
        if (!numbers.length) continue;
        for (const item of fulfillment.line_items || []) {
          const lineId = String(item.id);
          const entries = trackingByLine.get(lineId) || [];
          for (const number of numbers) {
            const quantity = numbers.length === 1 && Number.isSafeInteger(item.quantity) && item.quantity > 0
              ? item.quantity : null;
            entries.push({ number, quantity });
          }
          trackingByLine.set(lineId, entries);
        }
      }
      const lineAmounts = lines.map(line => shopifyLineAmounts(line, ord.taxes_included));
      const chargedTotal = lineAmounts.reduce((sum, amounts) => sum + amounts.charged, 0);
      const taxTotal = lineAmounts.reduce((sum, amounts) => sum + amounts.tax, 0);
      const lineWeights = new Map(lines.map((line, index) => [
        String(line.id), chargedTotal > 0 ? lineAmounts[index].charged / chargedTotal : 1 / Math.max(1, lines.length)
      ]));
      const gmvShares = splitMoney(orderTotalPrice, lineAmounts.map(amounts => amounts.charged));
      const subtotalShares = splitMoney(orderSubtotalPrice, lineAmounts.map(amounts => amounts.net));
      const taxShares = splitMoney(orderTotalTax, lineAmounts.map(amounts => taxTotal > 0 ? amounts.tax : amounts.charged));
      const lineRefunds = computeShopifyLineRefunds(ord, lineWeights);

      for (const line of lines) {
        const lineSku = (line.sku || '').trim();
        let matchedProd = resolveLineItemProduct(line, activeProducts);

        const fallbackSku = lineSku || (line.variant_id ? `SKU-${line.variant_id}` : `SKU-${line.product_id || line.id}`);
        if (!matchedProd) {
          matchedProd = {
            id: `prod_${fallbackSku.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
            sku: fallbackSku,
            name: line.title || fallbackSku
          };
        }

        // Guaranteed NOT NULL sku satisfying PostgreSQL not-null constraint
        const finalSku = (matchedProd.sku || fallbackSku || `SKU-${line.id}`).trim() || `SKU-${line.id}`;
        const finalProductId = matchedProd.id || `prod_${finalSku.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
        const finalProductName = matchedProd.name || line.title || finalSku;

        const qty = parseInt(line.quantity, 10) || 1;
        const lineIndex = lines.indexOf(line);
        const lineGmv = gmvShares[lineIndex];
        const lineSubtotal = subtotalShares[lineIndex];
        const lineTax = taxShares[lineIndex];
        const orderRecordId = `SHO_${ord.id}_${line.id}`;

        lineItemRecords.push({
          id: orderRecordId,
          orderName: ord.name || `#${ord.order_number}`,
          dateStr,
          sku: finalSku,
          productId: finalProductId,
          productName: finalProductName,
          paymentMode,
          orderGmv: lineGmv,
          subtotalPrice: lineSubtotal,
          totalTax: lineTax,
          financialStatus: finalFinancialStatus,
          fulfillmentStatus: finalFulfillmentStatus,
          city: ord.shipping_address?.city || '',
          state: ord.shipping_address?.province || '',
          qty,
          lineItemId: String(line.id),
          fulfillmentTracking: Array.isArray(ord.fulfillments) ? JSON.stringify(trackingByLine.get(String(line.id)) || []) : null,
          tags: orderTags,
          cancelledAt: cancelledAtIso,
          cancelReason,
          refundedAmount: lineRefunds.get(String(line.id)) ?? 0
        });
      }
    }

    // High-performance multi-row batch upsert (200 rows per SQL call)
    const nowIso = new Date().toISOString();
    const orderRows = lineItemRecords.map(r => [
      r.id,
      r.orderName,
      r.dateStr,
      r.sku,
      r.productId,
      r.productName,
      r.paymentMode,
      r.orderGmv,
      r.subtotalPrice,
      r.totalTax,
      r.financialStatus,
      r.fulfillmentStatus,
      r.city,
      r.state,
      r.qty,
      r.lineItemId,
      r.fulfillmentTracking,
      r.tags,
      r.cancelledAt,
      r.cancelReason,
      r.refundedAmount,
      cleanTenantId,
      nowIso
    ]);

    await batchUpsertAsync({
      table: 'shopify_orders',
      columns: [
        'id', 'shopify_order_id', 'date', 'sku', 'product_id', 'product_name',
        'payment_gateway', 'total_gmv', 'subtotal_price', 'total_tax',
        'financial_status', 'fulfillment_status', 'customer_city', 'customer_state',
        'quantity', 'line_item_id', 'fulfillment_tracking', 'tags', 'cancelled_at', 'cancel_reason', 'refunded_amount', 'tenant_id', 'created_at'
      ],
      rows: orderRows,
      conflictTarget: 'id',
      updateClauses: [
        'shopify_order_id = EXCLUDED.shopify_order_id',
        'date = EXCLUDED.date',
        'sku = EXCLUDED.sku',
        'product_id = EXCLUDED.product_id',
        'product_name = EXCLUDED.product_name',
        'payment_gateway = EXCLUDED.payment_gateway',
        'total_gmv = EXCLUDED.total_gmv',
        'subtotal_price = EXCLUDED.subtotal_price',
        'total_tax = EXCLUDED.total_tax',
        'financial_status = EXCLUDED.financial_status',
        'fulfillment_status = EXCLUDED.fulfillment_status',
        'customer_city = EXCLUDED.customer_city',
        'customer_state = EXCLUDED.customer_state',
        'quantity = EXCLUDED.quantity',
        'line_item_id = EXCLUDED.line_item_id',
        'fulfillment_tracking = COALESCE(EXCLUDED.fulfillment_tracking, shopify_orders.fulfillment_tracking)',
        'tags = EXCLUDED.tags',
        'cancelled_at = EXCLUDED.cancelled_at',
        'cancel_reason = EXCLUDED.cancel_reason',
        'refunded_amount = EXCLUDED.refunded_amount',
        'tenant_id = EXCLUDED.tenant_id'
      ],
      chunkSize: 200
    });

    liveOrdersIngested = lineItemRecords.length;

    return {
      success: true,
      ordersFetched: allOrdersFetchedCount,
      createdRangeOrders: createdRangeOrderIds.size,
      createdRangeTestOrders: [...createdRangeOrderIds].filter(id => orderMap.get(id)?.test).length,
      ordersIngested: liveOrdersIngested,
      linesUpserted: lineItemRecords.length
    };
  } catch (err) {
    console.error('Shopify live order stream fetch error:', err.message);
    return {
      success: false,
      error: err.message,
      ordersFetched: allOrdersFetchedCount,
      ordersIngested: liveOrdersIngested,
      linesUpserted: 0
    };
  }
}

export const syncShopifyOrders = syncLiveShopifyOrders;

// Shopify's own count of orders created in the range, used to verify a sync read every order.
export async function countShopifyOrders({ tenantId, creds, dateFrom, dateTo }) {
  const { fromIso, toIso } = normalizeShopifyDates(dateFrom, dateTo);
  const url = `https://${creds.storeDomain}/admin/api/2024-01/orders/count.json?status=any&created_at_min=${encodeURIComponent(fromIso)}&created_at_max=${encodeURIComponent(toIso)}`;
  const response = await fetchShopifySyncPage({ tenantId, credentials: creds, url, timeoutMs: 15000 });
  if (!response.ok) throw shopifyReadError('orders', response.status);
  const count = Number((await response.json().catch(() => null))?.count);
  if (!Number.isSafeInteger(count)) throw new Error('Shopify did not return an order count.');
  return count;
}

/**
 * Returns order breakdown (Prepaid vs COD ratio) per product for a date window
 */
export async function getShopifyOrderSummary({ tenantId, startDate, endDate, productId = null } = {}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant ID is required for getShopifyOrderSummary (fail closed)');
  }
  const cleanTenantId = tenantId.trim();
  let sql = 'SELECT * FROM shopify_orders WHERE tenant_id = ?';
  const params = [cleanTenantId];

  if (startDate && startDate !== 'All' && startDate !== 'all' && startDate !== 'undefined' && startDate !== 'null') {
    sql += ' AND date >= ?';
    params.push(startDate);
  }
  if (endDate && endDate !== 'All' && endDate !== 'all' && endDate !== 'undefined' && endDate !== 'null') {
    sql += ' AND date <= ?';
    params.push(endDate);
  }
  if (productId && productId !== 'ALL') {
    sql += ' AND product_id = ?';
    params.push(productId);
  }

  const rows = await queryAllAsync(sql, params);

  let totalOrders = rows.length;
  let codOrders = 0;
  let prepaidOrders = 0;
  let totalGmv = 0;
  let codGmv = 0;
  let prepaidGmv = 0;

  for (const r of rows) {
    const gmv = Number(r.total_gmv) || 0;
    totalGmv += gmv;
    if ((r.payment_gateway || '').toUpperCase() === 'PREPAID') {
      prepaidOrders++;
      prepaidGmv += gmv;
    } else {
      codOrders++;
      codGmv += gmv;
    }
  }

  const prepaidRatio = totalOrders > 0 ? Number(((prepaidOrders / totalOrders) * 100).toFixed(1)) : 0;
  const codRatio = totalOrders > 0 ? Number(((codOrders / totalOrders) * 100).toFixed(1)) : 0;

  return {
    totalOrders,
    codOrders,
    prepaidOrders,
    prepaidRatio,
    codRatio,
    totalGmv: Number(totalGmv.toFixed(2)),
    codGmv: Number(codGmv.toFixed(2)),
    prepaidGmv: Number(prepaidGmv.toFixed(2))
  };
}

/**
 * Idempotent backfill of shopify_orders.quantity and line_item_id from the Shopify Admin API.
 * Only updates rows where quantity IS NULL (already-populated rows are skipped).
 * Uses the full date range covered by the existing DB rows so no data is missed.
 *
 * @returns {{ updated: number, skipped: number, notFound: number, errors: number }}
 */
export async function backfillShopifyQuantities() {
  const activeCreds = getShopifyCredentials();
  if (!activeCreds.storeDomain || !activeCreds.accessToken) {
    return { error: 'Shopify credentials not configured', updated: 0, skipped: 0, notFound: 0, errors: 0 };
  }

  // Find date range of rows that need backfill
  const coverage = await queryOneAsync(
    `SELECT MIN(date) as min_date, MAX(date) as max_date, COUNT(*) as total,
            SUM(CASE WHEN quantity IS NULL THEN 1 ELSE 0 END) as needs_backfill
     FROM shopify_orders`
  );

  const needsBackfill = parseInt(coverage?.needs_backfill, 10) || 0;
  if (needsBackfill === 0) {
    return { updated: 0, skipped: parseInt(coverage?.total, 10) || 0, notFound: 0, errors: 0, message: 'All rows already have quantity — no backfill needed' };
  }

  // Build a map of all existing DB rows that need backfill: id → row
  const nullRows = await queryAllAsync(`SELECT id, shopify_order_id FROM shopify_orders WHERE quantity IS NULL`);
  // Key: `SHO_${ordNumericId}_${lineItemId}` → id stored as `SHO_<ordId>_<lineId>`
  // We need to parse ordId from the stored id to re-fetch the right order.
  const needsMap = new Map(); // shopify_order_id → Set of row ids
  for (const row of nullRows) {
    if (!needsMap.has(row.shopify_order_id)) needsMap.set(row.shopify_order_id, []);
    needsMap.get(row.shopify_order_id).push(row.id);
  }

  // Fetch Shopify orders in date-range chunks (paginated)
  let updated = 0, skipped = 0, notFound = 0, errors = 0;
  const minDate = coverage?.min_date || '2026-08-01';
  const maxDate = coverage?.max_date || new Date().toISOString().split('T')[0];

  const { fromIso, toIso } = normalizeShopifyDates(minDate, maxDate);
  let pageUrl = `https://${activeCreds.storeDomain}/admin/api/2024-01/orders.json?status=any&limit=250&created_at_min=${encodeURIComponent(fromIso)}&created_at_max=${encodeURIComponent(toIso)}`;

  const updates = [];

  while (pageUrl) {
    let resp;
    try {
      resp = await fetch(pageUrl, {
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': activeCreds.accessToken }
      });
    } catch (fetchErr) {
      console.error('Backfill fetch error:', fetchErr.message);
      errors++;
      break;
    }

    if (!resp.ok) {
      console.error('Backfill Shopify API error:', resp.status, await resp.text());
      errors++;
      break;
    }

    const json = await resp.json();
    const orders = json.orders || [];

    for (const ord of orders) {
      for (const line of (ord.line_items || [])) {
        const rowId = `SHO_${ord.id}_${line.id}`;
        const qty = parseInt(line.quantity, 10) || 1;
        const lineItemId = String(line.id);
        updates.push({ rowId, qty, lineItemId });
      }
    }

    // Pagination via Link header
    const linkHeader = resp.headers.get('Link') || '';
    const nextMatch = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
    pageUrl = nextMatch ? nextMatch[1] : null;
  }

  // Execute updates in parallel chunks of 25 for maximum speed
  const chunkSize = 25;
  for (let i = 0; i < updates.length; i += chunkSize) {
    const chunk = updates.slice(i, i + chunkSize);
    await Promise.all(chunk.map(async ({ rowId, qty, lineItemId }) => {
      try {
        const result = await executeAsync(
          `UPDATE shopify_orders SET quantity = ?, line_item_id = ? WHERE id = ? AND quantity IS NULL`,
          [qty, lineItemId, rowId]
        );
        const rowsAffected = result?.rowCount ?? result?.changes ?? 0;
        if (rowsAffected > 0) {
          updated++;
        } else {
          skipped++;
        }
      } catch (updateErr) {
        errors++;
      }
    }));
  }

  // Any rows still null after backfill couldn't be matched
  const stillNull = await queryOneAsync(
    `SELECT COUNT(*) as count FROM shopify_orders WHERE quantity IS NULL`
  );
  notFound = parseInt(stillNull?.count, 10) || 0;

  console.log(`Shopify quantity backfill complete: updated=${updated}, skipped=${skipped}, notFound=${notFound}, errors=${errors}`);
  return { updated, skipped, notFound, errors };
}

/**
 * Direct Shopify Admin API audit helper
 * Independently paginates through direct Shopify Admin API and computes canonical counts
 */
export async function auditDirectShopifyApi({ dateFrom, dateTo } = {}) {
  const creds = getShopifyCredentials();
  if (!creds.storeDomain || !creds.accessToken) {
    throw new Error('Shopify credentials not configured');
  }

  const { fromIso, toIso } = normalizeShopifyDates(dateFrom, dateTo);
  let pageUrl = `https://${creds.storeDomain}/admin/api/2024-01/orders.json?status=any&limit=250&created_at_min=${encodeURIComponent(fromIso)}&created_at_max=${encodeURIComponent(toIso)}`;

  const distinctOrderIds = new Set();
  const sampleOrders = [];
  let lineItemsCount = 0;
  let totalUnits = 0;
  let totalPriceSum = 0;
  let subtotalPriceSum = 0;
  let totalDiscountsSum = 0;
  let totalShippingSum = 0;
  let totalTaxSum = 0;
  let pagesFetched = 0;

  while (pageUrl && pagesFetched < 50) {
    pagesFetched++;
    const resp = await fetch(pageUrl, {
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': creds.accessToken
      }
    });

    if (!resp.ok) {
      throw new Error(`Shopify API error: ${resp.status} ${resp.statusText}`);
    }

    const json = await resp.json();
    const orders = json.orders || [];

    for (const ord of orders) {
      const ordId = String(ord.id);
      distinctOrderIds.add(ordId);

      totalPriceSum += parseFloat(ord.total_price || 0);
      subtotalPriceSum += parseFloat(ord.subtotal_price || 0);
      totalDiscountsSum += parseFloat(ord.total_discounts || 0);
      totalShippingSum += parseFloat(ord.total_shipping_price_set?.shop_money?.amount || ord.shipping_lines?.[0]?.price || 0);
      totalTaxSum += parseFloat(ord.total_tax || 0);

      const items = ord.line_items || [];
      lineItemsCount += items.length;
      for (const item of items) {
        totalUnits += parseInt(item.quantity, 10) || 1;
      }

      if (sampleOrders.length < 5) {
        sampleOrders.push({
          id: ord.id,
          name: ord.name,
          createdAt: ord.created_at,
          totalPrice: ord.total_price,
          subtotalPrice: ord.subtotal_price,
          financialStatus: ord.financial_status
        });
      }
    }

    const linkHeader = resp.headers.get('Link') || '';
    const nextMatch = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
    pageUrl = nextMatch ? nextMatch[1] : null;
  }

  return {
    dateFrom,
    dateTo,
    fromIso,
    toIso,
    pagesFetched,
    distinctOrdersCount: distinctOrderIds.size,
    lineItemsCount,
    totalUnits,
    totalPriceSum: Number(totalPriceSum.toFixed(2)),
    subtotalPriceSum: Number(subtotalPriceSum.toFixed(2)),
    totalDiscountsSum: Number(totalDiscountsSum.toFixed(2)),
    totalShippingSum: Number(totalShippingSum.toFixed(2)),
    totalTaxSum: Number(totalTaxSum.toFixed(2)),
    sampleOrders
  };
}


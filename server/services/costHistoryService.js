import { queryAllAsync, queryOneAsync, executeAsync } from '../db/database.js';

/**
 * Normalizes SKU for consistent case-insensitive lookup
 */
export function normalizeSku(sku) {
  return String(sku || '').trim().toUpperCase();
}

/**
 * Returns all cost history versions for a given SKU or Product ID, ordered chronologically
 */
export async function getCostHistory(skuOrProductId, tenantId) {
  if (!skuOrProductId) return [];
  const normalized = normalizeSku(skuOrProductId);
  const cleanTenant = (tenantId && typeof tenantId === 'string') ? tenantId.trim() : null;

  if (cleanTenant) {
    return await queryAllAsync(
      `SELECT * FROM product_cost_history 
       WHERE tenant_id = ? AND (product_id = ? OR (sku IS NOT NULL AND UPPER(sku) = ?))
       ORDER BY effective_from ASC`,
      [cleanTenant, skuOrProductId, normalized]
    );
  }

  return await queryAllAsync(
    `SELECT * FROM product_cost_history 
     WHERE product_id = ? OR (sku IS NOT NULL AND UPPER(sku) = ?)
     ORDER BY effective_from ASC`,
    [skuOrProductId, normalized]
  );
}

/**
 * Returns all cost history records across all products, indexed by uppercase SKU
 */
export async function getAllCostHistoryGrouped(tenantId) {
  const cleanTenant = (tenantId && typeof tenantId === 'string') ? tenantId.trim() : null;
  const records = cleanTenant
    ? await queryAllAsync(
        `SELECT * FROM product_cost_history WHERE tenant_id = ? ORDER BY effective_from ASC`,
        [cleanTenant]
      )
    : await queryAllAsync(
        `SELECT * FROM product_cost_history ORDER BY effective_from ASC`
      );
  
  const map = new Map();
  for (const r of records) {
    const s = r.sku ? normalizeSku(r.sku) : (r.product_id || 'UNKNOWN');
    if (!map.has(s)) {
      map.set(s, []);
    }
    map.get(s).push({
      ...r,
      landed_cogs: parseFloat(r.landed_cogs),
      sourcing_cost: parseFloat(r.sourcing_cost),
      packaging_cost: r.packaging_cost !== null && r.packaging_cost !== undefined && !isNaN(parseFloat(r.packaging_cost))
        ? parseFloat(r.packaging_cost)
        : null,
      product_gst_slab: r.product_gst_slab !== null && r.product_gst_slab !== undefined && !isNaN(parseFloat(r.product_gst_slab))
        ? parseFloat(r.product_gst_slab)
        : null
    });
  }
  return map;
}

// The version in force now, or the last one that was. A version dated in the future is never used early.
export function currentCostVersion(versions = [], now = Date.now()) {
  const covering = resolveCostVersion(new Date(now), versions);
  if (covering) return covering;
  return versions.filter(version => new Date(version.effective_from).getTime() <= now).at(-1) ?? null;
}

// The products table caches current costs when they are saved, so a scheduled change needs this to start on its date.
export function withCurrentCosts(product, historyMap) {
  const versions = (historyMap.get(normalizeSku(product.sku) || product.id) ?? [])
    .filter(version => !version.product_id || version.product_id === product.id);
  const version = currentCostVersion(versions);
  if (!version) return product;
  const known = (value, fallback) => value == null || Number.isNaN(Number(value)) ? fallback : Number(value);
  return {
    ...product,
    landed_cogs: known(version.landed_cogs, product.landed_cogs),
    packaging_cost: known(version.packaging_cost, product.packaging_cost),
    product_gst_slab: known(version.product_gst_slab, product.product_gst_slab)
  };
}

/**
 * Resolves the applicable cost version for a specific SKU/product and order creation timestamp.
 * 
 * Strict rule:
 * effective_from <= orderCreatedAt AND (effective_to IS NULL OR orderCreatedAt < effective_to)
 * 
 * Returns version object or null if missing (never guesses or falls back silently).
 */
export function resolveCostVersion(orderCreatedAt, costVersions = []) {
  if (!orderCreatedAt || !costVersions || costVersions.length === 0) {
    return null;
  }

  const orderTime = new Date(orderCreatedAt).getTime();
  if (isNaN(orderTime)) {
    return null;
  }

  for (const v of costVersions) {
    const fromTime = new Date(v.effective_from).getTime();
    const toTime = v.effective_to ? new Date(v.effective_to).getTime() : Infinity;

    if (!isNaN(fromTime) && orderTime >= fromTime && orderTime < toTime) {
      return v;
    }
  }

  return null;
}

/**
 * Resolves unified product economics (effective Landed COGS and GST rate) for an order timestamp.
 */
export function resolveProductEconomics(productOrVariant, orderDate, costVersions = []) {
  const v = resolveCostVersion(orderDate, costVersions);
  if (v) {
    const vCogs = v.landed_cogs !== null && v.landed_cogs !== undefined && !isNaN(Number(v.landed_cogs))
      ? Number(v.landed_cogs)
      : null;
    const vGst = v.product_gst_slab !== null && v.product_gst_slab !== undefined && !isNaN(Number(v.product_gst_slab))
      ? Number(v.product_gst_slab)
      : (productOrVariant?.product_gst_slab !== null && productOrVariant?.product_gst_slab !== undefined ? Number(productOrVariant.product_gst_slab) : null);
    const vSrc = v.sourcing_cost !== null && v.sourcing_cost !== undefined && !isNaN(Number(v.sourcing_cost))
      ? Number(v.sourcing_cost)
      : vCogs;

    const vPkg = v.packaging_cost !== null && v.packaging_cost !== undefined && !isNaN(Number(v.packaging_cost))
      ? Number(v.packaging_cost)
      : (productOrVariant?.packaging_cost !== null && productOrVariant?.packaging_cost !== undefined ? Number(productOrVariant.packaging_cost) : null);

    return {
      landedCogs: vCogs,
      packagingCost: vPkg,
      gstRate: vGst,
      sourcingCost: vSrc,
      version: v
    };
  }

  return {
    landedCogs: productOrVariant?.landed_cogs !== null && productOrVariant?.landed_cogs !== undefined ? Number(productOrVariant.landed_cogs) : null,
    packagingCost: productOrVariant?.packaging_cost !== null && productOrVariant?.packaging_cost !== undefined ? Number(productOrVariant.packaging_cost) : null,
    gstRate: productOrVariant?.product_gst_slab !== null && productOrVariant?.product_gst_slab !== undefined ? Number(productOrVariant.product_gst_slab) : null,
    sourcingCost: productOrVariant?.sourcing_cost !== null && productOrVariant?.sourcing_cost !== undefined ? Number(productOrVariant.sourcing_cost) : null,
    version: null
  };
}

/**
 * Previews the impact of adding a cost version (especially useful for backdated changes)
 */
export async function previewCostVersionImpact({ sku, productId, effectiveFrom, effectiveTo = null, tenantId = 'buddhaji' }) {
  const cleanTenant = (tenantId || 'buddhaji').trim();
  const normSku = sku ? normalizeSku(sku) : '';
  const fromIso = new Date(effectiveFrom).toISOString();
  const fromTime = new Date(fromIso).getTime();

  // Fetch existing versions to check for surrounding boundaries and newer versions
  const versions = await queryAllAsync(
    `SELECT * FROM product_cost_history 
     WHERE tenant_id = ? AND (product_id = ? OR (sku IS NOT NULL AND UPPER(sku) = ?))
     ORDER BY effective_from ASC`,
    [cleanTenant, productId, normSku]
  );

  let nextNewerVersion = null;
  for (const v of versions) {
    const vFromTime = new Date(v.effective_from).getTime();
    if (vFromTime > fromTime) {
      nextNewerVersion = v;
      break;
    }
  }

  const calculatedToIso = effectiveTo 
    ? new Date(effectiveTo).toISOString() 
    : (nextNewerVersion ? nextNewerVersion.effective_from : null);

  const toTime = calculatedToIso ? new Date(calculatedToIso).getTime() : Infinity;

  const orders = await queryAllAsync(
    `SELECT * FROM shopify_orders WHERE tenant_id = ? AND (product_id = ? OR (sku IS NOT NULL AND UPPER(sku) = ?))`,
    [cleanTenant, productId, normSku]
  );

  const affectedOrders = orders.filter(o => {
    const ordTime = new Date(o.created_at || o.date).getTime();
    return ordTime >= fromTime && ordTime < toTime;
  });

  const affectedUnits = affectedOrders.reduce((sum, o) => sum + (parseInt(o.units_sold || o.quantity || 1, 10) || 1), 0);
  const dates = affectedOrders.map(o => o.created_at || o.date).filter(Boolean).sort();
  const minDate = dates[0] || null;
  const maxDate = dates[dates.length - 1] || null;

  const isBackdated = fromTime < Date.now() - 60000;
  const hasNewerVersion = Boolean(nextNewerVersion);

  return {
    sku: normSku || (productId || ''),
    productId: productId || null,
    effectiveFrom: fromIso,
    effectiveTo: calculatedToIso,
    isBackdated,
    hasNewerVersion,
    nextNewerVersion: nextNewerVersion ? {
      effectiveFrom: nextNewerVersion.effective_from,
      landedCogs: nextNewerVersion.landed_cogs !== null ? parseFloat(nextNewerVersion.landed_cogs) : null,
      productGstSlab: nextNewerVersion.product_gst_slab !== null ? parseFloat(nextNewerVersion.product_gst_slab) : null
    } : null,
    affectedOrderCount: affectedOrders.length,
    affectedUnits,
    affectedDateRange: affectedOrders.length > 0 ? { minDate, maxDate } : null
  };
}

/**
 * Adds or updates a product economics version with deterministic interval splitting and no overlaps.
 * Supports simultaneous COGS + GST versioning, and auto-inherits existing values on single-field updates.
 */
export async function addCostVersion({
  productId,
  sku,
  landedCogs = null,
  sourcingCost = null,
  productGstSlab = null,
  gstPercent = null,
  packagingCost = null,
  packaging_cost = null,
  effectiveFrom,
  note = '',
  sourceReference = 'MANUAL_BUSINESS_CONFIG',
  tenantId = 'buddhaji'
}) {
  const cleanTenantId = (tenantId || 'buddhaji').trim();
  const normSku = sku ? normalizeSku(sku) : null;

  // Fetch product row
  let prodRow = null;
  if (productId) {
    prodRow = await queryOneAsync('SELECT * FROM products WHERE id = ? AND tenant_id = ?', [productId, cleanTenantId]);
  }
  if (!prodRow && normSku) {
    prodRow = await queryOneAsync('SELECT * FROM products WHERE UPPER(sku) = ? AND tenant_id = ?', [normSku, cleanTenantId]);
  }

  // Fetch existing versions for this canonical product or SKU
  let existingVersions = [];
  if (productId) {
    existingVersions = await queryAllAsync(
      `SELECT * FROM product_cost_history WHERE product_id = ? AND tenant_id = ? ORDER BY effective_from ASC`,
      [productId, cleanTenantId]
    );
  }
  if (existingVersions.length === 0 && normSku) {
    existingVersions = await queryAllAsync(
      `SELECT * FROM product_cost_history WHERE UPPER(sku) = ? AND tenant_id = ? ORDER BY effective_from ASC`,
      [normSku, cleanTenantId]
    );
  }

  const latestVersion = existingVersions.length > 0 ? existingVersions[existingVersions.length - 1] : null;

  // 1. Resolve Landed COGS (inherit if omitted on an existing product)
  let cogs = null;
  if (landedCogs !== undefined && landedCogs !== null && landedCogs !== '') {
    const parsed = parseFloat(landedCogs);
    if (isNaN(parsed) || parsed < 0) {
      throw new Error('Valid landed COGS amount is required (>= 0)');
    }
    cogs = parsed;
  } else if (latestVersion && latestVersion.landed_cogs !== null && !isNaN(parseFloat(latestVersion.landed_cogs))) {
    cogs = parseFloat(latestVersion.landed_cogs);
  } else if (prodRow && prodRow.landed_cogs !== null && !isNaN(parseFloat(prodRow.landed_cogs))) {
    cogs = parseFloat(prodRow.landed_cogs);
  }

  // 2. Resolve GST Rate (inherit if omitted on an existing product)
  let gst = null;
  const rawGst = gstPercent !== undefined && gstPercent !== null && gstPercent !== ''
    ? gstPercent
    : (productGstSlab !== undefined && productGstSlab !== null && productGstSlab !== '' ? productGstSlab : null);

  if (rawGst !== null) {
    const parsed = parseFloat(rawGst);
    if (isNaN(parsed) || parsed < 0 || parsed > 100) {
      throw new Error('GST rate must be between 0% and 100%');
    }
    gst = parsed > 1 ? Number((parsed / 100).toFixed(4)) : parsed;
  } else if (latestVersion && latestVersion.product_gst_slab !== null && !isNaN(parseFloat(latestVersion.product_gst_slab))) {
    gst = parseFloat(latestVersion.product_gst_slab);
  } else if (prodRow && prodRow.product_gst_slab !== null && !isNaN(parseFloat(prodRow.product_gst_slab))) {
    gst = parseFloat(prodRow.product_gst_slab);
  }

  // 3. Resolve Packaging Cost (inherit if omitted on an existing product)
  let pkgCost = null;
  const rawPackagingCost = packagingCost !== undefined && packagingCost !== null && packagingCost !== ''
    ? packagingCost
    : (packaging_cost !== undefined && packaging_cost !== null && packaging_cost !== '' ? packaging_cost : null);

  if (rawPackagingCost !== null) {
    const parsed = parseFloat(rawPackagingCost);
    if (isNaN(parsed) || parsed < 0) {
      throw new Error('Packaging cost must be a non-negative number');
    }
    pkgCost = parsed;
  } else if (latestVersion && latestVersion.packaging_cost !== null && !isNaN(parseFloat(latestVersion.packaging_cost))) {
    pkgCost = parseFloat(latestVersion.packaging_cost);
  } else if (prodRow && prodRow.packaging_cost !== null && !isNaN(parseFloat(prodRow.packaging_cost))) {
    pkgCost = parseFloat(prodRow.packaging_cost);
  }

  // If COGS is still missing (e.g. unconfigured product where only GST or packaging cost was entered)
  if (cogs === null) {
    if ((gst !== null || pkgCost !== null) && (productId || normSku)) {
      // Save GST and/or packaging cost to products table cache without creating a zero-COGS fake version
      if (productId) {
        await executeAsync(
          'UPDATE products SET product_gst_slab = COALESCE(?, product_gst_slab), packaging_cost = COALESCE(?, packaging_cost) WHERE id = ? AND tenant_id = ?',
          [gst, pkgCost, productId, cleanTenantId]
        );
      } else if (normSku) {
        await executeAsync(
          'UPDATE products SET product_gst_slab = COALESCE(?, product_gst_slab), packaging_cost = COALESCE(?, packaging_cost) WHERE UPPER(sku) = ? AND tenant_id = ?',
          [gst, pkgCost, normSku, cleanTenantId]
        );
      }
      return {
        success: true,
        productId: productId || null,
        sku: sku || null,
        landedCogs: null,
        productGstSlab: gst,
        packagingCost: pkgCost,
        requiresAttention: true
      };
    }
    throw new Error('Valid landed COGS amount is required (>= 0)');
  }

  const srcCost = (sourcingCost !== null && !isNaN(parseFloat(sourcingCost)))
    ? parseFloat(sourcingCost)
    : cogs;

  const newFromIso = new Date(effectiveFrom).toISOString();
  const newFromTime = new Date(newFromIso).getTime();
  if (isNaN(newFromTime)) {
    throw new Error('Valid effective_from date/time is required');
  }

  let newToIso = null;
  const exactMatch = existingVersions.find(v => new Date(v.effective_from).getTime() === newFromTime);
  const nowIso = new Date().toISOString();

  if (exactMatch) {
    // Update the exact matching version
    await executeAsync(
      `UPDATE product_cost_history 
       SET landed_cogs = ?, sourcing_cost = ?, product_gst_slab = ?, packaging_cost = ?, note = ?, source_reference = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [cogs, srcCost, gst, pkgCost, note, sourceReference, nowIso, exactMatch.id, cleanTenantId]
    );
  } else {
    // Determine bounds and adjust surrounding versions
    for (const v of existingVersions) {
      const vFromTime = new Date(v.effective_from).getTime();
      const vToTime = v.effective_to ? new Date(v.effective_to).getTime() : Infinity;

      // If new version starts in the middle of this version:
      if (newFromTime > vFromTime && newFromTime < vToTime) {
        // Truncate existing version's end to the new version's start
        await executeAsync(
          `UPDATE product_cost_history 
           SET effective_to = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [newFromIso, nowIso, v.id, cleanTenantId]
        );

        // If the sliced version had a finite end, new version takes that end
        if (v.effective_to) {
          newToIso = v.effective_to;
        }
      } else if (newFromTime < vFromTime && (newToIso === null || new Date(newToIso).getTime() > vFromTime)) {
        // New version ends where the next version begins
        newToIso = v.effective_from;
      }
    }

    // Insert the new version with COGS, GST, and Packaging Cost
    const itemKey = (normSku || productId || 'item').toLowerCase().replace(/[^a-z0-9]/g, '_');
    const versionId = `cost_${itemKey}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    await executeAsync(
      `INSERT INTO product_cost_history 
       (id, product_id, sku, landed_cogs, sourcing_cost, product_gst_slab, packaging_cost, effective_from, effective_to, note, source_reference, tenant_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [versionId, productId || `prod_${itemKey}`, sku || null, cogs, srcCost, gst, pkgCost, newFromIso, newToIso, note, sourceReference, cleanTenantId, nowIso, nowIso]
    );
  }

  // Synchronize products table cache with the exact economics version effective NOW
  const activeVersion = await syncCurrentProductEconomicsCache({
    productId: productId || prodRow?.id,
    sku: sku || prodRow?.sku,
    tenantId: cleanTenantId
  });

  const isCurrentActive = Boolean(
    activeVersion && (
      (exactMatch && activeVersion.id === exactMatch.id) ||
      (!exactMatch && (!newToIso || (new Date(newFromIso).getTime() <= Date.now() && (!newToIso || new Date(newToIso).getTime() > Date.now()))))
    )
  );

  return {
    success: true,
    productId: productId || null,
    sku: sku || null,
    landedCogs: cogs,
    productGstSlab: gst,
    packagingCost: pkgCost,
    effectiveFrom: newFromIso,
    effectiveTo: newToIso,
    isCurrentActive,
    currentActiveRate: activeVersion ? activeVersion.landedCogs : cogs,
    currentActiveGst: activeVersion ? activeVersion.productGstSlab : gst,
    currentActivePackagingCost: activeVersion ? activeVersion.packagingCost : pkgCost
  };
}

/**
 * Synchronizes the products table cache with the exact economics version effective NOW.
 * Guarantees that products.landed_cogs, products.product_gst_slab, and products.packaging_cost
 * always reflect the version covering the current timestamp (or the latest chronological version).
 */
export async function syncCurrentProductEconomicsCache({ productId, sku, tenantId = 'buddhaji' }) {
  const cleanTenantId = (tenantId || 'buddhaji').trim();
  const normSku = sku ? normalizeSku(sku) : null;

  // Retrieve product row
  let prodRow = null;
  if (productId) {
    prodRow = await queryOneAsync('SELECT id, sku, landed_cogs, product_gst_slab, packaging_cost FROM products WHERE id = ? AND tenant_id = ?', [productId, cleanTenantId]);
  }
  if (!prodRow && normSku) {
    prodRow = await queryOneAsync('SELECT id, sku, landed_cogs, product_gst_slab, packaging_cost FROM products WHERE UPPER(sku) = ? AND tenant_id = ?', [normSku, cleanTenantId]);
  }
  if (!prodRow) return null;

  // Fetch all cost versions for this product / SKU ordered by effective_from ASC
  const versions = await queryAllAsync(
    `SELECT * FROM product_cost_history 
     WHERE tenant_id = ? AND (product_id = ? OR (sku IS NOT NULL AND UPPER(sku) = ?))
     ORDER BY effective_from ASC`,
    [cleanTenantId, prodRow.id, normalizeSku(prodRow.sku || sku)]
  );

  if (versions.length === 0) return null;

  const currentVersion = currentCostVersion(versions);

  if (currentVersion) {
    const cogsVal = currentVersion.landed_cogs !== null && currentVersion.landed_cogs !== undefined
      ? parseFloat(currentVersion.landed_cogs)
      : null;
    const srcCostVal = currentVersion.sourcing_cost !== null && currentVersion.sourcing_cost !== undefined
      ? parseFloat(currentVersion.sourcing_cost)
      : cogsVal;
    const gstVal = currentVersion.product_gst_slab !== null && currentVersion.product_gst_slab !== undefined
      ? parseFloat(currentVersion.product_gst_slab)
      : null;
    const pkgCostVal = currentVersion.packaging_cost !== null && currentVersion.packaging_cost !== undefined
      ? parseFloat(currentVersion.packaging_cost)
      : null;

    await executeAsync(
      `UPDATE products 
       SET landed_cogs = ?, sourcing_cost = ?, product_gst_slab = COALESCE(?, product_gst_slab), packaging_cost = ?
       WHERE id = ? AND tenant_id = ?`,
      [cogsVal, srcCostVal, gstVal, pkgCostVal, prodRow.id, cleanTenantId]
    );

    return {
      id: currentVersion.id,
      landedCogs: cogsVal,
      productGstSlab: gstVal,
      packagingCost: pkgCostVal,
      effectiveFrom: currentVersion.effective_from,
      effectiveTo: currentVersion.effective_to
    };
  }

  return null;
}

/**
 * Seeds initial open-ended cost history versions for all active configured products
 */
export async function seedInitialCostHistory(activeProducts = []) {
  const defaultInitialConfigs = [
    { sku: 'S429', cogs: 106, name: 'Mesh Nebulizer' },
    { sku: 'S256', cogs: 248, name: 'Gyro Ball' },
    { sku: 'S533', cogs: 103, name: 'Yoga Pedal Puller' },
    { sku: 'S336', cogs: 128, name: 'Migraine Relief Cap' },
    { sku: 'S561', cogs: 148, name: 'Thigh Exercise Equipment LED' },
    { sku: 'S5000', cogs: 200, name: 'Resistance Tube Kit' },
    { sku: 'S494', cogs: 93, name: 'Eagle Claw / Hand Grip Gripper' },
    { sku: 'S537', cogs: 338, name: 'Mini Body Massage Gun' },
    { sku: 'S107', cogs: 178, name: '12-in-1 Nail Clipper Set' },
    { sku: 'S556', cogs: 718, name: 'Green Hand Massager' }
  ];

  let seededCount = 0;

  for (const item of defaultInitialConfigs) {
    const normSku = normalizeSku(item.sku);
    const existing = await queryOneAsync(
      `SELECT COUNT(*) as count FROM product_cost_history WHERE UPPER(sku) = ?`,
      [normSku]
    );

    if (!existing || parseInt(existing.count, 10) === 0) {
      const prod = activeProducts.find(p => normalizeSku(p.sku) === normSku);
      const prodId = prod ? prod.id : `prod_${normSku.toLowerCase()}`;
      const cogs = prod && prod.landed_cogs != null ? parseFloat(prod.landed_cogs) : item.cogs;

      const versionId = `cost_${normSku.toLowerCase()}_initial_v1`;
      await executeAsync(
        `INSERT INTO product_cost_history 
         (id, product_id, sku, landed_cogs, sourcing_cost, effective_from, effective_to, note, source_reference)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        [
          versionId,
          prodId,
          normSku,
          cogs,
          cogs,
          '1970-01-01T00:00:00.000Z',
          'Initial verified historical baseline (packaging included)',
          'INITIAL_MIGRATION'
        ]
      );
      seededCount++;
    }
  }

  return { seededCount };
}

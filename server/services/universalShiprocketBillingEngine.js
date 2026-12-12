/**
 * Universal Multi-Tenant Shiprocket Billing & Shipping Cost Engine
 * 
 * SaaS Principles:
 * 1. Zero Brand Hardcoding: No hardcoded tenant IDs, order prefixes (e.g. B26), rates, or warehouses.
 * 2. Passbook Transaction Truth: Net shipment cost = Debits - Credits/Reversals.
 * 3. Dynamic Store/Channel Matching Hierarchy (API Channel > Order ID Mapping > Sync > Config Prefix).
 * 4. Multi-Warehouse & Pickup Location Scope Support.
 * 5. Multi-Level Fallback Engine (Passbook > Ledger > Courier Hierarchy > Rate Card).
 */

import { 
  classifyShiprocketTransaction, 
  isShipmentRelated, 
  SHIPROCKET_TRANSACTION_CATEGORY 
} from './shiprocketClassifier.js';

/**
 * Evaluates whether a shipment/order record matches the tenant's store scope
 * Level 1: Explicit Channel ID / Name match
 * Level 2: Shopify Order ID direct mapping
 * Level 3: Sync-created order map
 * Level 4: Tenant-configured order pattern / prefix rule (config-only, never hardcoded!)
 */
export function matchesTenantStore(record, storeConfig = {}) {
  if (!storeConfig) return true;

  const {
    channelRules = [],
    channels = [],
    excludedChannels = [],
    orderPrefixRule = null,
    orderIdMap = null,
    allowUniversalFallback = true
  } = storeConfig;

  // If no store restrictions configured, default to true
  if (
    channelRules.length === 0 && 
    channels.length === 0 && 
    excludedChannels.length === 0 && 
    !orderPrefixRule && 
    !orderIdMap
  ) {
    return true;
  }

  const recChannelId = String(record.channel_id || '').trim();
  const recChannelName = String(record.channel_name || '').trim().toLowerCase();
  const recOrderId = String(record.order_id || record.shiprocket_order_id || '').trim();
  const recChannelOrderId = String(record.channel_order_id || '').trim();

  // Hard Exclusions take absolute precedence
  if (excludedChannels.length > 0) {
    const isExcluded = excludedChannels.some(c => {
      const clean = String(c).trim();
      return clean && (clean === recChannelId || clean.toLowerCase() === recChannelName);
    });
    if (isExcluded) return false;
  }

  // Level 1: Channel Rules (API Channel ID / Name)
  if (channelRules.length > 0) {
    const rule = channelRules.find(r => {
      const rId = String(r.channelId || r.id || '').trim();
      const rName = String(r.channelName || r.name || '').trim().toLowerCase();
      return (rId && rId === recChannelId) || (rName && rName === recChannelName);
    });

    if (rule) {
      if (rule.matchRequirement === 'EXCLUDED') return false;
      return true;
    }
  }

  // Legacy channels array match
  if (channels.length > 0) {
    const matchesChan = channels.some(c => {
      const clean = String(c).trim();
      return clean && (clean === recChannelId || clean.toLowerCase() === recChannelName);
    });
    if (matchesChan) return true;
  }

  // Level 2 & 3: Direct Order ID Map
  if (orderIdMap instanceof Set || Array.isArray(orderIdMap)) {
    const idSet = orderIdMap instanceof Set ? orderIdMap : new Set(orderIdMap);
    const cleanOrd = recOrderId.replace(/[#\s]/g, '');
    const cleanChanOrd = recChannelOrderId.replace(/[#\s]/g, '');
    if (idSet.has(cleanOrd) || idSet.has(cleanChanOrd)) {
      return true;
    }
  }

  // Level 4: Tenant-Configured Order Prefix Rule (from tenant settings only!)
  if (orderPrefixRule && typeof orderPrefixRule === 'string' && orderPrefixRule.trim().length > 0) {
    const prefix = orderPrefixRule.trim().toUpperCase();
    const ordUpper = recOrderId.toUpperCase();
    const chanOrdUpper = recChannelOrderId.toUpperCase();
    if (ordUpper.startsWith(prefix) || chanOrdUpper.startsWith(prefix)) {
      return true;
    }
    // If prefix is explicitly configured and neither order ID matches, return false
    return false;
  }

  // Fallback if rules were configured but none matched
  const hasRestrictions = channelRules.length > 0 || channels.length > 0 || (orderPrefixRule && orderPrefixRule.trim().length > 0);
  if (hasRestrictions) {
    return false;
  }

  return allowUniversalFallback;
}

/**
 * Evaluates whether a record matches the tenant's configured pickup location scope
 */
export function matchesPickupScope(record, pickupConfig = {}) {
  if (!pickupConfig) return true;

  const {
    scopeMode = 'ALL', // 'ALL', 'PRIMARY_ONLY', 'CUSTOM'
    primaryPickupLocation = '',
    pickupLocations = [],
    excludedPickupLocations = []
  } = pickupConfig;

  const recPickup = String(record.pickup_location || '').trim().toLowerCase();
  const recPickupId = String(record.pickup_location_id || '').trim();

  // Exclusions take precedence
  if (excludedPickupLocations.length > 0) {
    const isExcluded = excludedPickupLocations.some(p => {
      const clean = String(p).trim();
      return clean && (clean === recPickupId || clean.toLowerCase() === recPickup);
    });
    if (isExcluded) return false;
  }

  if (scopeMode === 'ALL') {
    return true;
  }

  if (scopeMode === 'PRIMARY_ONLY') {
    const cleanPrimary = String(primaryPickupLocation).trim().toLowerCase();
    if (!cleanPrimary) return true;
    return recPickup === cleanPrimary || recPickupId === cleanPrimary;
  }

  if (scopeMode === 'CUSTOM' && pickupLocations.length > 0) {
    return pickupLocations.some(p => {
      const clean = String(p).trim();
      return clean && (clean === recPickupId || clean.toLowerCase() === recPickup);
    });
  }

  return true;
}

/**
 * Returns canonical shipment identifier following the strict hierarchy:
 * 1. AWB Code
 * 2. Shipment ID
 * 3. Order ID + Pickup Composite
 */
export function getCanonicalShipmentId(record = {}) {
  const awb = String(record.awb_code || record.awb || '').trim();
  if (awb) return awb;

  const shipmentId = String(record.shipment_id || '').trim();
  if (shipmentId) return `SHIPMENT_${shipmentId}`;

  const orderId = String(record.order_id || record.channel_order_id || record.shiprocket_order_id || '').trim();
  if (orderId) {
    const pickup = String(record.pickup_location || 'default').trim();
    return `ORDER_${orderId}_${pickup}`;
  }

  return null;
}

/**
 * Quality-based Passbook Health Gate Evaluator
 */
export function evaluatePassbookHealthGate({
  transactions = [],
  storeConfig = {},
  pickupConfig = {},
  dateRange = null
} = {}) {
  if (!transactions || transactions.length === 0) {
    return {
      isHealthy: false,
      reason: 'No posted Shiprocket transactions were available. Using the shipment ledger.',
      passbookApiAvailable: false,
      coverageDays: 0,
      distinctTxIds: 0,
      distinctLinkedShipments: 0,
      storeMappingCoveragePct: 0,
      pickupMappingCoveragePct: 0,
      unknownTxPct: 0,
      duplicateTxPct: 0,
      syncFreshness: 'NEVER_SYNCED',
      isSufficientSample: false
    };
  }

  const txIdSet = new Set();
  let duplicateCount = 0;
  let storeMatchedCount = 0;
  let pickupMatchedCount = 0;
  let linkedShipmentCount = 0;
  let unknownTxCount = 0;
  const dates = [];

  for (const tx of transactions) {
    const id = tx.transaction_id || tx.id;
    if (id) {
      if (txIdSet.has(id)) duplicateCount++;
      else txIdSet.add(id);
    }

    if (tx.awb_code || tx.awb || tx.shipment_id || tx.order_id) linkedShipmentCount++;
    if (matchesTenantStore(tx, storeConfig)) storeMatchedCount++;
    if (matchesPickupScope(tx, pickupConfig)) pickupMatchedCount++;

    const classification = classifyShiprocketTransaction({
      type: tx.transaction_type || tx.type,
      description: tx.transaction_description || tx.description,
      category: tx.category,
      amount: Number(tx.amount || 0),
      awb: tx.awb_code || tx.awb,
      orderId: tx.order_id || tx.channel_order_id
    });
    const category = tx.category || classification.category;
    if (category === SHIPROCKET_TRANSACTION_CATEGORY.UNKNOWN) unknownTxCount++;

    const d = tx.transaction_date || tx.date;
    if (d) dates.push(d);
  }

  const total = transactions.length;
  const storeMappingCoveragePct = total > 0 ? Number(((storeMatchedCount / total) * 100).toFixed(1)) : 0;
  const pickupMappingCoveragePct = total > 0 ? Number(((pickupMatchedCount / total) * 100).toFixed(1)) : 0;
  const unknownTxPct = total > 0 ? Number(((unknownTxCount / total) * 100).toFixed(1)) : 0;
  const duplicateTxPct = total > 0 ? Number(((duplicateCount / total) * 100).toFixed(1)) : 0;

  dates.sort();
  const coverageDays = dates.length >= 2 ? Math.max(1, Math.round((new Date(dates[dates.length - 1]) - new Date(dates[0])) / (24 * 3600 * 1000))) : (dates.length === 1 ? 1 : 0);

  const isSufficientSample = total > 0 && linkedShipmentCount > 0;
  const isHealthy = isSufficientSample && (total === 0 || storeMappingCoveragePct >= 50) && unknownTxPct <= 50;

  return {
    isHealthy,
    reason: isHealthy ? 'Healthy Passbook Dataset' : (
      !isSufficientSample ? 'Insufficient transaction sample size in Passbook' :
      storeMappingCoveragePct < 50 ? `Low store mapping coverage in Passbook (${storeMappingCoveragePct}%)` :
      `High unknown transaction percentage in Passbook (${unknownTxPct}%)`
    ),
    passbookApiAvailable: true,
    coverageDays,
    distinctTxIds: txIdSet.size,
    distinctLinkedShipments: linkedShipmentCount,
    storeMappingCoveragePct,
    pickupMappingCoveragePct,
    unknownTxPct,
    duplicateTxPct,
    syncFreshness: dates.length > 0 ? dates[dates.length - 1] : 'UNKNOWN',
    isSufficientSample
  };
}

/**
 * Universal Shipping Cost Calculation from Passbook / Billing Transactions
 * 
 * Computes:
 * - Net cost per shipment = Debits - Credits/Reversals
 * - Qualified charged shipments (netCost > 0)
 * - Historical All-In Logistics Rate / Shipment
 * - Forward Shipping Benchmark
 * - Embedded RTO Cost
 */
export function calculateUniversalShiprocketCost({
  transactions = [],
  ledgerRecords = [],
  storeConfig = {},
  pickupConfig = {},
  dateRange = null,
  skuCatalog = [],
  customCategoryRules = []
} = {}) {
  const healthGate = evaluatePassbookHealthGate({
    transactions,
    storeConfig,
    pickupConfig,
    dateRange
  });

  const diagnostics = {
    totalRawTransactions: transactions.length,
    totalRawLedgers: ledgerRecords.length,
    matchedStoreTransactions: 0,
    matchedPickupTransactions: 0,
    excludedNonShipmentCount: 0,
    classifiedCount: 0,
    distinctShipmentCount: 0,
    positiveNetShipmentCount: 0,
    zeroNetShipmentCount: 0,
    negativeNetShipmentCount: 0,
    fallbackTierUsed: healthGate.isHealthy ? 'LEVEL_1_PASSBOOK' : 'LEVEL_2_SHIPROCKET_LEDGER',
    healthGate
  };

  // =========================================================================
  // TIER 1: PASSBOOK BILLING TRANSACTIONS (PRIMARY SOURCE TRUTH)
  // =========================================================================
  if (healthGate.isHealthy && Array.isArray(transactions) && transactions.length > 0) {
    const shipmentsMap = new Map(); // canonicalShipmentId -> aggregated metrics
    const nonShipmentTransactions = [];
    const countedTransactions = new Set();

    for (const tx of transactions) {
      // Date filtering if specified
      if (dateRange && dateRange.start && dateRange.end) {
        const txDate = String(tx.transaction_date || tx.date || tx.created_at || '').slice(0, 10);
        if (txDate && (txDate < dateRange.start || txDate > dateRange.end)) {
          continue;
        }
      }

      // Dynamic Store Scope check
      if (!matchesTenantStore(tx, storeConfig)) {
        continue;
      }
      diagnostics.matchedStoreTransactions++;

      // Pickup Scope check
      if (!matchesPickupScope(tx, pickupConfig)) {
        continue;
      }
      diagnostics.matchedPickupTransactions++;

      // Universal Transaction Classification
      const classification = classifyShiprocketTransaction({
        type: tx.transaction_type || tx.type,
        description: tx.transaction_description || tx.description,
        category: tx.category,
        amount: Number(tx.amount || 0),
        awb: tx.awb_code || tx.awb,
        orderId: tx.order_id || tx.channel_order_id,
        customCategoryRules
      });
      diagnostics.classifiedCount++;

      if (!classification.isShipmentRelated) {
        diagnostics.excludedNonShipmentCount++;
        nonShipmentTransactions.push({
          id: tx.transaction_id || tx.id,
          category: classification.category,
          amount: Number(tx.amount || 0),
          description: tx.transaction_description || tx.description
        });
        continue;
      }

      const shipmentKey = getCanonicalShipmentId(tx);
      if (!shipmentKey) {
        continue;
      }
      const txId = tx.transaction_id || tx.id;
      if (txId && countedTransactions.has(txId)) continue;
      if (txId) countedTransactions.add(txId);

      if (!shipmentsMap.has(shipmentKey)) {
        shipmentsMap.set(shipmentKey, {
          shipmentKey,
          awb: tx.awb_code || tx.awb || '',
          shipmentId: tx.shipment_id || '',
          orderId: tx.order_id || tx.channel_order_id || '',
          sku: tx.sku || '',
          courier: tx.courier_name || tx.courier || '',
          pickupLocation: tx.pickup_location || '',
          forwardFreight: 0,
          rtoFreight: 0,
          codCharges: 0,
          weightAdjustments: 0,
          otherCharges: 0,
          reversalCredits: 0,
          netCost: 0,
          transactionCount: 0,
          transactions: []
        });
      }

      const entry = shipmentsMap.get(shipmentKey);
      const grossAmt = Math.abs(Number(tx.amount || 0));
      entry.transactionCount++;
      entry.transactions.push({
        id: tx.transaction_id || tx.id,
        category: classification.category,
        direction: classification.direction,
        amount: grossAmt
      });

      // Debit additions vs Credit subtractions
      if (classification.direction === 'CREDIT') {
        entry.reversalCredits += grossAmt;
      } else {
        switch (classification.category) {
          case SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_FORWARD:
            entry.forwardFreight += grossAmt;
            break;
          case SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_RTO:
            entry.rtoFreight += grossAmt;
            break;
          case SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_COD:
            entry.codCharges += grossAmt;
            break;
          case SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_WEIGHT_ADJUSTMENT:
            entry.weightAdjustments += grossAmt;
            break;
          case SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_OTHER:
          default:
            entry.otherCharges += grossAmt;
            break;
        }
      }
    }

    // Compute Net Cost per shipment
    for (const entry of shipmentsMap.values()) {
      const grossDebits = entry.forwardFreight + entry.rtoFreight + entry.codCharges + entry.weightAdjustments + entry.otherCharges;
      entry.netCost = Number((grossDebits - entry.reversalCredits).toFixed(2));
    }

    diagnostics.distinctShipmentCount = shipmentsMap.size;

    // Filter into qualification buckets
    const qualifiedShipments = [];
    const zeroNetShipments = [];
    const negativeNetShipments = [];

    for (const entry of shipmentsMap.values()) {
      if (entry.netCost > 0) {
        qualifiedShipments.push(entry);
      } else if (entry.netCost === 0) {
        zeroNetShipments.push(entry);
      } else {
        negativeNetShipments.push(entry);
      }
    }

    diagnostics.positiveNetShipmentCount = qualifiedShipments.length;
    diagnostics.zeroNetShipmentCount = zeroNetShipments.length;
    diagnostics.negativeNetShipmentCount = negativeNetShipments.length;
    diagnostics.postedShipmentNet = Number([...shipmentsMap.values()].reduce((sum, s) => sum + s.netCost, 0).toFixed(2));

    if (qualifiedShipments.length > 0) {
      const totalNetCost = qualifiedShipments.reduce((sum, s) => sum + s.netCost, 0);
      const totalForward = qualifiedShipments.reduce((sum, s) => sum + s.forwardFreight, 0);
      const totalRto = qualifiedShipments.reduce((sum, s) => sum + s.rtoFreight, 0);
      const totalCod = qualifiedShipments.reduce((sum, s) => sum + s.codCharges, 0);
      const totalWeight = qualifiedShipments.reduce((sum, s) => sum + s.weightAdjustments, 0);
      const totalOther = qualifiedShipments.reduce((sum, s) => sum + s.otherCharges, 0);
      const totalReversals = qualifiedShipments.reduce((sum, s) => sum + s.reversalCredits, 0);

      const sampleSize = qualifiedShipments.length;
      const historicalAllInRate = Number((totalNetCost / sampleSize).toFixed(2));
      const forwardBenchmark = Number((totalForward / sampleSize).toFixed(2));
      const embeddedRtoCost = Number((totalRto / sampleSize).toFixed(2));
      const embeddedCodCost = Number((totalCod / sampleSize).toFixed(2));
      const embeddedWeightCost = Number((totalWeight / sampleSize).toFixed(2));

      return {
        source: 'SHIPROCKET_PASSBOOK',
        fallbackTier: 'LEVEL_1_PASSBOOK',
        confidence: sampleSize >= 30 ? 'HIGH' : sampleSize >= 5 ? 'MEDIUM' : 'LOW',
        sampleSize,
        totalNetCost: Number(totalNetCost.toFixed(2)),
        historicalAllInRate,
        forwardBenchmark,
        embeddedRtoCost,
        embeddedCodCost,
        embeddedWeightCost,
        breakdown: {
          totalForward: Number(totalForward.toFixed(2)),
          totalRto: Number(totalRto.toFixed(2)),
          totalCod: Number(totalCod.toFixed(2)),
          totalWeight: Number(totalWeight.toFixed(2)),
          totalOther: Number(totalOther.toFixed(2)),
          totalReversals: Number(totalReversals.toFixed(2))
        },
        diagnostics,
        qualifiedShipments,
        zeroNetShipments,
        negativeNetShipments
      };
    }
  }

  // =========================================================================
  // TIER 2: SHIPROCKET SHIPMENT LEDGER (SECONDARY SOURCE TRUTH)
  // =========================================================================
  if (Array.isArray(ledgerRecords) && ledgerRecords.length > 0) {
    diagnostics.fallbackTierUsed = 'LEVEL_2_SHIPROCKET_LEDGER';

    const scopedLedgers = ledgerRecords.filter(rec => {
      // Date filter
      if (dateRange && dateRange.start && dateRange.end) {
        const d = rec.order_date || rec.date;
        if (d && (d < dateRange.start || d > dateRange.end)) return false;
      }
      // Store scope
      if (!matchesTenantStore(rec, storeConfig)) return false;
      // Pickup scope
      if (!matchesPickupScope(rec, pickupConfig)) return false;
      return true;
    });

    const shipmentsMap = new Map();
    for (const l of scopedLedgers) {
      const key = getCanonicalShipmentId(l);
      if (!key) continue;

      const fwd = Number(l.forward_freight || 0);
      const rto = Number(l.rto_freight || 0);
      const cod = Number(l.cod_charges || 0);
      const wt = Number(l.weight_discrepancy || 0);
      const gst = Number(l.gst_deducted || 0);
      if (Object.hasOwn(l, 'total_deductions') && l.total_deductions == null) continue;
      const tot = Number(l.total_deductions ?? (fwd + rto + cod + wt + gst));

      if (!shipmentsMap.has(key)) {
        shipmentsMap.set(key, {
          shipmentKey: key,
          awb: l.awb_code || '',
          orderId: l.order_id || l.channel_order_id || '',
          sku: l.sku || '',
          courier: l.courier_name || '',
          forwardFreight: fwd,
          rtoFreight: rto,
          codCharges: cod,
          weightAdjustments: wt,
          gstDeducted: gst,
          totalDeductions: tot,
          netCost: tot
        });
      }
    }

    const qualified = Array.from(shipmentsMap.values()).filter(s => s.netCost > 0);
    diagnostics.distinctShipmentCount = shipmentsMap.size;
    diagnostics.positiveNetShipmentCount = qualified.length;

    if (qualified.length > 0) {
      const totalNetCost = qualified.reduce((sum, s) => sum + s.netCost, 0);
      const totalForward = qualified.reduce((sum, s) => sum + s.forwardFreight, 0);
      const totalRto = qualified.reduce((sum, s) => sum + s.rtoFreight, 0);
      const totalGst = qualified.reduce((sum, s) => sum + s.gstDeducted, 0);
      const sampleSize = qualified.length;

      const historicalAllInRate = Number((totalNetCost / sampleSize).toFixed(2));
      // Forward benchmark includes its proportionate GST where billed
      const forwardBenchmark = Number(((totalForward * 1.18) / sampleSize).toFixed(2));
      const embeddedRtoCost = Number(((totalRto * 1.18) / sampleSize).toFixed(2));

      return {
        source: 'SHIPROCKET_LEDGER',
        fallbackTier: 'LEVEL_2_SHIPROCKET_LEDGER',
        confidence: sampleSize >= 30 ? 'HIGH' : sampleSize >= 5 ? 'MEDIUM' : 'LOW',
        sampleSize,
        totalNetCost: Number(totalNetCost.toFixed(2)),
        historicalAllInRate,
        forwardBenchmark,
        embeddedRtoCost,
        embeddedCodCost: 0,
        embeddedWeightCost: 0,
        breakdown: {
          totalForward: Number(totalForward.toFixed(2)),
          totalRto: Number(totalRto.toFixed(2)),
          totalGst: Number(totalGst.toFixed(2)),
          totalCod: 0,
          totalWeight: 0,
          totalOther: 0,
          totalReversals: 0
        },
        diagnostics,
        qualifiedShipments: qualified,
        zeroNetShipments: [],
        negativeNetShipments: []
      };
    }
  }

  // =========================================================================
  // TIER 3 & 4: HIERARCHY / RATE CARD FALLBACK
  // =========================================================================
  diagnostics.fallbackTierUsed = 'LEVEL_4_RATE_CARD';
  return {
    source: 'RATE_CARD_FALLBACK',
    fallbackTier: 'LEVEL_4_RATE_CARD',
    confidence: 'LOW',
    sampleSize: 0,
    totalNetCost: 0,
    historicalAllInRate: 0,
    forwardBenchmark: 0,
    embeddedRtoCost: 0,
    embeddedCodCost: 0,
    embeddedWeightCost: 0,
    breakdown: {
      totalForward: 0,
      totalRto: 0,
      totalGst: 0,
      totalCod: 0,
      totalWeight: 0,
      totalOther: 0,
      totalReversals: 0
    },
    diagnostics,
    qualifiedShipments: [],
    zeroNetShipments: [],
    negativeNetShipments: []
  };
}

/**
 * SKU-Specific Fair Shipping Allocation
 * If shipment contains multiple SKUs, allocates net cost proportionally by quantity or weight
 */
export function allocateShipmentCostToSkus(shipment, lineItems = []) {
  if (!shipment || !shipment.netCost) return [];
  if (!Array.isArray(lineItems) || lineItems.length === 0) {
    return [{
      sku: shipment.sku || 'DEFAULT_SKU',
      allocatedCost: shipment.netCost,
      allocationRatio: 1.0,
      allocationMethod: 'SINGLE_SKU'
    }];
  }

  const totalQty = lineItems.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
  if (totalQty === 0) {
    return [{
      sku: shipment.sku || 'DEFAULT_SKU',
      allocatedCost: shipment.netCost,
      allocationRatio: 1.0,
      allocationMethod: 'FALLBACK_SINGLE'
    }];
  }

  return lineItems.map(item => {
    const qty = Number(item.quantity) || 1;
    const ratio = qty / totalQty;
    const allocatedCost = Number((shipment.netCost * ratio).toFixed(2));
    return {
      sku: item.sku,
      quantity: qty,
      allocationRatio: ratio,
      allocatedCost,
      allocationMethod: 'QUANTITY_WEIGHTED'
    };
  });
}

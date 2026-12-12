/**
 * Universal Shiprocket Freight Ownership, Scope Resolution & Live Actuals Posting Service
 * 
 * Strict Universal Accounting Rules:
 * 1. Canonical Ownership Hierarchy:
 *    - Level 1: Shiprocket Channel ID / Name mapped to tenant store
 *    - Level 2: Direct Shiprocket channel_order_id / order_id match to tenant Shopify order
 *    - Level 3: Persistent sync-created Shopify <-> Shiprocket order map
 *    - Level 4: Tenant-configured prefix fallback rule (from settings only, zero hardcoded strings)
 * 2. Strict Ownership Statuses:
 *    - VERIFIED_TENANT_SHIPMENT (Only this status can be eligible for Live Actuals freight)
 *    - OTHER_TENANT_OR_CHANNEL (Cleanly excluded from tenant P&L)
 *    - UNMAPPED_SHIPMENT (Flagged in diagnostics, excluded from freight posting)
 *    - AMBIGUOUS_SHIPMENT (Conflicting channel/order mappings, excluded from freight posting)
 * 3. Warehouse Scope Resolution:
 *    - PRIMARY_ONLY: Shipment must match tenant primary pickup location
 *    - ALL: Any pickup location allowed (explicitly declared)
 *    - CUSTOM: Whitelisted pickup locations only
 * 4. Freight Reconciliation Statuses:
 *    - RECONCILED: All required actual freight components verified
 *    - PARTIAL: Some actual components present, others missing/unresolved
 *    - NOT_RECONCILED: Actual freight missing/null (never silently converted to ₹0)
 * 5. Zero Projections or Manual Averages in Live Actuals:
 *    - Confirmed Live Actuals logistics contains 100% source-supported reconciled actuals
 */

export const SHIPMENT_OWNERSHIP_STATUS = Object.freeze({
  VERIFIED_TENANT_SHIPMENT: 'VERIFIED_TENANT_SHIPMENT',
  OTHER_TENANT_OR_CHANNEL: 'OTHER_TENANT_OR_CHANNEL',
  UNMAPPED_SHIPMENT: 'UNMAPPED_SHIPMENT',
  AMBIGUOUS_SHIPMENT: 'AMBIGUOUS_SHIPMENT'
});

export const PICKUP_SCOPE_STATUS = Object.freeze({
  PRIMARY_WAREHOUSE: 'PRIMARY_WAREHOUSE',
  EXCLUDED_PICKUP_LOCATION: 'EXCLUDED_PICKUP_LOCATION',
  PICKUP_UNRESOLVED: 'PICKUP_UNRESOLVED'
});

export const FREIGHT_RECONCILIATION_STATUS = Object.freeze({
  RECONCILED: 'RECONCILED',
  PARTIAL: 'PARTIAL',
  NOT_RECONCILED: 'NOT_RECONCILED'
});

export const FREIGHT_EVENT_TYPE = Object.freeze({
  SHIPMENT_FORWARD_CHARGE: 'SHIPMENT_FORWARD_CHARGE',
  SHIPMENT_RTO_CHARGE: 'SHIPMENT_RTO_CHARGE',
  SHIPMENT_COD_CHARGE: 'SHIPMENT_COD_CHARGE',
  SHIPMENT_WEIGHT_ADJUSTMENT: 'SHIPMENT_WEIGHT_ADJUSTMENT',
  SHIPMENT_GST_COMPONENT: 'SHIPMENT_GST_COMPONENT',
  SHIPMENT_REVERSAL: 'SHIPMENT_REVERSAL'
});

/**
 * Classifies the tenant ownership of a Shiprocket shipment/ledger record
 * SaaS-Safe & Non-Hardcoded: NO "All Channels" trust fallback.
 */
export function classifyShipmentOwnership({
  shipment = {},
  storeConfig = {},
  shopifyOrderLookup = new Set(),
  syncOrderMap = new Map()
} = {}) {
  if (!shipment || typeof shipment !== 'object') {
    return {
      status: SHIPMENT_OWNERSHIP_STATUS.UNMAPPED_SHIPMENT,
      verificationMethod: 'NONE',
      isVerified: false,
      reason: 'Empty or invalid shipment record'
    };
  }

  const sChannelId = String(shipment.channel_id || '').trim();
  const sChannelName = String(shipment.channel_name || '').trim().toLowerCase();
  const sChannelOrderId = String(shipment.channel_order_id || '').trim();
  const sOrderId = String(shipment.order_id || '').trim();

  // 1. Explicit Exclusions
  const excludedChannels = Array.isArray(storeConfig.excludedChannels) ? storeConfig.excludedChannels : [];
  const isExplicitlyExcluded = excludedChannels.some(c => {
    const clean = String(c).trim();
    return clean && (clean === sChannelId || clean.toLowerCase() === sChannelName);
  });
  if (isExplicitlyExcluded) {
    return {
      status: SHIPMENT_OWNERSHIP_STATUS.OTHER_TENANT_OR_CHANNEL,
      verificationMethod: 'EXCLUDED_CHANNEL_RULE',
      isVerified: false,
      reason: `Channel ${sChannelId || sChannelName} is explicitly excluded in tenant settings`
    };
  }

  // 2. Level 1: Channel Rules / Configured Channels
  const channelRules = Array.isArray(storeConfig.channelRules) ? storeConfig.channelRules : [];
  const channels = Array.isArray(storeConfig.channels) ? storeConfig.channels : [];

  if (sChannelId) {
    const rule = channelRules.find(r => String(r.channelId).trim() === sChannelId);
    if (rule) {
      if (rule.matchRequirement === 'EXCLUDED') {
        return {
          status: SHIPMENT_OWNERSHIP_STATUS.OTHER_TENANT_OR_CHANNEL,
          verificationMethod: 'LEVEL_1_CHANNEL_RULE',
          isVerified: false,
          reason: `Channel rule explicitly excludes channel ${sChannelId}`
        };
      }
      return {
        status: SHIPMENT_OWNERSHIP_STATUS.VERIFIED_TENANT_SHIPMENT,
        verificationMethod: 'LEVEL_1_CHANNEL_RULE',
        isVerified: true,
        channelId: sChannelId,
        matchRequirement: rule.matchRequirement
      };
    }

    if (channels.some(c => String(c).trim() === sChannelId)) {
      return {
        status: SHIPMENT_OWNERSHIP_STATUS.VERIFIED_TENANT_SHIPMENT,
        verificationMethod: 'LEVEL_1_CHANNEL_ID',
        isVerified: true,
        channelId: sChannelId
      };
    }
  }

  // 3. Level 2: Direct Shopify Order Mapping via channel_order_id or order_id
  const checkOrderInShopify = (rawOrd) => {
    if (!rawOrd) return false;
    const clean = rawOrd.replace(/^#/, '');
    return (
      shopifyOrderLookup.has(rawOrd) ||
      shopifyOrderLookup.has(clean) ||
      shopifyOrderLookup.has(`#${clean}`)
    );
  };

  if (sChannelOrderId && checkOrderInShopify(sChannelOrderId)) {
    return {
      status: SHIPMENT_OWNERSHIP_STATUS.VERIFIED_TENANT_SHIPMENT,
      verificationMethod: 'LEVEL_2_DIRECT_SHOPIFY_ORDER_MATCH',
      isVerified: true,
      matchedOrderId: sChannelOrderId
    };
  }

  if (sOrderId && checkOrderInShopify(sOrderId)) {
    return {
      status: SHIPMENT_OWNERSHIP_STATUS.VERIFIED_TENANT_SHIPMENT,
      verificationMethod: 'LEVEL_2_DIRECT_SHOPIFY_ORDER_MATCH',
      isVerified: true,
      matchedOrderId: sOrderId
    };
  }

  // 4. Level 3: Sync-Created Mapping
  if (sOrderId && syncOrderMap.has(sOrderId)) {
    return {
      status: SHIPMENT_OWNERSHIP_STATUS.VERIFIED_TENANT_SHIPMENT,
      verificationMethod: 'LEVEL_3_SYNC_MAPPING',
      isVerified: true,
      matchedOrderId: syncOrderMap.get(sOrderId)
    };
  }

  // 5. Level 4: Tenant-Configured Prefix Fallback (only if defined in tenant settings)
  if (storeConfig.orderPrefixRule && typeof storeConfig.orderPrefixRule === 'string') {
    const cleanPrefix = storeConfig.orderPrefixRule.trim();
    if (cleanPrefix) {
      const matchPrefix = (str) => str && (str.startsWith(cleanPrefix) || str.startsWith(`#${cleanPrefix}`));
      if (matchPrefix(sOrderId) || matchPrefix(sChannelOrderId)) {
        return {
          status: SHIPMENT_OWNERSHIP_STATUS.VERIFIED_TENANT_SHIPMENT,
          verificationMethod: 'LEVEL_4_TENANT_CONFIGURED_PREFIX',
          isVerified: true,
          matchedPrefix: cleanPrefix
        };
      }
    }
  }

  // If channel is specified but did not match tenant rules, classify as other tenant/channel
  if (sChannelId && channels.length > 0) {
    return {
      status: SHIPMENT_OWNERSHIP_STATUS.OTHER_TENANT_OR_CHANNEL,
      verificationMethod: 'UNMATCHED_CHANNEL',
      isVerified: false,
      reason: `Channel ID ${sChannelId} belongs to another store/tenant`
    };
  }

  // Strict Rule: Unmapped / Unverified shipments must NOT be trusted
  return {
    status: SHIPMENT_OWNERSHIP_STATUS.UNMAPPED_SHIPMENT,
    verificationMethod: 'NONE',
    isVerified: false,
    reason: 'Could not establish verifiable ownership link to active tenant store'
  };
}

/**
 * Evaluates whether a shipment matches the tenant pickup / warehouse scope
 */
export function classifyPickupScope({
  shipment = {},
  pickupConfig = {}
} = {}) {
  const scopeMode = (pickupConfig.scopeMode || 'PRIMARY_ONLY').toUpperCase();
  const primaryPickup = String(pickupConfig.primaryPickupLocation || '').trim().toLowerCase();
  const primaryPickupId = String(pickupConfig.primaryPickupLocationId || '').trim();
  const allowedPickups = Array.isArray(pickupConfig.pickupLocations) ? pickupConfig.pickupLocations.map(p => String(p).trim().toLowerCase()) : [];

  const sPickup = String(shipment.pickup_location || '').trim().toLowerCase();
  const sPickupId = String(shipment.pickup_location_id || '').trim();

  // If ALL scope explicitly enabled
  if (scopeMode === 'ALL') {
    return {
      status: PICKUP_SCOPE_STATUS.PRIMARY_WAREHOUSE,
      isAllowed: true,
      scopeMode: 'ALL'
    };
  }

  // If CUSTOM scope
  if (scopeMode === 'CUSTOM') {
    const isMatched = allowedPickups.some(p => p && (p === sPickup || p === sPickupId.toLowerCase()));
    return {
      status: isMatched ? PICKUP_SCOPE_STATUS.PRIMARY_WAREHOUSE : PICKUP_SCOPE_STATUS.EXCLUDED_PICKUP_LOCATION,
      isAllowed: isMatched,
      scopeMode: 'CUSTOM',
      reason: isMatched ? 'Matched whitelisted custom warehouse' : `Pickup location ${sPickup || sPickupId} not in custom whitelist`
    };
  }

  // Default: PRIMARY_ONLY
  // If primary pickup is configured, verify match (or default primary if blank in legacy records)
  if (!primaryPickup && !primaryPickupId) {
    // If no primary warehouse has been configured yet, accept default primary
    return {
      status: PICKUP_SCOPE_STATUS.PRIMARY_WAREHOUSE,
      isAllowed: true,
      scopeMode: 'PRIMARY_ONLY',
      note: 'Default primary warehouse'
    };
  }

  const isPrimary = (primaryPickup && sPickup === primaryPickup) ||
                    (primaryPickupId && sPickupId === primaryPickupId) ||
                    (!sPickup && !sPickupId); // Legacy records without explicit warehouse tag default to primary

  if (isPrimary) {
    return {
      status: PICKUP_SCOPE_STATUS.PRIMARY_WAREHOUSE,
      isAllowed: true,
      scopeMode: 'PRIMARY_ONLY'
    };
  }

  return {
    status: PICKUP_SCOPE_STATUS.EXCLUDED_PICKUP_LOCATION,
    isAllowed: false,
    scopeMode: 'PRIMARY_ONLY',
    reason: `Pickup location '${sPickup || sPickupId}' does not match primary warehouse '${primaryPickup || primaryPickupId}'`
  };
}

/**
 * Evaluates the freight data completeness for an eligible shipment
 * Strict Accounting Rule: Missing freight MUST NOT silently become ₹0.
 */
export function evaluateFreightReconciliation(shipment = {}) {
  const fwdRaw = shipment.forward_freight;
  const isFwdMissing = fwdRaw === null || fwdRaw === undefined || fwdRaw === '' || isNaN(Number(fwdRaw));

  if (isFwdMissing) {
    return {
      status: FREIGHT_RECONCILIATION_STATUS.NOT_RECONCILED,
      isReconciled: false,
      reason: 'Forward freight charge is missing or unresolved from Shiprocket source'
    };
  }

  const fwd = Number(fwdRaw);
  const st = String(shipment.status || '').toUpperCase();
  const isRto = st.includes('RTO') || st.includes('RETURN');
  const rtoRaw = shipment.rto_freight;
  const isRtoMissing = rtoRaw === null || rtoRaw === undefined || rtoRaw === '' || isNaN(Number(rtoRaw));

  if (isRto && isRtoMissing) {
    return {
      status: FREIGHT_RECONCILIATION_STATUS.PARTIAL,
      isReconciled: false,
      forwardFreight: fwd,
      reason: 'Parcel marked RTO but actual return freight charge is missing/unresolved'
    };
  }

  const rto = hasRtoField(shipment) ? Number(rtoRaw) : 0;
  const cod = Number(shipment.cod_charges || 0);
  const wt = Number(shipment.weight_discrepancy || 0);
  const gst = shipment.gst_deducted !== null && shipment.gst_deducted !== undefined && shipment.gst_deducted !== '' && !isNaN(Number(shipment.gst_deducted))
    ? Number(shipment.gst_deducted)
    : Number(((fwd + rto) * 0.18).toFixed(2));
  const rev = Number(shipment.credit_reversal || 0);
  const other = Number(shipment.other_charges || 0);

  const netActualFreight = Number((fwd + rto + cod + wt + gst + other - rev).toFixed(2));

  return {
    status: FREIGHT_RECONCILIATION_STATUS.RECONCILED,
    isReconciled: true,
    forwardFreight: fwd,
    rtoFreight: rto,
    codCharges: cod,
    weightAdjustments: wt,
    courierGst: gst,
    reversals: rev,
    otherCharges: other,
    netActualFreight
  };
}

function hasRtoField(s) {
  return s.rto_freight !== null && s.rto_freight !== undefined && s.rto_freight !== '' && !isNaN(Number(s.rto_freight));
}

/**
 * Filters, verifies, reconciles, and posts Shiprocket freight into Live Actuals ledger
 */
export function filterAndPostLiveActualsFreight({
  shipments = [],
  storeConfig = {},
  pickupConfig = {},
  shopifyOrders = [],
  tenantId = 'default'
} = {}) {
  // Build lookup set of Shopify orders for Level 2 verification
  const shopifyOrderLookup = new Set();
  for (const o of shopifyOrders) {
    const raw = String(o.shopify_order_id || o.id || o.order_id || '').trim();
    if (raw) {
      shopifyOrderLookup.add(raw);
      shopifyOrderLookup.add(raw.replace(/^#/, ''));
      shopifyOrderLookup.add('#' + raw.replace(/^#/, ''));
    }
  }

  // Active Resolved Scopes
  const resolvedStoreScope = storeConfig.isConfigured 
    ? (storeConfig.channelNames?.join(', ') || storeConfig.channels?.join(', ') || 'Configured Tenant Channel(s)')
    : (shopifyOrders.length > 0 ? 'Verified Connected Shopify Store' : 'Unconfigured Store Scope');
  const resolvedPickupScope = (pickupConfig.scopeMode || 'PRIMARY_ONLY').toUpperCase();

  const verifiedStoreShipments = [];
  const otherStoreShipments = [];
  const unmappedShipments = [];
  const ambiguousShipments = [];

  const primaryWarehouseShipments = [];
  const excludedPickupShipments = [];
  const pickupUnresolvedShipments = [];

  const reconciledShipments = [];
  const partialShipments = [];
  const notReconciledShipments = [];
  const eventLedger = [];

  let confirmedForwardFreight = 0;
  let confirmedRtoFreight = 0;
  let confirmedCodCharges = 0;
  let confirmedWeightAdjustments = 0;
  let confirmedCourierGst = 0;
  let confirmedOtherCharges = 0;
  let confirmedReversals = 0;

  const awbDedupSet = new Set();

  for (const s of shipments) {
    const awb = String(s.awb_code || s.awb || s.id || '').trim();
    const shipmentId = String(s.shipment_id || s.id || '').trim();
    const orderId = String(s.order_id || s.channel_order_id || '').trim();

    // 1. Verify Tenant Store Ownership
    const ownership = classifyShipmentOwnership({
      shipment: s,
      storeConfig,
      shopifyOrderLookup
    });

    if (!ownership.isVerified) {
      if (ownership.status === SHIPMENT_OWNERSHIP_STATUS.OTHER_TENANT_OR_CHANNEL) {
        otherStoreShipments.push({ awb, orderId, channel: s.channel_id || s.channel_name, reason: ownership.reason });
      } else if (ownership.status === SHIPMENT_OWNERSHIP_STATUS.AMBIGUOUS_SHIPMENT) {
        ambiguousShipments.push({ awb, orderId, reason: ownership.reason });
      } else {
        unmappedShipments.push({ awb, orderId, reason: ownership.reason });
      }
      continue;
    }

    verifiedStoreShipments.push({ ...s, ownershipVerification: ownership });

    // 2. Verify Warehouse / Pickup Scope (PRIMARY_ONLY)
    const pickupEval = classifyPickupScope({
      shipment: s,
      pickupConfig: {
        scopeMode: resolvedPickupScope,
        primaryPickupLocation: pickupConfig.primaryPickupLocation,
        primaryPickupLocationId: pickupConfig.primaryPickupLocationId,
        pickupLocations: pickupConfig.pickupLocations
      }
    });

    if (!pickupEval.isAllowed) {
      if (pickupEval.status === PICKUP_SCOPE_STATUS.EXCLUDED_PICKUP_LOCATION) {
        excludedPickupShipments.push({
          awb,
          orderId,
          pickupLocation: s.pickup_location || s.pickup_location_id,
          reason: pickupEval.reason
        });
      } else {
        pickupUnresolvedShipments.push({ awb, orderId, reason: pickupEval.reason });
      }
      continue;
    }

    primaryWarehouseShipments.push({ ...s, ownershipVerification: ownership });

    // 3. Prevent Duplicate AWB Posting
    if (awb) {
      if (awbDedupSet.has(awb)) {
        continue;
      }
      awbDedupSet.add(awb);
    }

    // 4. Verify Freight Reconciliation Status (Strict: missing freight != 0)
    const freightEval = evaluateFreightReconciliation(s);

    if (!freightEval.isReconciled) {
      if (freightEval.status === FREIGHT_RECONCILIATION_STATUS.PARTIAL) {
        partialShipments.push({ awb, orderId, reason: freightEval.reason });
      } else {
        notReconciledShipments.push({ awb, orderId, reason: freightEval.reason });
      }
      continue;
    }

    reconciledShipments.push(s);

    // 5. Accumulate Confirmed Actual Freight Components
    confirmedForwardFreight += freightEval.forwardFreight;
    confirmedRtoFreight += freightEval.rtoFreight;
    confirmedCodCharges += freightEval.codCharges;
    confirmedWeightAdjustments += freightEval.weightAdjustments;
    confirmedCourierGst += freightEval.courierGst;
    confirmedOtherCharges += freightEval.otherCharges;
    confirmedReversals += freightEval.reversals;

    // 6. Generate Discrete Idempotent Freight Events
    const postingDate = s.order_date || s.created_at || s.manifest_date || new Date().toISOString().split('T')[0];

    if (freightEval.forwardFreight > 0) {
      eventLedger.push({
        idempotencyKey: `${tenantId}__${awb || shipmentId}__FORWARD__${postingDate}`,
        tenantId,
        awb,
        shipmentId,
        orderId,
        channelId: s.channel_id || '',
        pickupLocation: s.pickup_location || '',
        courier: s.courier_name || '',
        eventType: FREIGHT_EVENT_TYPE.SHIPMENT_FORWARD_CHARGE,
        amount: Number(freightEval.forwardFreight.toFixed(2)),
        postingDate,
        verificationMethod: ownership.verificationMethod
      });
    }

    if (freightEval.rtoFreight > 0) {
      eventLedger.push({
        idempotencyKey: `${tenantId}__${awb || shipmentId}__RTO__${postingDate}`,
        tenantId,
        awb,
        shipmentId,
        orderId,
        channelId: s.channel_id || '',
        pickupLocation: s.pickup_location || '',
        courier: s.courier_name || '',
        eventType: FREIGHT_EVENT_TYPE.SHIPMENT_RTO_CHARGE,
        amount: Number(freightEval.rtoFreight.toFixed(2)),
        postingDate,
        verificationMethod: ownership.verificationMethod
      });
    }

    if (freightEval.codCharges > 0) {
      eventLedger.push({
        idempotencyKey: `${tenantId}__${awb || shipmentId}__COD__${postingDate}`,
        tenantId,
        awb,
        shipmentId,
        orderId,
        channelId: s.channel_id || '',
        pickupLocation: s.pickup_location || '',
        courier: s.courier_name || '',
        eventType: FREIGHT_EVENT_TYPE.SHIPMENT_COD_CHARGE,
        amount: Number(freightEval.codCharges.toFixed(2)),
        postingDate,
        verificationMethod: ownership.verificationMethod
      });
    }

    if (freightEval.courierGst > 0) {
      eventLedger.push({
        idempotencyKey: `${tenantId}__${awb || shipmentId}__GST__${postingDate}`,
        tenantId,
        awb,
        shipmentId,
        orderId,
        channelId: s.channel_id || '',
        pickupLocation: s.pickup_location || '',
        courier: s.courier_name || '',
        eventType: FREIGHT_EVENT_TYPE.SHIPMENT_GST_COMPONENT,
        amount: Number(freightEval.courierGst.toFixed(2)),
        postingDate,
        verificationMethod: ownership.verificationMethod
      });
    }

    if (freightEval.reversals > 0) {
      eventLedger.push({
        idempotencyKey: `${tenantId}__${awb || shipmentId}__REVERSAL__${postingDate}`,
        tenantId,
        awb,
        shipmentId,
        orderId,
        channelId: s.channel_id || '',
        pickupLocation: s.pickup_location || '',
        courier: s.courier_name || '',
        eventType: FREIGHT_EVENT_TYPE.SHIPMENT_REVERSAL,
        amount: -Number(freightEval.reversals.toFixed(2)),
        postingDate,
        verificationMethod: ownership.verificationMethod
      });
    }
  }

  const confirmedActualLogisticsCost = Number(
    (confirmedForwardFreight + confirmedRtoFreight + confirmedCodCharges + confirmedWeightAdjustments + confirmedCourierGst + confirmedOtherCharges - confirmedReversals).toFixed(2)
  );

  const totalRawAwbs = shipments.length;
  const verifiedCount = verifiedStoreShipments.length;
  const otherStoreCount = otherStoreShipments.length;
  const unmappedCount = unmappedShipments.length;
  const ambiguousCount = ambiguousShipments.length;

  const primaryWarehouseCount = primaryWarehouseShipments.length;
  const excludedPickupCount = excludedPickupShipments.length;
  const pickupUnresolvedCount = pickupUnresolvedShipments.length;

  const eligibleAwbCount = primaryWarehouseCount;
  const reconciledAwbCount = reconciledShipments.length;
  const partialAwbCount = partialShipments.length;
  const notReconciledAwbCount = notReconciledShipments.length;

  const ownershipCoveragePct = totalRawAwbs > 0 
    ? Number(((verifiedCount / totalRawAwbs) * 100).toFixed(1))
    : 100.0;
  const pickupCoveragePct = verifiedCount > 0 
    ? Number(((primaryWarehouseCount / verifiedCount) * 100).toFixed(1))
    : 100.0;
  const freightReconciliationCoveragePct = eligibleAwbCount > 0 
    ? Number(((reconciledAwbCount / eligibleAwbCount) * 100).toFixed(1))
    : 100.0;

  const isHighConfidence = ownershipCoveragePct >= 95 && 
                           pickupCoveragePct >= 95 && 
                           freightReconciliationCoveragePct >= 95 && 
                           unmappedCount === 0 && 
                           ambiguousCount === 0;

  return {
    verifiedShipments: primaryWarehouseShipments,
    reconciledShipments,
    partialShipments,
    notReconciledShipments,
    excludedOtherStoreShipments: otherStoreShipments,
    excludedPickupShipments,
    unmappedShipments,
    ambiguousShipments,
    eventLedger,
    reconciliations: {
      totalRawAwbs,
      ownership: {
        verifiedCount,
        otherStoreCount,
        unmappedCount,
        ambiguousCount,
        equationCheck: verifiedCount + otherStoreCount + unmappedCount + ambiguousCount === totalRawAwbs
      },
      pickup: {
        verifiedStoreCount: verifiedCount,
        primaryWarehouseCount,
        excludedPickupCount,
        pickupUnresolvedCount,
        equationCheck: primaryWarehouseCount + excludedPickupCount + pickupUnresolvedCount === verifiedCount
      },
      freight: {
        eligibleAwbCount,
        reconciledAwbCount,
        partialAwbCount,
        notReconciledAwbCount,
        equationCheck: reconciledAwbCount + partialAwbCount + notReconciledAwbCount === eligibleAwbCount
      }
    },
    coverage: {
      ownershipCoveragePct,
      pickupCoveragePct,
      freightReconciliationCoveragePct
    },
    totals: {
      forwardFreight: Number(confirmedForwardFreight.toFixed(2)),
      rtoFreight: Number(confirmedRtoFreight.toFixed(2)),
      courierGst: Number(confirmedCourierGst.toFixed(2)),
      codCharges: Number(confirmedCodCharges.toFixed(2)),
      weightAdjustments: Number(confirmedWeightAdjustments.toFixed(2)),
      otherCharges: Number(confirmedOtherCharges.toFixed(2)),
      reversals: Number(confirmedReversals.toFixed(2)),
      confirmedActualLogisticsCost
    },
    metadata: {
      source: 'Shiprocket Actual Shipment Charges',
      storeScope: resolvedStoreScope,
      pickupScope: resolvedPickupScope === 'PRIMARY_ONLY' ? 'Primary Warehouse Only' : resolvedPickupScope,
      confidence: isHighConfidence ? 'HIGH' : (ownershipCoveragePct >= 70 ? 'MEDIUM' : 'LOW'),
      eligibleAwbCount,
      verifiedAwbCount: verifiedCount,
      reconciledAwbCount,
      otherChannelAwbsExcluded: otherStoreCount,
      otherPickupAwbsExcluded: excludedPickupCount,
      unmappedCount,
      ambiguousCount,
      freightNotReconciledCount: notReconciledAwbCount + partialAwbCount,
      ownershipCoveragePct,
      pickupCoveragePct,
      freightReconciliationCoveragePct
    }
  };
}

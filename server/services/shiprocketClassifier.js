/**
 * Universal Shiprocket Passbook & Billing Transaction Classifier
 * Multi-Tenant & SaaS Safe: Contains NO tenant-specific strings or hardcoded constants.
 */

export const SHIPROCKET_TRANSACTION_CATEGORY = {
  SHIPMENT_FORWARD: 'SHIPMENT_FORWARD',
  SHIPMENT_RTO: 'SHIPMENT_RTO',
  SHIPMENT_COD: 'SHIPMENT_COD',
  SHIPMENT_WEIGHT_ADJUSTMENT: 'SHIPMENT_WEIGHT_ADJUSTMENT',
  SHIPMENT_REVERSAL: 'SHIPMENT_REVERSAL',
  SHIPMENT_OTHER: 'SHIPMENT_OTHER',
  NON_SHIPMENT_SERVICE: 'NON_SHIPMENT_SERVICE',
  WALLET_TOPUP: 'WALLET_TOPUP',
  REFUND_NON_SHIPMENT: 'REFUND_NON_SHIPMENT',
  PENALTY_NON_SHIPMENT: 'PENALTY_NON_SHIPMENT',
  UNKNOWN: 'UNKNOWN'
};

export const SHIPMENT_RELATED_CATEGORIES = new Set([
  SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_FORWARD,
  SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_RTO,
  SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_COD,
  SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_WEIGHT_ADJUSTMENT,
  SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_REVERSAL,
  SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_OTHER
]);

/**
 * Checks if a classified category is directly attributable to shipment logistics
 */
export function isShipmentRelated(category) {
  return SHIPMENT_RELATED_CATEGORIES.has(category);
}

/**
 * Normalizes credit / debit direction from transaction payload
 */
export function normalizeTransactionDirection(type, description = '', amount = 0) {
  const cleanType = String(type || '').trim().toUpperCase();
  const cleanDesc = String(description || '').trim().toLowerCase();

  if (cleanType === 'CREDIT' || cleanType === 'CR' || cleanType === 'REFUND' || cleanType === 'REVERSAL') {
    return 'CREDIT';
  }
  if (cleanType === 'DEBIT' || cleanType === 'DR' || cleanType === 'CHARGE' || cleanType === 'DEDUCTION') {
    return 'DEBIT';
  }

  // Infer from description if type is ambiguous
  if (cleanDesc.includes('reversal') || cleanDesc.includes('refund') || cleanDesc.includes('credit') || cleanDesc.includes('cashback') || cleanDesc.includes('claim approved')) {
    return 'CREDIT';
  }
  if (cleanDesc.includes('recharge') || cleanDesc.includes('topup') || cleanDesc.includes('top up') || cleanDesc.includes('wallet added')) {
    return 'CREDIT';
  }

  // Default to debit for positive deduction amounts
  return amount < 0 ? 'CREDIT' : 'DEBIT';
}

/**
 * Classifies a Shiprocket transaction based on source description, type, category fields
 */
export function classifyShiprocketTransaction({
  type = '',
  description = '',
  category = '',
  amount = 0,
  awb = '',
  orderId = '',
  customCategoryRules = []
} = {}) {
  const normType = String(type || '').trim().toUpperCase();
  const normDesc = String(description || '').trim().toLowerCase();
  const normCat = String(category || '').trim().toLowerCase();
  const direction = normalizeTransactionDirection(normType, normDesc, amount);
  const isCredit = direction === 'CREDIT';

  // 1. Custom Tenant Category Rules (if provided in configuration)
  if (Array.isArray(customCategoryRules) && customCategoryRules.length > 0) {
    for (const rule of customCategoryRules) {
      if (rule.pattern && new RegExp(rule.pattern, 'i').test(normDesc)) {
        return {
          category: rule.targetCategory,
          direction,
          isShipmentRelated: isShipmentRelated(rule.targetCategory),
          confidence: 'HIGH',
          ruleMatch: 'TENANT_CUSTOM_RULE'
        };
      }
    }
  }

  // 2. Non-Shipment Wallet & Financial Movements (Immediate Exclusions)
  if (
    normDesc.includes('recharge') ||
    normDesc.includes('topup') ||
    normDesc.includes('top up') ||
    normDesc.includes('wallet added') ||
    normDesc.includes('wallet balance added') ||
    normDesc.includes('payment gateway recharge') ||
    normDesc.includes('bank transfer') ||
    normCat.includes('wallet') ||
    normCat.includes('recharge')
  ) {
    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.WALLET_TOPUP,
      direction,
      isShipmentRelated: false,
      confidence: 'HIGH',
      ruleMatch: 'WALLET_TOPUP_PATTERN'
    };
  }

  // 3. Non-Shipment Subscriptions, API & Platform Fees
  if (
    normDesc.includes('subscription') ||
    normDesc.includes('platform fee') ||
    normDesc.includes('plan renewal') ||
    normDesc.includes('shiprocket engage') ||
    normDesc.includes('whatsapp charge') ||
    normDesc.includes('early cod fee') ||
    normDesc.includes('kyc fee') ||
    normDesc.includes('software charge')
  ) {
    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.NON_SHIPMENT_SERVICE,
      direction,
      isShipmentRelated: false,
      confidence: 'HIGH',
      ruleMatch: 'PLATFORM_SERVICE_PATTERN'
    };
  }

  // 4. Non-Shipment Penalties
  if (
    normDesc.includes('penalty') ||
    normDesc.includes('non-compliance') ||
    normDesc.includes('violation fee')
  ) {
    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.PENALTY_NON_SHIPMENT,
      direction,
      isShipmentRelated: false,
      confidence: 'HIGH',
      ruleMatch: 'PENALTY_PATTERN'
    };
  }

  // 5. Reversals and Freight Credits (Shipment-Related Credits)
  if (isCredit) {
    if (
      normDesc.includes('reversal') ||
      normDesc.includes('dispute credit') ||
      normDesc.includes('claim approved') ||
      normDesc.includes('credit note') ||
      normDesc.includes('refund against awb') ||
      normDesc.includes('weight reversal') ||
      normDesc.includes('freight refund') ||
      normDesc.includes('freight credit') ||
      awb ||
      orderId
    ) {
      return {
        category: SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_REVERSAL,
        direction: 'CREDIT',
        isShipmentRelated: true,
        confidence: 'HIGH',
        ruleMatch: 'SHIPMENT_REVERSAL_PATTERN'
      };
    }

    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.REFUND_NON_SHIPMENT,
      direction: 'CREDIT',
      isShipmentRelated: false,
      confidence: 'MEDIUM',
      ruleMatch: 'NON_SHIPMENT_REFUND_FALLBACK'
    };
  }

  // 6. RTO Return Freight
  if (
    normDesc.includes('rto') ||
    normDesc.includes('return freight') ||
    normDesc.includes('undelivered return') ||
    normDesc.includes('rto charge') ||
    normDesc.includes('return charge') ||
    normCat.includes('rto')
  ) {
    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_RTO,
      direction: 'DEBIT',
      isShipmentRelated: true,
      confidence: 'HIGH',
      ruleMatch: 'RTO_PATTERN'
    };
  }

  // 7. Weight Discrepancies & Excess Weight Adjustments
  if (
    normDesc.includes('weight discrepancy') ||
    normDesc.includes('excess weight') ||
    normDesc.includes('weight adjustment') ||
    normDesc.includes('weight diff') ||
    normCat.includes('weight')
  ) {
    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_WEIGHT_ADJUSTMENT,
      direction: 'DEBIT',
      isShipmentRelated: true,
      confidence: 'HIGH',
      ruleMatch: 'WEIGHT_DISCREPANCY_PATTERN'
    };
  }

  // 8. COD Handling & Collection Charges
  if (
    normDesc.includes('cod charge') ||
    normDesc.includes('cod fee') ||
    normDesc.includes('cash on delivery') ||
    normDesc.includes('collection charge') ||
    normCat.includes('cod')
  ) {
    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_COD,
      direction: 'DEBIT',
      isShipmentRelated: true,
      confidence: 'HIGH',
      ruleMatch: 'COD_PATTERN'
    };
  }

  // 9. Standard Forward Freight
  if (
    normDesc.includes('freight') ||
    normDesc.includes('forward') ||
    normDesc.includes('shipping charge') ||
    normDesc.includes('awb freight') ||
    normDesc.includes('delivery charge') ||
    normDesc.includes('surface freight') ||
    normDesc.includes('air freight') ||
    normCat.includes('freight') ||
    normCat.includes('forward') ||
    (awb && !normDesc)
  ) {
    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_FORWARD,
      direction: 'DEBIT',
      isShipmentRelated: true,
      confidence: 'HIGH',
      ruleMatch: 'FORWARD_FREIGHT_PATTERN'
    };
  }

  // 10. Other Shipment Surcharges (Fuel, Handling, FMC, Insurance)
  if (
    normDesc.includes('fuel') ||
    normDesc.includes('handling') ||
    normDesc.includes('surcharge') ||
    normDesc.includes('fmc') ||
    normDesc.includes('insurance') ||
    normDesc.includes('docket') ||
    normDesc.includes('courier gst') ||
    normDesc.includes('gst on freight')
  ) {
    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_OTHER,
      direction: 'DEBIT',
      isShipmentRelated: true,
      confidence: 'MEDIUM',
      ruleMatch: 'SHIPMENT_SURCHARGE_PATTERN'
    };
  }

  // 11. If AWB or Order ID is present, classify as SHIPMENT_OTHER rather than discarding
  if (awb || orderId) {
    return {
      category: SHIPROCKET_TRANSACTION_CATEGORY.SHIPMENT_OTHER,
      direction,
      isShipmentRelated: true,
      confidence: 'LOW',
      ruleMatch: 'AWB_LINKED_FALLBACK'
    };
  }

  return {
    category: SHIPROCKET_TRANSACTION_CATEGORY.UNKNOWN,
    direction,
    isShipmentRelated: false,
    confidence: 'LOW',
    ruleMatch: 'UNKNOWN_FALLBACK'
  };
}

export const CANONICAL_SHIPMENT_STATUS = {
  NEW: 'NEW', // Unfulfilled (New, Unassigned, On Hold, Placeholder AWB)
  UNFULFILLED: 'NEW',
  PICKUP_PENDING: 'PICKUP_PENDING',
  IN_TRANSIT: 'IN_TRANSIT',
  ACTIVE_NDR: 'ACTIVE_NDR', // NDR
  NDR: 'ACTIVE_NDR',
  DELIVERED: 'DELIVERED',
  ACTIVE_RTO: 'ACTIVE_RTO', // RTO
  FINAL_RTO: 'FINAL_RTO', // RTO
  RTO: 'FINAL_RTO',
  CANCELLED: 'CANCELLED',
  LOST: 'LOST', // Lost, Damage, Destroyed, Disposed Off
  EXCEPTION: 'LOST', // Alias for backward compatibility
  UNKNOWN: 'UNKNOWN'
};

// Aliased for backward compatibility across existing services
export const SHIPMENT_BUCKET = CANONICAL_SHIPMENT_STATUS;

/**
 * Checks if a canonical status participates in the active modeled delivery-rate population.
 * Strictly DELIVERED, FINAL_RTO, ACTIVE_RTO, and ACTIVE_NDR.
 */
export function isEligibleDeliveryOutcome(status) {
  return (
    status === CANONICAL_SHIPMENT_STATUS.DELIVERED ||
    status === CANONICAL_SHIPMENT_STATUS.FINAL_RTO ||
    status === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO ||
    status === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR
  );
}

// A return that has been requested or is still moving; the goods are not back yet.
function isReturnUnderway(label) {
  const text = label.replaceAll('_', ' ');
  return /\b(RTO|RETURN)\b/.test(text) && !/DELIVERED|RECEIVED|COMPLETE/.test(text.replace('UNDELIVERED', ''))
    && /REQUEST|INITIAT|TRANSIT|NDR|UNDELIVERED|OFD|OUT FOR|PROCESS|PENDING|PICK/.test(text);
}

/**
 * Canonical Shiprocket Shipment Status Classifier
 * 
 * Classifies shipment tracking states into mutually exclusive canonical business states:
 * 1. LOST: Lost, Damaged, Destroyed, Disposed Off (Code 13, 14, 15, 22 sub-types, 'LOST', 'DAMAGE', 'DISPOSED', 'DESTROYED')
 * 2. FINAL_RTO & ACTIVE_RTO: All RTO stages (Codes 10, 14, 15, 16, 45, 55, 67, 'RTO INITIATED', 'RTO IN TRANSIT', 'RTO OFD', 'RTO NDR', 'RTO DELIVERED', 'RETURN DELIVERED')
 * 3. DELIVERED: Actual completed customer forward delivery (Code 7 or 'DELIVERED')
 * 4. ACTIVE_NDR: Forward customer delivery attempt / Undelivered (Code 12, 21, 36, 'UNDELIVERED', 'ATTEMPT FAILURE', 'NDR')
 * 5. CANCELLED: Genuine cancellation ('CANCEL', 'CANCELED', 'CLOSED', 'ARCHIVED', Code 22)
 * 6. NEW (UNFULFILLED): Open pre-dispatch orders, unassigned, placeholder AWB, and ON HOLD ('NEW', 'UNASSIGNED', 'ON HOLD', Code 1)
 * 7. PICKUP_PENDING: Real courier assigned / manifested / out for pickup / ready to ship (Codes 2, 3, 4, 8, 9, 11, 24, 25, 34, 35, 'AWAITING_DISPATCH', 'MANIFEST', 'READY TO SHIP')
 * 8. IN_TRANSIT: Forward courier pipeline (Codes 6, 17, 18, 19, 20, 26, 38, 39, 41, 42, 43, 44, 46, 51, 76, 78, 90, 'IN TRANSIT', 'SHIPPED', 'OFD', 'OUT FOR DELIVERY', 'EN-ROUTE', 'DESTINATION HUB', 'MISROUTED', 'DELAY', 'FULFILLED', 'SELF FULFILLED')
 * 9. UNKNOWN: Explicit unmapped fallback
 */
export function classifyShiprocketShipmentStatus(status, rawStatus, statusCode, awbCode = '') {
  const st = String(status || '').trim().toUpperCase();
  const raw = String(rawStatus || '').trim().toUpperCase();
  const parsedCode = (statusCode !== null && statusCode !== undefined && statusCode !== '' && !isNaN(Number(statusCode)))
    ? Number(statusCode)
    : ((rawStatus !== null && rawStatus !== undefined && rawStatus !== '' && !isNaN(Number(rawStatus)))
      ? Number(rawStatus)
      : (!isNaN(Number(st)) && st !== '' ? Number(st) : null));

  const awb = String(awbCode || '').trim().toUpperCase();
  const isPlaceholderAwb = !awb || awb === 'NONE' || awb === 'N/A' || awb.startsWith('PENDING_') || awb.startsWith('AWB-') || awb.startsWith('SR_');

  // 1. CANCELLED: Genuine cancellation (Code 22, Archived, Closed, Canceled)
  if (
    parsedCode === 22 ||
    (parsedCode === 5 && (st.includes('CANCEL') || raw.includes('CANCEL'))) ||
    st.includes('CANCEL') ||
    raw.includes('CANCEL') ||
    raw === 'CANCELED' ||
    st === 'CANCELED' ||
    raw.includes('ARCHIVED') ||
    st.includes('ARCHIVED') ||
    raw.includes('CLOSED') ||
    st.includes('CLOSED')
  ) {
    return CANONICAL_SHIPMENT_STATUS.CANCELLED;
  }

  // 2. EXCEPTION / LOST: Lost, Damaged, Destroyed, Disposed Off (Code 13, 'LOST', 'DAMAGE', 'DESTROYED', 'DISPOSED')
  if (
    parsedCode === 13 ||
    raw.includes('LOST') ||
    st.includes('LOST') ||
    raw.includes('DAMAGE') ||
    st.includes('DAMAGE') ||
    raw.includes('DESTROY') ||
    st.includes('DESTROY') ||
    raw.includes('DISPOSE') ||
    st.includes('DISPOSE')
  ) {
    return CANONICAL_SHIPMENT_STATUS.LOST;
  }

  // 3. ACTIVE_RTO: Active return-leg transit stages (Codes 17, 18, 19, 'RTO IN TRANSIT', 'RTO OFD', 'RTO INITIATED', 'RTO ACKNOWLEDGED')
  if (
    parsedCode === 17 ||
    parsedCode === 18 ||
    parsedCode === 19 ||
    raw === 'RTO_IN_TRANSIT' ||
    raw === 'RTO IN TRANSIT' ||
    st === 'RTO_IN_TRANSIT' ||
    st === 'RTO IN TRANSIT' ||
    raw.includes('RTO IN TRANSIT') ||
    st.includes('RTO IN TRANSIT') ||
    raw.includes('RTO OFD') ||
    st.includes('RTO OFD') ||
    raw.includes('RTO INITIATED') ||
    st.includes('RTO INITIATED') ||
    raw.includes('RTO ACKNOWLEDGED') ||
    st.includes('RTO ACKNOWLEDGED') ||
    isReturnUnderway(raw) ||
    isReturnUnderway(st)
  ) {
    return CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO;
  }

  // 4. FINAL_RTO: Completed return to origin (Codes 9, 10, 14, 16, 45, 55, 67, 'RTO DELIVERED', 'RETURN DELIVERED')
  if (
    parsedCode === 9 ||
    parsedCode === 10 ||
    parsedCode === 14 ||
    parsedCode === 16 ||
    parsedCode === 45 ||
    parsedCode === 55 ||
    parsedCode === 67 ||
    raw === 'RTO_DELIVERED' ||
    raw === 'RTO DELIVERED' ||
    st === 'RTO DELIVERED' ||
    st === 'RTO_DELIVERED' ||
    raw.includes('RTO DELIVERED') ||
    raw.includes('RTO_DELIVERED') ||
    st.includes('RTO DELIVERED') ||
    st.includes('RTO_DELIVERED') ||
    raw.includes('RETURN DELIVERED') ||
    st.includes('RETURN DELIVERED') ||
    raw.includes('RTO') ||
    st.includes('RTO')
  ) {
    return CANONICAL_SHIPMENT_STATUS.FINAL_RTO;
  }

  // 5. NDR: Forward customer delivery attempt / Undelivered / Active NDR (Codes 12, 21, 36, 41)
  if (
    parsedCode === 21 ||
    parsedCode === 41 ||
    parsedCode === 12 ||
    parsedCode === 36 ||
    raw === 'NDR' ||
    st === 'NDR' ||
    st === 'ACTIVE_NDR' ||
    raw.includes('UNDELIVERED') ||
    st.includes('UNDELIVERED') ||
    raw.includes('ATTEMPT FAILURE') ||
    st.includes('ATTEMPT FAILURE') ||
    raw.includes('RTO NDR') ||
    st.includes('RTO NDR')
  ) {
    return CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR;
  }

  // 6. UNFULFILLED: Recent, not shipped yet, no real AWB number yet ('NEW', 'UNASSIGNED', 'ON HOLD', or placeholder AWB with pending/unassigned)
  if (
    isPlaceholderAwb && (
      raw === 'NEW' ||
      st === 'NEW' ||
      raw === 'UNASSIGNED' ||
      st === 'UNASSIGNED' ||
      st.includes('ON HOLD') ||
      raw.includes('ON HOLD') ||
      st === 'ON_HOLD' ||
      raw === 'ON_HOLD' ||
      parsedCode === 1 ||
      raw === 'PENDING' ||
      st === 'PENDING'
    )
  ) {
    return CANONICAL_SHIPMENT_STATUS.NEW;
  }

  // 7. DELIVERED: Completed customer forward delivery strictly (Code 7, 'DELIVERED', 'SELF FULFILLED', Code 43)
  if (
    parsedCode === 7 ||
    parsedCode === 43 ||
    (![1, 2, 3, 4, 5, 6, 8, 11, 15, 17, 18, 19, 20, 24, 25, 26, 34, 35, 38, 39, 42, 44, 46, 51, 76, 78, 90].includes(parsedCode) && (
      st === 'DELIVERED' ||
      raw === 'DELIVERED' ||
      st.includes('SELF FULFILLED') ||
      raw.includes('SELF FULFILLED') ||
      st.includes('SELF_FULFILLED') ||
      raw.includes('SELF_FULFILLED')
    ))
  ) {
    return CANONICAL_SHIPMENT_STATUS.DELIVERED;
  }

  // 8. IN_TRANSIT: Codes 1, 3, 6, 8, 11, 15, 20, 24, 25, 26, 34, 35, 38, 39, 42, 44, 46, 51, 76, 78, 90, and all active forward courier stages
  if (
    [1, 2, 3, 4, 5, 6, 8, 11, 15, 20, 24, 25, 26, 34, 35, 38, 39, 42, 44, 46, 51, 76, 78, 90].includes(parsedCode) ||
    st.includes('TRANSIT') || raw.includes('TRANSIT') ||
    st.includes('OFD') || raw.includes('OFD') ||
    st.includes('OUT FOR DELIVERY') || raw.includes('OUT FOR DELIVERY') ||
    st.includes('OUT FOR PICKUP') || raw.includes('OUT FOR PICKUP') ||
    st.includes('PICKUP') || raw.includes('PICKUP') ||
    st.includes('MANIFEST') || raw.includes('MANIFEST') ||
    st.includes('READY TO SHIP') || raw.includes('READY TO SHIP') ||
    st.includes('SHIPPED') || raw.includes('SHIPPED') ||
    st.includes('DESTINATION HUB') || raw.includes('DESTINATION HUB') ||
    st.includes('LOCAL HUB') || raw.includes('LOCAL HUB') ||
    st.includes('MISROUTED') || raw.includes('MISROUTED') ||
    st.includes('DELAY') || raw.includes('DELAY') ||
    st.includes('FULFILLED') || raw.includes('FULFILLED') ||
    st === 'AWAITING_DISPATCH' || raw === 'AWAITING_DISPATCH'
  ) {
    return CANONICAL_SHIPMENT_STATUS.IN_TRANSIT;
  }

  // Fallback forward active
  return CANONICAL_SHIPMENT_STATUS.IN_TRANSIT;
}


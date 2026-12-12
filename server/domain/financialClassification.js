/**
 * LOOMA Financial Provenance & Verification Classification Schema
 * 
 * Strict separation of:
 * 1. Data Verification (Provenance)
 * 2. Ledger Booking (Lifecycle State: UNPOSTED -> POSTED -> PERIOD_CLOSED)
 * 3. Tax / ITC Claimability (Management Provisional vs Statutory Claimable)
 * 4. Date Basis (COHORT vs ACCOUNTING_RECOGNITION)
 */

export const FINANCIAL_PROVENANCE = {
  SOURCE_VERIFIED: 'SOURCE_VERIFIED',
  RECONCILED: 'RECONCILED',
  MANUAL_VERIFIED: 'MANUAL_VERIFIED',
  ESTIMATED: 'ESTIMATED',
  INCOMPLETE: 'INCOMPLETE',
  CONFIGURATION_REQUIRED: 'CONFIGURATION_REQUIRED'
};

/**
 * Tax & Input Tax Credit (ITC) Claimability Schema
 */
export const GST_PROVENANCE = {
  GST_ESTIMATED: 'GST_ESTIMATED',                     // Assumed rate applied without source document
  SOURCE_SUPPORTED_GST: 'SOURCE_SUPPORTED_GST',       // Billed deduction in ledger (e.g. courier gst_deducted)
  SOURCE_DOCUMENT_PRESENT: 'SOURCE_DOCUMENT_PRESENT', // Invoice URL/attachment present, pending statutory audit
  DOCUMENT_VERIFIED: 'DOCUMENT_VERIFIED',             // Tax invoice audited & verified
  ITC_ELIGIBILITY_VERIFIED: 'ITC_ELIGIBILITY_VERIFIED', // Verified as qualifying business ITC under GST rules
  ITC_CLAIMABLE: 'ITC_CLAIMABLE',                     // Reconciled with GSTR-2B statutory credit pool
  ITC_BLOCKED: 'ITC_BLOCKED',                         // Ineligible/blocked under tax statute
  ITC_REVERSED: 'ITC_REVERSED'                        // Reversed due to credit note or return
};

/**
 * Accounting Lifecycle States
 */
export const FINANCIAL_LIFECYCLE_STATE = {
  UNPOSTED: 'UNPOSTED',
  POSTED: 'POSTED',
  PERIOD_CLOSED: 'PERIOD_CLOSED'
};

/**
 * Date Basis Semantics
 */
export const DATE_BASIS = {
  COHORT: 'COHORT',                                   // Anchored to Shopify order_created_at
  ACCOUNTING_RECOGNITION: 'ACCOUNTING_RECOGNITION'     // Anchored to event recognition/delivery dates
};

/**
 * Recognition Event Types
 */
export const RECOGNITION_EVENT_TYPE = {
  REVENUE_RECOGNITION: 'REVENUE_RECOGNITION',
  COGS_RECOGNITION: 'COGS_RECOGNITION',
  REFUND_CREDIT_NOTE: 'REFUND_CREDIT_NOTE',
  AD_EXPENSE: 'AD_EXPENSE',
  COURIER_EXPENSE: 'COURIER_EXPENSE',
  GATEWAY_EXPENSE: 'GATEWAY_EXPENSE',
  MANUAL_EXPENSE_ACCRUAL: 'MANUAL_EXPENSE_ACCRUAL'
};

/**
 * Creates a standard auditable financial value wrapper.
 * Invariant: Verification does NOT equal Booking.
 * Fail-closed: An unbookable provenance (ESTIMATED, INCOMPLETE, CONFIGURATION_REQUIRED)
 * cannot be placed in a POSTED or PERIOD_CLOSED state.
 */
export function createFinancialValue({
  amount,
  provenance,
  gstProvenance = null,
  lifecycleState = FINANCIAL_LIFECYCLE_STATE.UNPOSTED,
  source = null,
  sourceRef = null,
  notes = null,
  confidence = 1.0
}) {
  if (!Object.values(FINANCIAL_PROVENANCE).includes(provenance)) {
    throw new Error(`Invalid financial provenance tag: ${provenance}`);
  }

  if (gstProvenance && !Object.values(GST_PROVENANCE).includes(gstProvenance)) {
    throw new Error(`Invalid GST provenance tag: ${gstProvenance}`);
  }

  if (!Object.values(FINANCIAL_LIFECYCLE_STATE).includes(lifecycleState)) {
    throw new Error(`Invalid financial lifecycle state: ${lifecycleState}`);
  }

  if (provenance === FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED && amount !== null) {
    throw new Error('CONFIGURATION_REQUIRED values must have amount set to null (never zero or guessed)');
  }

  const isVerified = provenance === FINANCIAL_PROVENANCE.SOURCE_VERIFIED || 
                     provenance === FINANCIAL_PROVENANCE.RECONCILED || 
                     provenance === FINANCIAL_PROVENANCE.MANUAL_VERIFIED;

  const isBlocked = provenance === FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED || 
                    provenance === FINANCIAL_PROVENANCE.INCOMPLETE;

  const isBookable = isVerified && !isBlocked;

  const isPosted = lifecycleState === FINANCIAL_LIFECYCLE_STATE.POSTED || 
                   lifecycleState === FINANCIAL_LIFECYCLE_STATE.PERIOD_CLOSED;

  // Fail-closed validation: unbookable provenance cannot be POSTED or PERIOD_CLOSED
  if (isPosted && !isBookable) {
    throw new Error(`Invalid Accounting State: Provenance '${provenance}' is not bookable and cannot be placed in '${lifecycleState}' lifecycle state.`);
  }

  const isBooked = isPosted && isBookable;
  const isPeriodClosed = lifecycleState === FINANCIAL_LIFECYCLE_STATE.PERIOD_CLOSED;

  return {
    amount: amount !== null ? Number(amount) : null,
    provenance,
    gstProvenance,
    lifecycleState,
    source,
    sourceRef,
    notes,
    confidence,
    isVerified,
    isBookable,
    isPosted,
    isBooked,
    isPeriodClosed,
    isProjected: provenance === FINANCIAL_PROVENANCE.ESTIMATED,
    isBlocked
  };
}

/**
 * Creates a recognition event record for date-basis accounting
 */
export function createFinancialRecognitionEvent({
  id,
  tenantId,
  eventType,
  recognitionDate,
  orderId = null,
  sku = null,
  amount,
  taxAmount = 0,
  provenance = FINANCIAL_PROVENANCE.SOURCE_VERIFIED,
  lifecycleState = FINANCIAL_LIFECYCLE_STATE.UNPOSTED,
  notes = ''
}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Recognition event requires a valid non-empty tenantId');
  }

  if (!Object.values(RECOGNITION_EVENT_TYPE).includes(eventType)) {
    throw new Error(`Invalid recognition event type: ${eventType}`);
  }

  if (!recognitionDate || typeof recognitionDate !== 'string') {
    throw new Error('Recognition event requires a valid ISO recognitionDate');
  }

  const numAmount = Number(amount);
  if (isNaN(numAmount)) {
    throw new Error(`Invalid amount: ${amount}`);
  }

  const isVerified = provenance === FINANCIAL_PROVENANCE.SOURCE_VERIFIED || 
                     provenance === FINANCIAL_PROVENANCE.RECONCILED || 
                     provenance === FINANCIAL_PROVENANCE.MANUAL_VERIFIED;
  const isBookable = isVerified && provenance !== FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED && provenance !== FINANCIAL_PROVENANCE.INCOMPLETE;
  const isPosted = lifecycleState === FINANCIAL_LIFECYCLE_STATE.POSTED || lifecycleState === FINANCIAL_LIFECYCLE_STATE.PERIOD_CLOSED;

  if (isPosted && !isBookable) {
    throw new Error(`Invalid Accounting State: Recognition event with unbookable provenance '${provenance}' cannot be placed in '${lifecycleState}' state.`);
  }

  return {
    id: id || `rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    tenantId: tenantId.trim(),
    eventType,
    recognitionDate: recognitionDate.split('T')[0],
    orderId: orderId ? String(orderId).trim() : null,
    sku: sku ? String(sku).trim().toUpperCase() : null,
    amount: Number(numAmount.toFixed(2)),
    taxAmount: Number((Number(taxAmount) || 0).toFixed(2)),
    provenance,
    lifecycleState,
    isBooked: isPosted && isBookable,
    notes: String(notes || '').trim(),
    createdAt: new Date().toISOString()
  };
}

/**
 * Validates that a financial component does not silently substitute zero when data is missing
 */
export function assertNoSilentZeroSubstitution(metricName, rawValue, isConfigured) {
  if (!isConfigured || rawValue === undefined || rawValue === null) {
    return createFinancialValue({
      amount: null,
      provenance: FINANCIAL_PROVENANCE.CONFIGURATION_REQUIRED,
      notes: `${metricName} configuration is missing or incomplete.`
    });
  }
  return createFinancialValue({
    amount: rawValue,
    provenance: FINANCIAL_PROVENANCE.SOURCE_VERIFIED
  });
}

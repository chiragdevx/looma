/**
 * LOOMA Manual Costs & Operating Overheads Contract
 * 
 * Supports manual entries for non-connector operational overheads, fixed expenses,
 * and accounting adjustments with strict tenant scoping and soft-delete audit history.
 */

export const MANUAL_COST_CATEGORIES = {
  RENT: 'RENT',
  SALARIES: 'SALARIES',
  WAREHOUSE: 'WAREHOUSE',
  SOFTWARE: 'SOFTWARE',
  AGENCY_RETAINERS: 'AGENCY_RETAINERS',
  PACKAGING_OVERHEAD: 'PACKAGING_OVERHEAD',
  PROFESSIONAL_FEES: 'PROFESSIONAL_FEES',
  UTILITIES: 'UTILITIES',
  OTHER_RECURRING: 'OTHER_RECURRING',
  ONE_TIME_ADJUSTMENT: 'ONE_TIME_ADJUSTMENT'
};

export const ALLOCATION_TYPES = {
  PORTFOLIO_OVERHEAD: 'PORTFOLIO_OVERHEAD',
  PRODUCT_ALLOCATION: 'PRODUCT_ALLOCATION',
  CHANNEL_ALLOCATION: 'CHANNEL_ALLOCATION'
};

export const RECURRENCE_FREQUENCY = {
  ONE_TIME: 'ONE_TIME',
  MONTHLY: 'MONTHLY',
  QUARTERLY: 'QUARTERLY',
  ANNUAL: 'ANNUAL',
  CUSTOM: 'CUSTOM'
};

/**
 * Validates and normalizes a manual cost entry
 */
export function createManualCostEntry({
  id = null,
  tenantId,
  name,
  category,
  amount,
  baseAmount = null,
  taxAmount = 0.0,
  taxRate = 0.0,
  itcEligible = false,
  isRecurring = false,
  recurrenceFrequency = RECURRENCE_FREQUENCY.ONE_TIME,
  effectiveFrom,
  effectiveTo = null,
  allocationType = ALLOCATION_TYPES.PORTFOLIO_OVERHEAD,
  allocatedSku = null,
  allocatedChannel = null,
  notes = '',
  evidenceUrl = null,
  createdBy = 'admin',
  isActive = true,
  deletedAt = null,
  deletedBy = null,
  auditHistory = []
}) {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Manual cost entry requires a valid non-empty tenantId');
  }

  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new Error('Manual cost entry requires a valid name');
  }

  if (!Object.values(MANUAL_COST_CATEGORIES).includes(category)) {
    throw new Error(`Invalid manual cost category: ${category}`);
  }

  if (!Object.values(ALLOCATION_TYPES).includes(allocationType)) {
    throw new Error(`Invalid allocation type: ${allocationType}`);
  }

  // Strict Target Validation per Allocation Type
  if (allocationType === ALLOCATION_TYPES.PRODUCT_ALLOCATION) {
    if (!allocatedSku || typeof allocatedSku !== 'string' || !allocatedSku.trim()) {
      throw new Error('PRODUCT_ALLOCATION requires a non-empty allocatedSku');
    }
  } else if (allocationType === ALLOCATION_TYPES.CHANNEL_ALLOCATION) {
    if (!allocatedChannel || typeof allocatedChannel !== 'string' || !allocatedChannel.trim()) {
      throw new Error('CHANNEL_ALLOCATION requires a non-empty allocatedChannel');
    }
  }

  const numAmount = Number(amount);
  if (isNaN(numAmount) || numAmount <= 0) {
    throw new Error(`Manual cost amount must be a positive number: ${amount}`);
  }

  const numTax = Number(taxAmount) || 0.0;
  const computedBase = baseAmount !== null && !isNaN(Number(baseAmount)) 
    ? Number(baseAmount) 
    : Math.max(0, numAmount - numTax);

  // Invariant: ITC eligibility requires tax amount > 0 AND verified invoice evidence
  if (itcEligible && numTax <= 0) {
    throw new Error('ITC eligibility requires a valid tax amount (> 0)');
  }
  if (itcEligible && (!evidenceUrl || typeof evidenceUrl !== 'string' || !evidenceUrl.trim())) {
    throw new Error('ITC eligibility requires a valid tax amount (> 0) and verified invoice evidence (evidenceUrl)');
  }

  return {
    id: id || `mc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    tenantId: tenantId.trim(),
    name: name.trim(),
    category,
    amount: Number(numAmount.toFixed(2)),
    baseAmount: Number(computedBase.toFixed(2)),
    taxAmount: Number(numTax.toFixed(2)),
    taxRate: Number(taxRate) || 0.0,
    itcEligible: Boolean(itcEligible),
    isRecurring: Boolean(isRecurring),
    recurrenceFrequency,
    effectiveFrom: String(effectiveFrom),
    effectiveTo: effectiveTo ? String(effectiveTo) : null,
    allocationType,
    allocatedSku: allocatedSku ? String(allocatedSku).trim().toUpperCase() : null,
    allocatedChannel: allocatedChannel ? String(allocatedChannel).trim() : null,
    notes: String(notes || '').trim(),
    evidenceUrl: evidenceUrl ? String(evidenceUrl).trim() : null,
    createdBy: String(createdBy),
    createdAt: new Date().toISOString(),
    isActive: Boolean(isActive),
    deletedAt: deletedAt ? String(deletedAt) : null,
    deletedBy: deletedBy ? String(deletedBy) : null,
    auditHistory: Array.isArray(auditHistory) ? auditHistory : []
  };
}

/**
 * Returns number of days in a specific year/month (monthIndex: 0-11)
 */
function getDaysInMonth(year, monthIndex) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/**
 * Amount a prorated manual cost deducts from profit: the base amount plus any tax that cannot be
 * claimed as input credit. Claimable tax stays out of profit, like other input GST.
 */
export function manualCostProfitAmount(prorated) {
  return Number((prorated.baseAmount + prorated.taxAmount - prorated.eligibleItc).toFixed(2));
}

// Both ends are included: the end is 23:59:59, so a single day is 1.
const countDays = (start, end) => Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;

// Reads a manual_costs database row into the shape used by the calculations below.
export function manualCostFromRow(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    amount: Number(row.amount || 0),
    baseAmount: Number(row.base_amount ?? row.amount),
    taxAmount: Number(row.tax_amount || 0),
    taxRate: Number(row.tax_rate || 0),
    itcEligible: Boolean(row.itc_eligible),
    isRecurring: Boolean(row.is_recurring),
    recurrenceFrequency: row.recurrence_frequency || 'ONE_TIME',
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    allocationType: row.allocation_type || 'PORTFOLIO_OVERHEAD',
    allocatedSku: row.allocated_sku,
    isActive: row.is_active !== false && row.is_active !== 0
  };
}

/**
 * Computes the calendar-aware prorated cost for a specific date window.
 * - Full calendar months within the window equal exactly 100% of the monthly amount.
 * - Partial months calculate the exact proportion: daysInMonthOverlap / daysInThatCalendarMonth.
 * - Supports MONTHLY, QUARTERLY, ANNUAL, CUSTOM, and ONE_TIME.
 */
export function calculateProratedManualCost(entry, windowStart, windowEnd) {
  if (entry.isActive === false) {
    return { baseAmount: 0, taxAmount: 0, totalAmount: 0, eligibleItc: 0 };
  }

  const wStart = new Date(windowStart + 'T00:00:00Z');
  const wEnd = new Date(windowEnd + 'T23:59:59Z');
  const eFrom = new Date(entry.effectiveFrom + 'T00:00:00Z');
  const eTo = entry.effectiveTo ? new Date(entry.effectiveTo + 'T23:59:59Z') : new Date('2099-12-31T23:59:59Z');

  // Check overlap
  const overlapStart = new Date(Math.max(wStart.getTime(), eFrom.getTime()));
  const overlapEnd = new Date(Math.min(wEnd.getTime(), eTo.getTime()));

  if (overlapStart.getTime() > overlapEnd.getTime()) {
    return { baseAmount: 0, taxAmount: 0, totalAmount: 0, eligibleItc: 0, proratedDays: 0 };
  }

  const overlapDays = countDays(overlapStart, overlapEnd);

  // 1. ONE_TIME: Falls within window
  if (!entry.isRecurring || entry.recurrenceFrequency === RECURRENCE_FREQUENCY.ONE_TIME) {
    if (eFrom.getTime() >= wStart.getTime() && eFrom.getTime() <= wEnd.getTime()) {
      return {
        baseAmount: entry.baseAmount,
        taxAmount: entry.taxAmount,
        totalAmount: entry.amount,
        eligibleItc: entry.itcEligible ? entry.taxAmount : 0,
        proratedDays: 1
      };
    }
    return { baseAmount: 0, taxAmount: 0, totalAmount: 0, eligibleItc: 0, proratedDays: 0 };
  }

  // 2. Determine base monthly rate depending on recurrence frequency
  let monthlyBaseRate = entry.baseAmount;
  let monthlyTaxRate = entry.taxAmount;
  let monthlyTotalRate = entry.amount;

  if (entry.recurrenceFrequency === RECURRENCE_FREQUENCY.QUARTERLY) {
    monthlyBaseRate = entry.baseAmount / 3.0;
    monthlyTaxRate = entry.taxAmount / 3.0;
    monthlyTotalRate = entry.amount / 3.0;
  } else if (entry.recurrenceFrequency === RECURRENCE_FREQUENCY.ANNUAL) {
    monthlyBaseRate = entry.baseAmount / 12.0;
    monthlyTaxRate = entry.taxAmount / 12.0;
    monthlyTotalRate = entry.amount / 12.0;
  } else if (entry.recurrenceFrequency === RECURRENCE_FREQUENCY.CUSTOM) {
    const totalCustomDays = countDays(eFrom, eTo);
    const factor = Math.min(1.0, overlapDays / totalCustomDays);
    const proratedBase = Number((entry.baseAmount * factor).toFixed(2));
    const proratedTax = Number((entry.taxAmount * factor).toFixed(2));
    const proratedTotal = Number((entry.amount * factor).toFixed(2));
    return {
      baseAmount: proratedBase,
      taxAmount: proratedTax,
      totalAmount: proratedTotal,
      eligibleItc: entry.itcEligible ? proratedTax : 0,
      proratedDays: overlapDays
    };
  }

  // 3. Iterate Month by Month across the overlap window for exact calendar-aware proration
  let totalFactor = 0.0;

  const curYear = overlapStart.getUTCFullYear();
  const curMonth = overlapStart.getUTCMonth();
  const endYear = overlapEnd.getUTCFullYear();
  const endMonth = overlapEnd.getUTCMonth();

  for (let y = curYear; y <= endYear; y++) {
    const mStart = (y === curYear) ? curMonth : 0;
    const mEnd = (y === endYear) ? endMonth : 11;

    for (let m = mStart; m <= mEnd; m++) {
      const daysInM = getDaysInMonth(y, m);

      let firstDayInMonth = 1;
      if (y === curYear && m === curMonth) {
        firstDayInMonth = overlapStart.getUTCDate();
      }

      let lastDayInMonth = daysInM;
      if (y === endYear && m === endMonth) {
        lastDayInMonth = overlapEnd.getUTCDate();
      }

      const activeDaysInMonth = Math.max(0, lastDayInMonth - firstDayInMonth + 1);

      if (activeDaysInMonth === daysInM) {
        totalFactor += 1.0;
      } else if (activeDaysInMonth > 0) {
        totalFactor += (activeDaysInMonth / daysInM);
      }
    }
  }

  const proratedBase = Number((monthlyBaseRate * totalFactor).toFixed(2));
  const proratedTax = Number((monthlyTaxRate * totalFactor).toFixed(2));
  const proratedTotal = Number((monthlyTotalRate * totalFactor).toFixed(2));
  const eligibleItc = entry.itcEligible ? proratedTax : 0;

  return {
    baseAmount: proratedBase,
    taxAmount: proratedTax,
    totalAmount: proratedTotal,
    eligibleItc,
    proratedDays: overlapDays
  };
}

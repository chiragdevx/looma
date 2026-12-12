import React, { useState, useEffect } from 'react';
import { X, AlertCircle, Sparkles, Receipt, Calculator, CheckCircle2 } from 'lucide-react';

const CATEGORY_OPTIONS = [
  { value: 'RENT', label: 'Rent & Facilities' },
  { value: 'SALARIES', label: 'Salaries & Payroll' },
  { value: 'WAREHOUSE', label: 'Warehousing & Fulfillment Storage' },
  { value: 'SOFTWARE', label: 'Software & SaaS Tools' },
  { value: 'AGENCY_RETAINERS', label: 'Marketing Agency & Influencers' },
  { value: 'PACKAGING_OVERHEAD', label: 'Packaging Supplies & Materials' },
  { value: 'PROFESSIONAL_FEES', label: 'Legal, Accounting & Compliance' },
  { value: 'UTILITIES', label: 'Electricity & Utilities' },
  { value: 'OTHER_RECURRING', label: 'Other Recurring Expense' },
  { value: 'ONE_TIME_ADJUSTMENT', label: 'One-Time Adjustment / Expense' }
];

const TAX_SLABS = [
  { value: '0', label: '0% (Nil / Exempt / Unregistered)', rate: 0.0 },
  { value: '0.05', label: '5% (Concessional GST)', rate: 0.05 },
  { value: '0.12', label: '12% (Merchandise & Services)', rate: 0.12 },
  { value: '0.18', label: '18% (Standard Commercial GST)', rate: 0.18 },
  { value: '0.28', label: '28% (Special / Luxury GST)', rate: 0.28 }
];

export default function ExpenseEntryModal({
  isOpen,
  onClose,
  editingId,
  initialData,
  filterStartDate,
  onSave
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('RENT');
  const [rawAmount, setRawAmount] = useState('');
  const [isTaxInclusive, setIsTaxInclusive] = useState(true);
  const [taxRate, setTaxRate] = useState('0.18');
  const [itcEligible, setItcEligible] = useState(false);
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [isRecurring, setIsRecurring] = useState(true);
  const [recurrenceFrequency, setRecurrenceFrequency] = useState('MONTHLY');
  const [allocationType, setAllocationType] = useState('PORTFOLIO_OVERHEAD');
  const [allocatedSku, setAllocatedSku] = useState('');
  const [allocatedChannel, setAllocatedChannel] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [effectiveTo, setEffectiveTo] = useState('');
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Initialize or reset form state
  useEffect(() => {
    if (initialData) {
      setName(initialData.name || '');
      setCategory(initialData.category || 'RENT');
      setRawAmount(String(initialData.amount || initialData.baseAmount || ''));
      setTaxRate(initialData.taxRate !== undefined && initialData.taxRate !== null ? String(initialData.taxRate) : '0.18');
      setItcEligible(Boolean(initialData.itcEligible));
      setEvidenceUrl(initialData.evidenceUrl || '');
      setIsRecurring(initialData.isRecurring !== false);
      setRecurrenceFrequency(initialData.recurrenceFrequency || 'MONTHLY');
      setAllocationType(initialData.allocationType || 'PORTFOLIO_OVERHEAD');
      setAllocatedSku(initialData.allocatedSku || '');
      setAllocatedChannel(initialData.allocatedChannel || '');
      setEffectiveFrom(initialData.effectiveFrom || new Date().toISOString().split('T')[0]);
      setEffectiveTo(initialData.effectiveTo || '');
      setNotes(initialData.notes || '');
      setIsTaxInclusive(true);
    } else {
      setName('');
      setCategory('RENT');
      setRawAmount('');
      setTaxRate('0.18');
      setItcEligible(false);
      setEvidenceUrl('');
      setIsRecurring(true);
      setRecurrenceFrequency('MONTHLY');
      setAllocationType('PORTFOLIO_OVERHEAD');
      setAllocatedSku('');
      setAllocatedChannel('');
      setEffectiveFrom(filterStartDate || new Date().toISOString().split('T')[0]);
      setEffectiveTo('');
      setNotes('');
      setIsTaxInclusive(true);
    }
    setError(null);
  }, [initialData, filterStartDate, isOpen]);

  // Real-time automatic calculation of Base, Tax, and Gross
  const rateVal = parseFloat(taxRate) || 0.0;
  const enteredNum = parseFloat(rawAmount) || 0.0;

  let calculatedBase = 0.0;
  let calculatedTax = 0.0;
  let calculatedTotal = 0.0;

  if (enteredNum > 0) {
    if (isTaxInclusive) {
      // Entered amount is the Total Invoice (Inclusive of GST)
      calculatedTotal = enteredNum;
      if (rateVal > 0) {
        calculatedBase = Number((enteredNum / (1 + rateVal)).toFixed(2));
        calculatedTax = Number((calculatedTotal - calculatedBase).toFixed(2));
      } else {
        calculatedBase = enteredNum;
        calculatedTax = 0.0;
      }
    } else {
      // Entered amount is the Base Cost (Exclusive of GST)
      calculatedBase = enteredNum;
      calculatedTax = Number((enteredNum * rateVal).toFixed(2));
      calculatedTotal = Number((calculatedBase + calculatedTax).toFixed(2));
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name || !name.trim()) {
      setError('Please provide an expense name');
      return;
    }

    if (!enteredNum || enteredNum <= 0) {
      setError('Please enter a valid positive amount');
      return;
    }

    if (allocationType === 'PRODUCT_ALLOCATION' && (!allocatedSku || !allocatedSku.trim())) {
      setError('Please enter a valid driver SKU for product direct allocation');
      return;
    }

    if (itcEligible && calculatedTax <= 0) {
      setError('ITC eligibility requires a tax rate greater than 0%');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const payload = {
      name: name.trim(),
      category,
      amount: calculatedTotal,
      baseAmount: calculatedBase,
      taxAmount: calculatedTax,
      taxRate: rateVal,
      itcEligible: Boolean(itcEligible),
      evidenceUrl: itcEligible ? 'ITC_VERIFIED' : null,
      isRecurring: Boolean(isRecurring),
      recurrenceFrequency: isRecurring ? recurrenceFrequency : 'ONE_TIME',
      allocationType: isRecurring ? 'PORTFOLIO_OVERHEAD' : allocationType,
      allocatedSku: (!isRecurring && allocationType === 'PRODUCT_ALLOCATION') ? allocatedSku.trim().toUpperCase() : null,
      allocatedChannel: (!isRecurring && allocationType === 'CHANNEL_ALLOCATION') ? allocatedChannel.trim() : null,
      effectiveFrom: effectiveFrom || new Date().toISOString().split('T')[0],
      effectiveTo: effectiveTo ? effectiveTo : null,
      notes: notes.trim()
    };

    try {
      await onSave(payload, editingId);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save expense entry');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
      <div 
        className="modal-spring glass-panel border border-[var(--border)] rounded-3xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-[var(--text-primary)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)] bg-[var(--surface-subtle)] sticky top-0 z-10">
          <div>
            <h3 className="text-base font-bold font-display text-[var(--text-primary)]">
              {editingId ? 'Edit Overhead Expense Entry' : 'Record Operating Expense'}
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Financial entry will be calendar-prorated across reporting windows and feed EBITDA.
            </p>
          </div>
          <button
            onClick={onClose}
            className="btn-tactile p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] active:scale-[0.92]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
          
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="font-semibold">{error}</span>
            </div>
          )}

          {/* STEP 1: Expense Identification */}
          <div className="space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-[11px] text-[var(--brand-primary)]">
              Step 1: Expense Details
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1.5">
                  Expense Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Primary Warehouse Lease, SaaS Tool Subscription, Agency Retainer"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="gp-input w-full font-sans text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1.5">
                  Category <span className="text-rose-500">*</span>
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="gp-input w-full font-sans text-xs"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* STEP 2: Amount & Automatic GST Slab */}
          <div className="space-y-4 pt-4 border-t border-[var(--border)]">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wider text-[11px] text-[var(--brand-primary)]">
                Step 2: Financial Amount & GST Slab
              </div>

              {/* Inclusive vs Exclusive Switcher */}
              <div className="flex items-center p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setIsTaxInclusive(true)}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition ${
                    isTaxInclusive 
                      ? 'bg-[var(--brand-primary)] text-white shadow-xs' 
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Tax Inclusive (Total Invoice)
                </button>
                <button
                  type="button"
                  onClick={() => setIsTaxInclusive(false)}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition ${
                    !isTaxInclusive 
                      ? 'bg-[var(--brand-primary)] text-white shadow-xs' 
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Tax Exclusive (Base Cost)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1.5">
                  {isTaxInclusive ? 'Invoice Total Amount (₹)' : 'Net Base Amount (₹)'} <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-[var(--text-muted)] font-mono">
                    ₹
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    placeholder="e.g. 10500"
                    value={rawAmount}
                    onChange={(e) => setRawAmount(e.target.value)}
                    className="gp-input w-full font-mono text-sm font-bold pl-7"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1.5">
                  GST Tax Slab Rate <span className="text-rose-500">*</span>
                </label>
                <select
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  className="gp-input w-full font-sans text-xs font-semibold"
                >
                  {TAX_SLABS.map((slab) => (
                    <option key={slab.value} value={slab.value}>
                      {slab.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Live Auto-Calculation Breakdown Display */}
            <div className="p-4 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-[var(--text-primary)]">
                <div className="flex items-center gap-1.5">
                  <Calculator className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>Automatic Tax & Base Split</span>
                </div>
                <span className="text-[10px] font-mono text-[var(--brand-primary)]">
                  {rateVal > 0 ? `${(rateVal * 100).toFixed(0)}% GST Active` : '0% Tax Exempt'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-1">
                <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)] font-medium">Net Base Cost (EBITDA)</div>
                  <div className="text-sm font-extrabold font-mono text-[var(--text-primary)] mt-0.5">
                    ₹{calculatedBase.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)] font-medium">GST Tax Amount</div>
                  <div className="text-sm font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                    ₹{calculatedTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)] font-medium">Total Cash Outflow</div>
                  <div className="text-sm font-extrabold font-mono text-[var(--text-primary)] mt-0.5">
                    ₹{calculatedTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
              </div>
            </div>

            {/* Input Tax Credit (ITC) */}
            <div className="p-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between">
              <label className="flex items-center gap-2.5 cursor-pointer font-bold text-[var(--text-primary)] select-none">
                <input
                  type="checkbox"
                  checked={itcEligible}
                  onChange={(e) => setItcEligible(e.target.checked)}
                  className="rounded border-[var(--border)] text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] w-4 h-4"
                />
                <span>Input Tax Credit (ITC) Eligible</span>
              </label>
              <span className="text-[11px] text-[var(--text-muted)] font-mono">
                {itcEligible && calculatedTax > 0 ? `₹${calculatedTax.toFixed(2)} ITC Credit` : ''}
              </span>
            </div>
          </div>

          {/* STEP 3: Schedule & Window */}
          <div className="space-y-4 pt-4 border-t border-[var(--border)]">
            <div className="text-xs font-bold uppercase tracking-wider text-[11px] text-[var(--brand-primary)]">
              Step 3: Schedule & Effective Window
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1.5">Schedule Type</label>
                <select
                  value={isRecurring ? 'RECURRING' : 'ONE_TIME'}
                  onChange={(e) => setIsRecurring(e.target.value === 'RECURRING')}
                  className="gp-input w-full font-sans text-xs"
                >
                  <option value="RECURRING">Recurring Operating Expense</option>
                  <option value="ONE_TIME">One-Time Business Expense</option>
                </select>
              </div>

              {isRecurring ? (
                <div>
                  <label className="block font-bold text-[var(--text-primary)] mb-1.5">Recurrence Frequency</label>
                  <select
                    value={recurrenceFrequency}
                    onChange={(e) => setRecurrenceFrequency(e.target.value)}
                    className="gp-input w-full font-sans text-xs"
                  >
                    <option value="MONTHLY">Monthly</option>
                    <option value="QUARTERLY">Quarterly</option>
                    <option value="ANNUAL">Annual</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block font-bold text-[var(--text-primary)] mb-1.5">Allocation Target</label>
                  <select
                    value={allocationType}
                    onChange={(e) => setAllocationType(e.target.value)}
                    className="gp-input w-full font-sans text-xs"
                  >
                    <option value="PORTFOLIO_OVERHEAD">General Portfolio Overhead</option>
                    <option value="PRODUCT_ALLOCATION">Specific Product SKU</option>
                    <option value="CHANNEL_ALLOCATION">Channel Direct</option>
                  </select>
                </div>
              )}
            </div>

            {!isRecurring && allocationType === 'PRODUCT_ALLOCATION' && (
              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1.5">
                  Driver Product SKU <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. S5000"
                  value={allocatedSku}
                  onChange={(e) => setAllocatedSku(e.target.value)}
                  className="gp-input w-full font-mono text-xs uppercase"
                />
              </div>
            )}

            {!isRecurring && allocationType === 'CHANNEL_ALLOCATION' && (
              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1.5">
                  Target Channel <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Shopify, Shiprocket, Meta"
                  value={allocatedChannel}
                  onChange={(e) => setAllocatedChannel(e.target.value)}
                  className="gp-input w-full font-sans text-xs"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1.5">
                  Effective From <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="gp-input w-full font-mono text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1.5">
                  Effective To (Leave empty if ongoing)
                </label>
                <input
                  type="date"
                  value={effectiveTo}
                  onChange={(e) => setEffectiveTo(e.target.value)}
                  className="gp-input w-full font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-[var(--text-primary)] mb-1.5">
                Notes & Context (Optional)
              </label>
              <textarea
                rows="2"
                placeholder="Add invoice number, vendor details, or accounting rationale..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="gp-input w-full font-sans text-xs"
              />
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="font-semibold">{error}</span>
            </div>
          )}

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              className="gp-button-secondary text-xs px-4 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="gp-button-primary text-xs px-5 py-2 disabled:opacity-50 inline-flex items-center gap-2"
            >
              {isSubmitting ? 'Saving...' : editingId ? 'Update Operating Cost' : 'Record Operating Cost'}
            </button>
          </div>

        </form>
      </div>
    </div>
  );
}

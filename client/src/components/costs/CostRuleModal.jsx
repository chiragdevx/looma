import React, { useState, useEffect } from 'react';
import { 
  X, 
  AlertCircle, 
  Percent, 
  CircleDollarSign, 
  Calendar, 
  Layers, 
  CheckCircle2, 
  Plus, 
  Trash2, 
  Sparkles, 
  ShoppingBag, 
  Truck, 
  Megaphone, 
  Building2 
} from 'lucide-react';
import { api } from '../../utils/api';

const CHANNEL_PRESETS = [
  { id: 'SHOPIFY', label: 'Shopify', desc: 'Orders, GMV & Storefront Gateways', icon: ShoppingBag, color: 'emerald' },
  { id: 'SHIPROCKET', label: 'Shiprocket', desc: 'Freight, Deductions & Couriers', icon: Truck, color: 'blue' },
  { id: 'LORRIGO', label: 'Lorrigo', desc: 'Tracked parcels and charges', icon: Truck, color: 'blue', requiresCapabilities: true },
  { id: 'FULFILLMENT', label: 'Fulfillment Overview', desc: 'Parcels across couriers', icon: Truck, color: 'blue', requiresCapabilities: true },
  { id: 'META', label: 'Meta Ads', desc: 'Campaigns, Ad Spend & Impressions', icon: Megaphone, color: 'purple' },
  { id: 'BUSINESS_WIDE', label: 'Custom / Universal', desc: 'Flat fee or fixed subscription', icon: Building2, color: 'amber' }
];

const getFulfillmentBasis = ruleType => ruleType === 'FIXED_PER_ORDER' ? 'SHIPMENT_COUNT' : 'FREIGHT_AMOUNT';
const formatRupees = amount => Number.isFinite(amount)
  ? `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'Not Available';

export default function CostRuleModal({ 
  isOpen, 
  onClose, 
  editingRuleId, 
  initialForm, 
  capabilities = {}, 
  onSaved 
}) {
  const [ruleForm, setRuleForm] = useState(initialForm || {
    name: '',
    category: 'PAYMENT_FEES',
    description: '',
    ruleType: 'PERCENTAGE',
    sourceProvider: 'SHOPIFY',
    calculationBasis: 'SALES_AMOUNT',
    ratePercent: '2',
    fixedAmount: '',
    recurrenceFrequency: 'MONTHLY',
    filters: [{ field: 'tags', operator: 'not_contains', value: 'COD' }],
    matchMode: 'ALL',
    effectiveFrom: new Date().toISOString().split('T')[0],
    effectiveUntil: '',
    isActive: true
  });

  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);

  useEffect(() => {
    if (initialForm) {
      setRuleForm(initialForm);
    }
  }, [initialForm]);

  // Recalculate live preview whenever rule form changes in modal
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setPreviewData(null);
    setIsPreviewLoading(true);
    const timer = setTimeout(async () => {
      try {
        const response = await api.previewCostRule(ruleForm);
        if (active) setPreviewData(response?.data ?? response ?? null);
      } catch (err) {
        console.warn('Preview evaluation issue:', err.message);
      } finally {
        if (active) setIsPreviewLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    isOpen,
    ruleForm.ruleType,
    ruleForm.sourceProvider,
    ruleForm.calculationBasis,
    ruleForm.ratePercent,
    ruleForm.fixedAmount,
    ruleForm.recurrenceFrequency,
    ruleForm.filters,
    ruleForm.matchMode,
    ruleForm.effectiveFrom
  ]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!ruleForm.name || !ruleForm.name.trim()) {
      setFormError('Please enter a cost name.');
      return;
    }

    setIsSaving(true);
    setFormError(null);

    try {
      if (editingRuleId) {
        await api.updateCostRule(editingRuleId, ruleForm);
      } else {
        await api.createCostRule(ruleForm);
      }
      onSaved();
      onClose();
    } catch (err) {
      setFormError(err.message || 'Failed to save cost rule');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddFilter = () => {
    const currentProvider = ruleForm.sourceProvider || 'SHOPIFY';
    const sourceCap = capabilities[currentProvider] || {};
    const defaultField = (sourceCap.filters && sourceCap.filters[0]) || { id: 'tags', operators: [{ id: 'contains' }] };
    const defaultFieldId = defaultField.id || 'tags';
    const defaultOp = (defaultField.operators && defaultField.operators[0]?.id) || 'contains';
    const defaultVal = (defaultField.options && defaultField.options[0]) || '';
    
    setRuleForm({
      ...ruleForm,
      filters: [...ruleForm.filters, { field: defaultFieldId, operator: defaultOp, value: defaultVal }]
    });
  };

  const handleUpdateFilter = (index, field, value) => {
    const updated = [...ruleForm.filters];
    updated[index] = { ...updated[index], [field]: value };
    setRuleForm({ ...ruleForm, filters: updated });
  };

  const handleRemoveFilter = (index) => {
    const updated = ruleForm.filters.filter((_, i) => i !== index);
    setRuleForm({ ...ruleForm, filters: updated });
  };

  if (!isOpen) return null;

  const isFulfillmentRule = CHANNEL_PRESETS.some(channel => channel.id === ruleForm.sourceProvider && channel.requiresCapabilities);
  const activeProviderCapability = capabilities[ruleForm.sourceProvider] ?? {};
  const supportedFilters = activeProviderCapability.filters ?? [];
  const supportedMetrics = (activeProviderCapability.metrics ?? []).filter(metric =>
    !isFulfillmentRule || metric.id === getFulfillmentBasis(ruleForm.ruleType));
  const matchingEvents = previewData?.matchingOrders ?? previewData?.matchingRecordsCount;
  const baseAmount = ruleForm.calculationBasis === 'SUBTOTAL_AMOUNT'
    ? previewData?.matchingSubtotal
    : previewData?.matchingSales ?? previewData?.totalApplicableBaseAmount;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-150">
      <div 
        className="modal-spring glass-panel border border-[var(--border)] rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden text-[var(--text-primary)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)] bg-[var(--surface-subtle)] sticky top-0 z-10">
          <div>
            <h3 className="text-base font-bold font-display text-[var(--text-primary)]">
              {editingRuleId ? 'Edit Cost & Fee Rule' : 'Create Cost & Fee Rule'}
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Configure dynamic percentage or fixed charges applied across channels.
            </p>
          </div>
          <button
            onClick={onClose}
            className="btn-tactile p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] active:scale-[0.92]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form Content */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
          
          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* STEP 1: Cost Details */}
          <div className="space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-[11px] text-[var(--brand-primary)]">
              Step 1: Cost Identification
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1">
                  Cost Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Payment Gateway Fee, Magic Checkout"
                  value={ruleForm.name}
                  onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                  className="gp-input w-full font-sans"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-primary)] mb-1">
                  Cost Category
                </label>
                <select
                  value={ruleForm.category}
                  onChange={(e) => setRuleForm({ ...ruleForm, category: e.target.value })}
                  className="gp-input w-full font-sans"
                >
                  <option value="PAYMENT_FEES">Payment & Checkout Fees</option>
                  <option value="MARKETPLACE_FEES">Marketplace & Channel Fees</option>
                  <option value="SHIPPING_ADDONS">Shipping & Courier Surcharges</option>
                  <option value="SOFTWARE_PLATFORM">Software & SaaS Platforms</option>
                  <option value="OPERATING_COSTS">Operating & Fulfillment Costs</option>
                  <option value="MARKETING">Marketing Costs</option>
                  <option value="OTHER">Other Commercial Costs</option>
                </select>
              </div>
            </div>
          </div>

          {/* STEP 2: Charge Type */}
          <div className="space-y-3 pt-4 border-t border-[var(--border)]">
            <div className="text-xs font-bold uppercase tracking-wider text-[11px] text-[var(--brand-primary)]">
              Step 2: Charge Type
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { id: 'PERCENTAGE', label: '% Percentage', desc: 'Calculated on sales or freight', icon: Percent },
                { id: 'FIXED_PER_ORDER', label: '₹ Per Order', desc: 'Fixed fee per transaction', icon: CircleDollarSign },
                { id: 'FIXED_RECURRING', label: '₹ Recurring', desc: 'Monthly subscription', icon: Calendar },
                { id: 'ONE_TIME', label: '₹ One-Time', desc: 'Single business charge', icon: Layers }
              ].map((t) => {
                const Icon = t.icon;
                const isSelected = ruleForm.ruleType === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      const newSource = (t.id === 'FIXED_RECURRING' || t.id === 'ONE_TIME') ? 'BUSINESS_WIDE' : (ruleForm.sourceProvider || 'SHOPIFY');
                      const scoped = CHANNEL_PRESETS.some(channel => channel.id === newSource && channel.requiresCapabilities);
                      setRuleForm({
                        ...ruleForm, ruleType: t.id, sourceProvider: newSource,
                        calculationBasis: scoped ? getFulfillmentBasis(t.id) : ruleForm.calculationBasis
                      });
                    }}
                    className={`p-3 rounded-xl border text-left flex flex-col justify-between transition-all ${
                      isSelected
                        ? 'bg-[var(--brand-primary)]/10 border-[var(--brand-primary)] ring-1 ring-[var(--brand-primary)]'
                        : 'bg-[var(--surface-subtle)] border-[var(--border)] hover:border-[var(--text-muted)]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <Icon className={`w-4 h-4 ${isSelected ? 'text-[var(--brand-primary)]' : 'text-[var(--text-muted)]'}`} />
                      {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--brand-primary)]" />}
                    </div>
                    <div>
                      <div className={`font-bold font-sans text-xs ${isSelected ? 'text-[var(--brand-primary)]' : 'text-[var(--text-primary)]'}`}>
                        {t.label}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                        {t.desc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* STEP 3: Fee Amount & Rate */}
          <div className="space-y-4 pt-4 border-t border-[var(--border)]">
            <div className="text-xs font-bold uppercase tracking-wider text-[11px] text-[var(--brand-primary)]">
              Step 3: Fee Amount & Rate
            </div>

            {ruleForm.ruleType === 'PERCENTAGE' && (
              <div className="max-w-xs">
                <label className="block font-bold text-[var(--text-primary)] mb-1">
                  Rate Percentage
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    required
                    placeholder="e.g. 2 or 0.65"
                    value={ruleForm.ratePercent}
                    onChange={(e) => setRuleForm({ ...ruleForm, ratePercent: e.target.value })}
                    className="gp-input w-full font-sans pr-8 text-sm font-bold"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-[var(--text-muted)]">
                    %
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Type <strong>2</strong> for 2%, or <strong>0.65</strong> for 0.65%.
                </p>
              </div>
            )}

            {ruleForm.ruleType === 'FIXED_PER_ORDER' && (
              <div className="max-w-xs">
                <label className="block font-bold text-[var(--text-primary)] mb-1">
                  Fixed Amount Per Order / Shipment
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-[var(--text-muted)]">
                    ₹
                  </span>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    required
                    placeholder="e.g. 25"
                    value={ruleForm.fixedAmount}
                    onChange={(e) => setRuleForm({ ...ruleForm, fixedAmount: e.target.value })}
                    className="gp-input w-full font-sans pl-7 text-sm font-bold"
                  />
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Applied to each matching transaction.
                </p>
              </div>
            )}

            {ruleForm.ruleType === 'FIXED_RECURRING' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[var(--text-primary)] mb-1">
                    Subscription Amount
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-[var(--text-muted)]">
                      ₹
                    </span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      required
                      placeholder="e.g. 2000"
                      value={ruleForm.fixedAmount}
                      onChange={(e) => setRuleForm({ ...ruleForm, fixedAmount: e.target.value })}
                      className="gp-input w-full font-sans pl-7 text-sm font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[var(--text-primary)] mb-1">
                    Billing Frequency
                  </label>
                  <select
                    value={ruleForm.recurrenceFrequency}
                    onChange={(e) => setRuleForm({ ...ruleForm, recurrenceFrequency: e.target.value })}
                    className="gp-input w-full font-sans"
                  >
                    <option value="MONTHLY">Monthly</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="YEARLY">Yearly</option>
                  </select>
                </div>
              </div>
            )}

            {ruleForm.ruleType === 'ONE_TIME' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[var(--text-primary)] mb-1">
                    One-Time Amount
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-[var(--text-muted)]">
                      ₹
                    </span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      required
                      placeholder="e.g. 5000"
                      value={ruleForm.fixedAmount}
                      onChange={(e) => setRuleForm({ ...ruleForm, fixedAmount: e.target.value })}
                      className="gp-input w-full font-sans pl-7 text-sm font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[var(--text-primary)] mb-1">
                    Effective Date
                  </label>
                  <input
                    type="date"
                    required
                    value={ruleForm.effectiveFrom}
                    onChange={(e) => setRuleForm({ ...ruleForm, effectiveFrom: e.target.value })}
                    className="gp-input w-full font-sans"
                  />
                </div>
              </div>
            )}
          </div>

          {/* STEP 4: Source Channel Selection */}
          {(ruleForm.ruleType === 'PERCENTAGE' || ruleForm.ruleType === 'FIXED_PER_ORDER') && (
            <div className="space-y-4 pt-4 border-t border-[var(--border)]">
              <div className="text-xs font-bold uppercase tracking-wider text-[11px] text-[var(--brand-primary)]">
                Step 4: Target Source Channel
              </div>

              {/* Channel Selector Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {CHANNEL_PRESETS.filter(ch => !ch.requiresCapabilities || capabilities[ch.id] || ch.id === ruleForm.sourceProvider).map((ch) => {
                  const Icon = ch.icon;
                  const isSelected = ruleForm.sourceProvider === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        const sourceCap = capabilities[ch.id] || {};
                        const defaultMetric = ch.requiresCapabilities ? getFulfillmentBasis(ruleForm.ruleType) : sourceCap.metrics?.[0]?.id ?? 'SALES_AMOUNT';
                        setRuleForm({
                          ...ruleForm,
                          sourceProvider: ch.id,
                          calculationBasis: defaultMetric,
                          filters: []
                        });
                      }}
                      className={`p-2.5 rounded-xl border text-left flex flex-col justify-between transition-all ${
                        isSelected
                          ? 'bg-[var(--brand-primary)]/10 border-[var(--brand-primary)] ring-1 ring-[var(--brand-primary)]'
                          : 'bg-[var(--surface-subtle)] border-[var(--border)] hover:border-[var(--text-muted)]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <Icon className={`w-4 h-4 ${isSelected ? 'text-[var(--brand-primary)]' : 'text-[var(--text-muted)]'}`} />
                        {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--brand-primary)]" />}
                      </div>
                      <div>
                        <div className={`font-bold font-sans text-xs ${isSelected ? 'text-[var(--brand-primary)]' : 'text-[var(--text-primary)]'}`}>
                          {ch.label}
                        </div>
                        <div className="text-[9px] text-[var(--text-muted)] mt-0.5 truncate">
                          {ch.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block font-bold text-[var(--text-primary)] mb-1">
                    Calculate Cost On
                  </label>
                  <select
                    value={ruleForm.calculationBasis}
                    onChange={(e) => setRuleForm({ ...ruleForm, calculationBasis: e.target.value })}
                    className="gp-input w-full font-sans"
                  >
                    {supportedMetrics.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[var(--text-primary)] mb-1">
                    Effective From
                  </label>
                  <input
                    type="date"
                    required
                    value={ruleForm.effectiveFrom}
                    onChange={(e) => setRuleForm({ ...ruleForm, effectiveFrom: e.target.value })}
                    className="gp-input w-full font-sans"
                  />
                </div>
              </div>

              {/* Filter Builder */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[var(--text-primary)]">Filter Scope:</span>
                    <span className="text-[11px] text-[var(--text-muted)] ml-1.5">(Optional criteria)</span>
                  </div>

                  <div className="flex items-center gap-3">
                    {ruleForm.filters.length > 1 && (
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="text-[var(--text-muted)]">Match:</span>
                        <select
                          value={ruleForm.matchMode}
                          onChange={(e) => setRuleForm({ ...ruleForm, matchMode: e.target.value })}
                          className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] font-bold text-[10px]"
                        >
                          <option value="ALL">ALL conditions</option>
                          <option value="ANY">ANY condition</option>
                        </select>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleAddFilter}
                      className="px-2.5 py-1 rounded-lg border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Filter</span>
                    </button>
                  </div>
                </div>

                {ruleForm.filters.length === 0 ? (
                  <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-dashed border-[var(--border)] text-[11px] text-[var(--text-muted)] text-center">
                    No filters applied — rule applies to all {capabilities[ruleForm.sourceProvider]?.label || ruleForm.sourceProvider} records.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {ruleForm.filters.map((flt, idx) => {
                      const currentFieldObj = supportedFilters.find(sf => sf.id === flt.field) || supportedFilters[0] || {};
                      const availableOps = currentFieldObj.operators || [
                        { id: 'equals', label: 'Equals' },
                        { id: 'not_equals', label: 'Does not equal' },
                        { id: 'contains', label: 'Contains' },
                        { id: 'not_contains', label: 'Does not contain' }
                      ];

                      return (
                        <div key={idx} className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
                          <select
                            value={flt.field}
                            onChange={(e) => {
                              const newFieldId = e.target.value;
                              const fieldObj = supportedFilters.find(sf => sf.id === newFieldId) || {};
                              const firstOp = (fieldObj.operators && fieldObj.operators[0]?.id) || 'contains';
                              const firstVal = (fieldObj.options && fieldObj.options[0]) || '';
                              const updated = [...ruleForm.filters];
                              updated[idx] = { field: newFieldId, operator: firstOp, value: firstVal };
                              setRuleForm({ ...ruleForm, filters: updated });
                            }}
                            className="gp-input font-sans text-xs py-1.5 px-2 w-1/3"
                          >
                            {supportedFilters.map((sf) => (
                              <option key={sf.id} value={sf.id}>{sf.label}</option>
                            ))}
                          </select>

                          <select
                            value={flt.operator}
                            onChange={(e) => handleUpdateFilter(idx, 'operator', e.target.value)}
                            className="gp-input font-sans text-xs py-1.5 px-2 w-1/4"
                          >
                            {availableOps.map((op) => (
                              <option key={op.id} value={op.id}>{op.label}</option>
                            ))}
                          </select>

                          {currentFieldObj.type === 'ENUM' ? (
                            <select
                              value={flt.value}
                              onChange={(e) => handleUpdateFilter(idx, 'value', e.target.value)}
                              className="gp-input font-sans text-xs py-1.5 px-2 flex-1"
                            >
                              {(currentFieldObj.options || []).map((opt) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              placeholder="Value..."
                              value={flt.value}
                              onChange={(e) => handleUpdateFilter(idx, 'value', e.target.value)}
                              className="gp-input font-sans text-xs py-1.5 px-2 flex-1"
                            />
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveFilter(idx)}
                            className="p-1.5 text-[var(--text-muted)] hover:text-rose-500 rounded-lg hover:bg-[var(--surface)] transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 5: Live Impact Preview */}
          <div className="p-4 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
                <Sparkles className="w-4 h-4 text-[var(--brand-primary)]" />
                <span>Live Impact Simulation (Last 30 Days)</span>
              </div>
              {isPreviewLoading && (
                <span className="text-[10px] text-[var(--text-muted)] font-mono animate-pulse">
                  Evaluating against live ledger...
                </span>
              )}
            </div>

            {previewData ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)] font-medium">Matching Events</div>
                  <div className="text-base font-extrabold font-mono text-[var(--text-primary)] mt-0.5">
                    {matchingEvents?.toLocaleString('en-IN') ?? 'Not Available'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)] font-medium">Applicable Base</div>
                  <div className="text-base font-extrabold font-mono text-[var(--text-primary)] mt-0.5">
                    {isFulfillmentRule && ruleForm.calculationBasis === 'SHIPMENT_COUNT'
                      ? matchingEvents?.toLocaleString('en-IN') ?? 'Not Available'
                      : formatRupees(baseAmount)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)] font-medium">Estimated 30d Cost</div>
                  <div className="text-base font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {formatRupees(previewData.estimatedCost ?? previewData.estimatedCostAmount)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)] font-medium">Effective % of Rev</div>
                  <div className="text-base font-extrabold font-mono text-[var(--text-primary)] mt-0.5">
                    {previewData.effectiveRateOnTotalRevenue == null ? 'Not Available' : `${previewData.effectiveRateOnTotalRevenue}%`}
                  </div>
                </div>
                {previewData.note && (isFulfillmentRule || ruleForm.calculationBasis === 'DELIVERED_SALES') && (
                  <p className="col-span-full text-[11px] text-[var(--text-muted)]">{previewData.note}</p>
                )}
              </div>
            ) : (
              <div className="text-[11px] text-[var(--text-muted)]">
                Fill in the details above to preview the estimated cost impact.
              </div>
            )}
          </div>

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
              disabled={isSaving}
              className="gp-button-primary text-xs px-5 py-2 disabled:opacity-50"
            >
              {isSaving ? 'Saving Rule...' : editingRuleId ? 'Update Cost Rule' : 'Save & Activate Cost Rule'}
            </button>
          </div>

        </form>
      </div>
    </div>
  );
}

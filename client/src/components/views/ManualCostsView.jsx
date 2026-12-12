import React, { useState, useEffect } from 'react';
import { 
  Receipt, 
  Plus, 
  Trash2, 
  Edit3, 
  Edit2,
  Calendar, 
  DollarSign, 
  CheckCircle2, 
  AlertCircle, 
  ExternalLink, 
  RefreshCw,
  SlidersHorizontal,
  Building2,
  Users,
  Cpu,
  Layers,
  FileText,
  X,
  ShieldCheck,
  Percent,
  CircleDollarSign,
  ShoppingBag,
  Truck,
  Megaphone,
  Copy,
  ToggleLeft,
  ToggleRight,
  AlertTriangle
} from 'lucide-react';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import { api } from '../../utils/api';
import SectionCard from '../ui/SectionCard';
import MetricCard from '../ui/MetricCard';
import FinancialValue, { formatIndianCurrency } from '../ui/FinancialValue';
import StatusBadge from '../ui/StatusBadge';
import DataTable from '../ui/DataTable';
import InfoTooltip from '../InfoTooltip';
import Tabs from '../ui/Tabs';
import CostRuleModal from '../costs/CostRuleModal';
import ExpenseEntryModal from '../costs/ExpenseEntryModal';

export default function ManualCostsView() {
  const { filterParams } = useGlobalFilters();
  const { isDataRefreshing, startRefreshing, stopRefreshing } = useSyncContext();
  const [activeTab, setActiveTabState] = useState(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('tab');
      if (p && ['rules', 'overheads'].includes(p)) return p;
      try {
        const saved = localStorage.getItem('looma_costs_tab');
        if (saved && ['rules', 'overheads'].includes(saved)) return saved;
      } catch (e) {}
    }
    return 'rules';
  });

  const setActiveTab = (tab) => {
    setActiveTabState(tab);
    try {
      localStorage.setItem('looma_costs_tab', tab);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', tab);
        window.history.replaceState(null, '', url.pathname + url.search);
      }
    } catch (e) {}
  };

  // ----------------------------------------------------
  // TAB 1: DYNAMIC COST & FEE RULES STATE
  // ----------------------------------------------------
  const [costRules, setCostRules] = useState([]);
  const [overlaps, setOverlaps] = useState([]);
  const [capabilities, setCapabilities] = useState({});
  const [isRulesLoading, setIsRulesLoading] = useState(true);
  const [rulesError, setRulesError] = useState(null);

  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState(null);
  const [editingRuleForm, setEditingRuleForm] = useState(null);

  // ----------------------------------------------------
  // TAB 2: FIXED OVERHEADS & EXPENSES STATE
  // ----------------------------------------------------
  const [costs, setCosts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [isCostsLoading, setIsCostsLoading] = useState(true);
  const [costsError, setCostsError] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('ALL');

  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState(null);
  const [editingExpenseData, setEditingExpenseData] = useState(null);

  // ----------------------------------------------------
  // DELETE CONFIRMATION STATE
  // ----------------------------------------------------
  const [deleteTarget, setDeleteTarget] = useState(null); // { type: 'rule' | 'expense', id, name }
  const [isDeleting, setIsDeleting] = useState(false);

  // Load Cost Rules on mount or tab change
  useEffect(() => {
    loadCostRules();
  }, []);

  // Load Manual Costs when filters or category change
  useEffect(() => {
    loadManualCosts();
  }, [filterParams.startDate, filterParams.endDate, selectedCategory]);

  const loadCostRules = async () => {
    if (costRules.length === 0) setIsRulesLoading(true);
    else if (startRefreshing) startRefreshing(0);
    setRulesError(null);
    try {
      const res = await api.getCostRules();
      if (Array.isArray(res)) {
        setCostRules(res);
      } else if (res && Array.isArray(res.data)) {
        setCostRules(res.data);
        setOverlaps(res.overlaps || []);
        setCapabilities(res.capabilities || {});
      }

      if (!capabilities || Object.keys(capabilities).length === 0) {
        try {
          const capRes = await api.getCostRuleCapabilities();
          if (capRes) {
            setCapabilities(capRes.capabilities || {});
          }
        } catch (e) {}
      }
    } catch (err) {
      console.error('Failed to load cost rules:', err);
      setRulesError(err.message || 'Failed to load cost rules');
    } finally {
      setIsRulesLoading(false);
      if (stopRefreshing) stopRefreshing();
    }
  };

  const loadManualCosts = async () => {
    if (costs.length === 0) setIsCostsLoading(true);
    else if (startRefreshing) startRefreshing(0);
    setCostsError(null);
    try {
      const res = await api.getManualCosts({
        startDate: filterParams.startDate,
        endDate: filterParams.endDate,
        category: selectedCategory !== 'ALL' ? selectedCategory : undefined
      });
      const items = Array.isArray(res) ? res : (res?.data || []);
      const summaryData = res?.summary || null;
      setCosts(items);
      setSummary(summaryData);
    } catch (err) {
      console.error('Failed to load manual costs:', err);
      setCostsError(err.message || 'Failed to load operating expenses');
    } finally {
      setIsCostsLoading(false);
      if (stopRefreshing) stopRefreshing();
    }
  };

  // ----------------------------------------------------
  // COST RULE HANDLERS
  // ----------------------------------------------------
  const handleOpenAddRule = () => {
    setEditingRuleId(null);
    setEditingRuleForm({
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
    setIsRuleModalOpen(true);
  };

  const handleOpenEditRule = (rule) => {
    setEditingRuleId(rule.id);
    setEditingRuleForm({
      name: rule.name || '',
      category: rule.category || 'PAYMENT_FEES',
      description: rule.description || '',
      ruleType: rule.ruleType || 'PERCENTAGE',
      sourceProvider: rule.sourceProvider || 'SHOPIFY',
      calculationBasis: rule.calculationBasis || 'SALES_AMOUNT',
      ratePercent: rule.ratePercent !== null && rule.ratePercent !== undefined ? String(rule.ratePercent) : '2',
      fixedAmount: rule.fixedAmount !== null && rule.fixedAmount !== undefined ? String(rule.fixedAmount) : '',
      recurrenceFrequency: rule.recurrenceFrequency || 'MONTHLY',
      filters: Array.isArray(rule.filters) && rule.filters.length > 0 ? rule.filters : [],
      matchMode: rule.matchMode || 'ALL',
      effectiveFrom: rule.effectiveFrom || new Date().toISOString().split('T')[0],
      effectiveUntil: rule.effectiveUntil || '',
      isActive: rule.isActive !== false
    });
    setIsRuleModalOpen(true);
  };

  const handleToggleRule = async (id) => {
    try {
      await api.toggleCostRule(id);
      await loadCostRules();
    } catch (err) {
      alert(`Failed to update rule status: ${err.message}`);
    }
  };

  const handleDuplicateRule = async (id) => {
    try {
      await api.duplicateCostRule(id);
      await loadCostRules();
    } catch (err) {
      alert(`Failed to duplicate rule: ${err.message}`);
    }
  };

  const handleDeleteRule = (id, name) => {
    setDeleteTarget({ type: 'rule', id, name });
  };

  const handleResetDefaults = async () => {
    try {
      setIsRulesLoading(true);
      await api.resetDefaultCostRules();
      await loadCostRules();
    } catch (err) {
      alert(`Failed to restore default rules: ${err.message}`);
    } finally {
      setIsRulesLoading(false);
    }
  };

  // ----------------------------------------------------
  // FIXED EXPENSE HANDLERS
  // ----------------------------------------------------
  const handleOpenAddExpense = () => {
    setEditingExpenseId(null);
    setEditingExpenseData({
      name: '',
      category: 'RENT',
      amount: '',
      taxAmount: '0',
      taxRate: '0.18',
      itcEligible: false,
      isRecurring: true,
      recurrenceFrequency: 'MONTHLY',
      effectiveFrom: filterParams.startDate || new Date().toISOString().split('T')[0],
      effectiveTo: '',
      allocationType: 'PORTFOLIO_OVERHEAD',
      allocatedSku: '',
      notes: '',
      evidenceUrl: ''
    });
    setIsExpenseModalOpen(true);
  };

  const handleOpenEditExpense = (cost) => {
    setEditingExpenseId(cost.id);
    setEditingExpenseData({
      name: cost.name,
      category: cost.category,
      amount: cost.amount || cost.baseAmount,
      taxAmount: cost.taxAmount || '0',
      taxRate: cost.taxRate ? String(cost.taxRate) : '0.18',
      itcEligible: cost.itcEligible || false,
      isRecurring: cost.isRecurring || false,
      recurrenceFrequency: cost.recurrenceFrequency || 'MONTHLY',
      effectiveFrom: cost.effectiveFrom || '',
      effectiveTo: cost.effectiveTo || '',
      allocationType: cost.allocationType || 'PORTFOLIO_OVERHEAD',
      allocatedSku: cost.allocatedSku || '',
      notes: cost.notes || '',
      evidenceUrl: cost.evidenceUrl || ''
    });
    setIsExpenseModalOpen(true);
  };

  const handleSaveExpense = async (formData, editingId) => {
    if (editingId) {
      await api.updateManualCost(editingId, formData);
    } else {
      await api.createManualCost(formData);
    }
    await loadManualCosts();
  };

  const handleDeleteExpense = (id, name) => {
    setDeleteTarget({ type: 'expense', id, name });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.type === 'rule') {
        await api.deleteCostRule(deleteTarget.id);
        await loadCostRules();
      } else {
        await api.deleteManualCost(deleteTarget.id);
        await loadManualCosts();
      }
      setDeleteTarget(null);
    } catch (err) {
      alert(`Failed to delete: ${err.message}`);
    } finally {
      setIsDeleting(false);
    }
  };

  const tabs = [
    { id: 'rules', label: 'Cost & Fee Rules', icon: Percent, badge: `${costRules.filter(r => r.isActive).length} Active` },
    { id: 'overheads', label: 'Fixed Overheads & Expenses', icon: Receipt, badge: `${costs.length} Entries` }
  ];

  const categoriesList = [
    { id: 'ALL', label: 'All Overheads' },
    { id: 'RENT', label: 'Rent' },
    { id: 'SALARIES', label: 'Salaries' },
    { id: 'WAREHOUSE', label: 'Warehouse' },
    { id: 'SOFTWARE', label: 'Software & Tools' },
    { id: 'AGENCY_RETAINERS', label: 'Marketing Agency' },
    { id: 'PACKAGING_OVERHEAD', label: 'Packaging' },
    { id: 'PROFESSIONAL_FEES', label: 'Legal & Accounting' },
    { id: 'UTILITIES', label: 'Utilities' },
    { id: 'OTHER_RECURRING', label: 'Other Overheads' }
  ];

  const costColumns = [
    {
      header: 'Expense / Description',
      accessor: 'name',
      render: (row) => (
        <div className="space-y-0.5">
          <div className="font-bold text-[var(--text-primary)]">{row.name}</div>
          <span className="text-[10px] font-mono text-[var(--text-muted)] uppercase">
            {row.category}
          </span>
        </div>
      )
    },
    {
      header: (
        <div className="flex items-center gap-1.5">
          <span>Schedule</span>
          <InfoTooltip text="Recurrence frequency (Monthly, Quarterly, Annual, or One-Time)" />
        </div>
      ),
      accessor: 'isRecurring',
      render: (row) => (
        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
          row.isRecurring 
            ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20' 
            : 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20'
        }`}>
          {row.isRecurring ? `Recurring (${row.recurrenceFrequency})` : 'One-Time'}
        </span>
      )
    },
    {
      header: (
        <div className="flex items-center gap-1.5">
          <span>Allocation Target</span>
          <InfoTooltip text="Whether cost is absorbed across portfolio or tied directly to a specific driver SKU" />
        </div>
      ),
      accessor: 'allocationType',
      render: (row) => (
        <div>
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            {row.allocationType === 'PRODUCT_DIRECT' ? 'Direct Product' : row.allocationType === 'CHANNEL_DIRECT' ? 'Channel Direct' : 'Portfolio Overhead'}
          </div>
          {row.allocatedSku && (
            <span className="text-[10px] font-mono text-[var(--brand-primary)]">
              SKU: {row.allocatedSku}
            </span>
          )}
        </div>
      )
    },
    {
      header: (
        <div className="flex items-center gap-1.5">
          <span>Effective Window</span>
          <InfoTooltip text="Active date span over which this operational cost applies" />
        </div>
      ),
      accessor: 'effectiveFrom',
      render: (row) => {
        const isOutside = Number(row.proratedBaseAmount ?? 0) <= 0 || (row.proratedDays !== undefined && Number(row.proratedDays) <= 0);

        return (
          <div className="space-y-1">
            <div className="text-xs font-mono text-[var(--text-secondary)]">
              {row.effectiveFrom} {row.effectiveTo ? `→ ${row.effectiveTo}` : '→ Ongoing'}
            </div>
            {isOutside ? (
              <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                Outside Window
              </span>
            ) : (
              <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                {row.proratedDays ? `${row.proratedDays}d Active in Window` : 'Active in Window'}
              </span>
            )}
          </div>
        );
      }
    },
    {
      header: (
        <div className="flex items-center justify-end gap-1.5">
          <span>Invoice Total</span>
          <InfoTooltip text="Gross committed invoice outflow including tax and ITC" />
        </div>
      ),
      accessor: 'amount',
      align: 'right',
      render: (row) => (
        <div className="text-right">
          <FinancialValue value={row.amount ?? row.baseAmount} size="sm" />
          {row.itcEligible && (
            <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold">
              ITC: ₹{row.taxAmount || 0}
            </div>
          )}
        </div>
      )
    },
    {
      header: (
        <div className="flex items-center justify-end gap-1.5">
          <span>Prorated Base in Window</span>
          <InfoTooltip metricKey="proratedBaseOverhead" />
        </div>
      ),
      accessor: 'proratedBaseAmount',
      align: 'right',
      render: (row) => (
        <FinancialValue 
          value={row.proratedBaseAmount ?? row.baseAmount ?? row.amount} 
          size="sm" 
          colorTone="brand"
        />
      )
    },
    {
      header: 'Actions',
      align: 'center',
      sticky: 'right',
      headerClassName: 'w-[90px] min-w-[90px]',
      cellClassName: 'w-[90px] min-w-[90px]',
      render: (row) => (
        <div className="flex items-center justify-center gap-1.5">
          <button
            onClick={() => handleOpenEditExpense(row)}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] transition cursor-pointer"
            title="Edit Expense"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => handleDeleteExpense(row.id, row.name)}
            className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-500/10 transition cursor-pointer"
            title="Delete Expense"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div 
      className={`p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto space-y-6 ${isRulesLoading || isCostsLoading || isDataRefreshing ? 'is-refreshing-data' : ''}`}
      data-refreshing={isRulesLoading || isCostsLoading || isDataRefreshing ? 'true' : 'false'}
    >
      
      {/* Top Workspace Tab Switcher */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <Tabs 
          tabs={tabs}
          activeTab={activeTab}
          onChange={setActiveTab}
        />
      </div>

      {/* ============================================================== */}
      {/* TAB 1: DYNAMIC COST & FEE RULES */}
      {/* ============================================================== */}
      {activeTab === 'rules' && (
        <div className="space-y-6">
          
          {/* Top Action Bar */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[10px] font-mono font-bold uppercase px-2.5 py-1 rounded-full bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 border border-[var(--border)]">
              {costRules.filter(r => r.isActive).length} Active Cost Rules Configured
            </span>

            <div className="flex items-center gap-2">
              <button
                onClick={handleResetDefaults}
                disabled={isRulesLoading}
                className="gp-button-secondary text-xs py-2 px-3 shadow-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title="Restore standard 2% Payment Gateway and 0.65% Magic Checkout templates"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRulesLoading ? 'animate-spin' : ''}`} />
                <span>Restore Defaults</span>
              </button>
              <button
                onClick={handleOpenAddRule}
                className="gp-button-primary text-xs py-2 px-4 shadow-xs inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Cost Rule</span>
              </button>
            </div>
          </div>

          {/* Overlapping Rules Warning Banner */}
          {overlaps && overlaps.length > 0 && (
            <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4" />
                <span>Overlapping Rule Notice</span>
              </div>
              <div className="text-xs text-amber-800 dark:text-amber-200/90 space-y-1">
                {overlaps.map((o, idx) => (
                  <p key={idx} className="leading-relaxed">
                    • {o.message}
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* Cost Rules Cards Grid */}
          {isRulesLoading ? (
            <div className="p-12 text-center text-xs text-[var(--text-muted)] bg-[var(--surface)] rounded-2xl border border-[var(--border)]">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-[var(--brand-primary)]" />
              <span>Loading commercial cost rules...</span>
            </div>
          ) : rulesError ? (
            <div className="p-6 text-center text-xs text-rose-600 bg-rose-500/10 rounded-2xl border border-rose-500/20">
              <AlertCircle className="w-5 h-5 mx-auto mb-1.5" />
              <span>Failed to load cost rules: {rulesError}</span>
            </div>
          ) : costRules.length === 0 ? (
            <div className="p-12 text-center bg-[var(--surface)] rounded-2xl border border-dashed border-[var(--border)] space-y-3">
              <Percent className="w-8 h-8 mx-auto text-[var(--text-muted)] opacity-50" />
              <div className="text-sm font-bold text-[var(--text-primary)]">No Cost Rules Configured</div>
              <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                Set up payment gateway rates, checkout fees, order handling fees, or fixed software subscriptions to drive accurate P&L calculations.
              </p>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  onClick={handleResetDefaults}
                  disabled={isRulesLoading}
                  className="gp-button-secondary text-xs py-2 px-4 inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRulesLoading ? 'animate-spin' : ''}`} />
                  <span>Restore Standard Rules</span>
                </button>
                <button
                  onClick={handleOpenAddRule}
                  className="gp-button-primary text-xs py-2 px-4 inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Your First Cost Rule</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {costRules.map((rule) => {
                const isShopify = (rule.sourceProvider || '').toUpperCase() === 'SHOPIFY';
                const isShiprocket = (rule.sourceProvider || '').toUpperCase() === 'SHIPROCKET';
                const isMeta = (rule.sourceProvider || '').toUpperCase() === 'META';

                return (
                  <div
                    key={rule.id}
                    className={`flex flex-col justify-between p-5 rounded-2xl border transition-all ${
                      rule.isActive
                        ? 'bg-[var(--surface)] border-[var(--border)] shadow-2xs hover:border-[var(--brand-primary)]/40'
                        : 'bg-[var(--surface-subtle)] border-[var(--border)] opacity-60'
                    }`}
                  >
                    <div>
                      {/* Top Row: Name + Status Badge */}
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-bold text-sm text-[var(--text-primary)]">
                              {rule.name}
                            </h3>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded font-bold bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text-muted)]">
                              {isShopify ? 'Shopify' : isShiprocket ? 'Shiprocket' : isMeta ? 'Meta Ads' : 'Universal'}
                            </span>
                          </div>
                          <span className="inline-block text-[10px] font-medium text-[var(--text-muted)] bg-[var(--surface-subtle)] px-2 py-0.5 rounded mt-1 border border-[var(--border)]">
                            {rule.categoryLabel || rule.category}
                          </span>
                        </div>

                        <StatusBadge 
                          status={rule.isActive ? 'ACTIVE' : 'INACTIVE'} 
                          label={rule.isActive ? 'ACTIVE' : 'INACTIVE'} 
                          size="xs" 
                        />
                      </div>

                      {/* Formula / Description Box */}
                      <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-xs text-[var(--text-secondary)] font-mono leading-relaxed mt-3">
                        {rule.summaryText || rule.description || 'Configured dynamic commercial rule.'}
                      </div>

                      {/* Estimated Impact */}
                      <div className="flex items-center justify-between text-xs mt-4 pt-3 border-t border-[var(--border)]">
                        <span className="text-[var(--text-muted)]">Estimated (30 Days):</span>
                        <span className="font-mono font-extrabold text-[var(--text-primary)]">
                          {rule.estimatedCostAmount !== null && rule.estimatedCostAmount !== undefined
                            ? `₹${Number(rule.estimatedCostAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : '—'}
                        </span>
                      </div>
                    </div>

                    {/* Bottom Action Controls */}
                    <div className="flex items-center justify-between pt-4 mt-4 border-t border-[var(--border)]">
                      <button
                        onClick={() => handleOpenEditRule(rule)}
                        className="text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)] flex items-center gap-1.5 transition"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleDuplicateRule(rule.id)}
                          className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg hover:bg-[var(--surface-subtle)] transition"
                          title="Duplicate Rule"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={() => handleToggleRule(rule.id)}
                          className={`p-1.5 rounded-lg transition ${
                            rule.isActive
                              ? 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-500/10'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]'
                          }`}
                          title={rule.isActive ? 'Deactivate Rule' : 'Activate Rule'}
                        >
                          {rule.isActive ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
                        </button>

                        <button
                          onClick={() => handleDeleteRule(rule.id, rule.name)}
                          className="p-1.5 text-[var(--text-muted)] hover:text-rose-500 rounded-lg hover:bg-rose-500/10 transition"
                          title="Delete Rule"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 2: FIXED OVERHEADS & EXPENSES REGISTER */}
      {/* ============================================================== */}
      {activeTab === 'overheads' && (() => {
        const totalProratedBase = summary?.totalProratedBaseAmount ?? summary?.totalBaseAmount ?? 
          costs.reduce((sum, c) => sum + (Number(c.proratedBaseAmount ?? c.proratedInWindow?.baseAmount ?? 0)), 0);

        const totalItc = summary?.totalItcAmount ?? summary?.totalEligibleItc ?? 
          costs.reduce((sum, c) => sum + (Number(c.proratedInWindow?.eligibleItc ?? (c.itcEligible ? (c.proratedInWindow?.taxAmount ?? c.taxAmount ?? 0) : 0))), 0);

        const totalGross = summary?.totalGrossAmount ?? 
          costs.reduce((sum, c) => sum + (Number(c.proratedInWindow?.totalAmount ?? c.amount ?? 0)), 0);

        return (
          <div className="space-y-6">
            
            {/* Top Action Bar */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="text-[10px] font-mono font-bold uppercase px-2.5 py-1 rounded-full bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 border border-[var(--border)]">
                {costs.length} Active Ledger Entries
              </span>

              <button
                onClick={handleOpenAddExpense}
                className="gp-button-primary text-xs py-2 px-4 shadow-xs inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>Record Expense Entry</span>
              </button>
            </div>

            {/* Error Banner */}
            {costsError && (
              <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 flex items-center justify-between text-xs text-rose-700 dark:text-rose-300">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>{costsError}</span>
                </div>
                <button 
                  onClick={loadManualCosts}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-bold transition flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* Headline 4 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                title="Active Overhead Entries"
                value={costs.length}
                type="number"
                provenance="MANUAL_VERIFIED"
                subtitle="Configured ledger entries"
                icon={Receipt}
              />
              <MetricCard
                title="Prorated Base in Window"
                value={totalProratedBase}
                type="currency"
                provenance="MANUAL_VERIFIED"
                subtitle="Overheads deducted from EBITDA"
                icon={DollarSign}
              />
              <MetricCard
                title="Invoice-Supported ITC"
                value={totalItc}
                type="currency"
                provenance="MANUAL_VERIFIED"
                subtitle="Tax credit with invoice proof"
                icon={ShieldCheck}
              />
              <MetricCard
                title="Gross Incurred Amount"
                value={totalGross}
                type="currency"
                provenance="MANUAL_VERIFIED"
                subtitle="Total committed cash outflow"
                icon={Calendar}
              />
            </div>

            {/* Operating Expenses Table */}
            <SectionCard
              title="Operating Overheads Register"
              subtitle="Full calendar-aware proration and invoice audit trail"
              actions={
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
                  {categoriesList.map(cat => (
                    <button
                      key={cat.id}
                      onClick={() => setSelectedCategory(cat.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                        selectedCategory === cat.id
                          ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] shadow-xs'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              }
            >
              <DataTable 
                columns={costColumns}
                data={costs}
                keyField="id"
                showSearch={true}
                searchPlaceholder="Search overheads by name or SKU..."
                pageSize={10}
                isLoading={isCostsLoading}
                emptyMessage="No manual overheads recorded for this reporting period."
              />
            </SectionCard>
          </div>
        );
      })()}

      {/* Cost Rule Modal */}
      <CostRuleModal
        isOpen={isRuleModalOpen}
        onClose={() => setIsRuleModalOpen(false)}
        editingRuleId={editingRuleId}
        initialForm={editingRuleForm}
        capabilities={capabilities}
        onSaved={loadCostRules}
      />

      {/* Expense Entry Modal */}
      <ExpenseEntryModal
        isOpen={isExpenseModalOpen}
        onClose={() => setIsExpenseModalOpen(false)}
        editingId={editingExpenseId}
        initialData={editingExpenseData}
        filterStartDate={filterParams.startDate}
        onSave={handleSaveExpense}
      />

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-md animate-in fade-in duration-150">
          <div 
            className="modal-spring bg-[var(--surface)] border border-[var(--border)] rounded-3xl w-full max-w-md overflow-hidden shadow-2xl space-y-5 p-6"
            role="dialog"
            aria-modal="true"
          >
            {/* Header */}
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold font-sans text-[var(--text-primary)]">
                    {deleteTarget.type === 'rule' ? 'Delete Cost Rule?' : 'Delete Operating Cost?'}
                  </h3>
                  <p className="text-xs font-sans text-[var(--text-muted)] truncate max-w-[260px]">
                    {deleteTarget.name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="btn-tactile p-1.5 rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Message */}
            <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-2xl p-4 space-y-2 text-xs font-sans text-[var(--text-secondary)]">
              <p>
                Are you sure you want to permanently delete <strong className="text-[var(--text-primary)]">"{deleteTarget.name}"</strong>?
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {deleteTarget.type === 'rule' 
                  ? 'This fee rule will be removed and no longer applied to incoming orders.'
                  : 'This operating cost will be removed from your active overheads and P&L calculations.'}
              </p>
            </div>

            {/* Action buttons */}
            <div className="flex items-center justify-end gap-3 pt-1 font-sans">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="btn-tactile gp-button-secondary text-xs px-4 py-2.5 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="btn-tactile text-xs font-bold font-sans py-2.5 px-4 rounded-xl text-white bg-rose-600 hover:bg-rose-700 transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>{isDeleting ? 'Deleting…' : deleteTarget.type === 'rule' ? 'Delete Rule' : 'Delete Expense'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Check,
  AlertCircle,
  RefreshCw,
  Search,
  Plus,
  Trash2,
  Filter,
  Layers,
  ChevronDown,
  ArrowRight,
  Sparkles,
  RotateCcw,
  CheckCircle2,
  Image as ImageIcon,
  HelpCircle,
  PieChart,
  Megaphone,
  Crosshair,
  Sliders,
  SlidersHorizontal,
  Package,
  Info
} from 'lucide-react';
import { api } from '../../utils/api';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import ProviderLogo from '../ui/ProviderLogo';

const SCOPE_OPTIONS = [
  { id: 'campaign_name', label: 'Campaign', fullLabel: 'Campaign Name', icon: Megaphone },
  { id: 'adset_name', label: 'Ad Set', fullLabel: 'Ad Set Name', icon: Layers },
  { id: 'ad_name', label: 'Ad Creative', fullLabel: 'Ad Name', icon: Crosshair }
];

const CONDITION_OPTIONS = [
  { id: 'CONTAINS', label: 'Contains' },
  { id: 'EQUALS', label: 'Equals' },
  { id: 'STARTS_WITH', label: 'Starts with' },
  { id: 'NOT_CONTAINS', label: 'Doesn\'t contain' }
];

export default function MetaAttributionModal({
  isOpen,
  onClose,
  onAttributionChanged
}) {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // Data states
  const [rules, setRules] = useState([]);
  const [products, setProducts] = useState([]);
  const [entities, setEntities] = useState({ campaigns: [], adsets: [], ads: [] });
  const [summary, setSummary] = useState(null);

  // Form states
  const [selectedScope, setSelectedScope] = useState('campaign_name');
  const [selectedCondition, setSelectedCondition] = useState('CONTAINS');
  const [patternInput, setPatternInput] = useState('');
  const [selectedProduct, setSelectedProduct] = useState(null);

  // Dropdown UI states
  const [productDropdownOpen, setProductDropdownOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [entityDropdownOpen, setEntityDropdownOpen] = useState(false);
  const [ruleSearch, setRuleSearch] = useState('');

  const productDropdownRef = useRef(null);
  const entityDropdownRef = useRef(null);
  const searchInputRef = useRef(null);

  let globalFilters = {};
  try {
    globalFilters = useGlobalFilters();
  } catch (e) {}
  const { startDate, endDate, datePreset } = globalFilters;

  // Load all required data: products (guaranteed catalog), configured rules, entities, and summary
  const loadData = async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    else setRefreshing(true);
    setError(null);

    try {
      const summaryParams = { startDate, endDate, preset: datePreset };
      const [rulesRes, prodsRes, entitiesRes, summaryRes] = await Promise.all([
        api.getAttributionRules().catch(() => null),
        api.getProducts().catch(() => []),
        api.getAttributionEntities().catch(() => null),
        api.getAttributionSummary(summaryParams).catch(() => null)
      ]);

      // 1. Build canonical product list from getProducts or rulesRes
      const rawCatalog = (Array.isArray(prodsRes) && prodsRes.length > 0)
        ? prodsRes
        : (rulesRes?.products || rulesRes?.data || []);

      const normalizedProducts = rawCatalog.map(p => ({
        id: p.id || p.productId || p.shopify_variant_id,
        productId: p.id || p.productId || p.shopify_variant_id,
        title: p.name || p.title || p.productName || 'Untitled Product',
        name: p.name || p.title || p.productName || 'Untitled Product',
        sku: p.sku || 'NO-SKU',
        variant_title: p.variant_title || null,
        shopify_product_id: p.shopify_product_id || null,
        shopify_variant_id: p.shopify_variant_id || null,
        status: p.status || 'active',
        imageUrl: p.image_url || p.imageUrl || p.featured_image_url || null,
        featured_image_url: p.featured_image_url || p.image_url || null,
        price: p.price ?? Number(p.prepaid_price || p.cod_price || 0),
        rules: Array.isArray(p.rules) ? p.rules : (p.meta_rules ? JSON.parse(p.meta_rules || '[]') : [])
      }));

      // Sort: Active products first, then alphabetical
      normalizedProducts.sort((a, b) => {
        if (a.status === 'active' && b.status !== 'active') return -1;
        if (a.status !== 'active' && b.status === 'active') return 1;
        return a.title.localeCompare(b.title);
      });

      setProducts(normalizedProducts);

      // 2. Rules
      if (rulesRes && Array.isArray(rulesRes.rules)) {
        setRules(rulesRes.rules);
      } else {
        const flat = [];
        normalizedProducts.forEach(p => {
          (p.rules || []).forEach((r, idx) => {
            flat.push({
              productId: p.id,
              productTitle: p.title,
              sku: p.sku,
              variant_title: p.variant_title || null,
              shopify_product_id: p.shopify_product_id || null,
              shopify_variant_id: p.shopify_variant_id || null,
              imageUrl: p.imageUrl,
              price: p.price,
              ruleIndex: idx,
              scope: r.scope || r.field || 'campaign_name',
              condition: r.condition || r.operator || 'CONTAINS',
              pattern: r.pattern || r.value || ''
            });
          });
        });
        setRules(flat);
      }

      // 3. Entities
      if (entitiesRes) {
        const entData = entitiesRes.data || entitiesRes;
        setEntities({
          campaigns: entData.campaigns || [],
          adsets: entData.adsets || [],
          ads: entData.ads || []
        });
      }

      // 4. Summary
      if (summaryRes) {
        const sumData = summaryRes.data || summaryRes;
        setSummary(sumData);
      }
    } catch (err) {
      console.error('Failed to load attribution data:', err);
      setError(err.message || 'Failed to load attribution rules.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadData();
      setSuccessMessage(null);
      setError(null);
      setPatternInput('');
      setSelectedProduct(null);
      setConfirmResetOpen(false);
      setProductSearch('');
      setProductDropdownOpen(false);
      setEntityDropdownOpen(false);
    }
  }, [isOpen]);

  // Focus search input on product dropdown open
  useEffect(() => {
    if (productDropdownOpen && searchInputRef.current) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
  }, [productDropdownOpen]);

  // Close dropdowns on click outside
  useEffect(() => {
    function handleClickOutside(e) {
      if (productDropdownRef.current && !productDropdownRef.current.contains(e.target)) {
        setProductDropdownOpen(false);
      }
      if (entityDropdownRef.current && !entityDropdownRef.current.contains(e.target)) {
        setEntityDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filtered live entities for the current scope
  const availableEntities = useMemo(() => {
    let list = [];
    if (selectedScope === 'campaign_name') list = entities.campaigns || [];
    else if (selectedScope === 'adset_name') list = entities.adsets || [];
    else if (selectedScope === 'ad_name') list = entities.ads || [];

    if (!patternInput.trim()) return list.slice(0, 20);
    const q = patternInput.toLowerCase().trim();
    return list.filter(item => (item.name || '').toLowerCase().includes(q)).slice(0, 20);
  }, [selectedScope, entities, patternInput]);

  // Group products by parent Shopify Product (or by title/name)
  const productGroups = useMemo(() => {
    const map = new Map();

    for (const p of products) {
      const groupKey = p.shopify_product_id ? `sp_${p.shopify_product_id}` : `name_${(p.title || p.name).trim().toLowerCase()}`;

      if (!map.has(groupKey)) {
        map.set(groupKey, {
          key: groupKey,
          shopify_product_id: p.shopify_product_id,
          title: p.title || p.name,
          name: p.name || p.title,
          sku: p.sku,
          status: p.status || 'active',
          imageUrl: p.imageUrl,
          price: p.price,
          variants: []
        });
      }

      const g = map.get(groupKey);
      g.variants.push(p);

      if (p.status === 'active') g.status = 'active';
      if (!g.imageUrl && p.imageUrl) g.imageUrl = p.imageUrl;
      if (!g.price && p.price) g.price = p.price;
    }

    const list = Array.from(map.values());
    list.sort((a, b) => {
      if (a.status === 'active' && b.status !== 'active') return -1;
      if (a.status !== 'active' && b.status === 'active') return 1;
      return a.title.localeCompare(b.title);
    });

    return list;
  }, [products]);

  // Search filtered product groups
  const filteredGroups = useMemo(() => {
    if (!productSearch.trim()) return productGroups;
    const q = productSearch.toLowerCase().trim();
    return productGroups.filter(g => {
      if ((g.title || g.name || '').toLowerCase().includes(q)) return true;
      if ((g.sku || '').toLowerCase().includes(q)) return true;
      return g.variants.some(v =>
        (v.variant_title || '').toLowerCase().includes(q) ||
        (v.sku || '').toLowerCase().includes(q) ||
        (v.title || '').toLowerCase().includes(q)
      );
    });
  }, [productGroups, productSearch]);

  // Grouped configured rules list
  const groupedRules = useMemo(() => {
    const list = [];
    const seenGroupRules = new Set();

    for (const r of rules) {
      const parentProd = products.find(p => p.id === r.productId);
      const shopifyPid = parentProd?.shopify_product_id;

      if (shopifyPid) {
        const siblings = products.filter(p => p.shopify_product_id === shopifyPid);
        if (siblings.length > 1) {
          const ruleKey = `${shopifyPid}__${r.scope || r.field}__${r.condition || r.operator}__${r.pattern || r.value}`;
          if (seenGroupRules.has(ruleKey)) continue;

          // Check how many siblings have this exact rule
          const matchingSiblings = siblings.filter(sib => {
            const sibRules = Array.isArray(sib.rules) ? sib.rules : [];
            return sibRules.some(sr =>
              (sr.scope === r.scope || sr.field === r.scope) &&
              (sr.condition === r.condition || sr.operator === r.condition) &&
              (sr.pattern === r.pattern || sr.value === r.pattern)
            );
          });

          if (matchingSiblings.length > 1) {
            seenGroupRules.add(ruleKey);
            list.push({
              ...r,
              isAllVariants: matchingSiblings.length === siblings.length,
              variantCount: matchingSiblings.length,
              variantNames: matchingSiblings.map(s => s.variant_title || s.sku).filter(Boolean),
              allSiblingIds: siblings.map(s => s.id)
            });
            continue;
          }
        }
      }

      list.push(r);
    }

    if (!ruleSearch.trim()) return list;
    const q = ruleSearch.toLowerCase().trim();
    return list.filter(r =>
      (r.pattern || '').toLowerCase().includes(q) ||
      (r.scope || '').toLowerCase().includes(q) ||
      (r.productTitle || '').toLowerCase().includes(q) ||
      (r.sku || '').toLowerCase().includes(q) ||
      (r.variant_title || '').toLowerCase().includes(q) ||
      (r.variantNames || []).some(vn => vn.toLowerCase().includes(q))
    );
  }, [rules, products, ruleSearch]);

  // Actively sold products count for that time period
  const activeSoldProductsCount = useMemo(() => {
    if (summary?.activeSoldProductCount != null && summary?.activeSoldProductCount > 0) {
      return summary.activeSoldProductCount;
    }
    if (summary?.activeAdProductCount != null && summary?.activeAdProductCount > 0) {
      return summary.activeAdProductCount;
    }
    return summary?.targetProductCount || products.filter(p => p.status === 'active').length;
  }, [summary, products]);

  // Add rule handler
  const handleAddRule = async (e) => {
    e?.preventDefault();
    if (!patternInput.trim()) {
      setError('Please enter or select a match pattern / keyword.');
      return;
    }
    if (!selectedProduct) {
      setError('Please select a target Shopify catalog product.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const trimmedPattern = patternInput.trim();
      const productIds = selectedProduct.productIds || [selectedProduct.id];

      const res = await api.addAttributionRule({
        productId: selectedProduct.id,
        productIds,
        scope: selectedScope,
        condition: selectedCondition,
        pattern: trimmedPattern,
        value: trimmedPattern,
        field: selectedScope,
        operator: selectedCondition
      });

      if (res && res.error) {
        setError(res.error);
      } else {
        const variantSuffix = selectedProduct.isAllVariants
          ? ` (All ${selectedProduct.variantCount || productIds.length} Variations: ${selectedProduct.variantTitles?.join(', ') || ''})`
          : (selectedProduct.variant_title ? ` (${selectedProduct.variant_title})` : '');
        setSuccessMessage(`Mapped ${selectedScope.replace('_', ' ')} "${trimmedPattern}" → ${selectedProduct.title}${variantSuffix}`);
        setPatternInput('');
        setSelectedProduct(null);
        await loadData(true);
        if (onAttributionChanged) onAttributionChanged();
      }
    } catch (err) {
      setError(err.message || 'Error adding attribution rule.');
    } finally {
      setSaving(false);
    }
  };

  // Delete rule handler
  const handleDeleteRule = async (productId, ruleIndex, ruleDesc) => {
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await api.deleteAttributionRule(productId, ruleIndex);
      if (res && res.error) {
        setError(res.error);
      } else {
        setSuccessMessage(`Removed rule for "${ruleDesc}"`);
        await loadData(true);
        if (onAttributionChanged) onAttributionChanged();
      }
    } catch (err) {
      setError(err.message || 'Error deleting rule.');
    }
  };

  // Reset all rules handler
  const handleResetAllRules = async () => {
    setResetting(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await api.resetAttributionRules();
      if (res && res.error) {
        setError(res.error);
      } else {
        setSuccessMessage('All attribution rules have been reset. Ad spend is now apportioned equally across active products.');
        setConfirmResetOpen(false);
        await loadData(true);
        if (onAttributionChanged) onAttributionChanged();
      }
    } catch (err) {
      setError(err.message || 'Error resetting rules.');
    } finally {
      setResetting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-md animate-in fade-in duration-150">
      <div className="bg-[var(--surface)] border border-[var(--border)] w-full max-w-5xl rounded-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-150">
        
        {/* Sleek Header */}
        <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-subtle)]/50 shrink-0">
          <div className="flex items-center gap-3">
            <ProviderLogo provider="meta" size="md" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold font-sans text-[var(--text-primary)] tracking-tight">
                  Meta Ads Attribution
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  Channel Mapping
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] font-sans mt-0.5">
                Map campaign, ad set, or creative keywords directly to Shopify product variants.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => loadData(true)}
              disabled={refreshing || loading}
              className="btn-tactile p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] border border-[var(--border)] transition cursor-pointer"
              title="Refresh Attribution"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-emerald-500' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="btn-tactile p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] border border-[var(--border)] transition cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Scrollable Body */}
        <div id="meta-attribution-modal-body" className="flex-1 overflow-y-auto p-6 space-y-6">

          {/* 1. Sleek KPI Bar (Apple Inset Surface) */}
          <div className="bg-[var(--surface-subtle)]/60 border border-[var(--border)] rounded-2xl p-4 shadow-2xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center sm:text-left">
              
              <div className="p-2 sm:p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-sans">
                  Total Meta Spend
                </div>
                <div className="text-lg sm:text-xl font-black font-mono text-[var(--text-primary)] mt-0.5 tabular-nums">
                  ₹{Number(summary?.rawSpend || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </div>
              </div>

              <div className="p-2 sm:p-3 border-l border-[var(--border)]/60">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-sans flex items-center justify-between">
                  <span>Direct Attributed</span>
                  <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">
                    {summary?.attributionCoveragePct || 0}%
                  </span>
                </div>
                <div className="text-lg sm:text-xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
                  ₹{Number(summary?.attributedSpend || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </div>
              </div>

              <div className="p-2 sm:p-3 border-l border-[var(--border)]/60">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-sans">
                  Unallocated Spend
                </div>
                <div className="text-lg sm:text-xl font-black font-mono text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
                  ₹{Number(summary?.unallocatedSpend || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </div>
              </div>

              <div className="p-2 sm:p-3 border-l border-[var(--border)]/60 bg-emerald-500/[0.04] rounded-xl">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 font-sans flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>Equal Split / Sold Product</span>
                </div>
                <div className="text-lg sm:text-xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
                  ₹{Number(summary?.unallocatedSpendPerActiveProduct || summary?.unallocatedPerProduct || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  <span className="text-[10px] font-medium text-[var(--text-muted)] font-sans ml-1">
                    ({activeSoldProductsCount} Actively Sold Products)
                  </span>
                </div>
              </div>
            </div>

            {/* Invariant Explanation Pill */}
            <div className="mt-3 pt-3 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] font-sans text-[var(--text-secondary)]">
              <div className="flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Unallocated spend is automatically apportioned equally across actively sold products for the selected time period.</span>
              </div>
              {rules.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="btn-tactile text-rose-500 hover:text-rose-600 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset All</span>
                </button>
              )}
            </div>
          </div>

          {/* Reset Confirmation Dialog */}
          {confirmResetOpen && (
            <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl space-y-3 animate-in fade-in duration-100">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-rose-800 dark:text-rose-300 font-sans">
                    Reset all attribution rules?
                  </div>
                  <div className="text-xs text-rose-700 dark:text-rose-400 font-sans mt-0.5">
                    This will delete all keyword mappings. All Meta ad spend will be apportioned equally across all active catalog products.
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 text-xs font-sans">
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(false)}
                  className="btn-tactile px-3 py-1.5 rounded-xl border border-[var(--border)] text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleResetAllRules}
                  disabled={resetting}
                  className="btn-tactile px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
                >
                  {resetting ? 'Resetting...' : 'Confirm Reset All'}
                </button>
              </div>
            </div>
          )}

          {/* Success / Error Alerts */}
          {error && (
            <div className="p-3 bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20 rounded-2xl flex items-center gap-2 text-xs animate-in fade-in duration-100">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {successMessage && (
            <div className="p-3 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20 rounded-2xl flex items-center gap-2 text-xs animate-in fade-in duration-100">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* 2. Sleek Studio Composer: Add Rule Card */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)]/50 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                  <Plus className="w-3.5 h-3.5" />
                </div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] font-sans">
                  Create Attribution Mapping
                </h3>
              </div>
              <span className="text-[11px] font-mono text-[var(--text-muted)] font-sans">
                {products.length} Products in Catalog
              </span>
            </div>

            <form onSubmit={handleAddRule} className="space-y-4 font-sans">
              
              {/* Row 1: Scope Segmented Controls */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                  1. Attribution Scope
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {SCOPE_OPTIONS.map(s => {
                    const Icon = s.icon;
                    const isSelected = selectedScope === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setSelectedScope(s.id);
                          setEntityDropdownOpen(false);
                        }}
                        className={`btn-tactile p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-500/10 border-emerald-500/40 text-[var(--text-primary)] shadow-2xs'
                            : 'bg-[var(--surface-subtle)]/40 border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                        }`}
                      >
                        <div className={`p-1.5 rounded-lg shrink-0 ${isSelected ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-[var(--surface)] text-[var(--text-muted)]'}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="truncate min-w-0">
                          <div className={`text-xs font-bold truncate ${isSelected ? 'text-[var(--text-primary)]' : ''}`}>
                            {s.fullLabel}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Row 2: Condition & Keyword Pattern Input */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                
                {/* Condition Selector */}
                <div className="md:col-span-4 space-y-1.5">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                    2. Match Condition
                  </label>
                  <div className="relative">
                    <select
                      value={selectedCondition}
                      onChange={(e) => setSelectedCondition(e.target.value)}
                      className="w-full pl-3 pr-8 py-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer appearance-none shadow-2xs"
                    >
                      {CONDITION_OPTIONS.map(c => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-3 top-3.5 pointer-events-none" />
                  </div>
                </div>

                {/* Match Pattern Combobox */}
                <div className="md:col-span-8 space-y-1.5 relative" ref={entityDropdownRef}>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center justify-between">
                    <span>3. Keyword or Pattern</span>
                    {availableEntities.length > 0 && (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1 cursor-pointer" onClick={() => setEntityDropdownOpen(!entityDropdownOpen)}>
                        <Sparkles className="w-2.5 h-2.5" />
                        <span>{availableEntities.length} Live Meta suggestions</span>
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={patternInput}
                      onChange={(e) => {
                        setPatternInput(e.target.value);
                        setEntityDropdownOpen(true);
                      }}
                      onFocus={() => setEntityDropdownOpen(true)}
                      placeholder="e.g. PN, nebulizer, yoga puller, gyroball..."
                      className="w-full pl-3.5 pr-8 py-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-xs font-mono font-medium text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-emerald-500 shadow-2xs"
                    />
                    {patternInput ? (
                      <button
                        type="button"
                        onClick={() => setPatternInput('')}
                        className="absolute right-2.5 top-3 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEntityDropdownOpen(!entityDropdownOpen)}
                        className="absolute right-2.5 top-3 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 cursor-pointer"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Entity Dropdown Suggestions */}
                  {entityDropdownOpen && availableEntities.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 max-h-60 overflow-y-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl z-30 p-1.5 space-y-0.5 text-xs animate-in fade-in duration-100">
                      <div className="px-2.5 py-1 text-[9px] font-bold uppercase text-[var(--text-muted)] border-b border-[var(--border)] flex items-center justify-between">
                        <span>Meta Insights Entities</span>
                        <span>Click to populate</span>
                      </div>
                      {availableEntities.map((ent, idx) => (
                        <div
                          key={idx}
                          onClick={() => {
                            setPatternInput(ent.name);
                            setEntityDropdownOpen(false);
                          }}
                          className="px-2.5 py-1.5 rounded-xl hover:bg-[var(--hover)] flex items-center justify-between cursor-pointer transition"
                        >
                          <span className="font-mono text-xs text-[var(--text-primary)] truncate max-w-[280px]">
                            {ent.name}
                          </span>
                          <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400 font-bold ml-2 shrink-0">
                            ₹{Number(ent.spend || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

              </div>

              {/* Row 3: Target Shopify Product Variant Selector */}
              <div className="space-y-1.5 relative" ref={productDropdownRef}>
                <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center justify-between">
                  <span>4. Map to Target Shopify Catalog Variant</span>
                  {selectedProduct && (
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Ready to link</span>
                    </span>
                  )}
                </label>

                {/* Combobox Trigger Card */}
                <div
                  role="button"
                  tabIndex={0}
                  id="product-combobox-trigger"
                  onClick={() => setProductDropdownOpen(!productDropdownOpen)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setProductDropdownOpen(!productDropdownOpen); } }}
                  className={`w-full p-2.5 rounded-2xl border text-left transition cursor-pointer shadow-2xs flex items-center justify-between ${
                    selectedProduct
                      ? 'bg-[var(--surface-subtle)]/70 border-emerald-500/40 hover:border-emerald-500'
                      : 'bg-[var(--surface-subtle)] border-[var(--border)] hover:border-emerald-500/50'
                  }`}
                >
                  {selectedProduct ? (
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl overflow-hidden bg-[var(--surface)] border shrink-0 flex items-center justify-center shadow-2xs ${
                        selectedProduct.isAllVariants ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-[var(--border)]'
                      }`}>
                        {selectedProduct.imageUrl ? (
                          <img
                            src={selectedProduct.imageUrl}
                            alt=""
                            className="w-full h-full object-cover"
                            onError={(e) => { e.target.style.display = 'none'; }}
                          />
                        ) : (
                          <Package className={`w-5 h-5 ${selectedProduct.isAllVariants ? 'text-emerald-500' : 'text-[var(--text-muted)]'}`} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-[var(--text-primary)] truncate max-w-[280px]">
                            {selectedProduct.title}
                          </span>
                          {selectedProduct.isAllVariants ? (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold font-mono text-[9px] border border-emerald-500/30 shrink-0 flex items-center gap-1 shadow-2xs">
                              <Sparkles className="w-2.5 h-2.5" />
                              ALL {selectedProduct.variantCount || selectedProduct.productIds?.length} VARIATIONS
                            </span>
                          ) : selectedProduct.variant_title ? (
                            <span className="px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold font-mono text-[10px] border border-blue-500/20 shrink-0">
                              Variant: {selectedProduct.variant_title}
                            </span>
                          ) : null}
                          <span className="px-1.5 py-0.2 rounded bg-[var(--surface)] text-[var(--text-secondary)] font-mono text-[10px] border border-[var(--border)] shrink-0">
                            {selectedProduct.sku || 'CATALOG'}
                          </span>
                          <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${
                            selectedProduct.status === 'active' ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20' : 'bg-zinc-500/10 text-zinc-400'
                          }`}>
                            {selectedProduct.status}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5 truncate">
                          {selectedProduct.isAllVariants ? (
                            <span>
                              Includes all variations: <strong className="text-emerald-600 dark:text-emerald-400">{selectedProduct.variantTitles?.join(', ') || 'All variants'}</strong>
                            </span>
                          ) : (
                            <span>{selectedProduct.price > 0 ? `Price: ₹${Number(selectedProduct.price).toLocaleString('en-IN')}` : 'Ready for mapping'}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5 text-xs text-[var(--text-muted)] py-1 px-1">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <span>Click to search and select target Shopify catalog product variant...</span>
                    </div>
                  )}

                  <div className="flex items-center gap-2 shrink-0">
                    {selectedProduct && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedProduct(null);
                        }}
                        className="p-1 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition cursor-pointer"
                        title="Clear selection"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <ChevronDown className={`w-4 h-4 text-[var(--text-muted)] transition-transform duration-150 ${productDropdownOpen ? 'rotate-180' : ''}`} />
                  </div>
                </div>

                {/* Searchable Product Popover (ProductSelector Grade) */}
                {productDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 w-full bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xl z-40 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                    {/* Search Bar inside popover */}
                    <div className="p-3 border-b border-[var(--border)] bg-[var(--surface-subtle)] flex items-center gap-2">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <input
                        id="product-combobox-search-input"
                        ref={searchInputRef}
                        type="text"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Search product title or SKU (e.g. S429)…"
                        className="w-full bg-transparent text-xs font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                      />
                      {productSearch && (
                        <button
                          type="button"
                          onClick={() => setProductSearch('')}
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-md cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {/* Products & Variants List */}
                    <div className="max-h-72 overflow-y-auto p-1.5 space-y-1.5 scrollbar-thin">
                      <div className="px-2 py-1 text-[10px] font-bold font-mono uppercase text-[var(--text-muted)] tracking-wider">
                        Showing {filteredGroups.length} Products ({products.length} Total Variants in Catalog)
                      </div>

                      {filteredGroups.length === 0 ? (
                        <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                          No products or variations found matching "{productSearch}".
                        </div>
                      ) : (
                        filteredGroups.map((g, gIdx) => {
                          const hasMultiVariants = g.variants && g.variants.length > 1;

                          if (hasMultiVariants) {
                            const isAllSelected = selectedProduct?.isAllVariants && (selectedProduct?.id === g.variants[0].id || selectedProduct?.title === g.title);

                            return (
                              <div
                                key={g.key || g.shopify_product_id || gIdx}
                                className="rounded-2xl border border-[var(--border)] overflow-hidden bg-[var(--surface-subtle)]/30 p-1.5 space-y-1"
                              >
                                {/* Master Option: All Variations */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedProduct({
                                      id: g.variants[0].id,
                                      productIds: g.variants.map(v => v.id),
                                      isAllVariants: true,
                                      variantCount: g.variants.length,
                                      variantTitles: g.variants.map(v => v.variant_title || v.sku),
                                      title: g.title,
                                      name: g.name,
                                      sku: g.sku,
                                      imageUrl: g.imageUrl,
                                      price: g.price,
                                      status: g.status
                                    });
                                    setProductDropdownOpen(false);
                                  }}
                                  className={`w-full text-left p-2 rounded-xl text-xs flex items-center justify-between transition cursor-pointer ${
                                    isAllSelected
                                      ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold shadow-2xs'
                                      : 'bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--hover)] border border-[var(--border)]/70'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-9 h-9 rounded-lg overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center">
                                      {g.imageUrl ? (
                                        <img 
                                          src={g.imageUrl} 
                                          alt="" 
                                          className="w-full h-full object-cover" 
                                          onError={(e) => { e.target.style.display = 'none'; }}
                                        />
                                      ) : (
                                        <Package className="w-4 h-4 text-[var(--text-muted)]" />
                                      )}
                                    </div>
                                    <div className="truncate pr-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-bold text-xs truncate">
                                          {g.title}
                                        </span>
                                        <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono font-bold text-[9px] border border-emerald-500/20 shrink-0 flex items-center gap-1">
                                          <Sparkles className="w-2.5 h-2.5" />
                                          ALL {g.variants.length} VARIATIONS
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono text-[var(--text-secondary)]">
                                        <span className="truncate">
                                          Includes: <strong className="text-emerald-600 dark:text-emerald-400">{g.variants.map(v => v.variant_title || v.sku).join(', ')}</strong>
                                        </span>
                                        <span className={`uppercase font-bold text-[9px] ${g.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400'}`}>
                                          {g.status}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="shrink-0 ml-2 flex items-center gap-1.5">
                                    {isAllSelected && (
                                      <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                        <Check className="w-3.5 h-3.5" />
                                        <span>All Selected</span>
                                      </span>
                                    )}
                                  </div>
                                </button>

                                {/* Sub-items: Individual Variations */}
                                <div className="pl-3 pr-1 space-y-0.5 border-l-2 border-emerald-500/25 ml-4.5 my-1">
                                  <div className="text-[9px] font-mono uppercase text-[var(--text-muted)] tracking-wider px-1 pt-0.5">
                                    Or select a single variation:
                                  </div>
                                  {g.variants.map((v, vIdx) => {
                                    const isSingleSelected = !selectedProduct?.isAllVariants && selectedProduct?.id === v.id;

                                    return (
                                      <button
                                        key={v.id || `${v.sku}_${vIdx}`}
                                        type="button"
                                        onClick={() => {
                                          setSelectedProduct({
                                            ...v,
                                            isAllVariants: false,
                                            productIds: [v.id],
                                            variantTitles: [v.variant_title || v.sku]
                                          });
                                          setProductDropdownOpen(false);
                                        }}
                                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition cursor-pointer ${
                                          isSingleSelected
                                            ? 'bg-blue-500/10 border border-blue-500/30 text-blue-700 dark:text-blue-300 font-bold'
                                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                                        }`}
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span className="text-[var(--text-muted)] text-[11px] font-mono">↳</span>
                                          <span className="px-1.5 py-0.2 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 font-mono font-semibold text-[10px] border border-blue-500/20 shrink-0">
                                            Variation: {v.variant_title || v.sku}
                                          </span>
                                          <span className="font-mono text-[10px] text-[var(--text-muted)] px-1 rounded bg-[var(--surface)] border border-[var(--border)]">
                                            {v.sku}
                                          </span>
                                          {v.price > 0 && (
                                            <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                              ₹{Number(v.price).toLocaleString('en-IN')}
                                            </span>
                                          )}
                                        </div>
                                        {isSingleSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0 ml-1.5" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          }

                          // Single variant product
                          const p = g.variants[0] || g;
                          const isSelected = !selectedProduct?.isAllVariants && selectedProduct?.id === p.id;
                          const pImg = p.imageUrl || g.imageUrl;

                          return (
                            <button
                              key={p.id || g.key || `${p.sku}_${gIdx}`}
                              type="button"
                              onClick={() => {
                                setSelectedProduct({
                                  ...p,
                                  isAllVariants: false,
                                  productIds: [p.id]
                                });
                                setProductDropdownOpen(false);
                              }}
                              className={`w-full text-left p-2 rounded-xl text-xs flex items-center justify-between transition cursor-pointer ${
                                isSelected
                                  ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold'
                                  : 'text-[var(--text-primary)] hover:bg-[var(--hover)]'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-9 h-9 rounded-lg overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center">
                                  {pImg ? (
                                    <img 
                                      src={pImg} 
                                      alt="" 
                                      className="w-full h-full object-cover" 
                                      onError={(e) => { e.target.style.display = 'none'; }}
                                    />
                                  ) : (
                                    <Package className="w-4 h-4 text-[var(--text-muted)]" />
                                  )}
                                </div>
                                <div className="truncate pr-1">
                                  <div className="font-bold text-xs truncate">
                                    {p.title}
                                  </div>
                                  <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono text-[var(--text-secondary)]">
                                    <span className="font-bold px-1.5 py-0.2 rounded bg-[var(--surface-subtle)] border border-[var(--border)]">
                                      {p.sku}
                                    </span>
                                    {p.price > 0 && (
                                      <span>₹{Number(p.price).toLocaleString('en-IN')}</span>
                                    )}
                                    <span className={`uppercase font-bold text-[9px] ${p.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400'}`}>
                                      {p.status}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {isSelected && <Check className="w-4 h-4 text-emerald-600 shrink-0 ml-2" />}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Submit Button Row */}
              <div className="pt-2 flex items-center justify-between border-t border-[var(--border)]/40">
                <div className="text-[11px] text-[var(--text-muted)] font-sans">
                  {selectedProduct && patternInput.trim() ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      Will map {selectedScope.replace('_', ' ')} with condition {selectedCondition} to {selectedProduct.title}
                      {selectedProduct.isAllVariants ? (
                        <strong> (All {selectedProduct.variantCount || selectedProduct.productIds?.length} Variations)</strong>
                      ) : selectedProduct.variant_title ? (
                        <strong> ({selectedProduct.variant_title})</strong>
                      ) : null}
                    </span>
                  ) : (
                    <span>Specify match pattern and select target product to activate rule</span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={saving || !patternInput.trim() || !selectedProduct}
                  className="btn-tactile gp-button-primary text-xs font-bold px-4.5 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-40"
                >
                  {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{saving ? 'Saving & Re-attributing...' : 'Add Mapping Rule'}</span>
                </button>
              </div>

            </form>
          </div>

          {/* 3. Configured Rules Table */}
          <div className="space-y-3 font-sans">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Configured Mapping Rules ({groupedRules.length})
                </h3>
              </div>

              {rules.length > 0 && (
                <div className="relative w-full sm:w-60">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={ruleSearch}
                    onChange={(e) => setRuleSearch(e.target.value)}
                    placeholder="Search active rules..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              )}
            </div>

            {rules.length === 0 ? (
              <div className="border border-[var(--border)] rounded-2xl p-8 text-center space-y-2.5 bg-[var(--surface-subtle)]/30">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-500/20">
                  <SlidersHorizontal className="w-5 h-5" />
                </div>
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  No Custom Attribution Rules
                </div>
                <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
                  All Meta ad spend is currently apportioned <strong>equally across your {activeSoldProductsCount} actively sold products</strong>. Add rules above to attribute specific campaigns or ads.
                </p>
              </div>
            ) : (
              <div className="border border-[var(--border)] rounded-2xl overflow-hidden shadow-2xs bg-[var(--surface)]">
                <div className="divide-y divide-[var(--border)]">
                  {groupedRules.map((rule, idx) => {
                    const scopeColor = rule.scope === 'campaign_name'
                      ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20'
                      : rule.scope === 'adset_name'
                      ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20'
                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20';

                    const scopeLabel = rule.scope === 'campaign_name'
                      ? 'CAMPAIGN'
                      : rule.scope === 'adset_name'
                      ? 'AD SET'
                      : 'AD';

                    return (
                      <div
                        key={idx}
                        className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--hover)] transition"
                      >
                        {/* Scope + Pattern */}
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span className={`px-2 py-0.5 rounded-lg text-[9px] font-mono font-bold uppercase tracking-wider border shrink-0 ${scopeColor}`}>
                            {scopeLabel}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {rule.condition || 'CONTAINS'}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border)] font-mono font-bold text-xs text-[var(--text-primary)] truncate max-w-[220px]">
                            "{rule.pattern}"
                          </span>
                        </div>

                        <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 hidden sm:block" />

                        {/* Linked Product Variant */}
                        <div className="flex items-center gap-2.5 min-w-0 sm:max-w-xs flex-1">
                          {rule.imageUrl ? (
                            <img
                              src={rule.imageUrl}
                              alt=""
                              className="w-8 h-8 rounded-lg object-cover border border-[var(--border)] shrink-0"
                            />
                          ) : (
                            <Package className={`w-5 h-5 ${rule.isAllVariants ? 'text-emerald-500' : 'text-[var(--text-muted)]'} shrink-0`} />
                          )}
                          <div className="truncate">
                            <div className="text-xs font-bold text-[var(--text-primary)] truncate" title={rule.productTitle}>
                              {rule.productTitle}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              {rule.isAllVariants ? (
                                <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono font-bold text-[9px] border border-emerald-500/20 shrink-0 flex items-center gap-1">
                                  <Sparkles className="w-2.5 h-2.5" />
                                  ALL {rule.variantCount} VARIATIONS
                                </span>
                              ) : rule.variant_title ? (
                                <span className="font-mono text-[10px] font-semibold text-blue-600 dark:text-blue-400 px-1 rounded bg-blue-500/10 border border-blue-500/20">
                                  {rule.variant_title}
                                </span>
                              ) : null}

                              {rule.isAllVariants && rule.variantNames?.length > 0 ? (
                                <span className="font-mono text-[10px] text-[var(--text-secondary)] truncate max-w-[140px]" title={rule.variantNames.join(', ')}>
                                  ({rule.variantNames.join(', ')})
                                </span>
                              ) : (
                                <span className="font-mono text-[10px] font-bold text-[var(--text-secondary)] px-1 rounded bg-[var(--surface-subtle)] border border-[var(--border)]">
                                  {rule.sku || 'NO-SKU'}
                                </span>
                              )}

                              {rule.price > 0 && (
                                <span className="font-mono text-[10px] text-emerald-600">
                                  ₹{Number(rule.price).toLocaleString('en-IN')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Delete button */}
                        <button
                          id={`delete-rule-btn-${idx}`}
                          type="button"
                          onClick={() => handleDeleteRule(rule.productId, rule.ruleIndex, rule.pattern)}
                          className="btn-tactile p-1.5 rounded-lg text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 transition cursor-pointer"
                          title="Delete mapping"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}

                  {/* Permanent System Default Fallback Row */}
                  <div className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--surface-subtle)]/30">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-5 h-5 rounded-full bg-emerald-500/10 text-emerald-600 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 border border-emerald-500/20">
                        ★
                      </span>
                      <span className="px-2 py-0.5 rounded-lg text-[9px] font-mono font-bold uppercase tracking-wider border shrink-0 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20">
                        SYSTEM DEFAULT
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                        FALLBACK
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)] font-mono font-bold text-xs text-[var(--text-primary)]">
                        Unallocated Meta Spend Pool
                      </span>
                    </div>

                    <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 hidden sm:block" />

                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 shrink-0 flex items-center justify-center text-emerald-600">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--text-primary)]">
                          Equal division across {activeSoldProductsCount} actively sold products
                        </div>
                        <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                          ₹{Number(summary?.unallocatedSpendPerActiveProduct || summary?.unallocatedPerProduct || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} / sold product
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center justify-end">
                      <span className="px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)] bg-[var(--surface-subtle)] border border-[var(--border)] flex items-center gap-1">
                        <span>Hardcoded Invariant</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>


        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-[var(--border)] flex items-center justify-between font-sans bg-[var(--surface-subtle)]/50 shrink-0">
          <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
            <span>Changes re-attribute historical and live insight spend instantly.</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="btn-tactile gp-button-secondary text-xs px-4 py-2 rounded-xl cursor-pointer font-bold"
          >
            Done
          </button>
        </div>

      </div>
    </div>
  );
}

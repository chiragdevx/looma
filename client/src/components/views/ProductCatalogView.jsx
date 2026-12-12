import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Package, 
  Search, 
  Plus, 
  Edit3, 
  CheckCircle2, 
  AlertCircle, 
  ArrowRight, 
  ShoppingBag,
  SlidersHorizontal,
  RefreshCw,
  CheckSquare,
  Square,
  Layers,
  Sparkles,
  AlertTriangle,
  History,
  Calendar,
  Clock,
  Info,
  ChevronRight,
  ChevronDown,
  ShieldCheck,
  Truck,
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Undo2,
  Minus,
  Percent,
  Target,
  Save,
  MoreHorizontal,
  Loader2,
  HelpCircle,
  X
} from 'lucide-react';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import { api } from '../../utils/api';
import { channelConnections, fulfillmentReportChoices } from '../../utils/channelCategories';
import ReportDropdown from '../ReportDropdown';
import PanelSyncButton from '../common/PanelSyncButton';
import InfoTooltip from '../InfoTooltip';
import LoadingBar from '../ui/LoadingBar';
import TrendIndicator from '../ui/TrendIndicator';
import DeliveryRateHistoryModal from '../delivery/DeliveryRateHistoryModal';
import PipelineCategoryGuideModal from '../delivery/PipelineCategoryGuideModal';

/**
 * Renders a compact, high-contrast trend pill for individual delivery metrics (COD, Prepaid, Blended).
 */
function MetricTrendBadge({ delta, subtitle = 'vs prior 30d' }) {
  if (delta === null || delta === undefined || isNaN(Number(delta))) {
    return (
      <span className="text-[10px] text-[var(--text-muted)] font-mono font-medium opacity-50 block mt-0.5">
        —
      </span>
    );
  }
  const num = Number(delta);
  const isPositive = num > 0;
  const isZero = Math.abs(num) < 0.05;

  return (
    <div className="flex flex-col items-center justify-center mt-1">
      <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono ${
        isPositive 
          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
          : isZero
            ? 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border border-zinc-500/20'
            : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20'
      }`}>
        {isPositive ? `▲ +${num.toFixed(1)}%` : isZero ? '0.0%' : `▼ ${num.toFixed(1)}%`}
      </span>
      {subtitle && (
        <span className="text-[9px] text-[var(--text-muted)] font-medium mt-0.5 whitespace-nowrap">
          {subtitle}
        </span>
      )}
    </div>
  );
}

export default function ProductCatalogView({ initialTab = 'catalog', onSyncShopifyCatalog }) {
  const { filterParams, navigateToProduct360 } = useGlobalFilters();
  const { refreshCounter, isSyncing, isDataRefreshing, startRefreshing, stopRefreshing } = useSyncContext();
  const [activeTab, setActiveTab] = useState(() => {
    if (initialTab) return initialTab;
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'delivery-rates' || tabParam === 'delivery_rates' || tabParam === 'delivery') return 'delivery_rates';
    }
    return 'catalog';
  });

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active'); // 'active', 'archived', 'all'
  const [filterMode, setFilterMode] = useState('ALL'); // 'ALL', 'REQUIRES_ATTENTION', 'CONFIGURED'
  const [isLoading, setIsLoading] = useState(true);
  const [lastSynced, setLastSynced] = useState(null);

  // Delivery Rates Workspace State
  const [deliveryData, setDeliveryData] = useState(null);
  const [isLoadingDelivery, setIsLoadingDelivery] = useState(false);
  const [deliverySearch, setDeliverySearch] = useState('');
  const [expandedDrSkus, setExpandedDrSkus] = useState(new Set());
  
  const toggleExpandDrSku = (sku) => {
    setExpandedDrSkus(prev => {
      const next = new Set(prev);
      if (next.has(sku)) next.delete(sku);
      else next.add(sku);
      return next;
    });
  };
  
  // Sorting State for Delivery Rates (Default: Total Orders DESC)
  const [drSortField, setDrSortField] = useState('totalOrders');
  const [drSortDir, setDrSortDir] = useState('desc');

  // Delivery Rate History Modal State
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [selectedHistorySku, setSelectedHistorySku] = useState(null);
  const [selectedHistorySkuName, setSelectedHistorySkuName] = useState(null);
  const [activeActionMenuSku, setActiveActionMenuSku] = useState(null);

  // Pipeline Category Guide Modal State
  const [isPipelineGuideOpen, setIsPipelineGuideOpen] = useState(false);

  // NDR Recovery Modal State
  const [isNdrModalOpen, setIsNdrModalOpen] = useState(false);
  const [ndrStats, setNdrStats] = useState(null);
  const [ndrRateInput, setNdrRateInput] = useState('20');
  const [isSavingNdr, setIsSavingNdr] = useState(false);
  
  // Economics & Cost Version Edit Modal State
  const [costModalProduct, setCostModalProduct] = useState(null);
  const [newCogs, setNewCogs] = useState('');
  const [newPackagingCost, setNewPackagingCost] = useState('');
  const [newGst, setNewGst] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [costNote, setCostNote] = useState('');
  const [isSavingCostVersion, setIsSavingCostVersion] = useState(false);
  const [backdateImpact, setBackdateImpact] = useState(null);
  const [isPreviewingImpact, setIsPreviewingImpact] = useState(false);
  const [isBackdateConfirmed, setIsBackdateConfirmed] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = (msg, type = 'success', detail = null) => {
    setToastMessage({ msg, type, detail });
    setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  };

  // Cost History Drawer/Modal State
  const [historyModalProduct, setHistoryModalProduct] = useState(null);
  const [costHistoryRecords, setCostHistoryRecords] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Quick GST Slab Edit
  const [editingGstSku, setEditingGstSku] = useState(null);
  const [editGst, setEditGst] = useState('');

  // Bulk edit state
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkGst, setBulkGst] = useState('');
  const [bulkCogs, setBulkCogs] = useState('');
  const [bulkPackaging, setBulkPackaging] = useState('');
  const [bulkEffectiveFrom, setBulkEffectiveFrom] = useState('');
  const [bulkNote, setBulkNote] = useState('');

  // Grouped Multi-Variant Expansion State
  const [expandedGroupKeys, setExpandedGroupKeys] = useState(new Set());

  const toggleExpandGroup = (groupKey, e) => {
    if (e) e.stopPropagation();
    setExpandedGroupKeys(prev => {
      const next = new Set(prev);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  };

  const isGroupFullySelected = (variants) => {
    return variants.length > 0 && variants.every(v => selectedIds.includes(v.id));
  };

  const isGroupPartiallySelected = (variants) => {
    const count = variants.filter(v => selectedIds.includes(v.id)).length;
    return count > 0 && count < variants.length;
  };

  const toggleSelectGroup = (variants, e) => {
    if (e) e.stopPropagation();
    const allSelected = isGroupFullySelected(variants);
    const variantIds = variants.map(v => v.id);
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !variantIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...variantIds])));
    }
  };
  const [isBulkApplying, setIsBulkApplying] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  useEffect(() => {
    loadProducts();
  }, [refreshCounter]);

  const loadProducts = async () => {
    setIsLoading(true);
    try {
      const res = await api.getProducts();
      const productList = Array.isArray(res) ? res : (res?.data || []);
      setProducts(productList);
    } catch (e) {
      console.error('Failed to load products catalog:', e);
      setProducts([]);
    } finally {
      setIsLoading(false);
    }
  };

  const deliveryRequestSeqRef = useRef(0);
  const [deliveryConnections, setDeliveryConnections] = useState(null);
  const [requestedDeliveryProvider, setDeliveryProvider] = useState('all');
  const [deliveryError, setDeliveryError] = useState('');
  const deliveryChoices = fulfillmentReportChoices(deliveryConnections || []);
  const deliverySelection = deliveryChoices.find(source => source.provider === requestedDeliveryProvider) ?? deliveryChoices[0];
  const deliveryProvider = deliverySelection?.provider;
  const noDeliverySources = deliveryConnections !== null && !deliveryProvider;

  useEffect(() => {
    if (activeTab !== 'delivery_rates') return;
    let active = true;
    api.getConnections({ noCache: true }).then(result => {
      if (!active) return;
      setDeliveryConnections(channelConnections(result));
    }).catch(() => {
      if (active) {
        setDeliveryConnections(null);
        setDeliveryError('Could not load fulfillment sources.');
      }
    });
    return () => { active = false; };
  }, [activeTab, refreshCounter]);

  useEffect(() => {
    if (activeTab !== 'delivery_rates') return;
    if (deliveryProvider) loadDeliveryRates();
    else {
      deliveryRequestSeqRef.current++;
      setDeliveryData(null);
      setNdrStats(null);
      setIsLoadingDelivery(false);
    }
  }, [activeTab, deliveryConnections, deliveryProvider, filterParams.preset, filterParams.startDate, filterParams.endDate, filterParams.includeToday, filterParams.productId, filterParams.paymentMode, refreshCounter]);

  const loadDeliveryRates = async () => {
    const currentSeq = ++deliveryRequestSeqRef.current;
    setIsLoadingDelivery(true);
    setDeliveryError('');
    try {
      const selection = { ...filterParams, provider: deliveryProvider };
      const [res, ndr] = await Promise.all([
        api.getProductDeliveryRates(selection),
        deliveryProvider === 'shiprocket' ? api.getNdrRecoveryStats(selection).catch(() => null) : null
      ]);
      if (currentSeq !== deliveryRequestSeqRef.current) {
        return; // Discard stale response
      }
      const drData = res?.data || res;
      const ndrData = ndr?.data || ndr || drData?.ndrStats || drData?.ndrRecoveryStats;
      if (drData) {
        setDeliveryData(drData);
      }
      if (ndrData) {
        setNdrStats(ndrData);
        setNdrRateInput(String(ndrData.activeRatePct ?? ((drData?.ndrAssumption ?? 0.20) * 100).toFixed(0)));
      } else if (drData?.ndrAssumption !== undefined) {
        setNdrRateInput(String((drData.ndrAssumption * 100).toFixed(0)));
      }
    } catch (e) {
      if (currentSeq === deliveryRequestSeqRef.current) {
        setDeliveryData(null);
        setNdrStats(null);
        setDeliveryError(e.message || 'Could not load delivery rates.');
      }
    } finally {
      if (currentSeq === deliveryRequestSeqRef.current) {
        setIsLoadingDelivery(false);
      }
    }
  };

  const handleRefreshDeliveryMetrics = async () => {
    setIsLoadingDelivery(true);
    if (startRefreshing) startRefreshing(0);
    try {
      await loadDeliveryRates();
    } catch (err) {
      console.error('Failed to refresh metrics with sync:', err);
    } finally {
      setIsLoadingDelivery(false);
      if (stopRefreshing) stopRefreshing();
    }
  };

  const handleSaveManualDeliveryRate = async (sku, paymentMode = 'COD') => {
    const rateVal = parseFloat(manualRateInput);
    if (isNaN(rateVal) || rateVal < 0 || rateVal > 100) {
      alert('Please enter a valid rate percentage between 0% and 100%.');
      return;
    }
    setIsSavingManualRate(true);
    try {
      await api.setManualDeliveryRate({
        sku,
        paymentMode,
        manualDeliveryRate: rateVal,
        notes: manualNotesInput || `Manual expected ${paymentMode} delivery rate`
      });
      setEditingManualSku(null);
      setManualRateInput('');
      setManualNotesInput('');
      await loadDeliveryRates();
      await loadProducts();
    } catch (err) {
      alert(`Failed to save manual delivery rate: ${err.message}`);
    } finally {
      setIsSavingManualRate(false);
    }
  };

  const handleSaveNdrManualOverride = async () => {
    const ratePct = parseFloat(ndrRateInput);
    if (isNaN(ratePct) || ratePct < 0 || ratePct > 100) {
      alert('Please enter a valid percentage between 0 and 100');
      return;
    }
    setIsSavingNdr(true);
    try {
      const res = await api.setManualNdrOverride(ratePct / 100);
      const ndrData = res?.data || res;
      if (ndrData) setNdrStats(ndrData);
      setIsNdrModalOpen(false);
      await loadDeliveryRates();
    } catch (err) {
      alert(`Failed to update NDR recovery assumption: ${err.message}`);
    } finally {
      setIsSavingNdr(false);
    }
  };

  const handleUseAutoNdr = async () => {
    setIsSavingNdr(true);
    try {
      const res = await api.useAutoNdrRecovery();
      const ndrData = res?.data || res;
      if (ndrData) {
        setNdrStats(ndrData);
        setNdrRateInput(String(ndrData.activeRatePct ?? 20));
      }
      setIsNdrModalOpen(false);
      await loadDeliveryRates();
    } catch (err) {
      alert(`Failed to restore AUTO NDR: ${err.message}`);
    } finally {
      setIsSavingNdr(false);
    }
  };

  const normalizeMonthlyData = (res) => {
    if (!res) return null;
    if (res.productBlendedHistory || res.portfolioHistory || res.summary) return res;
    if (res.data && (res.data.productBlendedHistory || res.data.portfolioHistory || res.data.summary)) return res.data;
    return res;
  };

  const handleBackfillMonthlyHistory = async () => {
    setIsBackfillingMonthly(true);
    try {
      const res = await api.backfillMonthlyCohorts();
      const hist = await api.getMonthlyDeliveryHistory(selectedMonthlySku ? { sku: selectedMonthlySku } : {});
      const normalizedHist = normalizeMonthlyData(hist);
      setMonthlyHistoryData(normalizedHist);
      
      const summary = res?.summary || res?.data?.summary || normalizedHist?.summary || res?.data || res || {};
      const monthsProcessed = summary.monthsProcessed || summary.monthsStored || 0;
      const totalCohorts = summary.totalCohorts || summary.rowsCreated || 0;
      const frozenCohorts = summary.frozenCohorts || 0;
      const blockedCohorts = summary.blockedCohorts || 0;
      const openCohorts = summary.openCohorts || 0;

      if (monthsProcessed > 0 && totalCohorts > 0) {
        setBackfillToast(`Backfill complete: ${monthsProcessed} months processed, ${totalCohorts} cohort records (${frozenCohorts} frozen, ${blockedCohorts} blocked, ${openCohorts} open).`);
      } else if (monthsProcessed > 0) {
        setBackfillToast(`Backfill complete: ${monthsProcessed} months evaluated.`);
      } else {
        setBackfillToast('Backfill completed successfully.');
      }
      setTimeout(() => setBackfillToast(null), 6000);
      await loadDeliveryRates();
    } catch (err) {
      alert(`Backfill failed: ${err.message}`);
    } finally {
      setIsBackfillingMonthly(false);
    }
  };

  // Delivery Rates Sorting Handler
  const handleSortDr = (field) => {
    if (drSortField === field) {
      setDrSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setDrSortField(field);
      setDrSortDir('desc');
    }
  };

  // Open Cost Versioning / Economics Modal
  const handleOpenCostModal = (p) => {
    setCostModalProduct(p);
    setNewCogs(p.landed_cogs !== null && p.landed_cogs !== undefined ? String(p.landed_cogs) : '');
    setNewPackagingCost(p.packaging_cost !== null && p.packaging_cost !== undefined ? String(p.packaging_cost) : '');
    setNewGst(p.product_gst_slab !== null && p.product_gst_slab !== undefined ? String(Math.round(p.product_gst_slab * 100)) : '');
    setEffectiveFrom(getKolkataDateTimeString());
    setCostNote('');
    setBackdateImpact(null);
    setIsBackdateConfirmed(false);
  };

  // Check backdate impact on date change
  useEffect(() => {
    if (!costModalProduct || !effectiveFrom) return;

    const selectedTime = new Date(effectiveFrom).getTime();
    const isPast = selectedTime < Date.now() - 60000; // > 1 min in past

    if (isPast) {
      setIsPreviewingImpact(true);
      api.previewCostVersionImpact({
        sku: costModalProduct.sku,
        productId: costModalProduct.id,
        effectiveFrom: new Date(effectiveFrom).toISOString()
      })
      .then(res => {
        setBackdateImpact(res);
      })
      .catch(err => {
        console.warn('Could not preview cost impact:', err.message);
      })
      .finally(() => {
        setIsPreviewingImpact(false);
      });
    } else {
      setBackdateImpact(null);
      setIsBackdateConfirmed(false);
    }
  }, [effectiveFrom, costModalProduct]);

  // Save new cost version and economics
  const handleSaveCostVersion = async () => {
    if (!costModalProduct) return;

    let cogsVal = undefined;
    if (newCogs !== '') {
      cogsVal = parseFloat(newCogs);
      if (isNaN(cogsVal) || cogsVal < 0) {
        showToast('Please enter a valid non-negative Landed COGS amount', 'error');
        return;
      }
    }

    let packagingVal = undefined;
    if (newPackagingCost !== '') {
      packagingVal = parseFloat(newPackagingCost);
      if (isNaN(packagingVal) || packagingVal < 0) {
        showToast('Please enter a valid non-negative Packaging Cost amount', 'error');
        return;
      }
    }

    let gstVal = undefined;
    if (newGst !== '') {
      const parsedGst = parseFloat(newGst);
      if (isNaN(parsedGst) || parsedGst < 0 || parsedGst > 100) {
        showToast('Please enter a valid GST percentage between 0% and 100%', 'error');
        return;
      }
      gstVal = parsedGst;
    }

    if (newCogs === '' && newGst === '' && newPackagingCost === '') {
      showToast('Please enter Landed COGS, Packaging Cost, and/or GST Rate to save', 'error');
      return;
    }

    if (backdateImpact && backdateImpact.affectedOrderCount > 0 && !isBackdateConfirmed) {
      showToast('Please check the confirmation box for backdated historical recalculation.', 'error');
      return;
    }

    setIsSavingCostVersion(true);
    try {
      const effDateObj = effectiveFrom ? new Date(effectiveFrom) : new Date();
      const effDateIso = !isNaN(effDateObj.getTime()) ? effDateObj.toISOString() : new Date().toISOString();
      const isPastDate = effDateObj.getTime() < Date.now() - 60000;

      const res = await api.saveProductCostVersion(costModalProduct.id, {
        landed_cogs: cogsVal !== undefined ? cogsVal : null,
        sourcing_cost: cogsVal !== undefined ? cogsVal : null,
        packaging_cost: packagingVal !== undefined ? packagingVal : null,
        gst_percent: gstVal !== undefined ? gstVal : null,
        effective_from: effDateIso,
        note: costNote || (isPastDate ? 'Backdated historical cost adjustment' : 'Standard procurement cost update')
      });

      const costVersion = res?.data?.costVersion || {};
      const productName = costModalProduct.sku || costModalProduct.name || 'Product';
      const cogsPart = cogsVal !== undefined ? `₹${cogsVal} COGS` : null;
      const pkgPart = packagingVal !== undefined ? `₹${packagingVal} Pkg` : null;
      const gstPart = gstVal !== undefined ? `${gstVal}% GST` : null;
      const summary = [cogsPart, pkgPart, gstPart].filter(Boolean).join(' • ');

      setCostModalProduct(null);
      await loadProducts();

      if (costVersion.isCurrentActive || !costVersion.effectiveTo) {
        showToast(
          `Product Economics Saved: ${productName}`,
          'success',
          `${summary} (Active Current Rate)`
        );
      } else {
        const toDateStr = costVersion.effectiveTo ? new Date(costVersion.effectiveTo).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'present';
        const fromDateStr = new Date(costVersion.effectiveFrom).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        showToast(
          `Historical Cost Version Saved: ${productName}`,
          'success',
          `${summary} (Effective ${fromDateStr} to ${toDateStr}). Active current rate remains ₹${costVersion.currentActiveRate}.`
        );
      }
    } catch (err) {
      console.error('Failed to save product economics:', err);
      showToast(`Error saving product economics: ${err.message}`, 'error');
    } finally {
      setIsSavingCostVersion(false);
    }
  };

  // Open Cost History View
  const handleOpenCostHistory = async (p) => {
    setHistoryModalProduct(p);
    setIsLoadingHistory(true);
    try {
      const history = await api.getProductCostHistory(p.id);
      setCostHistoryRecords(history || []);
    } catch (err) {
      console.error('Failed to load cost history:', err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  // Quick GST Edit
  const handleStartGstEdit = (p) => {
    setEditingGstSku(p.sku);
    setEditGst(p.product_gst_slab !== null ? String(p.product_gst_slab) : '');
  };

  const handleSaveGstEdit = async (p) => {
    try {
      const gstVal = editGst !== '' ? parseFloat(editGst) : null;
      await api.updateProduct(p.id, { product_gst_slab: gstVal });
      const skuLabel = p.sku || p.name;
      setEditingGstSku(null);
      await loadProducts();
      showToast(`GST rate updated for ${skuLabel}`, 'success', gstVal !== null ? `${Math.round(gstVal * 100)}% GST` : 'Unconfigured');
    } catch (err) {
      console.error('Failed to update GST setup:', err);
      showToast(`Failed to update GST: ${err.message}`, 'error');
    }
  };

  // Bulk actions
  const toggleSelect = (id, e) => {
    if (e) e.stopPropagation();
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(i => i !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const handleOpenBulkConfirm = () => {
    if (!bulkEffectiveFrom) {
      setBulkEffectiveFrom(getKolkataDateTimeString());
    }
    setShowConfirmModal(true);
  };

  const executeBulkApply = async () => {
    if (selectedIds.length === 0) return;
    setIsBulkApplying(true);
    try {
      const count = selectedIds.length;
      await api.bulkSaveCostVersions({
        productIds: selectedIds,
        landed_cogs: bulkCogs !== '' ? parseFloat(bulkCogs) : undefined,
        sourcing_cost: bulkCogs !== '' ? parseFloat(bulkCogs) : undefined,
        packaging_cost: bulkPackaging !== '' ? parseFloat(bulkPackaging) : undefined,
        product_gst_slab: bulkGst !== '' ? parseFloat(bulkGst) : undefined,
        effective_from: bulkEffectiveFrom ? new Date(bulkEffectiveFrom).toISOString() : new Date().toISOString(),
        note: bulkNote || 'Bulk versioned configuration'
      });

      setSelectedIds([]);
      setBulkGst('');
      setBulkCogs('');
      setBulkPackaging('');
      setBulkEffectiveFrom('');
      setBulkNote('');
      setShowConfirmModal(false);
      await loadProducts();
      showToast(`Bulk Update Successful`, 'success', `Updated economics for ${count} product${count > 1 ? 's' : ''}`);
    } catch (err) {
      console.error('Bulk update failed:', err);
      showToast(`Bulk update failed: ${err.message}`, 'error');
    } finally {
      setIsBulkApplying(false);
    }
  };

  // Group products by Shopify Product ID (or fallback to id for visual grouping)
  const groupedProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    const safeProducts = Array.isArray(products) ? products : (products?.data || []);
    
    // 1. Group products by shopify_product_id or unique parent row key
    const groupsMap = new Map();
    
    for (const p of safeProducts) {
      // Status Filter (Default: Active only)
      const isArchived = p.status === 'archived';
      if (statusFilter === 'active' && isArchived) continue;
      if (statusFilter === 'archived' && !isArchived) continue;

      const groupKey = p.shopify_product_id || p.id;
      
      if (!groupsMap.has(groupKey)) {
        groupsMap.set(groupKey, {
          groupKey,
          shopify_product_id: p.shopify_product_id || null,
          name: p.name,
          status: p.status || 'active',
          variants: []
        });
      }
      groupsMap.get(groupKey).variants.push(p);
    }

    const groupList = [];

    for (const group of groupsMap.values()) {
      const variants = group.variants;
      
      // Calculate Parent Level Summaries
      const distinctSkus = Array.from(new Set(variants.map(v => v.sku).filter(Boolean)));
      const sharedSku = distinctSkus.length === 1 ? distinctSkus[0] : (distinctSkus.length > 1 ? 'Multiple SKUs' : 'No SKU');
      
      const prices = variants.map(v => Number(v.cod_price || v.prepaid_price || 0));
      const minPrice = Math.min(...prices);
      const maxPrice = Math.max(...prices);
      const sharedPrice = minPrice === maxPrice ? `₹${minPrice}` : 'Varies';

      // Landed COGS Summary
      const cogsValues = variants.map(v => v.landed_cogs);
      const configuredCogs = cogsValues.filter(c => c !== null && c !== undefined);
      let sharedCogs = null;
      let cogsSummaryType = 'configured'; // 'configured' | 'varies' | 'partial' | 'missing'

      if (configuredCogs.length === 0) {
        sharedCogs = 'Config Required';
        cogsSummaryType = 'missing';
      } else if (configuredCogs.length < variants.length) {
        sharedCogs = `${configuredCogs.length} of ${variants.length} Configured`;
        cogsSummaryType = 'partial';
      } else {
        const distinctCogs = Array.from(new Set(configuredCogs));
        if (distinctCogs.length === 1) {
          sharedCogs = `₹${distinctCogs[0]}`;
          cogsSummaryType = 'configured';
        } else {
          sharedCogs = 'Varies';
          cogsSummaryType = 'varies';
        }
      }

      // Packaging Cost Summary
      const pkgValues = variants.map(v => v.packaging_cost);
      const configuredPkg = pkgValues.filter(c => c !== null && c !== undefined);
      let sharedPackaging = null;
      let packagingSummaryType = 'configured'; // 'configured' | 'varies' | 'partial' | 'missing'

      if (configuredPkg.length === 0) {
        sharedPackaging = 'Config Required';
        packagingSummaryType = 'missing';
      } else if (configuredPkg.length < variants.length) {
        sharedPackaging = `${configuredPkg.length} of ${variants.length} Set`;
        packagingSummaryType = 'partial';
      } else {
        const distinctPkg = Array.from(new Set(configuredPkg));
        if (distinctPkg.length === 1) {
          sharedPackaging = `₹${distinctPkg[0]}`;
          packagingSummaryType = 'configured';
        } else {
          sharedPackaging = 'Varies';
          packagingSummaryType = 'varies';
        }
      }

      // GST Slab Summary
      const gstValues = variants.map(v => v.product_gst_slab);
      const configuredGst = gstValues.filter(g => g !== null && g !== undefined);
      let sharedGst = null;
      let gstSummaryType = 'configured';

      if (configuredGst.length === 0) {
        sharedGst = 'Config Required';
        gstSummaryType = 'missing';
      } else if (configuredGst.length < variants.length) {
        sharedGst = `${configuredGst.length} of ${variants.length} Set`;
        gstSummaryType = 'partial';
      } else {
        const distinctGst = Array.from(new Set(configuredGst.map(g => Math.round(Number(g) * 100))));
        if (distinctGst.length === 1) {
          sharedGst = `${distinctGst[0]}% GST`;
          gstSummaryType = 'configured';
        } else {
          sharedGst = 'Varies';
          gstSummaryType = 'varies';
        }
      }

      // Configuration Status Summary (COGS, Packaging, and GST all required)
      const configuredVariantCount = variants.filter(v => v.landed_cogs !== null && v.packaging_cost !== null && v.product_gst_slab !== null).length;
      const isAllConfigured = configuredVariantCount === variants.length;
      const isPartiallyConfigured = configuredVariantCount > 0 && configuredVariantCount < variants.length;

      // Filter Mode check
      if (filterMode === 'REQUIRES_ATTENTION' && isAllConfigured) continue;
      if (filterMode === 'CONFIGURED' && !isAllConfigured) continue;

      // Search Filtering: matches parent name, SKU, variant title, variant SKU, or shopify_product_id
      if (q) {
        const parentMatches = (group.name || '').toLowerCase().includes(q) || 
                              (sharedSku || '').toLowerCase().includes(q) ||
                              (group.shopify_product_id || '').toLowerCase().includes(q);
        
        const matchingVariants = variants.filter(v => 
          (v.name || '').toLowerCase().includes(q) ||
          (v.sku || '').toLowerCase().includes(q) ||
          (v.variant_title || '').toLowerCase().includes(q) ||
          (v.variant_id || '').toLowerCase().includes(q) ||
          (v.shopify_variant_id || '').toLowerCase().includes(q)
        );

        if (!parentMatches && matchingVariants.length === 0) {
          continue;
        }
      }

      groupList.push({
        ...group,
        sharedSku,
        sharedPrice,
        sharedCogs,
        cogsSummaryType,
        sharedPackaging,
        packagingSummaryType,
        sharedGst,
        gstSummaryType,
        configuredVariantCount,
        isAllConfigured,
        isPartiallyConfigured,
        isMultiVariant: variants.length > 1
      });
    }

    return groupList;
  }, [products, search, filterMode, statusFilter]);

  // All currently visible variant IDs across visible groups
  const allVisibleVariantIds = useMemo(() => {
    return groupedProducts.flatMap(g => g.variants.map(v => v.id));
  }, [groupedProducts]);

  // Bulk actions toggle select all
  const toggleSelectAll = () => {
    if (selectedIds.length === allVisibleVariantIds.length && allVisibleVariantIds.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(allVisibleVariantIds);
    }
  };

  // Product & Variant Grain Separation
  const activeProductsList = useMemo(() => {
    const safeProducts = Array.isArray(products) ? products : (products?.data || []);
    return safeProducts.filter(p => !p.status || p.status === 'active');
  }, [products]);
  const archivedProductsList = useMemo(() => {
    const safeProducts = Array.isArray(products) ? products : (products?.data || []);
    return safeProducts.filter(p => p.status === 'archived');
  }, [products]);

  const distinctActiveProductCount = useMemo(() => {
    const ids = new Set(activeProductsList.map(p => p.shopify_product_id).filter(Boolean));
    return ids.size || activeProductsList.length;
  }, [activeProductsList]);

  const activeSkuCount = activeProductsList.length;
  const completeCount = activeProductsList.filter(p => p.landed_cogs !== null && p.packaging_cost !== null && p.product_gst_slab !== null).length;
  const unconfiguredCount = activeSkuCount - completeCount;

  const deliveryCoverage = deliveryData?.coverage;
  const unavailableDeliverySources = deliveryCoverage?.filter(source => !source.available) || [];
  const deliveryReportUnavailable = Boolean(deliveryError) || noDeliverySources || (Array.isArray(deliveryCoverage) && !deliveryCoverage.some(source => source.available));
  const deliveryCount = value => deliveryReportUnavailable || value == null ? 'Not Available' : Number(value).toLocaleString('en-IN');
  const delProducts = deliveryData?.products || [];
  
  // Simplified AUTO / MANUAL counts for pills & metrics
  const counts = useMemo(() => {
    return {
      autoCount: delProducts.filter(p => (p.cod?.mode === 'AUTO' || p.cod?.state === 'AUTO') || (p.prepaid?.mode === 'AUTO' || p.prepaid?.state === 'AUTO')).length,
      manualCount: delProducts.filter(p => (p.cod?.mode === 'MANUAL' || p.cod?.state === 'MANUAL') || (p.prepaid?.mode === 'MANUAL' || p.prepaid?.state === 'MANUAL')).length
    };
  }, [delProducts]);

  const { autoCount, manualCount } = counts;

  const sortedDeliveryProducts = useMemo(() => {
    const q = deliverySearch.toLowerCase();
    const filteredList = delProducts.filter(p => {
      const matchesSearch = !q || (p.productName || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
      return matchesSearch;
    });

    return filteredList.sort((a, b) => {
      let valA, valB;
      switch (drSortField) {
        case 'productName':
          valA = (a.productName || '').toLowerCase();
          valB = (b.productName || '').toLowerCase();
          return drSortDir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        case 'sku':
          valA = (a.sku || '').toLowerCase();
          valB = (b.sku || '').toLowerCase();
          return drSortDir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        case 'totalOrders':
          valA = a.totalOrders || a.shopifyOrderMix?.totalOrders || 0;
          valB = b.totalOrders || b.shopifyOrderMix?.totalOrders || 0;
          break;
        case 'codOrders':
          valA = a.codOrders || a.shopifyOrderMix?.codOrders || 0;
          valB = b.codOrders || b.shopifyOrderMix?.codOrders || 0;
          break;
        case 'prepaidOrders':
          valA = a.prepaidOrders || a.shopifyOrderMix?.prepaidOrders || 0;
          valB = b.prepaidOrders || b.shopifyOrderMix?.prepaidOrders || 0;
          break;
        case 'terminalOrders':
          valA = a.terminalOrders || (a.cod?.lifetimeTerminalOrders || 0) + (a.prepaid?.lifetimeTerminalOrders || 0);
          valB = b.terminalOrders || (b.cod?.lifetimeTerminalOrders || 0) + (b.prepaid?.lifetimeTerminalOrders || 0);
          break;
        case 'deliveredOrders':
          valA = a.deliveredOrders || (a.cod?.periodDeliveredOrders || 0) + (a.prepaid?.periodDeliveredOrders || 0);
          valB = b.deliveredOrders || (b.cod?.periodDeliveredOrders || 0) + (b.prepaid?.periodDeliveredOrders || 0);
          break;
        case 'finalRtoOrders':
          valA = a.finalRtoOrders || (a.cod?.periodFinalRtoOrders || 0) + (a.prepaid?.periodFinalRtoOrders || 0);
          valB = b.finalRtoOrders || (b.cod?.periodFinalRtoOrders || 0) + (b.prepaid?.periodFinalRtoOrders || 0);
          break;
        case 'activeNdrOrders':
          valA = a.activeNdrOrders || (a.cod?.periodActiveNdrOrders || 0) + (a.prepaid?.periodActiveNdrOrders || 0);
          valB = b.activeNdrOrders || (b.cod?.periodActiveNdrOrders || 0) + (b.prepaid?.periodActiveNdrOrders || 0);
          break;
        case 'codRate':
          valA = a.codDeliveryRate ?? a.codCalculation?.deliveryRate ?? a.cod?.canonicalDeliveryRate ?? -1;
          valB = b.codDeliveryRate ?? b.codCalculation?.deliveryRate ?? b.cod?.canonicalDeliveryRate ?? -1;
          break;
        case 'prepaidRate':
          valA = a.prepaidDeliveryRate ?? a.prepaidCalculation?.deliveryRate ?? a.prepaid?.canonicalDeliveryRate ?? -1;
          valB = b.prepaidDeliveryRate ?? b.prepaidCalculation?.deliveryRate ?? b.prepaid?.canonicalDeliveryRate ?? -1;
          break;
        case 'blendedRate':
          valA = a.blendedDeliveryRate ?? a.blendedCalculation?.deliveryRate ?? a.canonicalDeliveryRate ?? -1;
          valB = b.blendedDeliveryRate ?? b.blendedCalculation?.deliveryRate ?? b.canonicalDeliveryRate ?? -1;
          break;
        case 'weeklyChange':
          valA = a.weeklyDeltaPoints ?? -999;
          valB = b.weeklyDeltaPoints ?? -999;
          break;
        default:
          valA = a.totalOrders || a.shopifyOrderMix?.totalOrders || 0;
          valB = b.totalOrders || b.shopifyOrderMix?.totalOrders || 0;
      }
      return drSortDir === 'asc' ? valA - valB : valB - valA;
    });
  }, [delProducts, deliverySearch, drSortField, drSortDir]);

  const deliveryTotals = useMemo(() => {
    let totalOrders = 0;
    let matchedOrders = 0;
    let unmatchedOrders = 0;
    let newCount = 0;
    let pickupCount = 0;
    let inTransitCount = 0;
    let ndrCount = 0;
    let deliveredCount = 0;
    let rtoCount = 0;
    let lostCount = 0;
    let cancelledCount = 0;
    let codDelivered = 0;
    let codRto = 0;
    let prepaidDelivered = 0;
    let prepaidRto = 0;

    for (const p of sortedDeliveryProducts) {
      const sb = p.statusBreakdown || p.pipelineBreakdown || {};
      const mix = p.shopifyOrderMix || {};
      const match = p.logisticsMatching || {};
      const codCalc = p.codCalculation || {};
      const prepCalc = p.prepaidCalculation || {};

      totalOrders += (p.totalOrders || mix.totalOrders || 0);
      matchedOrders += (match.matchedOrders || 0);
      unmatchedOrders += (match.unmatchedOrders || 0);

      newCount += (sb.new || sb.unfulfilled || 0);
      pickupCount += (sb.pickupPending || 0);
      inTransitCount += (sb.inTransit || 0);
      ndrCount += (sb.ndr || 0);
      deliveredCount += (sb.delivered || 0);
      rtoCount += (sb.rto || 0);
      lostCount += (sb.lost || sb.exception || 0);
      cancelledCount += (sb.cancelled || 0);

      codDelivered += (codCalc.delivered ?? p.cod?.deliveredOrders ?? 0);
      codRto += (codCalc.rto ?? p.cod?.finalRtoOrders ?? 0);

      prepaidDelivered += (prepCalc.delivered ?? p.prepaid?.deliveredOrders ?? 0);
      prepaidRto += (prepCalc.rto ?? p.prepaid?.finalRtoOrders ?? 0);
    }

    // When viewing all products without search filter, use backend canonical portfolio stats directly for 100% parity
    const isFiltered = Boolean(deliverySearch && deliverySearch.trim());
    const portfolioStats = deliveryData?.portfolioStats;

    if (!isFiltered && portfolioStats) {
      return {
        count: sortedDeliveryProducts.length,
        totalOrders: portfolioStats.totalShopifyOrders ?? totalOrders,
        matchedOrders: portfolioStats.totalMatchedOrders ?? matchedOrders,
        unmatchedOrders: portfolioStats.totalUnmatchedOrders ?? unmatchedOrders,
        newCount: portfolioStats.unfulfilled ?? newCount,
        pickupCount: portfolioStats.pickupPending ?? pickupCount,
        inTransitCount: portfolioStats.inTransit ?? inTransitCount,
        ndrCount: portfolioStats.ndr ?? ndrCount,
        deliveredCount: portfolioStats.delivered ?? deliveredCount,
        rtoCount: portfolioStats.rto ?? rtoCount,
        lostCount: portfolioStats.lost ?? portfolioStats.exception ?? lostCount,
        cancelledCount: portfolioStats.cancelled ?? cancelledCount,
        codRate: portfolioStats.cod?.deliveryRate ?? null,
        prepRate: portfolioStats.prepaid?.deliveryRate ?? null,
        blendedRate: portfolioStats.blended?.deliveryRate ?? null,
        totalPipeline: portfolioStats.totalPipeline ?? (newCount + pickupCount + inTransitCount + ndrCount + deliveredCount + rtoCount + lostCount)
      };
    }

    const codEligible = codDelivered + codRto;
    const codRate = codEligible > 0 
      ? Number(((codDelivered / codEligible) * 100).toFixed(1)) 
      : null;

    const prepEligible = prepaidDelivered + prepaidRto;
    const prepRate = prepEligible > 0 
      ? Number(((prepaidDelivered / prepEligible) * 100).toFixed(1)) 
      : null;

    const totalEligible = codEligible + prepEligible;
    const totalDelivered = codDelivered + prepaidDelivered;
    const blendedRate = totalEligible > 0 
      ? Number(((totalDelivered / totalEligible) * 100).toFixed(1)) 
      : null;

    return {
      count: sortedDeliveryProducts.length,
      totalOrders,
      matchedOrders,
      unmatchedOrders,
      newCount,
      pickupCount,
      inTransitCount,
      ndrCount,
      deliveredCount,
      rtoCount,
      lostCount,
      cancelledCount,
      codRate,
      prepRate,
      blendedRate,
      totalPipeline: newCount + pickupCount + inTransitCount + ndrCount + deliveredCount + rtoCount + lostCount
    };
  }, [sortedDeliveryProducts, deliveryData, deliverySearch]);

  return (
    <div 
      className={`p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1600px] mx-auto relative ${isLoadingDelivery || isSyncing || isDataRefreshing ? 'is-refreshing-data' : ''} ${isSyncing ? 'is-syncing-data' : ''}`}
      data-refreshing={isLoadingDelivery || isSyncing || isDataRefreshing ? 'true' : 'false'}
      data-syncing={isSyncing ? 'true' : 'false'}
    >
      <LoadingBar isLoading={isLoading || isLoadingDelivery} />

      {activeTab === 'catalog' && (
        <div className="space-y-6 animate-in fade-in duration-150">
          {/* Minimal Catalog Actions Bar */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-mono font-bold uppercase px-2.5 py-1 rounded-full bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 border border-[var(--border)]">
                {distinctActiveProductCount} Products
              </span>
              <span className="text-[10px] font-mono font-bold uppercase px-2.5 py-1 rounded-full bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 border border-[var(--border)]">
                {activeSkuCount} SKUs
              </span>
              {archivedProductsList.length > 0 && (
                <span className="text-[10px] font-mono font-bold uppercase px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                  {archivedProductsList.length} Archived
                </span>
              )}
            </div>

            {/* Catalog Health & Sync */}
            <div className="flex items-center gap-3">
              <div className="px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-2xs flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <span className={`h-2 w-2 rounded-full ${completeCount === activeSkuCount ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'}`}></span>
                <span>Configured: {completeCount} / {activeSkuCount} SKUs</span>
              </div>

              <button
                onClick={async () => {
                  if (onSyncShopifyCatalog) await onSyncShopifyCatalog();
                  else await api.syncShopifyCatalog();
                  await loadProducts();
                  setLastSynced(new Date());
                }}
                className="gp-button-primary text-xs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Catalog</span>
              </button>
            </div>
          </div>

      {/* Catalog Scope & Filter Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 flex-wrap">
        {/* Left: Status Toggle + Filter Mode Pills */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Status Scope Selector */}
          <div className="flex items-center gap-1 bg-[var(--surface)] p-1 rounded-xl border border-[var(--border)] text-xs font-bold shadow-2xs">
            <button
              onClick={() => setStatusFilter('active')}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                statusFilter === 'active' ? 'bg-[var(--brand-primary)] text-white shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
              }`}
            >
              Active ({activeSkuCount})
            </button>
            {archivedProductsList.length > 0 && (
              <button
                onClick={() => setStatusFilter('archived')}
                className={`px-3 py-1.5 rounded-lg transition-all ${
                  statusFilter === 'archived' ? 'bg-[var(--brand-primary)] text-white shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                Archived ({archivedProductsList.length})
              </button>
            )}
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                statusFilter === 'all' ? 'bg-[var(--brand-primary)] text-white shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
              }`}
            >
              All ({products.length})
            </button>
          </div>

          {/* Configuration Queue Filter Pills */}
          <div className="flex items-center gap-1 bg-[var(--surface)] p-1 rounded-xl border border-[var(--border)] text-xs font-bold shadow-2xs">
            <button
              onClick={() => setFilterMode('ALL')}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                filterMode === 'ALL' ? 'bg-[var(--brand-primary)] text-white shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
              }`}
            >
              All Items ({allVisibleVariantIds.length})
            </button>
            <button
              onClick={() => setFilterMode('REQUIRES_ATTENTION')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                filterMode === 'REQUIRES_ATTENTION' 
                  ? 'bg-amber-500 text-white shadow-xs' 
                  : 'text-amber-700 dark:text-amber-400 hover:bg-amber-500/10'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Requires Attention ({unconfiguredCount})
            </button>
            <button
              onClick={() => setFilterMode('CONFIGURED')}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                filterMode === 'CONFIGURED' ? 'bg-emerald-600 text-white shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
              }`}
            >
              Configured ({completeCount})
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="flex items-center gap-2 bg-[var(--surface)] px-3 py-1.5 rounded-xl border border-[var(--border)] min-w-[280px]">
          <Search className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
          <input 
            type="text"
            placeholder="Search SKU or product title..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-xs font-medium bg-transparent focus:outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
        </div>
      </div>

      {/* Bulk Edit Action Toolbar (When 1+ Selected) */}
      {selectedIds.length > 0 && (
        <div className="p-4 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm animate-in fade-in duration-200">
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 bg-forest text-ecru dark:bg-ecru dark:text-forest font-mono font-bold text-xs rounded-xl">
              {selectedIds.length} Selected
            </span>
            <span className="text-xs font-bold text-[var(--text-primary)]">Bulk Financial Configuration:</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Bulk GST Slab */}
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-bold text-[var(--text-secondary)]">GST:</label>
              <select
                value={bulkGst}
                onChange={(e) => setBulkGst(e.target.value)}
                className="gp-input py-1 px-2 text-xs font-bold bg-[var(--surface)] text-[var(--text-primary)]"
              >
                <option value="">No Change</option>
                <option value="0">0% Slab</option>
                <option value="0.03">3% Slab</option>
                <option value="0.05">5% Slab</option>
                <option value="0.12">12% Slab</option>
                <option value="0.18">18% Slab</option>
                <option value="0.28">28% Slab</option>
              </select>
            </div>

            {/* Bulk Landed COGS */}
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-bold text-[var(--text-secondary)]">Landed COGS (₹):</label>
              <input
                type="number"
                placeholder="Amount"
                value={bulkCogs}
                onChange={(e) => setBulkCogs(e.target.value)}
                className="gp-input py-1 px-2 text-xs font-mono font-bold w-20 bg-[var(--surface)] text-[var(--text-primary)]"
              />
            </div>

            {/* Bulk Packaging Cost */}
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-bold text-[var(--text-secondary)]">Packaging (₹):</label>
              <input
                type="number"
                placeholder="Amount"
                value={bulkPackaging}
                onChange={(e) => setBulkPackaging(e.target.value)}
                className="gp-input py-1 px-2 text-xs font-mono font-bold w-20 bg-[var(--surface)] text-[var(--text-primary)]"
              />
            </div>

            {/* Apply Button */}
            <button
              onClick={handleOpenBulkConfirm}
              disabled={bulkGst === '' && bulkCogs === '' && bulkPackaging === ''}
              className="gp-button-primary text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Apply to {selectedIds.length} SKUs</span>
            </button>

            <button
              onClick={() => setSelectedIds([])}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Catalog Table */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs p-5 sm:p-6 space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
                <th className="py-3 px-3 w-8">
                  <input 
                    type="checkbox"
                    checked={selectedIds.length === allVisibleVariantIds.length && allVisibleVariantIds.length > 0}
                    onChange={toggleSelectAll}
                    className="rounded border-[var(--border)] text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-3">
                  <div className="flex items-center gap-1.5">
                    <span>Product / Canonical SKU</span>
                    <InfoTooltip text="Product title and SKU used to match commerce and fulfillment records" />
                  </div>
                </th>
                <th className="py-3 px-3 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Current Price</span>
                    <InfoTooltip text="Active selling price from Shopify product listing" />
                  </div>
                </th>
                <th className="py-3 px-3 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Current Landed COGS</span>
                    <InfoTooltip metricKey="landedUnitCost" />
                  </div>
                </th>
                <th className="py-3 px-3 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Packaging Cost</span>
                    <InfoTooltip text="Unit packaging material cost (boxes, flyers, tape, inserts)" />
                  </div>
                </th>
                <th className="py-3 px-3 text-center">
                  <div className="flex items-center justify-center gap-1.5">
                    <span>GST Slab</span>
                    <InfoTooltip text="Statutory Goods and Services Tax rate applicable to this product category" />
                  </div>
                </th>
                <th className="py-3 px-3 text-center">
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Config Status</span>
                    <InfoTooltip metricKey="cogsCoveragePct" />
                  </div>
                </th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] font-sans">
              {groupedProducts.length > 0 ? (
                groupedProducts.map((group) => {
                  const isMultiVariant = group.isMultiVariant; // group.variants.length > 1
                  const isExpanded = expandedGroupKeys.has(group.groupKey) || Boolean(search.trim());

                  if (!isMultiVariant) {
                    // -------------------------------------------------------------
                    // 1. SINGLE-VARIANT PRODUCT: Render normal single row as today
                    // -------------------------------------------------------------
                    const p = group.variants[0];
                    const isConfigured = p.landed_cogs !== null && p.packaging_cost !== null && p.product_gst_slab !== null;
                    const isSelected = selectedIds.includes(p.id);

                    return (
                      <tr 
                        key={p.id}
                        onClick={() => handleOpenCostModal(p)}
                        className={`hover:bg-[var(--hover)] cursor-pointer transition-colors group ${
                          isSelected ? 'bg-[var(--surface-subtle)]' : ''
                        }`}
                      >
                        <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                          <input 
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => toggleSelect(p.id, e)}
                            className="rounded border-[var(--border)] text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] cursor-pointer"
                          />
                        </td>

                        <td className="py-3 px-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center">
                              {p.image_url || p.featured_image_url ? (
                                <img 
                                  src={p.image_url || p.featured_image_url} 
                                  alt={p.name}
                                  className="w-full h-full object-cover"
                                  onError={(e) => { e.target.style.display = 'none'; }}
                                />
                              ) : (
                                <Package className="w-5 h-5 text-[var(--text-muted)]" />
                              )}
                            </div>
                            <div className="space-y-0.5 min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                                <span className="font-bold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)] truncate max-w-[260px] lg:max-w-[360px] xl:max-w-[460px]" title={p.name}>
                                  {p.name}
                                </span>
                                {p.status === 'archived' && (
                                  <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-600 border border-amber-500/20 shrink-0">
                                    Archived
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                                  p.sku 
                                    ? 'text-[var(--text-secondary)] bg-[var(--surface-subtle)] border-[var(--border)]' 
                                    : 'text-[var(--text-muted)] italic bg-[var(--surface-subtle)]/50 border-[var(--border)]'
                                }`}>
                                  {p.sku || 'No SKU'}
                                </span>
                                {p.variant_title && (
                                  <span className="text-[10px] text-[var(--text-muted)] font-medium italic shrink-0">
                                    ({p.variant_title})
                                  </span>
                                )}
                                {p.shopify_product_id && (
                                  <span className="text-[9px] text-[var(--text-muted)] font-mono hidden 2xl:inline shrink-0" title={`Shopify Product ID: ${p.shopify_product_id}`}>
                                    #{p.shopify_product_id.slice(-6)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right font-mono font-bold text-[var(--text-primary)]">
                          ₹{p.cod_price || p.prepaid_price || 0}
                        </td>

                        {/* Landed COGS Column */}
                        <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <span className={`font-mono font-bold ${
                              p.landed_cogs !== null ? 'text-[var(--text-primary)]' : 'text-amber-600 dark:text-amber-400 italic text-xs'
                            }`}>
                              {p.landed_cogs !== null ? `₹${p.landed_cogs}` : 'Config Required'}
                            </span>
                            <button
                              onClick={() => handleOpenCostModal(p)}
                              className="p-1 hover:bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--brand-primary)] rounded-lg transition-colors"
                              title="Edit Costs & Economics"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>

                        {/* Packaging Cost Column */}
                        <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <span className={`font-mono font-bold ${
                              p.packaging_cost !== null ? 'text-[var(--text-primary)]' : 'text-amber-600 dark:text-amber-400 italic text-xs'
                            }`}>
                              {p.packaging_cost !== null ? `₹${p.packaging_cost}` : 'Config Required'}
                            </span>
                            <button
                              onClick={() => handleOpenCostModal(p)}
                              className="p-1 hover:bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--brand-primary)] rounded-lg transition-colors"
                              title="Edit Packaging Cost"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>

                        {/* GST Slab Column */}
                        <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1">
                            <span className={`font-mono font-bold text-xs px-2.5 py-0.5 rounded-full border ${
                              p.product_gst_slab !== null 
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25' 
                                : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25 italic'
                            }`}>
                              {p.product_gst_slab !== null ? `${Math.round(p.product_gst_slab * 100)}% GST` : 'Config Required'}
                            </span>
                            <button
                              onClick={() => handleOpenCostModal(p)}
                              className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded transition"
                              title="Edit GST Rate"
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>

                        {/* Status Column */}
                        <td className="py-3 px-3 text-center">
                          {isConfigured ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 font-mono">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Ready
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 font-mono">
                              <AlertCircle className="h-3.5 w-3.5" />
                              {p.landed_cogs === null && p.packaging_cost === null && p.product_gst_slab === null 
                                ? 'Needs Setup' 
                                : (p.landed_cogs === null ? 'Missing COGS' : (p.packaging_cost === null ? 'Missing Packaging' : 'Missing GST'))}
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleOpenCostHistory(p)}
                              className="flex items-center gap-1 px-2.5 py-1 bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-secondary)] font-bold text-[11px] rounded-lg transition-colors border border-[var(--border)]"
                              title="View Effective-Dated Cost History"
                            >
                              <History className="h-3 w-3" />
                              <span>History</span>
                            </button>

                            <button
                              onClick={() => handleOpenCostModal(p)}
                              className={`px-2.5 py-1 font-bold text-[11px] rounded-lg transition-colors border flex items-center gap-1 ${
                                !isConfigured
                                  ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                  : 'bg-forest/10 hover:bg-forest/20 text-forest dark:text-ecru border-forest/20'
                              }`}
                            >
                              {!isConfigured && <AlertCircle className="h-3 w-3" />}
                              <span>{!isConfigured ? 'Configure Costs' : 'Update Cost'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  // -------------------------------------------------------------
                  // 2. MULTI-VARIANT PRODUCT: Render 1 Parent Row + Collapsible Variant Sub-Rows
                  // -------------------------------------------------------------
                  const allGroupSelected = isGroupFullySelected(group.variants);
                  const partialGroupSelected = isGroupPartiallySelected(group.variants);

                  return (
                    <React.Fragment key={group.groupKey}>
                      {/* Parent Row */}
                      <tr
                        onClick={(e) => toggleExpandGroup(group.groupKey, e)}
                        className={`hover:bg-[var(--hover)] cursor-pointer transition-colors border-b border-[var(--border)] group ${
                          isExpanded ? 'bg-[var(--surface-subtle)]/70' : ''
                        }`}
                      >
                        <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                          <input 
                            type="checkbox"
                            checked={allGroupSelected}
                            ref={el => { if (el) el.indeterminate = partialGroupSelected; }}
                            onChange={(e) => toggleSelectGroup(group.variants, e)}
                            className="rounded border-[var(--border)] text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] cursor-pointer"
                          />
                        </td>

                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                            <button 
                              type="button"
                              onClick={(e) => toggleExpandGroup(group.groupKey, e)}
                              className="p-1 -ml-1 rounded-md text-[var(--text-muted)] hover:text-[var(--brand-primary)] hover:bg-[var(--surface-subtle)] transition shrink-0"
                              title={isExpanded ? 'Collapse Variants' : 'Expand Variants'}
                            >
                              <ChevronRight className={`h-4 w-4 transform transition-transform duration-200 ${isExpanded ? 'rotate-90 text-[var(--brand-primary)]' : ''}`} />
                            </button>

                            <span className="font-bold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)] truncate max-w-[260px] lg:max-w-[360px] xl:max-w-[440px]" title={group.name}>
                              {group.name}
                            </span>

                            <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                              group.sharedSku !== 'No SKU'
                                ? 'text-[var(--text-secondary)] bg-[var(--surface-subtle)] border-[var(--border)]' 
                                : 'text-[var(--text-muted)] italic bg-[var(--surface-subtle)]/50 border-[var(--border)]'
                            }`}>
                              {group.sharedSku}
                            </span>

                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20 font-mono shrink-0">
                              {group.variants.length} Variants
                            </span>

                            {group.status === 'archived' && (
                              <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-600 border border-amber-500/20 shrink-0">
                                Archived
                              </span>
                            )}

                            {group.shopify_product_id && (
                              <span className="text-[9px] text-[var(--text-muted)] font-mono hidden 2xl:inline shrink-0" title={`Shopify Product ID: ${group.shopify_product_id}`}>
                                #{group.shopify_product_id.slice(-6)}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Current Price Summary */}
                        <td className="py-3 px-3 text-right font-mono font-bold text-[var(--text-primary)]">
                          {group.sharedPrice}
                        </td>

                        {/* Current Landed COGS Summary */}
                        <td className="py-3 px-3 text-right font-mono font-bold">
                          <span className={group.cogsSummaryType === 'configured' ? 'text-[var(--text-primary)]' : group.cogsSummaryType === 'varies' ? 'text-[var(--text-secondary)] italic' : 'text-amber-600 dark:text-amber-400 italic text-xs'}>
                            {group.sharedCogs}
                          </span>
                        </td>

                        {/* Packaging Cost Summary */}
                        <td className="py-3 px-3 text-right font-mono font-bold">
                          <span className={group.packagingSummaryType === 'configured' ? 'text-[var(--text-primary)]' : group.packagingSummaryType === 'varies' ? 'text-[var(--text-secondary)] italic' : 'text-amber-600 dark:text-amber-400 italic text-xs'}>
                            {group.sharedPackaging}
                          </span>
                        </td>

                        {/* GST Slab Summary */}
                        <td className="py-3 px-3 text-center">
                          <span className={`font-mono font-bold text-xs px-2.5 py-0.5 rounded-full border ${
                            group.gstSummaryType === 'configured' 
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25' 
                              : group.gstSummaryType === 'varies'
                              ? 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)]'
                              : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25 italic'
                          }`}>
                            {group.sharedGst}
                          </span>
                        </td>

                        {/* Config Status Summary */}
                        <td className="py-3 px-3 text-center">
                          {group.isAllConfigured ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 font-mono">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Ready
                            </span>
                          ) : group.isPartiallyConfigured ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 font-mono">
                              <AlertCircle className="h-3.5 w-3.5" />
                              {group.configuredVariantCount} of {group.variants.length} Ready
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 font-mono">
                              <AlertCircle className="h-3.5 w-3.5" />
                              Needs Setup
                            </span>
                          )}
                        </td>

                        {/* Parent Row Actions */}
                        <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={(e) => toggleExpandGroup(group.groupKey, e)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-secondary)] font-bold text-[11px] rounded-lg transition-colors border border-[var(--border)]"
                          >
                            <span>{isExpanded ? 'Hide Variants' : 'View Variants'}</span>
                            <ChevronDown className={`h-3 w-3 transform transition-transform duration-200 ${isExpanded ? 'rotate-180 text-[var(--brand-primary)]' : ''}`} />
                          </button>
                        </td>
                      </tr>

                      {/* Expanded Child Variant Rows */}
                      {isExpanded && group.variants.map((v, idx) => {
                        const isVarConfigured = v.landed_cogs !== null && v.packaging_cost !== null && v.product_gst_slab !== null;
                        const isVarSelected = selectedIds.includes(v.id);
                        const isLastVariant = idx === group.variants.length - 1;

                        return (
                          <tr
                            key={v.id}
                            onClick={() => handleOpenCostModal(v)}
                            className={`hover:bg-[var(--hover)] cursor-pointer transition-colors bg-[var(--surface-subtle)]/30 dark:bg-white/[0.015] ${
                              isLastVariant ? 'border-b-2 border-[var(--border)]' : 'border-b border-[var(--border)]/50'
                            } ${isVarSelected ? 'bg-[var(--surface-subtle)]' : ''}`}
                          >
                            <td className="py-2.5 px-3 pl-5" onClick={(e) => e.stopPropagation()}>
                              <input 
                                type="checkbox"
                                checked={isVarSelected}
                                onChange={(e) => toggleSelect(v.id, e)}
                                className="rounded border-[var(--border)] text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] cursor-pointer"
                              />
                            </td>

                            <td className="py-2.5 px-3 pl-8">
                              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                                <span className="text-[var(--text-muted)] font-mono select-none text-xs">↳</span>
                                <span className="font-semibold text-xs text-[var(--text-primary)]">
                                  {v.variant_title || 'Default Variant'}
                                </span>
                                <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                                  v.sku 
                                    ? 'text-[var(--text-secondary)] bg-[var(--surface)] border-[var(--border)]' 
                                    : 'text-[var(--text-muted)] italic bg-[var(--surface)] border-[var(--border)]'
                                }`}>
                                  {v.sku || 'No SKU'}
                                </span>
                                {v.shopify_variant_id && (
                                  <span className="text-[9px] font-mono text-[var(--text-muted)] hidden 2xl:inline shrink-0" title={`Shopify Variant ID: ${v.shopify_variant_id}`}>
                                    Var #{v.shopify_variant_id.slice(-6)}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-xs text-[var(--text-primary)]">
                              ₹{v.cod_price || v.prepaid_price || 0}
                            </td>

                            {/* Variant Landed COGS */}
                            <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-1.5">
                                <span className={`font-mono font-bold text-xs ${
                                  v.landed_cogs !== null ? 'text-[var(--text-primary)]' : 'text-amber-600 dark:text-amber-400 italic'
                                }`}>
                                  {v.landed_cogs !== null ? `₹${v.landed_cogs}` : 'Config Required'}
                                </span>
                                <button
                                  onClick={() => handleOpenCostModal(v)}
                                  className="p-1 hover:bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--brand-primary)] rounded-md transition-colors"
                                  title="Edit Variant Costs"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                              </div>
                            </td>

                            {/* Variant Packaging Cost */}
                            <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-1.5">
                                <span className={`font-mono font-bold text-xs ${
                                  v.packaging_cost !== null ? 'text-[var(--text-primary)]' : 'text-amber-600 dark:text-amber-400 italic'
                                }`}>
                                  {v.packaging_cost !== null ? `₹${v.packaging_cost}` : 'Config Required'}
                                </span>
                                <button
                                  onClick={() => handleOpenCostModal(v)}
                                  className="p-1 hover:bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--brand-primary)] rounded-md transition-colors"
                                  title="Edit Variant Packaging Cost"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                              </div>
                            </td>

                            {/* Variant GST Slab */}
                            <td className="py-2.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-center gap-1">
                                <span className={`font-mono font-bold text-[11px] px-2 py-0.5 rounded-full border ${
                                  v.product_gst_slab !== null 
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25' 
                                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25 italic'
                                }`}>
                                  {v.product_gst_slab !== null ? `${Math.round(v.product_gst_slab * 100)}% GST` : 'Config Required'}
                                </span>
                                <button
                                  onClick={() => handleOpenCostModal(v)}
                                  className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded transition"
                                  title="Edit Variant GST"
                                >
                                  <Edit3 className="h-2.5 w-2.5" />
                                </button>
                              </div>
                            </td>

                            {/* Variant Status */}
                            <td className="py-2.5 px-3 text-center">
                              {isVarConfigured ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 font-mono">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Ready
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-400 font-mono">
                                  <AlertCircle className="h-3 w-3" />
                                  {v.landed_cogs === null && v.packaging_cost === null && v.product_gst_slab === null 
                                    ? 'Needs Setup' 
                                    : (v.landed_cogs === null ? 'Missing COGS' : (v.packaging_cost === null ? 'Missing Packaging' : 'Missing GST'))}
                                </span>
                              )}
                            </td>

                            {/* Variant Actions */}
                            <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => handleOpenCostHistory(v)}
                                  className="flex items-center gap-1 px-2.5 py-1 bg-[var(--surface)] hover:bg-[var(--hover)] text-[var(--text-secondary)] font-bold text-[11px] rounded-lg transition-colors border border-[var(--border)]"
                                  title="View Cost History"
                                >
                                  <History className="h-3 w-3" />
                                  <span>History</span>
                                </button>

                                <button
                                  onClick={() => handleOpenCostModal(v)}
                                  className={`px-2.5 py-1 font-bold text-[11px] rounded-lg transition-colors border flex items-center gap-1 ${
                                    !isVarConfigured
                                      ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                      : 'bg-forest/10 hover:bg-forest/20 text-forest dark:text-ecru border-forest/20'
                                  }`}
                                >
                                  <span>{!isVarConfigured ? 'Configure' : 'Update'}</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[var(--text-muted)] font-mono text-xs">
                    No products matching your search / filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )}

  {activeTab === 'delivery_rates' && (
    <div className="space-y-6 animate-in fade-in duration-150">
      {/* Minimal Delivery Rate Actions Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        {deliverySelection && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-[var(--text-primary)]">Delivery report</span>
            <ReportDropdown title="Delivery Rates" choices={deliveryChoices} selected={deliverySelection} onSelect={provider => {
              if (provider === deliveryProvider) return;
              deliveryRequestSeqRef.current++;
              setDeliveryData(null);
              setNdrStats(null);
              setDeliveryProvider(provider);
            }} />
          </div>
        )}

        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              setSelectedHistorySku(null);
              setSelectedHistorySkuName(null);
              setIsHistoryModalOpen(true);
            }}
            disabled={!deliveryProvider}
            className="gp-button-secondary text-xs flex items-center gap-1.5"
          >
            <Calendar className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
            <span>Delivery Rate History</span>
          </button>
          <button
            onClick={handleRefreshDeliveryMetrics}
            disabled={isLoadingDelivery || !deliveryProvider}
            className="gp-button-secondary text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDelivery ? 'animate-spin' : ''}`} />
            <span>{isLoadingDelivery ? 'Refreshing…' : 'Refresh Metrics'}</span>
          </button>
        </div>
      </div>

      {(deliveryError || noDeliverySources || unavailableDeliverySources.length > 0 || deliveryCoverage?.length === 0) && (
        <div role="status" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--text-secondary)]">
          {deliveryError || (noDeliverySources || deliveryCoverage?.length === 0 ? 'Connect a fulfillment service to see delivery rates.' : unavailableDeliverySources.map(source => source.message).join(' '))}
        </div>
      )}
      {!deliveryData && !deliveryReportUnavailable && <p role="status" className="text-sm text-[var(--text-muted)]">Loading delivery report…</p>}
      {(deliveryData || deliveryReportUnavailable) && <>
      {/* 3 Business-Friendly Top Summary Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* Card 1: DELIVERY RATE */}
        <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-2xs flex flex-col justify-between h-full space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                Delivery Rate
              </span>
              <InfoTooltip text={deliveryCoverage ? 'Delivered orders divided by delivered orders plus completed returns.' : 'Expected delivery rate for eligible orders in the selected period.'} />
            </div>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
              <Truck className="h-4 w-4" />
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-3">
              <span className="text-3xl font-extrabold text-[var(--text-primary)] tracking-tight">
                {deliveryReportUnavailable ? 'Not Available' : deliveryData?.portfolioStats?.blended?.deliveryRate != null
                  ? `${Number(deliveryData.portfolioStats.blended.deliveryRate).toFixed(1)}%` 
                  : (!deliveryCoverage && deliveryTotals.blendedRate != null ? `${Number(deliveryTotals.blendedRate).toFixed(1)}%` : 'Not Available')}
              </span>
              <TrendIndicator value={deliveryData?.blendedWeeklyChange} isGoodWhen="up" />
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-1 font-medium">
              {deliveryReportUnavailable ? 'Not Available' : deliveryCoverage ? `${deliveryData?.portfolioStats?.blended?.eligible ?? 0} orders with a confirmed outcome.` : 'Expected rate across eligible orders in the selected period.'}
            </p>
          </div>
          <div className="pt-2 border-t border-[var(--border)]/50 flex items-center justify-between text-xs text-[var(--text-muted)] font-medium">
            <span>Delivered: <strong className="text-[var(--text-primary)]">{deliveryCount(deliveryData?.portfolioStats?.delivered ?? deliveryTotals.deliveredCount ?? 0)}</strong></span>
            <span>{deliveryCoverage ? 'Completed returns' : 'RTO'}: <strong className="text-[var(--text-primary)]">{deliveryCount(deliveryData?.portfolioStats?.finalRto ?? deliveryData?.portfolioStats?.rto ?? deliveryTotals.rtoCount ?? 0)}</strong></span>
            <span>Rate: <strong className="text-emerald-600 dark:text-emerald-400">{deliveryReportUnavailable || deliveryData?.portfolioStats?.blended?.deliveryRate == null ? 'Not Available' : `${Number(deliveryData.portfolioStats.blended.deliveryRate).toFixed(1)}%`}</strong></span>
          </div>
        </div>

        {/* Card 2: Dynamic NDR RECOVERY */}
        {(() => {
          const activeNdr = ndrStats || deliveryData?.ndrStats;
          return (
            <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-2xs flex flex-col justify-between h-full space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                    NDR RECOVERY
                  </span>
                  <InfoTooltip text={`NDR Delivered % measures the percentage of shipments with a failed delivery attempt that were successfully delivered upon reattempt.\n\nDelivered % = Recovered Deliveries (${activeNdr?.deliveredCases || 0}) ÷ Failed-Attempt Shipments (${activeNdr?.failedAttemptCases || activeNdr?.failedAttemptDenominator || 0})\n\nDiagnostics: ${activeNdr?.deliveredCases || 0} Delivered · ${activeNdr?.finalRtoCases || 0} RTO · ${activeNdr?.activeUnresolvedCases || 0} Open`} />
                </div>
                <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  <Activity className="h-4 w-4" />
                </div>
              </div>
              <div>
                {isLoadingDelivery ? (
                  <div className="space-y-2 py-1">
                    <div className="h-8 w-24 bg-[var(--hover)] animate-pulse rounded-lg" />
                    <div className="h-4 w-44 bg-[var(--hover)] animate-pulse rounded-md" />
                  </div>
                ) : deliveryReportUnavailable ? (
                  <p className="text-sm text-[var(--text-muted)]">Not Available</p>
                ) : activeNdr?.hasSufficientData ? (
                  <>
                    <div className="text-2xl font-extrabold text-[var(--text-primary)] tracking-tight">
                      {activeNdr.activeRatePct}%
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-1.5 font-medium">
                      {activeNdr.deliveredCases || 0} Recovered · {activeNdr.totalNdrCases || 0} NDR Shipments
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-base font-extrabold text-amber-500 tracking-tight">
                      Not Available
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">
                      No delivery exception has a verified final outcome in the selected period.
                    </p>
                  </>
                )}
              </div>
              <div className="pt-2 border-t border-[var(--border)]/50 flex items-center justify-between text-[11px] text-[var(--text-muted)] font-medium">
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {deliveryReportUnavailable ? 'Not Available' : `${activeNdr?.deliveredCases || 0} Del · ${activeNdr?.finalRtoCases || 0} RTO · ${activeNdr?.activeUnresolvedCases || 0} Open`}
                </span>
                <span>Source: Fulfillment Truth</span>
              </div>
            </div>
          );
        })()}

        {/* Card 3: FULFILLMENT PIPELINE */}
        <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-2xs flex flex-col justify-between h-full space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider truncate">
                Fulfillment Pipeline
              </span>
              <InfoTooltip text="Common delivery stages from the selected fulfillment sources." />
              <button
                onClick={() => setIsPipelineGuideOpen(true)}
                className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/20 text-[10px] font-bold transition-colors ml-0.5 shadow-2xs shrink-0"
                title="View fulfillment status guide"
              >
                <HelpCircle className="h-3 w-3" />
                <span>Guide</span>
              </button>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 ml-2">
              <span className="text-xs font-mono font-bold text-[var(--text-primary)] bg-[var(--surface-subtle)] px-2 py-0.5 rounded-lg border border-[var(--border)]">
                Total: {deliveryCount(deliveryData?.statusSummary?.total ?? 0)}
              </span>
              <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300">
                <Package className="h-4 w-4" />
              </div>
            </div>
          </div>
          <div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {/* 1. Unfulfilled */}
              <div className="bg-[var(--surface-subtle)] p-2 rounded-xl border border-[var(--border)] flex flex-col items-center justify-center">
                <div className="text-base font-extrabold font-mono text-slate-700 dark:text-slate-300">
                  {deliveryCount(deliveryData?.statusSummary?.unfulfilled ?? deliveryTotals.newCount ?? 0)}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-semibold mt-0.5">Unfulfilled</div>
              </div>
              {/* 2. In Transit */}
              <div className="bg-[var(--surface-subtle)] p-2 rounded-xl border border-[var(--border)] flex flex-col items-center justify-center">
                <div className="text-base font-extrabold font-mono text-blue-600 dark:text-blue-400">
                  {deliveryCount(deliveryData?.statusSummary?.inTransit ?? deliveryTotals.inTransitCount ?? 0)}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-semibold mt-0.5">In Transit</div>
              </div>
              {/* 3. NDR */}
              <div className="bg-[var(--surface-subtle)] p-2 rounded-xl border border-[var(--border)] flex flex-col items-center justify-center">
                <div className="text-base font-extrabold font-mono text-amber-600 dark:text-amber-400">
                  {deliveryCount(deliveryData?.statusSummary?.ndr ?? deliveryTotals.ndrCount ?? 0)}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-semibold mt-0.5">NDR</div>
              </div>
              {/* 4. Delivered */}
              <div className="bg-[var(--surface-subtle)] p-2 rounded-xl border border-[var(--border)] flex flex-col items-center justify-center">
                <div className="text-base font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
                  {deliveryCount(deliveryData?.statusSummary?.delivered ?? deliveryTotals.deliveredCount ?? 0)}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-semibold mt-0.5">Delivered</div>
              </div>
              {/* 5. RTO */}
              <div className="bg-[var(--surface-subtle)] p-2 rounded-xl border border-[var(--border)] flex flex-col items-center justify-center">
                <div className="text-base font-extrabold font-mono text-rose-600 dark:text-rose-400">
                  {deliveryCount(deliveryData?.statusSummary?.rto ?? deliveryTotals.rtoCount ?? 0)}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-semibold mt-0.5">{deliveryCoverage ? 'Returns' : 'RTO'}</div>
                {deliveryCoverage && !deliveryReportUnavailable && <div className="text-[10px] text-[var(--text-muted)]">{deliveryData.statusSummary?.finalRto ?? 0} complete · {deliveryData.statusSummary?.activeRto ?? 0} in progress</div>}
              </div>
              {/* 6. Cancelled */}
              <div className="bg-[var(--surface-subtle)] p-2 rounded-xl border border-[var(--border)] flex flex-col items-center justify-center">
                <div className="text-base font-extrabold font-mono text-zinc-500 dark:text-zinc-400">
                  {deliveryCount(deliveryData?.statusSummary?.cancelled ?? deliveryTotals.cancelledCount ?? 0)}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-semibold mt-0.5">Cancelled</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Pills & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-[var(--text-secondary)] bg-[var(--surface)] px-3 py-1.5 rounded-xl border border-[var(--border)]">
            All Logistics SKUs ({sortedDeliveryProducts.length})
          </span>
        </div>

        <div className="flex items-center gap-2 bg-[var(--surface)] px-3 py-1.5 rounded-xl border border-[var(--border)] min-w-[280px]">
          <Search className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
          <input 
            type="text"
            placeholder="Search SKU or product title..."
            value={deliverySearch}
            onChange={(e) => setDeliverySearch(e.target.value)}
            className="w-full text-xs font-medium bg-transparent focus:outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
        </div>
      </div>

      {/* Delivery Rates Data Table */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs p-5 sm:p-6 space-y-4 relative">
        {(isLoadingDelivery || isSyncing) && (
          <div className="absolute top-4 right-6 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-md text-xs font-bold text-[var(--text-primary)] animate-in fade-in">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--brand-primary)]" />
            <span>{isSyncing ? 'Syncing catalog & delivery data…' : 'Updating delivery rates…'}</span>
          </div>
        )}
        <div className={`looma-table-container overflow-auto max-h-[600px] transition-opacity duration-200 ${isLoadingDelivery || isSyncing ? 'opacity-60 pointer-events-none' : 'opacity-100'}`}>
          <table className="w-full text-left text-xs border-collapse">
            <thead className="looma-table-header-sticky">
              <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider select-none">
                <th className="py-3 px-2 w-10 text-center">
                  <span className="sr-only">Expand</span>
                </th>
                <th 
                  onClick={() => handleSortDr('productName')}
                  className="py-3 px-3 min-w-[200px] cursor-pointer hover:text-[var(--text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Product</span>
                    {drSortField === 'productName' || drSortField === 'sku' ? (
                      drSortDir === 'asc' ? <ArrowUp className="h-3 w-3 text-forest dark:text-ecru" /> : <ArrowDown className="h-3 w-3 text-forest dark:text-ecru" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-40" />
                    )}
                  </div>
                </th>
                <th 
                  onClick={() => handleSortDr('totalOrders')}
                  className="py-3 px-3 text-center min-w-[90px] cursor-pointer hover:text-[var(--text-primary)] transition-colors"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Orders</span>
                    <InfoTooltip text="Total distinct Shopify orders containing this SKU placed in the selected period. Subtitle shows COD vs Prepaid order mix." />
                    {drSortField === 'totalOrders' ? (
                      drSortDir === 'asc' ? <ArrowUp className="h-3 w-3 text-forest dark:text-ecru" /> : <ArrowDown className="h-3 w-3 text-forest dark:text-ecru" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-40" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-3 text-center min-w-[280px]">
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Pipeline</span>
                    <InfoTooltip text="Selected fulfillment shipment status breakdown: Unfulfilled (Pre-dispatch / Pending Fulfillment) · In Transit · NDR (Undelivered) · Delivered · RTO (Returned/Lost)." />
                  </div>
                </th>
                <th 
                  onClick={() => handleSortDr('codRate')}
                  className="py-3 px-3 text-center min-w-[125px] cursor-pointer hover:text-[var(--text-primary)] transition-colors"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>COD Delivery %</span>
                    <InfoTooltip text="Delivered COD orders divided by closed COD delivery outcomes. Open shipments and orders without a known payment method are shown separately." />
                    {drSortField === 'codRate' ? (
                      drSortDir === 'asc' ? <ArrowUp className="h-3 w-3 text-forest dark:text-ecru" /> : <ArrowDown className="h-3 w-3 text-forest dark:text-ecru" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-40" />
                    )}
                  </div>
                </th>
                <th 
                  onClick={() => handleSortDr('prepaidRate')}
                  className="py-3 px-3 text-center min-w-[125px] cursor-pointer hover:text-[var(--text-primary)] transition-colors"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Prepaid Delivery %</span>
                    <InfoTooltip text="Delivered prepaid orders divided by closed prepaid delivery outcomes. Open shipments and orders without a known payment method are shown separately." />
                    {drSortField === 'prepaidRate' ? (
                      drSortDir === 'asc' ? <ArrowUp className="h-3 w-3 text-forest dark:text-ecru" /> : <ArrowDown className="h-3 w-3 text-forest dark:text-ecru" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-40" />
                    )}
                  </div>
                </th>
                <th 
                  onClick={() => handleSortDr('blendedRate')}
                  className="py-3 px-3 text-center min-w-[130px] cursor-pointer hover:text-[var(--text-primary)] transition-colors"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Blended Delivery %</span>
                    <InfoTooltip text="Calculated dynamically from combined matched eligible outcomes: (Expected Delivered COD + Expected Delivered Prepaid) / (Eligible COD + Eligible Prepaid). Subtitle shows 30-day MoM trend vs prior 30 days." />
                    {drSortField === 'blendedRate' ? (
                      drSortDir === 'asc' ? <ArrowUp className="h-3 w-3 text-forest dark:text-ecru" /> : <ArrowDown className="h-3 w-3 text-forest dark:text-ecru" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-40" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-3 text-center w-12">
                  <span>Action</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] font-sans">
              {sortedDeliveryProducts.length > 0 ? (
                sortedDeliveryProducts.map((p, idx) => {
                  const isExpanded = expandedDrSkus.has(p.sku);
                  const mix = p.shopifyOrderMix || {};
                  const match = p.logisticsMatching || {};
                  const pipe = p.pipelineBreakdown || p.statusBreakdown || {};
                  const codCalc = p.codCalculation || {};
                  const prepCalc = p.prepaidCalculation || {};
                  const blendCalc = p.blendedCalculation || {};
                  const codRate = p.codDeliveryRate ?? codCalc.deliveryRate ?? null;
                  const prepRate = p.prepaidDeliveryRate ?? prepCalc.deliveryRate ?? null;
                  const bRate = p.canonicalDeliveryRate ?? p.blendedDeliveryRate ?? blendCalc.deliveryRate ?? null;

                  return (
                    <React.Fragment key={p.productId || p.sku || `dr_prod_${idx}`}>
                      <tr 
                        onClick={() => toggleExpandDrSku(p.sku)}
                        className={`hover:bg-[var(--hover)] cursor-pointer transition-colors ${isExpanded ? 'bg-[var(--surface-subtle)]/50' : ''}`}
                      >
                        {/* Expander Chevron */}
                        <td className="py-3 px-2 text-center" onClick={(e) => { e.stopPropagation(); toggleExpandDrSku(p.sku); }}>
                          <button
                            onClick={(e) => { e.stopPropagation(); toggleExpandDrSku(p.sku); }}
                            aria-label={isExpanded ? 'Collapse calculation breakdown' : 'Expand calculation breakdown'}
                            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-transform duration-150"
                          >
                            <ChevronRight className={`w-4 h-4 transition-transform duration-150 ${isExpanded ? 'rotate-90 text-[var(--brand-primary)]' : ''}`} />
                          </button>
                        </td>

                        {/* Product & SKU */}
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-xl overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center">
                              {p.imageUrl || p.featuredImageUrl ? (
                                <img 
                                  src={p.imageUrl || p.featuredImageUrl} 
                                  alt={p.productName || p.sku}
                                  className="w-full h-full object-cover"
                                  onError={(e) => { e.target.style.display = 'none'; }}
                                />
                              ) : (
                                <Package className="w-5 h-5 text-[var(--text-muted)]" />
                              )}
                            </div>
                            <div className="space-y-0.5 min-w-0 flex-1">
                              <div 
                                onClick={(e) => { e.stopPropagation(); navigateToProduct360(p.sku); }}
                                className="font-semibold text-sm text-[var(--text-primary)] leading-snug hover:underline cursor-pointer line-clamp-1"
                                title={p.productName}
                              >
                                {p.productName || 'Unnamed Product'}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]">
                                  {p.sku}
                                </span>
                                {p.variantCount > 1 && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border border-[var(--brand-primary)]/20">
                                    {p.variantCount} Variants
                                  </span>
                                )}
                                {p.landedCogs !== null && p.landedCogs !== undefined && (
                                  <span className="text-[11px] text-[var(--text-muted)]">
                                    • COGS: ₹{p.landedCogs}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Orders */}
                        <td className="py-3 px-3 text-center">
                          <div className="font-bold text-sm text-[var(--text-primary)]">
                            {(p.totalOrders || mix.totalOrders || 0).toLocaleString()}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] font-medium">
                            COD {mix.codOrders ?? p.cod?.ordersCount ?? 0} · Prep {mix.prepaidOrders ?? p.prepaid?.ordersCount ?? 0}
                          </div>
                        </td>

                        {/* Pipeline */}
                        <td className="py-3 px-3 text-center">
                          <div className="grid grid-cols-3 gap-1 max-w-[270px] mx-auto text-center font-mono">
                            <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20 whitespace-nowrap" title={`Unfulfilled: ${pipe.unfulfilled || pipe.new || 0}`}>
                              Unful: <strong className="font-bold">{pipe.unfulfilled || pipe.new || 0}</strong>
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 whitespace-nowrap" title={`In Transit: ${pipe.inTransit || 0}`}>
                              Trans: <strong className="font-bold">{pipe.inTransit || 0}</strong>
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 whitespace-nowrap" title={`NDR: ${pipe.ndr || 0}`}>
                              NDR: <strong className="font-bold">{pipe.ndr || 0}</strong>
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 whitespace-nowrap" title={`Delivered: ${pipe.delivered || 0}`}>
                              Del: <strong>{pipe.delivered || 0}</strong>
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md text-[11px] font-bold bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20 whitespace-nowrap" title={`RTO: ${pipe.rto || 0}`}>
                              RTO: <strong>{pipe.rto || 0}</strong>
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border border-zinc-500/20 whitespace-nowrap" title={`Cancelled: ${pipe.cancelled || 0}`}>
                              Canc: <strong className="font-bold">{pipe.cancelled || 0}</strong>
                            </span>
                          </div>
                        </td>

                        {/* COD Delivery Rate & MoM Trend */}
                        <td className="py-3 px-3 text-center">
                          <div className="flex flex-col items-center justify-center">
                            <div className="font-extrabold text-sm text-[var(--text-primary)]">
                              {codRate != null ? `${Number(codRate).toFixed(1)}%` : <span className="text-[var(--text-muted)] font-medium">No Data</span>}
                            </div>
                            <MetricTrendBadge delta={codRate != null ? (p.cod?.weeklyDeltaPoints ?? p.codWeeklyDeltaPoints) : null} />
                          </div>
                        </td>

                        {/* Prepaid Delivery Rate & MoM Trend */}
                        <td className="py-3 px-3 text-center">
                          <div className="flex flex-col items-center justify-center">
                            <div className="font-extrabold text-sm text-[var(--text-primary)]">
                              {prepRate != null ? `${Number(prepRate).toFixed(1)}%` : <span className="text-[var(--text-muted)] font-medium">No Data</span>}
                            </div>
                            <MetricTrendBadge delta={prepRate != null ? (p.prepaid?.weeklyDeltaPoints ?? p.prepaidWeeklyDeltaPoints) : null} />
                          </div>
                        </td>

                        {/* Blended Canonical Rate & MoM Trend */}
                        <td className="py-3 px-3 text-center">
                          <div className="flex flex-col items-center justify-center">
                            <div className={`font-extrabold text-base ${
                              bRate != null && Number(bRate) >= 70
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : (bRate != null ? 'text-amber-700 dark:text-amber-400' : 'text-[var(--text-muted)] font-medium')
                            }`}>
                              {bRate != null ? `${Number(bRate).toFixed(1)}%` : 'No Data'}
                            </div>
                            <MetricTrendBadge delta={bRate != null ? (p.blended?.weeklyDeltaPoints ?? p.blended?.momDelta ?? p.weeklyDeltaPoints ?? p.blendedWeeklyDeltaPoints) : null} />
                          </div>
                        </td>

                        {/* Action Menu */}
                        <td className="py-3 px-3 text-center relative" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => setActiveActionMenuSku(activeActionMenuSku === p.sku ? null : p.sku)}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-colors"
                            title="Actions"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>

                          {/* Action Dropdown Menu */}
                          {activeActionMenuSku === p.sku && (
                            <div className="absolute right-3 top-10 w-48 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl z-30 py-1 text-left animate-in fade-in zoom-in-95 duration-100">
                              <button
                                onClick={() => {
                                  setActiveActionMenuSku(null);
                                  setSelectedHistorySku(p.sku);
                                  setSelectedHistorySkuName(p.productName);
                                  setIsHistoryModalOpen(true);
                                }}
                                className="w-full px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--hover)] flex items-center gap-2"
                              >
                                <Calendar className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                                Delivery Rate History
                              </button>

                              <button
                                onClick={() => {
                                  setActiveActionMenuSku(null);
                                  navigateToProduct360(p.sku);
                                }}
                                className="w-full px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--hover)] flex items-center gap-2 border-t border-[var(--border)]"
                              >
                                <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                                View in Product 360
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>

                      {/* Expandable Calculation Breakdown Card */}
                      {isExpanded && (
                        <tr className="bg-[var(--surface-subtle)]/80 border-b-2 border-[var(--border)]">
                          <td colSpan={8} className="p-4 sm:p-6 space-y-4">
                            <div className="flex items-center justify-between pb-2 border-b border-[var(--border)]">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-extrabold text-xs uppercase tracking-wider text-[var(--brand-primary)] dark:text-emerald-400">
                                  Canonical Calculation Proof
                                </span>
                                <span className="font-mono text-xs font-bold text-[var(--text-primary)]">
                                  {p.productName} ({p.sku})
                                </span>
                              </div>
                              <span className="text-[11px] text-[var(--text-muted)] font-medium">
                                Source: Commerce records and selected fulfillment services
                              </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                              {/* Card 1: SHOPIFY ORDER MIX */}
                              <div className="bg-[var(--surface)] p-3.5 rounded-xl border border-[var(--border)] shadow-xs space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                                    Shopify Order Mix
                                  </span>
                                  <span className="text-xs font-bold font-mono text-[var(--text-primary)]">
                                    {(mix.totalOrders || p.totalOrders || 0).toLocaleString()} Orders
                                  </span>
                                </div>
                                <div className="space-y-1.5 text-xs">
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">COD Orders:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {mix.codOrders ?? p.cod?.ordersCount ?? 0} <span className="text-[var(--text-muted)] font-normal">({mix.codPct ?? 0}%)</span>
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">Prepaid Orders:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {mix.prepaidOrders ?? p.prepaid?.ordersCount ?? 0} <span className="text-[var(--text-muted)] font-normal">({mix.prepaidPct ?? 0}%)</span>
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5">
                                    <span className="text-[var(--text-muted)]">Unknown Gateway:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {mix.unknownOrders || 0} <span className="text-[var(--text-muted)] font-normal">({mix.unknownPct ?? 0}%)</span>
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Card 2: LOGISTICS MATCHING */}
                              <div className="bg-[var(--surface)] p-3.5 rounded-xl border border-[var(--border)] shadow-xs space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                                    Logistics Matching
                                  </span>
                                  <span className={`text-xs font-bold font-mono px-2 py-0.5 rounded-full ${
                                    (match.matchRate ?? 0) >= 90 
                                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' 
                                      : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                  }`}>
                                    {match.matchRate ?? 0}% Matched
                                  </span>
                                </div>
                                <div className="space-y-1.5 text-xs">
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">Matched Orders:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {(match.matchedOrders ?? 0).toLocaleString()}
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">Unmatched Orders:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {(match.unmatchedOrders ?? 0).toLocaleString()}
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5">
                                    <span className="text-[var(--text-muted)]">Total Shipments:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {(match.totalLogisticsRecords ?? pipe.total ?? 0).toLocaleString()}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Card 3: PIPELINE BREAKDOWN */}
                              <div className="bg-[var(--surface)] p-3.5 rounded-xl border border-[var(--border)] shadow-xs space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                                    Pipeline Breakdown
                                  </span>
                                  <span className="text-xs font-bold font-mono text-[var(--text-primary)]">
                                    {(pipe.total || 0).toLocaleString()} Total
                                  </span>
                                </div>
                                <div className="grid grid-cols-6 gap-1 text-center pt-1">
                                  <div className="bg-[var(--surface-subtle)] p-1.5 rounded-lg border border-[var(--border)]">
                                    <div className="text-xs font-bold text-slate-700 dark:text-slate-300">{pipe.unfulfilled || pipe.new || 0}</div>
                                    <div className="text-[9px] text-[var(--text-muted)] mt-0.5">Unfulfilled</div>
                                  </div>
                                  <div className="bg-[var(--surface-subtle)] p-1.5 rounded-lg border border-[var(--border)]">
                                    <div className="text-xs font-bold text-sky-600 dark:text-sky-400">{pipe.pickupPending || 0}</div>
                                    <div className="text-[9px] text-[var(--text-muted)] mt-0.5">Pickup</div>
                                  </div>
                                  <div className="bg-[var(--surface-subtle)] p-1.5 rounded-lg border border-[var(--border)]">
                                    <div className="text-xs font-bold text-blue-600 dark:text-blue-400">{pipe.inTransit || 0}</div>
                                    <div className="text-[9px] text-[var(--text-muted)] mt-0.5">Transit</div>
                                  </div>
                                  <div className="bg-[var(--surface-subtle)] p-1.5 rounded-lg border border-[var(--border)]">
                                    <div className="text-xs font-bold text-amber-600 dark:text-amber-400">{pipe.ndr || 0}</div>
                                    <div className="text-[9px] text-[var(--text-muted)] mt-0.5">NDR</div>
                                  </div>
                                  <div className="bg-[var(--surface-subtle)] p-1.5 rounded-lg border border-[var(--border)]">
                                    <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{pipe.delivered || 0}</div>
                                    <div className="text-[9px] text-[var(--text-muted)] mt-0.5">Delivered</div>
                                  </div>
                                  <div className="bg-[var(--surface-subtle)] p-1.5 rounded-lg border border-[var(--border)]">
                                    <div className="text-xs font-bold text-rose-600 dark:text-rose-400">{pipe.rto || 0}</div>
                                    <div className="text-[9px] text-[var(--text-muted)] mt-0.5">RTO</div>
                                  </div>
                                </div>
                              </div>

                              {/* Card 4: COD DELIVERY CALCULATION */}
                              <div className="bg-[var(--surface)] p-3.5 rounded-xl border border-[var(--border)] shadow-xs space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                                    COD Delivery Calculation
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-extrabold font-mono text-[var(--text-primary)]">
                                      {codCalc.deliveryRate != null ? `${codCalc.deliveryRate}%` : 'No Data'}
                                    </span>
                                    <MetricTrendBadge delta={codRate != null ? (p.cod?.weeklyDeltaPoints ?? p.codWeeklyDeltaPoints) : null} subtitle={null} />
                                  </div>
                                </div>
                                <div className="space-y-1.5 text-xs">
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">Closed Terminal COD:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {codCalc.eligible || 0} <span className="text-[10px] text-[var(--text-muted)] font-normal">(Del: {codCalc.delivered || 0} + RTO: {codCalc.rto || 0})</span>
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">COD Delivered:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {codCalc.delivered || 0}
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5 text-[11px] text-[var(--text-secondary)] font-mono">
                                    <span>Formula:</span>
                                    <span>{codCalc.eligible > 0 ? `${codCalc.delivered} / ${codCalc.eligible} × 100` : 'No eligible records'}</span>
                                  </div>
                                </div>
                              </div>

                              {/* Card 5: PREPAID DELIVERY CALCULATION */}
                              <div className="bg-[var(--surface)] p-3.5 rounded-xl border border-[var(--border)] shadow-xs space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                                    Prepaid Delivery Calculation
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-extrabold font-mono text-[var(--text-primary)]">
                                      {prepCalc.deliveryRate != null ? `${prepCalc.deliveryRate}%` : 'No Data'}
                                    </span>
                                    <MetricTrendBadge delta={prepRate != null ? (p.prepaid?.weeklyDeltaPoints ?? p.prepaidWeeklyDeltaPoints) : null} subtitle={null} />
                                  </div>
                                </div>
                                <div className="space-y-1.5 text-xs">
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">Closed Terminal Prepaid:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {prepCalc.eligible || 0} <span className="text-[10px] text-[var(--text-muted)] font-normal">(Del: {prepCalc.delivered || 0} + RTO: {prepCalc.rto || 0})</span>
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">Prepaid Delivered:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {prepCalc.delivered || 0}
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5 text-[11px] text-[var(--text-secondary)] font-mono">
                                    <span>Formula:</span>
                                    <span>{prepCalc.eligible > 0 ? `${prepCalc.delivered} / ${prepCalc.eligible} × 100` : 'No eligible records'}</span>
                                  </div>
                                </div>
                              </div>

                              {/* Card 6: BLENDED DELIVERY CALCULATION */}
                              <div className="bg-[var(--surface)] p-3.5 rounded-xl border border-[var(--border)] shadow-xs space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                    Blended Delivery Calculation
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
                                      {blendCalc.deliveryRate != null ? `${blendCalc.deliveryRate}%` : 'No Data'}
                                    </span>
                                    <MetricTrendBadge delta={bRate != null ? (p.blended?.weeklyDeltaPoints ?? p.blended?.momDelta ?? p.weeklyDeltaPoints ?? p.blendedWeeklyDeltaPoints) : null} subtitle={null} />
                                  </div>
                                </div>
                                <div className="space-y-1.5 text-xs">
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">Total Delivered:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {(codCalc.delivered || 0) + (prepCalc.delivered || 0)} <span className="text-[10px] text-[var(--text-muted)] font-normal">(COD {codCalc.delivered || 0} + Prep {prepCalc.delivered || 0})</span>
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5 border-b border-[var(--border)]/50">
                                    <span className="text-[var(--text-muted)]">Total Closed Orders:</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {blendCalc.eligible ?? 0} <span className="text-[10px] text-[var(--text-muted)] font-normal">(COD {codCalc.eligible || 0} + Prep {prepCalc.eligible || 0})</span>
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center py-0.5 text-[11px] text-[var(--text-secondary)] font-mono">
                                    <span>Formula:</span>
                                    <span>{blendCalc.eligible > 0 ? `${(codCalc.delivered || 0) + (prepCalc.delivered || 0)} / ${blendCalc.eligible} × 100` : 'No eligible records'}</span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[var(--text-muted)] text-xs">
                    {isLoadingDelivery ? 'Loading product delivery rate metrics…' : deliveryReportUnavailable ? 'Not Available' : 'No products found matching active filter.'}
                  </td>
                </tr>
              )}
            </tbody>
            {/* Sticky Totals Footer Row */}
            {sortedDeliveryProducts.length > 0 && (
              <tfoot className="looma-table-footer-sticky font-semibold">
                <tr className="text-xs text-[var(--text-primary)] bg-[var(--surface-subtle)] border-t-2 border-[var(--border)]">
                  <td className="py-3 px-2 font-extrabold text-[11px] uppercase tracking-wider text-[var(--text-secondary)] text-center">
                    TOTAL
                  </td>
                  <td className="py-3 px-3 font-bold text-xs text-[var(--text-primary)]">
                    <span>Summary ({deliveryTotals.count} SKUs)</span>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <div className="font-extrabold text-sm text-[var(--text-primary)]">
                      {deliveryTotals.totalOrders.toLocaleString()}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] font-medium">
                      Matched: {deliveryTotals.matchedOrders.toLocaleString()} · Unmatched: {deliveryTotals.unmatchedOrders.toLocaleString()}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <div className="grid grid-cols-3 gap-1 max-w-[270px] mx-auto text-center font-mono">
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20 whitespace-nowrap" title={`Unfulfilled: ${deliveryTotals.newCount}`}>
                        Unful: <strong className="font-bold">{deliveryTotals.newCount}</strong>
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 whitespace-nowrap" title={`In Transit: ${deliveryTotals.inTransitCount}`}>
                        Trans: <strong className="font-bold">{deliveryTotals.inTransitCount}</strong>
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 whitespace-nowrap" title={`NDR: ${deliveryTotals.ndrCount}`}>
                        NDR: <strong className="font-bold">{deliveryTotals.ndrCount}</strong>
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 whitespace-nowrap" title={`Delivered: ${deliveryTotals.deliveredCount}`}>
                        Del: <strong>{deliveryTotals.deliveredCount}</strong>
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-bold bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20 whitespace-nowrap" title={`RTO: ${deliveryTotals.rtoCount}`}>
                        RTO: <strong>{deliveryTotals.rtoCount}</strong>
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border border-zinc-500/20 whitespace-nowrap" title={`Cancelled: ${deliveryTotals.cancelledCount}`}>
                        Canc: <strong className="font-bold">{deliveryTotals.cancelledCount}</strong>
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className="font-extrabold text-sm font-mono text-[var(--text-primary)]">
                      {deliveryTotals.codRate != null ? `${Number(deliveryTotals.codRate).toFixed(1)}%` : '—'}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className="font-extrabold text-sm font-mono text-[var(--text-primary)]">
                      {deliveryTotals.prepRate != null ? `${Number(deliveryTotals.prepRate).toFixed(1)}%` : '—'}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right">
                    <span className={`font-extrabold text-base font-mono ${
                      deliveryTotals.blendedRate != null && Number(deliveryTotals.blendedRate) >= 70
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : (deliveryTotals.blendedRate != null ? 'text-amber-700 dark:text-amber-400' : 'text-[var(--text-muted)]')
                    }`}>
                      {deliveryTotals.blendedRate != null ? `${Number(deliveryTotals.blendedRate).toFixed(1)}%` : '—'}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center text-xs text-[var(--text-muted)] font-medium">
                    —
                  </td>
                  <td className="py-3 px-3 text-center text-xs text-[var(--text-muted)] font-medium">
                    —
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

        </>}

      {/* BULK EDIT DELIVERY RATES MODAL */}
      {/* EDIT ACTIVE NDR ASSUMPTION MODAL */}
      {isNdrModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-[var(--surface)] rounded-2xl p-6 max-w-md w-full shadow-2xl border border-[var(--border)] space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-forest/10 text-forest dark:text-ecru">
                  <Activity className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[var(--text-primary)]">
                    Active NDR Delivery Recovery
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] font-mono">
                    Mode: <span className="font-bold text-[var(--text-primary)]">{ndrStats?.mode || 'AUTO'}</span>
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setIsNdrModalOpen(false)}
                className="p-1 rounded-lg hover:bg-[var(--hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Active NDR Expected Delivery Rate estimates the percentage of active non-delivered shipments that will eventually reach Delivered rather than returning to origin (Final RTO).
            </p>

            {/* Live Auto Stats Card */}
            <div className="p-3 bg-[var(--surface-subtle)] rounded-xl border border-[var(--border)] space-y-1.5 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Historical Auto Rate:</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {ndrStats?.autoRatePct != null ? `${ndrStats.autoRatePct}%` : '20.0% (Fallback)'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>Resolved Sample Cases:</span>
                <span>{ndrStats?.resolvedCases ?? 0} closed NDR cases</span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                <span>Outcome Breakdown:</span>
                <span>{ndrStats?.deliveredCases ?? 0} Del / {ndrStats?.finalRtoCases ?? 0} RTO</span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                <span>Active NDR (excluded):</span>
                <span>{ndrStats?.activeUnresolvedCases ?? 0} shipments</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[var(--text-secondary)]">
                Manual Override Percentage (%)
              </label>
              <div className="relative">
                <input 
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={ndrRateInput}
                  onChange={(e) => setNdrRateInput(e.target.value)}
                  placeholder="20"
                  className="gp-input py-2 px-3 text-sm font-mono font-bold w-full pr-8"
                  autoFocus
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-xs text-[var(--text-muted)]">%</span>
              </div>
              <p className="text-[10px] text-[var(--text-muted)]">
                Setting a manual rate changes mode to MANUAL. You can restore AUTO calculation at any time.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-[var(--border)]">
              {ndrStats?.mode === 'MANUAL' ? (
                <button
                  onClick={handleUseAutoNdr}
                  disabled={isSavingNdr}
                  className="gp-button-secondary text-xs text-emerald-600 dark:text-emerald-400"
                  title="Clear manual override and restore data-driven AUTO rate"
                >
                  Use Auto ({ndrStats?.autoRatePct ?? 20.0}%)
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button 
                  onClick={() => setIsNdrModalOpen(false)}
                  className="gp-button-secondary text-xs"
                >
                  Cancel
                </button>
                <button 
                  onClick={handleSaveNdrManualOverride}
                  disabled={isSavingNdr || ndrRateInput === ''}
                  className="gp-button-primary text-xs"
                >
                  {isSavingNdr ? 'Saving…' : 'Save Override'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )}

  {/* UPDATE / CONFIGURE PRODUCT ECONOMICS MODAL */}
  {costModalProduct && (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
      <div className="bg-[var(--surface)] rounded-2xl p-6 max-w-lg w-full shadow-2xl border border-[var(--border)] space-y-5">
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <h3 className="text-base font-extrabold text-[var(--text-primary)]">
              {costModalProduct.landed_cogs === null || costModalProduct.packaging_cost === null || costModalProduct.product_gst_slab === null ? 'Configure Product Economics' : 'Update Product Economics'}
            </h3>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <span className="text-xs text-[var(--text-primary)] font-bold">
                {costModalProduct.name}
              </span>
              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]">
                {costModalProduct.sku || 'No SKU'}
              </span>
              {costModalProduct.variant_title && costModalProduct.variant_title !== 'Default Title' && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border border-[var(--brand-primary)]/20">
                  Variant: {costModalProduct.variant_title}
                </span>
              )}
            </div>
          </div>
          <button 
            onClick={() => setCostModalProduct(null)}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--hover)] transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 text-xs font-sans">
          {/* Current Reference Card */}
          <div className="p-3 bg-[var(--surface-subtle)] rounded-xl border border-[var(--border)] grid grid-cols-3 gap-2">
            <div>
              <span className="text-[var(--text-secondary)] font-medium block">Current Landed COGS:</span>
              <span className="font-mono font-bold text-[var(--text-primary)] text-sm">
                {costModalProduct.landed_cogs !== null ? `₹${costModalProduct.landed_cogs}` : 'Unconfigured'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)] font-medium block">Packaging Cost:</span>
              <span className="font-mono font-bold text-[var(--text-primary)] text-sm">
                {costModalProduct.packaging_cost !== null ? `₹${costModalProduct.packaging_cost}` : 'Unconfigured'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)] font-medium block">Current GST Slab:</span>
              <span className="font-mono font-bold text-[var(--text-primary)] text-sm">
                {costModalProduct.product_gst_slab !== null ? `${Math.round(costModalProduct.product_gst_slab * 100)}% GST` : 'Unconfigured'}
              </span>
            </div>
          </div>

          {/* Landed COGS Input */}
          <div className="space-y-1">
            <label className="text-[var(--text-secondary)] font-bold flex items-center justify-between">
              <span>Landed COGS (₹):</span>
              <span className="text-[10px] text-[var(--text-muted)] font-normal">Your landed product cost per unit</span>
            </label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 font-bold text-[var(--text-muted)]">₹</span>
              <input 
                type="number"
                value={newCogs}
                onChange={(e) => setNewCogs(e.target.value)}
                placeholder="e.g. 128"
                step="0.01"
                min="0"
                className="gp-input pl-7 py-2 text-sm font-mono font-bold w-full"
              />
            </div>
          </div>

          {/* Packaging Cost Input */}
          <div className="space-y-1">
            <label className="text-[var(--text-secondary)] font-bold flex items-center justify-between">
              <span>Packaging Cost (₹):</span>
              <span className="text-[10px] text-[var(--text-muted)] font-normal">Box, flyer, tape & inserts per unit</span>
            </label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 font-bold text-[var(--text-muted)]">₹</span>
              <input 
                type="number"
                value={newPackagingCost}
                onChange={(e) => setNewPackagingCost(e.target.value)}
                placeholder="e.g. 15"
                step="0.01"
                min="0"
                className="gp-input pl-7 py-2 text-sm font-mono font-bold w-full"
              />
            </div>
          </div>

          {/* Human GST % Input with Quick Slabs */}
          <div className="space-y-1.5">
            <label className="text-[var(--text-secondary)] font-bold flex items-center justify-between">
              <span>GST Rate (%):</span>
              <span className="text-[10px] text-[var(--text-muted)] font-normal">Enter human percentage (e.g. 5 for 5%)</span>
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input 
                  type="number"
                  value={newGst}
                  onChange={(e) => setNewGst(e.target.value)}
                  placeholder="e.g. 5"
                  step="0.1"
                  min="0"
                  max="100"
                  className="gp-input pr-7 py-2 text-sm font-mono font-bold w-full"
                />
                <span className="absolute right-3 top-2.5 font-bold text-[var(--text-muted)]">%</span>
              </div>
              <div className="flex items-center gap-1">
                {[0, 3, 5, 12, 18, 28].map(slab => (
                  <button
                    key={slab}
                    type="button"
                    onClick={() => setNewGst(String(slab))}
                    className={`px-2 py-1.5 rounded-lg font-mono font-bold text-[11px] transition-all border ${
                      newGst === String(slab)
                        ? 'bg-forest text-ecru dark:bg-ecru dark:text-forest border-forest dark:border-ecru shadow-xs'
                        : 'bg-[var(--surface-subtle)] hover:bg-[var(--hover)] text-[var(--text-secondary)] border-[var(--border)]'
                    }`}
                  >
                    {slab}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Effective From Date/Time Picker */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[var(--text-secondary)] font-bold flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                <span>Effective From (Asia/Kolkata basis):</span>
              </label>
              {effectiveFrom && new Date(effectiveFrom).getTime() < Date.now() - 60000 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  Historical Version
                </span>
              )}
            </div>
            <input 
              type="datetime-local"
              value={effectiveFrom}
              onChange={(e) => {
                setEffectiveFrom(e.target.value);
                setIsBackdateConfirmed(false);
              }}
              className="gp-input py-2 px-3 text-xs font-mono font-bold w-full"
            />
            <p className="text-[11px] text-[var(--text-muted)] font-medium">
              Past orders retain the cost version applicable at the moment they were placed.
            </p>
          </div>

          {/* Backdate Warning & Confirmation if Applicable */}
          {effectiveFrom && new Date(effectiveFrom).getTime() < Date.now() - 60000 && (
            <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2.5 animate-in fade-in duration-200">
              <div className="flex items-center justify-between gap-2 text-amber-800 dark:text-amber-300 font-bold text-xs">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>BACKDATED COST CHANGE</span>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-900 dark:text-amber-200">
                  {backdateImpact?.hasNewerVersion ? 'Historical Interval' : 'Backdated Active Base'}
                </span>
              </div>

              <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed">
                {backdateImpact?.hasNewerVersion && backdateImpact.nextNewerVersion ? (
                  <>
                    A newer cost version exists starting <strong>{new Date(backdateImpact.nextNewerVersion.effectiveFrom).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong>. This edit will apply to orders between {new Date(effectiveFrom).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} and {new Date(backdateImpact.nextNewerVersion.effectiveFrom).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}. The active current cost will remain <strong>₹{backdateImpact.nextNewerVersion.landedCogs}</strong>.
                  </>
                ) : (
                  <>
                    There are no newer cost versions after this date. This cost will apply from <strong>{new Date(effectiveFrom).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong> through today as the active current cost.
                  </>
                )}
              </p>

              {backdateImpact && backdateImpact.affectedOrderCount > 0 && (
                <div className="pt-1 border-t border-amber-500/20">
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 font-semibold mb-1">
                    Affects {backdateImpact.affectedOrderCount} historical order{backdateImpact.affectedOrderCount > 1 ? 's' : ''} ({backdateImpact.affectedUnits} units).
                  </p>
                  <label className="flex items-center gap-2 text-[11px] font-bold text-amber-900 dark:text-amber-200 cursor-pointer select-none">
                    <input 
                      type="checkbox"
                      checked={isBackdateConfirmed}
                      onChange={(e) => setIsBackdateConfirmed(e.target.checked)}
                      className="rounded border-amber-400 text-[var(--brand-primary)] focus:ring-[var(--brand-primary)]"
                    />
                    <span>I confirm recalculating historical P&L for these orders.</span>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Optional Note */}
          <div className="space-y-1">
            <label className="text-[var(--text-secondary)] font-bold block">
              Optional Note / Vendor Reference:
            </label>
            <input 
              type="text"
              value={costNote}
              onChange={(e) => setCostNote(e.target.value)}
              placeholder="e.g. New supplier batch rate / procurement config"
              className="gp-input py-2 px-3 text-xs w-full"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={() => {
              const p = costModalProduct;
              setCostModalProduct(null);
              handleOpenCostHistory(p);
            }}
            className="text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center gap-1.5 py-1.5 px-2 rounded-lg hover:bg-[var(--surface-subtle)]"
          >
            <History className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <span>View Cost History</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCostModalProduct(null)}
              className="gp-button-secondary text-xs"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveCostVersion}
              disabled={isSavingCostVersion || (newCogs === '' && newGst === '' && newPackagingCost === '')}
              className="gp-button-primary text-xs flex items-center gap-1.5"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{isSavingCostVersion ? 'Saving Economics...' : 'Save Changes'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )}

      {/* COST HISTORY DRAWER / MODAL */}
      {historyModalProduct && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-[var(--surface)] rounded-2xl p-6 max-w-2xl w-full shadow-2xl border border-[var(--border)] space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2">
                <History className="h-5 w-5 text-[var(--brand-primary)]" />
                <div>
                  <h3 className="text-base font-extrabold text-[var(--text-primary)]">
                    Product Cost History
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] font-medium flex items-center gap-1.5 mt-0.5">
                    <span>{historyModalProduct.name}</span>
                    <span className="font-mono font-bold">({historyModalProduct.sku || 'No SKU'})</span>
                    {historyModalProduct.variant_title && historyModalProduct.variant_title !== 'Default Title' && (
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border border-[var(--brand-primary)]/20">
                        {historyModalProduct.variant_title}
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setHistoryModalProduct(null)}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--hover)] transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isLoadingHistory ? (
              <div className="py-8 text-center text-[var(--text-muted)] text-xs font-mono">
                Loading cost history...
              </div>
            ) : costHistoryRecords.length > 0 ? (
              <div className="overflow-x-auto border border-[var(--border)] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--surface-subtle)] text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono">
                    <tr>
                      <th className="py-2.5 px-3">
                        <div className="flex items-center gap-1">
                          <span>Effective From</span>
                          <InfoTooltip text="Historical timestamp from which this landed cost version applied to new orders" />
                        </div>
                      </th>
                      <th className="py-2.5 px-3">
                        <div className="flex items-center gap-1">
                          <span>Effective Until</span>
                          <InfoTooltip text="End timestamp when this cost version was superseded by a new cost version" />
                        </div>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <span>Landed COGS</span>
                          <InfoTooltip metricKey="landedUnitCost" />
                        </div>
                      </th>
                      <th className="py-2.5 px-3">
                        <div className="flex items-center gap-1">
                          <span>Status</span>
                          <InfoTooltip text="Current active version or Historical superseded cost version" />
                        </div>
                      </th>
                      <th className="py-2.5 px-3">
                        <div className="flex items-center gap-1">
                          <span>Note</span>
                          <InfoTooltip text="Audit note or explanation recorded when the cost version was created" />
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)] font-sans">
                    {costHistoryRecords.map((rec, idx) => {
                      const isCurrent = !rec.effective_to;
                      const fromDate = rec.effective_from.startsWith('1970') 
                        ? 'Inception' 
                        : new Date(rec.effective_from).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
                      const toDate = rec.effective_to 
                        ? new Date(rec.effective_to).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) 
                        : 'Open-ended';

                      return (
                        <tr key={rec.id || idx} className={isCurrent ? 'bg-emerald-500/10 font-bold' : ''}>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-[var(--text-primary)]">
                            {fromDate}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-[var(--text-secondary)]">
                            {toDate}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-[var(--text-primary)]">
                            ₹{parseFloat(rec.landed_cogs).toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                              isCurrent 
                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' 
                                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                            }`}>
                              {isCurrent ? 'Current' : 'Archived'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-[var(--text-muted)] text-[11px] max-w-[180px] truncate" title={rec.note}>
                            {rec.note || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-8 text-center text-[var(--text-muted)] text-xs font-mono">
                No historical versions found.
              </div>
            )}

            <div className="flex items-center justify-between pt-2 text-[11px] text-[var(--text-muted)]">
              <span>Basis date: <strong>Shopify Order Created At</strong></span>
              <button
                onClick={() => setHistoryModalProduct(null)}
                className="gp-button-secondary text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Apply Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-[var(--surface)] rounded-2xl p-6 max-w-md w-full shadow-2xl border border-[var(--border)] space-y-4">
            <h3 className="text-base font-extrabold text-[var(--text-primary)]">
              Confirm Bulk Configuration & Versioning
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              You are about to update financial parameters for <strong>{selectedIds.length} products</strong> simultaneously:
            </p>
            <div className="p-3 bg-[var(--surface-subtle)] rounded-xl border border-[var(--border)] text-xs font-mono space-y-1 text-[var(--text-primary)]">
              {bulkGst !== '' && <div>• GST Slab: <strong>{(parseFloat(bulkGst) * 100).toFixed(0)}%</strong></div>}
              {bulkCogs !== '' && <div>• Landed COGS: <strong>₹{bulkCogs}</strong></div>}
            </div>

            {bulkCogs !== '' && (
              <div className="space-y-1 text-xs">
                <label className="font-bold text-[var(--text-secondary)] block">Effective From (Asia/Kolkata):</label>
                <input 
                  type="datetime-local"
                  value={bulkEffectiveFrom}
                  onChange={(e) => setBulkEffectiveFrom(e.target.value)}
                  className="gp-input py-1.5 px-3 text-xs font-mono font-bold w-full"
                />
                <span className="text-[10px] text-[var(--text-muted)]">Past orders will retain their placement-time cost versions.</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                onClick={() => setShowConfirmModal(false)}
                className="gp-button-secondary text-xs"
              >
                Cancel
              </button>
              <button
                onClick={executeBulkApply}
                disabled={isBulkApplying}
                className="gp-button-primary text-xs"
              >
                <span>{isBulkApplying ? 'Applying...' : 'Confirm & Apply'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Save Confirmation Toast */}
      {toastMessage && (
        <div className={`fixed bottom-6 right-6 max-w-md px-4 py-3 rounded-2xl shadow-2xl z-50 flex items-start gap-3 border text-xs font-sans animate-in fade-in slide-in-from-bottom-3 ${
          toastMessage.type === 'error' 
            ? 'bg-rose-600 text-white border-rose-700 shadow-rose-900/30' 
            : toastMessage.type === 'success'
            ? 'bg-emerald-600 text-white border-emerald-700 shadow-emerald-900/30'
            : 'bg-slate-900 text-white border-slate-800'
        }`}>
          <div className="p-1 rounded-full bg-white/20 shrink-0 mt-0.5">
            {toastMessage.type === 'error' ? (
              <AlertCircle className="h-4 w-4 text-white" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-white" />
            )}
          </div>
          <div className="flex-1 space-y-0.5">
            <p className="font-bold text-white leading-tight">{toastMessage.msg}</p>
            {toastMessage.detail && (
              <p className="text-[11px] font-medium text-white/90 leading-snug">{toastMessage.detail}</p>
            )}
          </div>
          <button 
            onClick={() => setToastMessage(null)}
            className="p-1 rounded-md text-white/80 hover:text-white hover:bg-white/10 transition shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* DELIVERY RATE HISTORY MODAL */}
      <DeliveryRateHistoryModal 
        provider={deliveryProvider}
        productId={filterParams.productId}
        paymentMode={filterParams.paymentMode}
        isOpen={isHistoryModalOpen && Boolean(deliveryProvider)}
        onClose={() => {
          setIsHistoryModalOpen(false);
          setSelectedHistorySku(null);
          setSelectedHistorySkuName(null);
        }}
        sku={selectedHistorySku}
        skuName={selectedHistorySkuName}
      />

      {/* PIPELINE CATEGORY GUIDE MODAL */}
      <PipelineCategoryGuideModal 
        isOpen={isPipelineGuideOpen}
        onClose={() => setIsPipelineGuideOpen(false)}
      />

    </div>
  );
}

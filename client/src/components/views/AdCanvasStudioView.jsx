import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  ArrowLeft, 
  Layers, 
  Target, 
  Compass, 
  Move, 
  Maximize2, 
  Minimize2, 
  ZoomIn, 
  ZoomOut, 
  RotateCcw, 
  X, 
  ShoppingBag, 
  Search, 
  Plus, 
  Edit, 
  Trash2, 
  ChevronDown, 
  ChevronRight, 
  ChevronLeft, 
  Volume2, 
  VolumeX, 
  CheckCircle2, 
  MoreHorizontal, 
  ThumbsUp, 
  MessageCircle, 
  Share2, 
  RefreshCw, 
  Eye, 
  Folder, 
  Sparkles,
  Play,
  ArrowRight,
  GitFork
} from 'lucide-react';
import AdFlowchartIntelligence from './AdFlowchartIntelligence';
import AdFormatBadge from '../common/AdFormatBadge';
import AdStatusBadge from '../common/AdStatusBadge';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import { api } from '../../utils/api';

export default function AdCanvasStudioView() {
  const { 
    filterParams, 
    activeSection, 
    setActiveSection,
    selectedSku,
    setSelectedSku
  } = useGlobalFilters();
  const { refreshCounter } = useSyncContext();

  // URL state resolution (SKU & Scope)
  const urlParams = useMemo(() => {
    if (typeof window === 'undefined') return { sku: selectedSku || 'ALL', scope: 'product', adId: null };
    const p = new URLSearchParams(window.location.search);
    return {
      sku: p.get('sku') || selectedSku || 'ALL',
      scope: p.get('scope') === 'ad' ? 'ad' : 'product',
      adId: p.get('adId') || null
    };
  }, [selectedSku]);

  // Data Loading
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Studio Flowchart Scope & Active Ad
  const [flowchartScope, setFlowchartScope] = useState(urlParams.scope);
  const [activeAd, setActiveAd] = useState(null);
  const [activeGroup, setActiveGroup] = useState(null);

  // Floating Panels Visibility Toggles
  const [showFloatingAdsList, setShowFloatingAdsList] = useState(true);
  const [showFloatingPreview, setShowFloatingPreview] = useState(true);

  // Ads Filter & Search
  const [modalAdFilter, setModalAdFilter] = useState('ALL');
  const [adSearchQuery, setAdSearchQuery] = useState('');

  // Groups State
  const [customAdGroups, setCustomAdGroups] = useState([]);
  const [expandedGroupIds, setExpandedGroupIds] = useState(new Set());
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState(null);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupDescInput, setGroupDescInput] = useState('');
  const [groupSelectedAdKeys, setGroupSelectedAdKeys] = useState(new Set());
  const [isSavingGroup, setIsSavingGroup] = useState(false);
  const [groupPreviewAd, setGroupPreviewAd] = useState(null);

  // Creative Preview State
  const [creativePreviewData, setCreativePreviewData] = useState(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [maximizedCreativeAd, setMaximizedCreativeAd] = useState(null);
  const [isPlayingVideo, setIsPlayingVideo] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const videoRef = useRef(null);

  // Fetch Marketing Intelligence Data
  useEffect(() => {
    let isCurrent = true;
    (async () => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await api.getIntelligenceMarketing(filterParams);
        if (isCurrent && res) {
          setData(res);
        }
      } catch (err) {
        if (isCurrent) setError(err.message || 'Failed to load marketing intelligence');
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    })();
    return () => { isCurrent = false; };
  }, [filterParams.preset, filterParams.startDate, filterParams.endDate, filterParams.productId, refreshCounter]);

  // Resolve Active Product from Concept Clusters
  const activeProduct = useMemo(() => {
    if (!data?.conceptClusters || data.conceptClusters.length === 0) return null;
    const targetSku = urlParams.sku;
    if (targetSku && targetSku !== 'ALL') {
      const match = data.conceptClusters.find(c => 
        String(c.driverSku || '').trim().toUpperCase() === String(targetSku).trim().toUpperCase()
      );
      if (match) return match;
    }
    return data.conceptClusters[0];
  }, [data?.conceptClusters, urlParams.sku]);

  // Load custom ad groups for active product
  useEffect(() => {
    if (!activeProduct?.driverSku) {
      setCustomAdGroups([]);
      return;
    }
    if (Array.isArray(activeProduct.customGroups)) {
      setCustomAdGroups(activeProduct.customGroups);
    }
    (async () => {
      try {
        const sku = activeProduct.driverSku;
        if (sku) {
          const res = await api.getAdGroups(sku);
          const list = res && res.data !== undefined ? res.data : res;
          if (Array.isArray(list)) setCustomAdGroups(list);
        }
      } catch (err) {
        console.warn('Error loading custom ad groups:', err);
      }
    })();
  }, [activeProduct?.driverSku]);

  // Set initial activeAd when product loads
  useEffect(() => {
    if (!activeProduct) return;
    const ads = activeProduct.ads || activeProduct.variants || [];
    if (urlParams.adId) {
      const matched = ads.find(a => String(a.id || a.adId) === String(urlParams.adId));
      if (matched) {
        setActiveAd(matched);
        return;
      }
    }
    if (!activeAd && ads.length > 0) {
      setActiveAd(ads[0]);
    }
  }, [activeProduct, urlParams.adId]);

  // Fetch creative preview when activeAd changes
  useEffect(() => {
    if (!activeAd) {
      setCreativePreviewData(null);
      return;
    }
    let isCurrent = true;
    (async () => {
      setIsLoadingPreview(true);
      try {
        const res = await api.getAdCreativePreview({
          adId: activeAd?.adId || activeAd?.id,
          adName: activeAd?.adName || activeAd?.name,
          sku: activeProduct?.driverSku || '',
          productName: activeProduct?.driverProductName || '',
          productPrice: activeProduct?.aov || 999,
          productImage: activeProduct?.driverProductImage || ''
        });
        if (isCurrent) setCreativePreviewData(res);
      } catch (e) {
        console.warn('Failed to fetch creative preview:', e);
      } finally {
        if (isCurrent) setIsLoadingPreview(false);
      }
    })();
    return () => { isCurrent = false; };
  }, [activeAd?.id, activeAd?.adId, activeAd?.adName, activeProduct?.driverSku]);

  // Group handling helpers
  const handleToggleExpandGroup = (e, groupId) => {
    e.stopPropagation();
    setExpandedGroupIds(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const handleOpenCreateGroup = () => {
    setEditingGroup(null);
    setGroupNameInput('');
    setGroupDescInput('');
    setGroupSelectedAdKeys(new Set());
    setIsGroupModalOpen(true);
  };

  const handleOpenEditGroup = (e, grp) => {
    e.stopPropagation();
    setEditingGroup(grp);
    setGroupNameInput(grp.groupName || grp.group_name || '');
    setGroupDescInput(grp.description || '');
    setGroupSelectedAdKeys(new Set(grp.adKeys || []));
    setIsGroupModalOpen(true);
  };

  const handleSaveGroup = async () => {
    if (!groupNameInput.trim() || groupSelectedAdKeys.size === 0) return;
    setIsSavingGroup(true);
    try {
      const payload = {
        id: editingGroup?.id || undefined,
        sku: activeProduct?.driverSku || 'ALL',
        groupName: groupNameInput.trim(),
        description: groupDescInput.trim() || undefined,
        adKeys: Array.from(groupSelectedAdKeys)
      };
      const res = await api.saveAdGroup(payload);
      const saved = res && res.data !== undefined ? res.data : res;
      if (saved && (saved.id || saved.groupName)) {
        setCustomAdGroups(prev => {
          const idx = prev.findIndex(g => g.id === saved.id);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = { ...copy[idx], ...saved };
            return copy;
          }
          return [saved, ...prev];
        });
        setIsGroupModalOpen(false);
      }
    } catch (err) {
      console.error('Failed to save group:', err);
    } finally {
      setIsSavingGroup(false);
    }
  };

  const handleDeleteGroup = async (e, groupId) => {
    e.stopPropagation();
    try {
      await api.deleteAdGroup(groupId);
      setCustomAdGroups(prev => prev.filter(g => g.id !== groupId));
    } catch (err) {
      console.error('Failed to delete group:', err);
    }
  };

  // Filter Ads for Active Product
  const allProductAds = useMemo(() => {
    return activeProduct?.ads || activeProduct?.variants || [];
  }, [activeProduct]);

  const filteredProductAds = useMemo(() => {
    let list = allProductAds;
    if (adSearchQuery.trim()) {
      const q = adSearchQuery.toLowerCase();
      list = list.filter(a => (a.adName || a.name || '').toLowerCase().includes(q));
    }
    if (modalAdFilter === 'ALL') return list;
    return list.filter(a => {
      const tier = String(a.perfTier || a.tier || '').toUpperCase();
      if (modalAdFilter === 'BEST') return tier === 'BEST' || tier === 'SCALING' || tier === 'PROFITABLE';
      if (modalAdFilter === 'AVERAGE') return tier === 'AVERAGE' || tier === 'AVG' || tier === 'BREAKEVEN';
      if (modalAdFilter === 'LOSS') return tier === 'LOSS' || tier === 'BLEEDING' || tier === 'CUT';
      return true;
    });
  }, [allProductAds, modalAdFilter, adSearchQuery]);

  // Aggregated Product Metrics for Entire Product Flowchart
  const aggregatedProductAdData = useMemo(() => {
    if (!activeProduct) return null;
    const ads = activeProduct.ads || activeProduct.variants || [];
    const baseSpend = ads.reduce((sum, a) => sum + Number(a.baseSpend || a.spend || 0), 0) || Number(activeProduct.baseSpend || activeProduct.spend || activeProduct.totalSpend || 0);
    const spendWithGst = ads.reduce((sum, a) => sum + Number(a.spendWithGst || ((a.baseSpend || a.spend || 0) * 1.18)), 0) || Number(activeProduct.spendWithGst || (baseSpend * 1.18));
    const impressions = ads.reduce((sum, a) => sum + Number(a.impressions || 0), 0) || Number(activeProduct.impressions || activeProduct.totalImpressions || 0);
    const reach = ads.reduce((sum, a) => sum + Number(a.reach || 0), 0) || (impressions > 0 ? Math.round(impressions * 0.78) : 0);
    const clicks = ads.reduce((sum, a) => sum + Number(a.clicks || 0), 0) || Number(activeProduct.clicks || activeProduct.totalClicks || 0);
    const videoViews = ads.reduce((sum, a) => sum + Number(a.videoViews || 0), 0);
    const purchases = ads.reduce((sum, a) => sum + Number(a.purchases || 0), 0) || Number(activeProduct.purchases || activeProduct.totalPurchases || 0);
    const estimatedGmv = ads.reduce((sum, a) => sum + Number(a.estimatedGmv || a.gmv || 0), 0) || Number(activeProduct.estimatedGmv || activeProduct.gmv || (purchases * (activeProduct.aov || 999)));
    const roas = baseSpend > 0 ? Number((estimatedGmv / baseSpend).toFixed(2)) : (activeProduct.roas || 0);
    const cpm = impressions > 0 ? Number(((baseSpend / impressions) * 1000).toFixed(2)) : 0;
    const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
    const cpc = clicks > 0 ? Number((baseSpend / clicks).toFixed(2)) : 0;
    const cpp = purchases > 0 ? Number((baseSpend / purchases).toFixed(2)) : 0;

    return {
      id: `product-agg-${activeProduct.driverSku}`,
      adId: `product-agg-${activeProduct.driverSku}`,
      adName: `All Ads for ${activeProduct.driverProductName || activeProduct.driverSku}`,
      isProductAggregate: true,
      totalAdsCount: ads.length,
      baseSpend,
      spendWithGst,
      spend: baseSpend,
      impressions,
      reach,
      clicks,
      videoViews,
      purchases,
      estimatedGmv,
      gmv: estimatedGmv,
      roas,
      cpm,
      ctr,
      cpc,
      cpp
    };
  }, [activeProduct]);

  if (isLoading) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-[var(--app-bg)] text-[var(--text-secondary)]">
        <RefreshCw className="w-8 h-8 animate-spin text-emerald-500 mb-3" />
        <p className="text-sm font-mono">Loading Ad Intelligence Flowchart Canvas Studio…</p>
      </div>
    );
  }

  if (error || !activeProduct) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-[var(--app-bg)] text-[var(--text-secondary)] space-y-4">
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-sm font-mono max-w-md text-center">
          {error || 'No active product or ads found for the specified scope.'}
        </div>
        <button
          onClick={() => setActiveSection('marketing')}
          className="btn-tactile px-4 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-mono font-bold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] flex items-center gap-2"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Return to Marketing Truth</span>
        </button>
      </div>
    );
  }

  return (
    <div className="w-full h-full relative overflow-hidden flex flex-col bg-[var(--app-bg)] select-none">
      
      {/* 1. TOP FLOATING NAVIGATION BAR (STUDIO COMMAND STRIP) */}
      <header className="absolute top-3 left-4 right-4 z-40 h-14 rounded-2xl border border-[var(--border)] bg-[var(--surface)]/90 backdrop-blur-xl shadow-lg flex items-center justify-between px-4 gap-3">
        {/* Left: Back to Marketing + Product Badge */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setActiveSection('marketing')}
            className="btn-tactile px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] hover:bg-[var(--surface)] text-[var(--text-primary)] flex items-center gap-1.5 transition active:scale-[0.98] cursor-pointer text-xs font-mono font-bold shrink-0 shadow-2xs"
            title="Return to Marketing Truth"
          >
            <ArrowLeft className="w-4 h-4 text-emerald-500" />
            <span className="hidden sm:inline">Marketing Truth</span>
          </button>

          <div className="h-5 w-[1px] bg-[var(--border)] shrink-0 hidden sm:block" />

          {/* Product Info Chip */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] overflow-hidden shrink-0 flex items-center justify-center">
              {activeProduct.driverProductImage ? (
                <img 
                  src={activeProduct.driverProductImage} 
                  alt={activeProduct.driverProductName} 
                  className="w-full h-full object-cover" 
                />
              ) : (
                <ShoppingBag className="w-4 h-4 text-[var(--text-muted)]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-mono font-bold text-purple-600 dark:text-purple-400">
                  {activeProduct.driverSku}
                </span>
                <span className="text-[10px] font-mono text-[var(--text-muted)] hidden md:inline">
                  • {allProductAds.length} Ads
                </span>
              </div>
              <h2 className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate max-w-[140px] sm:max-w-[220px] md:max-w-xs">
                {activeProduct.driverProductName || activeProduct.driverSku}
              </h2>
            </div>
          </div>
        </div>

        {/* Center: Scope Switcher (Product vs Single Ad) */}
        <div className="hidden md:flex items-center bg-[var(--surface-subtle)] p-0.5 rounded-xl border border-[var(--border)] text-[10px] font-mono font-bold">
          <button
            onClick={() => setFlowchartScope('product')}
            className={`btn-tactile px-2.5 py-1 rounded-lg transition active:scale-[0.98] cursor-pointer flex items-center gap-1.5 ${
              flowchartScope === 'product'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
            title="View entire cascading product tree across all active ads"
          >
            <GitFork className="w-3.5 h-3.5" />
            <span>Entire Product</span>
            <span className="opacity-80">({allProductAds.length})</span>
          </button>

          <button
            onClick={() => {
              setFlowchartScope('ad');
              if (!activeAd && allProductAds.length > 0) setActiveAd(allProductAds[0]);
            }}
            className={`btn-tactile px-2.5 py-1 rounded-lg transition active:scale-[0.98] cursor-pointer flex items-center gap-1.5 ${
              flowchartScope === 'ad'
                ? 'bg-purple-600 text-white shadow-2xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
            title="Focus flowchart strictly on the selected ad creative"
          >
            <Target className="w-3.5 h-3.5" />
            <span>Selected Ad</span>
          </button>
        </div>

        {/* Right: Floating Panels Toggle Buttons */}
        <div className="flex items-center gap-2">
          {/* Floating Ads List Toggle */}
          <button
            onClick={() => setShowFloatingAdsList(prev => !prev)}
            className={`btn-tactile px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-mono font-bold border transition flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-[0.98] ${
              showFloatingAdsList
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]'
            }`}
            title="Toggle Floating Ads List Panel"
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Ads List</span>
            <span className="text-[10px] opacity-80">({allProductAds.length})</span>
            <span className={`w-1.5 h-1.5 rounded-full ${showFloatingAdsList ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
          </button>

          {/* Floating Ad Preview Toggle */}
          <button
            onClick={() => setShowFloatingPreview(prev => !prev)}
            className={`btn-tactile px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-mono font-bold border transition flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-[0.98] ${
              showFloatingPreview
                ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/30'
                : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]'
            }`}
            title="Toggle Floating Creative Mockup Panel"
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Preview</span>
            <span className={`w-1.5 h-1.5 rounded-full ${showFloatingPreview ? 'bg-purple-500' : 'bg-zinc-400'}`} />
          </button>
        </div>
      </header>

      {/* 2. THE ENTIRE PAGE IS A CANVAS OF FLOWCHART DATA (BACKGROUND 100%) */}
      <div className="w-full h-full flex-1 relative min-h-0 min-w-0 overflow-hidden">
        <AdFlowchartIntelligence
          ad={flowchartScope === 'product' ? (aggregatedProductAdData || activeAd) : activeAd}
          product={activeProduct}
          includeGst={true}
          scope={flowchartScope}
          onToggleScope={(newScope) => {
            setFlowchartScope(newScope);
            if (newScope === 'ad' && !activeAd && allProductAds.length > 0) {
              setActiveAd(filteredProductAds[0] || allProductAds[0]);
            }
          }}
          isFullscreen={true}
          showPreview={showFloatingPreview}
          onTogglePreview={() => setShowFloatingPreview(p => !p)}
        />
      </div>

      {/* 3. FLOATING PANEL: ADS LIST & GROUPS (TOP-LEFT) */}
      {showFloatingAdsList && (
        <aside className="absolute top-20 left-4 z-30 w-80 sm:w-84 max-h-[calc(100vh-100px)] rounded-2xl border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xl shadow-2xl flex flex-col overflow-hidden animate-fadeIn transition-all">
          {/* Panel Header */}
          <div className="p-3 border-b border-[var(--border)] bg-[var(--surface-subtle)]/70 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-emerald-500" />
              <span className="text-xs font-bold font-mono text-[var(--text-primary)]">
                Ads & Groups ({allProductAds.length})
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={handleOpenCreateGroup}
                className="btn-tactile px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-500 dark:text-indigo-400 border border-indigo-500/25 flex items-center gap-1 transition cursor-pointer"
                title="Create a custom ad group"
              >
                <Plus className="w-2.5 h-2.5" />
                <span>Group</span>
              </button>
              
              <button
                onClick={() => setShowFloatingAdsList(false)}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)] transition cursor-pointer"
                title="Collapse Panel"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="p-2 border-b border-[var(--border)] bg-[var(--surface)]/80 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
            {['ALL', 'BEST', 'AVERAGE', 'LOSS'].map(f => (
              <button
                key={f}
                onClick={() => setModalAdFilter(f)}
                className={`btn-tactile px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold transition active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                  modalAdFilter === f
                    ? 'bg-[var(--brand-primary)] text-white shadow-2xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f === 'ALL' ? `All (${allProductAds.length})` : f === 'BEST' ? '🔥 Best' : f === 'AVERAGE' ? '⚡ Avg' : '🛑 Loss'}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="p-2 border-b border-[var(--border)]/60 bg-[var(--surface)] shrink-0">
            <div className="relative">
              <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={adSearchQuery}
                onChange={(e) => setAdSearchQuery(e.target.value)}
                placeholder="Search ads by name…"
                className="w-full pl-7 pr-2.5 py-1 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-emerald-500/50"
              />
            </div>
          </div>

          {/* Scrollable Ads List */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5 scrollbar-thin">
            {/* Custom Groups Section */}
            {customAdGroups.length > 0 && (
              <div className="space-y-1 pb-1">
                {customAdGroups.map(grp => {
                  const grpId = grp.id || grp.group_name || grp.groupName;
                  const isExpanded = expandedGroupIds.has(grpId);
                  const grpAdKeys = new Set(grp.adKeys || grp.ad_keys || []);
                  const childAds = allProductAds.filter(a => grpAdKeys.has(String(a.id || a.adId || a.adName)));
                  const grpSpend = childAds.reduce((s, a) => s + Number(a.baseSpend || a.spend || 0), 0);
                  const grpOrders = childAds.reduce((s, a) => s + Number(a.purchases || 0), 0);
                  const grpGmv = childAds.reduce((s, a) => s + Number(a.estimatedGmv || a.gmv || 0), 0);
                  const grpRoas = grpSpend > 0 ? (grpGmv / grpSpend).toFixed(2) : '—';

                  return (
                    <div 
                      key={grpId}
                      className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 overflow-hidden transition"
                    >
                      <div 
                        onClick={() => {
                          setActiveGroup(grp);
                          if (childAds.length > 0) {
                            setActiveAd(childAds[0]);
                            setFlowchartScope('ad');
                          }
                        }}
                        className="p-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-indigo-500/10"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            onClick={(e) => handleToggleExpandGroup(e, grpId)}
                            className="p-0.5 rounded text-indigo-400 hover:text-indigo-300"
                          >
                            {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          </button>
                          <Folder className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {grp.groupName || grp.group_name}
                          </span>
                          <span className="text-[10px] font-mono text-indigo-400">({childAds.length})</span>
                        </div>

                        <div className="flex items-center gap-1 text-[10px] font-mono text-[var(--text-secondary)]">
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">{grpRoas}×</span>
                          <button
                            onClick={(e) => handleOpenEditGroup(e, grp)}
                            className="p-1 hover:text-[var(--text-primary)]"
                            title="Edit Group"
                          >
                            <Edit className="w-2.5 h-2.5" />
                          </button>
                          <button
                            onClick={(e) => handleDeleteGroup(e, grp.id)}
                            className="p-1 hover:text-rose-500"
                            title="Delete Group"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      </div>

                      {/* Expanded Children */}
                      {isExpanded && (
                        <div className="pl-6 pr-2 pb-2 space-y-1 border-t border-indigo-500/15 pt-1.5 bg-indigo-500/5">
                          {childAds.map(cad => (
                            <div
                              key={cad.id || cad.adId || cad.adName}
                              onClick={() => {
                                setActiveAd(cad);
                                setFlowchartScope('ad');
                              }}
                              className={`p-1.5 rounded-lg text-xs font-mono flex items-center justify-between cursor-pointer transition ${
                                activeAd?.id === cad.id ? 'bg-[var(--brand-primary)] text-white' : 'hover:bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                              }`}
                            >
                              <span className="truncate max-w-[160px]">{cad.adName}</span>
                              <span>{cad.roas ? `${Number(cad.roas).toFixed(2)}×` : '—'}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Ungrouped / All Filtered Ads */}
            {filteredProductAds.map(ad => {
              const isSelected = activeAd?.id === ad.id || activeAd?.adId === ad.adId;
              const adSpend = ad.baseSpend || ad.spend || 0;
              const roasVal = ad.roas ? Number(ad.roas).toFixed(2) : '—';

              return (
                <div
                  key={ad.id || ad.adId || ad.adName}
                  onClick={() => {
                    setActiveAd(ad);
                    setFlowchartScope('ad');
                  }}
                  className={`p-2.5 rounded-xl border transition cursor-pointer active:scale-[0.99] flex flex-col gap-1.5 ${
                    isSelected
                      ? 'border-purple-500/50 bg-purple-500/10 ring-1 ring-purple-500/30 shadow-xs'
                      : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <AdStatusBadge status={ad.deliveryStatus || ad.adStatus} size="xs" />
                      <AdFormatBadge format={ad.creativeType || ad.format} size="xs" />
                    </div>
                    <span className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded ${
                      Number(roasVal) >= (activeProduct.targetRoas || 2.5)
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : Number(roasVal) >= (activeProduct.breakEvenRoas || 1.8)
                        ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                        : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                    }`}>
                      {roasVal}×
                    </span>
                  </div>

                  <h4 className="text-xs font-bold text-[var(--text-primary)] truncate" title={ad.adName}>
                    {ad.adName}
                  </h4>

                  <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] pt-0.5">
                    <span>₹{Math.round(adSpend).toLocaleString('en-IN')}</span>
                    <span>{ad.purchases || 0} orders</span>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* 4. FLOATING PANEL: CREATIVE PREVIEW MOCKUP (TOP-RIGHT) */}
      {showFloatingPreview && (
        <aside className="absolute top-20 right-4 z-30 w-80 sm:w-88 max-h-[calc(100vh-100px)] rounded-2xl border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xl shadow-2xl flex flex-col overflow-y-auto animate-fadeIn transition-all scrollbar-thin">
          {/* Header */}
          <div className="p-3 border-b border-[var(--border)] bg-[var(--surface-subtle)]/70 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-purple-500" />
              <span className="text-xs font-bold font-mono text-[var(--text-primary)]">
                Creative Mockup
              </span>
            </div>

            <div className="flex items-center gap-1">
              {activeAd && (
                <button
                  onClick={() => setMaximizedCreativeAd(activeAd)}
                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)] transition cursor-pointer"
                  title="Maximize Fullscreen Lightbox"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={() => setShowFloatingPreview(false)}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)] transition cursor-pointer"
                title="Collapse Preview"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Social Ad Card Body */}
          {activeAd ? (
            <div className="p-3 flex flex-col gap-2.5">
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-md flex flex-col">
                {/* Social Header */}
                <div className="p-2.5 border-b border-[var(--border)] flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 p-[1.5px] shrink-0">
                      <div className="w-full h-full rounded-full bg-white dark:bg-black overflow-hidden flex items-center justify-center">
                        <img 
                          src="/fb_page_profile.jpg" 
                          alt="Brand" 
                          className="w-full h-full object-cover"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                          {creativePreviewData?.brandName || 'Buddhaji'}
                        </span>
                        <CheckCircle2 className="w-3 h-3 text-blue-500 shrink-0" />
                      </div>
                      <span className="text-[9.5px] font-mono text-[var(--text-muted)] block">
                        Sponsored • 🌐
                      </span>
                    </div>
                  </div>
                  <MoreHorizontal className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                </div>

                {/* Primary Text Copy */}
                <div className="p-2.5 text-xs text-[var(--text-primary)] leading-relaxed whitespace-pre-line border-b border-[var(--border)]/40 bg-[var(--surface)] max-h-24 overflow-y-auto scrollbar-thin">
                  {creativePreviewData?.primaryText || activeAd.adName}
                </div>

                {/* Media Viewport */}
                <div className="relative aspect-square bg-black flex items-center justify-center overflow-hidden group">
                  {isLoadingPreview ? (
                    <div className="flex flex-col items-center gap-2 text-zinc-400">
                      <RefreshCw className="w-5 h-5 animate-spin text-purple-500" />
                      <span className="text-[10px] font-mono">Loading creative…</span>
                    </div>
                  ) : (creativePreviewData?.videoUrl || activeAd.videoUrl) ? (
                    <>
                      <video
                        ref={videoRef}
                        src={creativePreviewData?.videoUrl || activeAd.videoUrl}
                        poster={creativePreviewData?.mediaUrl || activeAd.thumbnailUrl || activeProduct.driverProductImage}
                        muted={isMuted}
                        loop
                        playsInline
                        className="w-full h-full object-contain cursor-pointer"
                        onClick={() => {
                          if (videoRef.current) {
                            if (isPlayingVideo) videoRef.current.pause();
                            else videoRef.current.play();
                            setIsPlayingVideo(!isPlayingVideo);
                          }
                        }}
                      />
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsMuted(!isMuted);
                        }}
                        className="btn-tactile absolute bottom-2.5 right-2.5 p-1.5 rounded-full bg-black/70 hover:bg-black/90 text-white backdrop-blur-md border border-white/20 transition cursor-pointer"
                      >
                        {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    </>
                  ) : (
                    <img
                      src={creativePreviewData?.mediaUrl || activeAd.thumbnailUrl || activeProduct.driverProductImage}
                      alt={activeAd.adName}
                      className="w-full h-full object-contain"
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    />
                  )}
                </div>

                {/* CTA Banner */}
                <div className="p-2.5 bg-[var(--surface-subtle)] flex items-center justify-between gap-2 border-t border-[var(--border)]">
                  <div className="min-w-0 flex-1">
                    <span className="text-[9.5px] font-mono text-[var(--text-muted)] uppercase block">
                      {creativePreviewData?.storeDomain || 'buddhaji.in'}
                    </span>
                    <h5 className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {creativePreviewData?.headline || activeProduct.driverProductName || activeAd.adName}
                    </h5>
                  </div>
                  <button className="btn-tactile px-3 py-1 rounded-lg text-xs font-bold bg-[var(--brand-primary)] text-white shrink-0 shadow-sm cursor-pointer">
                    {creativePreviewData?.ctaText || 'SHOP NOW'}
                  </button>
                </div>

                {/* Engagement Bar */}
                <div className="p-2 px-3 border-t border-[var(--border)]/70 flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono">
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer">
                      <ThumbsUp className="w-3 h-3" />
                      <span>Like</span>
                    </span>
                    <span className="flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer">
                      <MessageCircle className="w-3 h-3" />
                      <span>Comment</span>
                    </span>
                    <span className="flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer">
                      <Share2 className="w-3 h-3" />
                      <span>Share</span>
                    </span>
                  </div>
                  <span className="text-[9px] opacity-75">1.2k Likes</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-xs font-mono text-[var(--text-muted)]">
              Select an ad on the left to inspect its creative mockup.
            </div>
          )}
        </aside>
      )}

      {/* 5. SIDE-BY-SIDE VISUAL GROUPING MODAL */}
      {isGroupModalOpen && (
        <div 
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setIsGroupModalOpen(false)}
        >
          <div 
            className="w-full max-w-4xl max-h-[90vh] rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-subtle)]">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <Folder className="w-4 h-4 text-indigo-500" />
                  <span>{editingGroup ? 'Edit Ad Group' : 'Create Custom Ad Group'}</span>
                </h3>
                <p className="text-xs text-[var(--text-muted)] font-mono">
                  Group similar variations and creative experiments for {activeProduct.driverSku}
                </p>
              </div>
              <button
                onClick={() => setIsGroupModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div>
                <label className="text-xs font-mono font-bold text-[var(--text-secondary)] block mb-1">
                  Group Name *
                </label>
                <input
                  type="text"
                  value={groupNameInput}
                  onChange={(e) => setGroupNameInput(e.target.value)}
                  placeholder="e.g. PN Hook Variations, Portable Angle, etc."
                  className="w-full p-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-sm font-bold text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-mono font-bold text-[var(--text-secondary)] block mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={groupDescInput}
                  onChange={(e) => setGroupDescInput(e.target.value)}
                  placeholder="e.g. Scaling angle with discount hook, testing across 3 audiences..."
                  className="w-full p-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-mono font-bold text-[var(--text-secondary)]">
                    Select Ads to Include ({groupSelectedAdKeys.size} selected)
                  </label>
                </div>

                <div className="max-h-64 overflow-y-auto space-y-1.5 border border-[var(--border)] rounded-2xl p-2 bg-[var(--surface-subtle)]/40 scrollbar-thin">
                  {allProductAds.map(ad => {
                    const key = String(ad.id || ad.adId || ad.adName);
                    const isChecked = groupSelectedAdKeys.has(key);
                    return (
                      <div
                        key={key}
                        onClick={() => {
                          setGroupSelectedAdKeys(prev => {
                            const next = new Set(prev);
                            if (next.has(key)) next.delete(key);
                            else next.add(key);
                            return next;
                          });
                        }}
                        className={`p-2 rounded-xl border flex items-center justify-between cursor-pointer transition ${
                          isChecked
                            ? 'bg-indigo-500/10 border-indigo-500/40 text-[var(--text-primary)]'
                            : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {}}
                            className="rounded border-[var(--border)] text-indigo-500 focus:ring-0"
                          />
                          <span className="text-xs font-bold truncate max-w-sm">{ad.adName}</span>
                        </div>
                        <span className="text-[10px] font-mono font-bold">
                          {ad.roas ? `${Number(ad.roas).toFixed(2)}×` : '—'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-end gap-2">
              <button
                onClick={() => setIsGroupModalOpen(false)}
                className="btn-tactile px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-mono font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveGroup}
                disabled={isSavingGroup || !groupNameInput.trim() || groupSelectedAdKeys.size === 0}
                className="btn-tactile px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-mono font-bold transition disabled:opacity-50 cursor-pointer shadow-md"
              >
                {isSavingGroup ? 'Saving…' : editingGroup ? 'Update Group' : 'Create Group'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. MAXIMIZED FULLSCREEN CREATIVE LIGHTBOX */}
      {maximizedCreativeAd && (
        <div 
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-xl flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setMaximizedCreativeAd(null)}
        >
          <div 
            className="relative max-w-4xl w-full max-h-[90vh] flex flex-col items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setMaximizedCreativeAd(null)}
              className="absolute -top-12 right-0 p-2 text-white/80 hover:text-white transition cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
            <div className="w-full max-h-[85vh] rounded-2xl overflow-hidden bg-black flex items-center justify-center border border-white/10 shadow-2xl">
              {(creativePreviewData?.videoUrl || maximizedCreativeAd.videoUrl) ? (
                <video
                  src={creativePreviewData?.videoUrl || maximizedCreativeAd.videoUrl}
                  controls
                  autoPlay
                  className="w-full max-h-[85vh] object-contain"
                />
              ) : (
                <img
                  src={creativePreviewData?.mediaUrl || maximizedCreativeAd.thumbnailUrl || activeProduct?.driverProductImage}
                  alt={maximizedCreativeAd.adName}
                  className="w-full max-h-[85vh] object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

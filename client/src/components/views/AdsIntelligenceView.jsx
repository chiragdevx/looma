import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Megaphone, 
  TrendingUp, 
  Target, 
  MousePointerClick, 
  Eye, 
  DollarSign, 
  AlertCircle, 
  Sparkles,
  Layers, 
  ArrowRight, 
  Search, 
  CheckCircle2, 
  SlidersHorizontal, 
  Info, 
  RefreshCw,
  X,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  ThumbsUp,
  MessageCircle,
  Share2,
  MoreHorizontal,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Filter,
  FolderPlus,
  Edit2,
  Trash2,
  ExternalLink,
  Store,
  ShoppingBag,
  Percent,
  GitFork
} from 'lucide-react';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import { useNotification } from '../../context/NotificationContext';
import { api } from '../../utils/api';
import AnalyticsCard from '../common/AnalyticsCard';
import { THRESHOLD_NOTES, adSpendOf, adThresholds, buildAdMetrics, rateAd } from '../../utils/adEconomics';
import ScalingMatrix from '../common/ScalingMatrix';
import CustomerJourneyFunnel from './CustomerJourneyFunnel';
import MetricExplainerModal from './MetricExplainerModal';
import AdFlowchartIntelligence from './AdFlowchartIntelligence';
import AdFormatBadge from '../common/AdFormatBadge';
import AdStatusBadge from '../common/AdStatusBadge';
import { InstagramLogo, FacebookLogo, ThreadsLogo, AppleLogo, AndroidLogo } from '../common/PlatformLogos';
import InfoTooltip from '../InfoTooltip';

function rateProduct(product, includeGst) {
  const thresholds = adThresholds(product, includeGst);
  const spend = adSpendOf(product, includeGst);
  const roas = (includeGst ? product.roasWithGst : product.baseRoas) ?? null;
  return { spend, roas, thresholds, ...rateAd({ roas, spend, purchases: product.purchases || 0 }, thresholds) };
}

export default function AdsIntelligenceView({ activeProvider = 'Meta Ads' }) {
  const { filterParams, navigateToProduct360, navigateToAdCanvas, setActiveSection } = useGlobalFilters();
  const { refreshCounter, isDataRefreshing, startRefreshing, stopRefreshing } = useSyncContext();
  const { upsertNotification, removeNotification } = useNotification ? useNotification() : { upsertNotification: () => {}, removeNotification: () => {} };

  // Core Data States
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastSynced, setLastSynced] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);
  const [includeGst, setIncludeGst] = useState(true);

  // Metric Explainer Modal
  const [selectedMetricForExplainer, setSelectedMetricForExplainer] = useState(null);

  // Products & Concept Clusters Table State
  const [productSearch, setProductSearch] = useState('');
  const [productFilterTier, setProductFilterTier] = useState('ALL');
  const [productSortField, setProductSortField] = useState('spend');
  const [productSortDirection, setProductSortDirection] = useState('desc');

  // Campaigns Table State
  const [campaignSearch, setCampaignSearch] = useState('');
  const [campaignSortField, setCampaignSortField] = useState('spend');
  const [campaignSortDirection, setCampaignSortDirection] = useState('desc');
  const [campaignPageSize, setCampaignPageSize] = useState(15);
  const [campaignCurrentPage, setCampaignCurrentPage] = useState(1);

  // Load Marketing Data
  const requestSeqRef = useRef(0);
  useEffect(() => {
    loadMarketing();
  }, [filterParams.preset, filterParams.startDate, filterParams.endDate, filterParams.productId, refreshCounter]);

  const loadMarketing = async (isManual = false) => {
    const currentSeq = ++requestSeqRef.current;
    if (data) {
      if (startRefreshing) startRefreshing(0);
    } else {
      setIsLoading(true);
    }
    setError(null);
    try {
      const res = await api.getIntelligenceMarketing(filterParams);
      if (currentSeq !== requestSeqRef.current) return;
      if (res) {
        setData(res);
        setLastSynced(new Date());
      }
    } catch (err) {
      console.error('Failed to load marketing intelligence:', err);
      setError(err.message || 'Failed to load Meta marketing data');
    } finally {
      setIsLoading(false);
      if (stopRefreshing) stopRefreshing();
    }
  };

  const handleSyncMeta = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncStatus(null);
    try {
      await api.syncConnector('meta', { preset: filterParams.preset });
      setSyncStatus('success');
      await loadMarketing(true);
      setTimeout(() => setSyncStatus(null), 3000);
    } catch (err) {
      console.error('Meta sync failed:', err);
      setSyncStatus('error');
      setTimeout(() => setSyncStatus(null), 4000);
    } finally {
      setIsSyncing(false);
    }
  };

  // Keyboard navigation for modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && selectedMetricForExplainer) {
        setSelectedMetricForExplainer(null);
      }
    };
    if (selectedMetricForExplainer) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedMetricForExplainer]);

  // When a product is selected, open the dedicated Ad Canvas Studio
  const handleOpenProductAds = (product, initialScope = 'product') => {
    if (!product) return;
    const sku = product.driverSku || product.sku;
    navigateToAdCanvas(sku, initialScope);
  };

  // KPIs Extraction
  const kpis = data?.kpis || {};
  const currentTotalSpend = includeGst ? (kpis.totalSpendWithGst || 0) : (kpis.baseSpend || kpis.rawSpend || 0);
  const deliveredRoas = includeGst ? kpis.deliveredRoas : kpis.baseDeliveredRoas;
  const placedRoas = includeGst ? kpis.placedRoas : kpis.basePlacedRoas;
  const calculatedCpp = includeGst ? kpis.calculatedCpp : kpis.baseCpp;
  const shopifyOrders = kpis.shopifyOrders ?? null;
  const calculatedAov = shopifyOrders > 0 && kpis.placedGmv != null ? kpis.placedGmv / shopifyOrders : null;
  const landingPageViews = kpis.landingPageViews ?? data?.funnelJourney?.stages?.landingPageViews ?? null;
  const visitorCvr = landingPageViews > 0 && shopifyOrders != null ? (shopifyOrders / landingPageViews) * 100 : null;
  const metaCostPerPurchase = kpis.purchases > 0 ? currentTotalSpend / kpis.purchases : null;
  const shown = (value, format) => value == null ? 'Not Available' : format(Number(value));
  const rupees = value => `${value < 0 ? '−' : ''}₹${Math.abs(Math.round(value)).toLocaleString('en-IN')}`;

  // Unallocated spend notification
  useEffect(() => {
    if (kpis.unallocatedSpend > 0) {
      upsertNotification({
        id: 'meta-unallocated-attribution',
        category: 'Meta Attribution',
        title: 'Generic Catalog Advertising Spend',
        message: `₹${Number(kpis.unallocatedSpend).toLocaleString('en-IN')} unallocated spend belongs to generic catalog campaigns. Portfolio attribution coverage is ${kpis.attributionCoveragePct}%.`,
        type: 'info',
        actionLabel: 'Attribution Settings',
        onAction: () => setActiveSection('connections')
      });
    } else {
      removeNotification('meta-unallocated-attribution');
    }
  }, [kpis.unallocatedSpend, kpis.attributionCoveragePct]);

  // Advertised Products / Concept Clusters filtering & sorting
  const conceptClusters = Array.isArray(data?.conceptClusters) ? data.conceptClusters : [];
  
  const filteredProducts = useMemo(() => {
    let list = conceptClusters;
    if (productFilterTier !== 'ALL') {
      list = list.filter(p => {
        const { tier } = rateProduct(p, includeGst);
        if (productFilterTier === 'ABOVE_TARGET') return tier === 'PROFITABLE';
        if (productFilterTier === 'PROFITABLE') return tier === 'AVERAGE';
        if (productFilterTier === 'LOSS_MAKING') return tier === 'LOSS_MAKING';
        if (productFilterTier === 'LOGISTICS_RISK') return p.driverDeliveryRate !== null && p.driverDeliveryRate < 70;
        return true;
      });
    }
    if (productSearch.trim()) {
      const q = productSearch.toLowerCase().trim();
      list = list.filter(p => 
        (p.driverProductName && p.driverProductName.toLowerCase().includes(q)) ||
        (p.driverSku && p.driverSku.toLowerCase().includes(q))
      );
    }
    return [...list].sort((a, b) => {
      let valA = a[productSortField] ?? 0;
      let valB = b[productSortField] ?? 0;
      if (productSortField === 'spend') {
        valA = includeGst ? (a.spendWithGst ?? a.baseSpend ?? 0) : (a.baseSpend ?? 0);
        valB = includeGst ? (b.spendWithGst ?? b.baseSpend ?? 0) : (b.baseSpend ?? 0);
      }
      return productSortDirection === 'asc' ? valA - valB : valB - valA;
    });
  }, [conceptClusters, productFilterTier, productSearch, productSortField, productSortDirection, includeGst]);

  // Helper to detect video creatives
  const isVideoAd = (ad) => {
    if (!ad) return false;
    const rawFormat = String(ad.format || ad.creativeType || ad.type || ad.mediaType || '').toUpperCase();
    const name = String(ad.adName || ad.name || ad.title || '').trim();
    return rawFormat === 'VIDEO' ||
      Boolean(ad.videoUrl || ad.video_id) ||
      /\b(VID|VIDEO|VIDS|REEL|REELS|UGC|HOOK)\b/i.test(name) ||
      /\bV\d+\b/i.test(name) ||
      /\|(\s*)VID(\s*)\|/i.test(name) ||
      name.toUpperCase().includes('VIDEO');
  };

  // Derive individual ad scatter plot items for ScalingMatrix
  const allAdScatterItems = useMemo(() => {
    const items = [];
    if (!Array.isArray(conceptClusters)) return items;

    conceptClusters.forEach((cluster) => {
      const thresholds = adThresholds(cluster, includeGst);
      const { target: targetRoas, breakEven: breakEvenRoas, status: thresholdStatus } = thresholds;

      const adsList = (cluster.ads && cluster.ads.length > 0 ? cluster.ads : cluster.variants || []).map((ad, idx) => {
        const adKey = ad.adKey || ad.adId || ad.id || `${cluster.conceptKey || cluster.driverSku}_ad_${idx}`;
        const adName = ad.adName ? String(ad.adName).trim() : (ad.adsetName ? String(ad.adsetName).trim() : 'Ad');
        const { spend, estimatedSales: estimatedGmv, estimatedRoas: roas, costPerPurchase: cac } = buildAdMetrics(ad, { includeGst });
        const purchases = ad.purchases || 0;
        const { roi, tier } = rateAd({ roas, spend, purchases }, thresholds);

        return {
          ...ad,
          id: ad.id || adKey,
          adKey,
          adName,
          spend,
          spendWithGst: ad.spendWithGst,
          baseSpend: ad.baseSpend,
          purchases,
          estimatedGmv,
          roas,
          roi,
          tier,
          thresholdStatus,
          cac,
          ctr: ad.ctr || 0,
          videoViews: ad.videoViews || 0,
          thumbstopRate: ad.thumbstopRate ?? null,
          mediaType: isVideoAd(ad) ? 'VIDEO' : 'IMAGE',
          thumbnailUrl: ad.creativeThumbnail || ad.thumbnailUrl || ad.mediaUrl || '',
          videoUrl: ad.videoUrl || '',
          targetRoas,
          breakEvenRoas,
          driverSku: cluster.driverSku,
          driverProductName: cluster.driverProductName || cluster.name || cluster.driverSku,
          driverProductImage: cluster.driverProductImage || '',
          driverDeliveryRate: cluster.driverDeliveryRate ?? cluster.deliveryRate ?? null,
          aov: cluster.aov ?? null,
          parentProduct: cluster
        };
      });

      const groupedAdKeys = new Set();
      (Array.isArray(cluster.customGroups) ? cluster.customGroups : []).forEach((grp) => {
        const adKeysSet = new Set(grp.adKeys || []);
        const matchedAds = adsList.filter((a) => adKeysSet.has(a.adKey) || adKeysSet.has(a.id) || adKeysSet.has(a.adName) || adKeysSet.has(a.adId));
        if (matchedAds.length === 0) return;
        matchedAds.forEach((a) => groupedAdKeys.add(a.adKey));

        const groupSpend = matchedAds.reduce((acc, a) => acc + (a.spend || 0), 0);
        const groupPurchases = matchedAds.reduce((acc, a) => acc + (a.purchases || 0), 0);
        const groupGmv = matchedAds.some((a) => a.estimatedGmv == null) ? null : matchedAds.reduce((acc, a) => acc + a.estimatedGmv, 0);
        const groupRoas = groupSpend > 0 && groupGmv != null ? Number((groupGmv / groupSpend).toFixed(2)) : null;
        const groupCac = groupPurchases > 0 ? Number((groupSpend / groupPurchases).toFixed(2)) : null;
        const { roi: groupRoi, tier } = rateAd({ roas: groupRoas, spend: groupSpend, purchases: groupPurchases }, thresholds);
        const groupClicks = matchedAds.reduce((acc, a) => acc + (a.clicks || 0), 0);
        const groupVideoViews = matchedAds.reduce((acc, a) => acc + (a.videoViews || 0), 0);
        const groupImpressions = matchedAds.reduce((acc, a) => acc + (a.impressions || 0), 0);
        const groupThumbstop = groupImpressions > 0 && groupVideoViews > 0 ? Number(((groupVideoViews / groupImpressions) * 100).toFixed(1)) : null;

        items.push({
          id: `grp_${grp.id}`,
          groupId: grp.id,
          isGroup: true,
          adName: grp.groupName,
          groupName: grp.groupName,
          groupDescription: grp.description || '',
          adCount: matchedAds.length,
          childAds: matchedAds,
          driverSku: cluster.driverSku,
          driverProductName: cluster.driverProductName || cluster.name || cluster.driverSku,
          driverProductImage: cluster.driverProductImage || '',
          driverDeliveryRate: cluster.driverDeliveryRate ?? cluster.deliveryRate ?? null,
          deliveryRate: cluster.driverDeliveryRate ?? cluster.deliveryRate ?? null,
          aov: cluster.aov ?? null,
          thresholdStatus,
          spend: groupSpend,
          purchases: groupPurchases,
          estimatedGmv: groupGmv,
          roas: groupRoas,
          roi: groupRoi,
          cac: groupCac,
          ctr: groupImpressions > 0 ? Number(((groupClicks / groupImpressions) * 100).toFixed(2)) : 0,
          videoViews: groupVideoViews,
          thumbstopRate: groupThumbstop,
          mediaType: matchedAds.some((a) => a.mediaType === 'VIDEO') ? 'VIDEO' : 'IMAGE',
          thumbnailUrl: matchedAds[0]?.thumbnailUrl || '',
          videoUrl: matchedAds.find((a) => a.videoUrl)?.videoUrl || '',
          targetRoas,
          breakEvenRoas,
          adStatus: matchedAds.some((a) => (a.adStatus || a.deliveryStatus) === 'ACTIVE') ? 'ACTIVE' : (matchedAds.every((a) => (a.adStatus || a.deliveryStatus) === 'DELETED') ? 'DELETED' : 'PAUSED'),
          tier,
          parentProduct: cluster
        });
      });

      adsList.forEach((a) => {
        if (groupedAdKeys.has(a.adKey)) return;
        if (a.spend <= 0 && a.purchases <= 0 && (!a.impressions || a.impressions < 10)) return;
        items.push(a);
      });
    });

    return items;
  }, [conceptClusters, includeGst]);
  const campaignTable = Array.isArray(data?.campaignTable) ? data.campaignTable : [];
  const filteredCampaigns = useMemo(() => {
    let list = campaignTable;
    if (campaignSearch.trim()) {
      const q = campaignSearch.toLowerCase().trim();
      list = list.filter(c => (c.campaignName && c.campaignName.toLowerCase().includes(q)));
    }
    return [...list].sort((a, b) => {
      let valA = a[campaignSortField] ?? 0;
      let valB = b[campaignSortField] ?? 0;
      return campaignSortDirection === 'asc' ? valA - valB : valB - valA;
    });
  }, [campaignTable, campaignSearch, campaignSortField, campaignSortDirection]);

  const totalCampaignPages = Math.max(1, Math.ceil(filteredCampaigns.length / campaignPageSize));
  const paginatedCampaigns = useMemo(() => {
    const start = (campaignCurrentPage - 1) * campaignPageSize;
    return filteredCampaigns.slice(start, start + campaignPageSize);
  }, [filteredCampaigns, campaignCurrentPage, campaignPageSize]);


  if (isLoading) {
    return (
      <div className="p-6 sm:p-8 space-y-6 animate-pulse">
        <div className="h-8 bg-slate-200 dark:bg-zinc-800 rounded-xl w-64"></div>
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-24 bg-slate-200 dark:bg-zinc-800 rounded-2xl"></div>
          ))}
        </div>
        <div className="h-96 bg-slate-200 dark:bg-zinc-800 rounded-3xl"></div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-8 max-w-[1680px] mx-auto animate-fadeIn">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-[var(--border)]">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h1 className="text-xl sm:text-2xl font-display font-extrabold text-[var(--text-primary)] tracking-tight">
              Meta Marketing Engine
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              Live Actuals
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] font-mono">
            Ground-truth ad spend, delivered cash economics, and creative attribution across Meta Platforms.
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          {/* GST Toggle */}
          <button
            onClick={() => setIncludeGst(!includeGst)}
            className={`btn-tactile px-3 py-1.5 rounded-xl text-xs font-mono font-bold border transition cursor-pointer flex items-center gap-1.5 active:scale-[0.98] ${
              includeGst 
                ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30' 
                : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)]'
            }`}
            title="Toggle 18% Statutory Ad GST"
          >
            <Percent className="w-3.5 h-3.5 text-purple-500" />
            <span>{includeGst ? 'Spend: w/ 18% GST' : 'Spend: Ex-GST'}</span>
          </button>

          {/* Sync Button */}
          <button
            onClick={handleSyncMeta}
            disabled={isSyncing}
            className={`btn-tactile px-3.5 py-1.5 rounded-xl text-xs font-bold text-white transition flex items-center gap-2 cursor-pointer active:scale-[0.98] ${
              isSyncing ? 'bg-zinc-700 opacity-60' : 'bg-[var(--brand-primary)] hover:opacity-90 shadow-sm'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing Meta…' : 'Sync Meta'}</span>
          </button>
        </div>
      </div>

      {/* 2. 12-Card Executive Command Matrix */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider font-mono">
              Executive Command Matrix
            </h3>
          </div>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            Click any metric for mathematical transparency
          </span>
        </div>

        {/* POD 1: Delivery & Cash Efficiency */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <AnalyticsCard
            title={`Ad Spend ${includeGst ? '(w/ 18% GST)' : '(Ex-GST)'}`}
            value={`₹${Math.round(currentTotalSpend).toLocaleString('en-IN')}`}
            subtitle={includeGst ? 'Statutory invoice cost' : 'Raw ledger base spend'}
            icon={DollarSign}
            onClick={() => setSelectedMetricForExplainer('ad_spend')}
          />
          <AnalyticsCard
            title="Placed ROAS"
            value={shown(placedRoas, value => `${value.toFixed(2)}×`)}
            subtitle="All orders placed ÷ ad spend"
            icon={TrendingUp}
            onClick={() => setSelectedMetricForExplainer('placed_roas')}
          />
          <AnalyticsCard
            title="Delivered ROAS"
            value={shown(deliveredRoas, value => `${value.toFixed(2)}×`)}
            subtitle="Delivered so far ÷ ad spend"
            icon={Target}
            onClick={() => setSelectedMetricForExplainer('delivered_roas')}
          />
          <AnalyticsCard
            title="Meta-Reported Purchases"
            value={shown(kpis.purchases, value => value.toLocaleString('en-IN'))}
            subtitle="Purchases Meta matched to ads"
            icon={Eye}
            onClick={() => setSelectedMetricForExplainer('meta_purchases')}
          />
        </div>

        {/* POD 2: Customer Acquisition & Unit Economics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <AnalyticsCard
            title="Cost Per Purchase (CPP)"
            value={shown(calculatedCpp, rupees)}
            subtitle="Ad spend ÷ all orders placed"
            icon={MousePointerClick}
            onClick={() => setSelectedMetricForExplainer('cpp_vs_aov')}
          />
          <AnalyticsCard
            title="Cost Per Meta Purchase"
            value={shown(metaCostPerPurchase, rupees)}
            subtitle="Ad spend ÷ Meta-reported purchases"
            icon={Target}
            onClick={() => setSelectedMetricForExplainer('meta_purchases')}
          />
          <AnalyticsCard
            title="Projected Profit After Ads"
            value={shown(kpis.projectedProfitAfterAds, rupees)}
            subtitle="After product, courier and ad costs"
            source="Projected P&L"
            icon={DollarSign}
            onClick={() => setSelectedMetricForExplainer('profit_after_ads')}
          />
          <AnalyticsCard
            title="Average Order Value (AOV)"
            value={shown(calculatedAov, rupees)}
            subtitle="Gross basket size"
            icon={ShoppingBag}
            onClick={() => setSelectedMetricForExplainer('cpp_vs_aov')}
          />
        </div>

        {/* POD 3: Funnel & Conversion Health */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <AnalyticsCard
            title="Orders Placed"
            value={shown(shopifyOrders, value => value.toLocaleString('en-IN'))}
            subtitle="All store orders, not only from ads"
            icon={ShoppingBag}
            onClick={() => setSelectedMetricForExplainer('cpp_vs_aov')}
          />
          <AnalyticsCard
            title="Delivery Rate"
            value={shown(kpis.deliveryRate, value => `${value.toFixed(1)}%`)}
            subtitle="Delivered ÷ delivered and returned"
            icon={CheckCircle2}
            onClick={() => setSelectedMetricForExplainer('delivery_rate')}
          />
          <AnalyticsCard
            title="Click-Through-Rate (CTR)"
            value={shown(kpis.impressions > 0 ? kpis.ctr : null, value => `${value.toFixed(2)}%`)}
            subtitle="All ad clicks ÷ impressions"
            icon={MousePointerClick}
            onClick={() => setSelectedMetricForExplainer('cpm_ctr')}
          />
          <AnalyticsCard
            title="Website Visitor CVR"
            value={shown(visitorCvr, value => `${value.toFixed(2)}%`)}
            subtitle={landingPageViews == null ? 'Page visits are not collected yet' : 'Landing page visits to orders'}
            icon={Eye}
            onClick={() => setSelectedMetricForExplainer('visitor_cvr')}
          />
        </div>
      </div>

      {/* 3. Customer Journey Funnel */}
      <CustomerJourneyFunnel
        funnelJourney={data?.funnelJourney}
        kpis={kpis}
        includeGst={includeGst}
        onOpenExplainer={setSelectedMetricForExplainer}
      />

      {/* 4. Creative Scaling Matrix */}
      <ScalingMatrix
        data={allAdScatterItems}
        onSelectAd={(ad) => {
          if (ad.driverSku) {
            navigateToAdCanvas(ad.driverSku, 'ad', ad.id || ad.adId);
          }
        }}
        onSelectSku={(sku) => navigateToProduct360(sku)}
        includeGst={includeGst}
      />

      {/* 5. Section 2: Advertised Products & Concept Clusters */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              Advertised Products & Concept Clusters
            </h3>
            <p className="text-xs text-[var(--text-muted)] font-mono">
              Driver SKU unit economics and active ad creative portfolios.
            </p>
          </div>

          {/* Search & Filters */}
          <div className="flex items-center flex-wrap gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search SKU or product…"
                className="pl-8 pr-3 py-1.5 rounded-xl text-xs font-mono bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div className="flex items-center gap-1 bg-[var(--surface-subtle)] p-1 rounded-xl border border-[var(--border)] text-xs font-mono">
              <button
                onClick={() => setProductFilterTier('ALL')}
                className={`btn-tactile px-2 py-0.5 rounded-lg text-xs font-bold transition active:scale-[0.98] ${
                  productFilterTier === 'ALL'
                    ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                All ({conceptClusters.length})
              </button>
              <button
                onClick={() => setProductFilterTier('ABOVE_TARGET')}
                className={`btn-tactile px-2 py-0.5 rounded-lg text-xs font-bold transition active:scale-[0.98] ${
                  productFilterTier === 'ABOVE_TARGET'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-emerald-700 dark:text-emerald-300 hover:text-[var(--text-primary)]'
                }`}
              >
                🔥 Scalable
              </button>
              <button
                onClick={() => setProductFilterTier('LOSS_MAKING')}
                className={`btn-tactile px-2 py-0.5 rounded-lg text-xs font-bold transition active:scale-[0.98] ${
                  productFilterTier === 'LOSS_MAKING'
                    ? 'bg-rose-600 text-white shadow-2xs'
                    : 'text-rose-700 dark:text-rose-300 hover:text-[var(--text-primary)]'
                }`}
              >
                🛑 Loss
              </button>
            </div>
          </div>
        </div>

        {/* Product Cards Responsive Grid */}
        {filteredProducts.length === 0 ? (
          <div className="p-8 text-center text-xs font-mono text-[var(--text-muted)] bg-[var(--surface-subtle)] rounded-2xl border border-[var(--border)]">
            No matching advertised products found.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProducts.map((prod, idx) => {
              const { spend, roas: roasVal, tier, thresholds } = rateProduct(prod, includeGst);
              const isAboveTarget = tier === 'PROFITABLE';
              const isBelowBe = tier === 'LOSS_MAKING';
              const adsList = prod.ads && prod.ads.length > 0 ? prod.ads : prod.variants || [];
              const bestCount = adsList.filter(a => a.performanceTier === 'BEST').length;
              const cpp = prod.purchases > 0 ? Number((spend / prod.purchases).toFixed(2)) : null;

              return (
                <div 
                  key={idx}
                  className="p-4 rounded-2xl bg-[var(--surface-subtle)]/70 border border-[var(--border)] shadow-xs space-y-3 flex flex-col justify-between hover:border-[var(--brand-primary)]/40 transition-all group"
                >
                  <div className="space-y-3">
                    {/* Header Row */}
                    <div className="flex items-center gap-3">
                      <div 
                        onClick={(e) => { e.stopPropagation(); navigateToProduct360(prod.driverSku); }}
                        className="w-12 h-12 rounded-xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden shrink-0 flex items-center justify-center cursor-pointer hover:border-[var(--brand-primary)] transition shadow-xs"
                        title="Open Product 360"
                      >
                        {prod.driverProductImage ? (
                          <img src={prod.driverProductImage} alt={prod.driverProductName || prod.driverSku} className="w-full h-full object-cover" />
                        ) : (
                          <ShoppingBag className="w-5 h-5 text-[var(--text-muted)] opacity-60" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h4 
                          onClick={(e) => { e.stopPropagation(); navigateToProduct360(prod.driverSku); }}
                          className="text-sm font-bold text-[var(--text-primary)] truncate cursor-pointer hover:text-[var(--brand-primary)] transition-colors"
                          title={prod.driverProductName || prod.driverSku}
                        >
                          {prod.driverProductName || prod.driverSku}
                        </h4>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono text-[var(--text-muted)] flex-wrap">
                          <button
                            onClick={(e) => { e.stopPropagation(); navigateToProduct360(prod.driverSku); }}
                            className="btn-tactile px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20 hover:bg-purple-500/20 cursor-pointer"
                            title="Open Product 360"
                          >
                            {prod.driverSku}
                          </button>
                          <span>{adsList.length} {adsList.length === 1 ? 'Ad' : 'Ads'}</span>
                          {prod.driverDeliveryRate !== null && prod.driverDeliveryRate !== undefined && (
                            <>
                              <span>•</span>
                              <span className={prod.driverDeliveryRate >= 70 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-amber-600 dark:text-amber-400 font-bold'}>
                                {prod.driverDeliveryRate}% Del. Rate
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Inner Metrics Box */}
                    <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-2 shadow-2xs">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <span className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wide block">Meta Spend</span>
                          <div className="text-base sm:text-lg font-black font-mono text-[var(--text-primary)] mt-0.5 tracking-tight">
                            ₹{Math.round(spend).toLocaleString('en-IN')}
                          </div>
                          <span className="text-[9px] text-[var(--text-muted)] font-mono block">
                            {includeGst ? 'incl. 18% GST' : 'excl. GST'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wide block">Orders Value</span>
                          <div className="text-base sm:text-lg font-black font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 tracking-tight">
                            {shown(prod.estimatedGmv, rupees)}
                          </div>
                          <span className="text-[9px] text-emerald-600/80 dark:text-emerald-400/80 font-mono font-bold block">
                            {prod.purchases || 0} Orders
                          </span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[var(--border)]/60 grid grid-cols-2 gap-3">
                        <div>
                          <span className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wide block">Return (ROAS)</span>
                          <div className={`text-lg sm:text-xl font-black font-mono mt-0.5 tracking-tight ${
                            isAboveTarget ? 'text-emerald-600 dark:text-emerald-400' : (isBelowBe ? 'text-rose-600 dark:text-rose-400' : 'text-purple-600 dark:text-purple-400')
                          }`}>
                            {shown(roasVal, value => `${value.toFixed(2)}×`)}
                          </div>
                          <span className="text-[9px] font-mono text-[var(--text-muted)] block">All orders ÷ matched ads</span>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wide block">Cost Per Order</span>
                          <div className="text-base sm:text-lg font-black font-mono text-[var(--text-primary)] mt-0.5 tracking-tight">
                            {cpp ? `₹${Math.round(cpp)}` : '—'}
                          </div>
                          <span className="text-[9px] font-mono text-[var(--text-muted)] block">CAC / CPP</span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
                        <div className="flex items-center gap-1">
                          <span>Break-Even:</span>
                          <span className="font-bold text-[var(--text-primary)]">{thresholds.breakEven == null ? THRESHOLD_NOTES[thresholds.status] : `${thresholds.breakEven}×`}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <span>Target:</span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">{thresholds.target == null ? '—' : `${thresholds.target}×`}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons: Product Flowchart & View Ads */}
                  <div className="pt-1 flex items-center gap-2">
                    <button
                      onClick={() => handleOpenProductAds(prod, 'product')}
                      className="btn-tactile flex-1 py-2 px-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98] shadow-2xs text-xs font-bold font-mono"
                      title="Open Entire Product Cascading Flowchart"
                    >
                      <GitFork className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Product Flowchart</span>
                    </button>

                    <button
                      onClick={() => handleOpenProductAds(prod, 'ad')}
                      className="btn-tactile flex-1 py-2 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] hover:border-[var(--brand-primary)]/40 text-[var(--text-primary)] flex items-center justify-between transition cursor-pointer active:scale-[0.98] shadow-2xs text-xs font-bold group/btn"
                      title="Inspect Individual Creatives"
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <Layers className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                        <span className="truncate">Ads ({adsList.length})</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {bestCount > 0 && (
                          <span className="px-1 py-0.2 rounded text-[8.5px] font-mono font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                            🔥{bestCount}
                          </span>
                        )}
                        <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover/btn:text-[var(--brand-primary)] group-hover/btn:translate-x-0.5 transition-all" />
                      </div>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 6. Active Meta Campaigns Table */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              Active Meta Campaigns
            </h3>
            <p className="text-xs text-[var(--text-muted)] font-mono">
              Live campaign budgets, spend, click metrics, and attributed purchases.
            </p>
          </div>

          <div className="relative max-w-xs w-full">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={campaignSearch}
              onChange={(e) => setCampaignSearch(e.target.value)}
              placeholder="Search campaigns…"
              className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs font-mono bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
            />
          </div>
        </div>

        <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] overflow-hidden shadow-2xs">
          <div className="overflow-x-auto max-h-[480px]">
            <table className="w-full text-left border-separate border-spacing-0">
              <thead className="sticky top-0 z-10 bg-[var(--surface-subtle)] text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider font-mono border-b border-[var(--border)]">
                <tr>
                  <th className="py-3 px-3">Campaign Name</th>
                  <th className="py-3 px-2 text-center">Status</th>
                  <th className="py-3 px-2 text-right">Spend</th>
                  <th className="py-3 px-2 text-right">Impressions</th>
                  <th className="py-3 px-2 text-right">Clicks</th>
                  <th className="py-3 px-2 text-right">CPC</th>
                  <th className="py-3 px-2 text-right">Purchases</th>
                  <th className="py-3 px-3 text-right">Est. ROAS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] font-mono text-xs">
                {paginatedCampaigns.map((c, idx) => {
                  const cSpend = adSpendOf(c, includeGst);
                  const cRoas = includeGst ? c.roasWithGst : c.baseRoas;
                  const cCpc = includeGst ? c.cpcWithGst : c.baseCpc;
                  return (
                    <tr key={idx} className="hover:bg-[var(--hover)] transition-colors">
                      <td className="py-2.5 px-3 font-sans max-w-sm truncate font-medium text-[var(--text-primary)]">
                        {c.campaignName}
                      </td>
                      <td className="py-2.5 px-2 text-center">
                        <AdStatusBadge status={c.effectiveStatus || c.status} size="xs" />
                      </td>
                      <td className="py-2.5 px-2 text-right font-bold text-[var(--text-primary)]">
                        ₹{Math.round(cSpend || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-2 text-right text-[var(--text-secondary)]">
                        {Number(c.impressions || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-2 text-right text-[var(--text-secondary)]">
                        {Number(c.clicks || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-2 text-right text-[var(--text-muted)]">
                        {cCpc ? `₹${Number(cCpc).toFixed(2)}` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-bold text-emerald-600 dark:text-emerald-400">
                        {c.purchases || 0}
                      </td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-[var(--text-primary)]">
                        {cRoas == null ? '—' : `${cRoas.toFixed(2)}×`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalCampaignPages > 1 && (
            <div className="p-3 bg-[var(--surface-subtle)] border-t border-[var(--border)] flex items-center justify-between text-xs font-mono">
              <span className="text-[var(--text-muted)]">
                Page {campaignCurrentPage} of {totalCampaignPages} ({filteredCampaigns.length} campaigns)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setCampaignCurrentPage(p => Math.max(1, p - 1))}
                  disabled={campaignCurrentPage === 1}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <button
                  onClick={() => setCampaignCurrentPage(p => Math.min(totalCampaignPages, p + 1))}
                  disabled={campaignCurrentPage === totalCampaignPages}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 7. Metric Explainer Modal */}
      {selectedMetricForExplainer && (
        <MetricExplainerModal
          metricId={selectedMetricForExplainer}
          onClose={() => setSelectedMetricForExplainer(null)}
          kpis={{ ...kpis, landingPageViews }}
          includeGst={includeGst}
        />
      )}
    </div>
  );
}

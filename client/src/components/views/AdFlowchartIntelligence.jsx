import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  DollarSign,
  TrendingUp,
  ShoppingBag,
  Target,
  MousePointerClick,
  Eye,
  Layers,
  Sparkles,
  GitFork,
  ArrowDown,
  Compass,
  Zap,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  Minimize2,
  Radio,
  Video,
  Percent,
  ChevronDown,
  ChevronRight,
  Move
} from 'lucide-react';
import { buildAdMetrics } from '../../utils/adEconomics';

const COLORS = {
  emerald: 'border-emerald-500 text-emerald-500 bg-emerald-500/10',
  blue: 'border-blue-500 text-blue-500 bg-blue-500/10',
  amber: 'border-amber-500 text-amber-500 bg-amber-500/10',
  indigo: 'border-indigo-500 text-indigo-500 bg-indigo-500/10',
  purple: 'border-purple-500 text-purple-500 bg-purple-500/10'
};

/**
 * AdFlowchartIntelligence Component
 * 
 * Interactive Infinite Canvas Progressive-Disclosure Tree
 * 
 * Features:
 * - Free drag-to-pan navigation across the infinite canvas
 * - Mouse Wheel Zoom: Ctrl + Wheel or Trackpad Pinch smoothly zooms between 40% and 180%
 * - Zero-truncation policy: Each node card has comfortable width (350px-380px) with overflow-hidden
 *   and responsive text wrapping so no text or metric ever bleeds out of the box
 * - Expansion Controls: Maximize Flowchart Canvas (100% modal width) + Toggle Creative Preview
 * - Click any node to expand/collapse its direct children downwards with connecting tree lines
 * - Option A: Multi-branch exploration (keep multiple branches open simultaneously)
 * - Quick toolbar actions: Expand All, Collapse to Root, Zoom In/Out, Reset
 * - Dual Scope: Entire Product Portfolio ({N} Ads) vs Single Creative
 */
export default function AdFlowchartIntelligence({ 
  ad = null, 
  product = null, 
  includeGst = true,
  scope = 'ad', // 'product' | 'ad'
  onToggleScope = null,
  isFullscreen = false,
  onToggleFullscreen = null,
  showPreview = true,
  onTogglePreview = null,
  fullscreenActivePopup = null,
  onOpenFullscreenPopup = null
}) {
  const [zoomLevel, setZoomLevel] = useState(1);
  const [selectedNodeId, setSelectedNodeId] = useState('root_spend');
  // Initially expand root_spend so its 5 primary parent branches are visible
  const [expandedNodeIds, setExpandedNodeIds] = useState(new Set(['root_spend']));

  // Drag-to-Pan State
  const scrollContainerRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });

  // Center or redirect focus to a specific node (Google Maps style)
  const centerOnNode = (nodeId, smooth = true) => {
    if (!scrollContainerRef.current) return;
    const container = scrollContainerRef.current;
    const targetElement = nodeId 
      ? container.querySelector(`[data-node-id="${nodeId}"]`)
      : container.querySelector('[data-node-id="root_spend"]');

    if (!targetElement) return;

    const containerRect = container.getBoundingClientRect();
    const elemRect = targetElement.getBoundingClientRect();

    // Upper-center focal point: card centered horizontally, ~20% from top of canvas
    const currentScrollLeft = container.scrollLeft;
    const currentScrollTop = container.scrollTop;

    const targetLeft = currentScrollLeft + (elemRect.left + elemRect.width / 2) - (containerRect.left + containerRect.width / 2);
    const targetTop = currentScrollTop + (elemRect.top - containerRect.top) - (containerRect.height * 0.20);

    container.scrollTo({
      left: Math.max(0, targetLeft),
      top: Math.max(0, targetTop),
      behavior: smooth ? 'smooth' : 'auto'
    });
  };

  // Center scroll horizontally on mount and whenever ad/scope changes
  useEffect(() => {
    const timer = setTimeout(() => {
      centerOnNode('root_spend', false);
    }, 100);
    return () => clearTimeout(timer);
  }, [ad?.id, ad?.adId, scope]);

  // Handle Drag-to-Pan on Canvas
  const handleMouseDown = (e) => {
    // Prevent dragging when clicking interactive buttons or cards
    if (e.target.closest('button') || e.target.closest('[data-interactive="true"]')) return;
    setIsDragging(true);
    setDragStart({
      x: e.clientX,
      y: e.clientY,
      scrollLeft: scrollContainerRef.current?.scrollLeft || 0,
      scrollTop: scrollContainerRef.current?.scrollTop || 0
    });
  };

  const handleMouseMove = (e) => {
    if (!isDragging || !scrollContainerRef.current) return;
    e.preventDefault();
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    scrollContainerRef.current.scrollLeft = dragStart.scrollLeft - dx;
    scrollContainerRef.current.scrollTop = dragStart.scrollTop - dy;
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Damped, silky-smooth mouse wheel & trackpad zoom (No more hyper-sensitive 40% spikes)
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleWheel = (e) => {
      // Zoom if Ctrl/Meta is pressed or if trackpad pinch gesture is performed
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        // Calibrated smooth micro-damping: clamp micro-delta between -0.02 and +0.02
        const rawDelta = -e.deltaY * 0.0006;
        const clampedDelta = Math.max(-0.02, Math.min(0.02, rawDelta));
        setZoomLevel(prev => {
          const next = Number((prev + clampedDelta).toFixed(3));
          return Math.max(0.7, Math.min(1.5, next));
        });
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, []);

  const rawMetrics = useMemo(() => ad && {
    isProductAggregate: scope === 'product' || Boolean(ad.isProductAggregate),
    ...buildAdMetrics(ad, { includeGst, deliveryRate: product?.driverDeliveryRate ?? null })
  }, [ad, product, includeGst, scope]);

  // Every node is a figure Meta reported or an estimate named as one; nothing is filled in from benchmarks.
  const treeData = useMemo(() => {
    if (!rawMetrics) return null;
    const m = rawMetrics;
    const shown = (value, format = v => v.toLocaleString('en-IN')) => (value == null ? 'Not Available' : format(value));
    const rupees = value => shown(value, v => `₹${v.toLocaleString('en-IN', { maximumFractionDigits: v < 100 ? 2 : 0 })}`);
    const times = value => shown(value, v => `${v.toFixed(2)}×`);
    const pct = value => shown(value, v => `${v}%`);
    const node = (id, label, value, unit, subtext, provenance, formula, icon, color, children = []) => ({
      id, label, value, unit: value === 'Not Available' ? null : unit, subtext, provenance, formula, icon, colorClass: COLORS[color], children
    });
    const adCount = ad.totalAdsCount || product?.ads?.length || 0;

    return {
      ...node('root_spend', m.isProductAggregate ? 'Product Ad Spend' : 'Ad Spend', rupees(m.spend), includeGst ? 'incl. 18% GST' : 'before GST',
        m.isProductAggregate ? `Total of ${adCount} ${adCount === 1 ? 'ad' : 'ads'}` : 'What this ad cost',
        'Meta', includeGst ? 'Meta spend before GST × 1.18' : 'Meta spend before GST', DollarSign, 'emerald'),
      isRoot: true,
      children: [
        node('branch_reach', 'Impressions', shown(m.impressions), 'views', `${rupees(m.cpm)} per 1,000 impressions`,
          'Meta', 'Times the ad was shown', Eye, 'blue', [
            node('reach_cpm', 'Cost per 1,000 Impressions', rupees(m.cpm), 'CPM', 'How expensive it is to be seen', 'Meta', 'Spend ÷ impressions × 1,000', Radio, 'blue')
          ]),
        ...(m.videoViews ? [node('branch_video', 'Video Plays', shown(m.videoViews), 'plays', `${pct(m.videoRate)} of impressions`,
          'Meta', 'Video plays ÷ impressions × 100', Video, 'amber')] : []),
        node('branch_clicks', 'Ad Clicks', shown(m.clicks), 'all clicks', `${pct(m.ctr)} CTR • ${rupees(m.cpc)} per click`,
          'Meta', 'Every click on the ad, not only clicks to your store', MousePointerClick, 'indigo', [
            node('clicks_ctr', 'Click-Through Rate', pct(m.ctr), 'CTR', 'Share of impressions that were clicked', 'Meta', 'Clicks ÷ impressions × 100', Percent, 'indigo'),
            node('clicks_cpc', 'Cost per Click', rupees(m.cpc), 'CPC', 'Average cost of one click', 'Meta', 'Spend ÷ clicks', DollarSign, 'indigo')
          ]),
        node('branch_sales', 'Purchases', shown(m.purchases), 'reported by Meta', `${rupees(m.costPerPurchase)} per purchase`,
          'Meta', 'Purchases Meta matched to this ad', ShoppingBag, 'emerald', [
            node('sales_rate', 'Clicks That Became Purchases', pct(m.clickToPurchase), null, 'Low values can mean a weak offer or product page', 'Meta', 'Purchases ÷ clicks × 100', Target, 'purple'),
            node('sales_value', 'Estimated Order Value', rupees(m.estimatedSales), 'placed', m.orderValue == null ? 'No purchases to value' : `Uses your average order of ${rupees(m.orderValue)}`,
              'Estimate', 'Meta purchases × your average order value', DollarSign, 'purple', [
                node('sales_roas', 'Estimated ROAS', times(m.estimatedRoas), 'placed', 'Before returns and product costs', 'Estimate', 'Estimated order value ÷ spend', TrendingUp, 'emerald', [
                  node('sales_delivered_roas', 'Projected Delivered ROAS', times(m.projectedDeliveredRoas), 'after returns',
                    m.deliveryRate == null ? 'Needs delivery history for this product' : `Assumes ${m.deliveryRate}% of orders are delivered`,
                    'Estimate', 'Estimated ROAS × delivery rate', Sparkles, 'emerald')
                ])
              ])
          ])
      ]
    };
  }, [rawMetrics, ad, product, includeGst]);

  // Collect all expandable node IDs
  const allExpandableIds = useMemo(() => {
    const ids = new Set();
    const traverse = (node) => {
      if (!node) return;
      if (node.children && node.children.length > 0) {
        ids.add(node.id);
        node.children.forEach(traverse);
      }
    };
    if (treeData) traverse(treeData);
    return ids;
  }, [treeData]);

  // Toggle single node expansion with Google Maps-style focal redirection
  const handleToggleNode = (nodeId) => {
    setSelectedNodeId(nodeId);
    setExpandedNodeIds(prev => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });

    // Google Maps-style redirection: smoothly frame tapped card into focal upper-center view
    setTimeout(() => {
      centerOnNode(nodeId, true);
    }, 70);
  };

  // Expand All Nodes and recenter
  const handleExpandAll = () => {
    setExpandedNodeIds(new Set(allExpandableIds));
    setTimeout(() => {
      centerOnNode('root_spend', true);
    }, 100);
  };

  // Collapse to Root and recenter
  const handleCollapseToRoot = () => {
    setExpandedNodeIds(new Set(['root_spend']));
    setTimeout(() => {
      centerOnNode('root_spend', true);
    }, 80);
  };

  // Selected Node Details for Sticky Footer
  const activeSelectedNode = useMemo(() => {
    if (!treeData) return null;
    let found = null;
    const find = (node) => {
      if (!node || found) return;
      if (node.id === selectedNodeId) {
        found = node;
        return;
      }
      if (node.children) node.children.forEach(find);
    };
    find(treeData);
    return found || treeData;
  }, [treeData, selectedNodeId]);

  if (!ad || !rawMetrics || !treeData) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-[var(--surface)]">
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20 mb-3">
          <GitFork className="w-6 h-6 animate-pulse" />
        </div>
        <h4 className="text-sm font-bold text-[var(--text-primary)]">
          Flowchart Intelligence Ready
        </h4>
        <p className="text-xs text-[var(--text-muted)] max-w-xs mt-1 font-mono">
          Select an ad on the left or switch to Entire Product mode to explore the progressive-disclosure metric tree.
        </p>
      </div>
    );
  }

  // Recursive Tree Node Renderer with Zero Truncation & Zero Bleed
  const renderTreeNode = (node, depth = 0) => {
    if (!node) return null;

    const hasChildren = node.children && node.children.length > 0;
    const isExpanded = expandedNodeIds.has(node.id);
    const isSelected = selectedNodeId === node.id;
    const Icon = node.icon || Zap;

    return (
      <div key={node.id} className="flex flex-col items-center shrink-0">
        {/* Un-cropped High-Legibility Card (w-[350px] sm:w-[380px] with overflow-hidden) */}
        <div
          data-interactive="true"
          data-node-id={node.id}
          onClick={() => handleToggleNode(node.id)}
          className={`w-[340px] sm:w-[380px] p-4 rounded-2xl border transition-all cursor-pointer select-none active:scale-[0.99] shadow-sm relative flex flex-col justify-between shrink-0 overflow-hidden ${
            isSelected 
              ? 'ring-2 ring-emerald-500 bg-[var(--surface)] border-emerald-500 shadow-lg z-20' 
              : 'bg-[var(--surface)] hover:bg-[var(--surface-subtle)] border-[var(--border)] z-10'
          } ${node.isRoot ? 'ring-2 ring-emerald-500/80 shadow-xl' : ''}`}
        >
          {/* Top Label & Provenance Badge */}
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${node.colorClass}`}>
                <Icon className="w-4 h-4" />
              </div>
              <span className="text-xs font-mono font-bold text-[var(--text-primary)] uppercase tracking-wider leading-snug break-words">
                {node.label}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className={`px-2 py-0.5 rounded text-[8.5px] font-mono font-bold whitespace-nowrap ${
                node.provenance === 'Meta'
                  ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20'
                  : 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border border-zinc-500/20'
              }`}>
                {node.provenance}
              </span>

              {/* Expansion Counter Badge */}
              {hasChildren ? (
                <span className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold flex items-center gap-1 transition whitespace-nowrap ${
                  isExpanded 
                    ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30' 
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]'
                }`}>
                  {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  <span>{node.children.length}</span>
                </span>
              ) : (
                <span className="px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-zinc-500/10 text-zinc-500 border border-zinc-500/20">
                  Leaf
                </span>
              )}
            </div>
          </div>

          {/* Primary Metric Value Display - Zero Bleed */}
          <div className="flex items-baseline gap-2 my-1 flex-wrap">
            <span className={`${
              String(node.value).length > 15 ? 'text-lg sm:text-xl break-words' : 'text-xl sm:text-2xl whitespace-nowrap'
            } font-mono font-black text-[var(--text-primary)] tracking-tight`}>
              {node.value}
            </span>
            {node.unit && (
              <span className="text-xs font-mono font-bold text-[var(--text-muted)] whitespace-nowrap">
                {node.unit}
              </span>
            )}
          </div>

          {/* Business Subtext - Fully Legible, No Truncation */}
          {node.subtext && (
            <div className="text-[11px] font-mono text-[var(--text-secondary)] leading-relaxed mt-1 break-words">
              {node.subtext}
            </div>
          )}

          {/* Bottom Interactive Status Bar */}
          <div className="mt-3 pt-2 border-t border-[var(--border)]/70 flex items-center justify-between text-[9.5px] font-mono text-[var(--text-muted)] gap-2">
            <span>{node.formula}</span>
            {hasChildren && (
              <span className={`font-bold whitespace-nowrap shrink-0 ${isExpanded ? 'text-emerald-600 dark:text-emerald-400' : 'text-purple-600 dark:text-purple-400'}`}>
                {isExpanded ? '▼ Collapse' : `▶ Expand (${node.children.length})`}
              </span>
            )}
          </div>
        </div>

        {/* Children Sub-Tree (Radiates Downward with Branching Connectors) */}
        {hasChildren && isExpanded && (
          <div className="flex flex-col items-center mt-3 animate-fadeIn">
            {/* Vertical Connector Line from Parent */}
            <div className="w-0.5 h-6 bg-gradient-to-b from-emerald-500 to-emerald-500/40"></div>
            <div className="w-5 h-5 rounded-full bg-[var(--surface)] border border-emerald-500/50 flex items-center justify-center shadow-xs">
              <ArrowDown className="w-3 h-3 text-emerald-500 animate-pulse" />
            </div>
            <div className="w-0.5 h-6 bg-gradient-to-b from-emerald-500/40 to-emerald-500"></div>

            {/* Horizontal Sibling Distributor Bar (if multiple children) */}
            {node.children.length > 1 && (
              <div className="h-0.5 bg-gradient-to-r from-transparent via-emerald-500/60 to-transparent w-full my-1"></div>
            )}

            {/* Sibling Branches Row (min-w-max with generous gap, freely scrollable/draggable) */}
            <div className="flex flex-row items-start justify-center gap-6 sm:gap-8 pt-2 min-w-max">
              {node.children.map(child => renderTreeNode(child, depth + 1))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col bg-[var(--surface)] overflow-hidden select-none">
      {/* 1. Header Toolbar with Mode Switcher, Canvas Enlargement & Global Actions */}
      <div className="p-3 sm:px-4 border-b border-[var(--border)] bg-[var(--surface)] flex flex-col gap-2.5 shrink-0">
        
        {/* Row 1: Mode Switcher, Window Maximizer & Scope */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20 shrink-0">
              <GitFork className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h4 className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
                  Interactive Branching Canvas
                </h4>
                <span className="px-1.5 py-0.2 rounded text-[8.5px] font-mono font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                  {isFullscreen ? '100% Width' : 'Drag & Pan'}
                </span>
              </div>
              <span className="text-[10px] font-mono text-[var(--text-muted)] block truncate max-w-[260px]">
                {rawMetrics.isProductAggregate 
                  ? `Product Aggregate (${ad.totalAdsCount || product?.ads?.length || 0} Creatives Total)` 
                  : (ad.adName || 'Single Creative')}
              </span>
            </div>
          </div>

          {/* Right Header Action Group: Window Expansion + Scope Switcher */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {/* Modern Preview Pill Toggle (When in Normal 3-Column Mode) */}
            {onTogglePreview && !isFullscreen && (
              <button
                onClick={onTogglePreview}
                className={`btn-tactile px-2.5 py-1 rounded-xl border text-[10px] font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  showPreview 
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' 
                    : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-primary)]'
                }`}
                title={showPreview ? "Collapse creative preview pane" : "Expand creative preview pane"}
              >
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Preview</span>
                <span className={`w-2 h-2 rounded-full transition ${showPreview ? 'bg-emerald-500 shadow-xs' : 'bg-zinc-400'}`}></span>
              </button>
            )}

            {/* Full Width Canvas Toggle */}
            {onToggleFullscreen && (
              <button
                onClick={onToggleFullscreen}
                className={`btn-tactile px-2.5 py-1 rounded-lg border transition cursor-pointer flex items-center gap-1.5 text-[10px] font-mono font-bold ${
                  isFullscreen 
                    ? 'bg-purple-600 text-white border-purple-500 shadow-2xs' 
                    : 'bg-[var(--surface-subtle)] hover:bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border)]'
                }`}
                title={isFullscreen ? "Restore sidebar & preview" : "Expand flowchart across entire workbench (100% width)"}
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5 text-[var(--brand-primary)]" />}
                <span>{isFullscreen ? 'Restore' : 'Expand Canvas'}</span>
              </button>
            )}

            {/* Scope Segmented Control (Product vs Single Ad) */}
            {onToggleScope && (
              <div className="flex items-center bg-[var(--surface-subtle)] p-0.5 rounded-xl border border-[var(--border)] text-[10px] font-mono font-bold">
                <button
                  onClick={() => onToggleScope('product')}
                  className={`btn-tactile px-2 py-1 rounded-lg transition active:scale-[0.98] cursor-pointer flex items-center gap-1 ${
                    scope === 'product'
                      ? 'bg-[var(--brand-primary)] text-white shadow-2xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                  title="View Entire Product Flowchart"
                >
                  <Layers className="w-3 h-3" />
                  <span className="hidden sm:inline">Entire Product</span>
                  <span className="sm:hidden">Product</span>
                  <span>({product?.ads?.length || ad.totalAdsCount || 0})</span>
                </button>

                <button
                  onClick={() => onToggleScope('ad')}
                  className={`btn-tactile px-2 py-1 rounded-lg transition active:scale-[0.98] cursor-pointer flex items-center gap-1 ${
                    scope === 'ad'
                      ? 'bg-purple-600 text-white shadow-2xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                  title="View Selected Creative Flowchart"
                >
                  <Target className="w-3 h-3" />
                  <span className="hidden sm:inline">Selected Ad</span>
                  <span className="sm:hidden">Ad</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Tree Expand/Collapse Controls, Recenter & Mouse Wheel Zoom */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border)]/50">
          {/* Tree Navigation Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={handleExpandAll}
              className="btn-tactile px-2.5 py-1 rounded-lg text-[9.5px] font-mono font-bold bg-[var(--surface-subtle)] hover:bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)] transition active:scale-[0.98] cursor-pointer flex items-center gap-1"
              title="Expand All Branches Simultaneously"
            >
              <Maximize2 className="w-3 h-3 text-emerald-500" />
              <span>Expand All</span>
            </button>

            <button
              onClick={handleCollapseToRoot}
              className="btn-tactile px-2.5 py-1 rounded-lg text-[9.5px] font-mono font-bold bg-[var(--surface-subtle)] hover:bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)] transition active:scale-[0.98] cursor-pointer flex items-center gap-1"
              title="Collapse to Root Ad Spend"
            >
              <Minimize2 className="w-3 h-3 text-purple-500" />
              <span>Collapse to Root</span>
            </button>

            {/* Recenter Flowchart View Button */}
            <button
              onClick={() => {
                setZoomLevel(1);
                centerOnNode('root_spend', true);
              }}
              className="btn-tactile px-2.5 py-1 rounded-lg text-[9.5px] font-mono font-bold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 transition active:scale-[0.98] cursor-pointer flex items-center gap-1"
              title="Recenter Camera on Root Spend"
            >
              <Compass className="w-3 h-3" />
              <span>Recenter</span>
            </button>

            {/* Canvas Mouse & Navigation Hint Pill */}
            <span className="hidden xl:flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--surface-subtle)]/70 text-[9px] font-mono text-[var(--text-muted)] border border-[var(--border)]/60">
              <Move className="w-2.5 h-2.5 text-emerald-500" />
              <span>Drag to Pan • Tap to Focus • Ctrl + Wheel to Zoom</span>
            </span>
          </div>

          {/* Zoom Controls (Calibrated 70% to 150%) */}
          <div className="flex items-center gap-0.5 bg-[var(--surface-subtle)] p-0.5 rounded-lg border border-[var(--border)]">
            <button
              onClick={() => setZoomLevel(z => Math.max(0.7, Number((z - 0.1).toFixed(1))))}
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              title="Zoom Out (or Ctrl + Scroll Down)"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="text-[9px] font-mono font-bold px-1.5 text-[var(--text-secondary)] select-none">
              {Math.round(zoomLevel * 100)}%
            </span>
            <button
              onClick={() => setZoomLevel(z => Math.min(1.5, Number((z + 0.1).toFixed(1))))}
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              title="Zoom In (or Ctrl + Scroll Up)"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
            <button
              onClick={() => {
                setZoomLevel(1);
                centerOnNode('root_spend', true);
              }}
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              title="Reset Zoom to 100% & Recenter"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Drag-to-Pan Infinite Canvas with Mouse Wheel Zoom */}
      <div 
        ref={scrollContainerRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className={`flex-1 overflow-auto p-8 sm:p-12 bg-[radial-gradient(#27272a_1.2px,transparent_1.2px)] [background-size:20px_20px] scrollbar-thin ${
          isDragging ? 'cursor-grabbing select-none' : 'cursor-grab'
        }`}
      >
        <div 
          className="min-w-max flex flex-col items-center transition-transform duration-150 origin-top"
          style={{ transform: `scale(${zoomLevel})` }}
        >
          {renderTreeNode(treeData)}
        </div>
      </div>

      {/* 3. Sticky Bottom Metric Transparency & Lineage Inspector */}
      {activeSelectedNode && (
        <div className="p-2.5 px-4 border-t border-[var(--border)] bg-[var(--surface-subtle)]/90 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10px] font-mono text-[var(--text-muted)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0"></span>
            <span className="truncate">
              Selected Metric: <strong className="text-[var(--text-primary)]">{activeSelectedNode.label}</strong> ({activeSelectedNode.value})
            </span>
          </div>

          <div className="flex items-center gap-3 text-[9.5px] truncate">
            {activeSelectedNode.formula && (
              <span className="text-[var(--text-secondary)] truncate">
                Formula: <strong className="text-[var(--text-primary)] font-mono">{activeSelectedNode.formula}</strong>
              </span>
            )}
            <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
              {activeSelectedNode.provenance === 'Meta' ? 'Reported by Meta' : 'Estimate'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect, useRef } from 'react';
import { 
  Eye, 
  Sparkles, 
  MousePointerClick, 
  Globe, 
  ShoppingCart, 
  CreditCard, 
  ShoppingBag, 
  CheckCircle2, 
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Play,
  Pause,
  RotateCcw,
  Zap,
  TrendingDown,
  Filter,
  ArrowDown,
  Info
} from 'lucide-react';

export default function CustomerJourneyFunnel({ funnelJourney, kpis = {}, includeGst = true, onOpenExplainer }) {
  const [isAnimationRunning, setIsAnimationRunning] = useState(true);
  const [selectedTierId, setSelectedTierId] = useState('clicks');
  const [showStoryMode, setShowStoryMode] = useState(false);
  const canvasRef = useRef(null);
  const animationFrameRef = useRef(null);

  // Canonical stages data from backend intelligenceReadService (never substitute hardcoded brand numbers for 0)
  const stages = funnelJourney?.stages ?? {
    impressions: kpis.impressions,
    thumbstops: kpis.thumbstops,
    clicks: kpis.clicks,
    landingPageViews: kpis.landingPageViews,
    addToCarts: kpis.addToCarts,
    checkoutsInitiated: kpis.checkoutsInitiated,
    purchases: kpis.shopifyOrders ?? kpis.purchases,
    deliveredOrders: kpis.deliveredOrders,
    returnedOrders: kpis.returnedOrders
  };

  const costs = funnelJourney?.costs || {};
  const rates = funnelJourney?.rates || {};
  const leakages = funnelJourney?.leakages || {};
  const multipliers = funnelJourney?.reverseMultipliers || {};
  const purchaseSource = funnelJourney?.purchaseSource;
  const purchaseLabel = purchaseSource === 'meta' ? 'Meta Purchases' : 'Shopify Orders';
  const purchaseUnit = purchaseSource === 'meta' ? 'Meta-attributed purchase' : 'Shopify order';
  const purchaseCostLabel = purchaseSource === 'meta' ? 'Cost per Meta Purchase' : 'Ad Spend per Shopify Order';

  // Monetary formatting helper
  const fmtCurrency = (val) => {
    if (val == null || !Number.isFinite(Number(val))) return 'Not Available';
    return `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const fmtInt = (val) => {
    if (val == null || !Number.isFinite(Number(val))) return 'Not Available';
    return Number(val).toLocaleString('en-IN');
  };

  const stageMetric = (volume, value) => volume > 0 ? value ?? null : null;
  const audienceLoss = (before, after) => before != null && after != null ? Math.max(0, before - after) : null;
  const cpm = stageMetric(stages.impressions, includeGst ? costs.cpm ?? kpis.cpm : costs.baseCpm ?? kpis.baseCpm);
  const costPerHook = stageMetric(stages.thumbstops, includeGst ? costs.costPerHook : costs.baseCostPerHook);
  const cpc = stageMetric(stages.clicks, includeGst ? costs.cpc ?? kpis.cpc : costs.baseCpc ?? kpis.baseCpc);
  const costPerLpv = stageMetric(stages.landingPageViews, includeGst ? costs.costPerLpv : costs.baseCostPerLpv);
  const costPerAtc = stageMetric(stages.addToCarts, includeGst ? costs.costPerAtc : costs.baseCostPerAtc);
  const costPerCheckout = stageMetric(stages.checkoutsInitiated, includeGst ? costs.costPerCheckout : costs.baseCostPerCheckout);
  const cpp = stageMetric(stages.purchases, includeGst ? costs.cpp ?? kpis.calculatedCpp : costs.baseCpp ?? kpis.baseCpp);

  // The 7 canonical filtration tiers (Top to Bottom)
  const funnelTiers = [
    {
      id: 'impressions',
      tierNumber: 1,
      title: 'Ad Impressions',
      subTitle: 'Market Awareness & Total Reach',
      icon: Eye,
      volume: stages.impressions,
      unitCostLabel: 'Auction CPM',
      unitCost: fmtCurrency(cpm),
      unitCostSuffix: 'per 1,000 views',
      dropOffLabel: 'Scrolled Past Ad',
      dropOffPct: stageMetric(stages.impressions, leakages.scrollPastDropPct),
      lostCount: null,
      conversionLabel: 'Thumbstop Hook Rate',
      conversionRate: stageMetric(stages.impressions, rates.thumbstopRate),
      health: 'healthy',
      diagnosticHeadline: 'Auction Reach & Visual Saturation',
      explanation: 'Total number of times your video ad appeared in Instagram & Facebook feeds, reels, and stories.',
      metricKey: 'cpm_ctr'
    },
    {
      id: 'thumbstops',
      tierNumber: 2,
      title: 'Meta Video Views',
      subTitle: 'Reported video activity',
      icon: Sparkles,
      volume: stages.thumbstops,
      unitCostLabel: 'Cost per Video View',
      unitCost: fmtCurrency(costPerHook),
      unitCostSuffix: 'per video view',
      dropOffLabel: 'Watched But Did Not Click',
      dropOffPct: null,
      lostCount: null,
      conversionLabel: 'Click-Through Rate',
      conversionRate: stageMetric(stages.impressions, rates.outboundCtr),
      health: 'moderate',
      diagnosticHeadline: 'Creative Engagement vs. Call to Action',
      explanation: 'Video views reported by Meta for the selected ads.',
      metricKey: 'cpm_ctr'
    },
    {
      id: 'clicks',
      tierNumber: 3,
      title: 'Meta Ad Clicks',
      subTitle: 'Reported ad engagement',
      icon: MousePointerClick,
      volume: stages.clicks,
      unitCostLabel: 'Cost per Click (CPC)',
      unitCost: fmtCurrency(cpc),
      unitCostSuffix: 'per reported click',
      dropOffLabel: 'Bounced on Page Load',
      dropOffPct: stageMetric(stages.clicks, leakages.siteBounceDropPct),
      lostCount: audienceLoss(stages.clicks, stages.landingPageViews),
      conversionLabel: 'Site Load Rate',
      conversionRate: stageMetric(stages.clicks, rates.siteLoadRetentionRate),
      health: 'healthy',
      diagnosticHeadline: 'Storefront Connection & Mobile Speed',
      explanation: 'Clicks reported by Meta can include interactions within the ad.',
      metricKey: 'ad_spend_pct'
    },
    {
      id: 'landingPageViews',
      tierNumber: 4,
      title: 'Product Page Visitors',
      subTitle: 'Active Storefront Browsers',
      icon: Globe,
      volume: stages.landingPageViews,
      unitCostLabel: 'Cost per Visitor (LPV)',
      unitCost: fmtCurrency(costPerLpv),
      unitCostSuffix: 'per verified visitor',
      dropOffLabel: 'Window Shoppers (No Cart)',
      dropOffPct: stageMetric(stages.landingPageViews, leakages.windowShoppingDropPct),
      lostCount: audienceLoss(stages.landingPageViews, stages.addToCarts),
      conversionLabel: 'Add-to-Cart Rate',
      conversionRate: stageMetric(stages.landingPageViews, rates.lpvToAtcRate),
      health: 'critical',
      diagnosticHeadline: 'Storefront Visits',
      explanation: 'Observed product page visits require storefront event data.',
      metricKey: 'cpp_vs_aov'
    },
    {
      id: 'addToCarts',
      tierNumber: 5,
      title: 'Added to Bag',
      subTitle: 'High Purchase Intent',
      icon: ShoppingCart,
      volume: stages.addToCarts,
      unitCostLabel: 'Cost per Cart Add',
      unitCost: fmtCurrency(costPerAtc),
      unitCostSuffix: 'per bag addition',
      dropOffLabel: 'Pre-Checkout Hesitation',
      dropOffPct: stageMetric(stages.addToCarts, leakages.preCheckoutDropPct),
      lostCount: audienceLoss(stages.addToCarts, stages.checkoutsInitiated),
      conversionLabel: 'Cart-to-Checkout Rate',
      conversionRate: stageMetric(stages.addToCarts, rates.atcToCheckoutRate),
      health: 'moderate',
      diagnosticHeadline: 'Cart Drawer & Basket Intent',
      explanation: 'Shoppers who picked their variant/quantity and placed the item into their bag.',
      metricKey: 'cpp_vs_aov'
    },
    {
      id: 'checkoutsInitiated',
      tierNumber: 6,
      title: 'Started Checkout',
      subTitle: 'Payment & Address Doorstep',
      icon: CreditCard,
      volume: stages.checkoutsInitiated,
      unitCostLabel: 'Cost per Checkout',
      unitCost: fmtCurrency(costPerCheckout),
      unitCostSuffix: 'per started checkout',
      dropOffLabel: 'Checkout Abandonment',
      dropOffPct: stageMetric(stages.checkoutsInitiated, leakages.checkoutAbandonmentDropPct),
      lostCount: audienceLoss(stages.checkoutsInitiated, stages.purchases),
      conversionLabel: 'Checkout Completion Rate',
      conversionRate: stageMetric(stages.checkoutsInitiated, rates.checkoutToPurchaseRate),
      health: 'moderate',
      diagnosticHeadline: 'Checkout & Payment Step',
      explanation: 'Shoppers who typed in their delivery address, mobile number, and reached payment options.',
      metricKey: 'cpp_vs_aov'
    },
    {
      id: 'purchases',
      tierNumber: 7,
      title: purchaseSource ? purchaseLabel : 'Purchases',
      subTitle: purchaseSource === 'meta' ? 'Reported by Meta attribution' : 'Orders placed on Shopify',
      icon: ShoppingBag,
      volume: stages.purchases,
      unitCostLabel: purchaseCostLabel,
      unitCost: fmtCurrency(cpp),
      unitCostSuffix: `per ${purchaseUnit}`,
      dropOffLabel: 'COD Return / RTO Risk',
      dropOffPct: stageMetric(stages.purchases, leakages.rtoLossDropPct),
      lostCount: stages.returnedOrders ?? null,
      conversionLabel: 'Fulfillment Delivery Rate',
      conversionRate: stageMetric(stages.purchases, rates.deliverySuccessRate),
      health: 'healthy',
      diagnosticHeadline: 'Realized Revenue & Completed Orders',
      explanation: purchaseSource === 'meta'
        ? 'Purchases attributed by Meta for the selected ads.'
        : 'Shopify orders and available fulfillment outcomes for the selected period.',
      metricKey: 'delivered_roas'
    }
  ];

  // -------------------------------------------------------------
  // HTML5 Canvas Crowd Particle Filtration Animation
  // -------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = canvas.parentElement.clientWidth || 360;
    let height = canvas.parentElement.clientHeight || 580;
    canvas.width = width;
    canvas.height = height;

    const handleResize = () => {
      if (!canvas || !canvas.parentElement) return;
      width = canvas.parentElement.clientWidth || 360;
      height = canvas.parentElement.clientHeight || 580;
      canvas.width = width;
      canvas.height = height;
    };

    window.addEventListener('resize', handleResize);

    // Particle pool definition
    const maxParticles = 65;
    const particles = [];

    // Helper to calculate funnel width at any vertical y position
    // Funnel shape: Top mouth (width * 0.90) tapering to bottom spout (width * 0.22)
    const getFunnelWidthAtY = (y) => {
      const progress = Math.min(1, Math.max(0, y / (height * 0.85)));
      const topWidth = width * 0.88;
      const bottomWidth = width * 0.22;
      return topWidth - (topWidth - bottomWidth) * progress;
    };

    const createParticle = () => {
      const topW = width * 0.84;
      const spawnX = (width / 2) - (topW / 2) + Math.random() * topW;
      return {
        x: spawnX,
        y: Math.random() * -40,
        vx: (Math.random() - 0.5) * 0.4,
        vy: 1.2 + Math.random() * 1.4,
        size: 2.5 + Math.random() * 1.5,
        opacity: 0.85 + Math.random() * 0.15,
        isDroppingOut: false,
        dropVx: (Math.random() > 0.5 ? 1 : -1) * (1.2 + Math.random() * 1.5),
        dropVy: (Math.random() - 0.2) * 0.8,
        isConverted: false,
        hasBag: false,
        tierPassed: 0
      };
    };

    // Populate initial particles
    for (let i = 0; i < maxParticles; i++) {
      const p = createParticle();
      p.y = Math.random() * height * 0.8;
      particles.push(p);
    }

    const render = () => {
      if (!isAnimationRunning) {
        animationFrameRef.current = requestAnimationFrame(render);
        return;
      }

      ctx.clearRect(0, 0, width, height);

      // Draw subtle funnel boundary guide lines (LOOMA Slate / Emerald)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      
      const topY = 20;
      const spoutY = height * 0.85;
      const bottomY = height - 15;

      const topHalfW = (width * 0.88) / 2;
      const spoutHalfW = (width * 0.22) / 2;

      ctx.beginPath();
      // Left funnel slope
      ctx.moveTo((width / 2) - topHalfW, topY);
      ctx.lineTo((width / 2) - spoutHalfW, spoutY);
      ctx.lineTo((width / 2) - spoutHalfW, bottomY);
      // Right funnel slope
      ctx.moveTo((width / 2) + topHalfW, topY);
      ctx.lineTo((width / 2) + spoutHalfW, spoutY);
      ctx.lineTo((width / 2) + spoutHalfW, bottomY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Spout exit glow (Verified Orders Collector)
      const grad = ctx.createRadialGradient(width / 2, spoutY + 25, 2, width / 2, spoutY + 25, spoutHalfW + 15);
      grad.addColorStop(0, 'rgba(16, 185, 129, 0.25)');
      grad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect((width / 2) - spoutHalfW - 20, spoutY, (spoutHalfW * 2) + 40, height - spoutY);

      // Update and render particles
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (p.isDroppingOut) {
          // Drifting away and fading out (representing audience drop-off)
          p.x += p.dropVx;
          p.y += p.dropVy;
          p.opacity -= 0.025;

          if (p.opacity <= 0) {
            // Respawn at top
            Object.assign(p, createParticle());
            continue;
          }

          // Draw fading dropout particle (muted rose/slate)
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.8, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(244, 63, 94, ${p.opacity * 0.75})`;
          ctx.fill();
        } else {
          // Moving down through the funnel
          p.y += p.vy;
          p.x += p.vx;

          const currentFunnelHalfW = getFunnelWidthAtY(p.y) / 2;
          const centerX = width / 2;

          // Constrain within funnel walls
          if (p.x < centerX - currentFunnelHalfW + 4) {
            p.x = centerX - currentFunnelHalfW + 4;
            p.vx = Math.abs(p.vx);
          } else if (p.x > centerX + currentFunnelHalfW - 4) {
            p.x = centerX + currentFunnelHalfW - 4;
            p.vx = -Math.abs(p.vx);
          }

          // Random chance to drop out at key tier thresholds
          const tierY4 = height * 0.48; // Product Page to Cart threshold (biggest leak)
          if (p.y > tierY4 && p.tierPassed < 4) {
            p.tierPassed = 4;
            // 70% of particles drop out at this critical stage
            if (Math.random() < 0.65) {
              p.isDroppingOut = true;
              p.dropVx = (p.x < centerX ? -1 : 1) * (1.5 + Math.random() * 1.5);
              continue;
            }
          }

          const tierY2 = height * 0.22; // Hook to clicks threshold
          if (p.y > tierY2 && p.tierPassed < 2) {
            p.tierPassed = 2;
            if (Math.random() < 0.40) {
              p.isDroppingOut = true;
              p.dropVx = (p.x < centerX ? -1 : 1) * (1.2 + Math.random());
              continue;
            }
          }

          // Reaching the bottom spout = CONVERTED SHOPPER!
          if (p.y >= spoutY && !p.isConverted) {
            p.isConverted = true;
            p.hasBag = true;
            p.size = 4;
            p.vx = (Math.random() - 0.5) * 0.5;
            p.vy = 1.0;
          }

          // Respawn after leaving bottom
          if (p.y > height) {
            Object.assign(p, createParticle());
            continue;
          }

          // Render active funnel particle
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          
          if (p.isConverted) {
            // Converted customer glowing in LOOMA Emerald!
            ctx.fillStyle = `rgba(16, 185, 129, ${p.opacity})`;
            ctx.shadowColor = '#10B981';
            ctx.shadowBlur = 8;
            ctx.fill();
            ctx.shadowBlur = 0; // reset

            // Render miniature shopping bag icon next to shopper!
            ctx.font = '11px sans-serif';
            ctx.fillText('🛍️', p.x + 4, p.y + 4);
          } else {
            // General audience particle (Zinc / Slate with crisp contrast)
            ctx.fillStyle = `rgba(228, 228, 231, ${p.opacity * 0.85})`;
            ctx.fill();
          }
        }
      }

      animationFrameRef.current = requestAnimationFrame(render);
    };

    animationFrameRef.current = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [isAnimationRunning]);

  return (
    <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-2xs p-4 sm:p-5 space-y-4">
      
      {/* 1. Header Bar: Title, Controls, and Animation Switch */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border)] pb-3.5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 shrink-0">
            <Filter className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-extrabold text-[var(--text-primary)] tracking-tight">
                Audience Filtration Funnel
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                {fmtInt(stages.impressions)} Impressions · {fmtInt(stages.purchases)} {purchaseSource ? purchaseLabel : 'Purchases'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] font-medium mt-0.5">
              Visualizing how mass ad audiences are filtered stage-by-stage into paying customers ({includeGst ? 'Incl. 18% Statutory Ad GST' : 'Excl. GST'})
            </p>
          </div>
        </div>

        {/* Action Controls: Animation Play/Pause & Story Mode */}
        <div className="flex items-center gap-2 self-start lg:self-auto flex-wrap">
          {/* Animation Play/Pause Toggle */}
          <button
            type="button"
            onClick={() => setIsAnimationRunning(!isAnimationRunning)}
            className={`btn-tactile flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition active:scale-[0.98] cursor-pointer ${
              isAnimationRunning 
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/15'
                : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)]'
            }`}
            title={isAnimationRunning ? 'Pause funnel illustration' : 'Resume funnel illustration'}
          >
            {isAnimationRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isAnimationRunning ? 'Funnel Illustration' : 'Paused'}</span>
          </button>

          {/* Plain English Story Mode Drawer Toggle */}
          <button
            type="button"
            onClick={() => setShowStoryMode(!showStoryMode)}
            className={`btn-tactile flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition active:scale-[0.98] cursor-pointer ${
              showStoryMode 
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' 
                : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border)]'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5 text-emerald-500" />
            <span>How to Read</span>
            {showStoryMode ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {stages.landingPageViews == null && stages.addToCarts == null && stages.checkoutsInitiated == null && (
        <p className="text-xs text-[var(--text-secondary)]">
          Storefront visits, cart adds and checkout starts are unavailable for this report.
        </p>
      )}

      {/* Expandable How-To-Read Story Drawer */}
      {showStoryMode && (
        <div className="bg-[var(--surface-subtle)] p-4 rounded-xl border border-[var(--border)] text-xs text-[var(--text-secondary)] space-y-2.5 animate-fadeIn">
          <div className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
            <Info className="w-4 h-4 text-emerald-500" />
            <span>How to read the funnel</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px] leading-relaxed">
            <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] space-y-1">
              <strong className="text-[var(--text-primary)] block">1. The Funnel Principle</strong>
              <p>Thousands of people see your ads at the top mouth, but only high-intent buyers reach the bottom spout with shopping bags. Every tier is a decision gate.</p>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] space-y-1">
              <strong className="text-[var(--text-primary)] block">2. Where are you bleeding?</strong>
              <p>Drop-off data requires observed events. A stage marked Not Available has no measured value for this report.</p>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] space-y-1">
              <strong className="text-[var(--text-primary)] block">3. True Unit Cost With GST</strong>
              <p>The GST toggle adds 18% to ad spend used in the cost calculations.</p>
            </div>
          </div>
        </div>
      )}

      {/* 3. The Big Funnel & Diagnostic Tiers Dual View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
        
        {/* Left Column (5 Cols on Desktop): Visual Funnel & Live Crowd Animation */}
        <div className="lg:col-span-5 flex flex-col items-center justify-between p-4 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] relative overflow-hidden min-h-[580px]">
          
          {/* Funnel Mouth Header */}
          <div className="w-full flex items-center justify-between text-xs font-mono font-bold text-[var(--text-secondary)] pb-2 border-b border-[var(--border)] z-10">
            <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Funnel Mouth (Audience Inflow)
            </span>
            <span>{fmtInt(stages.impressions)} Total Views</span>
          </div>

          {/* HTML5 Canvas Particle Visualizer */}
          <div className="absolute inset-0 top-10 bottom-16 pointer-events-none z-0">
            <canvas ref={canvasRef} className="w-full h-full" />
          </div>

          {/* Center Funnel Visual Tiers Representation Overlay */}
          <div className="w-full space-y-3 my-auto z-10 pointer-events-auto">
            {funnelTiers.map((tier) => {
              const isSelected = selectedTierId === tier.id;

              // Proportional tier width representing funnel tapering:
              // Tier 1: 100%, Tier 2: 88%, Tier 3: 76%, Tier 4: 64%, Tier 5: 52%, Tier 6: 40%, Tier 7: 32%
              const widthPercents = [100, 88, 76, 64, 52, 40, 32];
              const tierWidth = `${widthPercents[tier.tierNumber - 1]}%`;

              return (
                <div key={tier.id} className="flex flex-col items-center">
                  <button
                    type="button"
                    onClick={() => setSelectedTierId(tier.id)}
                    style={{ width: tierWidth }}
                    className={`btn-tactile group relative py-2 px-3 rounded-xl border text-left transition-all active:scale-[0.98] cursor-pointer flex items-center justify-between ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-500/40 ring-1 ring-emerald-500/30 shadow-xs'
                        : 'bg-[var(--surface)] hover:bg-[var(--surface-raised)] border-[var(--border)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[10px] font-mono font-bold text-[var(--text-muted)] shrink-0">
                        G{tier.tierNumber}
                      </span>
                      <span className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                        {tier.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 font-mono">
                      <span className="text-xs font-black text-[var(--text-primary)]">
                        {fmtInt(tier.volume)}
                      </span>
                      {tier.dropOffPct > 0 && (
                        <span className="text-[10px] font-bold text-[var(--text-muted)]">
                          (-{tier.dropOffPct}%)
                        </span>
                      )}
                    </div>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Funnel Spout / Converted Customer Exit Footer */}
          <div className="w-full flex items-center justify-between text-xs font-mono font-bold pt-2.5 border-t border-[var(--border)] z-10 bg-[var(--surface-subtle)]/90 backdrop-blur-xs">
            <div className="flex items-center gap-2">
              <span className="text-base animate-shopper-float">🛍️</span>
              <div>
                <span className="text-emerald-600 dark:text-emerald-400 font-black block text-xs">
                  {fmtInt(stages.purchases)} {purchaseSource ? purchaseLabel : 'Purchases'}
                </span>
                <span className="text-[10px] text-[var(--text-muted)] block font-medium">
                  {fmtCurrency(cpp)} {purchaseCostLabel}
                </span>
              </div>
            </div>

            <div className="text-right">
              <span className="text-[11px] font-black text-[var(--text-primary)] block">
                {fmtCurrency(kpis.placedGmv)}
              </span>
              <span className="text-[10px] text-[var(--text-muted)] block font-medium">
                Gross Placed Revenue
              </span>
            </div>
          </div>

        </div>

        {/* Right Column (7 Cols on Desktop): Interactive Gate Diagnostics & Decision Engine */}
        <div className="lg:col-span-7 space-y-3 flex flex-col justify-between">
          
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-mono font-bold text-[var(--text-secondary)] uppercase tracking-wider">
              Filtration Gates & Decision Engine
            </span>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              Click any gate to inspect root cause & fix
            </span>
          </div>

          {/* Gates List */}
          <div className="space-y-2.5">
            {funnelTiers.map((tier) => {
              const Icon = tier.icon;
              const isSelected = selectedTierId === tier.id;

              return (
                <div
                  key={tier.id}
                  onClick={() => setSelectedTierId(tier.id)}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer relative active:scale-[0.99] ${
                    isSelected
                      ? 'bg-emerald-500/10 border-emerald-500/40 ring-1 ring-emerald-500/30 shadow-xs'
                      : 'bg-[var(--surface-subtle)] hover:bg-[var(--surface)] border-[var(--border)]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    
                    {/* Gate Title & Volume */}
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                        isSelected 
                          ? 'bg-emerald-500/20 text-emerald-500 border-emerald-500/30'
                          : 'bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border)]'
                      }`}>
                        <Icon className="w-4 h-4" />
                      </div>

                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono font-bold text-[var(--text-muted)]">
                            GATE {tier.tierNumber}
                          </span>
                          <h5 className="font-extrabold text-xs sm:text-sm text-[var(--text-primary)]">
                            {tier.title}
                          </h5>
                        </div>
                        <span className="text-[11px] text-[var(--text-secondary)] font-medium">
                          {tier.subTitle}
                        </span>
                      </div>
                    </div>

                    {/* Metrics: Volume & Unit Economics */}
                    <div className="flex items-center gap-3 sm:text-right shrink-0">
                      <div>
                        <span className="text-sm sm:text-base font-black font-mono text-[var(--text-primary)] block">
                          {fmtInt(tier.volume)}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 block">
                          {tier.unitCost} <span className="text-[var(--text-muted)] font-normal">{tier.unitCostSuffix}</span>
                        </span>
                      </div>

                      {/* Drop-off / Conversion Badge */}
                      <div className="text-right min-w-[70px]">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-extrabold block text-center ${
                          tier.conversionRate == null
                            ? 'bg-[var(--surface)] text-[var(--text-muted)] border border-[var(--border)]'
                            : tier.health === 'critical'
                            ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30'
                            : tier.health === 'moderate'
                              ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                              : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        }`}>
                          {tier.conversionRate == null ? 'Not Available' : `${tier.conversionRate}% Pass`}
                        </span>
                        {tier.dropOffPct > 0 && (
                          <span className="text-[9px] font-mono text-rose-500 block text-center mt-0.5">
                            -{tier.dropOffPct}% Drop
                          </span>
                        )}
                      </div>
                    </div>

                  </div>

                  {/* Expanded Decision Drawer for Selected Gate */}
                  {isSelected && (
                    <div className="mt-3 pt-3 border-t border-[var(--border)] text-xs space-y-2 animate-fadeIn">
                      <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-[var(--text-primary)]">
                            {tier.diagnosticHeadline}
                          </span>
                          <span className="text-[10px] font-mono text-rose-500 font-bold">
                            {tier.lostCount == null ? 'Not Available' : `${fmtInt(tier.lostCount)} audience lost at this gate`}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] font-medium leading-relaxed">
                          {tier.explanation}
                        </p>
                      </div>

                      {onOpenExplainer && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenExplainer(tier.metricKey || 'ad_spend_pct');
                            }}
                            className="btn-tactile text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 flex items-center gap-1 cursor-pointer active:scale-[0.98]"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Open Visual Metric Breakdown</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                </div>
              );
            })}
          </div>

        </div>

      </div>

      {/* 4. The Anatomy of 1 Purchase Reverse Formula Banner */}
      <div className="bg-[var(--surface-subtle)] p-3 rounded-xl border border-[var(--border)] text-xs text-[var(--text-primary)] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
            <Zap className="w-3.5 h-3.5" />
          </div>
          <div>
            <h5 className="font-extrabold text-xs text-[var(--text-primary)]">
              Averages per {purchaseUnit}
            </h5>
            <p className="text-[11px] text-[var(--text-secondary)] font-medium">
              {fmtCurrency(cpp)} {purchaseCostLabel}
            </p>
          </div>
        </div>

        {/* Reverse Multipliers Chain */}
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full text-[11px] font-mono font-extrabold bg-[var(--surface)] px-2.5 py-1.5 rounded-lg border border-[var(--border)] shrink-0">
          <span className="text-emerald-600 dark:text-emerald-400">{purchaseSource === 'meta' ? 'Meta Purchase' : 'Shopify Order'}</span>
          <span className="text-[var(--text-muted)]">⇠</span>
          <span className="text-[var(--text-primary)]">{fmtInt(multipliers.checkoutsPerPurchase)} Checkouts</span>
          <span className="text-[var(--text-muted)]">⇠</span>
          <span className="text-[var(--text-primary)]">{fmtInt(multipliers.atcPerPurchase)} Carts</span>
          <span className="text-[var(--text-muted)]">⇠</span>
          <span className="text-rose-500">{fmtInt(multipliers.lpvPerPurchase)} Visits</span>
          <span className="text-[var(--text-muted)]">⇠</span>
          <span className="text-[var(--text-primary)]">{fmtInt(multipliers.clicksPerPurchase)} Clicks</span>
          <span className="text-[var(--text-muted)]">⇠</span>
          <span className="text-[var(--text-primary)]">{fmtInt(multipliers.thumbstopsPerPurchase)} Hooks</span>
          <span className="text-[var(--text-muted)]">⇠</span>
          <span className="text-[var(--text-primary)]">{fmtInt(multipliers.impressionsPerPurchase)} Views</span>
        </div>
      </div>

    </div>
  );
}

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Info, Calculator, ShieldCheck, AlertCircle } from 'lucide-react';
import { getMetricHelp } from '../domain/MetricHelpRegistry';

/**
 * Robust Global Interactive Info Tooltip (ℹ️)
 * Provides 100% calculation transparency across the LOOMA platform.
 * Supports automated lookup from MetricHelpRegistry or custom props.
 */
export default function InfoTooltip({
  metricKey,
  title,
  text,
  description,
  source,
  sourceType = 'shopify',
  formula,
  type,
  grain,
  dateBasis,
  limitations,
  metadata,
  liveValues,
  position = 'top',
  className = ''
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0, maxHeight: 480, ready: false });
  const triggerRef = useRef(null);
  const tooltipRef = useRef(null);
  const closeTimeoutRef = useRef(null);

  // Auto-resolve from MetricHelpRegistry if metricKey provided
  const registryEntry = metricKey ? getMetricHelp(metricKey) : null;

  const effectiveTitle = title || registryEntry?.title || '';
  const effectiveDesc = description || text || registryEntry?.meaning || '';
  const effectiveFormula = formula || registryEntry?.formula || '';
  const effectiveSource = source || registryEntry?.source || '';
  const effectiveType = type || registryEntry?.type || '';
  const effectiveDateBasis = dateBasis || registryEntry?.dateBasis || '';
  const effectiveGrain = grain || registryEntry?.grain || '';
  const effectiveLimitations = limitations || registryEntry?.limitations || '';

  // Precise Viewport-Aware Positioning Engine
  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const triggerRect = triggerRef.current.getBoundingClientRect();
    
    // Viewport boundaries and safety margin
    const margin = 12;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // Get measured tooltip dimensions if rendered, else sensible fallback
    const tooltipEl = tooltipRef.current;
    const tooltipWidth = tooltipEl ? tooltipEl.offsetWidth : 330;
    const tooltipHeight = tooltipEl ? tooltipEl.offsetHeight : 280;

    const spaceAbove = triggerRect.top - margin;
    const spaceBelow = viewportHeight - triggerRect.bottom - margin;

    // Vertical placement logic: flip above or below based on available space
    let placeBelow = true;
    if (position === 'top') {
      if (spaceAbove >= tooltipHeight || spaceAbove >= spaceBelow) {
        placeBelow = false;
      } else {
        placeBelow = true;
      }
    } else {
      if (spaceBelow >= tooltipHeight || spaceBelow >= spaceAbove) {
        placeBelow = true;
      } else {
        placeBelow = false;
      }
    }

    let calculatedTop = placeBelow
      ? triggerRect.bottom + 8
      : triggerRect.top - 8 - tooltipHeight;

    // Clamp vertical position so it is strictly inside [margin, viewportHeight - tooltipHeight - margin]
    if (calculatedTop < margin) {
      calculatedTop = margin;
    } else if (calculatedTop + tooltipHeight > viewportHeight - margin) {
      calculatedTop = Math.max(margin, viewportHeight - tooltipHeight - margin);
    }

    // Horizontal placement: centered on trigger, clamped to screen boundaries
    let calculatedLeft = triggerRect.left + (triggerRect.width / 2) - (tooltipWidth / 2);
    if (calculatedLeft < margin) {
      calculatedLeft = margin;
    } else if (calculatedLeft + tooltipWidth > viewportWidth - margin) {
      calculatedLeft = Math.max(margin, viewportWidth - tooltipWidth - margin);
    }

    const availableMaxHeight = Math.max(200, Math.min(520, viewportHeight - (margin * 2)));

    setCoords({
      top: calculatedTop,
      left: calculatedLeft,
      maxHeight: availableMaxHeight,
      ready: true
    });
  }, [position]);

  // Recalculate position immediately after opening / layout changes
  useEffect(() => {
    if (isOpen) {
      updatePosition();
      const raf1 = requestAnimationFrame(() => {
        updatePosition();
        requestAnimationFrame(() => updatePosition());
      });
      return () => cancelAnimationFrame(raf1);
    }
  }, [isOpen, updatePosition]);

  const handleMouseEnter = () => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setIsOpen(true);
  };

  const handleMouseLeave = () => {
    closeTimeoutRef.current = setTimeout(() => {
      setIsOpen(false);
    }, 150);
  };

  const handleClick = (e) => {
    e.stopPropagation();
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setIsOpen(prev => !prev);
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e) => {
      if (
        triggerRef.current && !triggerRef.current.contains(e.target) &&
        tooltipRef.current && !tooltipRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    const handleScrollOrResize = () => updatePosition();

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    };
  }, [isOpen, updatePosition]);

  return (
    <span 
      className={`inline-flex items-center align-middle ${className}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={handleClick}
        className="text-[var(--text-muted,#94a3b8)] hover:text-[var(--brand-primary,#10b981)] p-0.5 rounded-full hover:bg-[var(--surface-hover,rgba(255,255,255,0.06))] transition-colors focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary,#10b981)] cursor-pointer inline-flex items-center justify-center ml-1"
        aria-label={effectiveTitle || 'Metric Calculation Information'}
      >
        <Info className="h-3.5 w-3.5 opacity-80 hover:opacity-100 transition-opacity" />
      </button>

      {isOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={tooltipRef}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          className="fixed z-[99999] w-[330px] max-w-[calc(100vw-24px)] p-4 bg-[var(--surface,#182220)] text-[var(--text-primary,#ffffff)] border border-[var(--border,#2a3834)] rounded-2xl shadow-2xl text-left text-xs pointer-events-auto transition-opacity duration-150 backdrop-blur-md overflow-y-auto"
          style={{
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            maxHeight: `${coords.maxHeight}px`,
            opacity: coords.ready ? 1 : 0.01,
            filter: 'drop-shadow(0 20px 30px rgba(0, 0, 0, 0.45))'
          }}
        >
          {/* Header & Source Badge */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border,#2a3834)]">
            <span className="font-bold text-[var(--text-primary,#ffffff)] text-xs font-sans tracking-tight truncate">
              {effectiveTitle || 'Metric Calculation'}
            </span>
            {effectiveType && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide uppercase bg-[var(--surface-subtle,rgba(255,255,255,0.05))] text-[var(--brand-primary,#10b981)] border border-[var(--border-subtle,rgba(255,255,255,0.1))] shrink-0">
                <ShieldCheck className="h-3 w-3" />
                {effectiveType}
              </span>
            )}
          </div>

          {/* Meaning / Description */}
          {effectiveDesc && (
            <p className="mt-2.5 text-[11px] text-[var(--text-secondary,#cbd5e1)] leading-relaxed font-sans font-medium">
              {effectiveDesc}
            </p>
          )}

          {/* Mathematical Formula */}
          {effectiveFormula && (
            <div className="mt-3 p-2.5 bg-[var(--surface-hover,rgba(0,0,0,0.25))] border border-[var(--border,#2a3834)] rounded-xl space-y-1">
              <div className="flex items-center gap-1 text-[10px] font-bold text-[var(--text-muted,#94a3b8)] uppercase tracking-wider">
                <Calculator className="h-3 w-3 text-[var(--brand-primary,#10b981)]" />
                <span>Exact Formula</span>
              </div>
              <div className="font-mono text-[11px] font-semibold text-[var(--brand-primary,#10b981)] break-words leading-tight">
                {effectiveFormula}
              </div>
            </div>
          )}

          {/* Source & Scope Metadata */}
          {(effectiveSource || effectiveDateBasis || effectiveGrain) && (
            <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle,rgba(255,255,255,0.08))] grid grid-cols-2 gap-2 text-[10px] text-[var(--text-muted,#94a3b8)]">
              {effectiveSource && (
                <div>
                  <span className="block font-medium text-[var(--text-muted,#94a3b8)]">Source:</span>
                  <span className="font-semibold text-[var(--text-secondary,#cbd5e1)] truncate block">{effectiveSource}</span>
                </div>
              )}
              {effectiveDateBasis && (
                <div>
                  <span className="block font-medium text-[var(--text-muted,#94a3b8)]">Date Basis:</span>
                  <span className="font-semibold text-[var(--text-secondary,#cbd5e1)] truncate block">{effectiveDateBasis}</span>
                </div>
              )}
              {effectiveGrain && (
                <div className="col-span-2">
                  <span className="block font-medium text-[var(--text-muted,#94a3b8)]">Granularity:</span>
                  <span className="font-semibold text-[var(--text-secondary,#cbd5e1)] block">{effectiveGrain}</span>
                </div>
              )}
            </div>
          )}

          {/* Dynamic Model Metadata (e.g. Expected Freight / Delivery Rate Model) */}
          {metadata && typeof metadata === 'object' && Object.keys(metadata).length > 0 && (
            <div className="mt-2.5 p-2.5 bg-[var(--surface-subtle,rgba(255,255,255,0.03))] border border-[var(--border-subtle,rgba(255,255,255,0.08))] rounded-xl space-y-2 text-[10px]">
              <div className="font-bold text-[var(--brand-primary,#10b981)] uppercase tracking-wider text-[9px] flex items-center justify-between">
                <span>Model Intelligence & Benchmark</span>
                {metadata.confidence && (
                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[8px] font-mono">
                    {metadata.confidence} CONFIDENCE
                  </span>
                )}
              </div>

              {/* Primary Plain-English Summary for Logistics / Effective Cost */}
              {metadata.effectiveCostPerShipment !== undefined ? (
                <div className="space-y-2">
                  <div className="p-2 rounded-lg bg-[var(--surface,#121b18)] border border-[var(--border,#2a3834)] space-y-1.5">
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                      <div className="col-span-2 flex items-center justify-between pb-1 border-b border-[var(--border-subtle,rgba(255,255,255,0.06))]">
                        <span className="text-[var(--text-muted,#94a3b8)]">Historical All-In Logistics Cost:</span>
                        <span className="font-bold text-[var(--brand-primary,#10b981)] text-[11px]">₹{metadata.effectiveCostPerShipment} / shipment</span>
                      </div>
                      {metadata.totalHistoricalCharges && (
                        <div>
                          <span className="text-[var(--text-muted,#94a3b8)]">Total Shipment Charges: </span>
                          <span className="font-semibold text-[var(--text-primary,#ffffff)]">₹{metadata.totalHistoricalCharges}</span>
                        </div>
                      )}
                      <div>
                        <span className="text-[var(--text-muted,#94a3b8)]">Qualified Shipments: </span>
                        <span className="font-semibold text-[var(--text-primary,#ffffff)]">{metadata.sampleSize} distinct AWBs</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted,#94a3b8)]">Projected Shipments: </span>
                        <span className="font-bold text-[var(--text-primary,#ffffff)]">{metadata.projectedShipments || metadata.projectedOrders}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted,#94a3b8)]">Projected Shipping Cost: </span>
                        <span className="font-bold text-[var(--brand-primary,#10b981)]">₹{metadata.totalExpectedFreight || ((metadata.effectiveCostPerShipment * (metadata.projectedShipments || metadata.projectedOrders)).toFixed(2))}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted,#94a3b8)]">Window: </span>
                        <span className="font-medium text-[var(--text-primary,#ffffff)]">{metadata.historicalWindow || 'Last 30 Days'}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted,#94a3b8)]">Source: </span>
                        <span className="font-semibold text-emerald-400">{metadata.source || (metadata.shippingCostSource?.tier === 'PASSBOOK' ? 'Shiprocket Passbook' : 'Shipment Ledger')}</span>
                      </div>
                      {metadata.shippingCostSource?.tier && (
                        <div>
                          <span className="text-[var(--text-muted,#94a3b8)]">Tier: </span>
                          <span className="font-medium text-[var(--text-primary,#ffffff)]">{metadata.shippingCostSource.tier}</span>
                        </div>
                      )}
                      <div>
                        <span className="text-[var(--text-muted,#94a3b8)]">Formula: </span>
                        <span className="font-medium text-[var(--text-primary,#ffffff)]">{metadata.calculationFormula || 'Net Shipment Charges ÷ Qualified Distinct Shipments'}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted,#94a3b8)]">GST & RTO: </span>
                        <span className="font-semibold text-emerald-400">Included where billed</span>
                      </div>
                    </div>
                    {metadata.shippingCostSource?.fallbackUsed && metadata.shippingCostSource?.reason && (
                      <div className="p-1.5 rounded bg-amber-500/10 border border-amber-500/20 text-[8.5px] text-amber-300">
                        <span className="font-bold">Fallback Active: </span>{metadata.shippingCostSource.reason}
                      </div>
                    )}
                    {metadata.tenantBenchmarkNote && (
                      <div className="pt-1 text-[9px] text-emerald-400 font-medium border-t border-[var(--border-subtle,rgba(255,255,255,0.06))]">
                        ✓ {metadata.tenantBenchmarkNote}
                      </div>
                    )}
                  </div>

                  {/* Shiprocket Forward Benchmark Comparison Card */}
                  <div className="p-2 rounded-lg bg-[var(--surface-subtle,rgba(255,255,255,0.02))] border border-[var(--border-subtle,rgba(255,255,255,0.06))] space-y-1 text-[9px]">
                    <div className="flex items-center justify-between font-bold text-sky-400 text-[9px] uppercase tracking-wider">
                      <span>Shiprocket Forward Benchmark</span>
                      <span className="font-mono text-[10px] text-sky-300">₹{metadata.forwardShippingBenchmark || '64.90'} / shipment</span>
                    </div>
                    <div className="text-[var(--text-muted,#94a3b8)] leading-tight text-[8.5px]">
                      Shiprocket's dashboard benchmark measures forward shipping only. LOOMA's P&L rate reflects the total historical logistics burden including realized return/RTO costs (₹{metadata.effectiveCostPerShipment}/shipment).
                    </div>
                  </div>

                  {/* Advanced Diagnostic Context */}
                  <div className="p-2 rounded-lg bg-black/20 border border-[var(--border-subtle,rgba(255,255,255,0.05))] space-y-1 text-[9px] text-[var(--text-muted,#94a3b8)]">
                    <div className="font-semibold text-[var(--text-primary,#ffffff)] text-[9px]">
                      Advanced Calculation Details
                    </div>
                    <div className="leading-tight text-emerald-300/90 italic">
                      Historical RTO costs, COD charges, courier GST, and weight adjustments are already embedded in the effective shipment rate. They are not added again on top of it.
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 pt-1">
                      {metadata.hierarchyLevel && (
                        <div className="col-span-2">
                          <span>Hierarchy: </span>
                          <span className="font-medium text-white">{metadata.hierarchyLevel}</span>
                        </div>
                      )}
                      {metadata.billingProfile && (
                        <div className="col-span-2">
                          <span>Billing Profile: </span>
                          <span className="font-medium text-white">{metadata.billingProfile}</span>
                        </div>
                      )}
                      {metadata.courierGstRatio !== undefined && (
                        <div>
                          <span>Courier GST Ratio (for ITC): </span>
                          <span className="font-medium text-white">{(metadata.courierGstRatio * 100).toFixed(2)}%</span>
                        </div>
                      )}
                      {metadata.effectiveBaseRate !== undefined && (
                        <div>
                          <span>Est. Pre-Tax Base: </span>
                          <span className="font-medium text-white">₹{metadata.effectiveBaseRate}</span>
                        </div>
                      )}
                      {metadata.effectiveGstRate !== undefined && (
                        <div>
                          <span>Est. Courier GST: </span>
                          <span className="font-medium text-white">₹{metadata.effectiveGstRate}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
                  {metadata.connectedSources && (
                    <div className="col-span-2">
                      <span className="text-[var(--text-muted,#94a3b8)] font-medium">Currently included sources: </span>
                      <span className="font-semibold text-[var(--brand-primary,#10b981)]">{metadata.connectedSources}</span>
                    </div>
                  )}
                  {metadata.configuredProviders && (
                    <div className="col-span-2">
                      <span className="text-[var(--text-muted,#94a3b8)] font-medium">Configured providers: </span>
                      <span className="font-semibold text-[var(--text-primary,#ffffff)]">{metadata.configuredProviders}</span>
                    </div>
                  )}
                  {metadata.hierarchyLevel && (
                    <div className="col-span-2">
                      <span className="text-[var(--text-muted,#94a3b8)] font-medium">Resolution Hierarchy: </span>
                      <span className="font-semibold text-[var(--text-primary,#ffffff)]">{metadata.hierarchyLevel}</span>
                    </div>
                  )}
                  {metadata.sampleSize !== undefined && (
                    <div>
                      <span className="text-[var(--text-muted,#94a3b8)]">Sample Size: </span>
                      <span className="font-semibold text-[var(--brand-primary,#10b981)]">{metadata.sampleSize} shipments</span>
                    </div>
                  )}
                  {metadata.historicalWindow && (
                    <div>
                      <span className="text-[var(--text-muted,#94a3b8)]">Window: </span>
                      <span className="font-medium text-[var(--text-primary,#ffffff)]">{metadata.historicalWindow}</span>
                    </div>
                  )}
                  {metadata.cogsCoveragePct !== undefined && (
                    <div>
                      <span className="text-[var(--text-muted,#94a3b8)]">Configured Coverage: </span>
                      <span className="font-semibold text-emerald-400">{metadata.cogsCoveragePct}%</span>
                    </div>
                  )}
                  {metadata.fallbackLevel && (
                    <div className="col-span-2">
                      <span className="text-[var(--text-muted,#94a3b8)]">Model State: </span>
                      <span className="font-medium text-emerald-400">{metadata.fallbackLevel}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Limitations Note */}
          {effectiveLimitations && (
            <div className="mt-2 pt-2 border-t border-[var(--border-subtle,rgba(255,255,255,0.08))] flex items-start gap-1.5 text-[10px] text-[var(--text-muted,#94a3b8)] leading-normal">
              <AlertCircle className="h-3 w-3 text-amber-400 shrink-0 mt-0.5" />
              <span>{effectiveLimitations}</span>
            </div>
          )}

          {/* Live Values Breakdown */}
          {liveValues && (
            <div className="mt-2.5 pt-2 border-t border-[var(--border,#2a3834)] flex items-center justify-between text-[11px] text-[var(--text-muted,#94a3b8)]">
              <span className="font-medium">Calculated Value:</span>
              <span className="font-mono font-bold text-[var(--text-primary,#ffffff)]">{liveValues}</span>
            </div>
          )}
        </div>,
        document.body
      )}
    </span>
  );
}

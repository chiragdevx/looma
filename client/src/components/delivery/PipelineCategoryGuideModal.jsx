import React, { useState, useMemo } from 'react';
import { 
  X, 
  Info, 
  Search, 
  Layers, 
  Package, 
  Truck, 
  AlertTriangle, 
  RotateCcw, 
  CheckCircle2, 
  XCircle,
  HelpCircle,
  ArrowRight,
  ShieldCheck,
  Zap
} from 'lucide-react';

export const PIPELINE_CATEGORIES_DATA = [
  {
    id: 1,
    key: 'unfulfilled',
    name: '1. Unfulfilled',
    badgeText: 'Unful',
    icon: Package,
    colorClass: 'text-slate-700 dark:text-slate-300',
    bgClass: 'bg-slate-500/10 border-slate-500/20 text-slate-700 dark:text-slate-300',
    accentBg: 'bg-slate-500/10',
    accentBorder: 'border-slate-500/30',
    dotColor: 'bg-slate-500',
    definition: 'Orders placed by customers across Shopify, WhatsApp, or Custom channels that have NOT been assigned to a courier yet and have no tracking AWB.',
    businessImpact: 'Awaiting order processing, picking, packing, and courier allocation in Shiprocket.',
    shiprocketCodes: [
      { code: 'NEW', name: 'New Order / Unassigned', notes: 'Placed in store, awaiting courier allocation' },
      { code: 'UNASSIGNED', name: 'Unassigned Queue', notes: 'No courier carrier selected' },
      { code: 'ON HOLD', name: 'Order On Hold', notes: 'Temporarily paused by merchant' },
      { code: '1 (Pre-dispatch)', name: 'AWB Assigned (Placeholder)', notes: 'Pending courier allocation (no carrier tracking)' },
      { code: '11 (Pre-dispatch)', name: 'Awaiting Dispatch (Placeholder)', notes: 'No active carrier tracking number' }
    ]
  },
  {
    id: 2,
    key: 'cancelled',
    name: '2. Cancelled',
    badgeText: 'Canc',
    icon: XCircle,
    colorClass: 'text-zinc-600 dark:text-zinc-400',
    bgClass: 'bg-zinc-500/10 border-zinc-500/20 text-zinc-600 dark:text-zinc-400',
    accentBg: 'bg-zinc-500/10',
    accentBorder: 'border-zinc-500/30',
    dotColor: 'bg-zinc-500',
    definition: 'Orders voided or cancelled by customer or merchant prior to shipment dispatch.',
    businessImpact: 'Excluded from active transit pipeline and delivery rate calculation.',
    shiprocketCodes: [
      { code: '22', name: 'Canceled / Cancelled', notes: 'Order cancelled before dispatch' },
      { code: 'ARCHIVED', name: 'Archived Order', notes: 'Order archived without fulfillment' },
      { code: 'CLOSED', name: 'Closed Order', notes: 'Order closed without fulfillment' },
      { code: '5 (Cancelled)', name: 'Cancelled Order', notes: 'Voided by merchant' }
    ]
  },
  {
    id: 3,
    key: 'inTransit',
    name: '3. In Transit',
    badgeText: 'Trans',
    icon: Truck,
    colorClass: 'text-blue-600 dark:text-blue-400',
    bgClass: 'bg-blue-500/10 border-blue-500/20 text-blue-700 dark:text-blue-300',
    accentBg: 'bg-blue-500/10',
    accentBorder: 'border-blue-500/30',
    dotColor: 'bg-blue-500',
    definition: 'All forward courier movement stages from carrier pickup, manifest, linehaul transit, to out for delivery.',
    businessImpact: 'Active in-flight deliveries currently en route to the customer.',
    shiprocketCodes: [
      { code: '1 (Active)', name: 'AWB Assigned', notes: 'Real courier carrier allocated' },
      { code: '2', name: 'Label Generated', notes: 'Shipping label created' },
      { code: '3', name: 'Pickup Scheduled / Ready to Ship', notes: 'Carrier pickup requested' },
      { code: '4', name: 'Pickup Queued', notes: 'Pickup assigned to runner' },
      { code: '6', name: 'Shipped', notes: 'Package in carrier network' },
      { code: '8', name: 'Package Arrived at Hub / Pickup Cancelled', notes: 'Arrived at sorting facility' },
      { code: '11', name: 'Manifest Generated', notes: 'Manifest dispatched to courier' },
      { code: '15', name: 'Pickup Rescheduled', notes: 'Courier pickup deferred' },
      { code: '17', name: 'Out for Pickup', notes: 'Courier runner en route to warehouse' },
      { code: '18', name: 'In Transit', notes: 'Moving across long-haul hubs' },
      { code: '19', name: 'Reached Destination Hub', notes: 'Arrived at delivery city' },
      { code: '20', name: 'Out for Delivery (OFD)', notes: 'Delivery executive out with parcel' },
      { code: '38', name: 'Reached Local Hub', notes: 'At local branch sorting center' },
      { code: '39', name: 'Misrouted', notes: 'In automated re-routing' },
      { code: '42', name: 'Picked Up', notes: 'Collected from merchant warehouse' },
      { code: '78', name: 'Reached Linehaul / Airport', notes: 'Airport air-cargo transfer' }
    ]
  },
  {
    id: 4,
    key: 'ndr',
    name: '4. NDR',
    badgeText: 'NDR',
    icon: AlertTriangle,
    colorClass: 'text-amber-600 dark:text-amber-400',
    bgClass: 'bg-amber-500/10 border-amber-500/20 text-amber-700 dark:text-amber-300',
    accentBg: 'bg-amber-500/10',
    accentBorder: 'border-amber-500/30',
    dotColor: 'bg-amber-500',
    definition: 'Non-Delivery Report: Carrier attempted delivery to customer, but was unsuccessful (customer unavailable, wrong address, rejected on doorstep).',
    businessImpact: 'High-risk state. Requires NDR calling / WhatsApp outreach to re-attempt and prevent RTO.',
    shiprocketCodes: [
      { code: '21', name: 'Undelivered (Attempt Failed)', notes: 'Delivery failed; awaiting re-attempt' },
      { code: '41', name: 'RTO NDR / Re-attempt Failed', notes: 'Final delivery attempt failed' },
      { code: '12', name: 'Lost / Pending Claim', notes: 'Shipment reported missing in transit' },
      { code: '36', name: 'NDR Active', notes: 'NDR workflow initiated' },
      { code: 'ATTEMPT FAILURE', name: 'Delivery Attempt Failed', notes: 'Doorstep failure reason recorded' }
    ]
  },
  {
    id: 5,
    key: 'rto',
    name: '5. RTO',
    badgeText: 'RTO',
    icon: RotateCcw,
    colorClass: 'text-rose-600 dark:text-rose-400',
    bgClass: 'bg-rose-500/10 border-rose-500/20 text-rose-700 dark:text-rose-300',
    accentBg: 'bg-rose-500/10',
    accentBorder: 'border-rose-500/30',
    dotColor: 'bg-rose-500',
    definition: 'Return to Origin: Customer delivery abandoned or permanently failed; package is reversing back to merchant warehouse.',
    businessImpact: 'Terminal loss. Incurs forward freight + return freight + packaging loss. Forms the failure denominator of Delivery Rate.',
    shiprocketCodes: [
      { code: '9', name: 'RTO Initiated', notes: 'Courier initiating reverse shipment' },
      { code: '10', name: 'RTO Delivered', notes: 'Safely returned back to merchant warehouse' },
      { code: '14', name: 'RTO Acknowledged', notes: 'Warehouse verified reverse intake' },
      { code: '16', name: 'Cancellation Requested', notes: 'Customer rejected during transit' },
      { code: '40', name: 'RTO Scheduled', notes: 'Reverse pickup booked' },
      { code: '45', name: 'RTO OFD', notes: 'Out for delivery back to warehouse' },
      { code: '46', name: 'RTO In Transit', notes: 'In flight returning to warehouse' },
      { code: '55', name: 'RTO Linehaul', notes: 'Reverse linehaul movement' },
      { code: '67', name: 'RTO Hub Inward', notes: 'Reverse branch sorting' }
    ]
  },
  {
    id: 6,
    key: 'delivered',
    name: '6. Delivered',
    badgeText: 'Del',
    icon: CheckCircle2,
    colorClass: 'text-emerald-600 dark:text-emerald-400',
    bgClass: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300',
    accentBg: 'bg-emerald-500/10',
    accentBorder: 'border-emerald-500/30',
    dotColor: 'bg-emerald-500',
    definition: 'Successful delivery: Package received and acknowledged by the customer.',
    businessImpact: 'Terminal success. Realizes revenue. Forms the numerator of Delivery Rate.',
    shiprocketCodes: [
      { code: '7', name: 'Delivered', notes: 'Confirmed customer delivery' },
      { code: '43', name: 'Self Fulfilled', notes: 'Direct delivery by merchant runner' }
    ]
  }
];

export function PipelineCategoryGuideModal({ isOpen, onClose }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(null);

  const filteredCategories = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return PIPELINE_CATEGORIES_DATA;

    return PIPELINE_CATEGORIES_DATA.map(cat => {
      const matchCat = cat.name.toLowerCase().includes(term) || cat.definition.toLowerCase().includes(term);
      const matchedCodes = cat.shiprocketCodes.filter(c => 
        c.code.toLowerCase().includes(term) || 
        c.name.toLowerCase().includes(term) || 
        c.notes.toLowerCase().includes(term)
      );
      if (matchCat || matchedCodes.length > 0) {
        return {
          ...cat,
          highlightCodes: matchedCodes.length > 0 ? matchedCodes : cat.shiprocketCodes
        };
      }
      return null;
    }).filter(Boolean);
  }, [searchTerm]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
      <div className="modal-spring relative w-full max-w-5xl max-h-[90vh] flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl overflow-hidden glass-panel">
        
        {/* Header */}
        <div className="px-6 py-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-subtle)]">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-[var(--text-primary)] font-display">
                  Fulfillment Pipeline Architecture
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                  6 Canonical Categories
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Shiprocket status code mapping and canonical accounting definitions for LOOMA
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="btn-tactile p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] active:scale-[0.92]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search Bar & Quick Stats */}
        <div className="px-6 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search code (e.g. 18, 21, OFD, RTO)..."
              className="w-full pl-9 pr-3 py-1.5 rounded-xl text-xs bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            {searchTerm && (
              <button 
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Delivery Rate Formula: <strong className="font-mono text-[var(--text-primary)]">Delivered / (Delivered + RTO)</strong></span>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {filteredCategories.length === 0 ? (
            <div className="text-center py-12 text-[var(--text-muted)]">
              <Search className="h-8 w-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-semibold">No matching Shiprocket codes or statuses found</p>
              <p className="text-xs mt-1">Try searching for numeric codes like <strong>18</strong>, <strong>21</strong>, <strong>7</strong>, or words like <strong>Transit</strong>, <strong>NDR</strong>, <strong>Pickup</strong></p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCategories.map((cat) => {
                const IconComponent = cat.icon;
                const codesToRender = cat.highlightCodes || cat.shiprocketCodes;
                return (
                  <div
                    key={cat.id}
                    className={`flex flex-col rounded-2xl border p-4 transition-all duration-200 ${
                      cat.accentBg
                    } ${cat.accentBorder}`}
                  >
                    {/* Category Title Header */}
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-[var(--border)]">
                      <div className="flex items-center gap-2">
                        <div className={`p-2 rounded-xl ${cat.bgClass} flex items-center justify-center`}>
                          <IconComponent className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className={`font-bold text-sm ${cat.colorClass}`}>
                            {cat.name}
                          </h3>
                          <span className="text-[10px] text-[var(--text-muted)] font-medium">
                            Badge: <strong className="font-mono">{cat.badgeText}</strong>
                          </span>
                        </div>
                      </div>
                      <span className={`w-2.5 h-2.5 rounded-full ${cat.dotColor} mt-1`} />
                    </div>

                    {/* Definition */}
                    <div className="py-2.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      {cat.definition}
                    </div>

                    {/* Business Impact Pill */}
                    <div className="mb-3 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[11px] text-[var(--text-muted)] flex items-start gap-1.5">
                      <Zap className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
                      <span>{cat.businessImpact}</span>
                    </div>

                    {/* Shiprocket Codes List */}
                    <div className="mt-auto pt-2 border-t border-[var(--border)]/50">
                      <div className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider mb-2 flex items-center justify-between">
                        <span>Mapped Shiprocket Codes</span>
                        <span>{codesToRender.length} mapped</span>
                      </div>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {codesToRender.map((c, i) => (
                          <div
                            key={i}
                            className="p-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-start justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded text-[10px]">
                                  {c.code}
                                </span>
                                <span className="font-semibold text-[var(--text-primary)] text-[11px] truncate">
                                  {c.name}
                                </span>
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)] mt-0.5 leading-tight">
                                {c.notes}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer info banner */}
        <div className="px-6 py-4 border-t border-[var(--border)] bg-[var(--surface-subtle)] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-blue-500 shrink-0" />
            <span>
              <strong>Fail-Closed Guarantee</strong>: Orders without real tracking AWBs are strictly isolated to <strong>Unfulfilled</strong>. Terminal rates freeze on closed monthly intervals.
            </span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-[var(--text-primary)] text-[var(--surface)] font-bold hover:opacity-90 transition-opacity"
          >
            Close Guide
          </button>
        </div>

      </div>
    </div>
  );
}

export default PipelineCategoryGuideModal;


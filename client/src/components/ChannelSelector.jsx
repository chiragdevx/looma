import React, { useState, useEffect, useRef } from 'react';
import { 
  Layers, 
  ShoppingBag, 
  Truck, 
  Megaphone, 
  ChevronDown, 
  Check 
} from 'lucide-react';
import { useGlobalFilters } from '../context/GlobalFilterContext';

export const CHANNELS = [
  {
    id: 'all',
    label: 'All Channels',
    shortLabel: 'All Channels',
    subtitle: 'Unified Cross-Channel Ledger',
    icon: Layers,
    badge: 'Unified',
    color: 'text-emerald-500'
  },
  {
    id: 'shopify',
    label: 'Shopify (Commerce)',
    shortLabel: 'Shopify',
    subtitle: 'Orders, Gross Sales & Payment Mix',
    icon: ShoppingBag,
    badge: 'Commerce',
    color: 'text-blue-500'
  },
  {
    id: 'shiprocket',
    label: 'Shiprocket (Logistics)',
    shortLabel: 'Shiprocket',
    subtitle: 'Delivery Rates, RTO & Shipping Freight',
    icon: Truck,
    badge: 'Logistics',
    color: 'text-amber-500'
  },
  {
    id: 'marketing',
    label: 'Meta Ads (Marketing)',
    shortLabel: 'Meta Ads',
    subtitle: 'Ad Spend, ROAS & Clicks Efficiency',
    icon: Megaphone,
    badge: 'Marketing',
    color: 'text-purple-500'
  }
];

/**
 * Tactile, Apple HIG-style Channel Selector dropdown.
 * Scopes API requests and AI chat analysis to specific channel domains.
 */
export default function ChannelSelector({ 
  value, 
  onChange, 
  className = '', 
  align = 'left' 
}) {
  const globalFilters = useGlobalFilters();
  const currentChannel = value !== undefined ? value : (globalFilters?.selectedChannel || 'all');
  const setChannel = onChange || globalFilters?.setSelectedChannel;

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  // Close on click outside or Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const activeChannelObj = CHANNELS.find(c => c.id === currentChannel) || CHANNELS[0];
  const ActiveIcon = activeChannelObj.icon;

  const handleSelect = (channelId) => {
    if (setChannel) {
      setChannel(channelId);
    }
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Trigger Pill Button */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[var(--surface)] hover:bg-[var(--hover)] active:bg-[var(--surface-subtle)] border border-[var(--border)] rounded-xl text-xs font-semibold text-[var(--text-primary)] transition min-w-[150px] cursor-pointer shadow-2xs focus:outline-none active:scale-[0.98]"
      >
        <div className="flex items-center gap-2 min-w-0 truncate text-left">
          <ActiveIcon className={`h-3.5 w-3.5 ${activeChannelObj.color} shrink-0`} />
          <span className="font-bold text-[var(--text-primary)] truncate">
            {activeChannelObj.shortLabel}
          </span>
          {activeChannelObj.id !== 'all' && (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]">
              {activeChannelObj.badge}
            </span>
          )}
        </div>
        <ChevronDown className={`h-3.5 w-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Floating Dropdown Menu */}
      {isOpen && (
        <div 
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-2 w-72 max-w-[95vw] bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100 p-1.5 space-y-1`}
        >
          <div className="px-2.5 py-1.5 text-[10px] font-mono font-bold text-[var(--text-muted)] uppercase tracking-wider border-b border-[var(--border)] mb-1">
            Select Analytical Scope
          </div>

          {CHANNELS.map((ch) => {
            const Icon = ch.icon;
            const isSelected = ch.id === currentChannel;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => handleSelect(ch.id)}
                className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl text-left transition-all ${
                  isSelected 
                    ? 'bg-[var(--surface-raised)] text-[var(--text-primary)] font-bold shadow-2xs' 
                    : 'hover:bg-[var(--hover)] text-[var(--text-secondary)] font-medium'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className={`p-1.5 rounded-lg bg-[var(--surface-subtle)] ${ch.color} shrink-0 mt-0.5`}>
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-[var(--text-primary)] font-bold truncate">
                        {ch.label}
                      </span>
                    </div>
                    <p className="text-[10px] text-[var(--text-muted)] truncate font-medium">
                      {ch.subtitle}
                    </p>
                  </div>
                </div>

                {isSelected && (
                  <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

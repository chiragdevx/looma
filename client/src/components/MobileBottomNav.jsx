import React, { useState, useEffect } from 'react';
import {
  MessageSquare,
  TrendingUp,
  Package,
  ShoppingBag,
  Menu,
  X,
  Truck,
  Receipt,
  Link2,
  Users,
  Settings,
  Sun,
  Moon,
  Monitor,
  ChevronRight,
  Megaphone,
  Check
} from 'lucide-react';
import { useGlobalFilters } from '../context/GlobalFilterContext';
import { api } from '../utils/api';
import { CHANNEL_CATEGORY_BY_VIEW, channelConnections, isConnectedChannel } from '../utils/channelCategories';

const TRUTH_CHANNELS = [
  { id: 'shopify', label: 'Sales Truth', sub: 'Shopify Orders & GMV', icon: ShoppingBag },
  { id: 'shiprocket', label: 'Fulfillment Truth', sub: 'Shipments & Freight', icon: Truck },
  { id: 'marketing', label: 'Marketing Truth', sub: 'Meta Ads Spend & ROAS', icon: Megaphone }
];

/**
 * Native iOS-style floating frosted-glass pill bottom navigation bar + Full-View More sheet + Connected Channels picker for mobile/tablet (< lg).
 */
export default function MobileBottomNav() {
  const {
    activeSection,
    setActiveSection,
    channelTab,
    setChannelTab,
    isMobileMenuOpen,
    toggleMobileMenu,
    closeMobileMenu,
    theme,
    setTheme
  } = useGlobalFilters();

  const [isChannelPickerOpen, setIsChannelPickerOpen] = useState(false);
  const [connectedCategories, setConnectedCategories] = useState(null);

  useEffect(() => {
    if (!isChannelPickerOpen) return;
    let active = true;
    api.getConnections()
      .then((res) => {
        if (!active) return;
        const categories = channelConnections(res).filter(isConnectedChannel).map(connection => connection.category);
        setConnectedCategories(new Set(categories));
      })
      .catch(() => {
        if (active) setConnectedCategories(new Set());
      });
    return () => { active = false; };
  }, [isChannelPickerOpen]);

  if (isMobileMenuOpen) {
    const moreGroups = [
      {
        title: 'Operations & Integrations',
        items: [
          { id: 'delivery', label: 'Delivery Rates', desc: 'COD & Prepaid cohort delivery %, NDR recovery', icon: Truck },
          { id: 'manual-costs', label: 'Operating Costs', desc: 'Fixed overheads, software, salaries & misc', icon: Receipt },
          { id: 'connections', label: 'Connections Hub', desc: 'Store, courier, and ad account connections', icon: Link2 }
        ]
      },
      {
        title: 'Workspace & System',
        items: [
          { id: 'team', label: 'Team & Access', desc: 'Invite team members & manage roles', icon: Users },
          { id: 'settings', label: 'System Settings', desc: 'Tax slabs, payment gateway & store defaults', icon: Settings }
        ]
      }
    ];

    return (
      <div className="lg:hidden fixed inset-0 z-50 bg-[var(--app-bg)] text-[var(--text-primary)] flex flex-col animate-in fade-in duration-150 select-none">
        {/* Top Bar */}
        <div className="h-16 px-4 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-display font-black text-sm shadow-xs">
              L
            </div>
            <div>
              <div className="font-display font-black text-sm tracking-tight leading-none">LOOMA Menu</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">All tools & settings</div>
            </div>
          </div>
          <button
            type="button"
            onClick={closeMobileMenu}
            className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-[0.96] transition cursor-pointer"
            aria-label="Close Menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Menu Groups (only items NOT in the bottom pill dock) */}
        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {moreGroups.map((group) => (
            <div key={group.title} className="space-y-2">
              <div className="px-1 text-[10px] font-mono font-bold uppercase tracking-widest text-[var(--text-muted)]">
                {group.title}
              </div>
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)] overflow-hidden">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveSection(item.id);
                        closeMobileMenu();
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left transition active:scale-[0.99] cursor-pointer ${
                        isActive ? 'bg-[var(--brand-primary-subtle)]' : 'hover:bg-[var(--hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`p-2 rounded-xl border ${
                          isActive
                            ? 'bg-[var(--brand-primary)] text-white border-transparent'
                            : 'bg-[var(--surface-subtle)] text-[var(--brand-primary)] border-[var(--border)]'
                        }`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[var(--text-primary)] truncate">{item.label}</div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">{item.desc}</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Theme Switcher */}
          <div className="space-y-2">
            <div className="px-1 text-[10px] font-mono font-bold uppercase tracking-widest text-[var(--text-muted)]">
              Appearance
            </div>
            <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
              {[
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'system', label: 'Auto', icon: Monitor },
                { id: 'dark', label: 'Dark', icon: Moon }
              ].map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme && setTheme(opt.id)}
                    className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                      active
                        ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isChat = activeSection === 'chat' || activeSection === 'overview';
  const isPnl = activeSection === 'pnl' || activeSection === 'settled-projected';
  const isProducts = activeSection === 'products' || activeSection === 'product-360';
  const isChannels = ['channels', 'shopify', 'shiprocket', 'marketing', 'ad-canvas'].includes(activeSection);

  const tabs = [
    {
      id: 'chat',
      label: 'Chat',
      icon: MessageSquare,
      active: isChat,
      onClick: () => { setActiveSection('chat'); closeMobileMenu(); }
    },
    {
      id: 'pnl',
      label: 'P&L',
      icon: TrendingUp,
      active: isPnl,
      onClick: () => { setActiveSection('pnl'); closeMobileMenu(); }
    },
    {
      id: 'products',
      label: 'Products',
      icon: Package,
      active: isProducts,
      onClick: () => { setActiveSection('products'); closeMobileMenu(); }
    },
    {
      id: 'channels',
      label: 'Channels',
      icon: ShoppingBag,
      active: isChannels || isChannelPickerOpen,
      onClick: () => {
        closeMobileMenu();
        setIsChannelPickerOpen((prev) => !prev);
      }
    },
    {
      id: 'more',
      label: 'More',
      icon: Menu,
      active: false,
      onClick: () => toggleMobileMenu()
    }
  ];

  const visibleChannels = connectedCategories
    ? TRUTH_CHANNELS.filter(ch => connectedCategories.has(CHANNEL_CATEGORY_BY_VIEW[ch.id]))
    : [];

  return (
    <>
      {isChannelPickerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/45 backdrop-blur-xs flex items-end justify-center p-3 pb-24"
          onClick={() => setIsChannelPickerOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden animate-in fade-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
              <div>
                <div className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Connected Channels
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">Select a channel truth view</div>
              </div>
              <button
                type="button"
                onClick={() => setIsChannelPickerOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2 space-y-1">
              {connectedCategories === null ? (
                <div className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">Loading connected channels…</div>
              ) : visibleChannels.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                  No active channels connected yet.
                </div>
              ) : (
                visibleChannels.map((ch) => {
                  const Icon = ch.icon;
                  const isSelected = activeSection === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        setActiveSection(ch.id);
                        if (setChannelTab) setChannelTab(ch.id);
                        setIsChannelPickerOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl text-left transition active:scale-[0.99] cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--brand-primary)] text-white font-bold'
                          : 'text-[var(--text-primary)] hover:bg-[var(--hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Icon className={`w-5 h-5 shrink-0 ${isSelected ? 'text-white' : 'text-emerald-500'}`} />
                        <div className="min-w-0">
                          <div className="text-sm font-bold leading-tight">{ch.label}</div>
                          <div className={`text-[11px] ${isSelected ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                            {ch.sub}
                          </div>
                        </div>
                      </div>
                      {isSelected ? <Check className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 opacity-50 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>

            <div className="p-2 border-t border-[var(--border)] bg-[var(--surface-subtle)]">
              <button
                type="button"
                onClick={() => {
                  setActiveSection('connections');
                  setIsChannelPickerOpen(false);
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold text-[var(--brand-primary)] hover:bg-[var(--hover)] transition cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Manage Connections</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="lg:hidden fixed bottom-3 inset-x-3 z-30 pb-[env(safe-area-inset-bottom)] pointer-events-none select-none">
      <nav
        aria-label="Mobile Bottom Navigation"
        className="pointer-events-auto mx-auto max-w-lg rounded-full bg-[var(--surface)]/90 backdrop-blur-xl border border-[var(--border)] px-2.5 py-2 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.32)]"
      >
        <div className="grid grid-cols-5 gap-1.5 items-center">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={tab.onClick}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 rounded-full transition-all duration-100 ease-out active:scale-[0.94] cursor-pointer ${
                  tab.active
                    ? 'bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className={`text-[11px] leading-none tracking-tight ${tab.active ? 'font-bold' : 'font-semibold'}`}>
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
    </>
  );
}

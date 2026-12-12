import React, { useState, useEffect } from 'react';
import { 
  MessageSquare,
  Compass,
  LayoutDashboard, 
  TrendingUp, 
  Package, 
  Truck,
  Layers, 
  ShieldCheck, 
  Receipt, 
  Share2, 
  Settings, 
  ChevronLeft, 
  ChevronRight,
  ChevronDown,
  ShoppingBag,
  Megaphone,
  Sparkles,
  ExternalLink,
  Store,
  CheckCircle2,
  Radio,
  Users,
  X
} from 'lucide-react';
import { useGlobalFilters } from '../context/GlobalFilterContext';
import { api } from '../utils/api';
import ThemeToggle from './ui/ThemeToggle';

export default function Sidebar({ onOpenSyncModal, onOpenSettingsModal, currentUser }) {
  const { activeSection, setActiveSection, channelTab, setChannelTab, isSidebarCollapsed, toggleSidebar, isMobileMenuOpen, closeMobileMenu } = useGlobalFilters();
  const isChannelsActive = activeSection === 'channels' || activeSection === 'shopify' || activeSection === 'shiprocket' || activeSection === 'marketing';
  const [isChannelsExpanded, setIsChannelsExpanded] = useState(true);
  const [connectionsHealth, setConnectionsHealth] = useState({
    connectedCount: null,
    totalCount: null,
    freshness: 'Checking…'
  });

  useEffect(() => {
    let isMounted = true;
    async function checkHealth() {
      try {
        const res = await api.getConnectionsHealth();
        if (isMounted && res) {
          if (Array.isArray(res)) {
            const implemented = res.filter(c => c.isImplemented);
            const connected = implemented.filter(c => c.status === 'CONNECTED').length;
            const total = implemented.length;
            const freshness = implemented.some(c => c.syncFreshness === 'FRESH') ? 'LIVE' : (connected > 0 ? 'SYNCED' : 'OFFLINE');
            setConnectionsHealth({
              connectedCount: connected,
              totalCount: total,
              freshness: freshness
            });
          } else {
            const provValues = Object.values(res.providers || {});
            const connected = provValues.filter(p => p.status === 'CONNECTED').length;
            const total = provValues.length;
            const freshness = res.overallFreshness || (provValues.some(p => (p.dataFreshness || '').toUpperCase() === 'LIVE') ? 'LIVE' : connected ? 'SYNCED' : 'OFFLINE');
            setConnectionsHealth({
              connectedCount: connected,
              totalCount: total,
              freshness: freshness
            });
          }
        }
      } catch (err) {
        if (isMounted) setConnectionsHealth({ connectedCount: null, totalCount: null, freshness: 'Unavailable' });
      }
    }
    checkHealth();
    const interval = setInterval(checkHealth, 30000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [currentUser?.activeTenantId]);

  const navSections = [
    {
      group: 'CORE',
      items: [
        { id: 'chat', label: 'Chat', icon: MessageSquare },
        { id: 'pnl', label: 'P&L Intelligence', icon: TrendingUp },
        { id: 'products', label: 'Products & Costs', icon: Package },
        { id: 'delivery-rates', label: 'Delivery Rates', icon: Truck }
      ]
    },
    {
      group: 'INTELLIGENCE',
      items: [
        { id: 'channels', label: 'Channels', icon: Layers, badge: connectionsHealth.connectedCount == null ? null : `${connectionsHealth.connectedCount} Sources` }
      ]
    },
    {
      group: 'OPERATIONS',
      items: [
        { id: 'costs', label: 'Operating Costs', icon: Receipt },
        { id: 'connections', label: 'Connections Hub', icon: Share2 }
      ]
    },
    {
      group: 'SYSTEM',
      items: [
        { id: 'team', label: 'Team & Access', icon: Users },
        { id: 'settings', label: 'System Settings', icon: Settings }
      ]
    }
  ];

  return (
    <>
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-xs z-40 lg:hidden transition-opacity"
          onClick={closeMobileMenu}
          aria-hidden="true"
        />
      )}
      <aside 
        className={`hidden lg:flex relative z-30 flex-col border-r border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] transition-all duration-200 ease-out select-none ${
          isSidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
      {/* Brand Header */}
      <div className={`h-16 flex items-center border-b border-[var(--border)] bg-[var(--surface)] transition-all duration-200 ${
        isSidebarCollapsed ? 'px-2 justify-center relative' : 'px-4 justify-between'
      }`}>
        {!isSidebarCollapsed ? (
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="h-9 w-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-display font-black text-base shadow-sm shrink-0">
              L
            </div>
            <div className="truncate">
              <div className="flex items-center gap-1.5">
                <span className="font-display font-black text-[var(--text-primary)] text-base tracking-tight">LOOMA</span>
                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold font-mono bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 border border-[var(--border)]">
                  PRO
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] font-medium truncate">Commerce Intelligence</p>
            </div>
          </div>
        ) : (
          <button
            onClick={toggleSidebar}
            className="group relative flex items-center justify-center cursor-pointer p-1 rounded-xl hover:bg-[var(--hover)] transition-all"
            title="Expand Sidebar"
            aria-label="Expand Sidebar"
          >
            <div className="h-9 w-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-display font-black text-base shadow-sm transition-transform group-hover:scale-105">
              L
            </div>
            <div className="absolute -right-1 -bottom-1 h-4 w-4 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center shadow-xs">
              <ChevronRight className="w-2.5 h-2.5 text-[var(--text-muted)] group-hover:text-[var(--text-primary)]" />
            </div>
          </button>
        )}

        {!isSidebarCollapsed && (
          <div className="flex items-center gap-1">
            <button
              onClick={toggleSidebar}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] transition hidden lg:flex border border-transparent hover:border-[var(--border)] cursor-pointer"
              title="Collapse Sidebar"
              aria-label="Collapse Sidebar"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={closeMobileMenu}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] transition flex lg:hidden border border-transparent hover:border-[var(--border)] cursor-pointer active:scale-[0.98]"
              title="Close Menu"
              aria-label="Close Menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Tenant / Workspace Context Pill */}
      {!isSidebarCollapsed && (
        <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface-subtle)]/40 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 truncate">
              <Store className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
              <span className="font-bold text-[var(--text-primary)] truncate">
                {currentUser?.activeTenantId || currentUser?.tenantId || 'Workspace'}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              {connectionsHealth.freshness}
            </span>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] font-medium pt-0.5">
            <span>Data Sources</span>
            <span className="text-[var(--text-secondary)] font-semibold font-mono text-[10px]">
              {connectionsHealth.connectedCount == null ? '—' : `${connectionsHealth.connectedCount} of ${connectionsHealth.totalCount} active`}
            </span>
          </div>
        </div>
      )}

      {/* Navigation Sections */}
      <div className="flex-1 overflow-y-auto py-2.5 sm:py-4 px-2.5 space-y-3 sm:space-y-5 scrollbar-thin">
        {navSections.map(section => (
          <div key={section.group} className="space-y-1">
            {!isSidebarCollapsed && (
              <h4 className="px-3 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                {section.group}
              </h4>
            )}
            {section.items.map(item => {
              const Icon = item.icon;
              const isActive = activeSection === item.id || 
                ((item.id === 'chat' || item.id === 'overview') && (activeSection === 'chat' || activeSection === 'overview')) ||
                (item.id === 'pnl' && (activeSection === 'pnl' || activeSection === 'settled-projected')) ||
                (item.id === 'channels' && isChannelsActive) ||
                (item.id === 'costs' && activeSection === 'manual-costs') ||
                (item.id === 'settings' && (activeSection === 'system-settings' || activeSection === 'settings'));

              const channelTruths = [
                {
                  id: 'shopify',
                  label: 'Sales Truth',
                  role: 'Commerce',
                  provider: 'Shopify',
                  icon: ShoppingBag
                },
                {
                  id: 'shiprocket',
                  label: 'Fulfillment Truth',
                  role: 'Logistics',
                  provider: 'Couriers',
                  icon: Truck
                },
                {
                  id: 'marketing',
                  label: 'Marketing Truth',
                  role: 'Advertising',
                  provider: 'Meta Ads',
                  icon: Megaphone
                }
              ];

              if (item.id === 'channels') {
                if (isSidebarCollapsed) {
                  return (
                    <div key={item.id} className="relative group flex justify-center">
                      <button
                        onClick={() => {
                          setActiveSection(channelTab || 'shopify');
                        }}
                        title="Channel Intelligence (Three Truths)"
                        className={`w-full flex items-center justify-center p-2 rounded-xl text-xs transition-all ${
                          isChannelsActive
                            ? 'bg-[var(--brand-primary)] text-white shadow-sm font-bold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                        }`}
                      >
                        <Icon className={`w-4 h-4 shrink-0 ${isChannelsActive ? 'text-white' : 'text-[var(--text-muted)]'}`} />
                      </button>

                      {/* Flyout popover for collapsed sidebar */}
                      <div className="absolute left-full top-0 ml-2.5 hidden group-hover:flex flex-col w-56 bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-xl p-2 z-50 space-y-1 animate-fade-in">
                        <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono border-b border-[var(--border)] pb-1.5 mb-1">
                          The Three Truths
                        </div>
                        {channelTruths.map(t => {
                          const isTruthActive = isChannelsActive && (channelTab === t.id || activeSection === t.id);
                          const TIcon = t.icon;
                          return (
                            <button
                              key={t.id}
                              onClick={() => {
                                setActiveSection(t.id);
                                if (setChannelTab) setChannelTab(t.id);
                                closeMobileMenu();
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs transition-all text-left cursor-pointer active:scale-[0.98] ${
                                isTruthActive
                                  ? 'bg-[var(--brand-primary)] text-white font-bold'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <TIcon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{t.label}</span>
                              </div>
                              <span className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-bold ${
                                isTruthActive ? 'bg-white/20 text-white' : 'bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                              }`}>
                                {t.provider}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={item.id} className="space-y-1">
                    <button
                      onClick={() => {
                        setIsChannelsExpanded(!isChannelsExpanded);
                        if (!isChannelsActive) {
                          setActiveSection(channelTab || 'shopify');
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-[0.98] ${
                        isChannelsActive
                          ? 'bg-[var(--surface-subtle)] text-[var(--text-primary)] font-bold border border-[var(--border)] shadow-2xs'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        <Icon className={`w-4 h-4 shrink-0 ${isChannelsActive ? 'text-emerald-500' : 'text-[var(--text-muted)]'}`} />
                        <span className="truncate">{item.label}</span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.badge && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]">
                            {item.badge}
                          </span>
                        )}
                        <ChevronDown className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-200 ${isChannelsExpanded ? 'rotate-180 text-[var(--text-primary)]' : ''}`} />
                      </div>
                    </button>

                    {/* Accordion Sub-Menu of the Three Truths */}
                    {isChannelsExpanded && (
                      <div className="pl-3 pr-1 py-1 space-y-1 border-l-2 border-[var(--border)] ml-3.5 animate-fade-in">
                        {channelTruths.map(t => {
                          const isTruthActive = isChannelsActive && (channelTab === t.id || activeSection === t.id);
                          const TIcon = t.icon;
                          return (
                            <button
                              key={t.id}
                              onClick={() => {
                                setActiveSection(t.id);
                                if (setChannelTab) setChannelTab(t.id);
                                closeMobileMenu();
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer active:scale-[0.98] ${
                                isTruthActive
                                  ? 'bg-[var(--brand-primary)] text-white font-bold shadow-2xs'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                              }`}
                            >
                              <div className="flex items-center gap-2 truncate">
                                <TIcon className={`w-3.5 h-3.5 shrink-0 ${isTruthActive ? 'text-white' : 'text-[var(--text-muted)]'}`} />
                                <span className="truncate">{t.label}</span>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <span className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-bold ${
                                  isTruthActive
                                    ? 'bg-white/20 text-white'
                                    : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]'
                                }`}>
                                  {t.provider}
                                </span>
                                <span className={`w-1.5 h-1.5 rounded-full ${isTruthActive ? 'bg-white' : 'bg-emerald-500'}`} />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.id === 'costs') setActiveSection('costs');
                    else if (item.id === 'settings') setActiveSection('settings');
                    else if (item.id === 'team') setActiveSection('team');
                    else setActiveSection(item.id);
                    closeMobileMenu();
                  }}
                  title={isSidebarCollapsed ? item.label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-1.5 sm:py-2 rounded-xl text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-[var(--brand-primary)] text-white shadow-sm font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                  } ${isSidebarCollapsed ? 'justify-center px-0' : 'justify-between'}`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[var(--text-muted)]'}`} />
                    {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </div>

                  {!isSidebarCollapsed && item.badge && (
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                      isActive 
                        ? 'bg-white/20 text-white' 
                        : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]'
                    }`}>
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Bottom Footer: Segmented Theme Switcher */}
      <div className="p-3 border-t border-[var(--border)] bg-[var(--surface)] flex items-center justify-center">
        <ThemeToggle isCompact={isSidebarCollapsed} />
      </div>
    </aside>
    </>
  );
}

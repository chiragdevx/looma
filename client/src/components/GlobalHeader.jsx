import React, { useState, useEffect, useRef } from 'react';
import { 
  Calendar, 
  ChevronDown, 
  LogOut, 
  Check,
  User,
  RefreshCw,
  Sparkles,
  Store,
  ShoppingBag,
  Truck,
  Megaphone,
  ChevronRight,
  Menu,
  Plus
} from 'lucide-react';
import { useGlobalFilters } from '../context/GlobalFilterContext';
import { api } from '../utils/api';
import ProductSelector from './ProductSelector';
import GlobalSyncControl from './GlobalSyncControl';
import DateRangePicker from './DateRangePicker';
import NotificationCenter from './common/NotificationCenter';

const CHANNEL_TRUTHS = [
  { id: 'shopify', label: 'Sales Truth', role: 'Commerce Engine', provider: 'Shopify', icon: ShoppingBag },
  { id: 'shiprocket', label: 'Fulfillment Truth', role: 'Logistics Engine', provider: 'Couriers', icon: Truck },
  { id: 'marketing', label: 'Marketing Truth', role: 'Advertising Engine', provider: 'Meta Ads', icon: Megaphone }
];

export default function GlobalHeader({ currentUser, onLogout, onWorkspaceCreated, onWorkspaceSwitched, onOpenSyncModal, onOpenSettingsModal }) {
  const { 
    activeSection,
    setActiveSection,
    channelTab,
    setChannelTab,
    datePreset, 
    setDatePreset, 
    startDate, 
    endDate, 
    setCustomDates,
    toggleMobileMenu
  } = useGlobalFilters();

  const [isDateOpen, setIsDateOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isChannelDropdownOpen, setIsChannelDropdownOpen] = useState(false);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const dateDropdownRef = useRef(null);
  const dateTriggerRef = useRef(null);
  const profileRef = useRef(null);
  const channelDropdownRef = useRef(null);

  useEffect(() => {
    if (!isDateOpen) return;
    const handleOutsideClick = (e) => {
      if (
        dateDropdownRef.current && 
        !dateDropdownRef.current.contains(e.target) &&
        dateTriggerRef.current &&
        !dateTriggerRef.current.contains(e.target)
      ) {
        setIsDateOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') { setIsDateOpen(false); dateTriggerRef.current?.focus(); }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDateOpen]);

  useEffect(() => {
    if (!isProfileOpen) return;
    const handleOutsideClick = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) setIsProfileOpen(false);
    };
    const handleKeyDown = (e) => { if (e.key === 'Escape') setIsProfileOpen(false); };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isProfileOpen]);

  useEffect(() => {
    if (!isChannelDropdownOpen) return;
    const handleOutsideClick = (e) => {
      if (channelDropdownRef.current && !channelDropdownRef.current.contains(e.target)) {
        setIsChannelDropdownOpen(false);
      }
    };
    const handleKeyDown = (e) => { if (e.key === 'Escape') setIsChannelDropdownOpen(false); };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isChannelDropdownOpen]);

  const datePresetLabels = {
    today: 'Today', yesterday: 'Yesterday', last_7d: 'Last 7 Days',
    last_14d: 'Last 14 Days', last_30d: 'Last 30 Days', this_month: 'This Month',
    last_month: 'Last Month', all: 'All Time', custom: 'Custom Range'
  };

  const currentTruthId = activeSection === 'shiprocket' ? 'shiprocket' : (activeSection === 'marketing' || activeSection === 'ad-canvas') ? 'marketing' : (channelTab || 'shopify');
  const currentTruth = CHANNEL_TRUTHS.find(t => t.id === currentTruthId) || CHANNEL_TRUTHS[0];

  const getSectionTitle = () => {
    switch (activeSection) {
      case 'chat':
      case 'overview':
        return 'Chat';
      case 'pnl':
      case 'settled-projected':
        return 'P&L Intelligence';
      case 'products': return 'Products & Unit Economics';
      case 'product-360': return 'Product 360° Explorer';
      case 'delivery-rates':
      case 'delivery':
        return 'Delivery Rates Engine';
      case 'channels':
      case 'shopify':
      case 'shiprocket':
      case 'marketing':
      case 'ad-canvas':
        return 'Channels Intelligence';
      case 'data-health': return 'Financial Data Health';
      case 'costs':
      case 'manual-costs':
        return 'Operating Costs';
      case 'connections': return 'Connections Hub';
      case 'team': return 'Team & Access';
      case 'settings':
      case 'system-settings':
        return 'System Settings';
      default: return 'Chat';
    }
  };

  const formatShortDateRange = (start, end) => {
    if (!start || !end) return '';
    try {
      const [sY, sM, sD] = start.split('-').map(Number);
      const [eY, eM, eD] = end.split('-').map(Number);
      const s = new Date(Date.UTC(sY, sM - 1, sD));
      const e = new Date(Date.UTC(eY, eM - 1, eD));
      const sMonth = s.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      const eMonth = e.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      if (sMonth === eMonth && sY === eY) return `${sMonth} ${sD} - ${eD}`;
      return `${sMonth} ${sD} - ${eMonth} ${eD}`;
    } catch (err) { return `${start} - ${end}`; }
  };

  const handleSelectPreset = (key) => {
    setDatePreset(key);
    setIsDateOpen(false);
    dateTriggerRef.current?.focus();
  };

  const userInitial = (currentUser?.name || currentUser?.email || 'A')[0].toUpperCase();
  const userWorkspaces = Array.isArray(currentUser?.workspaces) && currentUser.workspaces.length > 0
    ? currentUser.workspaces
    : (Array.isArray(currentUser?.tenants) ? currentUser.tenants.map(t => ({ id: t, name: t, role: currentUser?.role || 'admin' })) : []);

  const handleSwitchWorkspace = async (tenantId) => {
    if (!tenantId || tenantId === currentUser?.activeTenantId || workspaceLoading) return;
    setWorkspaceLoading(true);
    try {
      const res = await api.switchWorkspace({ tenantId });
      setIsProfileOpen(false);
      if (onWorkspaceSwitched) onWorkspaceSwitched(res.user);
    } catch (err) {
      console.warn('Workspace switch failed:', err.message);
    } finally {
      setWorkspaceLoading(false);
    }
  };

  const handleCreateWorkspaceInline = async (e) => {
    e.preventDefault();
    const clean = newWorkspaceName.trim();
    if (clean.length < 2 || workspaceLoading) return;
    setWorkspaceLoading(true);
    try {
      const res = await api.createWorkspace({ name: clean });
      setNewWorkspaceName('');
      setIsCreatingWorkspace(false);
      setIsProfileOpen(false);
      if (onWorkspaceCreated) onWorkspaceCreated(res.user, res.workspace);
    } catch (err) {
      console.warn('Create workspace failed:', err.message);
    } finally {
      setWorkspaceLoading(false);
    }
  };

  return (
    <header
      className="h-16 w-full max-w-full backdrop-blur-md border-b border-[var(--border)] px-2.5 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30 shadow-2xs select-none transition-colors duration-200 relative"
      style={{ backgroundColor: 'color-mix(in srgb, var(--surface) 88%, transparent)' }}
    >
      {/* Left: Mobile Brand Badge (on P&L) + Active Workspace Title */}
      <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 flex-1 overflow-hidden">
        {(activeSection === 'pnl' || activeSection === 'settled-projected') ? (
          <div className="flex items-center gap-2 shrink-0">
            <div className="lg:hidden h-6 w-6 rounded-md bg-emerald-600 text-white flex items-center justify-center font-display font-black text-xs shadow-xs">
              L
            </div>
            <span className="lg:hidden font-display font-black text-sm tracking-tight text-[var(--text-primary)]">
              LOOMA
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            {['channels', 'shopify', 'shiprocket', 'marketing', 'ad-canvas'].includes(activeSection) ? (
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0" ref={channelDropdownRef}>
                <button
                  onClick={() => {
                    setActiveSection(channelTab || 'shopify');
                  }}
                  className="hidden sm:inline-block text-base sm:text-lg font-display font-extrabold text-[var(--text-secondary)] hover:text-[var(--text-primary)] tracking-tight truncate transition cursor-pointer"
                >
                  Channels
                </button>
                <span className="hidden sm:inline-block text-[var(--text-muted)] font-mono text-sm">/</span>
                <div className="relative min-w-0">
                  <button
                    onClick={() => setIsChannelDropdownOpen(!isChannelDropdownOpen)}
                    className="btn-tactile inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--hover)] border border-[var(--border)] text-[var(--text-primary)] transition-all cursor-pointer active:scale-[0.98] max-w-full"
                    title="Switch Truth Channel"
                  >
                    {React.createElement(currentTruth.icon, { className: "w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-500 shrink-0" })}
                    <span className="font-extrabold text-xs sm:text-base tracking-tight truncate">{currentTruth.label}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface)] text-[var(--text-muted)] border border-[var(--border)] hidden sm:inline-block">
                      {currentTruth.provider}
                    </span>
                    <ChevronDown className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${isChannelDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isChannelDropdownOpen && (
                    <div
                      className="popover-spring absolute left-0 mt-2 w-64 rounded-2xl backdrop-blur-2xl border border-[var(--border)] shadow-2xl p-2 z-50 animate-in fade-in duration-150"
                      style={{ backgroundColor: 'color-mix(in srgb, var(--surface) 88%, transparent)' }}
                    >
                      <div className="px-3 py-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border)] mb-1">
                        The Three Truths
                      </div>
                      {CHANNEL_TRUTHS.map((truth) => {
                        const Icon = truth.icon;
                        const isSelected = truth.id === currentTruthId;
                        return (
                          <button
                            key={truth.id}
                            onClick={() => {
                              setActiveSection(truth.id);
                              if (setChannelTab) setChannelTab(truth.id);
                              setIsChannelDropdownOpen(false);
                            }}
                            className={`btn-tactile w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-xs transition-all text-left cursor-pointer active:scale-[0.98] ${
                              isSelected
                                ? 'bg-[var(--brand-primary)] text-white font-bold shadow-xs'
                                : 'text-[var(--text-primary)] hover:bg-[var(--hover)]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <Icon className={`w-4 h-4 ${isSelected ? 'text-white' : 'text-emerald-500'}`} />
                              <div>
                                <div className="font-bold leading-tight">{truth.label}</div>
                                <div className={`text-[10px] ${isSelected ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                                  {truth.provider}
                                </div>
                              </div>
                            </div>
                            {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <h2 className="text-base sm:text-lg font-display font-extrabold text-[var(--text-primary)] tracking-tight truncate">
                {getSectionTitle()}
              </h2>
            )}
          </div>
        )}
      </div>

      {/* Right: Date Picker + Multi-Channel Sync + Profile */}
      <div className="flex items-center justify-end gap-1 sm:gap-2.5 shrink-0">
        
        {/* Meta Ads-Style Global Date Range Picker (only shown on date-filtered analytics workspaces) */}
        {['overview', 'pnl', 'settled-projected', 'channels', 'shopify', 'shiprocket', 'marketing', 'products', 'product-360', 'delivery-rates', 'delivery', 'costs', 'manual-costs', 'data-health'].includes(activeSection) && (
          <DateRangePicker />
        )}

        {/* Global Contextual Sync Control */}
        <GlobalSyncControl onOpenAdvancedModal={onOpenSyncModal} />

        {/* Top-Right Notification Center */}
        <NotificationCenter />

        {/* User Profile Menu */}
        <div className="relative shrink-0" ref={profileRef}>
          <button
            onClick={() => setIsProfileOpen(!isProfileOpen)}
            className="btn-tactile flex items-center gap-2 p-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] hover:border-[var(--border-strong)] transition-all shadow-2xs cursor-pointer"
            aria-label="User Profile Menu"
          >
            <div className="h-7 w-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-display font-bold text-xs shadow-xs">
              {userInitial}
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] hidden sm:block" />
          </button>

          {isProfileOpen && (
            <div className="popover-spring absolute right-0 mt-2 w-72 rounded-2xl bg-[var(--surface)]/95 backdrop-blur-xl border border-[var(--border)] shadow-xl p-2 z-50 animate-in fade-in duration-150">
              <div className="px-3 py-2.5 border-b border-[var(--border)] bg-[var(--surface-subtle)]/50 rounded-xl mb-1.5">
                <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                  {currentUser?.name || 'Authenticated User'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                  {currentUser?.email}
                </div>
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 border border-[var(--border)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                    <span>{currentUser?.activeTenantId || currentUser?.tenantId || 'Workspace'}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-[var(--border)]">
                    {currentUser?.role || currentUser?.tenantRole || 'basic_access'}
                  </span>
                </div>
              </div>

              {/* Workspaces Switcher & Creator */}
              <div className="px-1.5 py-1.5 border-b border-[var(--border)] mb-1.5 space-y-1">
                <div className="flex items-center justify-between px-1.5 py-0.5">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Workspaces
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsCreatingWorkspace(!isCreatingWorkspace)}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--brand-primary)] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>New</span>
                  </button>
                </div>

                {isCreatingWorkspace && (
                  <form onSubmit={handleCreateWorkspaceInline} className="p-1.5 space-y-1.5 bg-[var(--surface-subtle)] rounded-xl border border-[var(--border)]">
                    <input
                      type="text"
                      value={newWorkspaceName}
                      onChange={(e) => setNewWorkspaceName(e.target.value)}
                      placeholder="New brand name..."
                      autoFocus
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => { setIsCreatingWorkspace(false); setNewWorkspaceName(''); }}
                        className="px-2 py-1 text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={workspaceLoading || newWorkspaceName.trim().length < 2}
                        className="px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-white text-[10px] font-bold disabled:opacity-50 cursor-pointer"
                      >
                        {workspaceLoading ? 'Creating...' : 'Create'}
                      </button>
                    </div>
                  </form>
                )}

                <div className="max-h-36 overflow-y-auto space-y-0.5">
                  {userWorkspaces.map((ws) => {
                    const isActive = ws.id === currentUser?.activeTenantId;
                    return (
                      <button
                        key={ws.id}
                        type="button"
                        disabled={workspaceLoading}
                        onClick={() => handleSwitchWorkspace(ws.id)}
                        className={`btn-tactile w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs transition cursor-pointer ${
                          isActive
                            ? 'bg-[var(--brand-primary-subtle)] text-[var(--text-primary)] font-bold'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--hover)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Store className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                          <span className="truncate">{ws.name}</span>
                        </div>
                        {isActive && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <button
                  onClick={() => { setIsProfileOpen(false); onLogout(); }}
                  className="btn-tactile w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>

      </div>

    </header>
  );
}

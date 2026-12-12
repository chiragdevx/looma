import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Lock, 
  Palette, 
  Users,
  Share2,
  Sliders,
  Check
} from 'lucide-react';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import SectionCard from '../ui/SectionCard';
import Tabs from '../ui/Tabs';
import ThemeToggle from '../ui/ThemeToggle';
import TeamManagementTab from '../team/TeamManagementTab';
import ConnectionsView from './ConnectionsView';

const ACCENT_PRESETS = [
  { id: 'emerald', label: 'Emerald', primary: '#059669', hover: '#047857', subtle: 'rgba(5, 150, 105, 0.12)' },
  { id: 'blue', label: 'Ocean Blue', primary: '#2563EB', hover: '#1D4ED8', subtle: 'rgba(37, 99, 235, 0.12)' },
  { id: 'indigo', label: 'Indigo', primary: '#4F46E5', hover: '#4338CA', subtle: 'rgba(79, 70, 229, 0.12)' },
  { id: 'amber', label: 'Amber Gold', primary: '#D97706', hover: '#B45309', subtle: 'rgba(217, 119, 6, 0.12)' },
  { id: 'rose', label: 'Crimson Rose', primary: '#E11D48', hover: '#BE123C', subtle: 'rgba(225, 29, 72, 0.12)' }
];

export default function SystemSettingsView({ currentUser, showToast, initialTab = 'integrations', onOpenSettingsModal }) {
  const { setActiveSection } = useGlobalFilters();
  const canEdit = ['admin', 'owner', 'manager'].includes(String(currentUser?.tenantRole || currentUser?.role || '').toLowerCase());
  const [selectedAccent, setSelectedAccent] = useState(() => localStorage.getItem('looma_accent_color') || 'emerald');

  const applyAccentPreset = (preset) => {
    setSelectedAccent(preset.id);
    localStorage.setItem('looma_accent_color', preset.id);
    document.documentElement.style.setProperty('--brand-primary', preset.primary);
    document.documentElement.style.setProperty('--brand-primary-hover', preset.hover);
    document.documentElement.style.setProperty('--brand-primary-subtle', preset.subtle);
    if (showToast) showToast(`Accent color updated to ${preset.label}`);
  };
  const [activeTab, setActiveTabState] = useState(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('tab');
      if (p && ['integrations', 'team', 'appearance', 'workspace'].includes(p)) return p;
      try {
        const saved = localStorage.getItem('looma_settings_tab');
        if (saved && ['integrations', 'team', 'appearance', 'workspace'].includes(saved)) return saved;
      } catch (e) {}
    }
    return initialTab;
  });

  useEffect(() => {
    if (initialTab && initialTab !== activeTab) {
      setActiveTabState(initialTab);
    }
  }, [initialTab]);

  const handleTabChange = (tab) => {
    setActiveTabState(tab);
    try {
      localStorage.setItem('looma_settings_tab', tab);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', tab);
        window.history.replaceState(null, '', url.pathname + url.search);
      }
    } catch (e) {}
    if (tab === 'team') {
      if (setActiveSection) setActiveSection('team');
    }
  };

  const tabs = [
    { id: 'integrations', label: 'Integrations & APIs', icon: Share2 },
    { id: 'team', label: 'Team & Access', icon: Users },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'workspace', label: 'Workspace & Security', icon: ShieldCheck }
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto space-y-6">
      
      {/* Minimal Settings Tab Switcher */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <Tabs 
          tabs={tabs}
          activeTab={activeTab}
          onChange={handleTabChange}
        />
        {canEdit && (
          <button type="button" onClick={onOpenSettingsModal} disabled={!onOpenSettingsModal} className="gp-button-secondary">
            <Sliders className="h-4 w-4" aria-hidden="true" />
            Business settings
          </button>
        )}
      </div>

      {/* Tab 0: Integrations & Multi-Tenant Channels */}
      {activeTab === 'integrations' && (
        <ConnectionsView embedded={true} />
      )}

      {/* Tab 1: Team & Role-Based Access Control */}
      {activeTab === 'team' && (
        <TeamManagementTab currentUser={currentUser} showToast={showToast} />
      )}

      {/* Tab 2: Appearance & Theme */}
      {activeTab === 'appearance' && (
        <SectionCard
          title="Theme & Visual Appearance"
          subtitle="Select your preferred display theme and color environment"
        >
          <div className="space-y-6 max-w-xl text-xs">
            <div>
              <label className="block font-bold text-[var(--text-primary)] mb-2">
                Active Theme Mode
              </label>
              <div className="flex items-center gap-4">
                <ThemeToggle isCompact={false} />
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-2">
                Auto mode matches your operating system preference. Preference is persisted locally with zero startup flash.
              </p>
            </div>

            <div className="pt-4 border-t border-[var(--border)]">
              <div className="text-xs font-bold text-[var(--text-primary)]">Workspace Brand Accent</div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                Customize the primary highlight color across buttons, active tabs, and indicators.
              </p>
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {ACCENT_PRESETS.map((preset) => {
                  const isSelected = selectedAccent === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyAccentPreset(preset)}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-left transition-all active:scale-[0.98] cursor-pointer ${
                        isSelected
                          ? 'border-[var(--text-primary)] bg-[var(--surface-subtle)] shadow-xs'
                          : 'border-[var(--border)] hover:border-[var(--border-strong)] bg-[var(--surface)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-4 h-4 rounded-full shrink-0 shadow-xs"
                          style={{ backgroundColor: preset.primary }}
                        />
                        <span className="text-[11px] font-bold text-[var(--text-primary)] truncate">
                          {preset.label}
                        </span>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[var(--text-primary)] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Tab 3: Workspace & Security */}
      {activeTab === 'workspace' && (
        <SectionCard
          title="Tenant Isolation & Security Posture"
          subtitle="Deterministic workspace scoping and secret masking"
        >
          <div className="space-y-4 max-w-xl text-xs">
            <div className="p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 space-y-2">
              <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="w-5 h-5" />
                <span>Strict Tenant-Scoped Data Access</span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                All financial operations, cost rules, and ledger calculations are strictly bound to verified server-authorized workspace memberships. Cross-tenant queries are prevented by server-enforced workspace authorization.
              </p>
            </div>

            <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] space-y-1">
              <div className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
                <Lock className="w-4 h-4 text-[var(--brand-primary)]" />
                <span>Zero Secret Exposure Policy</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                OAuth tokens, passwords, and API bearer headers are never transmitted to client view components or exposed in error summaries.
              </p>
            </div>
          </div>
        </SectionCard>
      )}

    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Save, Sliders, X } from 'lucide-react';
import { useGlobalFilters } from '../context/GlobalFilterContext';
import { api } from '../utils/api';
import { channelConnections, isConnectedChannel } from '../utils/channelCategories';
import ProviderLogo from './ui/ProviderLogo';

function settingsForm(settings) {
  const percent = value => value == null ? '' : String(Number((value * 100).toFixed(4)));
  return {
    pg_fee_rate: percent(settings?.pg_fee_rate),
    magic_checkout_fee_rate: percent(settings?.magic_checkout_fee_rate),
    ndr_recovery_rate: percent(settings?.ndr_recovery_rate),
    default_gst_slab: String(settings?.default_gst_slab ?? ''),
    target_net_roi: percent(settings?.target_net_roi ?? 0.15)
  };
}

export default function SettingsModal({
  onClose,
  settings,
  onSaveSettings
}) {
  const { setActiveSection } = useGlobalFilters();
  const [initialForm] = useState(() => settingsForm(settings));
  const [form, setForm] = useState(initialForm);
  const [integrations, setIntegrations] = useState(null);
  const changes = Object.entries(form).filter(([key, value]) => value !== initialForm[key]);

  useEffect(() => {
    let cancelled = false;
    api.getConnections()
      .then(result => {
        if (!cancelled) setIntegrations(channelConnections(result).filter(connection => connection.isImplemented));
      })
      .catch(() => {
        if (!cancelled) setIntegrations([]);
      });
    return () => { cancelled = true; };
  }, []);

  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaveError(null);
    setIsSaving(true);
    try {
      if (onSaveSettings) {
        const values = Object.fromEntries(changes.map(([key, value]) => {
          if (key === 'default_gst_slab') return [key, Number(value)];
          if (key === 'ndr_recovery_rate' && value === '') return [key, null];
          return [key, Number(value) / 100];
        }));
        await onSaveSettings(values);
      }
      setIsSaved(true);
      setTimeout(() => {
        setIsSaved(false);
        onClose();
      }, 1200);
    } catch (e) {
      setSaveError(e.message || 'Settings could not be saved.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div role="dialog" aria-modal="true" aria-labelledby="business-settings-title" className="bg-[var(--surface)] rounded-3xl shadow-2xl border border-[var(--border)] w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface)]">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-forest text-ecru flex items-center justify-center shadow-xs">
              <Sliders className="h-5 w-5" />
            </div>
            <div>
              <h2 id="business-settings-title" className="text-base font-display font-bold text-[var(--text-primary)]">System Financial Rules</h2>
              <p className="text-xs text-[var(--text-muted)]">Configure payment fees and check connector status</p>
            </div>
          </div>
          <button 
            type="button"
            aria-label="Close business settings"
            onClick={onClose}
            className="h-8 w-8 rounded-full hover:bg-[var(--hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 text-xs">
          <div className="space-y-3">
            <h3 className="text-[10px] font-mono font-bold text-[var(--text-muted)] uppercase tracking-wider">Active Cloud Integrations</h3>
            <div className="grid grid-cols-1 gap-2.5">
              {integrations?.map(connection => (
                <div key={connection.provider} className="flex items-center justify-between gap-3 p-3.5 bg-[var(--surface-subtle)] rounded-2xl border border-[var(--border)]">
                  <div className="flex items-center gap-2">
                    <ProviderLogo provider={connection.provider} size="xs" />
                    <span className="font-bold text-[var(--text-primary)]">{connection.displayName}</span>
                    <span className="text-[var(--text-muted)]">
                      {connection.scopeRequired ? 'Scope required' : isConnectedChannel(connection) ? 'Connected' : connection.status === 'ERROR' ? 'Needs attention' : 'Not connected'}
                    </span>
                  </div>
                  <button type="button" className="gp-button-secondary text-[11px] py-1 px-2.5"
                    onClick={() => { onClose(); setActiveSection('connections'); }}>Manage</button>
                </div>
              ))}
              {integrations?.length === 0 && <p className="text-[var(--text-muted)]">Connection status unavailable.</p>}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5 pt-2 border-t border-[var(--border)]">

            <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-[var(--text-primary)]">Commercial Financial Cost Rules</div>
                <div className="text-[11px] text-[var(--text-muted)]">Active rules in Costs & Fees take priority over the gateway and checkout rates below.</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setActiveSection('costs');
                }}
                className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--brand-primary)] hover:bg-[var(--surface-subtle)] transition-colors inline-flex items-center gap-1"
              >
                <span>Manage Costs & Fees</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="business-pg-rate" className="block text-[var(--text-primary)] mb-1 font-bold">Payment Gateway Rate (Prepaid)</label>
                <div className="relative">
                  <input
                    id="business-pg-rate"
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    placeholder="Not set"
                    required={initialForm.pg_fee_rate !== ''}
                    value={form.pg_fee_rate}
                    onChange={(e) => setForm({ ...form, pg_fee_rate: e.target.value })}
                    className="gp-input w-full font-sans text-xs pr-8"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] text-xs font-bold font-sans">
                    %
                  </span>
                </div>
                <span className="text-[10px] text-[var(--text-muted)] mt-1 block">Type 2 for 2% (Prepaid orders only)</span>
              </div>

              <div>
                <label htmlFor="business-checkout-rate" className="block text-[var(--text-primary)] mb-1 font-bold">Fast / Magic Checkout Fee Rate</label>
                <div className="relative">
                  <input
                    id="business-checkout-rate"
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    placeholder="Not set"
                    required={initialForm.magic_checkout_fee_rate !== ''}
                    value={form.magic_checkout_fee_rate}
                    onChange={(e) => setForm({ ...form, magic_checkout_fee_rate: e.target.value })}
                    className="gp-input w-full font-sans text-xs pr-8"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] text-xs font-bold font-sans">
                    %
                  </span>
                </div>
                <span className="text-[10px] text-[var(--text-muted)] mt-1 block">Type 0.65 for 0.65% (Magic orders)</span>
              </div>

              <div>
                <label htmlFor="business-ndr-rate" className="block text-[var(--text-primary)] mb-1 font-bold">Shiprocket NDR Recovery Override</label>
                <div className="relative">
                  <input
                    id="business-ndr-rate"
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    placeholder="Automatic"
                    value={form.ndr_recovery_rate}
                    onChange={(e) => setForm({ ...form, ndr_recovery_rate: e.target.value })}
                    className="gp-input w-full font-sans text-xs pr-8"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] text-xs font-bold font-sans">
                    %
                  </span>
                </div>
                <span className="text-[10px] text-[var(--text-muted)] mt-1 block">Leave blank to use the observed recovery rate.</span>
              </div>

              <div>
                <label htmlFor="business-roi-target" className="block text-[var(--text-primary)] mb-1 font-bold">Target Marketing Net ROI (Best Ads Threshold)</label>
                <div className="relative">
                  <input
                    id="business-roi-target"
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    required
                    value={form.target_net_roi}
                    onChange={(e) => setForm({ ...form, target_net_roi: e.target.value })}
                    className="gp-input w-full font-sans text-xs pr-8"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] text-xs font-bold font-sans">
                    %
                  </span>
                </div>
                <span className="text-[10px] text-[var(--text-muted)] mt-1 block">Ads delivering above this net margin qualify as Best Performing.</span>
              </div>

              <div>
                <label htmlFor="business-gst-default" className="block text-[var(--text-primary)] mb-1 font-bold">New SKU Default Selection</label>
                <select
                  id="business-gst-default"
                  value={form.default_gst_slab}
                  onChange={(e) => setForm({ ...form, default_gst_slab: e.target.value })}
                  className="gp-input w-full text-xs font-medium"
                >
                  <option value="" disabled>Not set</option>
                  <option value={0.18}>18% Standard GST</option>
                  <option value={0.05}>5% GST (Apparel / Fitness &lt; ₹1000)</option>
                  <option value={0.03}>3% GST (Jewelry / Metals)</option>
                  <option value={0}>0% GST</option>
                </select>
                <span className="text-[10px] text-[var(--text-muted)] mt-1 block">Products still require their own configured tax rates.</span>
              </div>
            </div>

            {/* Footer Save Button */}
            <div className="pt-4 border-t border-[var(--border)] flex items-center justify-between">
              <span className="text-[11px] text-[var(--text-muted)]">
                {saveError ? <span role="alert">{saveError}</span> : isSaved ? '✓ Settings saved' : 'Applies to this workspace’s calculations'}
              </span>
              <button
                type="submit"
                disabled={isSaving || isSaved || !changes.length}
                className="gp-button-primary text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{isSaved ? 'Saved!' : isSaving ? 'Saving…' : 'Save Settings'}</span>
              </button>
            </div>

          </form>

        </div>
      </div>
    </div>
  );
}

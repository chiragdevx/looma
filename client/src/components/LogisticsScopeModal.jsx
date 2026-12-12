import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Truck, 
  Check, 
  Save, 
  AlertCircle, 
  RefreshCw, 
  MapPin, 
  Filter, 
  CheckCircle2, 
  ChevronDown, 
  ChevronUp, 
  ShieldCheck, 
  Layers,
  Store,
  Info
} from 'lucide-react';
import { api } from '../utils/api';
import StatusBadge from './ui/StatusBadge';
import ProviderLogo from './ui/ProviderLogo';

/**
 * LogisticsScopeModal
 * Universal Multi-Tenant Logistics Scope Configuration Modal
 * 
 * Supports dynamic live discovery of Shiprocket channels & pickup locations,
 * per-channel location restrictions, instant inclusion preview, and tenant-level scope persistence.
 */
export default function LogisticsScopeModal({
  isOpen,
  onClose,
  provider = 'shiprocket',
  onScopeSaved
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [discoveryError, setDiscoveryError] = useState(null);

  // Discovered Metadata
  const [channels, setChannels] = useState([]);
  const [pickupLocations, setPickupLocations] = useState([]);

  // Selected Scope State: Map<channelId, { selected: boolean, pickupLocations: string[] | null }>
  const [selectedChannels, setSelectedChannels] = useState({});
  const [expandedChannels, setExpandedChannels] = useState({});

  // Live Preview State
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const previewSequence = useRef(0);

  useEffect(() => {
    if (isOpen) {
      loadDiscoveryAndScope(false);
    }
    return () => { previewSequence.current += 1; };
  }, [isOpen, provider]);

  const loadDiscoveryAndScope = async (forceRefresh = false) => {
    setLoading(true);
    setDiscoveryError(null);
    setError(null);
    try {
      // 1. Fetch available channels, pickup locations, and saved scope concurrently
      const [channelsRes, pickupsRes, scopeRes] = await Promise.all([
        api.getLogisticsChannels(provider, { refresh: forceRefresh }),
        api.getLogisticsPickupLocations(provider, { refresh: forceRefresh }),
        api.getLogisticsScope(provider)
      ]);

      const chList = Array.isArray(channelsRes) ? channelsRes : [];
      const pkList = Array.isArray(pickupsRes) ? pickupsRes : [];
      setChannels(chList);
      setPickupLocations(pkList);

      // Initialize selected channels map
      const selMap = {};
      const savedScopeChannels = scopeRes?.channels || [];

      if (savedScopeChannels.length > 0) {
        // Hydrate from saved scope
        for (const ch of chList) {
          const matched = savedScopeChannels.find(s => String(s.channelId) === String(ch.channelId));
          if (matched) {
            selMap[ch.channelId] = {
              selected: true,
              pickupLocations: matched.pickupLocations || null
            };
          } else {
            selMap[ch.channelId] = {
              selected: false,
              pickupLocations: null
            };
          }
        }
      } else {
        // Unconfigured initial state
        for (const ch of chList) {
          selMap[ch.channelId] = {
            selected: false,
            pickupLocations: null
          };
        }
      }

      setSelectedChannels(selMap);
      triggerPreview(selMap, chList);
    } catch (err) {
      console.error('Failed to load logistics discovery & scope:', err);
      const errMsg = err.message || 'Failed to communicate with logistics provider';
      setDiscoveryError(errMsg);
      setError(errMsg);
    } finally {
      setLoading(false);
    }
  };

  const triggerPreview = async (selMap, chList) => {
    const sequence = ++previewSequence.current;
    setPreviewLoading(true);
    try {
      const activeList = Object.entries(selMap)
        .filter(([_, conf]) => conf.selected)
        .map(([cId, conf]) => {
          const chObj = chList.find(c => String(c.channelId) === String(cId));
          return {
            channelId: String(cId),
            channelName: chObj?.channelName || chObj?.storeName || cId,
            pickupLocations: conf.pickupLocations
          };
        });

      const preview = await api.previewLogisticsScope(provider, { channels: activeList });
      if (sequence === previewSequence.current) setPreviewData(preview);
    } catch (err) {
      console.warn('Failed to generate scope preview:', err);
      if (sequence === previewSequence.current) setPreviewData(null);
    } finally {
      if (sequence === previewSequence.current) setPreviewLoading(false);
    }
  };

  const handleToggleChannel = (channelId) => {
    const updated = {
      ...selectedChannels,
      [channelId]: {
        ...selectedChannels[channelId],
        selected: !selectedChannels[channelId]?.selected
      }
    };
    setSelectedChannels(updated);
    triggerPreview(updated, channels);
  };

  const handleTogglePickupMode = (channelId, mode) => {
    // mode: 'ALL' or 'CUSTOM'
    const updated = {
      ...selectedChannels,
      [channelId]: {
        ...selectedChannels[channelId],
        pickupLocations: mode === 'ALL' ? null : []
      }
    };
    setSelectedChannels(updated);
    triggerPreview(updated, channels);
  };

  const handleTogglePickupLocation = (channelId, pickupId) => {
    const currentList = selectedChannels[channelId]?.pickupLocations || [];
    let newList;
    if (currentList.includes(pickupId)) {
      newList = currentList.filter(id => id !== pickupId);
    } else {
      newList = [...currentList, pickupId];
    }

    const updated = {
      ...selectedChannels,
      [channelId]: {
        ...selectedChannels[channelId],
        pickupLocations: newList
      }
    };
    setSelectedChannels(updated);
    triggerPreview(updated, channels);
  };

  const handleSelectAllChannels = () => {
    const updated = {};
    for (const ch of channels) {
      updated[ch.channelId] = {
        selected: true,
        pickupLocations: selectedChannels[ch.channelId]?.pickupLocations || null
      };
    }
    setSelectedChannels(updated);
    triggerPreview(updated, channels);
  };

  const handleDeselectAllChannels = () => {
    const updated = {};
    for (const ch of channels) {
      updated[ch.channelId] = {
        selected: false,
        pickupLocations: null
      };
    }
    setSelectedChannels(updated);
    triggerPreview(updated, channels);
  };

  const handleSaveScope = async () => {
    setSaving(true);
    setError(null);
    try {
      const activeChannels = Object.entries(selectedChannels)
        .filter(([_, conf]) => conf.selected)
        .map(([cId, conf]) => {
          const chObj = channels.find(c => String(c.channelId) === String(cId));
          return {
            channelId: String(cId),
            channelName: chObj?.channelName || chObj?.storeName || cId,
            pickupLocations: conf.pickupLocations
          };
        });

      await api.saveLogisticsScope(provider, {
        channels: activeChannels
      });

      if (onScopeSaved) {
        onScopeSaved(activeChannels);
      }
      onClose();
    } catch (err) {
      console.error('Failed to save logistics scope:', err);
      setError(err.message || 'Failed to save logistics scope');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const selectedCount = Object.values(selectedChannels).filter(c => c.selected).length;
  const missingPickup = provider === 'lorrigo' && Object.values(selectedChannels).some(channel =>
    channel.selected && Array.isArray(channel.pickupLocations) && channel.pickupLocations.length === 0
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-md overflow-y-auto animate-in fade-in duration-150">
      <div className="modal-spring relative w-full max-w-4xl bg-[var(--surface)] border border-[var(--border)] rounded-3xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden my-auto text-[var(--text-primary)]">
        
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-muted)]">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-500">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold font-display tracking-tight text-[var(--text-primary)]">
                  Logistics Connection Scope
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                  {provider.toUpperCase()}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] font-medium mt-0.5">
                Configure which store channels and pickup locations contribute to LOOMA logistics analytics
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => loadDiscoveryAndScope(true)}
              disabled={loading || saving}
              title="Refresh Discovery from Provider"
              className="btn-tactile p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] rounded-xl transition-colors disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-500' : ''}`} />
            </button>
            <button
              onClick={onClose}
              disabled={saving}
              className="btn-tactile p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          
          {/* Info Banner */}
          <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/15 flex items-start gap-3">
            <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {provider === 'lorrigo'
                ? 'Select only the channels used by this store. If a channel serves several stores, choose this store’s pickup locations.'
                : 'Only the selected channels and pickup locations contribute to fulfillment reports.'}
            </div>
          </div>

          {discoveryError && (
            <div className="p-5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-bold text-sm">
                  <AlertCircle className="w-5 h-5 shrink-0" />
                  <span>Unable to load {provider.toUpperCase()} channels</span>
                </div>
                <button
                  type="button"
                  onClick={() => loadDiscoveryAndScope(true)}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-rose-500/30 text-rose-600 dark:text-rose-400 font-bold text-xs transition-colors shadow-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>Retry Discovery</span>
                </button>
              </div>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {discoveryError}
              </p>
            </div>
          )}

          {error && !discoveryError && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center gap-3 text-rose-600 dark:text-rose-400 text-xs font-semibold">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
              <RefreshCw className="w-8 h-8 animate-spin text-blue-500" />
              <p className="text-sm font-medium">Discovering live provider channels and pickup locations...</p>
            </div>
          ) : (
            <div className="space-y-6">
              
              {/* Channel Selection Header */}
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Discovered Store Channels ({channels.length})
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {discoveryError 
                      ? 'Discovery paused due to connection error' 
                      : `${selectedCount} of ${channels.length} channels selected for ingestion`}
                  </p>
                </div>
                {!discoveryError && channels.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectAllChannels}
                      className="text-xs px-2.5 py-1 rounded-lg bg-[var(--surface-muted)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] font-medium border border-[var(--border)] transition-colors"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={handleDeselectAllChannels}
                      className="text-xs px-2.5 py-1 rounded-lg bg-[var(--surface-muted)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] font-medium border border-[var(--border)] transition-colors"
                    >
                      Deselect All
                    </button>
                  </div>
                )}
              </div>

              {/* Channels List */}
              {discoveryError ? null : channels.length === 0 ? (
                <div className="p-8 text-center bg-[var(--surface-muted)] rounded-xl border border-[var(--border)] text-[var(--text-muted)] text-sm space-y-2">
                  <p>No sales channels found in this connected {provider} account.</p>
                  <p className="text-xs text-[var(--text-secondary)]">Please ensure your sales channels are configured inside your Shiprocket account.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {channels.map((ch) => {
                    const isSelected = !!selectedChannels[ch.channelId]?.selected;
                    const pickupMode = selectedChannels[ch.channelId]?.pickupLocations === null ? 'ALL' : 'CUSTOM';
                    const activePickups = selectedChannels[ch.channelId]?.pickupLocations || [];
                    const isExpanded = !!expandedChannels[ch.channelId];

                    return (
                      <div 
                        key={ch.channelId}
                        className={`rounded-xl border transition-all ${
                          isSelected 
                            ? 'bg-[var(--surface)] border-blue-500/40 shadow-xs' 
                            : 'bg-[var(--surface-muted)]/50 border-[var(--border)] opacity-75'
                        }`}
                      >
                        {/* Channel Header Row */}
                        <div className="p-4 flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3.5 flex-1 min-w-0">
                            <input
                              type="checkbox"
                              id={`ch-${ch.channelId}`}
                              checked={isSelected}
                              onChange={() => handleToggleChannel(ch.channelId)}
                              className="w-4 h-4 rounded-md border-[var(--border)] text-blue-600 focus:ring-blue-500 cursor-pointer"
                            />
                            <label htmlFor={`ch-${ch.channelId}`} className="cursor-pointer flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-sm text-[var(--text-primary)] truncate">
                                  {ch.channelName || ch.storeName || `Channel ${ch.channelId}`}
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--surface-muted)] text-[var(--text-secondary)] border border-[var(--border)]">
                                  {ch.baseChannel || 'Store'}
                                </span>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  ch.status === 'Active' 
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' 
                                    : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                }`}>
                                  {ch.status}
                                </span>
                              </div>
                              <div className="text-xs text-[var(--text-muted)] mt-0.5">
                                Provider ID: <code className="font-mono text-[11px]">{ch.channelId}</code>
                              </div>
                            </label>
                          </div>

                          {/* Pickup Location Scope Summary / Expansion Toggle */}
                          {isSelected && (
                            <div className="flex items-center gap-2">
                              <span className="text-xs px-2.5 py-1 rounded-lg bg-[var(--surface-muted)] text-[var(--text-secondary)] font-medium border border-[var(--border)]">
                                {pickupMode === 'ALL' 
                                  ? 'All Pickup Locations' 
                                  : `${activePickups.length} Pickups Selected`}
                              </span>
                              <button
                                type="button"
                                onClick={() => setExpandedChannels(prev => ({ ...prev, [ch.channelId]: !prev[ch.channelId] }))}
                                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] rounded-lg transition-colors"
                              >
                                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Expanded Pickup Locations Selector */}
                        {isSelected && isExpanded && (
                          <div className="px-5 pb-5 pt-2 border-t border-[var(--border)] bg-[var(--surface-muted)]/30 space-y-4">
                            <div>
                              <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-2">
                                Pickup Location Scope for {ch.channelName || `Channel ${ch.channelId}`}:
                              </label>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <label className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                                  pickupMode === 'ALL' 
                                    ? 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400 font-semibold' 
                                    : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-secondary)]'
                                }`}>
                                  <input
                                    type="radio"
                                    name={`mode-${ch.channelId}`}
                                    checked={pickupMode === 'ALL'}
                                    onChange={() => handleTogglePickupMode(ch.channelId, 'ALL')}
                                    className="text-blue-600 focus:ring-blue-500"
                                  />
                                  <span className="text-xs">All Pickup Locations (Unrestricted)</span>
                                </label>

                                <label className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                                  pickupMode === 'CUSTOM' 
                                    ? 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400 font-semibold' 
                                    : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-secondary)]'
                                }`}>
                                  <input
                                    type="radio"
                                    name={`mode-${ch.channelId}`}
                                    checked={pickupMode === 'CUSTOM'}
                                    onChange={() => handleTogglePickupMode(ch.channelId, 'CUSTOM')}
                                    className="text-blue-600 focus:ring-blue-500"
                                  />
                                  <span className="text-xs">Restrict to Specific Pickup Locations</span>
                                </label>
                              </div>
                            </div>

                            {/* Specific Pickup Locations Checkboxes */}
                            {pickupMode === 'CUSTOM' && (
                              <div className="space-y-2 pt-1">
                                <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                                  Available Pickup Locations ({pickupLocations.length}):
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                                  {pickupLocations.map((pk) => {
                                    const isPkSelected = activePickups.includes(pk.pickupLocationId);
                                    return (
                                      <label
                                        key={pk.pickupLocationId}
                                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                          isPkSelected 
                                            ? 'bg-blue-500/10 border-blue-500/30 text-[var(--text-primary)]' 
                                            : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-secondary)]'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={isPkSelected}
                                          onChange={() => handleTogglePickupLocation(ch.channelId, pk.pickupLocationId)}
                                          className="mt-0.5 w-3.5 h-3.5 rounded border-[var(--border)] text-blue-600 focus:ring-blue-500"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <div className="font-semibold text-xs flex items-center gap-1.5">
                                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                            <span className="truncate">{pk.pickupLocationName}</span>
                                          </div>
                                          {(pk.city || pk.state || pk.pinCode) && (
                                            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                              {[pk.city, pk.state, pk.pinCode].filter(Boolean).join(', ')}
                                            </div>
                                          )}
                                          {provider === 'lorrigo' && (
                                            <div className="text-[11px] text-[var(--text-muted)] break-all">
                                              Pickup ID {pk.pickupLocationId}
                                            </div>
                                          )}
                                        </div>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Live Scope Impact Preview Section */}
              <div className="p-4 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    <Filter className="w-4 h-4 text-blue-500" />
                    <span>Live Scope Impact Preview</span>
                  </div>
                  {previewLoading && (
                    <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Recalculating...</span>
                    </div>
                  )}
                </div>

                {previewData && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)]">Total Ledger Shipments</div>
                      <div className="text-lg font-bold font-mono text-[var(--text-primary)] mt-0.5">
                        {previewData.totalShipmentsInDb?.toLocaleString() || 0}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                      <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">Included in Scope</div>
                      <div className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {previewData.includedShipments?.toLocaleString() || 0}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20">
                      <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">Excluded (Out of Scope)</div>
                      <div className="text-lg font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5">
                        {previewData.excludedShipments?.toLocaleString() || 0}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)]">Selected Channels</div>
                      <div className="text-lg font-bold font-mono text-blue-500 mt-0.5">
                        {previewData.selectedChannelsCount || 0}
                      </div>
                    </div>
                  </div>
                )}
              </div>

            </div>
          )}

        </div>

        {missingPickup && (
          <p role="status" className="px-6 pb-3 text-xs text-[var(--text-secondary)]">
            Select at least one pickup location for every restricted channel.
          </p>
        )}
        <div className="px-6 py-4 border-t border-[var(--border)] bg-[var(--surface-muted)] flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="btn-tactile px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleSaveScope}
            disabled={saving || loading || Boolean(discoveryError) || channels.length === 0 || missingPickup}
            title={
              discoveryError 
                ? 'Discovery error: please retry channel discovery before saving scope' 
                : (channels.length === 0 ? 'No discovered channels available to configure' : 'Save active logistics scope')
            }
            className="btn-tactile flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 active:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl shadow-xs transition-all cursor-pointer"
          >
            {saving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Saving Scope...</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>Save Logistics Scope</span>
              </>
            )}
          </button>
        </div>

      </div>
    </div>
  );
}

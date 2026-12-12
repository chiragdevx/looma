import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, 
  Check, 
  AlertCircle, 
  RefreshCw, 
  Search, 
  CheckSquare, 
  Square, 
  Building2, 
  User, 
  ShieldCheck, 
  Layers, 
  Sliders,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { api } from '../../utils/api';
import ProviderLogo from '../ui/ProviderLogo';

export default function MetaAccountScopeModal({
  isOpen,
  onClose,
  onScopeSaved
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  const [businessManagers, setBusinessManagers] = useState([]);
  const [fbUser, setFbUser] = useState(null);
  const [selectedAccountIds, setSelectedAccountIds] = useState(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedBms, setCollapsedBms] = useState(new Set());

  // Load accounts and current scope when modal opens
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    const fetchScopeData = async () => {
      setLoading(true);
      setError(null);
      setSuccessMessage(null);
      setSearchQuery('');

      try {
        const res = await api.getMetaAccounts({ discover: true });
        if (!isMounted) return;

        if (res && res.success) {
          setFbUser(res.fbUser || null);

          // All discovered BMs & accounts
          const bms = res.availableBusinessManagers || [];
          setBusinessManagers(bms);

          // Pre-populate selection from saved config
          const selected = res.selectedAdAccounts || [];
          const idSet = new Set(selected.map(a => String(a.id || a.accountId || '')));
          setSelectedAccountIds(idSet);
        } else {
          setError(res?.error || 'Failed to load Meta ad accounts.');
        }
      } catch (err) {
        if (!isMounted) return;
        setError(err.message || 'Error fetching Meta ad accounts.');
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchScopeData();

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  // Flatten all accounts across all BMs
  const allAccounts = useMemo(() => {
    const list = [];
    for (const bm of businessManagers) {
      for (const acc of (bm.accounts || [])) {
        list.push({ ...acc, bmName: bm.businessName, bmId: bm.businessId });
      }
    }
    return list;
  }, [businessManagers]);

  // Filter accounts and BMs based on search query
  const filteredBms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return businessManagers;

    return businessManagers.map(bm => {
      const bmMatches = (bm.businessName || '').toLowerCase().includes(q);
      const matchingAccounts = (bm.accounts || []).filter(acc => 
        (acc.name || '').toLowerCase().includes(q) ||
        (acc.id || '').toLowerCase().includes(q) ||
        (acc.accountId || '').toLowerCase().includes(q) ||
        bmMatches
      );

      if (matchingAccounts.length === 0) return null;
      return {
        ...bm,
        accounts: matchingAccounts
      };
    }).filter(Boolean);
  }, [businessManagers, searchQuery]);

  // Toggle single account checkbox
  const toggleAccount = (accId) => {
    setSelectedAccountIds(prev => {
      const next = new Set(prev);
      if (next.has(accId)) {
        next.delete(accId);
      } else {
        next.add(accId);
      }
      return next;
    });
  };

  // Toggle all accounts within a Business Manager
  const toggleBmAccounts = (bm) => {
    const bmAccIds = (bm.accounts || []).map(a => a.id);
    const allSelected = bmAccIds.every(id => selectedAccountIds.has(id));

    setSelectedAccountIds(prev => {
      const next = new Set(prev);
      if (allSelected) {
        bmAccIds.forEach(id => next.delete(id));
      } else {
        bmAccIds.forEach(id => next.add(id));
      }
      return next;
    });
  };

  // Toggle Select All / Deselect All across entire list
  const toggleSelectAll = () => {
    const allIds = allAccounts.map(a => a.id);
    const allSelected = allIds.every(id => selectedAccountIds.has(id));

    if (allSelected) {
      setSelectedAccountIds(new Set());
    } else {
      setSelectedAccountIds(new Set(allIds));
    }
  };

  // Toggle BM card collapse
  const toggleCollapse = (bmId) => {
    setCollapsedBms(prev => {
      const next = new Set(prev);
      if (next.has(bmId)) {
        next.delete(bmId);
      } else {
        next.add(bmId);
      }
      return next;
    });
  };

  // Handle Save
  const handleSave = async () => {
    if (selectedAccountIds.size === 0) {
      setError('Please select at least one ad account to save.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const selectedObjects = allAccounts.filter(a => selectedAccountIds.has(a.id));
      const res = await api.updateMetaSelectedAccounts(selectedObjects);

      if (res && res.success) {
        setSuccessMessage(`Saved! ${selectedObjects.length} ad accounts configured.`);
        if (onScopeSaved) {
          onScopeSaved(selectedObjects);
        }
        setTimeout(() => {
          onClose();
        }, 600);
      } else {
        setError(res?.error || 'Failed to update ad account scope.');
      }
    } catch (err) {
      setError(err.message || 'Error saving ad account scope.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const totalSelectedCount = selectedAccountIds.size;
  const isAllSelected = allAccounts.length > 0 && allAccounts.every(a => selectedAccountIds.has(a.id));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-md animate-in fade-in duration-150">
      <div 
        className="modal-spring bg-[var(--surface)] border border-[var(--border)] rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="px-6 py-4.5 border-b border-[var(--border)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ProviderLogo provider="meta" size="md" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold font-sans text-[var(--text-primary)]">
                  Meta Ad Accounts Scope
                </h3>
                <span className="flex items-center gap-1 text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">
                  Multi-Account
                </span>
              </div>
              <p className="text-xs font-sans text-[var(--text-muted)] font-medium mt-0.5">
                Select ad accounts across your Business Managers to track in LOOMA
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="btn-tactile p-2 rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Facebook User Badge & Search Bar */}
        <div className="px-6 py-3.5 bg-[var(--surface-subtle)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3 text-xs font-sans">
          {fbUser && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
              <div className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold">
                {fbUser.name ? fbUser.name.charAt(0).toUpperCase() : 'F'}
              </div>
              <span className="font-bold text-[var(--text-primary)]">{fbUser.name || 'Facebook User'}</span>
              {fbUser.email && (
                <span className="text-[var(--text-muted)] font-mono text-[11px] hidden sm:inline">
                  ({fbUser.email})
                </span>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 flex-1 min-w-[200px] justify-end">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search accounts or BM..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] text-xs font-sans focus:outline-hidden focus:border-[var(--brand-primary)]"
              />
            </div>
            <button
              type="button"
              onClick={toggleSelectAll}
              className="text-xs font-bold font-sans text-[var(--brand-primary)] hover:underline py-1.5 px-2 cursor-pointer shrink-0"
            >
              {isAllSelected ? 'Deselect All' : 'Select All'}
            </button>
          </div>
        </div>

        {/* Modal Body / Scrollable Account Selector */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {loading ? (
            <div className="py-16 text-center space-y-3">
              <RefreshCw className="w-6 h-6 animate-spin text-[var(--brand-primary)] mx-auto" />
              <p className="text-xs font-sans text-[var(--text-muted)] font-medium">
                Discovering accessible ad accounts via Meta Marketing API...
              </p>
            </div>
          ) : filteredBms.length === 0 ? (
            <div className="py-12 text-center space-y-2 border border-dashed border-[var(--border)] rounded-2xl p-6">
              <Layers className="w-8 h-8 text-[var(--text-muted)] mx-auto opacity-50" />
              <p className="text-xs font-bold text-[var(--text-primary)]">No ad accounts found</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {searchQuery ? 'Try a different search term.' : 'No accessible ad accounts found for this token.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredBms.map(bm => {
                const bmAccIds = (bm.accounts || []).map(a => a.id);
                const selectedInBm = bmAccIds.filter(id => selectedAccountIds.has(id)).length;
                const isAllBmSelected = bmAccIds.length > 0 && selectedInBm === bmAccIds.length;
                const isCollapsed = collapsedBms.has(bm.businessId);

                return (
                  <div 
                    key={bm.businessId}
                    className="border border-[var(--border)] rounded-2xl overflow-hidden bg-[var(--surface)] shadow-2xs"
                  >
                    {/* BM Header */}
                    <div className="px-4 py-3 bg-[var(--surface-subtle)] border-b border-[var(--border)] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleCollapse(bm.businessId)}
                          className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer"
                        >
                          {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                        </button>
                        <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                          {bm.businessId === 'personal' ? (
                            <User className="w-3.5 h-3.5" />
                          ) : (
                            <Building2 className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <span className="font-bold text-xs font-sans text-[var(--text-primary)] truncate block">
                            {bm.businessName || 'Business Manager'}
                          </span>
                          <span className="text-[10px] font-mono text-[var(--text-muted)]">
                            {selectedInBm} of {bm.accounts.length} accounts selected
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleBmAccounts(bm)}
                        className="text-[11px] font-bold font-sans text-[var(--brand-primary)] hover:underline px-2 py-1 rounded-lg transition cursor-pointer shrink-0"
                      >
                        {isAllBmSelected ? 'Deselect BM' : 'Select All BM'}
                      </button>
                    </div>

                    {/* BM Account List */}
                    {!isCollapsed && (
                      <div className="divide-y divide-[var(--border)]">
                        {bm.accounts.map(acc => {
                          const isSelected = selectedAccountIds.has(acc.id);
                          const isActive = acc.status === 'ACTIVE';

                          return (
                            <div 
                              key={acc.id}
                              onClick={() => toggleAccount(acc.id)}
                              className={`px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/70 transition cursor-pointer ${
                                isSelected ? 'bg-indigo-500/5' : ''
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="text-[var(--brand-primary)] shrink-0">
                                  {isSelected ? (
                                    <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                  ) : (
                                    <Square className="w-4 h-4 text-[var(--text-muted)]" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-xs font-sans text-[var(--text-primary)] truncate">
                                      {acc.name}
                                    </span>
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-md bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]">
                                      {acc.currency}
                                    </span>
                                  </div>
                                  <span className="text-[10px] font-mono text-[var(--text-muted)] block mt-0.5">
                                    {acc.id}
                                  </span>
                                </div>
                              </div>

                              <div className="shrink-0">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  isActive
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/20'
                                    : 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20'
                                }`}>
                                  {acc.status}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Success / Error Banners */}
          {error && (
            <div className="p-3 bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20 rounded-2xl flex items-start gap-2.5 text-xs animate-in fade-in duration-100">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed font-medium">{error}</span>
            </div>
          )}

          {successMessage && (
            <div className="p-3 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20 rounded-2xl flex items-start gap-2.5 text-xs animate-in fade-in duration-100">
              <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed font-medium">{successMessage}</span>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-[var(--border)] flex items-center justify-between font-sans bg-[var(--surface)]">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            <span className="font-extrabold font-mono tabular-nums text-[var(--text-primary)]">{totalSelectedCount}</span> ad account{totalSelectedCount === 1 ? '' : 's'} selected
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-tactile gp-button-secondary text-xs px-4 py-2 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || totalSelectedCount === 0}
              className="btn-tactile gp-button-primary text-xs px-4 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
            >
              {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>{saving ? 'Saving Scope…' : `Save ${totalSelectedCount} Account${totalSelectedCount === 1 ? '' : 's'}`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

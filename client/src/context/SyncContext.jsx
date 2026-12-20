import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useGlobalFilters } from './GlobalFilterContext';
import { resolveSyncContext, summarizeQuickSync } from '../utils/syncContextResolver';
import { formatRelativeFreshness, formatExactTime } from '../utils/freshnessFormatter';
import { api } from '../utils/api';

const SyncContext = createContext();
const idleProviderProgress = {
  shopify: { status: 'IDLE', records: 0, error: null },
  shiprocket: { status: 'IDLE', records: 0, error: null },
  meta: { status: 'IDLE', records: 0, error: null },
  lorrigo: { status: 'IDLE', records: 0, error: null }
};

export function SyncProvider({ children }) {
  const { 
    activeSection, 
    channelTab, 
    selectedSku, 
    datePreset, 
    startDate, 
    endDate,
    includeToday
  } = useGlobalFilters();

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [syncState, setSyncState] = useState('IDLE'); // 'IDLE' | 'RUNNING' | 'SUCCESS' | 'PARTIAL_SUCCESS' | 'ERROR'
  const [providerProgress, setProviderProgress] = useState(idleProviderProgress);
  const [lastSyncResult, setLastSyncResult] = useState(null);
  const [lastSuccessAt, setLastSuccessAt] = useState(null);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPageRefreshing, setIsPageRefreshing] = useState(false);

  const resetTimerRef = useRef(null);
  const refreshAnimTimerRef = useRef(null);
  const syncCurrentContextRef = useRef(null);
  const activeSyncRef = useRef(null);
  const workspaceVersionRef = useRef(0);

  // Compute live contextual sync definition based on current navigation
  const currentSyncContext = resolveSyncContext({
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
    activeSection,
    channelTab,
    selectedSku,
    datePreset,
    startDate,
    endDate
  });

  const triggerRefresh = useCallback((options = {}) => {
    // Clear all client request caches to ensure all views fetch fresh data
    api.clearCache();
    setRefreshCounter(c => c + 1);
    setIsRefreshing(true);
    if (refreshAnimTimerRef.current) clearTimeout(refreshAnimTimerRef.current);
    const duration = options?.duration || 750;
    refreshAnimTimerRef.current = setTimeout(() => {
      setIsRefreshing(false);
    }, duration);
  }, []);

  const startRefreshing = useCallback((duration = 800) => {
    setIsPageRefreshing(true);
    if (refreshAnimTimerRef.current) clearTimeout(refreshAnimTimerRef.current);
    if (duration > 0) {
      refreshAnimTimerRef.current = setTimeout(() => {
        setIsPageRefreshing(false);
      }, duration);
    }
  }, []);

  const stopRefreshing = useCallback(() => {
    if (refreshAnimTimerRef.current) clearTimeout(refreshAnimTimerRef.current);
    // Brief settle time so fluid transition completes gracefully
    setTimeout(() => {
      setIsPageRefreshing(false);
      setIsRefreshing(false);
    }, 150);
  }, []);

  const resetWorkspaceSync = useCallback(() => {
    workspaceVersionRef.current += 1;
    activeSyncRef.current = null;
    clearTimeout(resetTimerRef.current);
    clearTimeout(refreshAnimTimerRef.current);
    setSyncState('IDLE');
    setIsSyncing(false);
    setIsRefreshing(false);
    setIsPageRefreshing(false);
    setSyncMessage('');
    setProviderProgress(idleProviderProgress);
    setLastSyncResult(null);
    setLastSuccessAt(null);
  }, []);

  /**
   * Main Fast Multi-Channel Sync Orchestrator
   * Concurrently refreshes linked data sources for the active workspace.
   */
  const syncCurrentContext = useCallback(async (overrides = {}) => {
    if (activeSyncRef.current) {
      console.warn('Sync is already in flight. Ignoring duplicate trigger.');
      return { success: false, reason: 'ALREADY_RUNNING' };
    }

    const syncRun = {};
    activeSyncRef.current = syncRun;

    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
    }

    setIsSyncing(true);
    setSyncState('RUNNING');
    setLastSyncResult(null);
    setSyncMessage(overrides.manual ? 'Re-reading the selected range from every channel…' : 'Refreshing workspace channels…');
    setProviderProgress({
      shopify: { status: 'RUNNING', records: 0, error: null },
      shiprocket: { status: 'RUNNING', records: 0, error: null },
      meta: { status: 'RUNNING', records: 0, error: null },
      lorrigo: { status: 'RUNNING', records: 0, error: null }
    });

    try {
      const result = await api.syncQuick({
        scope: overrides.scope || 'recent',
        days: overrides.days || 3,
        preset: datePreset,
        startDate,
        endDate,
        includeToday,
        forceSync: true,
        syncCatalog: overrides.syncCatalog || false,
        ...overrides
      });
      if (activeSyncRef.current !== syncRun) return { success: false };
      const outcome = summarizeQuickSync(result);
      const finishedAt = new Date().toISOString();

      if (outcome.successful.length) {
        setLastSuccessAt(finishedAt);
      }

      setProviderProgress({
        shopify: { 
          status: result.shopify ? (result.shopify.success ? 'SUCCESS' : 'ERROR') : 'IDLE',
          records: result.shopify?.linesUpserted || result.shopify?.ordersIngested || result.shopify?.syncedCount || 0,
          error: result.shopify?.error
        },
        shiprocket: { 
          status: result.shiprocket ? (result.shiprocket.success ? 'SUCCESS' : 'ERROR') : 'IDLE',
          records: result.shiprocket?.shipmentsUpserted || 0,
          error: result.shiprocket?.error
        },
        meta: { 
          status: result.meta ? (result.meta.success ? 'SUCCESS' : 'ERROR') : 'IDLE',
          records: result.meta?.insightsUpserted || 0,
          error: result.meta?.error
        },
        lorrigo: {
          status: result.lorrigo ? (result.lorrigo.success ? 'SUCCESS' : 'ERROR') : 'IDLE',
          records: result.lorrigo?.ordersRead || 0,
          error: result.lorrigo?.error
        }
      });

      if (result.refreshed) triggerRefresh();

      setLastSyncResult({
        timestamp: finishedAt,
        allSucceeded: outcome.state === 'SUCCESS',
        partialSuccess: outcome.state === 'PARTIAL_SUCCESS',
        failed: outcome.failed,
        providers: result
      });

      setSyncState(outcome.state);

      if (outcome.state === 'SUCCESS') {
        resetTimerRef.current = setTimeout(() => setSyncState('IDLE'), 3500);
      }

      return { success: outcome.state === 'SUCCESS', data: result };
    } catch (err) {
      if (activeSyncRef.current !== syncRun) return { success: false };
      if (err.name === 'AbortError') {
        setSyncState('IDLE');
        return { success: false };
      }
      setLastSyncResult(null);
      const isUnauthorized = err?.status === 401 || err?.message?.toLowerCase()?.includes('unauthorized');
      if (!isUnauthorized) {
        console.error('Fast multi-channel sync error:', err);
        setSyncState('ERROR');
        resetTimerRef.current = setTimeout(() => {
          setSyncState('IDLE');
        }, 4000);
      } else {
        setSyncState('IDLE');
      }
      return { success: false, error: err.message };
    } finally {
      if (activeSyncRef.current === syncRun) {
        setTimeout(() => {
          if (activeSyncRef.current !== syncRun) return;
          activeSyncRef.current = null;
          setIsSyncing(false);
          setSyncMessage('');
        }, 300);
      }
    }
  }, [datePreset, startDate, endDate, includeToday, triggerRefresh]);

  syncCurrentContextRef.current = syncCurrentContext;

  // Let the signed-in workspace load its saved report before refreshing its sources.
  useEffect(() => {
    let isMounted = true;
    const startingWorkspace = workspaceVersionRef.current;
    const isCurrentWorkspace = () => isMounted && startingWorkspace === workspaceVersionRef.current;
    const initFreshnessAndAutoSync = async () => {
      try {
        const session = await api.getMe();
        if (!session?.user?.activeTenantId || !isCurrentWorkspace()) return;
      } catch {
        return;
      }

      try {
        const res = await api.getConnections();
        const connList = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
        if (isCurrentWorkspace() && connList.length > 0) {
          const validDates = connList
            .filter(c => c.enabled !== false && c.lastSuccessAt)
            .map(c => new Date(c.lastSuccessAt).getTime())
            .filter(t => !isNaN(t) && t > 0);

          if (validDates.length > 0) {
            const maxTimestamp = Math.max(...validDates);
            setLastSuccessAt(current => current && new Date(current).getTime() > maxTimestamp
              ? current
              : new Date(maxTimestamp).toISOString());
          }
        }
      } catch (e) {
        if (isCurrentWorkspace()) console.warn('Could not initialize connection freshness:', e.message);
      }

      if (!isCurrentWorkspace()) return;
      await api.waitForCurrentReads();
      if (isCurrentWorkspace()) {
        await syncCurrentContextRef.current({ scope: 'recent', days: 3, syncCatalog: false });
      }
    };

    initFreshnessAndAutoSync();
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    return () => {
      activeSyncRef.current = null;
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      if (refreshAnimTimerRef.current) clearTimeout(refreshAnimTimerRef.current);
    };
  }, []);

  return (
    <SyncContext.Provider value={{
      isSyncing,
      syncMessage,
      isRefreshing: isRefreshing || isPageRefreshing,
      isPageRefreshing,
      isDataRefreshing: isSyncing || isRefreshing || isPageRefreshing,
      syncState,
      currentSyncContext,
      providerProgress,
      lastSyncResult,
      lastSuccessAt,
      lastFreshnessText: formatRelativeFreshness(lastSuccessAt),
      exactFreshnessText: formatExactTime(lastSuccessAt),
      refreshCounter,
      triggerRefresh,
      startRefreshing,
      stopRefreshing,
      resetWorkspaceSync,
      syncCurrentContext
    }}>
      {children}
    </SyncContext.Provider>
  );
}

export function useSyncContext() {
  const context = useContext(SyncContext);
  if (!context) {
    throw new Error('useSyncContext must be used within a SyncProvider');
  }
  return context;
}

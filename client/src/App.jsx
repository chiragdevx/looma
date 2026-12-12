import React, { useState, useEffect, lazy, Suspense } from 'react';
import { GlobalFilterProvider, useGlobalFilters } from './context/GlobalFilterContext';
import { SyncProvider, useSyncContext } from './context/SyncContext';
import { NotificationProvider } from './context/NotificationContext';
import Sidebar from './components/Sidebar';
import GlobalHeader from './components/GlobalHeader';
import MobileBottomNav from './components/MobileBottomNav';
import CommandCenterView from './components/views/CommandCenterView';
import Toast from './components/Toast';
import ErrorBoundary from './components/ErrorBoundary';
import { api } from './utils/api';

import LoadingScreen from './components/ui/LoadingScreen';

// Code-split non-critical workspaces with React.lazy
const ChannelsView = lazy(() => import('./components/views/ChannelsView'));
const ShiprocketIntelligenceView = lazy(() => import('./components/views/ShiprocketIntelligenceView'));
const ShopifyIntelligenceView = lazy(() => import('./components/views/ShopifyIntelligenceView'));
const AdsIntelligenceView = lazy(() => import('./components/views/AdsIntelligenceView'));
const AdCanvasStudioView = lazy(() => import('./components/views/AdCanvasStudioView'));
const Product360View = lazy(() => import('./components/views/Product360View'));
const PnLIntelligenceView = lazy(() => import('./components/views/PnLIntelligenceView'));
const ProductCatalogView = lazy(() => import('./components/views/ProductCatalogView'));
const SystemSettingsView = lazy(() => import('./components/views/SystemSettingsView'));
const ManualCostsView = lazy(() => import('./components/views/ManualCostsView'));
const ConnectionsView = lazy(() => import('./components/views/ConnectionsView'));
const DataHealthView = lazy(() => import('./components/views/DataHealthView'));
const GlobalSyncModal = lazy(() => import('./components/GlobalSyncModal'));
const SettingsModal = lazy(() => import('./components/SettingsModal'));
const LoginPage = lazy(() => import('./components/LoginPage'));
const LegalPages = lazy(() => import('./components/LegalPages'));
const WorkspaceOnboardingPage = lazy(() => import('./components/WorkspaceOnboardingPage'));
const InviteAcceptPage = lazy(() => import('./components/team/InviteAcceptPage'));
const ForcePasswordChange = lazy(() => import('./components/ForcePasswordChange'));

// Preload likely next views during browser idle time
function preloadNextViews() {
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    window.requestIdleCallback(() => {
      import('./components/views/PnLIntelligenceView');
      import('./components/views/ProductCatalogView');
      import('./components/views/ChannelsView');
    }, { timeout: 2000 });
  } else {
    setTimeout(() => {
      import('./components/views/PnLIntelligenceView');
      import('./components/views/ProductCatalogView');
    }, 1500);
  }
}

const ViewFallback = () => (
  <div role="status" className="p-6 max-w-[1600px] mx-auto animate-pulse space-y-6">
    <p className="text-sm text-[var(--text-secondary)]">Loading page…</p>
    <div className="h-8 bg-[var(--surface-subtle)] rounded-xl w-1/4"></div>
    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
      <div className="h-24 bg-[var(--surface-subtle)] rounded-xl"></div>
      <div className="h-24 bg-[var(--surface-subtle)] rounded-xl"></div>
      <div className="h-24 bg-[var(--surface-subtle)] rounded-xl"></div>
      <div className="h-24 bg-[var(--surface-subtle)] rounded-xl"></div>
    </div>
    <div className="h-80 bg-[var(--surface-subtle)] rounded-xl"></div>
  </div>
);

function IntelligenceAppContent() {
  const { activeSection, setActiveSection, channelTab, filterParams } = useGlobalFilters();
  const { isSyncing, isDataRefreshing, syncMessage, refreshCounter, resetWorkspaceSync, syncCurrentContext } = useSyncContext();
  const [currentUser, setCurrentUser] = useState(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);

  const [settings, setSettings] = useState(null);
  const [toast, setToast] = useState(null);

  // Modals
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Check auth session on startup via HttpOnly cookie
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const res = await api.getMe();
        if (res?.user) {
          setCurrentUser(res.user);
        } else {
          setCurrentUser(null);
        }
      } catch (err) {
        setCurrentUser(null);
      } finally {
        setIsAuthChecking(false);
      }
    };

    checkAuth();
  }, []);

  const loadSettings = async () => {
    try {
      const loadedSettings = await api.getSettings();
      setSettings(loadedSettings ?? null);
    } catch (e) {
      if (e.name !== 'AbortError') console.warn('Failed to load workspace settings:', e);
    }
  };

  useEffect(() => {
    if (currentUser && currentUser.activeTenantId) {
      loadSettings();
      preloadNextViews();
    }
  }, [currentUser, refreshCounter]);

  const handleLoginSuccess = (user) => {
    resetWorkspaceSync();
    setCurrentUser(user);
    showToast(`Welcome, ${user.name || user.email}!`);
    if (user?.activeTenantId && syncCurrentContext) {
      syncCurrentContext({ forceSync: true, syncCatalog: true }).catch(() => {});
    }
  };

  const resetWorkspaceDisplay = () => {
    resetWorkspaceSync();
    setSettings(null);
    setIsSyncModalOpen(false);
    setIsSettingsModalOpen(false);
  };

  const handleWorkspaceCreated = (updatedUser, workspace) => {
    resetWorkspaceDisplay();
    setCurrentUser(updatedUser);
    setActiveSection('connections');
    showToast(`Workspace "${workspace?.name || updatedUser?.activeTenantId}" created! Connect your channels next.`);
  };

  const handleWorkspaceSwitched = (updatedUser) => {
    resetWorkspaceDisplay();
    setCurrentUser(updatedUser);
    showToast(`Switched workspace to ${updatedUser?.activeTenantId}`);
    if (syncCurrentContext) {
      syncCurrentContext({ forceSync: false, syncCatalog: false }).catch(() => {});
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch (e) {}
    resetWorkspaceDisplay();
    setCurrentUser(null);
    showToast('Signed out of LOOMA.');
  };

  const handleSyncShopifyCatalog = async () => {
    try {
      showToast('Ingesting Shopify products & variants...', 'info');
      const res = await api.syncShopifyCatalog();
      showToast(`Ingested ${res.syncedCount} products from Shopify!`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to sync Shopify catalog', 'error');
    }
  };

  const handleSyncComplete = async (result) => {
    await loadSettings();
    if (result?.allSucceeded) {
      showToast('Workspace channels refreshed.');
    } else {
      showToast('Some channels could not sync. See the results for details.', 'error');
    }
  };

  const handleSaveSettings = async (newSettings) => {
    const savedSettings = await api.updateSettings(newSettings);
    setSettings(savedSettings);
    showToast('System configuration saved successfully!');
  };

  // Loading state during initial auth check only - keep dashboard interactive and non-blocking during background sync
  if (isAuthChecking) {
    return <LoadingScreen message="Initializing LOOMA Commerce Intelligence..." isSyncing={false} />;
  }

  // If user navigated to /invite, show InviteAcceptPage (handles both unauthenticated and authenticated users)
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/invite')) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <InviteAcceptPage currentUser={currentUser} onLoginSuccess={handleLoginSuccess} />
      </Suspense>
    );
  }

  // Not authenticated -> Show Login Screen
  if (!currentUser) {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-slate-950 flex items-center justify-center text-slate-400 text-xs font-mono">Loading...</div>}>
        <LoginPage onLoginSuccess={handleLoginSuccess} />
      </Suspense>
    );
  }

  // Admin-created accounts must replace their temporary password before using the app
  if (currentUser.mustChangePassword) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <ForcePasswordChange
          currentUser={currentUser}
          onChanged={() => {
            setCurrentUser({ ...currentUser, mustChangePassword: false });
            showToast('Password updated.');
          }}
          onLogout={handleLogout}
        />
      </Suspense>
    );
  }

  // Authenticated first-time user with 0 workspaces -> Show Workspace Onboarding Wizard
  const hasWorkspace = Boolean(currentUser.activeTenantId || (Array.isArray(currentUser.tenants) && currentUser.tenants.length > 0));
  if (!hasWorkspace) {
    return (
      <Suspense fallback={<LoadingScreen message="Preparing workspace setup..." isSyncing={false} />}>
        <WorkspaceOnboardingPage
          currentUser={currentUser}
          onWorkspaceCreated={handleWorkspaceCreated}
          onLogout={handleLogout}
        />
      </Suspense>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--app-bg)] text-[var(--text-primary)] antialiased font-sans transition-colors duration-200 relative">
      {/* Top subtle ambient sync progress bar when background sync is active */}
      {isSyncing && (
        <div className="fixed top-0 left-0 right-0 z-50 h-[2px] bg-blue-500/20 overflow-hidden pointer-events-none">
          <div className="h-full bg-gradient-to-r from-blue-500 via-indigo-500 to-emerald-400 animate-pulse w-full origin-left" style={{ animationDuration: '1.2s' }} />
        </div>
      )}
      
      {/* 1. Left Sidebar Navigation */}
      <Sidebar 
        currentUser={currentUser}
        onOpenSyncModal={() => setIsSyncModalOpen(true)}
        onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
      />

      {/* 2. Main Content Canvas */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden bg-[var(--app-bg)]">
        
        {/* Global App Header */}
        <GlobalHeader 
          currentUser={currentUser}
          onLogout={handleLogout}
          onWorkspaceCreated={handleWorkspaceCreated}
          onWorkspaceSwitched={handleWorkspaceSwitched}
          onOpenSyncModal={() => setIsSyncModalOpen(true)}
          onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
        />

        {/* Dynamic Workspace Switcher */}
        <main 
          className={`flex-1 ${activeSection === 'ad-canvas' ? 'overflow-hidden flex flex-col' : 'overflow-y-auto overflow-x-hidden scrollbar-thin pb-24 md:pb-0'} ${isDataRefreshing ? 'is-refreshing-data' : ''} ${isSyncing ? 'is-syncing-data' : ''}`}
          data-refreshing={isDataRefreshing ? 'true' : 'false'}
          data-syncing={isSyncing ? 'true' : 'false'}
        >
          <ErrorBoundary key={`${currentUser.activeTenantId}:${activeSection}`} onReset={loadSettings}>
            <Suspense fallback={<ViewFallback />}>
              {(activeSection === 'chat' || activeSection === 'overview') && (
                <CommandCenterView />
              )}

              {(activeSection === 'pnl' || activeSection === 'settled-projected') && (
                <PnLIntelligenceView onOpenSettingsModal={() => setIsSettingsModalOpen(true)} />
              )}

              {(activeSection === 'channels' || activeSection === 'shopify' || activeSection === 'shiprocket' || activeSection === 'marketing') && (
                <ChannelsView initialTab={activeSection === 'shiprocket' ? 'shiprocket' : activeSection === 'marketing' ? 'marketing' : activeSection === 'shopify' ? 'shopify' : (channelTab || 'shopify')} />
              )}

              {activeSection === 'ad-canvas' && (
                <AdCanvasStudioView />
              )}

              {activeSection === 'products' && (
                <ProductCatalogView initialTab="catalog" onSyncShopifyCatalog={handleSyncShopifyCatalog} />
              )}

              {activeSection === 'product-360' && (
                <Product360View />
              )}

              {(activeSection === 'delivery-rates' || activeSection === 'delivery') && (
                <ProductCatalogView initialTab="delivery_rates" onSyncShopifyCatalog={handleSyncShopifyCatalog} />
              )}

              {(activeSection === 'costs' || activeSection === 'manual-costs') && (
                <div className="p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto">
                  <ManualCostsView />
                </div>
              )}

              {activeSection === 'connections' && (
                <ConnectionsView />
              )}

              {activeSection === 'data-health' && (
                <DataHealthView />
              )}

              {(activeSection === 'settings' || activeSection === 'system-settings' || activeSection === 'team') && (
                <SystemSettingsView 
                  currentUser={currentUser}
                  showToast={showToast}
                  initialTab={activeSection === 'team' ? 'team' : 'appearance'}
                  onOpenSettingsModal={settings ? () => setIsSettingsModalOpen(true) : undefined}
                  onOpenSyncModal={() => setIsSyncModalOpen(true)}
                />
              )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Native Mobile Bottom Tab Bar */}
      <MobileBottomNav />

      {/* Global Modals */}
      <Suspense fallback={null}>
        {isSyncModalOpen && (
          <GlobalSyncModal
            isOpen={isSyncModalOpen}
            onClose={() => setIsSyncModalOpen(false)}
            onSyncComplete={handleSyncComplete}
            defaultEndpoint={settings?.mcp_endpoint}
          />
        )}

        {isSettingsModalOpen && (
          <SettingsModal
            onClose={() => setIsSettingsModalOpen(false)}
            settings={settings}
            onSaveSettings={handleSaveSettings}
          />
        )}
      </Suspense>

      {/* Toast System */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

    </div>
  );
}

export default function App() {
  const pathname = window.location.pathname.replace(/\/$/, '');
  if (pathname === '/privacy' || pathname === '/terms') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <LegalPages type={pathname === '/privacy' ? 'privacy' : 'terms'} />
      </Suspense>
    );
  }

  return (
    <GlobalFilterProvider>
      <SyncProvider>
        <NotificationProvider>
          <IntelligenceAppContent />
        </NotificationProvider>
      </SyncProvider>
    </GlobalFilterProvider>
  );
}

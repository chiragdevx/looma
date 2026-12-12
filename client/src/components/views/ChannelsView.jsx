import React, { useState, useEffect } from 'react';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { api } from '../../utils/api';
import { channelConnections, fulfillmentReportChoices, isConnectedChannel } from '../../utils/channelCategories';
import ShopifyIntelligenceView from './ShopifyIntelligenceView';
import ShiprocketIntelligenceView from './ShiprocketIntelligenceView';
import AdsIntelligenceView from './AdsIntelligenceView';
import ErrorBoundary from '../ErrorBoundary';
import ConnectProviderModal from '../connections/ConnectProviderModal';
import { AlertCircle, Link2 } from 'lucide-react';

// Provider fallback and display names
const PROVIDER_INFO = {
  shopify: { name: 'Shopify', icon: 'shopify' },
  woocommerce: { name: 'WooCommerce', icon: 'woocommerce' },
  shiprocket: { name: 'Shiprocket', icon: 'shiprocket' },
  lorrigo: { name: 'Lorrigo', icon: 'lorrigo' },
  nimbuspost: { name: 'NimbusPost', icon: 'shiprocket' },
  velocity: { name: 'Velocity', icon: 'shiprocket' },
  ekart: { name: 'Ekart', icon: 'shiprocket' },
  delhivery: { name: 'Delhivery', icon: 'shiprocket' },
  meta: { name: 'Meta Ads', icon: 'meta' },
  meta_ads: { name: 'Meta Ads', icon: 'meta' },
  google_ads: { name: 'Google Ads', icon: 'google_ads' }
};

export default function ChannelsView({ initialTab = 'shopify' }) {
  const { channelTab, setChannelTab } = useGlobalFilters();
  const [activeTab, setActiveTab] = useState(initialTab || channelTab || 'shopify');
  const [connections, setConnections] = useState([]);
  const [connectionsLoaded, setConnectionsLoaded] = useState(false);
  const [connectModalProvider, setConnectModalProvider] = useState(null);
  const [selectedCourier, setSelectedCourier] = useState(null);

  useEffect(() => {
    if (initialTab && initialTab !== activeTab) {
      setActiveTab(initialTab);
      if (setChannelTab) setChannelTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (channelTab && channelTab !== activeTab) {
      setActiveTab(channelTab);
    }
  }, [channelTab]);

  const loadConnections = async () => {
    try {
      const res = await api.getConnections();
      setConnections(channelConnections(res));
    } catch (err) {
      console.warn('Could not fetch tenant connections for dynamic channel branding:', err);
    } finally {
      setConnectionsLoaded(true);
    }
  };

  useEffect(() => {
    loadConnections();
  }, []);

  const foundCommerce = connections.find(c => (c.category === 'Commerce' || c.provider === 'shopify' || c.provider === 'woocommerce'));
  const commerceConn = foundCommerce || { provider: 'shopify', displayName: 'Shopify', status: 'NEEDS_CONFIGURATION' };

  const courierChoices = fulfillmentReportChoices(connections).map(choice => choice.provider === 'all'
    ? { ...choice, displayName: 'Both couriers' }
    : choice);
  const logisticsConn = courierChoices.find(choice => choice.provider === selectedCourier)
    || courierChoices.find(choice => choice.provider === 'shiprocket')
    || courierChoices[0];

  const foundMarketing = connections.find(c => (c.category === 'Advertising' || c.category === 'Marketing' || c.provider === 'meta' || c.provider === 'google_ads'));
  const marketingConn = foundMarketing || { provider: 'meta', displayName: 'Meta Ads', status: 'NEEDS_CONFIGURATION' };

  const getProviderMeta = (conn, fallbackKey) => {
    const key = (conn?.provider || fallbackKey).toLowerCase();
    const info = PROVIDER_INFO[key] || { name: conn?.displayName || conn?.name || key, icon: key };
    return {
      name: info.name,
      iconKey: info.icon || key,
      isConnected: isConnectedChannel(conn)
    };
  };

  const commerceMeta = getProviderMeta(commerceConn, 'shopify');
  const marketingMeta = getProviderMeta(marketingConn, 'meta');

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto space-y-6">
      {/* Dynamic Connection Status Banners */}
      {connectionsLoaded && activeTab === 'shopify' && !commerceMeta.isConnected && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-200">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 mt-0.5">
              <AlertCircle className="w-5 h-5 shrink-0" />
            </div>
            <div>
              <h4 className="font-bold text-sm text-[var(--text-primary)]">Shopify Store Not Connected</h4>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Connect your Shopify Admin API Access Token to start ingesting live orders, calculating unit contribution margins, and tracking customer retention.
              </p>
            </div>
          </div>
          <button
            onClick={() => setConnectModalProvider('shopify')}
            className="gp-button-primary text-xs py-2 px-4 whitespace-nowrap self-start sm:self-auto flex items-center gap-2"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Connect Shopify</span>
          </button>
        </div>
      )}

      {connectionsLoaded && activeTab === 'shiprocket' && !logisticsConn && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-200">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 mt-0.5">
              <AlertCircle className="w-5 h-5 shrink-0" />
            </div>
            <div>
              <h4 className="font-bold text-sm text-[var(--text-primary)]">No courier connected</h4>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Connect Shiprocket, Lorrigo, or both to see shipments and delivery outcomes.
              </p>
            </div>
          </div>
          <button
            onClick={() => setConnectModalProvider('shiprocket')}
            className="gp-button-primary text-xs py-2 px-4 whitespace-nowrap self-start sm:self-auto flex items-center gap-2"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Connect Shiprocket</span>
          </button>
          <button
            onClick={() => setConnectModalProvider('lorrigo')}
            className="gp-button-primary text-xs py-2 px-4 whitespace-nowrap self-start sm:self-auto flex items-center gap-2"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Connect Lorrigo</span>
          </button>
        </div>
      )}

      {connectionsLoaded && activeTab === 'marketing' && !marketingMeta.isConnected && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-200">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 mt-0.5">
              <AlertCircle className="w-5 h-5 shrink-0" />
            </div>
            <div>
              <h4 className="font-bold text-sm text-[var(--text-primary)]">Meta Ads Account Not Connected</h4>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Connect your Meta Marketing API Access Token to pull live ad sets, daily ad spend, purchase attribution, and real MER/ROAS metrics.
              </p>
            </div>
          </div>
          <button
            onClick={() => setConnectModalProvider('meta')}
            className="gp-button-primary text-xs py-2 px-4 whitespace-nowrap self-start sm:self-auto flex items-center gap-2"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Connect Meta Ads</span>
          </button>
        </div>
      )}

      {activeTab === 'shopify' && (
        <ErrorBoundary key="shopify-truth">
          <ShopifyIntelligenceView activeProvider={commerceMeta.name} />
        </ErrorBoundary>
      )}
      {activeTab === 'shiprocket' && (
        <ErrorBoundary key="shiprocket-truth">
          <ShiprocketIntelligenceView
            key={logisticsConn?.provider}
            activeProvider={logisticsConn?.displayName}
            provider={logisticsConn?.provider}
            connectedSources={courierChoices.filter(choice => choice.provider !== 'all')}
            courierChoices={courierChoices}
            onSelectCourier={setSelectedCourier}
            sourceUnavailable={connectionsLoaded && !logisticsConn}
          />
        </ErrorBoundary>
      )}
      {activeTab === 'marketing' && (
        <ErrorBoundary key="marketing-truth">
          <AdsIntelligenceView activeProvider={marketingMeta.name} />
        </ErrorBoundary>
      )}

      {connectModalProvider && (
        <ConnectProviderModal
          isOpen={Boolean(connectModalProvider)}
          onClose={() => setConnectModalProvider(null)}
          provider={connectModalProvider}
          providerMeta={{
            name: PROVIDER_INFO[connectModalProvider]?.name ?? connectModalProvider
          }}
          onConnectionSuccess={() => {
            setConnectModalProvider(null);
            loadConnections();
          }}
        />
      )}
    </div>
  );
}

/**
 * LOOMA CANONICAL SYNC CONTEXT RESOLVER
 * 
 * Inspects the current route, active section, channel sub-tab, product selection,
 * and date preset to determine the exact provider sync scope and payload.
 * 
 * Rules:
 * - Overview: Shopify + Shiprocket + Meta
 * - P&L Intelligence: Shopify + Shiprocket + Meta
 * - Products & Costs: Shopify + Shiprocket (Meta if attribution needed)
 * - Channels (Shopify tab): Shopify ONLY
 * - Channels (Shiprocket tab): Shiprocket ONLY
 * - Channels (Meta tab): Meta ONLY
 * - Channels (Overview): Shopify + Shiprocket + Meta
 * - Data Health: Shopify + Shiprocket + Meta (all connected)
 * - Connections: Refresh connections metadata (no full historical sync)
 * - Settings: Refresh settings (no provider sync)
 * - System Catalog / Attribution: Shopify + Meta
 * - Manual Costs: Refresh cost ledger
 */

export function summarizeQuickSync(result = {}) {
  if (result.refreshed === false) {
    return { state: 'IDLE', successful: [], failed: [] };
  }

  const outcomes = [
    ['Shopify', result.shopify],
    ['Meta Ads', result.meta],
    ['Shiprocket', result.shiprocket],
    ['Lorrigo', result.lorrigo],
    ['Shopify catalog', result.catalog]
  ].filter(([, outcome]) => outcome);
  const successful = outcomes.filter(([, outcome]) => outcome.success === true).map(([name]) => name);
  const failed = outcomes.filter(([, outcome]) => outcome.success !== true).map(([name]) => name);

  let state = outcomes.length ? 'ERROR' : 'IDLE';
  if (successful.length) state = failed.length ? 'PARTIAL_SUCCESS' : 'SUCCESS';

  return { state, successful, failed };
}

export function resolveSyncContext({
  pathname = '/',
  activeSection = null,
  channelTab = 'shopify',
  selectedSku = 'ALL',
  datePreset = 'last_30d',
  startDate = null,
  endDate = null
} = {}) {
  let section = (activeSection || '').toLowerCase().trim();
  if (!section && pathname) {
    const normPath = (pathname || '/').toLowerCase().replace(/\/$/, '') || '/';
    if (normPath === '/pnl' || normPath.includes('/pnl')) section = 'pnl';
    else if (normPath === '/products' || normPath.includes('/products')) section = 'products';
    else if (normPath === '/product-360') section = 'product-360';
    else if (normPath === '/channels' || normPath.includes('/channels')) section = 'channels';
    else if (normPath === '/shopify') section = 'shopify';
    else if (normPath === '/shiprocket') section = 'shiprocket';
    else if (normPath === '/marketing' || normPath === '/ads') section = 'marketing';
    else if (normPath === '/data-health') section = 'data-health';
    else if (normPath === '/connections') section = 'connections';
    else if (normPath === '/settings' || normPath === '/system-settings') section = 'settings';
    else if (normPath === '/catalog') section = 'products';
    else if (normPath === '/costs' || normPath === '/manual-costs') section = 'costs';
    else section = 'overview';
  }
  if (!section) section = 'overview';

  const normTab = (channelTab || 'shopify').toLowerCase();

  // 1. CHANNELS WORKSPACE
  if (section === 'channels' || section === 'shopify' || section === 'shiprocket' || section === 'marketing') {
    let effectiveTab = normTab;
    if (section === 'shopify') effectiveTab = 'shopify';
    if (section === 'shiprocket') effectiveTab = 'shiprocket';
    if (section === 'marketing' || section === 'ads') effectiveTab = 'marketing';

    if (effectiveTab === 'shopify') {
      return {
        scope: 'CHANNELS_SHOPIFY',
        providers: ['shopify'],
        isRefreshOnly: false,
        preset: datePreset,
        startDate,
        endDate,
        productScope: selectedSku,
        label: 'Sync Shopify Orders',
        buttonLabel: 'Sync Shopify',
        shortLabel: 'Sync',
        reason: 'Syncs Shopify commerce orders, items, and payments for the selected window.'
      };
    }

    if (effectiveTab === 'shiprocket') {
      return {
        scope: 'CHANNELS_SHIPROCKET',
        providers: ['shiprocket'],
        isRefreshOnly: false,
        preset: datePreset,
        startDate,
        endDate,
        productScope: selectedSku,
        label: 'Sync Shiprocket Logistics',
        buttonLabel: 'Sync Logistics',
        shortLabel: 'Sync',
        reason: 'Syncs Shiprocket fulfillment statuses, shipments, freight charges, and RTO events.'
      };
    }

    if (effectiveTab === 'marketing' || effectiveTab === 'meta') {
      return {
        scope: 'CHANNELS_META',
        providers: ['meta'],
        isRefreshOnly: false,
        preset: datePreset,
        startDate,
        endDate,
        productScope: selectedSku,
        label: 'Sync Meta Ad Spend',
        buttonLabel: 'Sync Meta',
        shortLabel: 'Sync',
        reason: 'Syncs Meta Ads campaign spend, ad sets, impressions, and product attribution.'
      };
    }

    return {
      scope: 'CHANNELS_ALL',
      providers: ['shopify', 'shiprocket', 'meta'],
      isRefreshOnly: false,
      preset: datePreset,
      startDate,
      endDate,
      productScope: selectedSku,
      label: 'Sync All Channels',
      buttonLabel: 'Sync All',
      shortLabel: 'Sync',
      reason: 'Syncs all active commerce, logistics, and advertising channels.'
    };
  }

  // 2. P&L INTELLIGENCE (Projected & Live Actuals)
  if (section === 'pnl' || section === 'settled-projected') {
    return {
      scope: 'PNL_INTELLIGENCE',
      providers: ['shopify', 'shiprocket', 'meta'],
      isRefreshOnly: false,
      preset: datePreset,
      startDate,
      endDate,
      productScope: selectedSku,
      label: 'Sync P&L Intelligence',
      buttonLabel: 'Sync Data',
      shortLabel: 'Sync',
      reason: 'Syncs commerce sales, logistics freight/RTO, and Meta spend for Projected & Live P&L.'
    };
  }

  // 3. DELIVERY RATES ENGINE
  if (section === 'delivery-rates' || section === 'delivery') {
    return {
      scope: 'DELIVERY_RATES_ENGINE',
      providers: ['shiprocket'],
      isRefreshOnly: false,
      preset: datePreset,
      startDate,
      endDate,
      productScope: selectedSku,
      label: 'Sync Delivery Rates',
      buttonLabel: 'Sync Logistics',
      shortLabel: 'Sync',
      reason: 'Syncs live fulfillment statuses, shipments, and NDR events to recompute canonical delivery rates.'
    };
  }

  // 4. PRODUCTS & COSTS / PRODUCT 360
  if (section === 'products' || section === 'product-360') {
    return {
      scope: 'PRODUCTS_AND_COSTS',
      providers: ['shopify', 'shiprocket'],
      isRefreshOnly: false,
      preset: datePreset,
      startDate,
      endDate,
      productScope: selectedSku,
      label: 'Sync Product Telemetry',
      buttonLabel: 'Sync Products',
      shortLabel: 'Sync',
      reason: 'Syncs Shopify catalog orders and Shiprocket delivery outcomes to recompute unit economics.'
    };
  }

  // 4. DATA HEALTH & RECONCILIATION
  if (section === 'data-health') {
    return {
      scope: 'DATA_HEALTH',
      providers: ['shopify', 'shiprocket', 'meta'],
      isRefreshOnly: false,
      preset: datePreset,
      startDate,
      endDate,
      productScope: selectedSku,
      label: 'Sync & Verify Data Health',
      buttonLabel: 'Sync & Audit',
      shortLabel: 'Sync',
      reason: 'Syncs all connected source providers and audits cross-platform financial reconciliation.'
    };
  }

  // 5. CONNECTIONS HUB
  if (section === 'connections') {
    return {
      scope: 'CONNECTIONS',
      providers: [],
      isRefreshOnly: true,
      preset: datePreset,
      startDate,
      endDate,
      productScope: selectedSku,
      label: 'Refresh Connection Status',
      buttonLabel: 'Refresh Status',
      shortLabel: 'Refresh',
      reason: 'Refreshes live connector health, sync runs, and token validity without triggering heavy data sync.'
    };
  }

  // 6. SYSTEM SETTINGS
  if (section === 'settings' || section === 'system-settings') {
    return {
      scope: 'SYSTEM_SETTINGS',
      providers: [],
      isRefreshOnly: true,
      preset: datePreset,
      startDate,
      endDate,
      productScope: selectedSku,
      label: 'Refresh System Settings',
      buttonLabel: 'Refresh',
      shortLabel: 'Refresh',
      reason: 'Refreshes financial configuration and integration parameters.'
    };
  }

  // 7. OPERATING COSTS / MANUAL COSTS
  if (section === 'costs' || section === 'manual-costs') {
    return {
      scope: 'MANUAL_COSTS',
      providers: [],
      isRefreshOnly: true,
      preset: datePreset,
      startDate,
      endDate,
      productScope: selectedSku,
      label: 'Refresh Cost Ledger',
      buttonLabel: 'Refresh',
      shortLabel: 'Refresh',
      reason: 'Refreshes manual overheads, rent, and one-off cost ledger entries.'
    };
  }

  // 9. OVERVIEW / COMMAND CENTER (Default)
  return {
    scope: 'OVERVIEW',
    providers: ['shopify', 'shiprocket', 'meta'],
    isRefreshOnly: false,
    preset: datePreset,
    startDate,
    endDate,
    productScope: selectedSku,
    label: 'Sync Overview Data',
    buttonLabel: 'Sync Data',
    shortLabel: 'Sync',
    reason: 'Syncs Shopify, Shiprocket, and Meta Ads to update command center metrics.'
  };
}

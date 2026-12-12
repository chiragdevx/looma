export const CHANNEL_CATEGORY_BY_VIEW = {
  shopify: 'COMMERCE',
  shiprocket: 'LOGISTICS',
  marketing: 'ADVERTISING'
};

const connectedStatus = new Set(['CONNECTED', 'STALE', 'HEALTHY', 'SUCCESS', 'SYNCING']);

const reportCatalog = {
  COMMERCE: [{ provider: 'shopify', displayName: 'Shopify' }],
  LOGISTICS: [
    { provider: 'shiprocket', displayName: 'Shiprocket', fulfillmentReporting: true },
    { provider: 'lorrigo', displayName: 'Lorrigo', fulfillmentReporting: true }
  ],
  ADVERTISING: [{ provider: 'meta', displayName: 'Meta Ads' }]
};

export function isConnectedChannel(connection) {
  return connection?.enabled !== false && connectedStatus.has(connection?.status?.toUpperCase());
}

export function reportableChannels(connections, category) {
  const known = reportCatalog[category] ?? [];
  return connections.filter(connection => connection.isImplemented && connection.category === category && (
    known.some(source => source.provider === connection.provider) ||
    connection.channelReporting || (category === 'LOGISTICS' && connection.fulfillmentReporting)
  ));
}

export function channelReportChoices(connections, category) {
  const connected = reportableChannels(connections, category).filter(isConnectedChannel);
  return connected.length > 1 ? [{ provider: 'all', displayName: 'Blended' }, ...connected] : connected;
}

export function fulfillmentReportChoices(connections) {
  return channelReportChoices(connections, 'LOGISTICS');
}

export function channelConnections(response) {
  return Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : [];
}

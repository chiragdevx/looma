const pickupAddressesUrl = 'https://app.lorrigo.com/api/v2/pickup-address?page=1&limit=15';

export async function testLorrigoConnection(apiKey) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) {
    return { connected: false, error: 'Enter a Lorrigo API key.' };
  }

  let response;
  try {
    response = await fetch(pickupAddressesUrl, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`
      },
      redirect: 'error',
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    return { connected: false, error: 'Could not reach the Lorrigo API. Please try again.' };
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      return { connected: false, error: 'Lorrigo rejected this key or it cannot read pickup addresses.' };
    }
    if (response.status === 429) {
      return { connected: false, error: 'Lorrigo is limiting requests. Please try again shortly.' };
    }
    return { connected: false, error: 'Lorrigo could not verify this connection. Please try again.' };
  }

  const result = await response.json().catch(() => null);
  if (!Array.isArray(result?.hubs)) {
    return { connected: false, error: 'Lorrigo returned an unexpected response.' };
  }

  return { connected: true };
}

export async function listLorrigoPickupAddresses(apiKey) {
  if (!apiKey) throw new Error('Connect Lorrigo to read pickup addresses.');
  const signal = AbortSignal.timeout(25000);
  const hubs = new Map();

  for (let page = 1; ; page += 1) {
    const url = new URL(pickupAddressesUrl);
    url.searchParams.set('page', String(page));
    const response = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      signal
    }).catch(() => null);
    if (!response?.ok) throw new Error('Lorrigo pickup addresses could not be loaded.');

    const data = await response.json().catch(() => null);
    if (!Array.isArray(data?.hubs)) throw new Error('Lorrigo returned an unexpected pickup address response.');
    const previousSize = hubs.size;
    for (const hub of data.hubs) {
      const id = hub.id || hub.lorrigoPickupId;
      if (id) hubs.set(String(id), hub);
    }
    if (!(data.hasNextPage ?? (page < Number(data.totalPages)))) return [...hubs.values()];
    if (hubs.size === previousSize) throw new Error('Lorrigo did not return the complete list of pickup addresses.');
  }
}

export async function listLorrigoOrders({ apiKey, startDate, endDate, awbNumbers }) {
  if (!apiKey) throw new Error('Connect Lorrigo to read orders.');
  const signal = AbortSignal.timeout(25000);
  const orders = [];
  const seenPages = new Set();

  for (let page = 1; ; page += 1) {
    const url = new URL('https://app.lorrigo.com/api/v2/orders');
    url.searchParams.set('page', String(page));
    url.searchParams.set('limit', '100');
    url.searchParams.set('date_field', 'created_at');
    if (startDate) url.searchParams.set('from_date', startDate);
    if (endDate) url.searchParams.set('to_date', endDate);
    if (awbNumbers?.length) {
      url.searchParams.set('search', awbNumbers.join(','));
      url.searchParams.set('search_field', 'awb');
    }

    const response = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      signal
    }).catch(() => null);

    if (response?.status === 401 || response?.status === 403) {
      throw new Error('Lorrigo denied access to orders. Check the connection key permissions.');
    }
    if (response?.status === 429) {
      throw new Error('Lorrigo is limiting requests. Refresh again shortly.');
    }
    if (!response?.ok) throw new Error('Lorrigo orders are temporarily unavailable.');

    const data = await response.json().catch(() => null);
    if (!Array.isArray(data?.orders)) throw new Error('Lorrigo returned an unexpected orders response.');

    const pageKey = JSON.stringify(data.orders.map(order => [order.id, order.shipmentId, order.awb]));
    const hasMore = data.hasMore ?? (page < Number(data.totalPages));
    if (seenPages.has(pageKey) || (hasMore && !data.orders.length)) {
      throw new Error('Lorrigo could not return a complete order list for this date range.');
    }
    seenPages.add(pageKey);
    orders.push(...data.orders);
    if (!hasMore) return orders;
  }
}

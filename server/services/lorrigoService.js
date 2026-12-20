const pickupAddressesUrl = 'https://app.lorrigo.com/api/v2/pickup-address?page=1&limit=15';

const apiBase = 'https://app.lorrigo.com/api/v2';
const RETRY_DELAYS_MS = [500, 1500];

// Retries network failures and 5xx responses; auth and client errors return immediately.
export async function fetchWithRetry(url, options, delays = RETRY_DELAYS_MS) {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(url, options).catch(() => null);
    if (response && response.status < 500) return response;
    if (attempt >= delays.length || options?.signal?.aborted) return response;
    await new Promise(resolve => setTimeout(resolve, delays[attempt]));
  }
}

function findValue(node, match) {
  if (!node || typeof node !== 'object') return null;
  for (const [key, value] of Object.entries(node)) {
    if (match(key, value)) return { parent: node, value };
  }
  for (const value of Object.values(node)) {
    const found = findValue(value, match);
    if (found) return found;
  }
  return null;
}

async function lorrigoJson(path, { token, body, method = 'POST' }) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` })
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(15000)
  }).catch(() => null);
  const data = await response?.json().catch(() => null);
  return { status: response?.status ?? 0, data };
}

export async function loginLorrigo(email, password) {
  if (!email || !password) return { ok: false, code: 'MISSING_LOGIN', error: 'Enter the Lorrigo email and password.' };
  const { status, data } = await lorrigoJson('/auth/login', { body: { email, password } });
  if (status === 400 || status === 401 || status === 403) {
    return { ok: false, code: 'INVALID_LOGIN', error: 'Lorrigo rejected the email or password.' };
  }
  if (status < 200 || status >= 300) {
    return { ok: false, code: 'UNAVAILABLE', error: 'Lorrigo login is temporarily unavailable.' };
  }
  const token = findValue(data, (key, value) =>
    /^(token|accessToken|access_token|jwt)$/i.test(key) && typeof value === 'string' && value)?.value;
  if (!token) {
    return { ok: false, code: 'UNSUPPORTED_LOGIN', error: 'Lorrigo login needs extra verification, so automatic key recovery is not possible.' };
  }
  return { ok: true, token };
}

// Regenerates the stored key when its id is known, otherwise creates a new one.
export async function mintLorrigoApiKey({ email, password, keyId, name = 'LOOMA Auto' }) {
  const login = await loginLorrigo(email, password);
  if (!login.ok) return login;

  const attempts = [];
  if (keyId) attempts.push(`/users/api-keys/${encodeURIComponent(keyId)}/regenerate`);
  attempts.push('/users/api-keys');

  for (const path of attempts) {
    const { status, data } = await lorrigoJson(path, { token: login.token, body: path.endsWith('/regenerate') ? undefined : { name } });
    if (status >= 200 && status < 300) {
      const found = findValue(data, (_, value) => typeof value === 'string' && value.startsWith('lor_sk_'));
      if (found) {
        return { ok: true, apiKey: found.value, keyId: found.parent.id != null ? String(found.parent.id) : keyId || null };
      }
    }
  }
  return { ok: false, code: 'MINT_FAILED', error: 'Lorrigo did not issue a new API key.' };
}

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
      return { connected: false, authRejected: true, error: 'Lorrigo rejected this key or it cannot read pickup addresses.' };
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

class IncompleteOrderListError extends Error {}

// Lorrigo reports hasMore: false on page 1 even when totalPages > 1, so paging follows totalPages
// and the result must match the reported total. A list that shifts while paging is read again once.
export async function listLorrigoOrders(selection) {
  if (!selection?.apiKey) throw new Error('Connect Lorrigo to read orders.');
  const signal = AbortSignal.timeout(45000);
  try {
    return await readLorrigoOrderPages(selection, signal);
  } catch (error) {
    if (!(error instanceof IncompleteOrderListError)) throw error;
    return readLorrigoOrderPages(selection, signal);
  }
}

async function readLorrigoOrderPages({ apiKey, startDate, endDate, awbNumbers }, signal) {
  const orders = new Map();
  const seenPages = new Set();
  let total = null;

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

    const response = await fetchWithRetry(url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      signal
    });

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
    const totalPages = Number(data.totalPages);
    const hasMore = Number.isSafeInteger(totalPages) ? page < totalPages : data.hasMore === true;
    if (seenPages.has(pageKey) || (hasMore && !data.orders.length)) {
      throw new IncompleteOrderListError('Lorrigo could not return a complete order list for this date range.');
    }
    seenPages.add(pageKey);
    for (const order of data.orders) {
      orders.set(String(order.shipmentId || order.id || order.awb || orders.size), order);
    }
    if (Number.isSafeInteger(Number(data.total))) total = Number(data.total);
    if (!hasMore) break;
  }

  if (total != null && orders.size !== total) {
    throw new IncompleteOrderListError(`Lorrigo returned ${orders.size} of ${total} orders for this date range.`);
  }
  const result = [...orders.values()];
  result.providerTotal = total;
  return result;
}

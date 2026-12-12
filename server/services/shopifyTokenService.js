import { queryOneAsync } from '../db/database.js';
import { decryptCredentials, encryptCredentials } from '../utils/credentialCrypto.js';

export const SHOPIFY_STORE_DOMAIN_ERROR = 'Enter your Shopify store address in the format your-store.myshopify.com. Check the spelling of myshopify.com.';
export const SHOPIFY_CLIENT_CREDENTIALS = 'client_credentials';
const requiredScopes = ['read_orders', 'read_products'];
const allowedScopes = new Set([...requiredScopes, 'read_all_orders']);
const renewals = new Map();

export function normalizeShopifyStoreDomain(value) {
  if (typeof value !== 'string') return null;
  const domain = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
  const match = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.myshopify\.com)?$/.exec(domain);
  return match ? `${match[1]}.myshopify.com` : null;
}

export async function issueShopifyClientToken({ storeDomain, clientId, clientSecret } = {}) {
  const domain = normalizeShopifyStoreDomain(storeDomain);
  const id = typeof clientId === 'string' ? clientId.trim() : '';
  const secret = typeof clientSecret === 'string' ? clientSecret.trim() : '';
  if (!domain) throw new Error(SHOPIFY_STORE_DOMAIN_ERROR);
  if (!id || !secret) throw new Error('Enter the Client ID and Client Secret for the Shopify app installed on this store.');

  const issuedAt = Date.now();
  const response = await fetch(`https://${domain}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: SHOPIFY_CLIENT_CREDENTIALS, client_id: id, client_secret: secret }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  }).catch(() => { throw new Error('LOOMA could not reach the Shopify token service. Check the store address and try again.'); });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const code = String(result?.error ?? '').trim();
    if (code === 'shop_not_permitted') throw new Error('The Shopify app and store must belong to the same Shopify organization.');
    if (code === 'app_not_installed') throw new Error('This app is not installed on the Shopify store. Install it on this store and try again.');
    if (response.status === 429 || response.status >= 500) throw new Error('The Shopify token service is temporarily unavailable. Try again shortly.');
    throw new Error('Shopify rejected the app credentials. Check the Client ID, Client Secret and store address.');
  }

  if (typeof result?.access_token !== 'string' || !result.access_token.trim()
      || !Number.isSafeInteger(result.expires_in) || result.expires_in <= 0) {
    throw new Error('Shopify did not return a valid expiring access token.');
  }
  const scopes = String(result.scope ?? '').split(',').map(scope => scope.trim()).filter(Boolean);
  if (!requiredScopes.every(scope => scopes.includes(scope))) {
    throw new Error('The Shopify app needs Read orders and Read products access.');
  }
  if (scopes.some(scope => !allowedScopes.has(scope))) {
    throw new Error('Use a dedicated Shopify app with read-only access to orders and products.');
  }
  return {
    storeDomain: domain, clientId: id, clientSecret: secret,
    accessToken: result.access_token, expiresAt: issuedAt + result.expires_in * 1000,
    renewalMode: SHOPIFY_CLIENT_CREDENTIALS
  };
}

function tokenUsable(credentials) {
  return Boolean(credentials?.accessToken) && credentials.expiresAt > Date.now() + 60_000;
}

async function readManagedConnection(tenantId, storeDomain) {
  const row = await queryOneAsync(`SELECT credentials_encrypted FROM tenant_connections
    WHERE tenant_id = ? AND provider = 'shopify' AND auth_type = ? AND enabled IS TRUE AND status <> 'DISCONNECTED'`,
  [tenantId, SHOPIFY_CLIENT_CREDENTIALS]);
  const credentials = decryptCredentials(row?.credentials_encrypted);
  if (credentials?.renewalMode !== SHOPIFY_CLIENT_CREDENTIALS || credentials.storeDomain !== storeDomain) {
    throw new Error('The Shopify connection changed. Start a new sync.');
  }
  return { row, credentials };
}

async function renewShopifyToken(tenantId, storeDomain, rejectedToken) {
  if (!tenantId) throw new Error('A workspace is required to renew Shopify access.');
  const key = JSON.stringify([tenantId, storeDomain]);
  const pending = renewals.get(key);
  if (pending) return pending;

  const operation = (async () => {
    const { row, credentials } = await readManagedConnection(tenantId, storeDomain);
    if (tokenUsable(credentials) && credentials.accessToken !== rejectedToken) return credentials;

    const renewed = await issueShopifyClientToken(credentials);
    const saved = await queryOneAsync(`UPDATE tenant_connections SET credentials_encrypted = ?
      WHERE tenant_id = ? AND provider = 'shopify' AND auth_type = ? AND enabled IS TRUE AND status <> 'DISCONNECTED'
      AND credentials_encrypted = ? RETURNING id`,
    [encryptCredentials(renewed), tenantId, SHOPIFY_CLIENT_CREDENTIALS, row.credentials_encrypted]);
    if (saved) return renewed;

    const current = (await readManagedConnection(tenantId, storeDomain)).credentials;
    if (tokenUsable(current) && current.accessToken !== rejectedToken) return current;
    throw new Error('The Shopify connection changed. Start a new sync.');
  })().finally(() => renewals.delete(key));
  renewals.set(key, operation);
  return operation;
}

export async function fetchShopifySyncPage({ tenantId, credentials, url, timeoutMs }) {
  const target = new URL(url);
  const store = normalizeShopifyStoreDomain(credentials.storeDomain);
  if (!store || target.origin !== `https://${store}` || !target.pathname.startsWith('/admin/api/')) {
    throw new Error('Shopify returned an unexpected API address.');
  }

  const managed = credentials.renewalMode === SHOPIFY_CLIENT_CREDENTIALS;
  if (managed && !tokenUsable(credentials)) {
    Object.assign(credentials, await renewShopifyToken(tenantId, store));
  }
  const read = accessToken => fetch(target.href, {
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs)
  });
  const token = credentials.accessToken;
  const response = await read(token);
  if (response.status !== 401 || !managed) return response;

  await response.body?.cancel().catch(() => {});
  Object.assign(credentials, await renewShopifyToken(tenantId, store, token));
  return read(credentials.accessToken);
}

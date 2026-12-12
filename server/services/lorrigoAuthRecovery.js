import { runAsync } from '../db/database.js';
import { encryptCredentials } from '../utils/credentialCrypto.js';
import { mintLorrigoApiKey, testLorrigoConnection } from './lorrigoService.js';

const VERIFY_TTL_MS = 5 * 60 * 1000;
const FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

const verified = new Map();
const failedAt = new Map();
const inFlight = new Map();

async function persist(tenantId, credentials, error) {
  const now = new Date().toISOString();
  if (error) {
    await runAsync(
      `UPDATE tenant_connections SET status = 'ERROR', last_failure_at = ?, last_error_code = ?, last_error_summary = ?, updated_at = ?
       WHERE tenant_id = ? AND provider = 'lorrigo'`,
      [now, error.code, error.message, now, tenantId]
    );
    return;
  }
  await runAsync(
    `UPDATE tenant_connections SET status = 'CONNECTED', credentials_encrypted = ?, last_success_at = ?, last_error_code = NULL,
       last_error_summary = NULL, updated_at = ? WHERE tenant_id = ? AND provider = 'lorrigo'`,
    [encryptCredentials(credentials), now, now, tenantId]
  );
}

async function recover(tenantId, credentials) {
  const { email, password } = credentials.autoLogin;
  const minted = await mintLorrigoApiKey({ email, password, keyId: credentials.keyId });
  if (!minted.ok) {
    failedAt.set(tenantId, Date.now());
    await persist(tenantId, credentials, { code: `LORRIGO_${minted.code}`, message: minted.error });
    return credentials;
  }
  const next = { ...credentials, apiKey: minted.apiKey, keyId: minted.keyId };
  await persist(tenantId, next);
  failedAt.delete(tenantId);
  verified.set(tenantId, { apiKey: next.apiKey, at: Date.now() });
  return next;
}

// Returns credentials with a working API key, minting a new one when Lorrigo rejects the stored key.
export async function ensureLorrigoCredentials(tenantId, credentials) {
  if (!credentials?.autoLogin?.email || !credentials.autoLogin.password) return credentials;

  const recent = verified.get(tenantId);
  if (recent?.apiKey === credentials.apiKey && Date.now() - recent.at < VERIFY_TTL_MS) return credentials;
  if (Date.now() - (failedAt.get(tenantId) ?? 0) < FAILURE_COOLDOWN_MS) return credentials;

  let pending = inFlight.get(tenantId);
  if (!pending) {
    pending = (async () => {
      const probe = credentials.apiKey ? await testLorrigoConnection(credentials.apiKey) : { authRejected: true };
      if (probe.connected) {
        verified.set(tenantId, { apiKey: credentials.apiKey, at: Date.now() });
        return credentials;
      }
      return probe.authRejected ? recover(tenantId, credentials) : credentials;
    })().finally(() => inFlight.delete(tenantId));
    inFlight.set(tenantId, pending);
  }
  return pending;
}

export function resetLorrigoRecoveryState() {
  verified.clear();
  failedAt.clear();
  inFlight.clear();
}

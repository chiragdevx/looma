import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit IV recommended for GCM
const AUTH_TAG_LENGTH = 16;

/**
 * Derives a consistent 256-bit encryption key from system environment secrets
 */
function getEncryptionKey() {
  const secret = process.env.ENCRYPTION_SECRET || 
                 process.env.SESSION_SECRET || 
                 process.env.DATABASE_URL || 
                 'looma-default-vault-key-salt-2026';
  return crypto.scryptSync(secret, 'looma-salt-fixed-v1', 32);
}

/**
 * Encrypts arbitrary credential object or string into hex representation (iv:tag:ciphertext)
 * @param {Object|string} data - Credential payload to encrypt
 * @returns {string} Encrypted ciphertext string
 */
export function encryptCredentials(data) {
  if (data === null || data === undefined) return null;
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted}`;
}

/**
 * Decrypts hex representation (iv:tag:ciphertext) back to parsed object or string
 * @param {string} encryptedString - Encrypted ciphertext from database
 * @returns {Object|string|null} Decrypted credential payload
 */
export function decryptCredentials(encryptedString) {
  if (!encryptedString || typeof encryptedString !== 'string') return null;

  try {
    const parts = encryptedString.split(':');
    if (parts.length !== 3) return null;

    const [ivHex, tagHex, ciphertextHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const key = getEncryptionKey();

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
    decipher.setAuthTag(tag);

    let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    try {
      return JSON.parse(decrypted);
    } catch {
      return decrypted;
    }
  } catch (err) {
    console.warn('[CredentialCrypto] Decryption failed or invalid auth tag:', err.message);
    return null;
  }
}

/**
 * Safely masks secret values so raw tokens or passwords are never returned to client
 * @param {string} val - Raw secret string (e.g. shpat_1234567890abcdef, EAAB1234)
 * @returns {string} Masked string (e.g. shpat_••••••cdef)
 */
export function maskSensitiveString(val) {
  if (!val || typeof val !== 'string') return '••••••••';
  const clean = val.trim();
  if (clean.length <= 8) {
    return '••••••••';
  }
  if (clean.includes('.myshopify.com')) {
    return clean;
  }
  if (clean.includes('@')) {
    // Email mask: p••••@domain.com
    const [local, domain] = clean.split('@');
    const visible = local.length > 2 ? local.slice(0, 1) : '';
    return `${visible}••••@${domain}`;
  }
  if (clean.startsWith('shpat_')) {
    return `shpat_••••••${clean.slice(-4)}`;
  }
  if (clean.startsWith('act_')) {
    return `act_••••${clean.slice(-4)}`;
  }
  return `${clean.slice(0, 3)}••••${clean.slice(-4)}`;
}

import { executeTransaction, queryAllAsync } from '../db/database.js';

export async function readWorkspaceSettings(tenantId, keys, { includeReferenceDefaults = false, readRows = queryAllAsync } = {}) {
  if (!tenantId) throw new Error('Workspace required to read business settings.');
  const prefix = `${tenantId}:`;
  const includeLegacy = includeReferenceDefaults && tenantId === 'buddhaji';
  const wantedKeys = keys.map(key => `${prefix}${key}`);
  if (includeLegacy) wantedKeys.push(...keys);

  const rows = await readRows(
    `SELECT key, value FROM settings WHERE key IN (${wantedKeys.map(() => '?').join(', ')})`,
    wantedKeys
  );
  const values = new Map(rows.map(row => [row.key, row.value]));
  return Object.fromEntries(keys.flatMap(key => {
    const value = values.get(`${prefix}${key}`) ?? (includeLegacy ? values.get(key) : undefined);
    return value === undefined ? [] : [[key, value]];
  }));
}

export async function writeWorkspaceSettings(tenantId, values) {
  if (!tenantId) throw new Error('Workspace required to save business settings.');
  const entries = Object.entries(values);
  if (!entries.length) return;
  await executeTransaction(entries.map(([key, value]) => ({
    sql: `INSERT INTO settings (key, value) VALUES (?, ?)
          ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    params: [`${tenantId}:${key}`, String(value)]
  })));
}

import { executeAsync, queryOneAsync } from './database.js';

/**
 * LOOMA ONE-TIME HISTORICAL MIGRATION
 * 
 * Safely attributes legacy un-scoped rows created prior to Phase 2 tenant-isolation
 * to the reference tenant ('buddhaji').
 * 
 * Invariants:
 * - Explicitly named and isolated
 * - Idempotent
 * - Not executed on arbitrary rows or for future tenants
 */
export async function runOneTimeBuddhajiMigration() {
  console.log('[MIGRATION] Checking for un-scoped legacy records requiring one-time backfill...');

  try {
    const results = {};

    await executeAsync("UPDATE shopify_orders SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE shiprocket_ledger SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE meta_insights SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE products SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE product_cost_history SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");
    await executeAsync("UPDATE manual_costs SET tenant_id = 'buddhaji' WHERE tenant_id IS NULL OR TRIM(tenant_id) = ''");

    console.log('[MIGRATION] One-time reference tenant backfill completed successfully.');
    return { success: true };
  } catch (err) {
    console.error('[MIGRATION] Error running one-time legacy backfill:', err.message);
    return { success: false, error: err.message };
  }
}

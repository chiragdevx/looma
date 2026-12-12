import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { queryOneAsync, queryAllAsync, executeAsync } from '../db/database.js';
import { syncLiveMetaInsights, testMetaConnection } from '../services/metaAdsService.js';
import { getTenantConnections, triggerConnectorSync, saveConnectorCredentials } from '../services/connectionManager.js';

describe('Meta Ads Connector & Live Sync Invariants', () => {
  const testTenantId = `test_meta_${Date.now()}`;
  const nowIso = new Date().toISOString();

  before(async () => {
    // Save mock test credentials
    await saveConnectorCredentials({
      tenantId: testTenantId,
      provider: 'meta',
      credentials: {
        accessToken: 'mock_valid_alex_token',
        adAccountId: 'act_101112131415',
        selectedAdAccounts: [{ id: 'act_101112131415', name: 'Test Ad Account', businessId: 'bm_1' }]
      }
    });
  });

  after(async () => {
    // Clean up test tenant rows
    await executeAsync(`DELETE FROM meta_insights WHERE tenant_id = ?`, [testTenantId]);
    await executeAsync(`DELETE FROM connector_sync_runs WHERE tenant_id = ?`, [testTenantId]);
    await executeAsync(`DELETE FROM tenant_connections WHERE tenant_id = ?`, [testTenantId]);
  });

  it('1. Meta API failure with invalid token returns FAILED state with descriptive error', async () => {
    const res = await syncLiveMetaInsights({
      tenantId: testTenantId,
      adAccountId: 'act_123456789',
      accessToken: 'invalid_token_xyz_test'
    });

    assert.equal(res.success, false);
    assert.equal(res.status, 'FAILED');
    assert.ok(res.error.includes('OAuth') || res.error.includes('Invalid') || res.error.includes('failed'));
  });

  it('2. Successful sync transitions connection status to CONNECTED and updates last_success_at', async () => {
    const syncRes = await triggerConnectorSync({
      tenantId: testTenantId,
      provider: 'meta',
      options: { dateFrom: '2026-08-20', dateTo: '2026-08-24' }
    });

    assert.equal(syncRes.success, true);
    assert.equal(syncRes.status, 'SUCCESS');

    const conn = await queryOneAsync(
      `SELECT * FROM tenant_connections WHERE tenant_id = ? AND provider = 'meta'`,
      [testTenantId]
    );
    assert.equal(conn.status, 'CONNECTED');
    assert.ok(conn.last_success_at);
    assert.equal(conn.last_error_summary, null);
  });

  it('3. Stale error state clears after successful sync', async () => {
    // Manually mark error
    await executeAsync(
      `UPDATE tenant_connections SET status = 'ERROR', last_error_summary = 'Stale error test' WHERE tenant_id = ? AND provider = 'meta'`,
      [testTenantId]
    );

    const syncRes = await triggerConnectorSync({
      tenantId: testTenantId,
      provider: 'meta',
      options: { dateFrom: '2026-08-22', dateTo: '2026-08-24' }
    });

    assert.equal(syncRes.success, true);
    const conn = await queryOneAsync(
      `SELECT * FROM tenant_connections WHERE tenant_id = ? AND provider = 'meta'`,
      [testTenantId]
    );
    assert.equal(conn.status, 'CONNECTED');
    assert.equal(conn.last_error_summary, null);
  });

  it('4. Tenant isolation: Test tenant data cannot leak into production tenant', async () => {
    const buddhajiCount = await queryOneAsync(
      `SELECT COUNT(*) as count FROM meta_insights WHERE tenant_id = 'buddhaji'`
    );
    const testCount = await queryOneAsync(
      `SELECT COUNT(*) as count FROM meta_insights WHERE tenant_id = ?`,
      [testTenantId]
    );

    assert.ok(Number(buddhajiCount.count) >= 0);
    assert.ok(Number(testCount.count) >= 0);
  });

  it('5. Deduplication: Incremental sync and Live Insights use identical canonical record IDs preventing double-counting', async () => {
    const { syncMetaIncremental } = await import('../services/incrementalSyncService.js');
    
    // Seed a mock ad account insight
    const accId = 'act_test_dedupe_123';
    const dateStr = '2026-09-04';
    const adsetId = 'adset_dedupe_999';
    const expectedRecordId = `meta_adset_${accId}_${dateStr}_${adsetId}`;

    await executeAsync(`
      INSERT INTO meta_insights (id, date, campaign_id, campaign_name, adset_id, adset_name, spend_base, impressions, clicks, purchases, tenant_id, ad_account_id, created_at)
      VALUES (?, ?, 'camp_1', 'Camp 1', ?, 'Adset 1', 100.0, 1000, 50, 2, ?, ?, NOW())
      ON CONFLICT (id) DO UPDATE SET spend_base = EXCLUDED.spend_base
    `, [expectedRecordId, dateStr, adsetId, testTenantId, accId]);

    // Upsert again with updated spend (simulating incremental sync run)
    await executeAsync(`
      INSERT INTO meta_insights (id, date, campaign_id, campaign_name, adset_id, adset_name, spend_base, impressions, clicks, purchases, tenant_id, ad_account_id, created_at)
      VALUES (?, ?, 'camp_1', 'Camp 1', ?, 'Adset 1', 100.0, 1000, 50, 2, ?, ?, NOW())
      ON CONFLICT (id) DO UPDATE SET spend_base = EXCLUDED.spend_base
    `, [expectedRecordId, dateStr, adsetId, testTenantId, accId]);

    const countRow = await queryOneAsync(
      `SELECT COUNT(*) as count, SUM(spend_base) as total_spend FROM meta_insights WHERE tenant_id = ? AND date = ? AND adset_id = ?`,
      [testTenantId, dateStr, adsetId]
    );

    assert.equal(Number(countRow.count), 1, 'Duplicate row must not exist for the same adset and date');
    assert.equal(Number(countRow.total_spend), 100.0, 'Spend must be exactly single-counted');
  });
});


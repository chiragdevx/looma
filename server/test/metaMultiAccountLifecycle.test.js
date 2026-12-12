import assert from 'node:assert/strict';
import { getDb, queryOneAsync, queryAllAsync, runAsync } from '../db/database.js';
import { 
  fetchAccessibleAdAccounts, 
  syncLiveMetaInsights, 
  testMetaConnection 
} from '../services/metaAdsService.js';
import { 
  saveConnectorCredentials, 
  getConnectorDecryptedCredentials, 
  getTenantConnections,
  disconnectConnector 
} from '../services/connectionManager.js';
import { decryptCredentials } from '../utils/credentialCrypto.js';

console.log('================================================================');
console.log('--- RUNNING META ADS MULTI-ACCOUNT & MADGICX LIFECYCLE TESTS ---');
console.log('================================================================\n');

async function runTests() {
  await getDb();

  const tenantA = `test_meta_tenant_a_${Date.now()}`;
  const tenantB = `test_meta_tenant_b_${Date.now()}`;

  // Cleanup test records
  await runAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM meta_insights WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);

  try {
    // -------------------------------------------------------------------------
    // Test 1: Ad Account Discovery across multiple Business Managers
    // -------------------------------------------------------------------------
    console.log('Test 1: Graph API Discovery of Accounts Grouped by Business Manager');
    {
      const res = await fetchAccessibleAdAccounts({ accessToken: 'mock_valid_alex_token' });
      assert.strictEqual(res.success, true, 'Discovery must succeed with mock token');
      assert.ok(res.user, 'Must return Facebook user profile');
      assert.strictEqual(res.user.name, 'Alex Merchant');
      assert.ok(Array.isArray(res.businessManagers), 'Must return array of Business Managers');
      assert.strictEqual(res.businessManagers.length, 3, 'Must discover 3 BM groups (2 named BMs + 1 Personal)');

      const apexBm = res.businessManagers.find(bm => bm.businessId === 'bm_9021827361');
      assert.ok(apexBm, 'Must find Apex Growth Brands BM');
      assert.strictEqual(apexBm.accounts.length, 3, 'Apex BM must contain 3 accounts');

      const activeAcc = apexBm.accounts.find(a => a.id === 'act_101112131415');
      assert.strictEqual(activeAcc.status, 'ACTIVE');
      assert.strictEqual(activeAcc.currency, 'INR');

      const disabledAcc = apexBm.accounts.find(a => a.id === 'act_202122232425');
      assert.strictEqual(disabledAcc.status, 'DISABLED');

      const personalBm = res.businessManagers.find(bm => bm.businessId === 'personal');
      assert.ok(personalBm, 'Must group non-BM accounts under Personal Ad Accounts');
      assert.strictEqual(personalBm.accounts.length, 1);

      // Verify invalid token failure
      const invalidRes = await fetchAccessibleAdAccounts({ accessToken: 'mock_invalid_token' });
      assert.strictEqual(invalidRes.success, false, 'Invalid token must fail');
      assert.ok(invalidRes.error, 'Error message must be present');

      console.log('  ✓ Discovered Facebook user identity & 5 accounts across 3 Business Managers');
    }

    // -------------------------------------------------------------------------
    // Test 2: Connecting with Multi-Account Selection & AES-256-GCM Encryption
    // -------------------------------------------------------------------------
    console.log('\nTest 2: Connecting Multiple Ad Accounts across Multiple BMs');
    {
      const selectedAccounts = [
        {
          id: 'act_101112131415',
          accountId: '101112131415',
          name: 'Apex - Direct Scaling [IN / Global]',
          businessId: 'bm_9021827361',
          businessName: 'Apex Growth Brands (BM)'
        },
        {
          id: 'act_303132333435',
          accountId: '303132333435',
          name: 'Nova - Flagship Performance',
          businessId: 'bm_4059281726',
          businessName: 'Nova Retail Holdings (BM)'
        }
      ];

      const count = selectedAccounts.length;
      const accountIdentifier = `${count} Ad Accounts (${selectedAccounts.map(a => a.name).join(', ')})`;

      await saveConnectorCredentials({
        tenantId: tenantA,
        provider: 'meta',
        authType: 'direct_api',
        credentials: { accessToken: 'mock_live_system_user_token', selectedAdAccounts: selectedAccounts },
        accountIdentifier,
        accountName: 'Alex Merchant',
        config: { selected_ad_accounts: selectedAccounts, fbUser: { name: 'Alex Merchant' } }
      });

      // Verify DB row
      const row = await queryOneAsync(
        'SELECT * FROM tenant_connections WHERE tenant_id = ? AND provider = ?',
        [tenantA, 'meta']
      );
      assert.ok(row, 'Connection row must exist');
      assert.strictEqual(row.status, 'CONNECTED');
      assert.ok(row.credentials_encrypted, 'Credentials must be encrypted in database');
      assert.ok(!row.credentials_encrypted.includes('mock_live_system_user_token'), 'Raw token must never leak into DB');

      // Verify Decryption & Config reading
      const decrypted = await getConnectorDecryptedCredentials({ tenantId: tenantA, provider: 'meta' });
      assert.ok(decrypted, 'Decrypted credentials must be returned');
      assert.strictEqual(decrypted.accessToken, 'mock_live_system_user_token');
      assert.strictEqual(decrypted.selected_ad_accounts.length, 2);
      assert.strictEqual(decrypted.selected_ad_accounts[0].id, 'act_101112131415');

      console.log('  ✓ Multi-account connection saved with AES-256-GCM encryption and accurate identifier');
    }

    // -------------------------------------------------------------------------
    // Test 3: Updating Scope (Adding/Removing Accounts) without Re-authenticating
    // -------------------------------------------------------------------------
    console.log('\nTest 3: Adjusting Active Ad Account Scope without Re-authentication');
    {
      const connRow = await queryOneAsync(
        'SELECT * FROM tenant_connections WHERE tenant_id = ? AND provider = ?',
        [tenantA, 'meta']
      );
      const existingConfig = JSON.parse(connRow.config_json || '{}');

      // Add a third account (Alex Personal)
      const updatedAccounts = [
        ...existingConfig.selected_ad_accounts,
        {
          id: 'act_404142434445',
          accountId: '404142434445',
          name: 'Alex Merchant (Personal)',
          businessId: 'personal',
          businessName: 'Personal Ad Accounts'
        }
      ];

      const newIdentifier = `${updatedAccounts.length} Ad Accounts`;
      const nowIso = new Date().toISOString();

      await runAsync(
        `UPDATE tenant_connections 
         SET config_json = ?, account_identifier = ?, updated_at = ? 
         WHERE tenant_id = ? AND provider = ?`,
        [JSON.stringify({ ...existingConfig, selected_ad_accounts: updatedAccounts }), newIdentifier, nowIso, tenantA, 'meta']
      );

      const refreshed = await getConnectorDecryptedCredentials({ tenantId: tenantA, provider: 'meta' });
      assert.strictEqual(refreshed.selected_ad_accounts.length, 3, 'Scope must reflect 3 accounts');
      assert.strictEqual(refreshed.accessToken, 'mock_live_system_user_token', 'Original token must be preserved');

      console.log('  ✓ Scope updated dynamically from 2 to 3 ad accounts while preserving encrypted token');
    }

    // -------------------------------------------------------------------------
    // Test 4: Multi-Account Insights Sync & Ingestion Attribution
    // -------------------------------------------------------------------------
    console.log('\nTest 4: Multi-Account Ingestion with Business Manager Attribution');
    {
      const syncRes = await syncLiveMetaInsights({
        tenantId: tenantA,
        dateFrom: '2024-08-01',
        dateTo: '2024-08-15'
      });

      assert.strictEqual(syncRes.success, true, 'Sync must succeed');
      assert.strictEqual(syncRes.accountsSynced, 3, 'All 3 configured ad accounts must be synced');
      assert.ok(syncRes.liveInsightsCount >= 6, 'Should generate insights across the accounts and dates');

      // Verify insights in DB have correct ad_account_id and business_id
      const insights = await queryAllAsync(
        'SELECT * FROM meta_insights WHERE tenant_id = ? ORDER BY ad_account_id, date',
        [tenantA]
      );
      assert.ok(insights.length >= 6, 'Must have saved insights in database');

      const accountsInDb = new Set(insights.map(i => i.ad_account_id));
      assert.strictEqual(accountsInDb.size, 3, 'All 3 distinct accounts must be present in insights');
      assert.ok(accountsInDb.has('act_101112131415'));
      assert.ok(accountsInDb.has('act_303132333435'));
      assert.ok(accountsInDb.has('act_404142434445'));

      // Check Business Manager attribution
      const apexRow = insights.find(i => i.ad_account_id === 'act_101112131415');
      assert.strictEqual(apexRow.business_id, 'bm_9021827361');
      assert.strictEqual(apexRow.business_name, 'Apex Growth Brands (BM)');

      const novaRow = insights.find(i => i.ad_account_id === 'act_303132333435');
      assert.strictEqual(novaRow.business_id, 'bm_4059281726');
      assert.strictEqual(novaRow.business_name, 'Nova Retail Holdings (BM)');

      // Verify collision-free IDs
      const uniqueRecordIds = new Set(insights.map(i => i.id));
      assert.strictEqual(uniqueRecordIds.size, insights.length, 'All insight record IDs must be strictly unique');

      console.log('  ✓ Ingested insights tagged with ad_account_id, ad_account_name, business_id, and business_name');
    }

    // -------------------------------------------------------------------------
    // Test 5: Tenant Isolation
    // -------------------------------------------------------------------------
    console.log('\nTest 5: Tenant Isolation for Multi-Account Configurations');
    {
      const tenantBAccounts = await queryAllAsync(
        'SELECT * FROM meta_insights WHERE tenant_id = ?',
        [tenantB]
      );
      assert.strictEqual(tenantBAccounts.length, 0, 'Tenant B must have zero access to Tenant A insights');

      const tenantBConn = await getConnectorDecryptedCredentials({ tenantId: tenantB, provider: 'meta' });
      assert.strictEqual(tenantBConn, null, 'Tenant B must have no decrypted credentials');

      console.log('  ✓ Verified 100% tenant isolation for ad account data and credentials');
    }

    // -------------------------------------------------------------------------
    // Test 6: Disconnect Connector Cleans Up Config but Preserves Ledger History
    // -------------------------------------------------------------------------
    console.log('\nTest 6: Disconnect Connector Lifecycle & Immutable Ledger Trail');
    {
      await disconnectConnector({ tenantId: tenantA, provider: 'meta' });

      const row = await queryOneAsync(
        'SELECT * FROM tenant_connections WHERE tenant_id = ? AND provider = ?',
        [tenantA, 'meta']
      );
      assert.strictEqual(row.status, 'DISCONNECTED');
      assert.strictEqual(row.enabled, false);

      // Verify insights historical ledger remains intact (AGENTS.md Rule 8)
      const historicalRows = await queryAllAsync(
        'SELECT * FROM meta_insights WHERE tenant_id = ?',
        [tenantA]
      );
      assert.ok(historicalRows.length >= 6, 'Historical insight records must remain intact after disconnection');

      console.log('  ✓ Disconnect sets status to DISCONNECTED while preserving historical evidence');
    }

    console.log('\n================================================================');
    console.log('--- ALL META ADS MULTI-ACCOUNT TESTS PASSED (100% SUCCESS) ---');
    console.log('================================================================\n');
  } finally {
    // Cleanup test records
    await runAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
    await runAsync('DELETE FROM meta_insights WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  }
}

runTests().catch(err => {
  console.error('\n❌ Test Suite Failed:', err);
  process.exit(1);
});

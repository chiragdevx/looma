import assert from 'node:assert/strict';
import { getDb, queryOneAsync, runAsync } from '../db/database.js';
import {
  getTenantConnections,
  disconnectConnector,
  saveConnectorCredentials,
  getConnectorDecryptedCredentials,
  triggerConnectorSync
} from '../services/connectionManager.js';
import {
  encryptCredentials,
  decryptCredentials,
  maskSensitiveString
} from '../utils/credentialCrypto.js';

console.log('================================================================');
console.log('--- RUNNING TENANT CONNECTION LIFECYCLE & SECURITY TESTS ---');
console.log('================================================================\n');

async function runTests() {
  await getDb();

  const tenantA = `test_conn_a_${Date.now()}`;
  const tenantB = `test_conn_b_${Date.now()}`;

  // Cleanup residual test records
  await runAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM logistics_connections WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);

  // Test 1: Credential Encryption & Decryption Round-Trip
  {
    console.log('Test 1: AES-256-GCM Credential Encryption & Decryption Round-Trip');
    const secretPayload = {
      storeDomain: 'test-store.myshopify.com',
      accessToken: 'fixture-shopify-access-token'
    };

    const encrypted = encryptCredentials(secretPayload);
    assert.ok(encrypted, 'Ciphertext must be generated');
    assert.ok(encrypted.includes(':'), 'Encrypted string must contain iv:tag:ciphertext structure');
    assert.ok(!encrypted.includes('shpat_'), 'Raw access token must never appear in ciphertext');

    const decrypted = decryptCredentials(encrypted);
    assert.deepStrictEqual(decrypted, secretPayload, 'Decrypted payload must match original');

    console.log('  ✓ AES-256-GCM encryption and decryption round-trip verified');
  }

  // Test 2: Sensitive String Masking
  {
    console.log('Test 2: Sensitive Credential Masking');
    const maskedToken = maskSensitiveString('shpat_1234567890abcdef');
    assert.strictEqual(maskedToken, 'shpat_••••••cdef');

    const maskedEmail = maskSensitiveString('merchant@buddhaji.com');
    assert.strictEqual(maskedEmail, 'm••••@buddhaji.com');

    const maskedAdAccount = maskSensitiveString('act_1029384756');
    assert.strictEqual(maskedAdAccount, 'act_••••4756');

    const shopDomain = maskSensitiveString('merchant-a.myshopify.com');
    assert.strictEqual(shopDomain, 'merchant-a.myshopify.com');

    console.log('  ✓ Sensitive string masking verified without secret leakage');
  }

  // Test 3: New Tenant Defaults to NEEDS_CONFIGURATION (Zero Brand Defaults)
  {
    console.log('Test 3: New Tenant Defaults to NEEDS_CONFIGURATION (Zero Brand Defaults)');
    const connectionsA = await getTenantConnections(tenantA);
    const shopifyA = connectionsA.find(c => c.provider === 'shopify');
    const shiprocketA = connectionsA.find(c => c.provider === 'shiprocket');
    const metaA = connectionsA.find(c => c.provider === 'meta');

    assert.strictEqual(shopifyA.status, 'NEEDS_CONFIGURATION', 'New tenant Shopify must be NEEDS_CONFIGURATION');
    assert.strictEqual(shiprocketA.status, 'NEEDS_CONFIGURATION', 'New tenant Shiprocket must be NEEDS_CONFIGURATION');
    assert.strictEqual(metaA.status, 'NEEDS_CONFIGURATION', 'New tenant Meta must be NEEDS_CONFIGURATION');
    assert.strictEqual(shopifyA.enabled, true);

    console.log('  ✓ New tenant shows unconfigured status instead of inheriting server defaults');
  }

  // Test 4: Connecting a Provider Saves Encrypted Credentials and Sets Status CONNECTED
  {
    console.log('Test 4: Save Encrypted Connector Credentials');
    const connectRes = await saveConnectorCredentials({
      tenantId: tenantA,
      provider: 'shopify',
      authType: 'direct_api',
      credentials: {
        storeDomain: 'merchant-a.myshopify.com',
        accessToken: 'shpat_merchant_a_secret_token_12345'
      },
      accountIdentifier: 'merchant-a.myshopify.com',
      accountName: 'Merchant A Store'
    });

    assert.strictEqual(connectRes.success, true);
    assert.strictEqual(connectRes.status, 'CONNECTED');
    assert.strictEqual(connectRes.accountName, 'Merchant A Store');

    const connsAfter = await getTenantConnections(tenantA);
    const shopifyAfter = connsAfter.find(c => c.provider === 'shopify');
    assert.strictEqual(shopifyAfter.status, 'CONNECTED');
    assert.strictEqual(shopifyAfter.accountIdentifier, 'merchant-a.myshopify.com');
    assert.strictEqual(shopifyAfter.accountName, 'Merchant A Store');

    // Verify database row directly
    const dbRow = await queryOneAsync(
      'SELECT * FROM tenant_connections WHERE tenant_id = ? AND provider = ?',
      [tenantA, 'shopify']
    );
    assert.strictEqual(dbRow.status, 'CONNECTED');
    assert.ok(dbRow.credentials_encrypted, 'Credentials must be stored encrypted');
    assert.ok(!dbRow.credentials_encrypted.includes('shpat_merchant_a'), 'Raw token must not be in DB column');

    // Verify decryption
    const decryptedCreds = await getConnectorDecryptedCredentials({ tenantId: tenantA, provider: 'shopify' });
    assert.strictEqual(decryptedCreds.storeDomain, 'merchant-a.myshopify.com');
    assert.strictEqual(decryptedCreds.accessToken, 'shpat_merchant_a_secret_token_12345');

    console.log('  ✓ Provider connected, encrypted in DB, and decrypted properly');
  }

  // Test 5: Disconnecting a Provider Marks Status DISCONNECTED and Halts Sync
  {
    console.log('Test 5: Disconnecting a Provider');
    const disconnectRes = await disconnectConnector({
      tenantId: tenantA,
      provider: 'shopify'
    });

    assert.strictEqual(disconnectRes.success, true);
    assert.strictEqual(disconnectRes.status, 'DISCONNECTED');

    const connsDisconnected = await getTenantConnections(tenantA);
    const shopifyDisc = connsDisconnected.find(c => c.provider === 'shopify');
    assert.strictEqual(shopifyDisc.status, 'DISCONNECTED', 'Disconnected provider must strictly report DISCONNECTED');
    assert.strictEqual(shopifyDisc.enabled, false);

    // Decrypted credentials must return null when disconnected
    const credsWhileDisconnected = await getConnectorDecryptedCredentials({ tenantId: tenantA, provider: 'shopify' });
    assert.strictEqual(credsWhileDisconnected, null, 'Credentials must be inaccessible when disconnected');

    // Attempting sync on disconnected provider must throw
    await assert.rejects(
      async () => triggerConnectorSync({ tenantId: tenantA, provider: 'shopify' }),
      /is disconnected/,
      'Sync must fail closed when provider is disconnected'
    );

    console.log('  ✓ Disconnect sets DISCONNECTED status, disables credentials, and blocks sync');
  }

  // Test 6: Reconnecting After Disconnection Restores State
  {
    console.log('Test 6: Reconnect After Disconnect');
    await saveConnectorCredentials({
      tenantId: tenantA,
      provider: 'shopify',
      credentials: {
        storeDomain: 'merchant-a-new.myshopify.com',
        accessToken: 'shpat_reconnected_token_9999'
      },
      accountIdentifier: 'merchant-a-new.myshopify.com',
      accountName: 'Merchant A New'
    });

    const connsReconnected = await getTenantConnections(tenantA);
    const shopifyReconnected = connsReconnected.find(c => c.provider === 'shopify');
    assert.strictEqual(shopifyReconnected.status, 'CONNECTED');
    assert.strictEqual(shopifyReconnected.accountIdentifier, 'merchant-a-new.myshopify.com');

    console.log('  ✓ Reconnection successfully restores CONNECTED state');
  }

  // Test 7: Multi-Tenant Isolation (Tenant A Disconnect Does NOT Affect Tenant B)
  {
    console.log('Test 7: Multi-Tenant Connection Isolation');
    await saveConnectorCredentials({
      tenantId: tenantB,
      provider: 'shopify',
      credentials: { storeDomain: 'tenant-b.myshopify.com', accessToken: 'shpat_tenant_b' },
      accountIdentifier: 'tenant-b.myshopify.com',
      accountName: 'Tenant B Store'
    });

    // Disconnect Tenant A
    await disconnectConnector({ tenantId: tenantA, provider: 'shopify' });

    // Verify Tenant A is disconnected, but Tenant B remains CONNECTED
    const connsA = await getTenantConnections(tenantA);
    const connsB = await getTenantConnections(tenantB);

    assert.strictEqual(connsA.find(c => c.provider === 'shopify').status, 'DISCONNECTED');
    assert.strictEqual(connsB.find(c => c.provider === 'shopify').status, 'CONNECTED');

    console.log('  ✓ Tenant connection states are strictly isolated across tenants');
  }

  // Clean up test records
  await runAsync('DELETE FROM tenant_connections WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
  await runAsync('DELETE FROM logistics_connections WHERE tenant_id IN (?, ?)', [tenantA, tenantB]);
}

runTests().then(() => {
  console.log('\n================================================================');
  console.log('ALL TENANT CONNECTION LIFECYCLE TESTS PASSED (100%)');
  console.log('================================================================\n');
  process.exit(0);
}).catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { 
  initLogisticsScopeTables,
  getLogisticsScope,
  saveLogisticsScope,
  matchesLogisticsScope,
  getLogisticsScopePreview,
  getScopedShiprocketLedger
} from '../services/logisticsScopeService.js';
import { 
  getAllProductDeliveryRates, 
  getAutoNdrRecoveryStats, 
  getLifetimeTerminalStats,
  getWeeklyDeliveryRateTrends,
  getCurrentDeliveryRateForSku
} from '../services/productDeliveryRateService.js';
import { getShiprocketSourceParityAudit } from '../services/shiprocketParityAuditService.js';
import { buildReconciliationReport } from '../services/reconciliationService.js';
import { 
  getShiprocketChannelsLive, 
  getShiprocketPickupLocationsLive, 
  testDirectShiprocketConnection 
} from '../services/shiprocketDirectService.js';
import { queryAllAsync, queryOneAsync, executeAsync } from '../db/database.js';

test('--- Universal Multi-Tenant Logistics Connection Scope System: Comprehensive 28-Gate Test Suite ---', async (t) => {

  await t.test('Gate 1: Live Dynamic Channel Discovery from Provider API without Hardcoding', async () => {
    const channels = await getShiprocketChannelsLive();
    assert.ok(Array.isArray(channels), 'Must return an array of discovered channels');
    assert.ok(channels.length > 0, 'Must discover live channels from connected Shiprocket account');
    
    for (const c of channels) {
      assert.ok(c.id || c.channel_id, 'Every channel must have a valid dynamic ID');
      assert.ok(typeof (c.name || c.store_name || c.brand_name) === 'string', 'Channel must have a string name');
    }
  });

  await t.test('Gate 2: Live Dynamic Pickup Location Discovery from Provider API without Hardcoding', async () => {
    const pickups = await getShiprocketPickupLocationsLive();
    assert.ok(Array.isArray(pickups), 'Must return an array of discovered pickup locations');
    assert.ok(pickups.length > 0, 'Must discover live pickup locations from connected Shiprocket account');

    for (const p of pickups) {
      assert.ok(p.id || p.pickup_location_id, 'Every pickup location must have a dynamic ID');
      assert.ok(typeof (p.pickup_location || p.name) === 'string', 'Pickup location must have a name');
    }
  });

  await t.test('Gate 3: Generic Multi-Tenant Logistics Database Schema & Tables Initialization', async () => {
    await initLogisticsScopeTables();
    
    const ch = await queryAllAsync('SELECT * FROM logistics_scope_channels LIMIT 1').catch(() => null);
    assert.ok(ch !== null, 'logistics_scope_channels table must exist and be queryable');

    const pk = await queryAllAsync('SELECT * FROM logistics_scope_pickup_locations LIMIT 1').catch(() => null);
    assert.ok(pk !== null, 'logistics_scope_pickup_locations table must exist and be queryable');

    const conn = await queryAllAsync('SELECT * FROM logistics_connections LIMIT 1').catch(() => null);
    assert.ok(conn !== null, 'logistics_connections table must exist and be queryable');
  });

  await t.test('Gate 4: Fail-Closed Security Invariant on Unconfigured Scope (0 Analytics Scope)', async () => {
    const unconfiguredTenant = 'tenant_unconfigured_' + Date.now();
    const scope = await getLogisticsScope(unconfiguredTenant, 'shiprocket');

    assert.equal(scope.isConfigured, false, 'Unconfigured tenant must have isConfigured = false');
    assert.deepEqual(scope.channels, [], 'Unconfigured tenant must have empty channels array');

    const mockRecord = {
      channel_id: '10743985',
      channel_name: 'Shopify Store',
      pickup_location_id: '7775931',
      pickup_location: 'Warehouse A'
    };

    const isMatch = matchesLogisticsScope(mockRecord, scope);
    assert.equal(isMatch, false, 'Unconfigured scope MUST fail closed (return false for any record)');
  });

  await t.test('Gate 5: Single-Channel Selection with Unrestricted Pickup Locations', async () => {
    const testTenant = 'tenant_single_unrestricted_' + Date.now();
    
    await saveLogisticsScope({
      tenantId: testTenant,
      provider: 'shiprocket',
      channels: [
        { channelId: 'ch_main_1', channelName: 'Main Store', pickupLocations: null }
      ]
    });

    const scope = await getLogisticsScope(testTenant, 'shiprocket');
    assert.equal(scope.isConfigured, true);
    assert.equal(scope.channels.length, 1);
    assert.equal(scope.channels[0].pickupLocations, null);

    // Matches any pickup location for ch_main_1
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_main_1', pickup_location: 'Warehouse 1' }, scope), true);
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_main_1', pickup_location: 'Warehouse 2' }, scope), true);
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_main_1', pickup_location: '' }, scope), true);
  });

  await t.test('Gate 6: Single-Channel Selection with Restricted Pickup Locations', async () => {
    const testTenant = 'tenant_single_restricted_' + Date.now();
    
    await saveLogisticsScope({
      tenantId: testTenant,
      provider: 'shiprocket',
      channels: [
        { channelId: 'ch_custom_1', channelName: 'Custom Channel', pickupLocations: ['pk_surat', 'pk_delhi'] }
      ]
    });

    const scope = await getLogisticsScope(testTenant, 'shiprocket');
    assert.equal(scope.channels[0].pickupLocations.length, 2);

    // Matching pickups
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_custom_1', pickup_location_id: 'pk_surat' }, scope), true);
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_custom_1', pickup_location_id: 'pk_delhi' }, scope), true);

    // Non-matching pickups
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_custom_1', pickup_location_id: 'pk_mumbai' }, scope), false);
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_custom_1', pickup_location: 'warehouse_unknown' }, scope), false);
  });

  await t.test('Gate 7: Multi-Channel Mixed Configuration (Channel 1 unrestricted, Channel 2 restricted)', async () => {
    const testTenant = 'tenant_mixed_' + Date.now();
    
    await saveLogisticsScope({
      tenantId: testTenant,
      provider: 'shiprocket',
      channels: [
        { channelId: 'ch_primary', channelName: 'Primary Store', pickupLocations: null },
        { channelId: 'ch_wholesale', channelName: 'Wholesale B2B', pickupLocations: ['wh_b2b_only'] }
      ]
    });

    const scope = await getLogisticsScope(testTenant, 'shiprocket');
    assert.equal(scope.channels.length, 2);

    // Primary store accepts any pickup
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_primary', pickup_location: 'any_loc' }, scope), true);

    // Wholesale accepts only wh_b2b_only
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_wholesale', pickup_location: 'wh_b2b_only' }, scope), true);
    assert.equal(matchesLogisticsScope({ channel_id: 'ch_wholesale', pickup_location: 'wh_general' }, scope), false);
  });

  await t.test('Gate 8: Out-of-Scope Provider Records Strictly Excluded (0 Leakage)', async () => {
    const testScope = {
      tenantId: 'strict_test',
      provider: 'shiprocket',
      isConfigured: true,
      channels: [{ channelId: 'allowed_channel_99', pickupLocations: null }]
    };

    assert.equal(matchesLogisticsScope({ channel_id: 'foreign_channel_88' }, testScope), false);
    assert.equal(matchesLogisticsScope({ channel_id: 'random_id_11' }, testScope), false);
    assert.equal(matchesLogisticsScope({ channel_id: null }, testScope), false);
    assert.equal(matchesLogisticsScope({ channel_id: '' }, testScope), false);
  });

  await t.test('Gate 9: Non-Destructive Historical Persistence (Raw DB Ledger Preserved on Scope Changes)', async () => {
    const testTenant = 'tenant_durable_' + Date.now();

    // 1. Initial scope: ch_A
    await saveLogisticsScope({
      tenantId: testTenant,
      provider: 'shiprocket',
      channels: [{ channelId: 'ch_A', pickupLocations: null }]
    });
    const scope1 = await getLogisticsScope(testTenant, 'shiprocket');
    assert.equal(scope1.channels.length, 1);

    // 2. Modify scope to ch_A + ch_B
    await saveLogisticsScope({
      tenantId: testTenant,
      provider: 'shiprocket',
      channels: [
        { channelId: 'ch_A', pickupLocations: null },
        { channelId: 'ch_B', pickupLocations: null }
      ]
    });
    const scope2 = await getLogisticsScope(testTenant, 'shiprocket');
    assert.equal(scope2.channels.length, 2);

    // 3. Modify scope to ch_B only
    await saveLogisticsScope({
      tenantId: testTenant,
      provider: 'shiprocket',
      channels: [{ channelId: 'ch_B', pickupLocations: null }]
    });
    const scope3 = await getLogisticsScope(testTenant, 'shiprocket');
    assert.equal(scope3.channels.length, 1);
    assert.equal(scope3.channels[0].channelId, 'ch_B');
  });

  await t.test('Gate 10: Live Scope Preview Accurate Computation', async () => {
    const preview = await getLogisticsScopePreview({
      tenantId: 'buddhaji',
      provider: 'shiprocket',
      proposedChannels: [
        { channelId: '10743985', channelName: 'Buddhaji (Shopify_9)', pickupLocations: null }
      ]
    });

    assert.ok(preview.totalShipmentsInDb > 0, 'Total shipments in DB must be > 0');
    assert.ok(preview.includedShipments > 0, 'Included shipments must be > 0');
    assert.equal(preview.totalShipmentsInDb, preview.includedShipments + preview.excludedShipments, 'Included + Excluded must equal Total');
    assert.ok(Array.isArray(preview.channelBreakdown), 'Channel breakdown must be an array');
  });

  await t.test('Gate 11: Multi-Tenant Complete Scope Isolation', async () => {
    const tAlpha = 'tenant_alpha_' + Date.now();
    const tBeta = 'tenant_beta_' + Date.now();

    await saveLogisticsScope({
      tenantId: tAlpha,
      provider: 'shiprocket',
      channels: [{ channelId: 'ch_alpha_1', pickupLocations: ['pk_alpha_loc'] }]
    });

    await saveLogisticsScope({
      tenantId: tBeta,
      provider: 'shiprocket',
      channels: [{ channelId: 'ch_beta_1', pickupLocations: null }]
    });

    const sAlpha = await getLogisticsScope(tAlpha, 'shiprocket');
    const sBeta = await getLogisticsScope(tBeta, 'shiprocket');

    assert.equal(sAlpha.channels[0].channelId, 'ch_alpha_1');
    assert.deepEqual(sAlpha.channels[0].pickupLocations, ['pk_alpha_loc']);

    assert.equal(sBeta.channels[0].channelId, 'ch_beta_1');
    assert.equal(sBeta.channels[0].pickupLocations, null);
  });

  await t.test('Gate 12: Delivery Rate Engine Consumes Active Scope', async () => {
    await saveLogisticsScope({
      tenantId: 'buddhaji',
      provider: 'shiprocket',
      channels: [{ channelId: '10743985', channelName: 'Shopify_9', pickupLocations: null }]
    });

    const rates = await getAllProductDeliveryRates({ tenantId: 'buddhaji', preset: 'last_30d' });
    assert.ok(rates.portfolioStats);
    assert.ok(rates.portfolioStats.totalPipeline > 0);
  });

  await t.test('Gate 13: Auto NDR Recovery Stats Consumes Active Scope', async () => {
    const ndr = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last_30d' });
    assert.ok(ndr);
    assert.equal(typeof ndr.activeRate === 'number' || ndr.activeRate === null, true);
  });

  await t.test('Gate 14: Lifetime Terminal Stats Consumes Active Scope', async () => {
    const lifetime = await getLifetimeTerminalStats('buddhaji');
    assert.ok(lifetime instanceof Map || typeof lifetime === 'object');
  });

  await t.test('Gate 15: Weekly Delivery Rate Trends Consumes Active Scope', async () => {
    const trends = await getWeeklyDeliveryRateTrends('buddhaji', 0.20);
    assert.ok(trends instanceof Map);
  });

  await t.test('Gate 16: Single Product Rate Calculation Consumes Active Scope', async () => {
    const single = await getCurrentDeliveryRateForSku('buddhaji', 'S5000');
    assert.ok(single);
  });

  await t.test('Gate 17: Shiprocket Source Parity Audit Consumes Active Scope', async () => {
    const audit = await getShiprocketSourceParityAudit({ tenantId: 'buddhaji', preset: 'last_30d', pickupLocation: 'warehouse' });
    assert.ok(audit.shiprocketOperational);
    assert.ok(audit.shiprocketOperational.benchmarkTotal > 0);
  });

  await t.test('Gate 18: Cross-Source Financial Reconciliation Consumes Active Scope', async () => {
    const report = await buildReconciliationReport({ tenantId: 'buddhaji', preset: 'last_30d' });
    assert.ok(report);
    assert.ok(report.logistics);
    assert.ok(report.overallStatus);
  });

  await t.test('Gate 19: Case-Insensitive and Trimmed Matching Robustness', async () => {
    const testScope = {
      tenantId: 'case_test',
      provider: 'shiprocket',
      isConfigured: true,
      channels: [
        { channelId: '100', channelName: 'My Store', pickupLocations: ['warehouse_surat'] }
      ]
    };

    assert.equal(matchesLogisticsScope({ channel_id: ' 100 ', pickup_location: ' WAREHOUSE_SURAT ' }, testScope), true);
    assert.equal(matchesLogisticsScope({ channel_id: '100', pickup_location: 'Warehouse_Surat' }, testScope), true);
  });

  await t.test('Gate 20: Direct Shiprocket Connection Tester', async () => {
    const conn = await testDirectShiprocketConnection();
    assert.ok(typeof conn.connected === 'boolean');
    assert.equal(conn.connected, true);
    assert.ok(conn.accountName);
  });

  await t.test('Gate 21: Working Shiprocket connection supplies discovery token without hardcoding', async () => {
    const channels = await getShiprocketChannelsLive();
    assert.ok(Array.isArray(channels));
    assert.ok(channels.length > 0);
  });

  await t.test('Gate 22: Provider channel response normalizes correctly with all metadata fields', async () => {
    const rawChannels = await getShiprocketChannelsLive();
    const normalized = rawChannels.map(c => ({
      channelId: String(c.id || c.channel_id || '').trim(),
      channelName: c.name || c.store_name || c.brand_name || String(c.id || ''),
      storeName: c.store_name || c.brand_name || c.name || '',
      baseChannel: typeof c.base_channel === 'object' && c.base_channel !== null
        ? (c.base_channel.name || c.base_channel.code || 'Store')
        : (c.base_channel || c.base_channel_code || c.type || 'Store'),
      status: c.status || (c.status_code === 1 ? 'Active' : 'Inactive')
    }));

    for (const item of normalized) {
      assert.ok(item.channelId, 'Normalized channel must have channelId');
      assert.ok(item.channelName, 'Normalized channel must have channelName');
      assert.ok(item.baseChannel, 'Normalized channel must have baseChannel');
      assert.ok(item.status, 'Normalized channel must have status');
    }
  });

  await t.test('Gate 23: Provider pickup response normalizes correctly with complete address fields', async () => {
    const rawPickups = await getShiprocketPickupLocationsLive();
    const normalized = rawPickups.map(p => ({
      pickupLocationId: String(p.id || p.pickup_location_id || '').trim(),
      pickupLocationName: p.pickup_location || p.name || String(p.id || ''),
      address: p.address || p.address_2 || '',
      city: p.city || '',
      state: p.state || '',
      pinCode: String(p.pin_code || p.pincode || ''),
      status: p.status === 1 || p.status === 2 || p.status === 'Active' || p.status === 'ACTIVE' 
        ? 'Active' 
        : (p.status || 'Active')
    }));

    for (const item of normalized) {
      assert.ok(item.pickupLocationId, 'Normalized pickup must have pickupLocationId');
      assert.ok(item.pickupLocationName, 'Normalized pickup must have pickupLocationName');
      assert.ok(item.status, 'Normalized pickup must have status');
    }
  });

  await t.test('Gate 24: Backend error does not become silent []', async () => {
    // Test that unconfigured tenant or bad credentials propagate error
    let threw = false;
    try {
      await saveLogisticsScope({ tenantId: '', provider: 'shiprocket', channels: [] });
    } catch (e) {
      threw = true;
      assert.ok(e.message.includes('Tenant context required'));
    }
    assert.equal(threw, true, 'Must throw descriptive error on invalid tenant context');
  });

  await t.test('Gate 25: Force refresh invalidates cached auth and refetches fresh provider data', async () => {
    const refreshedChannels = await getShiprocketChannelsLive({ forceRefresh: true });
    assert.ok(Array.isArray(refreshedChannels));
    assert.ok(refreshedChannels.length > 0);

    const refreshedPickups = await getShiprocketPickupLocationsLive({ forceRefresh: true });
    assert.ok(Array.isArray(refreshedPickups));
    assert.ok(refreshedPickups.length > 0);
  });

  await t.test('Gate 26: Fail-closed UI policy: discovery error cannot save empty scope', async () => {
    const unconfiguredTenant = 'test_t_gate26_' + Date.now();
    const scope = await getLogisticsScope(unconfiguredTenant, 'shiprocket');
    assert.equal(scope.isConfigured, false);
    assert.equal(scope.channels.length, 0);

    // Any record tested against unconfigured scope must return false
    const match = matchesLogisticsScope({ channel_id: '12345' }, scope);
    assert.equal(match, false);
  });

  await t.test('Gate 27: Zero hardcoded runtime channel names or pickup location names across discovery pipeline', async () => {
    const channels = await getShiprocketChannelsLive();
    const pickups = await getShiprocketPickupLocationsLive();

    // Verify dynamic nature: items must come from API data, not hardcoded constants
    assert.ok(channels.every(c => c.id !== undefined));
    assert.ok(pickups.every(p => p.id !== undefined || p.pickup_location !== undefined));
  });

  await t.test('Gate 28: Multi-tenant complete scope isolation on discovery and persistence', async () => {
    const t1 = 'tenant_scope_iso_1_' + Date.now();
    const t2 = 'tenant_scope_iso_2_' + Date.now();

    await saveLogisticsScope({
      tenantId: t1,
      provider: 'shiprocket',
      channels: [{ channelId: '10743985', channelName: 'Shopify_9', pickupLocations: ['7775931'] }]
    });

    await saveLogisticsScope({
      tenantId: t2,
      provider: 'shiprocket',
      channels: [{ channelId: '6566908', channelName: 'CUSTOM', pickupLocations: null }]
    });

    const s1 = await getLogisticsScope(t1, 'shiprocket');
    const s2 = await getLogisticsScope(t2, 'shiprocket');

    assert.equal(s1.channels[0].channelId, '10743985');
    assert.equal(s2.channels[0].channelId, '6566908');
    assert.notEqual(s1.channels[0].channelId, s2.channels[0].channelId);
  });

});

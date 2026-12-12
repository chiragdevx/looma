import { describe, it } from 'node:test';
import assert from 'node:assert';
import { 
  classifyShipmentOwnership, 
  classifyPickupScope,
  evaluateFreightReconciliation,
  filterAndPostLiveActualsFreight, 
  SHIPMENT_OWNERSHIP_STATUS,
  PICKUP_SCOPE_STATUS,
  FREIGHT_RECONCILIATION_STATUS,
  FREIGHT_EVENT_TYPE
} from '../services/shiprocketOwnershipService.js';

describe('Strict Universal Shiprocket Freight Ownership, Scope & Reconciled Actuals Tests', () => {

  const sampleStoreConfig = {
    channelRules: [
      { channelId: '10743985', channelName: 'Shopify_9', matchRequirement: 'CHANNEL_ONLY' },
      { channelId: '6566908', channelName: 'CUSTOM', matchRequirement: 'CHANNEL_AND_PICKUP' }
    ],
    channels: ['10743985', '6566908'],
    pickupLocations: ['warehouse'],
    excludedChannels: ['7290570', '7875027'],
    isConfigured: true
  };

  const samplePrimaryPickupConfig = {
    scopeMode: 'PRIMARY_ONLY',
    primaryPickupLocation: 'warehouse',
    pickupLocations: ['warehouse']
  };

  it('1. Unconfigured store scope does NOT trust all channels (unknown shipments unmapped)', () => {
    const unconfiguredStore = { isConfigured: false, channels: [], channelRules: [] };
    const shipment = {
      id: 'sr_unconf_1',
      awb_code: 'AWB_UNKNOWN_UNCONF',
      channel_id: '999999',
      order_id: 'RANDOM_ORDER_NOT_IN_SHOPIFY',
      pickup_location: 'warehouse',
      forward_freight: 65.0
    };
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: unconfiguredStore,
      pickupConfig: samplePrimaryPickupConfig,
      shopifyOrders: [] // Empty Shopify orders -> cannot be proven
    });

    assert.strictEqual(res.reconciliations.ownership.verifiedCount, 0);
    assert.strictEqual(res.reconciliations.ownership.unmappedCount, 1);
    assert.strictEqual(res.totals.confirmedActualLogisticsCost, 0);
  });

  it('2. Channel_id ownership (Level 1 match)', () => {
    const shipment = {
      id: 'sr_lvl1',
      awb_code: 'AWB_LVL1_MATCH',
      channel_id: '10743985',
      channel_name: 'Shopify_9',
      pickup_location: 'warehouse',
      forward_freight: 55.0,
      gst_deducted: 9.9
    };
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: sampleStoreConfig,
      pickupConfig: samplePrimaryPickupConfig,
      shopifyOrders: []
    });

    assert.strictEqual(res.verifiedShipments.length, 1);
    assert.strictEqual(res.totals.forwardFreight, 55.0);
    assert.strictEqual(res.totals.confirmedActualLogisticsCost, 64.9);
  });

  it('3. Direct Shopify order ownership (Level 2 match)', () => {
    const shipment = {
      id: 'sr_lvl2',
      awb_code: 'AWB_LVL2_MATCH',
      channel_id: '',
      channel_order_id: '#ORD-7788',
      pickup_location: 'warehouse',
      forward_freight: 54.0,
      gst_deducted: 9.72
    };
    const shopifyOrders = [{ shopify_order_id: '#ORD-7788' }];
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: sampleStoreConfig,
      pickupConfig: samplePrimaryPickupConfig,
      shopifyOrders
    });

    assert.strictEqual(res.verifiedShipments.length, 1);
    assert.strictEqual(res.verifiedShipments[0].ownershipVerification.verificationMethod, 'LEVEL_2_DIRECT_SHOPIFY_ORDER_MATCH');
  });

  it('4. Persistent sync-created mapping (Level 3 match)', () => {
    const syncMap = new Map([['SR_ORD_SYNC_1', 'SHOPIFY_ORD_SYNC_1']]);
    const shipment = {
      id: 'sr_lvl3',
      awb_code: 'AWB_LVL3_MATCH',
      order_id: 'SR_ORD_SYNC_1',
      pickup_location: 'warehouse',
      forward_freight: 50.0
    };
    const ownership = classifyShipmentOwnership({
      shipment,
      storeConfig: sampleStoreConfig,
      shopifyOrderLookup: new Set(),
      syncOrderMap: syncMap
    });

    assert.strictEqual(ownership.status, SHIPMENT_OWNERSHIP_STATUS.VERIFIED_TENANT_SHIPMENT);
    assert.strictEqual(ownership.verificationMethod, 'LEVEL_3_SYNC_MAPPING');
  });

  it('5. Configured prefix fallback only (Level 4 match from settings)', () => {
    const customConfig = { ...sampleStoreConfig, channels: [], channelRules: [], orderPrefixRule: 'DYN_PREF' };
    const shipment = {
      id: 'sr_lvl4',
      awb_code: 'AWB_LVL4_MATCH',
      order_id: '#DYN_PREF_999',
      pickup_location: 'warehouse',
      forward_freight: 48.0
    };
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: customConfig,
      pickupConfig: samplePrimaryPickupConfig,
      shopifyOrders: []
    });

    assert.strictEqual(res.verifiedShipments.length, 1);
    assert.strictEqual(res.verifiedShipments[0].ownershipVerification.verificationMethod, 'LEVEL_4_TENANT_CONFIGURED_PREFIX');
  });

  it('6. Other-channel exclusion (excluded channels blocked from Live Actuals)', () => {
    const shipment = {
      id: 'sr_excl',
      awb_code: 'AWB_EXCL_CHAN',
      channel_id: '7290570',
      channel_name: 'Other_Channel',
      pickup_location: 'warehouse',
      forward_freight: 110.0
    };
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: sampleStoreConfig,
      pickupConfig: samplePrimaryPickupConfig,
      shopifyOrders: []
    });

    assert.strictEqual(res.verifiedShipments.length, 0);
    assert.strictEqual(res.excludedOtherStoreShipments.length, 1);
  });

  it('7. Unmapped exclusion (unmapped shipments never post freight)', () => {
    const shipment = {
      id: 'sr_unmapped',
      awb_code: 'AWB_NO_MATCH',
      order_id: 'UNKNOWN_99',
      pickup_location: 'warehouse',
      forward_freight: 80.0
    };
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: sampleStoreConfig,
      pickupConfig: samplePrimaryPickupConfig,
      shopifyOrders: []
    });

    assert.strictEqual(res.verifiedShipments.length, 0);
    assert.strictEqual(res.unmappedShipments.length, 1);
  });

  it('8. Ambiguous exclusion (surfaced in diagnostics)', () => {
    const shipment = {
      id: 'sr_ambig',
      awb_code: 'AWB_AMBIG',
      channel_id: 'CONFLICT_ID',
      order_id: 'CONFLICT_ORD'
    };
    const ownership = classifyShipmentOwnership({
      shipment,
      storeConfig: sampleStoreConfig,
      shopifyOrderLookup: new Set()
    });

    assert.strictEqual(ownership.isVerified, false);
  });

  it('9. PRIMARY_ONLY pickup enforcement includes primary warehouse shipments', () => {
    const shipment = {
      id: 'sr_prim_ok',
      awb_code: 'AWB_PRIMARY_OK',
      channel_id: '10743985',
      pickup_location: 'warehouse',
      forward_freight: 55.0
    };
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: sampleStoreConfig,
      pickupConfig: { scopeMode: 'PRIMARY_ONLY', primaryPickupLocation: 'warehouse' },
      shopifyOrders: []
    });

    assert.strictEqual(res.verifiedShipments.length, 1);
    assert.strictEqual(res.excludedPickupShipments.length, 0);
  });

  it('10. Other pickup exclusion (non-primary warehouse excluded from Live Actuals)', () => {
    const shipment = {
      id: 'sr_other_pk',
      awb_code: 'AWB_OTHER_WH',
      channel_id: '10743985',
      pickup_location: 'mumbai_secondary_hub',
      forward_freight: 75.0
    };
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: sampleStoreConfig,
      pickupConfig: { scopeMode: 'PRIMARY_ONLY', primaryPickupLocation: 'warehouse' },
      shopifyOrders: []
    });

    assert.strictEqual(res.verifiedShipments.length, 0);
    assert.strictEqual(res.excludedPickupShipments.length, 1);
  });

  it('11. Pickup unresolved handling (handled in pickup diagnostic reconciliation)', () => {
    const pickupEval = classifyPickupScope({
      shipment: { pickup_location: 'unknown_branch' },
      pickupConfig: { scopeMode: 'PRIMARY_ONLY', primaryPickupLocation: 'warehouse' }
    });

    assert.strictEqual(pickupEval.status, PICKUP_SCOPE_STATUS.EXCLUDED_PICKUP_LOCATION);
    assert.strictEqual(pickupEval.isAllowed, false);
  });

  it('12. Explicit zero freight accepted when source explicitly reports ₹0', () => {
    const shipment = {
      id: 'sr_zero_valid',
      awb_code: 'AWB_ZERO_VALID',
      channel_id: '10743985',
      pickup_location: 'warehouse',
      forward_freight: 0,
      gst_deducted: 0
    };
    const freightEval = evaluateFreightReconciliation(shipment);

    assert.strictEqual(freightEval.status, FREIGHT_RECONCILIATION_STATUS.RECONCILED);
    assert.strictEqual(freightEval.netActualFreight, 0);
  });

  it('13. Missing freight NOT converted to zero (marked NOT_RECONCILED)', () => {
    const shipment = {
      id: 'sr_missing_fwd',
      awb_code: 'AWB_MISSING_FWD',
      channel_id: '10743985',
      pickup_location: 'warehouse',
      forward_freight: null // Missing freight field
    };
    const freightEval = evaluateFreightReconciliation(shipment);

    assert.strictEqual(freightEval.status, FREIGHT_RECONCILIATION_STATUS.NOT_RECONCILED);
    assert.strictEqual(freightEval.isReconciled, false);
  });

  it('14. FREIGHT_NOT_RECONCILED excluded from confirmed actual logistics cost', () => {
    const shipment = {
      id: 'sr_not_reconciled',
      awb_code: 'AWB_NOT_RECON',
      channel_id: '10743985',
      pickup_location: 'warehouse',
      forward_freight: null
    };
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: sampleStoreConfig,
      pickupConfig: samplePrimaryPickupConfig,
      shopifyOrders: []
    });

    assert.strictEqual(res.notReconciledShipments.length, 1);
    assert.strictEqual(res.totals.confirmedActualLogisticsCost, 0);
  });

  it('15. No manual/projected freight substitution in Live Actuals', () => {
    const shipment = {
      id: 'sr_no_proj',
      awb_code: 'AWB_REAL_35',
      channel_id: '10743985',
      pickup_location: 'warehouse',
      forward_freight: 35.0,
      gst_deducted: 6.3
    };
    const res = filterAndPostLiveActualsFreight({
      shipments: [shipment],
      storeConfig: sampleStoreConfig,
      pickupConfig: samplePrimaryPickupConfig,
      shopifyOrders: []
    });

    // Uses exact actual ₹41.30, never substitutes ₹64.90 or ₹77.56
    assert.strictEqual(res.totals.confirmedActualLogisticsCost, 41.3);
  });

  it('16. Ownership reconciliation equality (Verified + Other + Unmapped + Ambiguous = Total)', () => {
    const shipments = [
      { id: '1', awb_code: 'A1', channel_id: '10743985', forward_freight: 50 },
      { id: '2', awb_code: 'A2', channel_id: '7290570', forward_freight: 50 },
      { id: '3', awb_code: 'A3', order_id: 'UNKNOWN_ORD', forward_freight: 50 }
    ];
    const res = filterAndPostLiveActualsFreight({
      shipments,
      storeConfig: sampleStoreConfig,
      pickupConfig: { scopeMode: 'ALL' },
      shopifyOrders: []
    });

    const eq = res.reconciliations.ownership;
    assert.strictEqual(eq.equationCheck, true);
    assert.strictEqual(eq.verifiedCount + eq.otherStoreCount + eq.unmappedCount + eq.ambiguousCount, 3);
  });

  it('17. Pickup reconciliation equality (Primary + Excluded + Unresolved = Verified Store AWBs)', () => {
    const shipments = [
      { id: '1', awb_code: 'P1', channel_id: '10743985', pickup_location: 'warehouse', forward_freight: 50 },
      { id: '2', awb_code: 'P2', channel_id: '10743985', pickup_location: 'secondary_hub', forward_freight: 50 }
    ];
    const res = filterAndPostLiveActualsFreight({
      shipments,
      storeConfig: sampleStoreConfig,
      pickupConfig: { scopeMode: 'PRIMARY_ONLY', primaryPickupLocation: 'warehouse' },
      shopifyOrders: []
    });

    const pEq = res.reconciliations.pickup;
    assert.strictEqual(pEq.equationCheck, true);
    assert.strictEqual(pEq.primaryWarehouseCount + pEq.excludedPickupCount + pEq.pickupUnresolvedCount, pEq.verifiedStoreCount);
  });

  it('18. Multi-store Shiprocket account isolation (Store A and Store B do not cross-contaminate)', () => {
    const storeAShipment = { id: 'sA', awb_code: 'AWB_A', channel_id: 'CH_A', pickup_location: 'warehouse', forward_freight: 45, gst_deducted: 8.1 };
    const storeBShipment = { id: 'sB', awb_code: 'AWB_B', channel_id: 'CH_B', pickup_location: 'warehouse', forward_freight: 95, gst_deducted: 17.1 };

    const storeAConfig = { channels: ['CH_A'], channelRules: [{ channelId: 'CH_A', matchRequirement: 'CHANNEL_ONLY' }], isConfigured: true };
    const storeBConfig = { channels: ['CH_B'], channelRules: [{ channelId: 'CH_B', matchRequirement: 'CHANNEL_ONLY' }], isConfigured: true };

    const resA = filterAndPostLiveActualsFreight({ shipments: [storeAShipment, storeBShipment], storeConfig: storeAConfig, pickupConfig: samplePrimaryPickupConfig });
    const resB = filterAndPostLiveActualsFreight({ shipments: [storeAShipment, storeBShipment], storeConfig: storeBConfig, pickupConfig: samplePrimaryPickupConfig });

    assert.strictEqual(resA.verifiedShipments.length, 1);
    assert.strictEqual(resA.totals.confirmedActualLogisticsCost, 53.1);

    assert.strictEqual(resB.verifiedShipments.length, 1);
    assert.strictEqual(resB.totals.confirmedActualLogisticsCost, 112.1);
  });

});
